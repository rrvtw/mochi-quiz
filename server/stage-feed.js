'use strict';

const { answerStats, leaderboard } = require('./views');

const feeds = new WeakMap();

function memory(room) {
  let feed = feeds.get(room);
  if (!feed) {
    feed = {
      questionIndex: null,
      seq: new Map(),
      lastOption: new Map(),
      seenAnswer: new Set(),
      nextSeq: 1,
      progressKey: '',
      closed: false,
      revealed: false,
    };
    feeds.set(room, feed);
  }
  return feed;
}

function modeOf(room) {
  if (room.phase === 'ready' || room.phase === 'answering' || room.phase === 'gathering') {
    return room.activeMovement === 'deferred' ? 'deferred' : 'live';
  }
  return room.movementMode === 'deferred' ? 'deferred' : 'live';
}

function publicQuestion(room) {
  if (room.questionIndex < 0) return null;
  const q = room.questions[room.questionIndex];
  return {
    id: q.id,
    type: q.type,
    text: q.prompt,
    seconds: q.timeLimitSec,
    options: q.options.map((o) => ({ id: o.id, text: o.label })),
    startsAt: room.openedAt,
    deadlineAt: room.closesAt,
  };
}

function progress(room) {
  const stats = answerStats(room);
  return {
    questionId: room.questionIndex >= 0 ? room.questions[room.questionIndex].id : null,
    answered: stats.answeredCount,
    online: [...room.students.values()].filter((s) => s.online).length,
    N: stats.answerDenom,
  };
}

function placements(room, feed) {
  const index = room.questionIndex;
  return [...room.students.values()].map((student) => {
    const answer = index >= 0 ? student.answers[index] : null;
    return {
      playerId: student.id,
      optionId: answer ? answer.optionId : null,
      seq: feed.seq.get(student.id) || null,
    };
  });
}

function revealPayload(room) {
  const q = room.questions[room.questionIndex];
  const board = leaderboard(room);
  const counts = {};
  for (const option of q.options) counts[option.id] = 0;
  let unanswered = 0;
  const results = [...room.students.values()].map((student) => {
    const answer = student.answers[room.questionIndex];
    if (answer && counts[answer.optionId] != null) counts[answer.optionId] += 1;
    else unanswered += 1;
    const row = board.find((item) => item.studentId === student.id);
    return {
      playerId: student.id,
      optionId: answer ? answer.optionId : null,
      correct: answer ? answer.correct : false,
      gained: answer && answer.correct ? answer.points : 0,
      total: student.score,
      rank: row ? row.rank : null,
      answerMsTotal: student.totalAnswerMs,
    };
  });
  return {
    questionId: q.id,
    correctOptionId: q.correctOptionId,
    counts,
    results,
    top5: board.slice(0, 5).map((row) => ({
      playerId: row.studentId,
      rank: row.rank,
      total: row.totalScore,
      gained: row.questionScore,
    })),
    unanswered,
  };
}

function resetQuestion(feed, room) {
  if (feed.questionIndex === room.questionIndex) return;
  feed.questionIndex = room.questionIndex;
  feed.seq = new Map();
  feed.lastOption = new Map();
  feed.seenAnswer = new Set();
  feed.nextSeq = 1;
  feed.progressKey = '';
  feed.closed = false;
  feed.revealed = false;
}

function stageEvents(room, now) {
  const feed = memory(room);
  const events = [];
  const mode = modeOf(room);
  resetQuestion(feed, room);
  const q = room.questionIndex >= 0 ? room.questions[room.questionIndex] : null;

  if (room.phase === 'ready' && q && !feed.questionSent) {
    feed.questionSent = true;
    events.push(['stage:question', {
      question: publicQuestion(room),
      placementMode: mode,
      online: progress(room).online,
      N: progress(room).N,
    }]);
  }
  if (room.phase !== 'ready') feed.questionSent = room.phase === 'ready';

  if ((room.phase === 'answering' || room.phase === 'gathering' || room.phase === 'reveal') && q) {
    for (const student of room.students.values()) {
      const answer = student.answers[room.questionIndex];
      if (!answer) continue;
      if (!feed.seq.has(student.id)) {
        const seq = feed.nextSeq;
        feed.nextSeq += 1;
        feed.seq.set(student.id, seq);
      }
      const seq = feed.seq.get(student.id);
      if (mode === 'deferred' && room.phase === 'answering') {
        if (!feed.seenAnswer.has(student.id)) {
          feed.seenAnswer.add(student.id);
          events.push(['stage:answered', { questionId: q.id, playerId: student.id, seq }]);
        }
        continue;
      }
      if (mode === 'live' && feed.lastOption.get(student.id) !== answer.optionId) {
        feed.lastOption.set(student.id, answer.optionId);
        events.push(['stage:placed', {
          questionId: q.id,
          playerId: student.id,
          optionId: answer.optionId,
          seq,
        }]);
      }
    }
  }

  if (q && (room.phase === 'answering' || room.phase === 'gathering' || room.phase === 'reveal')) {
    const prog = progress(room);
    const key = `${prog.answered}:${prog.online}:${prog.N}`;
    if (key !== feed.progressKey) {
      feed.progressKey = key;
      events.push(['stage:progress', prog]);
    }
  }

  if ((room.phase === 'gathering' || (room.phase === 'reveal' && mode === 'live')) && q && !feed.closed) {
    feed.closed = true;
    const deferred = mode === 'deferred';
    events.push(['round:closed', {
      questionId: q.id,
      reason: room.closeReason || 'timeout',
      placements: deferred ? placements(room, feed) : [],
      placeDurationMs: deferred ? 1500 : 0,
      revealAt: deferred ? room.gatherEndsAt : now,
    }]);
  }

  if (room.phase === 'reveal' && q && !feed.revealed) {
    feed.revealed = true;
    events.push(['reveal', revealPayload(room)]);
  }

  if (room.phase === 'ready' && room.questionIndex > 0 && !feed.nextSent) {
    feed.nextSent = true;
    events.push(['stage:next', { questionIndex: room.questionIndex }]);
  }
  if (room.phase !== 'ready') feed.nextSent = false;

  return events;
}

function stageSnapshot(room) {
  const mode = modeOf(room);
  const index = room.questionIndex;
  const hideChoice = mode === 'deferred' && room.phase === 'answering';
  return {
    placementMode: mode,
    phase: room.phase,
    roomCode: room.code,
    players: [...room.students.values()].map((student) => {
      const answer = index >= 0 ? student.answers[index] : null;
      const row = {
        id: student.id,
        nick: student.nickname,
        slot: student.slot,
        joinSeq: student.joinSeq || 0,
        online: student.online,
        answered: Boolean(answer),
      };
      if (!hideChoice && answer) row.optionId = answer.optionId;
      const seq = memory(room).seq.get(student.id);
      if (seq) row.seq = seq;
      return row;
    }),
  };
}

function emitStage(io, room, now) {
  const events = stageEvents(room, now || Date.now());
  if (!events.length) return events;
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.role !== 'host' || socket.data.roomCode !== room.code) continue;
    for (const [name, payload] of events) socket.emit(name, payload);
  }
  return events;
}

module.exports = { stageEvents, stageSnapshot, emitStage, modeOf };
