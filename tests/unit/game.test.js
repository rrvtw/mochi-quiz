'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RoomStore, pointsFor } = require('../../server/store');
const { hostView, studentView } = require('../../server/views');
const { stageEvents } = require('../../server/stage-feed');
const { demoPack, publicPack, validateQuestions } = require('../../server/questions');
const { resolvePublicUrl } = require('../../server/public-url');
const pack = require('../../public/pack');
const Mochi = require('../../public/mochi');

function harness(extra = {}) {
  let clock = 1_000_000;
  const timers = [];
  const store = new RoomStore({
    now: () => clock,
    schedule(fn, ms) {
      const item = { fn, ms, cancelled: false };
      timers.push(item);
      return item;
    },
    clear(item) { if (item) item.cancelled = true; },
    readyMs: extra.readyMs ?? 3000,
    gatherMs: extra.gatherMs ?? 1500,
    hostGraceMs: extra.hostGraceMs ?? 7200000,
    capacity: extra.capacity || 60,
  });
  function fire(kind) {
    const item = [...timers].reverse().find((t) => !t.cancelled && (kind ? t.kind === kind : t.kind !== 'answer'));
    assert.ok(item, '沒有排程');
    item.cancelled = true;
    item.fn();
  }
  return {
    store,
    fire,
    timers,
    set clock(v) { clock = v; },
    get clock() { return clock; },
    advance(ms) { clock += ms; },
  };
}

function sampleQuestions() {
  return validateQuestions([
    {
      id: 't1', type: 'abcd', prompt: '測試選擇', timeLimitSec: 20,
      options: [
        { id: 'A', label: '甲' }, { id: 'B', label: '乙' },
        { id: 'C', label: '丙' }, { id: 'D', label: '丁' },
      ],
      correctOptionId: 'B',
    },
    {
      id: 't2', type: 'ox', prompt: '測試是非', timeLimitSec: 10,
      options: [{ id: 'O', label: 'O' }, { id: 'X', label: 'X' }],
      correctOptionId: 'O', explanation: '說明',
    },
  ]);
}

function keysOf(value, path, acc) {
  if (Array.isArray(value)) value.forEach((item, i) => keysOf(item, `${path}[${i}]`, acc));
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      acc.push(`${path}.${key}`);
      keysOf(child, `${path}.${key}`, acc);
    }
  }
  return acc;
}

test('計分公式 floor(1000*(0.5+0.5*剩餘/總))', () => {
  assert.equal(pointsFor(20000, 20000, true), 1000);
  assert.equal(pointsFor(20000, 15000, true), 875);
  assert.equal(pointsFor(20000, 10000, true), 750);
  assert.equal(pointsFor(20000, 0, true), 500);
  assert.equal(pointsFor(20000, 20000, false), 0);
});

test('示範題 8 題、四是非四選擇，公開預覽不含正解', () => {
  const pack = demoPack();
  assert.equal(pack.questions.length, 8);
  assert.equal(pack.questions.filter((q) => q.type === 'ox').length, 4);
  assert.equal(pack.questions.filter((q) => q.type === 'abcd').length, 4);
  for (const q of pack.questions) {
    assert.ok(q.timeLimitSec >= 5 && q.timeLimitSec <= 60);
    assert.equal(q.options.length, q.type === 'ox' ? 2 : 4);
  }
  const pub = JSON.stringify(publicPack(pack));
  assert.equal(pub.includes('correctOptionId'), false);
  assert.equal(pub.includes('explanation'), false);
});

test('PUBLIC_URL 優先於轉發標頭', () => {
  process.env.PUBLIC_URL = 'https://class.example.edu/';
  assert.equal(resolvePublicUrl({ headers: {}, protocol: 'http' }), 'https://class.example.edu');
  delete process.env.PUBLIC_URL;
  assert.equal(resolvePublicUrl({
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'quiz.example' },
    protocol: 'http',
  }), 'https://quiz.example');
});

test('60 隻塞進同一圓區且不嚴重重疊', () => {
  const zone = pack.zonesFor('ox').O;
  const spots = pack.packPositions(60, zone.r);
  const scale = pack.creatureScale(60, zone.r);
  assert.equal(spots.length, 60);
  for (const spot of spots) {
    assert.ok(Math.hypot(spot.x, spot.z) <= zone.r + 0.001);
  }
  let min = Infinity;
  for (let i = 0; i < spots.length; i += 1) {
    for (let j = i + 1; j < spots.length; j += 1) {
      const d = Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z);
      if (d < min) min = d;
    }
  }
  assert.ok(min + 0.02 >= scale, `間距 ${min} 小於體型 ${scale}`);
  const abcd = pack.zonesFor('abcd');
  assert.deepEqual(Object.keys(abcd).sort(), ['A', 'B', 'C', 'D', 'wait']);
});

