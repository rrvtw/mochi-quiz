(function () {
  const parts = location.pathname.split('/').filter(Boolean);
  const code = (parts[1] || '').trim();
  const root = document.querySelector('[data-testid=phone]');
  const join = document.querySelector('[data-testid=join-form]');
  const nickInput = document.querySelector('[data-testid=nickname]');
  const joinBtn = document.querySelector('[data-testid=join]');
  const joinError = document.querySelector('[data-testid=join-error]');
  const roomLabel = document.querySelector('[data-testid=room-label]');
  const promptEl = document.querySelector('[data-testid=prompt]');
  const optionsEl = document.querySelector('[data-testid=options]');
  const statusEl = document.querySelector('[data-testid=status]');
  const countdownEl = document.querySelector('[data-testid=countdown]');
  const nickEl = document.querySelector('[data-testid=my-nickname]');
  const connEl = document.querySelector('[data-testid=conn]');
  const connText = document.querySelector('[data-testid=conn-text]');

  roomLabel.textContent = /^\d{6}$/.test(code) ? code : '------';
  if (!/^\d{6}$/.test(code)) {
    joinError.hidden = false;
    joinError.textContent = '找不到這個房間，請確認 6 位數字';
    joinBtn.disabled = true;
  }

  const storageKey = `mochi-quiz:student:${code}`;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch (err) { saved = null; }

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
  let selected = null;
  let lockedIndex = -1;
  let pickTimer = null;
  let sentOnce = false;
  let nickname = saved && saved.nickname;
  let token = saved && saved.token;
  let joined = false;
  let invalidStreak = 0;

  window.__mochiLog = [];

  function remain(target) {
    if (!target) return 0;
    return Math.max(0, target - (Date.now() + skew));
  }

  function setStatus(text) {
    statusEl.textContent = text || '';
  }

  function showJoin(message) {
    join.hidden = false;
    root.hidden = true;
    if (message) {
      joinError.hidden = false;
      joinError.textContent = message;
    }
  }

  function showConn(message) {
    connEl.hidden = false;
    connText.textContent = message || '連線中斷，重新連線中…';
    document.body.classList.add('offline');
  }
  function hideConn() {
    connEl.hidden = true;
    document.body.classList.remove('offline');
  }

  function emitJoin() {
    socket.timeout(8000).emit('student:join', { roomCode: code, nickname, studentToken: token || undefined }, (err, res) => {
      if (err || !res || !res.ok) {
        const gone = res && res.error && res.error.code === 'ROOM_NOT_FOUND';
        const msg = (res && res.error && res.error.message) || '連不上伺服器，請確認網路後重試';
        if (gone) {
          token = null;
          localStorage.removeItem(storageKey);
          socket.io.opts.reconnection = false;
          showConn('房間已不存在，請回首頁重開');
          showJoin('房間已不存在，請回首頁重開');
          socket.disconnect();
          return;
        }
        if (token && nickname) showConn('連線中斷，重新連線中…');
        else showJoin(msg);
        return;
      }
      token = res.studentToken;
      nickname = res.nickname;
      localStorage.setItem(storageKey, JSON.stringify({ token, nickname }));
      joined = true;
      hideConn();
      join.hidden = true;
      root.hidden = false;
      nickEl.textContent = nickname;
    });
  }

  socket.on('reconnect_attempt', () => {
    if (socket.sendBuffer) socket.sendBuffer.length = 0;
  });
  socket.on('connect', () => {
    if (socket.sendBuffer) socket.sendBuffer.length = 0;
    if (token && nickname) emitJoin();
    else hideConn();
  });
  socket.on('disconnect', () => {
    joined = false;
    if (socket.sendBuffer) socket.sendBuffer.length = 0;
    showConn('連線中斷，重新連線中…');
  });
  socket.on('connect_error', () => {
    showConn('連線中斷，重新連線中…');
  });
  socket.on('room:state', (next) => {
    state = next;
    skew = next.serverNow - Date.now();
    window.__mochiLog.push(next);
    if (next.self && next.self.nickname) {
      nickname = next.self.nickname;
      nickEl.textContent = nickname;
    }
    paint();
  });

  function shape(id) {
    return window.MochiShapes ? window.MochiShapes.svg(id) : '';
  }

  function paint() {
    if (!state) return;
    join.hidden = true;
    root.hidden = false;
    const phase = state.phase;
    const chatRow = document.querySelector('[data-testid=chat-row]');
    const hintEl = document.querySelector('[data-testid=change-hint]');
    if (chatRow) chatRow.hidden = phase === 'ended';
    if (hintEl && phase !== 'answering') hintEl.hidden = true;
    countdownEl.hidden = phase !== 'answering';
    const timebar = document.querySelector('[data-testid=timebar]');
    if (timebar) timebar.hidden = phase !== 'answering';
    const resultCard = document.querySelector('[data-testid=result]');
    if (resultCard && phase !== 'reveal' && phase !== 'ended') resultCard.hidden = true;
    const mascot = document.querySelector('[data-testid=creature]');
    if (phase === 'lobby') {
      promptEl.textContent = '';
      optionsEl.innerHTML = '';
      nickEl.hidden = false;
      mascot.hidden = false;
      if (state.self && window.Mochi && mascot.dataset.slot !== String(state.self.slot)) {
        const ident = window.Mochi.assign(String(state.roomCode), state.self.slot | 0);
        mascot.dataset.slot = String(state.self.slot);
        mascot.innerHTML = window.Mochi.render({
          color: ident.color, pattern: ident.pattern, face: ident.baseFace,
          size: 140, uid: `me${state.self.slot}`, title: '',
        });
      }
      setStatus('等待老師開始');
      return;
    }
    nickEl.hidden = true;
    mascot.hidden = true;
    if (phase === 'ready') {
      promptEl.textContent = '';
      optionsEl.innerHTML = '';
      setStatus(`預備 ${Math.ceil(remain(state.readyEndsAt) / 1000)}`);
      return;
    }
    if (phase === 'answering' && state.question) {
      if (state.questionIndex !== lockedIndex) {
        lockedIndex = state.questionIndex;
        selected = (state.self && state.self.optionId) || null;
        sentOnce = Boolean(selected);
      } else if (!pickTimer && state.self && state.self.optionId) {
        selected = state.self.optionId;
      }
      promptEl.textContent = state.question.prompt || '';
      const type = state.question.type === 'ox' ? 'ox' : 'abcd';
      optionsEl.className = `options ${type}`;
      const current = selected;
      const word = { O: '對', X: '錯' };
      if (hintEl) hintEl.hidden = !current;
      optionsEl.innerHTML = (state.question.options || []).map((o) => {
        const caption = word[o.id] || (o.label && o.label !== o.id ? o.label : '');
        const ox = o.id === 'O' || o.id === 'X';
        const picked = current === o.id;
        const cls = picked ? 'picked' : (current ? 'dim' : '');
        return `<button type="button" data-testid="option-${o.id}" data-option="${o.id}" class="${cls}" aria-pressed="${picked ? 'true' : 'false'}">
          ${picked ? '<span class="picked-badge">✓ 已選</span>' : ''}
          <span class="shape">${shape(o.id)}</span>
          ${ox ? '' : `<b class="letter">${o.id}</b>`}
          ${caption ? `<span class="label">${escapeHtml(caption)}</span>` : ''}
        </button>`;
      }).join('');
      if (state.lateBanner && !current) setStatus('中途加入，前面的題目不計分');
      else setStatus('');
      return;
    }
    if (phase === 'gathering') {
      optionsEl.innerHTML = '';
      if (selected && !(state.self && state.self.submitted)) setStatus('時間到，這題沒有送出');
      else setStatus(state.self && state.self.submitted ? '已送出' : '時間到，等待公布');
      selected = null;
      return;
    }
    if (phase === 'reveal' || phase === 'ended') {
      optionsEl.innerHTML = '';
      countdownEl.hidden = true;
      const self = state.self || {};
      const q = state.question;
      const right = q && q.correctOptionId;
      const rightOpt = right && (q.options || []).find((o) => o.id === right);
      const rightWord = right === 'O' ? '對' : right === 'X' ? '錯' : (rightOpt ? rightOpt.label : '');
      const rightText = right ? `正解：${right}${rightWord ? ` ${rightWord}` : ''}` : '';
      promptEl.textContent = phase === 'ended' ? '' : (q && q.prompt) || '';
      let kind = 'miss';
      let title = '這題沒有作答';
      if (self.outcome === 'correct') { kind = 'ok'; title = '答對了！'; }
      else if (self.outcome === 'wrong') { kind = 'bad'; title = '答錯了'; }
      else if (self.outcome === 'late-join') { kind = 'miss'; title = '這題沒有計分'; }
      const card = document.querySelector('[data-testid=result]');
      if (phase === 'ended') {
        if (card) {
          card.hidden = false;
          card.className = 'result end';
          card.innerHTML = `<p class="thanks">謝謝參加</p><p class="rank">第 ${self.rank || '-'} 名</p><p>總分 ${self.score || 0}</p><p>答對 ${self.correctCount || 0} / ${state.questionCount} 題</p>`;
        }
        setStatus(`第 ${self.rank || '-'} 名 · 總分 ${self.score || 0}`);
      } else if (card) {
        card.hidden = false;
        card.className = `result ${kind}`;
        card.innerHTML = `<p class="mark">${kind === 'ok' ? '✓' : kind === 'bad' ? '✕' : '－'}</p><h2>${title}</h2><p class="right">${escapeHtml(rightText)}</p><p>本題 +${self.questionScore || 0}</p><p class="standing">第 ${self.rank || '-'} 名 · 總分 ${self.score || 0}</p><p>等待下一題</p>`;
        setStatus(`${title} · ${rightText}`);
      }
      return;
    }
    const card = document.querySelector('[data-testid=result]');
    if (card) card.hidden = true;
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function sendChoice(optionId) {
    socket.timeout(5000).emit('student:answer', { optionId }, (err, res) => {
      if (!state || state.phase !== 'answering') return;
      if (err || !res) {
        setStatus('連線不穩，再試一次');
        return;
      }
      if (res.status === 'accepted') {
        invalidStreak = 0;
        sentOnce = true;
        return;
      }
      if (res.status === 'locked' || res.status === 'late') {
        setStatus('來不及了，這題已經截止');
        return;
      }
      invalidStreak += 1;
      setStatus(invalidStreak >= 2 ? '這個答案送不出去，請重新整理' : '這個答案送不出去，請重新選擇');
    });
  }

  const chatRow = document.querySelector('[data-testid=chat-row]');
  const chatInput = document.querySelector('[data-testid=chat-input]');
  const chatSend = document.querySelector('[data-testid=chat-send]');
  const chatToast = document.querySelector('[data-testid=chat-toast]');
  let toastTimer = null;
  let rateUntil = 0;
  function syncSend() {
    chatSend.disabled = !chatInput.value.trim() || Date.now() < rateUntil;
  }
  function showToast(text) {
    chatToast.textContent = text;
    chatToast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { chatToast.hidden = true; }, 1800);
  }
  chatInput.addEventListener('input', syncSend);
  chatRow.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = chatInput.value;
    if (!text.trim() || chatSend.disabled || !state || state.phase === 'ended') return;
    socket.timeout(5000).emit('student:chat', { text }, (err, res) => {
      if (err || !res) {
        showToast('送不出去，再試一次');
        return;
      }
      if (res.status === 'sent') {
        chatInput.value = '';
        syncSend();
        return;
      }
      if (res.status === 'too_fast') {
        rateUntil = Date.now() + 2000;
        syncSend();
        setTimeout(syncSend, 2000);
        showToast('慢一點，兩秒後再送');
        return;
      }
      if (res.status === 'too_long') showToast('最多 30 個字');
      else showToast('這則沒送出去');
    });
  });

  function fitPhone() {
    const vv = window.visualViewport;
    const h = vv ? vv.height : window.innerHeight;
    root.style.height = `${Math.round(h)}px`;
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitPhone);
    window.visualViewport.addEventListener('scroll', fitPhone);
  }
  window.addEventListener('resize', fitPhone);
  fitPhone();

  optionsEl.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-option]');
    if (!btn || !state || state.phase !== 'answering') return;
    clearTimeout(pickTimer);
    selected = btn.dataset.option;
    const delay = sentOnce ? 90 : 0;
    pickTimer = setTimeout(() => {
      pickTimer = null;
      if (!state || state.phase !== 'answering' || !selected) return;
      sendChoice(selected);
    }, delay);
    paint();
  });

  joinBtn.addEventListener('click', () => {
    nickname = nickInput.value;
    token = null;
    emitJoin();
  });
  nickInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') joinBtn.click();
  });

  setInterval(() => {
    if (!state) return;
    if (state.phase === 'answering') {
      const sec = Math.ceil(remain(state.closesAt) / 1000);
      countdownEl.hidden = false;
      countdownEl.textContent = `${sec} 秒`;
      const bar = document.querySelector('[data-testid=timebar] i');
      const total = (state.question && state.question.timeLimitSec) || 20;
      if (bar) bar.style.width = `${Math.max(0, Math.min(100, (sec / total) * 100))}%`;
      if (sec <= 0) clearTimeout(pickTimer);
    } else if (state.phase === 'ready') {
      setStatus(`預備 ${Math.ceil(remain(state.readyEndsAt) / 1000)}`);
    }
  }, 100);

  if (token && nickname && socket.connected) emitJoin();
})();
