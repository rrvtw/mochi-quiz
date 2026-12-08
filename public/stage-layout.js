/*!
 * stage-layout.js — 糰子快答 投影舞台「站位排列」純函式（UMD，無依賴）
 * 兩套座標：
 *   disc（主版本，3D 俯視）：地面圓形選項區 + 中央等待區，同區糰糰以向日葵螺旋擠成一群。單位＝「糰糰直徑 D=1」。
 *   rect（降級／2D fallback）：矩形站位區 + 網格（中心向外）排列，單位＝像素（1920×1080 設計稿）。
 * 所有函式皆為純函式、決定性（同輸入同輸出），可在伺服器或瀏覽器執行。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StageLayout = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ZONE_META = {
    A: { shape: 'star',    color: '#F5A623', ink: '#3A2A4A', name: 'A' },
    B: { shape: 'heart',   color: '#6E49C9', ink: '#FFFFFF', name: 'B' },
    C: { shape: 'hexagon', color: '#1B74BE', ink: '#FFFFFF', name: 'C' },
    D: { shape: 'drop',    color: '#17784F', ink: '#FFFFFF', name: 'D' },
    O: { shape: 'ring',    color: '#2A5FC4', ink: '#FFFFFF', name: 'O' },
    X: { shape: 'cross',   color: '#C2401C', ink: '#FFFFFF', name: 'X' }
  };

  function hash(str) { var h = 0x811c9dc5; str = String(str); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
  function unit(str, salt) { return (hash(str + ':' + salt) % 10000) / 10000; } // 0..1 決定性亂數
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* =====================================================================
   * 一、DISC（3D 俯視主版本）
   * ===================================================================== */
  var SPACING = 0.88;                       // 相鄰糰糰中心距 ≈ 0.88 直徑（略重疊，像參考圖的一團）
  var GOLDEN = Math.PI * (3 - Math.sqrt(5)); // 137.508°
  var VOGEL_C = SPACING / Math.sqrt(2 * Math.PI / Math.sqrt(3)); // r = c·√i 使密度≈六角緊密排列（≈0.463）
  var MIN_SCALE = 0.62;
  var MAX_SCALE = 2.15;

  /** 地面幾何（單位：糰糰直徑）。x 向右，z 朝觀眾（螢幕下方）。 */
  function discGeometry(mode) {
    var z = {}, hub, ground, camera;
    if (mode === 'ox') {
      z.O = { x: -6.0, z: 0, r: 3.9 };
      z.X = { x: 6.0, z: 0, r: 3.9 };
      hub = { x: 0, z: 0, r: 2.0 };
      ground = { w: 28, d: 12 };
      camera = { fov: 26, elevationDeg: 50, distance: 26, target: [1.2, 0, 0.5] };
    } else {
      z.A = { x: -7.2, z: -3.1, r: 2.9 };
      z.B = { x: 7.2, z: -3.1, r: 2.9 };
      z.C = { x: -7.2, z: 3.1, r: 2.9 };
      z.D = { x: 7.2, z: 3.1, r: 2.9 };
      hub = { x: 0, z: 0, r: 2.6 };
      ground = { w: 28, d: 14 };
      camera = { fov: 26, elevationDeg: 50, distance: 26, target: [1.2, 0, 0.6] };
    }
    Object.keys(z).forEach(function (k) { z[k].id = k; z[k].color = ZONE_META[k].color; z[k].shape = ZONE_META[k].shape; });
    hub.id = 'hub';
    return { mode: mode === 'ox' ? 'ox' : 'abcd', hub: hub, zones: z, ground: ground, camera: camera, mascotD: 1 };
  }

  /** 該圓區放得下 n 隻的最大縮放（≤1）。R_use = 0.94R。 */
  function fitScale(n, R) {
    if (n <= 0) return 1;
    var span = Math.sqrt(Math.max(0.5, n - 0.5));
    // 讓這一團的外緣貼近圓區，身體可以稍微交疊，看起來飽滿。
    var fill = (R * 0.78) / (VOGEL_C * span);
    var fit = (R * 0.96) / (VOGEL_C * span + 0.2);
    return clamp(Math.min(fill, fit), MIN_SCALE, MAX_SCALE);
  }

  /**
   * 一群 n 隻的相對座標（以圓心為原點），依「抵達順序」i=0..n-1：先到者在中央，後到者向外螺旋。
   * ids 用於決定性抖動（讓群聚看起來自然）。含簡單碰撞分離，保證在圓內且互不嚴重重疊。
   */
  function clusterPositions(n, R, scale, ids) {
    var s = scale == null ? fitScale(n, R) : scale, c = VOGEL_C * s, pts = [], i;
    var limit = Math.max(R * 0.42, R * 0.9 - 0.38 * s);
    for (i = 0; i < n; i++) {
      var id = ids ? ids[i] : i;
      var r = c * Math.sqrt(i + 0.5), a = i * GOLDEN + unit(id, 'a') * 0.5;
      r += (unit(id, 'r') - 0.5) * 0.10 * s;
      pts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r });
    }
    // 依序放置：新來的只會避開「先到者」，先到者位置不受後來者影響（同縮放下穩定）
    var minD = 0.72 * s, it, j, k;
    for (k = 1; k < n; k++) {
      for (it = 0; it < 12; it++) {
        var moved = false;
        for (j = 0; j < k; j++) {
          var dx = pts[k].x - pts[j].x, dz = pts[k].z - pts[j].z, d = Math.sqrt(dx * dx + dz * dz);
          if (d < minD) { if (d < 1e-6) { dx = 1; dz = 0; d = 1; } pts[k].x += dx / d * (minD - d); pts[k].z += dz / d * (minD - d); moved = true; }
        }
        var rr = Math.sqrt(pts[k].x * pts[k].x + pts[k].z * pts[k].z);
        if (rr > limit) { pts[k].x *= limit / rr; pts[k].z *= limit / rr; }
        if (!moved) break;
      }
    }
    if (n > 1) {
      var maxR = 0;
      for (i = 0; i < n; i++) maxR = Math.max(maxR, Math.hypot(pts[i].x, pts[i].z));
      var target = Math.max(0.2, limit * 0.98);
      if (maxR > 0.05 && target > maxR * 1.05) {
        var gain = Math.min(target / maxR, 2.8);
        for (i = 0; i < n; i++) { pts[i].x *= gain; pts[i].z *= gain; }
      }
    }
    return pts;
  }

  /**
   * layoutDisc({mode, players, prevScale, sticky})
   *  players: [{id, zone: 'A'|'B'|'C'|'D'|'O'|'X'|null, seq, joinSeq, online}]
   *    zone=null → 等待區；seq＝本題抵達順序（越小越早，只在已站區的人有意義）；joinSeq＝加入順序（等待區排序用）
   *  回傳 { geometry, scale, overflow, counts:{hub,A,..}, positions:{id:{x,z,region,index}} }
   *  scale 為全場統一縮放（取各區最小，避免大小不一）；sticky+prevScale＝同一題內只縮不放（避免抖動）。
   */
  function layoutDisc(opts) {
    var g = discGeometry(opts.mode), players = opts.players || [];
    var groups = { hub: [] }; Object.keys(g.zones).forEach(function (k) { groups[k] = []; });
    players.forEach(function (p) { var k = p.zone && groups[p.zone] ? p.zone : 'hub'; groups[k].push(p); });
    var zoneOccupied = Object.keys(g.zones).some(function (k) { return groups[k].length > 0; });
    var s = MAX_SCALE, counts = {}, overflow = false;
    Object.keys(groups).forEach(function (k) {
      counts[k] = groups[k].length;
      if (!groups[k].length) return;
      if (k === 'hub' && opts.ignoreHub && zoneOccupied) return;
      var R = k === 'hub' ? g.hub.r : g.zones[k].r;
      var zonesN = Math.max(1, Object.keys(g.zones).length);
      var planned = Math.max(groups[k].length, Math.ceil((players.length || 1) / zonesN));
      var fs = fitScale(Math.max(groups[k].length, Math.min(planned, 18)), R);
      if (groups[k].length && VOGEL_C * 0 + (R * 0.94) / (VOGEL_C * Math.sqrt(Math.max(0.5, groups[k].length - 0.5)) + 0.56) < MIN_SCALE) overflow = true;
      s = Math.min(s, fs);
    });
    if (opts.sticky && opts.prevScale) s = Math.min(s, opts.prevScale);
    var positions = {};
    Object.keys(groups).forEach(function (k) {
      var arr = groups[k].slice().sort(function (a, b) {
        var ka = k === 'hub' ? (a.joinSeq != null ? a.joinSeq : 0) : (a.seq != null ? a.seq : 0);
        var kb = k === 'hub' ? (b.joinSeq != null ? b.joinSeq : 0) : (b.seq != null ? b.seq : 0);
        return ka - kb || (a.id < b.id ? -1 : 1);
      });
      var c = k === 'hub' ? g.hub : g.zones[k];
      var pts = clusterPositions(arr.length, c.r, s, arr.map(function (p) { return p.id; }));
      arr.forEach(function (p, i) { positions[p.id] = { x: c.x + pts[i].x, z: c.z + pts[i].z, region: k, index: i }; });
    });
    return { geometry: g, scale: s, overflow: overflow, counts: counts, positions: positions };
  }

  /**
   * 暱稱標籤顯示規則（避免一團糰糰的名字全部疊在一起）：
   *  - items: [{id, nick, x, z, region, priority(0/1/2 越大越優先，如前五名/剛到達), seq}]
   *  - project(x, y, z) → {x, y} 螢幕座標（像素）；由 three.js 的 camera 提供
   *  - 規則：先依 priority 降冪，再依「越靠近鏡頭（z 越大）越優先」；以估計寬高做矩形不重疊貪婪挑選；
   *    每區至多 perRegion 個、全場至多 maxTotal 個；區內人數 ≤ soloMax 時全部顯示（若不重疊）。
   *  回傳被選中的 id 陣列（其餘隱藏，名單可在老師「學生名單」查看）。
   */
  function labelPlan(items, project, opts) {
    opts = opts || {};
    var font = opts.fontPx || 24, perRegion = opts.perRegion || 8, maxTotal = opts.maxTotal || 28, pad = opts.pad == null ? 4 : opts.pad;
    var yOff = opts.yOffset == null ? -70 : opts.yOffset;
    function estW(nick) { var w = 0; for (var i = 0; i < nick.length; i++) w += nick.charCodeAt(i) > 255 ? font : font * 0.58; return w + 22; }
    var order = items.slice().sort(function (a, b) { return ((b.priority || 0) - (a.priority || 0)) || (b.z - a.z) || ((a.seq || 0) - (b.seq || 0)); });
    var chosen = [], rects = [], perCount = {};
    order.forEach(function (it) {
      if (chosen.length >= maxTotal) return;
      if ((perCount[it.region] || 0) >= perRegion && !(it.priority >= 2)) return;
      var p = project(it.x, 0.9, it.z), w = estW(it.nick), h = font * 1.5;
      var r = { x: p.x - w / 2, y: p.y + yOff - h / 2, w: w, h: h };
      for (var i = 0; i < rects.length; i++) { var q = rects[i]; if (r.x < q.x + q.w + pad && r.x + r.w + pad > q.x && r.y < q.y + q.h + pad && r.y + r.h + pad > q.y) return; }
      rects.push(r); chosen.push(it.id); perCount[it.region] = (perCount[it.region] || 0) + 1;
    });
    return chosen;
  }

  /* =====================================================================
   * 二、RECT（2D 降級版；1920×1080 設計稿，單位 px）
   * ===================================================================== */
  /** 版面：問題帶 130 px、控制列 96 px；場地 = 1840 × 758；ABCD：四角站位區＋中央等待區 */
  function rectGeometry(mode) {
    var top = 80 + 130 + 8, left = 40, W = 1840, H = 758;
    if (mode === 'ox') {
      return { mode: 'ox', field: { x: left, y: top, w: W, h: H },
        hub: { x: left + 660 + 20, y: top, w: 480, h: H, headerH: 0 },
        zones: { O: { x: left, y: top, w: 660, h: H, headerH: 90 }, X: { x: left + 660 + 20 + 480 + 20, y: top, w: 660, h: H, headerH: 90 } } };
    }
    var zw = 640, zh = (H - 16) / 2, hubW = W - 2 * zw - 40;
    return { mode: 'abcd', field: { x: left, y: top, w: W, h: H },
      hub: { x: left + zw + 20, y: top, w: hubW, h: H, headerH: 0 },
      zones: { A: { x: left, y: top, w: zw, h: zh, headerH: 64 }, B: { x: left + zw + 20 + hubW + 20, y: top, w: zw, h: zh, headerH: 64 },
               C: { x: left, y: top + zh + 16, w: zw, h: zh, headerH: 64 }, D: { x: left + zw + 20 + hubW + 20, y: top + zh + 16, w: zw, h: zh, headerH: 64 } } };
  }
  function labelFont(cw) { return cw >= 130 ? 26 : cw >= 100 ? 22 : cw >= 80 ? 20 : cw >= 64 ? 18 : 16; }
  /** 暱稱依格寬截斷（CJK 全形＝font，其他≈0.58 font），超出加 … */
  function labelFor(nick, cellW, font) {
    var w = 0, out = '', i, ch, cw;
    for (i = 0; i < nick.length; i++) { ch = nick.charAt(i); cw = ch.charCodeAt(0) > 255 ? font : font * 0.58; if (w + cw > cellW + 6) { return out.length > 1 ? out.slice(0, -1) + '…' : out + '…'; } out += ch; w += cw; }
    return out;
  }
  /** 區內最大 m（糰糰邊長）使 n 隻放得下；回傳 {m,cols,rows,cw,ch,font} 或 null */
  function fitRect(w, h, n, mMax, mMin) {
    for (var m = mMax; m >= mMin; m -= 2) {
      var cw = Math.round(m * 1.1), font = labelFont(cw), ch = Math.round(m * 0.92 + font * 1.3);
      var cols = Math.floor(w / cw), rows = Math.floor(h / ch);
      if (cols * rows >= n) return { m: m, cols: cols, rows: rows, cw: cw, ch: ch, font: font };
    }
    return null;
  }
  /** 格位：由區中心向外排序（先到者靠中央），回傳 slot 中心座標陣列 */
  function rectSlots(rect, fit) {
    var bodyY = rect.y + (rect.headerH || 0), bodyH = rect.h - (rect.headerH || 0);
    var gw = fit.cols * fit.cw, gh = fit.rows * fit.ch, ox = rect.x + (rect.w - gw) / 2, oy = bodyY + (bodyH - gh) / 2, cells = [];
    for (var r = 0; r < fit.rows; r++) for (var c = 0; c < fit.cols; c++) cells.push({ x: ox + c * fit.cw + fit.cw / 2, y: oy + r * fit.ch + fit.ch / 2, r: r, c: c });
    var cx = rect.x + rect.w / 2, cy = bodyY + bodyH / 2;
    cells.sort(function (a, b) { var da = Math.pow(a.x - cx, 2) + Math.pow((a.y - cy) * 1.2, 2), db = Math.pow(b.x - cx, 2) + Math.pow((b.y - cy) * 1.2, 2); return da - db || a.r - b.r || a.c - b.c; });
    return cells;
  }
  /**
   * layoutRect({mode, players, prevM, sticky})：全場統一 m（取各區最小；同題只縮不放）。
   * 某區放不下 mMin(44) → 該區向等待區借地（橫向擴張最多 claim px）；仍不行 → m 降到 36；overflow=true。
   */
  function layoutRect(opts) {
    var g = rectGeometry(opts.mode), players = opts.players || [], mMax = opts.mMax || 110, claim = opts.claim || 300;
    var groups = { hub: [] }; Object.keys(g.zones).forEach(function (k) { groups[k] = []; });
    players.forEach(function (p) { groups[p.zone && groups[p.zone] ? p.zone : 'hub'].push(p); });
    var rects = { hub: g.hub }; Object.keys(g.zones).forEach(function (k) { rects[k] = g.zones[k]; });
    function bodyOf(r) { return { w: r.w, h: r.h - (r.headerH || 0) }; }
    function compute() {
      var m = mMax, ok = true;
      Object.keys(groups).forEach(function (k) {
        var b = bodyOf(rects[k]), f = fitRect(b.w, b.h, groups[k].length, mMax, 36);
        if (!f) { ok = false; m = 36; } else m = Math.min(m, f.m);
      });
      return { m: m, ok: ok };
    }
    var res = compute(), expanded = {};
    if (res.m < 44) {
      Object.keys(g.zones).forEach(function (k) {
        var b = bodyOf(g.zones[k]), f = fitRect(b.w, b.h, groups[k].length, mMax, 44);
        if (!f) { // 往等待區方向擴張
          var z = g.zones[k], left = z.x < g.hub.x, nz = { x: left ? z.x : z.x - claim, y: z.y, w: z.w + claim, h: z.h, headerH: z.headerH };
          rects[k] = nz; expanded[k] = true;
          rects.hub = { x: g.hub.x + (left ? claim : 0), y: g.hub.y, w: g.hub.w - claim, h: g.hub.h, headerH: 0 };
        }
      });
      res = compute();
    }
    var m = res.m; if (opts.sticky && opts.prevM) m = Math.min(m, opts.prevM);
    var positions = {}, fits = {};
    Object.keys(groups).forEach(function (k) {
      var arr = groups[k].slice().sort(function (a, b) { var ka = k === 'hub' ? (a.joinSeq || 0) : (a.seq || 0), kb = k === 'hub' ? (b.joinSeq || 0) : (b.seq || 0); return ka - kb || (a.id < b.id ? -1 : 1); });
      var b = bodyOf(rects[k]), f = fitRect(b.w, b.h, arr.length, m, Math.min(m, 36)) || fitRect(b.w, b.h, arr.length, m, 20) || { m: 20, cols: Math.floor(b.w / 22), rows: Math.floor(b.h / 40), cw: 22, ch: 40, font: 16 };
      f.m = m; f.cw = Math.round(m * 1.1); f.font = labelFont(f.cw); f.ch = Math.round(m * 0.92 + f.font * 1.3); f.cols = Math.max(1, Math.floor(b.w / f.cw)); f.rows = Math.max(1, Math.floor(b.h / f.ch));
      fits[k] = f;
      var slots = rectSlots(rects[k], f);
      arr.forEach(function (p, i) { var s = slots[i] || slots[slots.length - 1]; positions[p.id] = { x: s.x, y: s.y, region: k, index: i, label: labelFor(p.nick || String(p.id), f.cw, f.font), font: f.font }; });
    });
    var counts = {}; Object.keys(groups).forEach(function (k) { counts[k] = groups[k].length; });
    return { geometry: g, rects: rects, expanded: expanded, m: m, overflow: !res.ok, counts: counts, positions: positions, fits: fits };
  }

  return { ZONE_META: ZONE_META, discGeometry: discGeometry, fitScale: fitScale, clusterPositions: clusterPositions, layoutDisc: layoutDisc, labelPlan: labelPlan,
           rectGeometry: rectGeometry, layoutRect: layoutRect, labelFor: labelFor, fitRect: fitRect, VOGEL_C: VOGEL_C, MIN_SCALE: MIN_SCALE };
});
