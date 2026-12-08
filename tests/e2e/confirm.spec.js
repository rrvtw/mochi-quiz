const { test, expect } = require('@playwright/test');
const { io } = require('socket.io-client');

const BASE = 'http://127.0.0.1:3099';

async function connectStudent() {
  const socket = io(BASE, { transports: ['websocket'], forceNew: true, reconnection: false });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

async function hitOwns(page, testid) {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) return { ok: false, reason: 'missing' };
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      ok: Boolean(hit && (hit === el || el.contains(hit))),
      hit: hit ? (hit.getAttribute('data-testid') || hit.tagName) : null,
      z: getComputedStyle(document.querySelector('.confirm')).zIndex,
    };
  }, testid);
}

test('揭曉畫面的結束確認框蓋在前五名之上，而且點得到', async ({ browser }) => {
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
  await expect(page.getByTestId('start')).toBeVisible();

  await page.getByTestId('start').click();
  await expect(page.getByTestId('confirm')).toBeVisible();
  await expect(page.getByTestId('confirm-text')).toHaveText('還沒有人加入，確定開始？');
  await expect.poll(() => hitOwns(page, 'confirm-ok')).toMatchObject({ ok: true, z: '50' });
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('confirm')).toBeHidden();

  const sockets = [];
  for (let i = 0; i < 5; i += 1) {
    const socket = await connectStudent();
    const ack = await new Promise((resolve) => socket.emit('student:join', {
      roomCode: created.roomCode,
      nickname: `生${i + 1}`,
    }, resolve));
    expect(ack.ok).toBeTruthy();
    sockets.push(socket);
  }
  await expect(page.getByTestId('answered-count')).toContainText('5');
  await page.getByTestId('start').click();
  await expect(page.getByTestId('prompt')).toHaveText('冰是水的固態。', { timeout: 8000 });
  await expect(page.getByTestId('confirm')).toBeHidden();

  await Promise.all(sockets.map((socket, i) => new Promise((resolve) => {
    socket.emit('student:answer', { optionId: i % 2 === 0 ? 'O' : 'X' }, resolve);
  })));
  await page.getByTestId('close').click();
  await expect(page.getByTestId('confirm-text')).toHaveText('現在收答並公布？');
  await expect.poll(() => hitOwns(page, 'confirm-ok')).toMatchObject({ ok: true });
  await page.getByTestId('confirm-ok').click();

  await expect(page.getByTestId('top5')).toBeVisible();
  await expect(page.getByTestId('top5')).toContainText('前五名');
  await page.getByTestId('end-class').click();
  await expect(page.getByTestId('confirm-text')).toHaveText('結束整場並結算目前分數？');
  await expect(page.getByTestId('confirm-ok')).toBeVisible();
  await expect(page.getByTestId('top5')).toBeVisible();
  const hit = await hitOwns(page, 'confirm-ok');
  expect(hit.ok).toBe(true);
  expect(hit.z).toBe('50');
  await page.screenshot({ path: 'docs/screenshots/confirm-over-reveal.png' });
  await page.getByTestId('confirm-ok').click();

  await expect(page.getByTestId('leaderboard')).toBeVisible();
  await expect(page.getByTestId('leaderboard')).toContainText('測驗完成');
  await expect(page.getByTestId('confirm')).toBeHidden();
  await expect(page.getByTestId('top5')).toBeHidden();
  const boardHit = await page.evaluate(() => {
    const board = document.querySelector('[data-testid=leaderboard]');
    const title = board && board.querySelector('h2');
    const rect = title.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return Boolean(hit && board.contains(hit));
  });
  expect(boardHit).toBe(true);

  for (const socket of sockets) socket.close();
  await context.close();
});
