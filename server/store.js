'use strict';

const crypto = require('crypto');

const HOST_GRACE_MS = 2 * 60 * 60 * 1000;
const CAPACITY = 60;

function normalizeCode(code) {
  const s = String(code || '').trim();
  return /^\d{6}$/.test(s) ? s : null;
}

function makeCode(existing) {
  for (let i = 0; i < 40; i += 1) {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    if (!existing.has(code)) return code;
  }
  throw new Error('無法產生教室代碼');
}

function cleanNickname(input) {
  const t = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (!t || /[\u0000-\u001F]/.test(t)) return null;
  if (Array.from(t).length > 12) return null;
  return t;
}

function foldName(s) {
  return String(s).replace(/\s+/g, '').toLocaleLowerCase('zh-Hant');
}

function assignNickname(room, requested) {
  const used = new Set([...room.students.values()].map((s) => foldName(s.nickname)));
  if (!used.has(foldName(requested))) return requested;
  for (let n = 2; n < 500; n += 1) {
    const candidate = `${requested}#${n}`;
    if (!used.has(foldName(candidate))) return candidate;
  }
  return `${requested}#${room.students.size + 2}`;
}

function allocSlot(room) {
  const used = new Set([...room.students.values()].map((s) => s.slot));
  let i = 0;
  while (used.has(i)) i += 1;
  return i;
}

function pointsFor(totalMs, remainingMs, correct) {
  if (!correct) return 0;
  const ratio = totalMs <= 0 ? 0 : Math.max(0, remainingMs) / totalMs;
  return Math.floor(1000 * (0.5 + 0.5 * ratio));
}

class RoomStore {
  constructor(opts = {}) {
    this.now = opts.now || (() => Date.now());
    this.schedule = opts.schedule || ((fn, ms) => setTimeout(fn, ms));
    this.clearHandle = opts.clear || ((handle) => clearTimeout(handle));
    this.onChange = opts.onChange || (() => {});
    this.capacity = opts.capacity || CAPACITY;
    this.readyMs = opts.readyMs ?? 3000;
    this.gatherMs = opts.gatherMs ?? 1500;
    this.answerGapMs = opts.answerGapMs ?? 120;
    this.hostGraceMs = opts.hostGraceMs ?? HOST_GRACE_MS;
    this.rooms = new Map();
  }

  create({ title, questions, publicBase }) {
    const code = makeCode(this.rooms);
    const hostToken = crypto.randomBytes(24).toString('hex');
    const base = String(publicBase || '').replace(/\/+$/, '');
    const room = {
      code,
      hostToken,
      title: String(title || '糰子快答').trim() || '糰子快答',
      questions,
      phase: 'lobby',
      questionIndex: -1,
      scoredCount: 0,
      openedAt: null,
      closesAt: null,
      readyEndsAt: null,
      gatherEndsAt: null,
      movementMode: 'live',
      activeMovement: 'live',
      chatOn: true,
      joinClock: 0,
      closeReason: null,
      movementLocked: false,
      endAfterGather: false,
      students: new Map(),
      joinUrl: `${base}/j/${code}`,
      hostUrl: `${base}/host/${code}`,
      hostExpiresAt: null,
      timer: null,
      createdAt: this.now(),
    };
    this.rooms.set(code, room);
    return room;
  }

  get(code) {
    const normalized = normalizeCode(code);
    return normalized ? this.rooms.get(normalized) || null : null;
  }

  _host(code, token) {
    const room = this.get(code);
    if (!room) return { ok: false, error: { code: 'ROOM_NOT_FOUND', message: '找不到這個房間' } };
    if (!token || token !== room.hostToken) {
      return { ok: false, error: { code: 'BAD_HOST', message: '只有主持人可以操作' } };
    }
    return { ok: true, room };
  }

  _arm(room, fn, ms) {
    this._clearTimer(room);
    const token = { cancelled: false, handle: null };
    room.timer = token;
    token.handle = this.schedule(() => {
      if (token.cancelled) return;
      fn();
      this.onChange(room);
    }, Math.max(0, ms));
  }

  _clearTimer(room) {
    if (!room.timer) return;
    room.timer.cancelled = true;
    if (room.timer.handle) this.clearHandle(room.timer.handle);
    room.timer = null;
  }

  noteHostSockets(code, count) {
    const room = this.get(code);
    if (!room) return;
    room.hostExpiresAt = count > 0 ? null : this.now() + this.hostGraceMs;
  }

  setOnline(code, studentId, online) {
    const room = this.get(code);
    if (!room) return null;
    const student = room.students.get(studentId);
    if (!student) return null;
    student.online = Boolean(online);
    return room;
  }

