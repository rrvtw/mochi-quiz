/*!
 * mochi.js — 糰糰 (Tuan-Tuan) 原創小生物 SVG 產生器
 * 純函式、無外部依賴、瀏覽器 / Node / 打包工具皆可用（UMD）。
 *
 *   const svg = Mochi.render({ color: 2, pattern: 1, face: 'idle' });
 *   const id  = Mochi.assign('ROOM42', joinIndex);   // -> {color, pattern, baseFace, ...}
 *   Mochi.render({ ...id, face: 'correct' })          // 狀態表情覆蓋 baseFace
 *
 * 資料契約：伺服器只需存每位玩家的 slot（整數 joinIndex，房內唯一、重連不變），
 * 前端用 assign(roomCode, slot) 純計算即可還原角色，不必另存顏色/花紋。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Mochi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var INK = '#3A2A4A';        // 描邊 / 五官色（深紫褐，比純黑柔和）
  var CHEEK = '#FF7A93';

  // 10 色（含名稱）。明度刻意錯開，並避開「紅/綠」只靠色相區分。
  var PALETTE = [
    { id: 'cream',    name: '米白', hex: '#FFF3DC' },
    { id: 'lemon',    name: '檸檬', hex: '#F7E463' },
    { id: 'orange',   name: '蜜橘', hex: '#F5A623' },
    { id: 'persimmon',name: '柿紅', hex: '#E5603C' },
    { id: 'plum',     name: '梅粉', hex: '#F8B4D2' },
    { id: 'taro',     name: '紫芋', hex: '#A585E6' },
    { id: 'blueberry',name: '藍莓', hex: '#4A74DE' },
    { id: 'sky',      name: '天空', hex: '#9BE3F7' },
    { id: 'matcha',   name: '抹茶', hex: '#5CBF8F' },
    { id: 'graphite', name: '石墨', hex: '#7D8397' }
  ];

  var PATTERNS = [
    { id: 'dots',      name: '圓點' },
    { id: 'stripes',   name: '條紋' },
    { id: 'heart',     name: '愛心' },
    { id: 'star',      name: '星星' },
    { id: 'patches',   name: '斑塊' },
    { id: 'sprinkles', name: '糖粒' }
  ];

  // 8 表情。BASE_FACES 是「平常」身分表情（人與人之間可不同）；其餘為狀態表情。
  var FACES = [
    { id: 'idle',      name: '開心',   state: '等候中（預設）' },
    { id: 'wink',      name: '眨眼',   state: '等候中（變化）' },
    { id: 'cheer',     name: '歡呼',   state: '等候中（變化）／開始作答' },
    { id: 'sleepy',    name: '瞌睡',   state: '等候中（變化）／離線' },
    { id: 'think',     name: '思考',   state: '作答中／倒數中' },
    { id: 'surprised', name: '驚訝',   state: '時間到／剩 5 秒' },
    { id: 'correct',   name: '答對',   state: '公布：答對' },
    { id: 'wrong',     name: '答錯',   state: '公布：答錯／未作答' }
  ];
  var BASE_FACES = ['idle', 'wink', 'cheer', 'sleepy'];

  /* ---------- 小工具 ---------- */
  function hex2rgb(h) { h = h.replace('#', ''); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function mix(a, b, t) {
    var A = hex2rgb(a), B = hex2rgb(b);
    return '#' + A.map(function (v, i) { var x = Math.round(v + (B[i] - v) * t); return (x < 16 ? '0' : '') + x.toString(16); }).join('');
  }
  function lum(h) { var c = hex2rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  // 花紋色：淺色身體 → 偏紫的深色；中/深色身體 → 提亮的奶油白。保證與身體有明顯對比又不髒。
  function patColor(body) { return lum(body) > 0.55 ? mix(body, '#6A3C95', 0.5) : mix(body, '#FFFFFF', 0.72); }
  function num(v, d) { return Math.round(v * 100) / 100; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function fnv(str) { // 32-bit FNV-1a
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function shuffled(n, rnd) {
    var a = []; for (var i = 0; i < n; i++) a.push(i);
    for (i = n - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  /* ---------- 分配演算法（保證 40 人不重複）----------
   * slot j = 該房間內目前未被使用的最小非負整數（玩家離開可回收）。
   * 以 roomCode 為種子，產生 colorPerm(10) / patternPerm(6) / faceOffset。
   *   c = j % 10               （前 10 位顏色全不同）
   *   q = floor(j/10) % 6
   *   p = (q + c) % 6          （固定一色時 q=0..5 走遍 6 種花紋 → (色,花紋) 在 j<60 內雙射唯一）
   *   color   = colorPerm[c];  pattern = patternPerm[p]
   *   round r = floor(j/60)    （j>=60 才會進入，容量 60×4=240）
   *   baseFace = BASE_FACES[(hash(room,j%60) + r) % 4]
   * 因此：j<60 → (色,花紋) 不重複；j<240 → (色,花紋,平常表情) 不重複。
   */
  function assign(roomCode, slot) {
    var seed = fnv(String(roomCode || 'MOCHI'));
    var rnd = mulberry32(seed);
    var colorPerm = shuffled(10, rnd);
    var patternPerm = shuffled(6, rnd);
    var j = Math.max(0, slot | 0);
    var c = j % 10, q = Math.floor(j / 10) % 6, p = (q + c) % 6;
    var r = Math.floor(j / 60), jj = j % 60;
    var baseFace = BASE_FACES[(fnv(seed + ':' + jj) + r) % BASE_FACES.length];
    var color = colorPerm[c], pattern = patternPerm[p];
    return { slot: j, color: color, pattern: pattern, baseFace: baseFace, face: baseFace,
             name: PALETTE[color].name + PATTERNS[pattern].name + '糰', unique: j < 240 };
  }

  function altText(o) {
    var col = PALETTE[o.color], pat = PATTERNS[o.pattern];
    var f = faceById(o.face || o.baseFace || 'idle');
    var s = col.name + pat.name + '糰糰，表情：' + f.name;
    return o.nickname ? o.nickname + ' 的' + s : s;
  }
  function faceById(id) { for (var i = 0; i < FACES.length; i++) if (FACES[i].id === id) return FACES[i]; return FACES[0]; }

  /* ---------- 花紋（皆在 clipPath 內，避開臉部區 y≈85–140）---------- */
  function patternSvg(id, d, uid) {
    var P = d; // 花紋色
    switch (id) {
      case 'dots':
        return [[46,92,7],[154,92,7],[34,126,6],[166,126,6],[58,160,8],[142,160,8],[100,170,7],[124,58,6]]
          .map(function (c) { return '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="' + c[2] + '" fill="' + P + '"/>'; }).join('');
      case 'stripes':
        return '<rect x="0" y="148" width="200" height="8" fill="' + P + '"/><rect x="0" y="164" width="200" height="8" fill="' + P + '"/>' +
               '<rect x="0" y="58" width="200" height="7" fill="' + P + '"/>';
      case 'heart':
        return '<path transform="translate(100 169) scale(.72) translate(-100 -160)" d="M100 182 C70 164 64 146 74 138 C84 130 96 138 100 146 C104 138 116 130 126 138 C136 146 130 164 100 182Z" fill="' + P + '"/>';
      case 'star':
        return '<polygon points="' + starPts(100, 166, 19, 9, 5) + '" fill="' + P + '" stroke="' + P + '" stroke-width="3" stroke-linejoin="round"/>';
      case 'patches':
        return '<path d="M20 90 C20 62 50 44 76 52 C84 70 70 86 58 94 C44 104 28 108 20 90Z" fill="' + P + '"/>' +
               '<path d="M200 176 C180 190 140 190 128 168 C130 150 160 144 182 150 C196 154 200 164 200 176Z" fill="' + P + '"/>';
      case 'sprinkles':
        return [[50,96,20],[150,90,-30],[40,140,-10],[160,138,35],[72,166,40],[128,168,-25],[100,60,15],[60,64,-35],[142,62,25]]
          .map(function (c) { return '<rect x="-8" y="-3" width="16" height="6" rx="3" fill="' + P + '" transform="translate(' + c[0] + ' ' + c[1] + ') rotate(' + c[2] + ')"/>'; }).join('');
    }
    return '';
  }
  function starPts(cx, cy, R, r, n) {
    var pts = [];
    for (var i = 0; i < n * 2; i++) {
      var a = -Math.PI / 2 + i * Math.PI / n, rad = i % 2 ? r : R;
      pts.push(num(cx + Math.cos(a) * rad) + ',' + num(cy + Math.sin(a) * rad));
    }
    return pts.join(' ');
  }

  /* ---------- 表情 ---------- */
  var S = 'fill="none" stroke="' + INK + '" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"';
  function eye(x, y, rx, ry) {
    return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" fill="' + INK + '"/>' +
           '<circle cx="' + (x - 2.2) + '" cy="' + (y - 3.2) + '" r="2.6" fill="#fff"/>';
  }
  function cheeks() {
    return '<ellipse cx="48" cy="128" rx="11" ry="7" fill="' + CHEEK + '" opacity=".55"/>' +
           '<ellipse cx="152" cy="128" rx="11" ry="7" fill="' + CHEEK + '" opacity=".55"/>';
  }
  var SMILE = '<path d="M89 128 Q100 140 111 128" ' + S + '/>';
  function openMouth(w) {
    var x1 = 100 - w, x2 = 100 + w;
    return '<path d="M' + x1 + ' 124 Q100 156 ' + x2 + ' 124 Z" fill="' + INK + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
           '<ellipse cx="100" cy="140" rx="' + (w * 0.5) + '" ry="4.5" fill="#FF8FA3"/>';
  }
  function sparkle(x, y, s) {
    return '<path d="M' + x + ' ' + (y - s) + ' Q' + x + ' ' + y + ' ' + (x + s) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y + s) +
           ' Q' + x + ' ' + y + ' ' + (x - s) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y - s) + 'Z" fill="#FFD93D" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/>';
  }
  function faceSvg(id) {
    switch (id) {
      case 'wink':
        return cheeks() + '<path d="M58 114 Q70 102 82 114" ' + S + '/>' + eye(130, 112, 6.5, 9) +
               '<path d="M88 126 Q94 137 100 128 Q106 137 112 126" ' + S + '/>';
      case 'cheer':
        return cheeks() + '<path d="M60 100 L82 112 L60 124" ' + S + '/><path d="M140 100 L118 112 L140 124" ' + S + '/>' + openMouth(15);
      case 'sleepy':
        return cheeks() + '<path d="M58 110 Q70 122 82 110" ' + S + '/><path d="M118 110 Q130 122 142 110" ' + S + '/>' +
               '<ellipse cx="100" cy="133" rx="4.5" ry="5.5" fill="' + INK + '"/>' +
               '<path d="M148 66 h14 l-14 15 h14" fill="none" stroke="' + INK + '" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>';
      case 'think':
        return cheeks() + eye(72, 108, 6.5, 8.5).replace('r="2.6"', 'r="2.6"') + eye(132, 108, 6.5, 8.5) +
               '<path d="M58 92 L84 90" ' + S + '/><path d="M118 82 Q132 76 144 88" ' + S + '/>' +
               '<path d="M90 133 Q96 128 102 133 Q108 138 112 131" ' + S + '/>' +
               '<circle cx="152" cy="52" r="3.5" fill="#fff" stroke="' + INK + '" stroke-width="2.5"/>' +
               '<circle cx="162" cy="40" r="5" fill="#fff" stroke="' + INK + '" stroke-width="2.5"/>' +
               '<circle cx="178" cy="24" r="8" fill="#fff" stroke="' + INK + '" stroke-width="2.5"/>';
      case 'surprised':
        return cheeks() +
               '<circle cx="70" cy="110" r="10" fill="#fff" stroke="' + INK + '" stroke-width="3.5"/><circle cx="70" cy="111" r="4.5" fill="' + INK + '"/>' +
               '<circle cx="130" cy="110" r="10" fill="#fff" stroke="' + INK + '" stroke-width="3.5"/><circle cx="130" cy="111" r="4.5" fill="' + INK + '"/>' +
               '<path d="M58 88 Q70 80 82 88" ' + S + '/><path d="M118 88 Q130 80 142 88" ' + S + '/>' +
               '<ellipse cx="100" cy="134" rx="7.5" ry="10" fill="' + INK + '"/>' +
               '<path d="M170 80 L182 74 M172 94 L186 94" fill="none" stroke="' + INK + '" stroke-width="3.5" stroke-linecap="round"/>' +
               '<path d="M30 80 L18 74 M28 94 L14 94" fill="none" stroke="' + INK + '" stroke-width="3.5" stroke-linecap="round"/>';
      case 'correct':
        return cheeks() +
               '<polygon points="' + starPts(70, 112, 13, 6, 5) + '" fill="' + INK + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/>' +
               '<polygon points="' + starPts(130, 112, 13, 6, 5) + '" fill="' + INK + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/>' +
               openMouth(17) + sparkle(24, 60, 11) + sparkle(178, 70, 13) + sparkle(168, 36, 7);
      case 'wrong':
        return cheeks() + eye(72, 114, 6.5, 8.5) + eye(128, 114, 6.5, 8.5) +
               '<path d="M56 98 L82 88" ' + S + '/><path d="M144 98 L118 88" ' + S + '/>' +
               '<path d="M89 140 Q100 126 111 140" ' + S + '/>' +
               '<path d="M136 126 Q130 138 136 144 Q142 138 136 126Z" fill="#7FD1FF" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/>';
      case 'idle':
      default:
        return cheeks() + eye(70, 112, 6.5, 9) + eye(130, 112, 6.5, 9) + SMILE;
    }
  }

  /* ---------- 配件：前五名王冠（歪戴在頭上，不擋臉與嫩芽）---------- */
  var CROWNS = {
    gold:   { fill: '#FFD93D', gem: '#E5603C', name: '金王冠' },
    silver: { fill: '#E3E7F2', gem: '#4A74DE', name: '銀王冠' },
    bronze: { fill: '#E8A068', gem: '#5CBF8F', name: '銅王冠' }
  };
  function crownSvg(kind) {
    var c = CROWNS[kind]; if (!c) return '';
    return '<g transform="translate(24 36) rotate(-22) scale(1.35)">' +
      '<path d="M0 30 L-2 6 L11 17 L21 0 L31 17 L44 6 L42 30 Z" fill="' + c.fill + '" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"/>' +
      '<rect x="0" y="24" width="42" height="6" fill="' + mix(c.fill, INK, 0.18) + '"/>' +
      '<circle cx="21" cy="19" r="3.6" fill="' + c.gem + '" stroke="' + INK + '" stroke-width="1.8"/>' +
      '<circle cx="21" cy="0" r="2.6" fill="' + c.fill + '" stroke="' + INK + '" stroke-width="2"/></g>';
  }

  /* ---------- 組合 ---------- */
  var _uid = 0;
  /**
   * render({color, pattern, face, size, shadow, title, uid, bg})
   *  color:   0–9 或 PALETTE id；pattern: 0–5 或 PATTERNS id；face: FACES id
   *  size:    輸出 width/height（px，預設 200；傳 null 則不寫，交給 CSS）
   *  shadow:  是否畫地面陰影（預設 true）
   *  title:   無障礙名稱（預設 altText）；傳 '' 則視為裝飾 aria-hidden
   *  accessory: 'gold' | 'silver' | 'bronze'（前五名王冠；4、5 名建議不戴，改用名次徽章）
   *  uid:     clipPath id 前綴（同頁多隻請傳不同值；不傳會自動遞增）
   */
  function resolve(list, v) {
    if (typeof v === 'number') return list[((v % list.length) + list.length) % list.length];
    for (var i = 0; i < list.length; i++) if (list[i].id === v) return list[i];
    return list[0];
  }
  function render(o) {
    o = o || {};
    if (o.faceOnly) {
      var only = faceById(o.face || 'idle').id;
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">' + faceSvg(only) + '</svg>';
    }
    var col = resolve(PALETTE, o.color || 0), pat = resolve(PATTERNS, o.pattern || 0);
    var colIdx = PALETTE.indexOf(col), patIdx = PATTERNS.indexOf(pat);
    var face = o.face === 'none' ? null : faceById(o.face || 'idle').id;
    var bodyOnly = !!o.bodyOnly;
    var uid = o.uid != null ? String(o.uid) : 'm' + (++_uid);
    var size = o.size === undefined ? 200 : o.size;
    var title = o.title !== undefined ? o.title : altText({ color: colIdx, pattern: patIdx, face: face, nickname: o.nickname }) + (o.accessory && CROWNS[o.accessory] ? '，戴著' + CROWNS[o.accessory].name : '');
    var body = col.hex, shade = mix(body, '#7A5A8A', 0.22), patCol = patColor(body);
    var clipId = 'mc-' + uid;
    var BODY = 'M100 46 C150 46 184 76 184 116 C184 154 152 182 100 182 C48 182 16 154 16 116 C16 76 50 46 100 46Z';
    var out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"' + (size ? ' width="' + size + '" height="' + size + '"' : '') +
      (title ? ' role="img" aria-label="' + esc(title) + '"' : ' aria-hidden="true"') + '>');
    if (title) out.push('<title>' + esc(title) + '</title>');
    out.push('<defs><clipPath id="' + clipId + '"><path d="' + BODY + '"/></clipPath></defs>');
    if (!bodyOnly && o.shadow !== false) out.push('<ellipse cx="100" cy="188" rx="72" ry="8" fill="#2B1F3A" opacity=".22"/>');
    if (!bodyOnly) {
      out.push('<ellipse cx="66" cy="182" rx="17" ry="9" fill="' + shade + '" stroke="' + INK + '" stroke-width="5"/>');
      out.push('<ellipse cx="134" cy="182" rx="17" ry="9" fill="' + shade + '" stroke="' + INK + '" stroke-width="5"/>');
      out.push('<path d="M100 48 Q98 34 100 24" fill="none" stroke="' + INK + '" stroke-width="9" stroke-linecap="round"/>' +
               '<path d="M100 48 Q98 34 100 24" fill="none" stroke="#6FCB8C" stroke-width="4" stroke-linecap="round"/>' +
               '<path d="M100 28 C86 30 76 20 74 10 C88 8 98 16 100 28Z" fill="#6FCB8C" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"/>' +
               '<path d="M100 28 C114 30 124 20 126 10 C112 8 102 16 100 28Z" fill="#6FCB8C" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"/>');
    }
    out.push('<path d="' + BODY + '" fill="' + body + '"/>');
    out.push('<g clip-path="url(#' + clipId + ')">' +
             '<ellipse cx="100" cy="192" rx="92" ry="34" fill="' + shade + '" opacity=".65"/>' +
             patternSvg(pat.id, patCol, uid) + '</g>');
    if (!bodyOnly) out.push('<path d="' + BODY + '" fill="none" stroke="' + INK + '" stroke-width="5" stroke-linejoin="round"/>');
    out.push('<ellipse cx="54" cy="76" rx="15" ry="8" fill="#fff" opacity=".6" transform="rotate(-32 54 76)"/>');
    out.push('<circle cx="76" cy="62" r="3.5" fill="#fff" opacity=".6"/>');
    if (face) out.push('<g>' + faceSvg(face) + '</g>');
    if (!bodyOnly && o.accessory) out.push(crownSvg(o.accessory));
    out.push('</svg>');
    return out.join('');
  }

  return { render: render, assign: assign, altText: altText, PALETTE: PALETTE, PATTERNS: PATTERNS, FACES: FACES,
           BASE_FACES: BASE_FACES, CROWNS: CROWNS, INK: INK, _fnv: fnv };
});
