'use strict';

function seesChoices(room) {
  if (room.phase === 'gathering' || room.phase === 'reveal' || room.phase === 'ended') return true;
  return room.phase === 'answering' && room.activeMovement === 'live';
}

function seesCorrect(room) {
  return room.phase === 'reveal' || room.phase === 'ended';
}

function questionView(room) {
  if (room.questionIndex < 0) return null;
  const q = room.questions[room.questionIndex];
  if (room.phase === 'ready') {
    return { id: q.id, type: q.type, timeLimitSec: q.timeLimitSec, index: room.questionIndex };
  }
  const view = {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    timeLimitSec: q.timeLimitSec,
    index: room.questionIndex,
    options: q.options.map((o) => ({ id: o.id, label: o.label })),
  };
  if (seesCorrect(room)) {
    view.correctOptionId = q.correctOptionId;
    if (q.explanation) view.explanation = q.explanation;
  }
  return view;
}

function answerStats(room) {
  let answered = 0;
  let denom = 0;
  const index = room.questionIndex;
  for (const student of room.students.values()) {
    const has = index >= 0 && Boolean(student.answers[index]);
    if (has) answered += 1;
    if (student.online || has) denom += 1;
  }
  return { answeredCount: answered, answerDenom: denom };
}

function countsFor(room) {
  const q = room.questions[room.questionIndex];
  const counts = {};
  for (const option of q.options) counts[option.id] = 0;
  let unanswered = 0;
  for (const student of room.students.values()) {
    const answer = student.answers[room.questionIndex];
    if (answer && Object.prototype.hasOwnProperty.call(counts, answer.optionId)) counts[answer.optionId] += 1;
    else unanswered += 1;
  }
  return { counts, unanswered };
}

function questionPoints(student, index) {
  const answer = student.answers[index];
  if (!answer || !answer.correct) return 0;
  return answer.points;
}

function outcomeOf(student, room) {
  if (!seesCorrect(room) || room.questionIndex < 0) return undefined;
  const answer = student.answers[room.questionIndex];
  if (answer) return answer.correct ? 'correct' : 'wrong';
  if (!student.presentFor[room.questionIndex]) return 'late-join';
  return 'unanswered';
}

function leaderboard(room) {
  const index = room.questionIndex;
  const rows = [...room.students.values()].map((student) => ({
    studentId: student.id,
    nickname: student.nickname,
    slot: student.slot,
    totalScore: student.score,
    correctCount: student.correctCount,
    totalAnswerMs: student.totalAnswerMs,
    joinSeq: student.joinSeq || 0,
    questionScore: index >= 0 ? questionPoints(student, index) : 0,
  }));
  rows.sort((a, b) => b.totalScore - a.totalScore
    || a.totalAnswerMs - b.totalAnswerMs
    || a.joinSeq - b.joinSeq
    || a.nickname.localeCompare(b.nickname, 'zh-Hant'));
  let rank = 1;
  for (let i = 0; i < rows.length; i += 1) {
    if (i > 0) {
      const prev = rows[i - 1];
      if (prev.totalScore !== rows[i].totalScore || prev.totalAnswerMs !== rows[i].totalAnswerMs) rank = i + 1;
    }
    rows[i].rank = rank;
  }
  return rows;
}

function baseState(room, now) {
  const stats = answerStats(room);
  return {
    roomCode: room.code,
    title: room.title,
    phase: room.phase,
    questionIndex: room.questionIndex,
    questionCount: room.questions.length,
    serverNow: now,
    closesAt: room.phase === 'answering' ? room.closesAt : null,
    readyEndsAt: room.phase === 'ready' ? room.readyEndsAt : null,
    gatherEndsAt: room.phase === 'gathering' ? room.gatherEndsAt : null,
    studentCount: room.students.size,
    connectedCount: [...room.students.values()].filter((s) => s.online).length,
    capacity: 60,
    ...stats,
  };
}

function hostView(room, now) {
  const showChoices = seesChoices(room);
  const reveal = seesCorrect(room);
  const students = [...room.students.values()].map((student) => {
    const answer = room.questionIndex >= 0 ? student.answers[room.questionIndex] : null;
    const row = {
      id: student.id,
      nickname: student.nickname,
      slot: student.slot,
      online: student.online,
      submitted: Boolean(answer),
      joinSeq: student.joinSeq || 0,
    };
    if (showChoices && answer) row.optionId = answer.optionId;
    return row;
  });
  const view = {
    role: 'host',
    ...baseState(room, now),
    joinUrl: room.joinUrl,
    movementMode: room.movementMode === 'deferred' ? 'deferred' : 'live',
    placementMode: (room.phase === 'ready' || room.phase === 'answering' || room.phase === 'gathering')
      ? (room.activeMovement === 'deferred' ? 'deferred' : 'live')
      : (room.movementMode === 'deferred' ? 'deferred' : 'live'),
    placementModeLocked: room.movementLocked,
    activeMovement: room.activeMovement === 'deferred' ? 'deferred' : 'live',
    movementLocked: room.movementLocked,
    question: questionView(room),
    students,
    canStart: room.phase === 'lobby',
    canClose: room.phase === 'answering',
    canNext: room.phase === 'reveal' && room.questionIndex < room.questions.length - 1,
    canFinish: room.phase === 'reveal' && room.questionIndex === room.questions.length - 1,
    canEnd: room.phase !== 'ended',
    canSetMovement: !room.movementLocked && room.phase !== 'ready' && room.phase !== 'answering' && room.phase !== 'gathering',
    chatOn: room.chatOn !== false,
  };
  if (showChoices && room.questionIndex >= 0 && room.phase !== 'lobby') {
    const counted = countsFor(room);
    view.counts = counted.counts;
    view.unanswered = counted.unanswered;
  }
  if (reveal) {
    const board = leaderboard(room);
    view.leaderboard = board;
    view.top5 = board.slice(0, 5);
    const fifth = view.top5[4];
    view.tiedAtFifth = fifth ? board.slice(5).filter((row) => row.rank === fifth.rank).length : 0;
  }
  return view;
}

function studentView(room, studentId, now) {
  const student = room.students.get(studentId);
  const reveal = seesCorrect(room);
  const answer = student && room.questionIndex >= 0 ? student.answers[room.questionIndex] : null;
  const board = reveal ? leaderboard(room) : null;
  const mine = board && student ? board.find((row) => row.studentId === student.id) : null;
  const self = student ? {
    studentId: student.id,
    nickname: student.nickname,
    slot: student.slot,
    score: student.score,
    correctCount: student.correctCount,
    submitted: Boolean(answer),
    totalPlayers: room.students.size,
  } : null;
  if (self && answer) self.optionId = answer.optionId;
  if (self && reveal) {
    self.outcome = outcomeOf(student, room);
    self.questionScore = questionPoints(student, room.questionIndex);
    self.rank = mine ? mine.rank : null;
  }
  const view = {
    role: 'student',
    roomCode: room.code,
    title: room.title,
    phase: room.phase,
    questionIndex: room.questionIndex,
    questionCount: room.questions.length,
    serverNow: now,
    closesAt: room.phase === 'answering' ? room.closesAt : null,
    readyEndsAt: room.phase === 'ready' ? room.readyEndsAt : null,
    question: questionView(room),
    self,
  };
  if (student && room.phase === 'answering' && student.joinedAtMs > room.openedAt) view.lateBanner = true;
  return view;
}

module.exports = {
  hostView, studentView, seesChoices, leaderboard, answerStats, pointsForQuestion: questionPoints,
};
