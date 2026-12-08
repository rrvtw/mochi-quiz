'use strict';

const demo = require('./demo-questions.json');

const IDS = {
  ox: ['O', 'X'],
  abcd: ['A', 'B', 'C', 'D'],
};

function validateQuestions(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 30) {
    throw new Error('題目數量需介於 1 到 30 題');
  }
  return list.map((raw, index) => {
    const n = index + 1;
    const type = raw && (raw.type === 'ox' || raw.type === 'abcd') ? raw.type : null;
    if (!type) throw new Error(`第 ${n} 題題型不正確`);
    const ids = IDS[type];
    const prompt = String(raw.prompt || '').trim();
    if (!prompt || Array.from(prompt).length > 200) throw new Error(`第 ${n} 題題幹需為 1 到 200 字`);
    const seconds = Number(raw.timeLimitSec ?? raw.seconds);
    if (!Number.isInteger(seconds) || seconds < 5 || seconds > 60) {
      throw new Error(`第 ${n} 題秒數需為 5 到 60 的整數`);
    }
    if (!Array.isArray(raw.options) || raw.options.length !== ids.length) {
      throw new Error(type === 'ox' ? `第 ${n} 題必須剛好 2 個選項` : `第 ${n} 題必須剛好 4 個選項`);
    }
    const options = ids.map((id) => {
      const found = raw.options.find((o) => o && o.id === id);
      const label = String(found?.label ?? found?.text ?? '').trim();
      if (!found || !label || Array.from(label).length > 80) throw new Error(`第 ${n} 題選項 ${id} 無效`);
      return { id, label };
    });
    if (!ids.includes(raw.correctOptionId)) throw new Error(`第 ${n} 題的正確答案不在選項裡`);
    const explanation = String(raw.explanation || '').trim();
    return {
      id: String(raw.id || `q${n}`),
      type,
      prompt,
      timeLimitSec: seconds,
      options,
      correctOptionId: raw.correctOptionId,
      explanation: explanation ? explanation.slice(0, 300) : null,
    };
  });
}

function demoPack() {
  return {
    packId: demo.packId,
    title: demo.title,
    questions: validateQuestions(demo.questions),
  };
}

function publicQuestion(q) {
  return {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    timeLimitSec: q.timeLimitSec,
    options: q.options.map((o) => ({ id: o.id, label: o.label })),
  };
}

function publicPack(pack) {
  return {
    packId: pack.packId,
    title: pack.title,
    questionCount: pack.questions.length,
    questions: pack.questions.map(publicQuestion),
  };
}

module.exports = { validateQuestions, demoPack, publicPack, publicQuestion, IDS };