  catchUp(code) {
    const room = this.get(code);
    if (!room) return null;
    const now = this.now();
    if (room.phase === 'ready' && room.readyEndsAt && now >= room.readyEndsAt) {
      const question = room.questions[room.questionIndex];
      room.phase = 'answering';
      room.openedAt = room.readyEndsAt;
      room.closesAt = room.openedAt + question.timeLimitSec * 1000;
      room.readyEndsAt = null;
      for (const student of room.students.values()) student.presentFor[room.questionIndex] = true;
      this._clearTimer(room);
    }
    if (room.phase === 'answering' && room.closesAt && now >= room.closesAt) {
      const closedAt = room.closesAt;
      this._closeQuestion(room, 'timeout');
      if (room.phase === 'gathering') {
        const gatherEnd = closedAt + this.gatherMs;
        if (now >= gatherEnd) {
          this._reveal(room);
          if (room.endAfterGather) {
            room.phase = 'ended';
            room.movementLocked = true;
            room.gatherEndsAt = null;
          }
        } else {
          room.gatherEndsAt = gatherEnd;
        }
      }
    } else if (room.phase === 'gathering' && room.gatherEndsAt && now >= room.gatherEndsAt) {
      this._reveal(room);
      if (room.endAfterGather) {
        room.phase = 'ended';
        room.movementLocked = true;
        room.gatherEndsAt = null;
      }
    }
    if (room.phase === 'ready' && room.readyEndsAt && now < room.readyEndsAt) {
      this._arm(room, () => this._beginAnswering(room), room.readyEndsAt - now);
    } else if (room.phase === 'answering' && room.closesAt && now < room.closesAt) {
      this._arm(room, () => {
        if (room.phase === 'answering') this._closeQuestion(room, 'timeout');
      }, room.closesAt - now);
    } else if (room.phase === 'gathering' && room.gatherEndsAt && now < room.gatherEndsAt) {
      this._arm(room, () => {
        if (room.phase !== 'gathering') return;
        this._reveal(room);
        if (room.endAfterGather) {
          room.phase = 'ended';
          room.movementLocked = true;
          room.gatherEndsAt = null;
        }
      }, room.gatherEndsAt - now);
    }
    return room;
  }

  sweep() {
    const t = this.now();
    for (const [code, room] of this.rooms) {
      if (room.hostExpiresAt && t >= room.hostExpiresAt) {
        this._clearTimer(room);
        this.rooms.delete(code);
      }
    }
  }

  dispose() {
    for (const room of this.rooms.values()) this._clearTimer(room);
  }

  setMovement(code, token, mode) {
    const auth = this._host(code, token);
    if (!auth.ok) return auth;
    if (mode !== 'live' && mode !== 'deferred') {
      return { ok: false, error: { code: 'VALIDATION', message: '跑位方式不正確' } };
    }
    const room = auth.room;
    if (room.movementLocked || room.phase === 'ready' || room.phase === 'answering' || room.phase === 'gathering') {
      return { ok: false, error: { code: 'LOCKED', message: '這題已經開始，跑位方式不能改' } };
    }
    room.movementMode = mode;
    return { ok: true, changed: true, room };
  }

  setChat(code, token, enabled) {
    const auth = this._host(code, token);
    if (!auth.ok) return auth;
    auth.room.chatOn = Boolean(enabled);
    return { ok: true, changed: true, room: auth.room };
  }

  chat(code, studentId, raw) {
    const room = this.get(code);
    const student = room && studentId ? room.students.get(studentId) : null;
    if (!room || !student || room.phase === 'ended') return { status: 'invalid' };
    const text = String(raw ?? '').replace(/[\u0000-\u001F]/g, '').trim();
    if (!text) return { status: 'invalid' };
    if (Array.from(text).length > 30) return { status: 'too_long' };
    const now = this.now();
    if (student.lastChatAt && now - student.lastChatAt < 2000) return { status: 'too_fast' };
    student.lastChatAt = now;
    return { status: 'sent', text, nickname: student.nickname, studentId: student.id };
  }

  start(code, token) {
    const auth = this._host(code, token);
    if (!auth.ok) return auth;
    const room = auth.room;
    if (room.phase !== 'lobby') return { ok: false, error: { code: 'BAD_PHASE', message: '現在不能開始' } };
    if (!room.questions.length) return { ok: false, error: { code: 'VALIDATION', message: '沒有題目' } };
    room.questionIndex = 0;
    this._beginReady(room);
    return { ok: true, changed: true, room };
  }

  close(code, token) {
    const auth = this._host(code, token);
    if (!auth.ok) return auth;
    const room = auth.room;
    if (room.phase !== 'answering') {
      return { ok: false, error: { code: 'BAD_PHASE', message: '現在沒有開放作答' } };
    }
    this._closeQuestion(room, 'host');
    return { ok: true, changed: true, room };
  }

