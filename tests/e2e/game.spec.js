const { test, expect, chromium } = require('@playwright/test');
const { io } = require('socket.io-client');
const { PNG } = require('pngjs');
const jsQR = require('jsqr');

const BASE = 'http://127.0.0.1:3099';

function decodeQr(dataUrl) {
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  const png = PNG.sync.read(buf);
  const result = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return result && result.data;
}

async function connectStudent(nickname) {
  const socket = io(BASE, { transports: ['websocket'], forceNew: true });
  await new Promise((resolve) => socket.on('connect', resolve));
  return socket;
}

test('教師走完示範題，手機只有題目與按鈕', async ({ browser }) => {
  const teacherContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-TW' });
  const teacher = await teacherContext.newPage();
  await teacher.goto('/');
  await teacher.getByTestId('load-demo').click();
  await expect(teacher.getByTestId('question-card')).toHaveCount(8);
  await expect(teacher.locator('body')).not.toContainText('correctOptionId');
  await teacher.screenshot({ path: 'docs/screenshots/01-teacher-home.png', fullPage: true });
  await teacher.getByTestId('open-room').click();
  await teacher.waitForURL(/\/host\/\d{6}$/);
  const code = teacher.url().split('/').pop();
  await expect(teacher.getByTestId('qr')).toHaveAttribute('src', /data:image/);
  const qrSrc = await teacher.getByTestId('qr').getAttribute('src');
  const payload = decodeQr(qrSrc);
  expect(payload).toBe(`http://127.0.0.1:3099/j/${code}`);
  const joinUrl = await teacher.getByTestId('join-url').getAttribute('data-full');
  expect(joinUrl).toContain(`/j/${code}`);

  const bots = [];
  for (const [index, name] of ['紅豆圓', '抹茶糰', '黑糖球', '花生心'].entries()) {
    const socket = await connectStudent(name);
    socket.on('room:state', (snap) => {
      if (snap.phase === 'answering' && snap.self && !snap.self.submitted && snap.question && snap.question.options) {
        if (socket._sent === snap.questionIndex) return;
        socket._sent = snap.questionIndex;
        const option = snap.question.options[index % snap.question.options.length];
        socket.emit('student:answer', { optionId: option.id });
      }
    });
    await new Promise((resolve) => socket.emit('student:join', { roomCode: code, nickname: name }, resolve));
    bots.push(socket);
  }

  const phoneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'zh-TW',
    hasTouch: true,
    isMobile: true,
  });
  const phone = await phoneContext.newPage();
  const logs = [];
  phone.on('console', () => {});
  await phone.goto(`/j/${code}`);
  await phone.getByTestId('nickname').fill('小麻糬');
  await phone.getByTestId('join').click();
  await expect(phone.getByTestId('status')).toHaveText('等待老師開始');
  await expect(phone.getByTestId('my-nickname')).toHaveText('小麻糬');
  await expect(phone.getByTestId('creature')).toBeVisible();

  await expect(teacher.locator('[data-testid=movement-toggle] [data-mode=live]')).toHaveClass(/on/);
  await expect(teacher.getByTestId('nickname-list')).toContainText('小麻糬');
  await teacher.screenshot({ path: 'docs/screenshots/02-projector-lobby.png' });

  await teacher.getByTestId('start').click();
  await expect(phone.getByTestId('prompt')).toHaveText('冰是水的固態。', { timeout: 8000 });
  await expect(phone.getByTestId('countdown')).toBeVisible();
  await expect(phone.getByTestId('creature')).toBeHidden();
  await expect(phone.getByTestId('option-O')).toBeVisible();
  await expect(phone.getByTestId('option-X')).toBeVisible();
  await expect(phone.locator('body')).not.toContainText('已作答');
  await expect(phone.locator('body')).not.toContainText('正解');
  await expect(teacher.getByTestId('clock')).toBeVisible();
  await expect(teacher.getByTestId('clock')).not.toHaveText('');
  await phone.screenshot({ path: 'docs/screenshots/03-phone-question.png' });

  await phone.getByTestId('option-O').click();
  await expect(phone.getByTestId('option-O')).toHaveClass(/picked/);
  await expect(phone.getByTestId('change-hint')).toHaveText('可在時間結束前更改');
  await expect(phone.getByTestId('submit')).toHaveCount(0);
  await phone.getByTestId('option-X').click();
  await expect(phone.getByTestId('option-X')).toHaveClass(/picked/);
  await expect(phone.getByTestId('option-O')).not.toHaveClass(/picked/);
  await phone.getByTestId('option-O').click();
  await expect(phone.getByTestId('option-O')).toHaveClass(/picked/);
  await expect(phone.getByTestId('change-hint')).toBeVisible();

  await teacher.getByTestId('close').click();
  await teacher.getByTestId('confirm-ok').click();
  await expect(teacher.getByTestId('clock')).toBeHidden();
  await expect(teacher.getByTestId('correct-banner')).toHaveText('正解：O 對');
  await teacher.waitForTimeout(350);
  const posed = await teacher.evaluate(() => {
    const list = window.__stageApi.getCreatures();
    return list.some((c) => c.pose === 'cheer') && list.some((c) => c.pose === 'sad' && c.squash <= 0.9 && c.squash >= 0.8);
  });
  expect(posed).toBeTruthy();
  await teacher.screenshot({ path: 'docs/screenshots/04-reveal.png' });
  await expect(phone.getByTestId('result')).toContainText('答對了');
  await expect(phone.getByTestId('result')).toContainText('正解：O 對');
  await expect(phone.getByTestId('result')).toContainText('第');
  await expect(phone.getByTestId('result')).toContainText('總分');
  await phone.screenshot({ path: 'docs/screenshots/04-phone-reveal.png' });

  const prompts = [
    '下列哪一座是臺灣最高的山？',
    '企鵝是哺乳類動物。',
    '「床前明月光」的下一句是什麼？',
    '公曆閏年的 2 月有 29 天。',
    '光的三原色是紅、綠，還有哪一個？',
    'QR Code 只能用有連接 Wi-Fi 的手機掃描開啟。',
    '在一個標準大氣壓下，純水的沸點大約是攝氏幾度？',
  ];
  for (const prompt of prompts) {
    await teacher.getByTestId('next').click();
    await expect(phone.getByTestId('prompt')).toHaveText(prompt, { timeout: 8000 });
    await expect(teacher.getByTestId('prompt')).toHaveText(prompt);
    const options = phone.locator('[data-testid=options] button');
    if (await options.count()) await options.first().click();
    await teacher.getByTestId('close').click();
    await teacher.getByTestId('confirm-ok').click();
    await expect(teacher.getByTestId('correct-banner')).toBeVisible();
  }
  await expect(teacher.getByTestId('next')).toHaveText('查看總結');
  await teacher.getByTestId('next').click();
  await expect(teacher.getByTestId('leaderboard')).toContainText('測驗完成');
  await expect(phone.getByTestId('result')).toContainText('謝謝參加');
  await expect(phone.getByTestId('result')).toContainText('答對');
  await expect(phone.getByTestId('status')).toContainText('總分');
  await expect(phone.getByTestId('status')).toContainText('第');
  await expect(phone.getByTestId('prompt')).toHaveText('');
  await teacher.screenshot({ path: 'docs/screenshots/05-finish.png' });
  await phone.screenshot({ path: 'docs/screenshots/05-phone-end.png' });

  const phoneLogs = await phone.evaluate(() => window.__mochiLog || []);
  for (const snap of phoneLogs) {
    if (snap.phase === 'answering' || snap.phase === 'ready' || snap.phase === 'lobby' || snap.phase === 'gathering') {
      expect(JSON.stringify(snap)).not.toContain('correctOptionId');
      expect(snap.answeredCount).toBeUndefined();
    }
  }
  expect(phoneLogs.some((s) => s.phase === 'answering')).toBeTruthy();
  expect(phoneLogs.some((s) => s.phase === 'reveal' && s.question.correctOptionId)).toBeTruthy();
  void logs;

  for (const bot of bots) bot.disconnect();
  await phoneContext.close();
  await teacherContext.close();
});

