(function () {
  const boxes = [...document.querySelectorAll('[data-testid=code-box]')];
  const joinBtn = document.querySelector('[data-testid=join-code]');
  const joinError = document.querySelector('[data-testid=join-error]');
  const loadBtn = document.querySelector('[data-testid=load-demo]');
  const openBtn = document.querySelector('[data-testid=open-room]');
  const list = document.querySelector('[data-testid=question-list]');
  const teacherMsg = document.querySelector('[data-testid=teacher-msg]');
  const resume = document.querySelector('[data-testid=resume-host]');
  const fileInput = document.querySelector('[data-testid=import-file]');
  let pack = null;

  function codeValue() {
    return boxes.map((b) => b.value.replace(/\D/g, '')).join('');
  }
  function fillCode(raw) {
    const digits = String(raw || '').replace(/\D/g, '').slice(0, 6);
    boxes.forEach((box, i) => { box.value = digits[i] || ''; });
    return digits;
  }
  function go(digits) {
    if (!/^\d{6}$/.test(digits)) {
      joinError.hidden = false;
      joinError.textContent = '請輸入 6 位數字房間碼';
      return;
    }
    location.href = `/j/${digits}`;
  }
  boxes.forEach((box, index) => {
    box.addEventListener('input', () => {
      const digit = box.value.replace(/\D/g, '');
      box.value = digit.slice(-1);
      if (box.value && boxes[index + 1]) boxes[index + 1].focus();
      const all = codeValue();
      if (all.length === 6) go(all);
    });
    box.addEventListener('keydown', (event) => {
      if (event.key === 'Backspace' && !box.value && boxes[index - 1]) boxes[index - 1].focus();
    });
    box.addEventListener('paste', (event) => {
      event.preventDefault();
      const digits = fillCode((event.clipboardData || window.clipboardData).getData('text'));
      if (digits.length === 6) go(digits);
      else if (boxes[digits.length]) boxes[digits.length].focus();
    });
  });
  joinBtn.addEventListener('click', () => go(codeValue()));

  function renderPack(next) {
    pack = next;
    openBtn.disabled = !pack || !pack.questions.length;
    list.innerHTML = pack.questions.map((q, i) => (
      `<li data-testid="question-card"><span class="badge">${q.type === 'ox' ? '是非' : '選擇'}</span><span class="q">${escapeHtml(q.prompt)}</span><span class="sec">${q.timeLimitSec} 秒</span></li>`
    )).join('');
    teacherMsg.textContent = `已載入 ${pack.questions.length} 題`;
  }
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  loadBtn.addEventListener('click', async () => {
    const res = await fetch('/api/demo');
    renderPack(await res.json());
  });

  openBtn.addEventListener('click', async () => {
    teacherMsg.textContent = '正在開啟教室…';
    const body = pack && pack.imported
      ? { source: 'import', pack: { title: pack.title, questions: pack.rawQuestions } }
      : { source: 'demo' };
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      teacherMsg.textContent = data.error ? data.error.message : '開房失敗';
      return;
    }
    localStorage.setItem(`mochi-quiz:host:${data.roomCode}`, data.hostToken);
    localStorage.setItem('mochi-quiz:lastHost', JSON.stringify({ code: data.roomCode, at: Date.now() }));
    location.href = `/host/${data.roomCode}`;
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const questions = json.questions || [];
      renderPack({
        title: json.title || '匯入題組',
        questions: questions.map((q) => ({
          type: q.type,
          prompt: q.prompt,
          timeLimitSec: q.timeLimitSec,
        })),
        rawQuestions: questions,
        imported: true,
      });
      teacherMsg.textContent = '已讀取題組檔，按開房後才會送出';
    } catch (err) {
      teacherMsg.textContent = '這個題組檔讀不起來';
    }
  });

  let last = null;
  try { last = JSON.parse(localStorage.getItem('mochi-quiz:lastHost') || 'null'); } catch (err) { last = null; }
  if (last && last.code && localStorage.getItem(`mochi-quiz:host:${last.code}`)) {
    resume.hidden = false;
    resume.href = `/host/${last.code}`;
  }
})();
