'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { resolvePublicUrl } = require('./public-url');
const { demoPack, publicPack, validateQuestions } = require('./questions');
const { RoomStore } = require('./store');
const { hostView, studentView } = require('./views');
const { emitStage, stageSnapshot } = require('./stage-feed');

const publicDir = path.join(__dirname, '..', 'public');
const setsFile = path.join(__dirname, '..', 'data', 'sets.json');

function emitRoom(io, room) {
  if (!room) return;
  const now = Date.now();
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.roomCode !== room.code) continue;
    if (socket.data.role === 'host') socket.emit('room:state', hostView(room, now));
    else if (socket.data.role === 'student' && socket.data.studentId) {
      socket.emit('room:state', studentView(room, socket.data.studentId, now));
    }
  }
  emitStage(io, room, now);
}

function countSockets(io, code, pred, exceptId) {
  let n = 0;
  for (const socket of io.sockets.sockets.values()) {
    if (socket.id === exceptId) continue;
    if (socket.data.roomCode === code && pred(socket)) n += 1;
  }
  return n;
}

function createApp(opts = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));
  app.use((req, res, next) => {
    req.publicBase = resolvePublicUrl(req);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: true },
    maxHttpBufferSize: 1e6,
    pingInterval: 10000,
    pingTimeout: 20000,
  });
  const store = opts.store || new RoomStore({ onChange: (room) => emitRoom(io, room) });

  app.get('/api/health', (req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/demo', (req, res) => {
    res.json(publicPack(demoPack()));
  });

  app.post('/api/rooms', (req, res) => {
    try {
      let title;
      let questions;
      if (req.body && req.body.source === 'import') {
        const pack = req.body.pack || req.body;
        questions = validateQuestions(pack.questions);
        title = pack.title || '匯入題組';
        try {
          fs.mkdirSync(path.dirname(setsFile), { recursive: true });
          fs.writeFileSync(setsFile, JSON.stringify({ title, questions, savedAt: new Date().toISOString() }, null, 2));
        } catch (_) { /* 匯入仍可開房，寫檔失敗不擋流程 */ }
      } else {
        const pack = demoPack();
        title = pack.title;
        questions = pack.questions;
      }
      const room = store.create({ title, questions, publicBase: req.publicBase });
      res.status(201).json({
        roomCode: room.code,
        hostToken: room.hostToken,
        joinUrl: room.joinUrl,
        hostUrl: room.hostUrl,
        title: room.title,
        questionCount: room.questions.length,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: err.message || '題組不正確' } });
    }
  });

  app.get('/api/rooms/:code/card', async (req, res) => {
    const room = store.get(req.params.code);
    if (!room) {
      res.status(404).json({ ok: false, error: { code: 'ROOM_NOT_FOUND', message: '找不到這個房間' } });
      return;
    }
    const joinUrl = `${req.publicBase}/j/${room.code}`;
    const qrDataUrl = await QRCode.toDataURL(joinUrl, { width: 640, margin: 2, errorCorrectionLevel: 'M' });
    res.json({
      roomCode: room.code,
      joinUrl,
      qrDataUrl,
      phase: room.phase,
      studentCount: room.students.size,
    });
  });

  app.get('/vendor/three.module.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/javascript');
    res.sendFile(path.join(__dirname, '..', 'node_modules', 'three', 'build', 'three.module.js'));
  });

  function noCache(res) { res.setHeader('Cache-Control', 'no-cache'); }
  app.get('/', (req, res) => {
    noCache(res);
    res.sendFile(path.join(publicDir, 'index.html'));
  });
  app.get('/host/:code', (req, res) => {
    noCache(res);
    res.sendFile(path.join(publicDir, 'host.html'));
  });
  app.get('/j/:code', (req, res) => {
    noCache(res);
    res.sendFile(path.join(publicDir, 'play.html'));
  });
  app.use(express.static(publicDir, {
    index: false,
    setHeaders(res, filePath) {
      if (/\.(html|js|mjs|css)$/i.test(filePath)) noCache(res);
    },
  }));

  io.on('connection', (socket) => {
    socket.on('host:join', (payload = {}, ack) => {
      const auth = store._host(payload.roomCode, payload.hostToken);
      if (!auth.ok) {
        ack?.({ ok: false, error: auth.error });
        return;
      }
      socket.data.role = 'host';
      socket.data.roomCode = auth.room.code;
      socket.data.hostToken = payload.hostToken;
      store.catchUp(auth.room.code);
      store.noteHostSockets(auth.room.code, countSockets(io, auth.room.code, (s) => s.data.role === 'host'));
      ack?.({ ok: true });
      socket.emit('stage:snapshot', stageSnapshot(auth.room));
      emitRoom(io, auth.room);
    });

    socket.on('student:join', (payload = {}, ack) => {
      const result = store.joinStudent(payload.roomCode, {
        nickname: payload.nickname,
        studentToken: payload.studentToken,
      });
      if (!result.ok) {
        ack?.({ ok: false, error: result.error });
        return;
      }
      socket.data.role = 'student';
      socket.data.roomCode = result.room.code;
      socket.data.studentId = result.student.id;
      store.catchUp(result.room.code);
      ack?.({
        ok: true,
        studentToken: result.student.token,
        studentId: result.student.id,
        nickname: result.student.nickname,
        slot: result.student.slot,
        resumed: Boolean(result.resumed),
      });
      emitRoom(io, result.room);
    });

    socket.on('student:answer', (payload = {}, ack) => {
      if (socket.data.role !== 'student') {
        ack?.({ status: 'invalid', message: '這個答案送不出去，請重新選擇' });
        return;
      }
      const result = store.answer(socket.data.roomCode, socket.data.studentId, payload.optionId);
      const body = {
        status: result.status,
        message: result.message,
        answerOptionId: result.answerOptionId,
        questionIndex: result.questionIndex,
      };
      ack?.(body);
      if (result.changed && result.room) emitRoom(io, result.room);
    });

    function hostAction(handler) {
      return (payload, ack) => {
        if (typeof payload === 'function') {
          ack = payload;
          payload = {};
        }
        if (socket.data.role !== 'host' || !socket.data.hostToken) {
          const error = { code: 'BAD_HOST', message: '只有主持人可以操作' };
          ack?.({ ok: false, error });
          return;
        }
        const result = handler(payload || {});
        if (!result.ok) {
          ack?.({ ok: false, error: result.error });
          return;
        }
        ack?.({ ok: true });
        if (result.changed && result.room) emitRoom(io, result.room);
      };
    }

    socket.on('host:start', hostAction(() => store.start(socket.data.roomCode, socket.data.hostToken)));
    socket.on('host:close', hostAction(() => store.close(socket.data.roomCode, socket.data.hostToken)));
    socket.on('host:next', hostAction(() => store.next(socket.data.roomCode, socket.data.hostToken)));
    socket.on('host:end', hostAction(() => store.end(socket.data.roomCode, socket.data.hostToken)));
    socket.on('host:movement', hostAction((payload) => store.setMovement(
      socket.data.roomCode,
      socket.data.hostToken,
      payload.mode,
    )));
    socket.on('host:chat', hostAction((payload) => store.setChat(
      socket.data.roomCode,
      socket.data.hostToken,
      payload.enabled,
    )));

    socket.on('student:chat', (payload = {}, ack) => {
      if (socket.data.role !== 'student') {
        ack?.({ status: 'invalid' });
        return;
      }
      const result = store.chat(socket.data.roomCode, socket.data.studentId, payload.text);
      ack?.({ status: result.status });
      if (result.status !== 'sent') return;
      const line = { nickname: result.nickname, text: result.text };
      for (const peer of io.sockets.sockets.values()) {
        if (peer.data.role === 'host' && peer.data.roomCode === socket.data.roomCode) {
          peer.emit('chat:line', line);
        }
      }
    });

    socket.on('disconnect', () => {
      const code = socket.data.roomCode;
      if (!code) return;
      if (socket.data.role === 'host') {
        const left = countSockets(io, code, (s) => s.data.role === 'host', socket.id);
        store.noteHostSockets(code, left);
      } else if (socket.data.role === 'student') {
        const left = countSockets(
          io,
          code,
          (s) => s.data.role === 'student' && s.data.studentId === socket.data.studentId,
          socket.id,
        );
        const room = store.setOnline(code, socket.data.studentId, left > 0);
        if (room) emitRoom(io, room);
      }
    });
  });

  const sweep = setInterval(() => store.sweep(), 30 * 1000);
  if (typeof sweep.unref === 'function') sweep.unref();

  function close() {
    clearInterval(sweep);
    store.dispose();
    io.close();
    server.close();
  }

  return { app, server, io, store, close };
}

module.exports = { createApp, emitRoom };