test('約 40 隻糰糰在 3D 站位區跑動', async ({ browser }) => {
  const created = await fetch(`${BASE}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: 'demo' }),
  }).then((r) => r.json());

  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'zh-TW' });
  const page = await context.newPage();
  await page.addInitScript(({ roomCode, hostToken }) => {
    localStorage.setItem(`mochi-quiz:host:${roomCode}`, hostToken);
  }, created);
  await page.goto(`/host/${created.roomCode}`);
  await expect(page.getByTestId('stage-wrap')).toHaveAttribute('data-mode', '3d', { timeout: 10000 });

  const sockets = [];
  for (let i = 0; i < 40; i += 1) {
    const socket = await connectStudent(`芝麻${i}`);
    await new Promise((resolve) => socket.emit('student:join', {
      roomCode: created.roomCode,
      nickname: `芝麻${String(i + 1).padStart(2, '0')}`,
    }, resolve));
    sockets.push(socket);
  }
  await page.getByTestId('start').click();
  await expect(page.getByTestId('prompt')).toHaveText('冰是水的固態。', { timeout: 8000 });
  await Promise.all(sockets.map((socket, i) => new Promise((resolve) => {
    socket.emit('student:answer', { optionId: i < 20 ? 'O' : 'X' }, resolve);
  })));
  await expect.poll(async () => page.evaluate(() => {
    const api = window.__stageApi;
    if (!api) return 0;
    return api.getCreatures().filter((c) => c.zone === 'O' || c.zone === 'X').length;
  }), { timeout: 20000 }).toBe(40);

  await page.waitForTimeout(2000);
  const fps = await page.evaluate(() => new Promise((resolve) => {
    const api = window.__stageApi;
    api.resetFps();
    const started = performance.now();
    const tick = () => {
      const stats = api.fpsStats();
      if (stats.frames > 6 || performance.now() - started > 12000) {
        resolve({ ...stats, info: api.renderInfo && api.renderInfo() });
        return;
      }
      setTimeout(tick, 500);
    };
    setTimeout(tick, 800);
  }));
  const placed = await page.evaluate(() => window.__stageApi.getCreatures());
  const zones = new Set(placed.map((c) => c.zone));
  expect(zones.has('O')).toBeTruthy();
  expect(zones.has('X')).toBeTruthy();
  expect(placed.filter((c) => c.zone === 'wait')).toHaveLength(0);
  expect(fps.frames).toBeGreaterThan(3);
  expect(fps.avg).toBeGreaterThan(0);
  await page.screenshot({ path: 'docs/screenshots/06-projector-3d-zones.png' });
  await page.evaluate((stats) => { window.__fpsReport = stats; }, fps);
  console.log('fps', fps);
  await page.getByTestId('end-class').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('leaderboard')).toContainText('測驗完成');
  await expect(page.getByTestId('leaderboard-top').locator('article')).toHaveCount(5);
  const list = page.getByTestId('leaderboard-all');
  await expect(list.locator('li')).toHaveCount(40);
  const canScroll = await list.evaluate((el) => el.scrollHeight > el.clientHeight + 8);
  expect(canScroll).toBeTruthy();
  await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(list.locator('li').last()).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/12-leaderboard-40.png' });
  for (const socket of sockets) socket.disconnect();
  await context.close();
});

test('沒有 WebGL 時改畫平面舞台，開始後題目會出來', async () => {
  const created = await fetch(`${BASE}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: 'demo' }),
  }).then((r) => r.json());
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-webgl', '--disable-3d-apis', '--disable-gpu', '--no-sandbox'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'zh-TW' });
  await context.addInitScript(({ roomCode, hostToken }) => {
    localStorage.setItem(`mochi-quiz:host:${roomCode}`, hostToken);
  }, created);
  const page = await context.newPage();
  await page.goto(`${BASE}/host/${created.roomCode}`);
  await expect(page.getByTestId('stage-wrap')).toHaveAttribute('data-mode', '2d', { timeout: 10000 });
  await expect(page.locator('script[src="/pack.js"]')).toHaveCount(1);
  const socket = await connectStudent('平面糰');
  await new Promise((resolve) => socket.emit('student:join', {
    roomCode: created.roomCode,
    nickname: '平面糰',
  }, resolve));
  await expect(page.locator('.flat-actor')).toHaveCount(1);
  await expect(page.locator('.flat-actor .nick')).toHaveText('平面糰');
  await page.getByTestId('start').click();
  await expect(page.getByTestId('prompt')).toHaveText('冰是水的固態。', { timeout: 8000 });
  await expect(page.getByTestId('start')).toBeHidden();
  await page.screenshot({ path: 'docs/screenshots/11-webgl-off.png' });
  socket.disconnect();
  await browser.close();
});