test('40 個 slot 的顏色加花紋不重複', () => {
  const seen = new Set();
  for (let slot = 0; slot < 40; slot += 1) {
    const id = Mochi.assign('482913', slot);
    const key = `${id.color}:${id.pattern}`;
    assert.equal(seen.has(key), false, key);
    seen.add(key);
  }
});

test('主流程：預備、作答、公布、分數、下一題、結束', () => {
  const h = harness();
  const room = h.store.create({ title: '測驗', questions: sampleQuestions(), publicBase: 'https://class.example' });
  assert.match(room.code, /^\d{6}$/);
  assert.equal(room.joinUrl, `https://class.example/j/${room.code}`);
  const a = h.store.joinStudent(room.code, { nickname: '小麻糬' });
  const b = h.store.joinStudent(room.code, { nickname: '紅豆圓' });
  assert.equal(a.student.slot, 0);
  assert.equal(b.student.slot, 1);
  assert.equal(h.store.start(room.code, 'nope').ok, false);
  assert.equal(h.store.start(room.code, room.hostToken).ok, true);
  assert.equal(room.phase, 'ready');
  let view = studentView(room, a.student.id, h.clock);
  assert.equal(JSON.stringify(view).includes('correctOptionId'), false);
  assert.equal(view.question.prompt, undefined);
  h.fire();
  assert.equal(room.phase, 'answering');
  h.advance(5000);
  const ok = h.store.answer(room.code, a.student.id, 'B');
  assert.equal(ok.status, 'accepted');
  h.advance(200);
  const again = h.store.answer(room.code, a.student.id, 'A');
  assert.equal(again.status, 'accepted');
  assert.equal(again.answerOptionId, 'A');
  h.advance(200);
  h.store.answer(room.code, a.student.id, 'B');
  h.store.answer(room.code, b.student.id, 'A');
  view = studentView(room, a.student.id, h.clock);
  assert.equal(keysOf(view, 'root', []).some((k) => k.endsWith('correctOptionId')), false);
  assert.equal(view.answeredCount, undefined);
  const host = hostView(room, h.clock);
  assert.equal(host.students.find((s) => s.id === a.student.id).optionId, 'B');
  assert.equal(host.answeredCount, 2);
  assert.equal(host.answerDenom, 2);
  h.store.close(room.code, room.hostToken);
  assert.equal(room.phase, 'reveal');
  assert.equal(a.student.score, 865);
  assert.equal(b.student.score, 0);
  const revealed = studentView(room, a.student.id, h.clock);
  assert.equal(revealed.question.correctOptionId, 'B');
  assert.equal(revealed.self.outcome, 'correct');
  assert.equal(revealed.self.rank, 1);
  assert.equal(h.store.close(room.code, room.hostToken).ok, false);
  assert.equal(a.student.score, 865);
  h.store.next(room.code, room.hostToken);
  assert.equal(room.phase, 'ready');
  h.fire();
  h.store.answer(room.code, a.student.id, 'X');
  h.fire();
  assert.equal(room.phase, 'reveal');
  assert.equal(studentView(room, b.student.id, h.clock).self.outcome, 'unanswered');
  h.store.next(room.code, room.hostToken);
  assert.equal(room.phase, 'ended');
  assert.equal(h.store.joinStudent(room.code, { nickname: '新人' }).error.code, 'ROOM_ENDED');
  const back = h.store.joinStudent(room.code, { nickname: '別人', studentToken: a.student.token });
  assert.equal(back.ok, true);
  assert.equal(back.resumed, true);
  assert.equal(back.student.id, a.student.id);
});

