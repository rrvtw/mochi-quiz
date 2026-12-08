'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { createApp, emitRoom } = require('../../server/app');
const { RoomStore } = require('../../server/store');
const { demoPack } = require('../../server/questions');

function waitFor(read, pred, label) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      const value = read();
      if (pred(value)) return resolve(value);
      if (Date.now() - start > 3000) {
        reject(new Error(`${label} 逾時，目前 ${value && value.phase}`));
        return;
      }
      setTimeout(tick, 15);
    };
    tick();
  });
}

test('斷線 90 秒後重連：作答中與揭曉中都能補上狀態，並結束課堂', async () => {
  let clock = 1_700_000_000_000;
  const store = new RoomStore({ now: () => clock, readyMs: 30, gatherMs: 40 });
  const handle = createApp({ store });
  store.onChange = (room) => emitRoom(handle.io, room);
  const sockets = [];
  try {
    await new Promise((resolve) => handle.server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${handle.server.address().port}`;
    const room = store.create({
      title: '重連',
      questions: demoPack().questions,
      publicBase: base,
    });

    function open() {
      const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false });
      sockets.push(socket);
      return new Promise((resolve, reject) => {
        socket.once('connect', () => resolve(socket));
        socket.once('connect_error', reject);
      });
    }

    const host = await open();
    let hostState = null;
    host.on('room:state', (snap) => { hostState = snap; });
    const hostJoin = await new Promise((resolve) => {
      host.emit('host:join', { roomCode: room.code, hostToken: room.hostToken }, resolve);
    });
    assert.equal(hostJoin.ok, true);

    const players = [];
    for (let i = 0; i < 4; i += 1) {
      const socket = await open();
      const ack = await new Promise((resolve) => {
        socket.emit('student:join', { roomCode: room.code, nickname: `生${i + 1}` }, resolve);
      });
      assert.equal(ack.ok, true);
      let snap = null;
      socket.on('room:state', (next) => { snap = next; });
      players.push({ socket, token: ack.studentToken, nickname: ack.nickname, snap: () => snap });
    }

    const started = await new Promise((resolve) => host.emit('host:start', {}, resolve));
    assert.equal(started.ok, true);
    await waitFor(() => hostState, (snap) => snap && snap.phase === 'answering', '進入作答');
    const optionId = hostState.question.options[0].id;
    const answered = await new Promise((resolve) => {
      players[0].socket.emit('student:answer', { optionId }, resolve);
    });
    assert.equal(answered.status, 'accepted');

    host.disconnect();
    for (const player of players) player.socket.disconnect();
    clock += 90_000;

    const hostMid = await open();
    const tooSoon = await new Promise((resolve) => hostMid.emit('host:end', {}, resolve));
    assert.equal(tooSoon.ok, false);
    assert.equal(store.get(room.code).phase, 'answering');

    let midState = null;
    hostMid.on('room:state', (snap) => { midState = snap; });
    const rejoined = await new Promise((resolve) => {
      hostMid.emit('host:join', { roomCode: room.code, hostToken: room.hostToken }, resolve);
    });
    assert.equal(rejoined.ok, true);
    await waitFor(() => midState, (snap) => snap && snap.phase === 'reveal', '作答逾時應揭曉');

    const back = [];
    for (const player of players) {
      const socket = await open();
      let snap = null;
      socket.on('room:state', (next) => { snap = next; });
      const ack = await new Promise((resolve) => {
        socket.emit('student:join', {
          roomCode: room.code,
          nickname: player.nickname,
          studentToken: player.token,
        }, resolve);
      });
      assert.equal(ack.ok, true);
      assert.equal(ack.resumed, true);
      back.push({ socket, read: () => snap, token: player.token, nickname: player.nickname });
    }
    await waitFor(() => midState, (snap) => snap && snap.connectedCount === 4, '四人回到線上');
    await waitFor(() => back[0].read(), (snap) => snap && snap.phase === 'reveal' && snap.self && snap.self.submitted, '學生答案還在');

    hostMid.disconnect();
    for (const player of back) player.socket.disconnect();
    clock += 90_000;

    const hostEnd = await open();
    let endState = null;
    hostEnd.on('room:state', (snap) => { endState = snap; });
    const again = await new Promise((resolve) => {
      hostEnd.emit('host:join', { roomCode: room.code, hostToken: room.hostToken }, resolve);
    });
    assert.equal(again.ok, true);
    await waitFor(() => endState, (snap) => snap && snap.phase === 'reveal', '揭曉中重連');
    for (const player of back) {
      const socket = await open();
      const ack = await new Promise((resolve) => {
        socket.emit('student:join', {
          roomCode: room.code,
          nickname: player.nickname,
          studentToken: player.token,
        }, resolve);
      });
      assert.equal(ack.ok, true);
    }
    await waitFor(() => endState, (snap) => snap && snap.connectedCount === 4, '揭曉後四人在線');
    const ended = await new Promise((resolve) => hostEnd.emit('host:end', {}, resolve));
    assert.equal(ended.ok, true);
    await waitFor(() => endState, (snap) => snap && snap.phase === 'ended' && snap.leaderboard && snap.leaderboard.length === 4, '結束課堂');

    store.rooms.delete(room.code);
    const hostGone = await open();
    const missing = await new Promise((resolve) => {
      hostGone.emit('host:join', { roomCode: room.code, hostToken: room.hostToken }, resolve);
    });
    assert.equal(missing.ok, false);
    assert.equal(missing.error.code, 'ROOM_NOT_FOUND');
  } finally {
    for (const socket of sockets) socket.close();
    handle.close();
  }
});