  next(code, token) {
    const auth = this._host(code, token);
    if (!auth.ok) return auth;
    const room = auth.room;
    if (room.phase !== 'reveal') return { ok: false, error: { code: 'BAD_PHASE', message: '現在不能換題' } };
    if (room.questionIndex + 1 >= room.questions.length) {
      this._clearTimer(room);
      room.phase = 'ended';
      room.movementLocked = true;
      room.closesAt = null;
      room.readyEndsAt = null;
      return { ok: true, changed: true, room };
    }
    room.questionIndex += 1;
    this._beginReady(room);
    return { ok: true, changed: true, room };
  }

  end(code, token) {
    const auth = this._host(code, token);
    if (!auth.ok) return auth;
    const room = auth.room;
    if (room.phase === 'ended') return { ok: false, error: { code: 'BAD_PHASE', message: '這場已經結束' } };
    if (room.phase === 'answering' && room.activeMovement === 'deferred') {
      room.endAfterGather = true;
      this._closeQuestion(room, 'host');
      return { ok: true, changed: true, room };
    }
    if (room.phase === 'answering' || room.phase === 'gathering') this._reveal(room);
    else this._clearTimer(room);
    room.phase = 'ended';
    room.movementLocked = true;
    room.closesAt = null;
    room.readyEndsAt = null;
    room.gatherEndsAt = null;
    room.endAfterGather = false;
    return { ok: true, changed: true, room };
  }

  joinStudent(code, { nickname, studentToken } = {}) {
    const room = this.get(code);
    if (!room) {
      return { ok: false, error: { code: 'ROOM_NOT_FOUND', message: '找不到這個房間，請確認 6 位數字' } };
    }
    if (studentToken) {
      const existing = [...room.students.values()].find((s) => s.token === studentToken);
      if (existing) {
        existing.online = true;
        return { ok: true, changed: true, resumed: true, room, student: existing };
      }
    }
    if (room.phase === 'ended') {
      return { ok: false, error: { code: 'ROOM_ENDED', message: '這場糰子快答已經結束' } };
    }
    const cleaned = cleanNickname(nickname);
    if (!cleaned) return { ok: false, error: { code: 'NICKNAME_INVALID', message: '暱稱需要 1 到 12 個字' } };
    if (room.students.size >= this.capacity) {
      return { ok: false, error: { code: 'ROOM_FULL', message: '房間已滿' } };
    }
    const student = {
      id: `s_${crypto.randomBytes(4).toString('hex')}`,
      token: crypto.randomBytes(24).toString('hex'),
      nickname: assignNickname(room, cleaned),
      slot: allocSlot(room),
      joinSeq: room.joinClock,
      score: 0,
      correctCount: 0,
      totalAnswerMs: 0,
      online: true,
      answers: {},
      accounted: {},
      presentFor: {},
      joinedAtMs: this.now(),
    };
    if (room.phase === 'answering') student.presentFor[room.questionIndex] = true;
    room.joinClock += 1;
    room.students.set(student.id, student);
    if (room.scoredCount > 0) this._backfill(student, room);
    return { ok: true, changed: true, resumed: false, room, student };
  }

  answer(code, studentId, optionId) {
    const room = this.get(code);
    const student = room && studentId ? room.students.get(studentId) : null;
    if (!room || !student) {
      return { status: 'invalid', message: '這個答案送不出去，請重新選擇', changed: false };
    }
    const index = room.questionIndex;
    const existing = index >= 0 ? student.answers[index] : null;
    if (room.phase !== 'answering') {
      if (room.phase === 'gathering' || room.phase === 'reveal' || room.phase === 'ended') {
        return {
          status: 'locked',
          answerOptionId: existing ? existing.optionId : undefined,
          message: '這題已經截止，不能再改',
          changed: false,
        };
      }
      return { status: 'invalid', message: '這個答案送不出去，請重新選擇', changed: false };
    }
    if (this.now() >= room.closesAt) {
      this._closeQuestion(room, 'timeout');
      return { status: 'late', message: '來不及了，這題已經截止', changed: true, room };
    }
    const question = room.questions[index];
    if (!question.options.some((o) => o.id === optionId)) {
      return { status: 'invalid', message: '這個答案送不出去，請重新選擇', changed: false };
    }
    const now = this.now();
    if (existing && existing.optionId === optionId && !student.pendingOption) {
      return { status: 'accepted', answerOptionId: optionId, questionIndex: index, changed: false };
    }
    if (student.answerNotBefore && now < student.answerNotBefore) {
      student.pendingOption = optionId;
      if (!student.answerFlush) {
        const wait = Math.max(0, student.answerNotBefore - now);
        const handle = this.schedule(() => {
          student.answerFlush = null;
          if (room.phase !== 'answering') return;
          const opt = student.pendingOption;
          student.pendingOption = null;
          if (!opt) return;
          this._writeAnswer(room, student, opt, this.now());
          this.onChange(room);
        }, wait);
        student.answerFlush = handle;
        if (handle && typeof handle === 'object') handle.kind = 'answer';
      }
      return {
        status: 'accepted', answerOptionId: optionId, questionIndex: index, pending: true, changed: false,
      };
    }
    this._writeAnswer(room, student, optionId, now);
    return { status: 'accepted', answerOptionId: optionId, questionIndex: index, changed: true, room };
  }