test('作答中可以改答案，截止後拒絕，分數用最後一次', () => {
  const h = harness();
  const room = h.store.create({ title: '改答', questions: sampleQuestions(), publicBase: 'http://localhost' });
  assert.equal(room.movementMode, 'live');
  const s = h.store.joinStudent(room.code, { nickname: '芝麻' }).student;
  h.store.start(room.code, room.hostToken);
  h.fire();
  h.advance(2000);
  const first = h.store.answer(room.code, s.id, 'B');
  assert.equal(first.status, 'accepted');
  assert.equal(first.changed, true);
  assert.equal(hostView(room, h.clock).counts.B, 1);
  const rapid = h.store.answer(room.code, s.id, 'A');
  assert.equal(rapid.pending, true);
  assert.equal(hostView(room, h.clock).students[0].optionId, 'B');
  h.advance(120);
  h.fire('answer');
  assert.equal(hostView(room, h.clock).students[0].optionId, 'A');
  assert.equal(hostView(room, h.clock).counts.A, 1);
  assert.equal(hostView(room, h.clock).counts.B, 0);
  h.advance(3000);
  const back = h.store.answer(room.code, s.id, 'B');
  assert.equal(back.changed, true);
  const finalPoints = s.answers[0].points;
  assert.equal(finalPoints, pointsFor(20000, 20000 - 5120, true));
  h.store.close(room.code, room.hostToken);
  assert.equal(s.score, finalPoints);
  const locked = h.store.answer(room.code, s.id, 'A');
  assert.equal(locked.status, 'locked');
  assert.equal(s.score, finalPoints);
  assert.equal(s.answers[0].optionId, 'B');
});

test('彈幕：空白、過長、兩秒一次', () => {
  const h = harness();
  const room = h.store.create({ title: '彈幕', questions: sampleQuestions(), publicBase: 'http://localhost' });
  assert.equal(room.chatOn, true);
  const s = h.store.joinStudent(room.code, { nickname: '小麻糬' }).student;
  assert.equal(h.store.chat(room.code, 'nobody', '嗨').status, 'invalid');
  assert.equal(h.store.chat(room.code, s.id, '   ').status, 'invalid');
  assert.equal(h.store.chat(room.code, s.id, '字'.repeat(31)).status, 'too_long');
  const ok = h.store.chat(room.code, s.id, '  你好 <b>  ');
  assert.equal(ok.status, 'sent');
  assert.equal(ok.text, '你好 <b>');
  assert.equal(ok.nickname, '小麻糬');
  assert.equal(h.store.chat(room.code, s.id, '再一則').status, 'too_fast');
  h.advance(1999);
  assert.equal(h.store.chat(room.code, s.id, '還是太快').status, 'too_fast');
  h.advance(1);
  assert.equal(h.store.chat(room.code, s.id, '字'.repeat(30)).status, 'sent');
  assert.equal(h.store.setChat(room.code, room.hostToken, false).ok, true);
  assert.equal(hostView(room, h.clock).chatOn, false);
  h.store.end(room.code, room.hostToken);
  assert.equal(h.store.chat(room.code, s.id, '結束了').status, 'invalid');
});

test('時間到才跑：作答中不送選項，收題後先聚集再公布', () => {
  const h = harness();
  const room = h.store.create({ title: 't', questions: sampleQuestions(), publicBase: 'http://localhost' });
  assert.equal(h.store.setMovement(room.code, room.hostToken, 'deferred').ok, true);
  const s = h.store.joinStudent(room.code, { nickname: '抹茶糰' }).student;
  h.store.start(room.code, room.hostToken);
  assert.equal(h.store.setMovement(room.code, room.hostToken, 'live').error.code, 'LOCKED');
  h.fire();
  h.store.answer(room.code, s.id, 'B');
  const during = hostView(room, h.clock);
  assert.equal(during.students[0].optionId, undefined);
  assert.equal(during.counts, undefined);
  assert.equal(during.question.correctOptionId, undefined);
  const before = stageEvents(room, h.clock);
  const answered = before.filter(([name]) => name === 'stage:answered');
  assert.equal(answered.length, 1);
  assert.equal(JSON.stringify(answered).includes('optionId'), false);
  assert.equal(before.some(([name]) => name === 'stage:placed'), false);
  h.store.close(room.code, room.hostToken);
  assert.equal(room.phase, 'gathering');
  const gathering = hostView(room, h.clock);
  assert.equal(gathering.students[0].optionId, 'B');
  assert.equal(gathering.question.correctOptionId, undefined);
  assert.equal(studentView(room, s.id, h.clock).question.correctOptionId, undefined);
  const closed = stageEvents(room, h.clock).find(([name]) => name === 'round:closed');
  assert.ok(closed);
  assert.equal(closed[1].placeDurationMs, 1500);
  assert.equal(closed[1].placements[0].optionId, 'B');
  h.fire();
  assert.equal(room.phase, 'reveal');
  assert.equal(hostView(room, h.clock).question.correctOptionId, 'B');
  const revealed = stageEvents(room, h.clock).find(([name]) => name === 'reveal');
  assert.equal(revealed[1].correctOptionId, 'B');
  assert.equal(h.store.answer(room.code, s.id, 'A').status, 'locked');
});

