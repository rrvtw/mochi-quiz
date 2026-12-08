'use strict';

const { io } = require('socket.io-client');
const { createApp } = require('../server/app');

function once(socket, event) {
  return new Promise((resolve) => socket.once(event, resolve));
}

function emit(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

async function main() {
  process.env.PUBLIC_URL = 'https://class.example.edu';
  const { server, close } = createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const summary = { base, students: 40 };
  try {
    const created = await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'demo' }),
    }).then((r) => r.json());
    summary.roomCode = created.roomCode;
    summary.joinUrl = created.joinUrl;
    if (!created.joinUrl.includes(`/j/${created.roomCode}`)) throw new Error('加入網址不含房號');
    if (!created.joinUrl.startsWith('https://class.example.edu/j/')) throw new Error('加入網址沒有用 PUBLIC_URL');

    const host = io(base, { transports: ['websocket'], forceNew: true });
    await once(host, 'connect');
    const hostStates = [];
    host.on('room:state', (s) => hostStates.push(s));
    const joined = await emit(host, 'host:join', { roomCode: created.roomCode, hostToken: created.hostToken });
    if (!joined.ok) throw new Error('主持加入失敗');

    const students = [];
    for (let i = 0; i < 40; i += 1) {
      const socket = io(base, { transports: ['websocket'], forceNew: true });
      const states = [];
      socket.on('room:state', (s) => states.push(s));
      await once(socket, 'connect');
      const res = await emit(socket, 'student:join', { roomCode: created.roomCode, nickname: `紅豆圓${String(i + 1).padStart(2, '0')}` });
      if (!res.ok) throw new Error(`學生 ${i} 加入失敗 ${JSON.stringify(res)}`);
      students.push({ socket, states, token: res.studentToken, nickname: res.nickname, slot: res.slot, id: res.studentId });
    }
    summary.joined = students.length;
    summary.uniqueSlots = new Set(students.map((s) => s.slot)).size;

    await emit(host, 'host:start', {});
    const answering = await waitFor(host, (s) => s.phase === 'answering', hostStates);
    summary.firstType = answering.question.type;

    const leaks = [];
    for (const student of students) {
      for (const snap of student.states) {
        if (snap.phase === 'lobby' || snap.phase === 'ready' || snap.phase === 'answering') {
          const text = JSON.stringify(snap);
          if (text.includes('correctOptionId') || text.includes('explanation')) leaks.push(snap.phase);
          if (snap.answeredCount != null) leaks.push('count');
        }
      }
    }
    summary.preRevealLeaks = leaks.length;

    const t0 = performance.now();
    const acks = await Promise.all(students.map((s) => emit(s.socket, 'student:answer', { optionId: 'O' })));
    summary.burstMs = Math.round(performance.now() - t0);
    summary.accepted = acks.filter((a) => a.status === 'accepted').length;
    const after = await waitFor(host, (s) => s.answeredCount === 40 && s.phase === 'answering', hostStates);
    summary.hostAnswered = after.answeredCount;
    summary.hostDenom = after.answerDenom;
    summary.hostSawChoices = after.students.filter((s) => s.optionId).length;

    const dups = await Promise.all(students.map((s) => emit(s.socket, 'student:answer', { optionId: 'X' })));
    summary.reanswers = dups.filter((a) => a.status === 'accepted').length;
    await new Promise((resolve) => setTimeout(resolve, 250));
    const still = hostStates[hostStates.length - 1];
    summary.answeredAfterChange = still.answeredCount;
    summary.sawX = still.students.filter((s) => s.optionId === 'X').length;

    const victim = students[0];
    const beforeSlot = victim.slot;
    victim.socket.disconnect();
    const again = io(base, { transports: ['websocket'], forceNew: true });
    await once(again, 'connect');
    const resumedStates = [];
    again.on('room:state', (s) => resumedStates.push(s));
    const resumed = await emit(again, 'student:join', {
      roomCode: created.roomCode,
      nickname: '別的名字',
      studentToken: victim.token,
    });
    summary.resumed = resumed.resumed === true && resumed.slot === beforeSlot && resumed.nickname === victim.nickname;
    await waitFor(again, (s) => s.self && s.self.submitted && s.self.optionId === 'O', resumedStates);
    summary.restoredAnswer = true;

    await emit(host, 'host:close', {});
    const revealed = await waitFor(host, (s) => s.phase === 'reveal', hostStates);
    summary.revealCorrect = revealed.question.correctOptionId;
    const late = await emit(again, 'student:answer', { optionId: 'X' });
    summary.lateStatus = late.status;

    const bad = await emit(again, 'host:start', {});
    summary.studentCannotHost = bad.ok === false;

    if (summary.accepted !== 40) throw new Error(`accepted ${summary.accepted}`);
    if (summary.hostAnswered !== 40) throw new Error(`host count ${summary.hostAnswered}`);
    if (summary.reanswers !== 40) throw new Error(`改答 ${summary.reanswers}`);
    if (summary.answeredAfterChange !== 40) throw new Error('改答後人數不對');
    if (summary.sawX !== 40) throw new Error(`最後選項不是 X：${summary.sawX}`);
    if (summary.hostDenom < summary.hostAnswered) throw new Error('n > N');
    if (summary.preRevealLeaks) throw new Error('公布前洩漏正解');
    if (summary.hostSawChoices !== 40) throw new Error('主持沒收到即時選項');
    if (!summary.resumed || !summary.restoredAnswer) throw new Error('重連沒有恢復');
    if (summary.lateStatus !== 'locked' && summary.lateStatus !== 'late') {
      throw new Error(`locked/late expected, got ${summary.lateStatus}`);
    }
    if (summary.revealCorrect !== 'O') throw new Error('正解不對');
    if (summary.uniqueSlots !== 40) throw new Error('slot 重複');

    const fresh = io(base, { transports: ['websocket'], forceNew: true });
    await once(fresh, 'connect');
    const joinedLate = await emit(fresh, 'student:join', { roomCode: created.roomCode, nickname: '遲到生' });
    if (!joinedLate.ok) throw new Error('公布中應可加入');
    const lateJoin = await emit(fresh, 'student:answer', { optionId: 'O' });
    summary.lateJoinStatus = lateJoin.status;
    if (lateJoin.status !== 'late') throw new Error(`遲到送答應為 late，得到 ${lateJoin.status}`);

    console.log(JSON.stringify(summary, null, 2));
    await require('fs').promises.writeFile(
      require('path').join(__dirname, '..', 'docs', 'loadtest-result.json'),
      JSON.stringify(summary, null, 2),
    );
    host.disconnect();
    again.disconnect();
    fresh.disconnect();
    for (const s of students) s.socket.disconnect();
    close();
  } catch (err) {
    console.error(summary);
    console.error(err);
    close();
    process.exitCode = 1;
  }
}

function waitFor(socket, pred, history) {
  const past = history && history.findLast ? [...history].reverse().find(pred) : null;
  if (past) return Promise.resolve(past);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('等待狀態逾時')), 8000);
    const check = (s) => {
      if (pred(s)) {
        clearTimeout(timer);
        socket.off('room:state', check);
        resolve(s);
      }
    };
    socket.on('room:state', check);
  });
}

function waitForSocket(socket, pred) {
  return waitFor(socket, pred);
}

main();
