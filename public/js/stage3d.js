import { createStage } from './stage-core.js';

const SHAPES = {
  A: 'M12 2.5L14.8 8.7L21.5 9.4L16.5 13.9L17.9 20.5L12 17.1L6.1 20.5L7.5 13.9L2.5 9.4L9.2 8.7Z',
  B: 'M12 21C3 14.5 2.5 9 6 6.3C8.6 4.4 11 5.8 12 8C13 5.8 15.4 4.4 18 6.3C21.5 9 21 14.5 12 21Z',
  C: 'M12 2.5L20.2 7.25L20.2 16.75L12 21.5L3.8 16.75L3.8 7.25Z',
  D: 'M12 2.5C12 2.5 5 10 5 15A7 7 0 0 0 19 15C19 10 12 2.5 12 2.5Z',
  O: 'M19.5 12A7.5 7.5 0 1 1 4.5 12A7.5 7.5 0 1 1 19.5 12Z',
  X: 'M5 5L19 19M19 5L5 19',
};

function wordOf(id, options) {
  if (id === 'O') return '對';
  if (id === 'X') return '錯';
  const opt = (options || []).find((o) => o.id === id);
  return opt ? opt.label : '';
}

export function createStage3D(canvas) {
  window.SHAPE_PATHS = SHAPES;
  let core = null;
  let mode = 'abcd';
  let zoneSig = '';
  let state = { phase: 'lobby', students: [], roomCode: '000000', question: null };
  const seqs = new Map();
  let questionIndex = null;
  let scaleLock = null;
  const deltas = [];
  let warmed = 0;
  let prev = 0;
  let started = performance.now();
  let loopOn = true;
  let chain = Promise.resolve();
  const ready = boot().catch((err) => {
    window.__stageError = String((err && err.stack) || err);
    console.error(err);
  });

  async function boot() {
    const w = canvas.clientWidth || 1280;
    const h = canvas.clientHeight || 720;
    core = await createStage({
      canvas,
      mode,
      width: w,
      height: h,
      shiftY: 0,
      zonesInfo: {},
    });
    requestAnimationFrame(loop);
  }

  function loop(now) {
    if (!loopOn) return;
    requestAnimationFrame(loop);
    if (warmed > 8) deltas.push(now - (prev || now));
    prev = now;
    if (deltas.length > 120) deltas.shift();
    warmed += 1;
    if (core && !window.__lockPixelRatio && deltas.length >= 8) {
      const avg = 1000 / (deltas.reduce((a, b) => a + b, 0) / deltas.length);
      if (avg < 30 && core.canRelax()) {
        core.relax();
        deltas.length = 0;
        warmed = 0;
      }
    }
    if (!core || state.phase === 'ended') return;
    core.update((now - started) / 1000);
    core.render();
    paintLabels();
  }

  const labelNodes = new Map();
  function cardRects() {
    return [...document.querySelectorAll('.top5, .qr-card, .prompt, .correct, .countbar, .topbar, .clock')]
      .filter((el) => !el.hidden && el.getClientRects().length)
      .map((el) => el.getBoundingClientRect());
  }
  function hitsCard(box, rects) {
    const pad = 10;
    return rects.some((r) => box.left < r.right + pad && box.right > r.left - pad && box.top < r.bottom + pad && box.bottom > r.top - pad);
  }
  function paintLabels() {
    const root = document.getElementById('stage-labels');
    if (!root || !core) return;
    const show = state.phase === 'lobby' || state.phase === 'ready' || state.phase === 'answering' || state.phase === 'gathering' || state.phase === 'reveal';
    if (!show || !core.actors.size) {
      if (labelNodes.size) { root.replaceChildren(); labelNodes.clear(); }
      return;
    }
    root.classList.toggle('crowd', core.actors.size > 40);
    const byId = new Map((state.students || []).map((student) => [student.id, student]));
    const seen = new Set();
    const blockers = cardRects();
    const rootRect = root.getBoundingClientRect();
    const placed = [];
    core.actors.forEach((actor, id) => {
      const student = byId.get(id);
      const nick = (student && student.nickname) || (actor.p && actor.p.nick) || '';
      if (!nick || actor.shown === false || actor.headTop == null) return;
      seen.add(id);
      const pt = core.project(actor.drawX ?? actor.x, actor.headTop, actor.drawZ ?? actor.z);
      let node = labelNodes.get(id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'nick-tag';
        root.appendChild(node);
        labelNodes.set(id, node);
      }
      if (node.textContent !== nick) node.textContent = nick;
      const step = 1 / (window.devicePixelRatio || 1);
      const snap = (v) => Math.round(v / step) * step;
      const stagger = Math.round(((actor.ph || 0) % 1) * 8);
      node.style.left = `${snap(pt.x)}px`;
      node.style.top = `${snap(pt.y - stagger)}px`;
      node.style.opacity = '1';
      const inside = pt.x < 8 || pt.y < 8 || pt.x > rootRect.width - 8 || pt.y > rootRect.height - 8;
      node.hidden = inside;
      if (!inside) {
        const box = node.getBoundingClientRect();
        node.hidden = hitsCard(box, blockers);
        if (!node.hidden) placed.push({ node, box, y: box.bottom });
      }
    });
    placed.sort((a, b) => b.y - a.y);
    const kept = [];
    for (const item of placed) {
      const hit = kept.some((other) => item.box.left < other.right && item.box.right > other.left && item.box.top < other.bottom && item.box.bottom > other.top);
      if (hit) item.node.style.opacity = '0';
      else kept.push(item.box);
    }
    for (const [id, node] of labelNodes) {
      if (!seen.has(id)) {
        node.remove();
        labelNodes.delete(id);
      }
    }
  }

  async function apply(next) {
    state = next || state;
    await ready;
    if (!core || !window.Mochi) return;
    const type = state.question && state.question.type === 'ox' ? 'ox' : 'abcd';
    const zonesInfo = {};
    for (const opt of (state.question && state.question.options) || []) zonesInfo[opt.id] = { label: wordOf(opt.id, state.question.options) };
    core.setZones(zonesInfo);
    const sig = `${type}|${Object.keys(zonesInfo).sort().map((id) => id + (zonesInfo[id].label || '')).join(',')}`;
    if (type !== mode || sig !== zoneSig) {
      mode = type;
      zoneSig = sig;
      core.setMode(type, true);
    }
    if (state.questionIndex !== questionIndex) {
      questionIndex = state.questionIndex;
      seqs.clear();
    }
    const list = (state.students || []).map((student) => {
      const ident = window.Mochi.assign(String(state.roomCode), student.slot | 0);
      if (student.optionId && !seqs.has(student.id)) seqs.set(student.id, seqs.size + 1);
      let face = ident.baseFace;
      if (state.phase === 'reveal') face = student.optionId && student.optionId === state.question.correctOptionId ? 'correct' : 'wrong';
      else if (state.phase === 'answering' || state.phase === 'ready' || state.phase === 'gathering') face = student.optionId ? 'idle' : 'think';
      return {
        id: student.id,
        nick: student.nickname,
        color: ident.color,
        pattern: ident.pattern,
        face,
        zone: student.optionId || null,
        seq: seqs.get(student.id) || 0,
        joinSeq: student.joinSeq || 0,
        online: student.online !== false,
      };
    });
    await core.setPlayers(list);
    const fast = state.placementMode === 'deferred' ? 1.6 : 1;
    const placing = state.phase === 'answering' || state.phase === 'gathering' || state.phase === 'reveal';
    const anyZoned = list.some((p) => p.zone);
    if (!placing) {
      core.scale = 1;
      scaleLock = null;
    }
    const lockNow = placing && anyZoned && scaleLock === state.questionIndex;
    const reveal = state.phase === 'reveal';
    core.layout(list, {
      t: core.t,
      sticky: lockNow,
      ignoreHub: placing && anyZoned,
      fast,
      instant: state.phase === 'lobby' || state.phase === 'ready' || reveal,
      keepReaction: reveal,
    });
    if (placing && anyZoned) scaleLock = state.questionIndex;
    const waiting = (core.lastLayout && core.lastLayout.counts && core.lastLayout.counts.hub) || 0;
    Object.entries(core.platforms).forEach(([id, platform]) => {
      const showHub = state.phase === 'lobby' || state.phase === 'ready' || waiting > 0;
      platform.group.visible = id === 'hub' ? showHub : state.phase !== 'lobby';
      if (platform.glow && platform.glow.material && state.phase !== 'reveal') platform.glow.material.opacity = 0;
    });
    if (state.phase === 'reveal' && state.question && state.question.correctOptionId) {
      core.highlight(state.question.correctOptionId, core.t);
      list.forEach((p) => {
        const actor = core.actors.get(p.id);
        if (!actor || actor._reacted === state.questionIndex) return;
        actor._reacted = state.questionIndex;
        if (p.zone === state.question.correctOptionId) actor.cheer(core.t, 0);
        else actor.sad(core.t, 0);
      });
    }
  }

  return {
    mode: '3d',
    setState(next) {
      chain = chain.then(() => apply(next)).catch((err) => { console.error(err); });
    },
    resize() {
      if (!core) return;
      core.resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
    },
    pause() {},
    dispose() { loopOn = false; },
    resetFps() { deltas.length = 0; warmed = 0; },
    fpsStats() {
      if (!deltas.length) return { avg: 0, min: 0, rawMin: 0, frames: 0 };
      const sum = deltas.reduce((a, b) => a + b, 0);
      const sorted = [...deltas].sort((a, b) => a - b);
      const worst = sorted[sorted.length - 1];
      const median = sorted[Math.floor(sorted.length / 2)] || worst;
      const kept = sorted.filter((d) => d <= median * 2);
      const pool = kept.length > 8 ? kept.slice(0, -2) : kept;
      const sustained = pool.length ? pool[pool.length - 1] : worst;
      return { avg: 1000 / (sum / deltas.length), min: 1000 / sustained, rawMin: 1000 / worst, frames: deltas.length };
    },
    creatureCount() { return core ? core.actors.size : 0; },
    renderInfo() {
      if (!core) return null;
      return {
        pixelRatio: core.pixelRatio(),
        tier: core.tier(),
        buffer: [canvas.width, canvas.height],
        css: [canvas.clientWidth, canvas.clientHeight],
        dpr: window.devicePixelRatio || 1,
      };
    },
    drawCalls() { return core ? core.renderer.info.render.calls : 0; },
    getCreatures() {
      if (!core) return [];
      return [...core.actors.values()].map((actor) => ({
        id: actor.p.id,
        nickname: actor.p.nick,
        optionId: actor.p.zone,
        zone: actor.region === 'hub' ? 'wait' : actor.region,
        x: actor.x,
        z: actor.z,
        moving: actor.mode === 'run',
        pose: actor.mode,
        lift: actor.m.root.position.y,
        squash: actor.m.squash.scale.y,
      }));
    },
  };
}