test('截止不自動代送、遲到拒絕、重連與暱稱後綴', () => {
  const h = harness();
  const room = h.store.create({ title: 't', questions: sampleQuestions(), publicBase: 'http://localhost' });
  const first = h.store.joinStudent(room.code, { nickname: '  抹茶糰  ' }).student;
  const second = h.store.joinStudent(room.code, { nickname: '抹茶糰' }).student;
  assert.equal(first.nickname, '抹茶糰');
  assert.equal(second.nickname, '抹茶糰#2');
  h.store.start(room.code, room.hostToken);
  h.fire();
  h.advance(20000);
  const late = h.store.answer(room.code, first.id, 'B');
  assert.equal(late.status, 'late');
  assert.equal(first.answers[0], undefined);
  assert.equal(room.phase, 'reveal');
  assert.equal(studentView(room, first.id, h.clock).self.outcome, 'unanswered');
  const resumed = h.store.joinStudent(room.code, { nickname: '別人', studentToken: first.token });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.student.slot, first.slot);
  const fresh = h.store.joinStudent(room.code, { nickname: '抹茶糰', studentToken: 'not-a-real-token' });
  assert.equal(fresh.resumed, false);
  assert.equal(fresh.student.nickname, '抹茶糰#3');
  const spaced = h.store.joinStudent(room.code, { nickname: '小  明' }).student;
  const tight = h.store.joinStudent(room.code, { nickname: '小明' }).student;
  assert.equal(spaced.nickname, '小 明');
  assert.equal(tight.nickname, '小明#2');
});

test('已作答 n 不會大於 N，離線已答者仍算在分母', () => {
  const h = harness();
  const room = h.store.create({ title: 't', questions: sampleQuestions(), publicBase: 'http://localhost' });
  const a = h.store.joinStudent(room.code, { nickname: '甲' }).student;
  const b = h.store.joinStudent(room.code, { nickname: '乙' }).student;
  const c = h.store.joinStudent(room.code, { nickname: '丙' }).student;
  h.store.start(room.code, room.hostToken);
  h.fire();
  h.store.answer(room.code, a.id, 'B');
  h.store.answer(room.code, c.id, 'A');
  h.store.setOnline(room.code, c.id, false);
  const view = hostView(room, h.clock);
  assert.equal(view.answeredCount, 2);
  assert.equal(view.answerDenom, 3);
  assert.ok(view.answeredCount <= view.answerDenom);
  assert.equal(b.online, true);
});

test('房間已滿 60 人、主持斷線保留兩小時', () => {
  const h = harness();
  const room = h.store.create({ title: 't', questions: sampleQuestions(), publicBase: 'http://localhost' });
  for (let i = 0; i < 60; i += 1) h.store.joinStudent(room.code, { nickname: `生${i}` });
  const full = h.store.joinStudent(room.code, { nickname: '多一人' });
  assert.equal(full.error.code, 'ROOM_FULL');
  assert.equal(full.error.message, '房間已滿');
  h.store.noteHostSockets(room.code, 0);
  assert.equal(room.hostExpiresAt, h.clock + 7200000);
  h.advance(7200000);
  h.store.sweep();
  assert.equal(h.store.get(room.code), null);
  const again = h.store.create({ title: 't', questions: sampleQuestions(), publicBase: 'http://localhost' });
  h.store.noteHostSockets(again.code, 0);
  h.store.noteHostSockets(again.code, 1);
  h.advance(8000000);
  h.store.sweep();
  assert.ok(h.store.get(again.code));
});

test('遲到加入可答當題，錯過的題目 0 分', () => {
  const h = harness();
  const room = h.store.create({ title: 't', questions: sampleQuestions(), publicBase: 'http://localhost' });
  const early = h.store.joinStudent(room.code, { nickname: '早到' }).student;
  h.store.start(room.code, room.hostToken);
  h.fire();
  h.store.answer(room.code, early.id, 'B');
  const late = h.store.joinStudent(room.code, { nickname: '遲到' }).student;
  assert.equal(h.store.answer(room.code, late.id, 'B').status, 'accepted');
  h.store.close(room.code, room.hostToken);
  assert.equal(late.score, late.answers[0].points);
  assert.ok(late.score >= 500);
  const duringReveal = h.store.joinStudent(room.code, { nickname: '公布才到' });
  assert.equal(duringReveal.ok, true);
  assert.equal(duringReveal.student.score, 0);
  assert.equal(studentView(room, duringReveal.student.id, h.clock).self.outcome, 'late-join');
});