  _writeAnswer(room, student, optionId, now) {
    const index = room.questionIndex;
    const question = room.questions[index];
    const total = question.timeLimitSec * 1000;
    const correct = optionId === question.correctOptionId;
    student.answers[index] = {
      optionId,
      submittedAt: now,
      elapsedMs: Math.max(0, now - room.openedAt),
      correct,
      points: pointsFor(total, Math.max(0, room.closesAt - now), correct),
      scored: false,
    };
    student.pendingOption = null;
    student.answerNotBefore = now + this.answerGapMs;
    if (student.answerFlush) {
      this.clearHandle(student.answerFlush);
      student.answerFlush = null;
    }
    return student.answers[index];
  }

  _takePending(room) {
    if (room.phase !== 'answering') return;
    const now = this.now();
    for (const student of room.students.values()) {
      if (!student.pendingOption) continue;
      this._writeAnswer(room, student, student.pendingOption, now);
    }
  }

  _beginReady(room) {
    room.phase = 'ready';
    room.activeMovement = room.movementMode;
    room.movementLocked = true;
    room.readyEndsAt = this.now() + this.readyMs;
    room.closesAt = null;
    room.openedAt = null;
    room.gatherEndsAt = null;
    this._arm(room, () => this._beginAnswering(room), this.readyMs);
  }

  _beginAnswering(room) {
    if (room.phase !== 'ready') return;
    const question = room.questions[room.questionIndex];
    room.phase = 'answering';
    room.openedAt = this.now();
    room.closesAt = room.openedAt + question.timeLimitSec * 1000;
    room.readyEndsAt = null;
    for (const student of room.students.values()) student.presentFor[room.questionIndex] = true;
    this._arm(room, () => {
      if (room.phase === 'answering') this._closeQuestion(room, 'timeout');
    }, question.timeLimitSec * 1000);
  }

  _closeQuestion(room, reason) {
    if (room.phase !== 'answering') return false;
    this._takePending(room);
    this._clearTimer(room);
    room.closeReason = reason || 'timeout';
    if (room.activeMovement === 'deferred') {
      room.phase = 'gathering';
      room.closesAt = null;
      room.gatherEndsAt = this.now() + this.gatherMs;
      this._arm(room, () => {
        if (room.phase !== 'gathering') return;
        this._reveal(room);
        if (room.endAfterGather) {
          room.phase = 'ended';
          room.movementLocked = true;
          room.gatherEndsAt = null;
        }
      }, this.gatherMs);
      return true;
    }
    this._reveal(room);
    return true;
  }

  _reveal(room) {
    if (room.phase !== 'answering' && room.phase !== 'gathering') return false;
    this._clearTimer(room);
    const index = room.questionIndex;
    if (room.scoredCount !== index + 1) {
      for (const student of room.students.values()) this._account(student, room, index);
      room.scoredCount = index + 1;
    }
    room.phase = 'reveal';
    room.movementLocked = false;
    room.closesAt = null;
    room.gatherEndsAt = null;
    room.readyEndsAt = null;
    return true;
  }

  _account(student, room, index) {
    if (student.accounted[index]) return;
    const total = room.questions[index].timeLimitSec * 1000;
    const answer = student.answers[index];
    if (answer) {
      if (!answer.scored) {
        answer.scored = true;
        if (answer.correct) {
          student.score += answer.points;
          student.correctCount += 1;
        }
        student.totalAnswerMs += Math.min(total, Math.max(0, answer.elapsedMs));
      }
    } else {
      student.totalAnswerMs += total;
    }
    student.accounted[index] = true;
  }

  _backfill(student, room) {
    for (let i = 0; i < room.scoredCount; i += 1) this._account(student, room, i);
  }
}

module.exports = { RoomStore, pointsFor, cleanNickname, normalizeCode, CAPACITY, HOST_GRACE_MS };
