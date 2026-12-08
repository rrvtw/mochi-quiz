/** WebGL 不可用時的平面後備。站位用 stage-layout.js，角色用 mochi.js。 */
export function createStage2D(root) {
  root.hidden = false;
  root.innerHTML = '<div class="flat-zones"></div><div class="flat-actors"></div>';
  const zonesEl = root.querySelector('.flat-zones');
  const actorsEl = root.querySelector('.flat-actors');
  const actors = new Map();
  let state = { students: [], roomCode: '' };

  function project(x, z) {
    const w = root.clientWidth || 1;
    const h = root.clientHeight || 1;
    return {
      px: w * (0.5 + x / 22),
      py: h * (0.48 + z / 16),
    };
  }

  function render() {
    if (!window.StageLayout || !window.Mochi) return;
    const type = state.question && state.question.type === 'ox' ? 'ox' : 'abcd';
    const players = (state.students || []).map((student, index) => ({
      id: student.id,
      zone: student.optionId || null,
      seq: index,
      joinSeq: student.joinSeq || index,
      nick: student.nickname,
    }));
    const laid = window.StageLayout.layoutDisc({ mode: type, players });
    const geo = laid.geometry;
    zonesEl.innerHTML = '';
    const paintZone = (id, zone, color) => {
      const p = project(zone.x, zone.z);
      const el = document.createElement('div');
      el.className = `flat-zone zone-${id}`;
      el.style.left = `${p.px}px`;
      el.style.top = `${p.py}px`;
      el.style.width = `${zone.r * 78}px`;
      el.style.height = `${zone.r * 78}px`;
      el.style.background = color;
      el.dataset.zone = id;
      el.textContent = id === 'hub' ? '' : id;
      zonesEl.appendChild(el);
    };
    if (state.phase === 'lobby' || state.phase === 'ready' || (laid.counts && laid.counts.hub > 0)) {
      paintZone('hub', geo.hub, 'rgba(255,255,255,.72)');
    }
    if (state.phase !== 'lobby') {
      Object.keys(geo.zones).forEach((id) => paintZone(id, geo.zones[id], window.StageLayout.ZONE_META[id].color));
    }

    const present = new Set(players.map((p) => p.id));
    for (const [id, node] of actors) {
      if (!present.has(id)) {
        node.el.remove();
        actors.delete(id);
      }
    }
    (state.students || []).forEach((student) => {
      const pos = laid.positions[student.id];
      if (!pos) return;
      let actor = actors.get(student.id);
      if (!actor) {
        const el = document.createElement('div');
        el.className = 'flat-actor';
        el.innerHTML = '<div class="sprite"></div><div class="nick"></div>';
        actorsEl.appendChild(el);
        actor = { el, nick: el.querySelector('.nick'), sprite: el.querySelector('.sprite'), face: '' };
        actors.set(student.id, actor);
      }
      const ident = window.Mochi.assign(String(state.roomCode), student.slot | 0);
      let face = ident.baseFace;
      if (state.phase === 'reveal') {
        face = student.optionId && state.question && student.optionId === state.question.correctOptionId ? 'correct' : 'wrong';
      } else if (state.phase === 'answering' || state.phase === 'ready' || state.phase === 'gathering') face = 'think';
      if (actor.face !== face) {
        actor.face = face;
        actor.sprite.innerHTML = window.Mochi.render({
          color: ident.color, pattern: ident.pattern, face, size: 72,
          uid: `f${student.slot}`, title: '',
        });
      }
      actor.nick.textContent = student.nickname || '';
      const p = project(pos.x, pos.z);
      actor.el.style.transform = `translate(${p.px - 36}px, ${p.py - 78}px)`;
    });
  }

  return {
    mode: '2d',
    setState(next) { state = next; render(); },
    resize() { render(); },
    dispose() { root.innerHTML = ''; },
    resetFps() {},
    fpsStats() { return { avg: 0, min: 0, rawMin: 0, frames: 0 }; },
    creatureCount() { return actors.size; },
    getCreatures() {
      return [...actors.keys()].map((id) => {
        const student = (state.students || []).find((s) => s.id === id);
        return { id, nickname: student && student.nickname, optionId: student && student.optionId, zone: student && student.optionId ? student.optionId : 'wait' };
      });
    },
  };
}
