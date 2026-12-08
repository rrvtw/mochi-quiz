import { createStage3D } from './stage3d.js';
import { createStage2D } from './stage2d.js';

const code = (location.pathname.split('/').filter(Boolean)[1] || '').toUpperCase();
const token = localStorage.getItem(`mochi-quiz:host:${code}`) || '';
const denied = document.querySelector('[data-testid=host-denied]');
const app = document.querySelector('[data-testid=host-app]');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

if (!/^\d{6}$/.test(code) || !token) {
  denied.hidden = false;
  app.hidden = true;
} else {
  boot();
}

function webglAvailable() {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl') || probe.getContext('experimental-webgl');
    return Boolean(gl);
  } catch (err) {
    return false;
  }
}

async function boot() {
  const canvas = document.getElementById('stage3d');
  const flat = document.getElementById('stage2d');
  let stage = null;
  if (webglAvailable()) {
    try {
      stage = createStage3D(canvas);
    } catch (err) {
      stage = null;
    }
  }
  if (!stage) {
    canvas.hidden = true;
    stage = createStage2D(flat);
  }
  window.__stageApi = stage;
  document.querySelector('[data-testid=stage-wrap]').dataset.mode = stage.mode;

  const socket = window.io({
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    randomizationFactor: 0.4,
    timeout: 20000,
  });
  window.__mochiSocket = socket;
  let state = null;
  let skew = 0;
  let confirmResolve = null;

  const els = {
    prompt: document.querySelector('[data-testid=prompt]'),
    qnum: document.querySelector('[data-testid=qnum]'),
    ready: document.querySelector('[data-testid=ready]'),
    counts: document.querySelector('[data-testid=countbar]'),
    answered: document.querySelector('[data-testid=answered-count]'),
    clock: document.querySelector('[data-testid=clock]'),
    qr: document.querySelector('[data-testid=qr]'),
    url: document.querySelector('[data-testid=join-url]'),
    code: document.querySelector('[data-testid=room-code]'),
    names: document.querySelector('[data-testid=nickname-list]'),
    top5: document.querySelector('[data-testid=top5]'),
    board: document.querySelector('[data-testid=leaderboard]'),
    correct: document.querySelector('[data-testid=correct-banner]'),
    movement: document.querySelector('[data-testid=movement-toggle]'),
    chat: document.querySelector('[data-testid=chat-toggle]'),
    danmaku: document.querySelector('[data-testid=danmaku]'),
    start: document.querySelector('[data-testid=start]'),
    close: document.querySelector('[data-testid=close]'),
    next: document.querySelector('[data-testid=next]'),
    end: document.querySelector('[data-testid=end-class]'),
    leave: document.querySelector('[data-testid=leave]'),
    bar: document.querySelector('[data-testid=hostbar]'),
    conn: document.querySelector('[data-testid=conn]'),
    connText: document.querySelector('[data-testid=conn-text]'),
    connNote: document.querySelector('[data-testid=conn-note]'),
    confirm: document.querySelector('[data-testid=confirm]'),
    confirmText: document.querySelector('[data-testid=confirm-text]'),
    confirmOk: document.querySelector('[data-testid=confirm-ok]'),
    confirmCancel: document.querySelector('[data-testid=confirm-cancel]'),
    phase: document.body,
  };

  els.code.textContent = `房間 ${code}`;
  const qrRoom = document.querySelector('.qr-room');
  if (qrRoom) qrRoom.textContent = `房間 ${code}`;
  const card = await fetch(`/api/rooms/${code}/card`).then((r) => r.json());
  if (card.qrDataUrl) {
    els.qr.src = card.qrDataUrl;
    els.url.textContent = card.joinUrl.replace(/^https?:\/\//, '');
    els.url.dataset.full = card.joinUrl;
  }

  const pending = [];
  let joined = false;
  function showConn(message, note) {
    els.conn.hidden = false;
    els.connText.textContent = message;
    els.connNote.hidden = !note;
    if (note) els.connNote.textContent = note;
  }
  function hideConn() {
    els.conn.hidden = true;
    els.connNote.hidden = true;
  }
  function dropBuffer() {
    if (socket.sendBuffer) socket.sendBuffer.length = 0;
  }
  function sendHost(event, payload) {
    if (!socket.connected || !joined) {
      pending.push({ event, payload });
      showConn('連線中斷，重新連線中…', '尚未連線，恢復後會送出');
      return;
    }
    socket.timeout(8000).emit(event, payload || {}, (err, res) => {
      if (!err && res && res.ok) return;
      if (err || (res && res.error && res.error.code === 'BAD_HOST')) {
        pending.push({ event, payload });
        if (!socket.connected) showConn('連線中斷，重新連線中…', '尚未連線，恢復後會送出');
      }
    });
  }
  function flushHost() {
    const jobs = pending.splice(0, pending.length);
    for (const job of jobs) sendHost(job.event, job.payload);
  }
  function joinHost() {
    socket.timeout(8000).emit('host:join', { roomCode: code, hostToken: token }, (err, res) => {
      if (err || !res || !res.ok) {
        joined = false;
        const gone = res && res.error && res.error.code === 'ROOM_NOT_FOUND';
        if (gone) {
          pending.splice(0, pending.length);
          socket.io.opts.reconnection = false;
          showConn('房間已不存在，請回首頁重開');
          socket.disconnect();
          return;
        }
        showConn('連線中斷，重新連線中…');
        return;
      }
      joined = true;
      hideConn();
      flushHost();
    });
  }
  socket.on('reconnect_attempt', dropBuffer);
  socket.on('connect', () => {
    dropBuffer();
    joined = false;
    joinHost();
  });
  socket.on('disconnect', () => {
    joined = false;
    dropBuffer();
    showConn('連線中斷，重新連線中…', pending.length ? '尚未連線，恢復後會送出' : '');
  });
  socket.on('connect_error', () => {
    showConn('連線中斷，重新連線中…');
  });
  const flying = [];
  const laneReady = [];
  function clearDanmaku() {
    flying.splice(0, flying.length);
    els.danmaku.replaceChildren();
  }
  function spawnDanmaku(line) {
    if (!line || state && state.chatOn === false) return;
    const font = parseFloat(getComputedStyle(els.danmaku).fontSize) || 48;
    const band = els.danmaku.clientHeight || 176;
    const lanes = Math.max(2, Math.floor(band / (font + 6)));
    const pitch = band / lanes;
    while (laneReady.length < lanes) laneReady.push(0);
    const el = document.createElement('div');
    el.className = 'danmaku-line';
    el.textContent = line.text;
    els.danmaku.appendChild(el);
    let lane = 0;
    for (let i = 1; i < laneReady.length; i += 1) {
      if (laneReady[i] < laneReady[lane]) lane = i;
    }
    el.style.top = `${lane * pitch}px`;
    const width = el.offsetWidth;
    const view = els.danmaku.clientWidth;
    const speed = 220;
    const now = performance.now();
    const wait = Math.max(0, laneReady[lane] - now);
    const extra = (wait / 1000) * speed;
    laneReady[lane] = now + wait + ((width + 72) / speed) * 1000;
    flying.push({ el, start: now, width, view, speed, extra });
  }
  function tickDanmaku(now) {
    requestAnimationFrame(tickDanmaku);
    for (let i = flying.length - 1; i >= 0; i -= 1) {
      const item = flying[i];
      const x = item.view + (item.extra || 0) - ((now - item.start) / 1000) * item.speed;
      item.el.style.transform = `translate3d(${x}px,0,0)`;
      if (x < -item.width - 8) {
        item.el.remove();
        flying.splice(i, 1);
      }
    }
  }
  requestAnimationFrame(tickDanmaku);
  socket.on('chat:line', (line) => spawnDanmaku(line));

  socket.on('room:state', (next) => {
    state = next;
    skew = next.serverNow - Date.now();
    window.__mochiLog = window.__mochiLog || [];
    window.__mochiLog.push(next);
    try { stage.setState(next); } catch (err) { console.error(err); }
    paint(next);
  });
  if (socket.connected) joinHost();

  function remain(target) {
    if (!target) return 0;
    return Math.max(0, target - (Date.now() + skew));
  }

  function paint(s) {
    els.phase.dataset.phase = s.phase;
    const locked = !s.canSetMovement;
    const chatOn = s.chatOn !== false;
    els.chat.classList.toggle('on', chatOn);
    els.danmaku.classList.toggle('off', !chatOn);
    if (!chatOn) clearDanmaku();
    const live = s.placementMode !== 'deferred';
    els.movement.querySelectorAll('button').forEach((btn) => {
      btn.disabled = locked;
      btn.classList.toggle('on', btn.dataset.mode === (live ? 'live' : 'deferred'));
    });
    els.start.hidden = !s.canStart;
    els.close.hidden = !s.canClose;
    els.next.hidden = !(s.canNext || s.canFinish);
    els.next.textContent = s.canFinish ? '查看總結' : '下一題';
    els.end.hidden = !s.canEnd || s.phase === 'lobby';
    els.leave.hidden = s.phase !== 'ended';
    els.names.innerHTML = (s.students || []).map((st) => (
      `<span class="${st.online ? '' : 'off'}">${esc(st.nickname)}</span>`
    )).join('');

    els.prompt.hidden = s.phase === 'ended';
    els.qnum.textContent = s.phase === 'lobby' || s.questionIndex == null || s.questionIndex < 0
      ? ''
      : `第 ${s.questionIndex + 1} / ${s.questionCount} 題`;
    const online = (s.students || []).filter((st) => st.online).length;
    if (s.phase === 'lobby') {
      els.prompt.textContent = '掃碼加入';
      els.ready.hidden = true;
      els.answered.textContent = `已加入 ${s.studentCount} / ${s.capacity}`;
      els.counts.innerHTML = '';
    } else if (s.phase === 'ready') {
      els.prompt.textContent = '預備';
      els.ready.hidden = false;
      els.ready.textContent = `預備 ${Math.ceil(remain(s.readyEndsAt) / 1000)}`;
      els.answered.textContent = '預備中';
      els.counts.innerHTML = '';
    } else if (s.phase === 'ended') {
      els.ready.hidden = true;
      els.answered.textContent = '課堂已結束';
      els.counts.innerHTML = '';
    } else {
      els.ready.hidden = true;
      const long = (s.question?.prompt || '').length > 28;
      const showAnswer = s.phase === 'reveal' && s.question && s.question.correctOptionId;
      if (showAnswer) {
        const id = s.question.correctOptionId;
        const word = id === 'O' ? '對' : id === 'X' ? '錯' : ((s.question.options || []).find((o) => o.id === id)?.label || '');
        const exp = s.question.explanation ? `<span class="exp">${esc(s.question.explanation)}</span>` : '';
        els.prompt.innerHTML = `<span style="color:#17784F">✓ 正解：${esc(id)} ${esc(word)}</span>${exp}`;
      } else els.prompt.textContent = s.question?.prompt || '';
      els.prompt.classList.toggle('long', long);
      els.answered.textContent = `已作答 ${s.answeredCount} / ${s.answerDenom} · 在線 ${online}`;
      paintCounts(s);
    }

    const showAnswer = Boolean(s.question && s.question.correctOptionId);
    els.correct.hidden = !showAnswer || s.phase !== 'reveal';
    if (!els.correct.hidden) {
      const id = s.question.correctOptionId;
      const word = id === 'O' ? '對' : id === 'X' ? '錯' : ((s.question.options || []).find((o) => o.id === id)?.label || '');
      els.correct.textContent = `正解：${id}${word ? ` ${word}` : ''}`;
    }

    if (s.phase === 'reveal' && s.top5) {
      els.top5.hidden = false;
      const mini = (row) => {
        if (!window.Mochi || row.slot == null) return '';
        const ident = window.Mochi.assign(code, row.slot | 0);
        const crown = { 1: 'gold', 2: 'silver', 3: 'bronze' }[row.rank];
        return window.Mochi.render({
          color: ident.color, pattern: ident.pattern, face: 'cheer', size: 40,
          accessory: crown, uid: `t5${row.slot}`, title: '',
        });
      };
      els.top5.innerHTML = `<h2>前五名</h2>${s.top5.map((row) => (
        `<p><span class="mini">${mini(row)}</span><b>${row.rank}</b><span class="nick">${esc(row.nickname)}</span><span class="score">${row.totalScore}</span><em>+${row.questionScore}</em></p>`
      )).join('')}${s.tiedAtFifth ? `<p class="tie">第 5 名另有 ${s.tiedAtFifth} 位並列</p>` : ''}`;
    } else els.top5.hidden = true;

    if (s.phase === 'ended' && s.leaderboard) {
      els.board.hidden = false;
      const crowns = { 1: 'gold', 2: 'silver', 3: 'bronze' };
      const sumRight = s.leaderboard.reduce((n, row) => n + (row.correctCount || 0), 0);
      const avg = s.studentCount && s.questionCount ? Math.round((100 * sumRight) / (s.studentCount * s.questionCount)) : 0;
      const face = (row) => {
        if (!window.Mochi) return '';
        const ident = window.Mochi.assign(code, row.slot | 0);
        return window.Mochi.render({
          color: ident.color,
          pattern: ident.pattern,
          face: 'cheer',
          size: row.rank <= 3 ? 96 : 48,
          accessory: crowns[row.rank] || undefined,
          uid: `pod${row.slot}${row.rank}`,
          title: '',
        });
      };
      const pin = s.leaderboard.filter((row) => row.rank <= 5);
      els.board.innerHTML = `<h2>測驗完成</h2><p class="meta">${s.studentCount} 人 · ${s.questionCount} 題 · 平均答對 ${avg}%</p><div class="podium" data-testid="leaderboard-top">${
        pin.map((row) => `<article class="pod rank-${row.rank}"><b>${row.rank}</b>${face(row)}<span>${esc(row.nickname)}</span><strong>${row.totalScore}</strong></article>`).join('')
      }</div><ol class="full" data-testid="leaderboard-all">${s.leaderboard.map((row) => `<li data-rank="${row.rank}">${face(row)}<b>${row.rank}</b> ${esc(row.nickname)} <span>${row.totalScore}</span></li>`).join('')}</ol>`;
    } else els.board.hidden = true;
  }

  const SHAPE = {
  A: '<svg class="ic" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.5 14.8 8.7 21.5 9.4 16.5 13.9 17.9 20.5 12 17.1 6.1 20.5 7.5 13.9 2.5 9.4 9.2 8.7Z"/></svg>',
  B: '<svg class="ic" viewBox="0 0 24 24"><path fill="currentColor" d="M12 21C3 14.5 2.5 9 6 6.3 8.6 4.4 11 5.8 12 8 13 5.8 15.4 4.4 18 6.3 21.5 9 21 14.5 12 21Z"/></svg>',
  C: '<svg class="ic" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.5 20.2 7.25 20.2 16.75 12 21.5 3.8 16.75 3.8 7.25Z"/></svg>',
  D: '<svg class="ic" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.5C12 2.5 5 10 5 15a7 7 0 0 0 14 0C19 10 12 2.5 12 2.5Z"/></svg>',
  O: '<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="3.6"/></svg>',
  X: '<svg class="ic" viewBox="0 0 24 24"><path d="M5 5 19 19M19 5 5 19" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/></svg>',
};

function paintCounts(s) {
  if (!s.question || !s.question.options || (s.phase !== 'answering' && s.phase !== 'gathering' && s.phase !== 'reveal')) {
    els.counts.innerHTML = '';
    return;
  }
  const options = s.question.options;
  const colors = { A: '#F0A03C', B: '#7B61D6', C: '#3C8FD6', D: '#3AAA78', O: '#E36A45', X: '#4C92E0' };
  const wait = s.unanswered != null ? s.unanswered : Math.max(0, (s.answerDenom || 0) - (s.answeredCount || 0));
  const neutral = `<span class="share-seg" style="flex:1 1 0;background:#e4ddd4"></span>`;
  if (!s.counts) {
    els.counts.innerHTML = `<div class="sharebar"><div class="share-track">${neutral}</div></div>`;
    return;
  }
  const parts = options.map((o) => ({ id: o.id, n: s.counts[o.id] || 0, color: colors[o.id] || '#ccc' }));
  const total = parts.reduce((n, p) => n + p.n, 0) + wait;
  const ox = parts.length === 2;
  const icon = (id) => SHAPE[id] || '';
  const wide = (n) => total > 0 && n / total >= 0.1;
  const piece = (p) => {
    if (!p.n) return '';
    const inner = (!ox || p.wait) && wide(p.n)
      ? `<span class="share-in">${p.wait ? '' : icon(p.id)}<b data-testid="count-${p.id}">${p.n}</b></span>`
      : '';
    return `<span class="share-seg${p.wait ? ' wait' : ''}" style="flex:${p.n} ${p.n} 0px;background:${p.color}">${inner}</span>`;
  };
  const waitPart = { id: 'wait', n: wait, color: '#e4ddd4', wait: true };
  const seq = ox ? [parts[0], waitPart, parts[1]] : [...parts, waitPart];
  const segs = seq.map(piece).join('') || neutral;
  if (ox) {
    const [left, right] = parts;
    els.counts.innerHTML = `<div class="sharebar"><div class="share-row">
      <span class="share-end">${icon(left.id)}<b data-testid="count-${left.id}">${left.n}</b></span>
      <div class="share-track">${segs}</div>
      <span class="share-end"><b data-testid="count-${right.id}">${right.n}</b>${icon(right.id)}</span>
    </div></div>`;
    return;
  }
  els.counts.innerHTML = `<div class="sharebar"><div class="share-track">${segs}</div></div>`;
}

  setInterval(() => {
    if (!state) return;
    if (state.phase === 'ready') els.ready.textContent = `預備 ${Math.ceil(remain(state.readyEndsAt) / 1000)}`;
    if (state.phase === 'answering') {
      const sec = Math.max(0, Math.ceil(remain(state.closesAt) / 1000));
      const total = (state.question && state.question.timeLimitSec) || 20;
      const R = 52;
      const C = 2 * Math.PI * R;
      const frac = Math.max(0, Math.min(1, sec / total));
      const col = sec <= 5 ? '#E5603C' : sec <= 10 ? '#E0A800' : '#5B3FD1';
      els.clock.hidden = false;
      els.clock.innerHTML = `<svg viewBox="0 0 128 128"><circle cx="64" cy="64" r="${R}" fill="#fff" stroke="#e4def6" stroke-width="12"/><circle cx="64" cy="64" r="${R}" fill="none" stroke="${col}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(C * frac).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 64 64)"/><text x="64" y="78" text-anchor="middle" font-size="48" font-weight="800" fill="#2B1F4A">${sec}</text></svg>`;
    } else els.clock.hidden = true;
  }, 100);

  function ask(text, okLabel) {
    els.confirm.hidden = false;
    els.confirmText.textContent = text;
    els.confirmOk.textContent = okLabel;
    return new Promise((resolve) => { confirmResolve = resolve; });
  }
  els.confirmCancel.addEventListener('click', () => {
    els.confirm.hidden = true;
    confirmResolve?.(false);
  });
  els.confirmOk.addEventListener('click', () => {
    els.confirm.hidden = true;
    confirmResolve?.(true);
  });

  document.querySelector('[data-testid=names-toggle]').addEventListener('click', () => {
    els.names.hidden = !els.names.hidden;
  });
  els.chat.addEventListener('click', () => {
    if (!state) return;
    sendHost('host:chat', { enabled: state.chatOn === false });
  });
  els.movement.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-mode]');
    if (!btn || !state || !state.canSetMovement) return;
    sendHost('host:movement', { mode: btn.dataset.mode });
  });
  els.start.addEventListener('click', async () => {
    if (state && state.studentCount === 0) {
      const ok = await ask('還沒有人加入，確定開始？', '開始');
      if (!ok) return;
    }
    sendHost('host:start');
  });
  els.close.addEventListener('click', async () => {
    const ok = await ask('現在收答並公布？', '結束收答');
    if (!ok) return;
    sendHost('host:close');
  });
  els.next.addEventListener('click', () => sendHost('host:next'));
  els.end.addEventListener('click', async () => {
    const ok = await ask('結束整場並結算目前分數？', '結束整場');
    if (!ok) return;
    sendHost('host:end');
  });
  els.leave.addEventListener('click', () => { location.href = '/'; });

  document.addEventListener('keydown', (event) => {
    if (event.target && event.target.matches && event.target.matches('input, textarea')) return;
    if (event.key === 'Escape' && !els.confirm.hidden) {
      els.confirmCancel.click();
      return;
    }
    if ((event.key === 'Enter' || event.key === ' ') && !els.confirm.hidden) {
      event.preventDefault();
      els.confirmOk.click();
      return;
    }
    if (event.key === 'h' || event.key === 'H') {
      els.bar.classList.toggle('hidden');
      setTimeout(() => stage.resize(), 50);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const primary = [els.start, els.close, els.next, els.leave].find((b) => b && !b.hidden);
      primary?.click();
    }
  });

  const resize = () => stage.resize();
  window.addEventListener('resize', resize);
  resize();
}