test('手機彈幕欄不把作答鈕推出小螢幕', async ({ browser }) => {
  test.setTimeout(25000);
  const created = await fetch(`${BASE}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: 'demo' }),
  }).then((r) => r.json());
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-TW' });
  await hostContext.addInitScript(({ roomCode, hostToken }) => {
    localStorage.setItem(`mochi-quiz:host:${roomCode}`, hostToken);
  }, created);
  const host = await hostContext.newPage();
  await host.goto(`/host/${created.roomCode}`);
  const sizes = [{ width: 360, height: 640 }, { width: 390, height: 844 }];
  let started = false;
  for (const size of sizes) {
    const phoneContext = await browser.newContext({
      viewport: size, locale: 'zh-TW', isMobile: true, hasTouch: true,
    });
    const phone = await phoneContext.newPage();
    await phone.goto(`/j/${created.roomCode}`);
    await phone.getByTestId('nickname').fill('彈幕');
    await phone.getByTestId('join').click();
    if (!started) {
      await expect(host.getByTestId('answered-count')).toContainText('已加入 1');
      await host.getByTestId('start').click();
      started = true;
    }
    await expect(phone.getByTestId('option-O')).toBeVisible({ timeout: 8000 });
    await phone.getByTestId('option-O').click();
    await expect(phone.getByTestId('change-hint')).toBeVisible();
    const fit = await phone.evaluate(() => {
      const buttons = [...document.querySelectorAll('[data-testid=options] button')];
      const input = document.querySelector('[data-testid=chat-input]').getBoundingClientRect();
      const height = window.innerHeight;
      return {
        inputTop: input.top,
        allIn: buttons.every((btn) => {
          const box = btn.getBoundingClientRect();
          return box.top >= 0 && box.bottom <= height + 1 && box.height >= 48;
        }),
      };
    });
    expect(fit.inputTop).toBeGreaterThanOrEqual(0);
    expect(fit.allIn).toBeTruthy();
    await phone.getByTestId('chat-input').fill('教室加油');
    await phone.getByTestId('chat-input').press('Enter');
    await expect(phone.getByTestId('chat-input')).toHaveValue('');
    await phone.evaluate(() => {
      document.querySelector('[data-testid=phone]').style.height = '340px';
    });
    const tight = await phone.evaluate(() => [...document.querySelectorAll('[data-testid=options] button')].map((btn) => {
      const box = btn.getBoundingClientRect();
      return { top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height) };
    }));
    expect(tight.every((box) => box.bottom <= 341 && box.height >= 32), JSON.stringify(tight)).toBeTruthy();
    await phone.getByTestId('option-X').click();
    await expect(phone.getByTestId('option-X')).toHaveClass(/picked/);
    await phoneContext.close();
  }
  await hostContext.close();
});
