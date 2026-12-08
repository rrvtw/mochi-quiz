// 投影舞台：圓頭、短身、逐像素邊緣與面向鏡頭的臉。桌面以 1.5–2.5 倍超採樣，不低於 1.5。
import * as THREE from '/vendor/three.module.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x) => x * x * (3 - 2 * x);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const hash01 = (s, salt) => {
  let h = 2166136261;
  const str = `${s}:${salt}`;
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 10000 / 10000;
};

const WHITE = new THREE.Color('#F6F3EE');
const ZONE_HEX = { O: '#E36A45', X: '#4C92E0', A: '#F0A03C', B: '#7B61D6', C: '#3C8FD6', D: '#3AAA78' };
const DISC_TINT = {
  O: ['#FFE0D2', '#F4B09A', '#E36A4C'],
  X: ['#E3F0FF', '#A8CEF3', '#4C92E0'],
  A: ['#FFE7C4', '#F5C07A', '#E39A34'],
  B: ['#EBE2FF', '#C5B0EE', '#7B61D6'],
  C: ['#E2F1FF', '#9FC8F0', '#3C8FD6'],
  D: ['#E2F7EA', '#9ED8B6', '#3AAA78'],
  hub: ['#F4F1EB', '#E0DAD0', '#C2BBB0'],
};

function pile(index, diameter) {
  if (index <= 0) return { x: 0, z: 0 };
  const spacing = diameter * 0.9;
  const r = spacing * 0.64 * Math.sqrt(index);
  const a = index * GOLDEN;
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

function faceTex(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,122,147,0.9)';
  g.beginPath(); g.ellipse(78, 158, 26, 16, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(178, 158, 26, 16, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#3A2A4A';
  g.strokeStyle = '#3A2A4A';
  g.lineCap = 'round';
  g.lineWidth = 10;
  if (kind === 'sad') {
    g.beginPath(); g.ellipse(92, 112, 12, 16, 0.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(164, 112, 12, 16, -0.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(128, 214, 36, Math.PI * 1.2, Math.PI * 1.8, false); g.stroke();
  } else if (kind === 'cheer') {
    g.beginPath(); g.arc(92, 108, 14, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.beginPath(); g.arc(164, 108, 14, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.beginPath(); g.arc(128, 142, 36, Math.PI * 0.12, Math.PI * 0.88); g.stroke();
  } else {
    g.beginPath(); g.arc(94, 112, 13, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(162, 112, 13, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(128, 150, 28, Math.PI * 0.18, Math.PI * 0.82); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 16;
  return tex;
}

function radialTex(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(512, 512, 40, 512, 512, 500);
  stops.forEach(([t, color]) => gr.addColorStop(t, color));
  g.fillStyle = gr;
  g.beginPath();
  g.arc(512, 512, 500, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 16;
  return tex;
}

function addRim(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
      {
        float rim = pow(clamp(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.6);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.08, 0.055, 0.10), rim * 0.95);
      }`,
    );
  };
}

function targetRatio(dpr) {
  const base = (Number.isFinite(dpr) && dpr > 0 ? dpr : 1) * 2;
  return Math.min(2.5, Math.max(1.5, base));
}

const MOTION = { hopLen: 1.05, hopDur: 0.2, hopH: 0.28, squashTake: 0.16, squashLand: 0.16, leanRad: 0.22 };

class Actor {
  constructor(p) {
    this.p = p;
    this.mode = 'idle';
    this.x = 0;
    this.z = 0;
    this.scale = 1;
    this.scaleTo = 1;
    this.arriveT = -1;
    this.region = 'hub';
    this.born = false;
    this.ph = hash01(p.id, 'ph') * 6.283;
    this.freq = 1.8 + hash01(p.id, 'f') * 0.4;
    const root = new THREE.Group();
    const squash = new THREE.Group();
    root.add(squash);
    this.m = {
      root,
      squash,
      setFace() {},
      setRing() {},
    };
  }
  place(x, z) { this.x = x; this.z = z; this.m.root.position.set(x, 0, z); }
  runTo(x, z, t, delay = 0, fast = 1) {
    const dist = Math.hypot(x - this.x, z - this.z);
    if (dist < 0.05) { this.glideTo(x, z, t); return; }
    const hops = clamp(Math.round(dist / (MOTION.hopLen * Math.max(0.7, this.scale))), 1, 7);
    this.run = {
      fx: this.x, fz: this.z, tx: x, tz: z, t0: t + delay, hops,
      dur: Math.max(0.42, hops * MOTION.hopDur / fast), dist,
      weave: (hash01(this.p.id, 'w') - 0.5) * 0.25,
    };
    this.mode = 'run';
  }
  glideTo(x, z, t) {
    const dist = Math.hypot(x - this.x, z - this.z);
    this.run = { fx: this.x, fz: this.z, tx: x, tz: z, t0: t, hops: 0, dur: clamp(0.25 + dist * 0.2, 0.28, 0.65), dist, weave: 0 };
    this.mode = 'run';
  }
  cheer(t) { this.mode = 'cheer'; this.t0 = t || 0; }
  sad(t) { this.mode = 'sad'; this.t0 = t || 0; }
  update(t) {
    const sc = this.scale;
    let y = 0; let sy = 1; let sxz = 1;
    if (this.mode === 'run' && this.run) {
      const r = this.run;
      const p = clamp((t - r.t0) / r.dur, 0, 1);
      if (t >= r.t0) {
        const e = smooth(p);
        let px = r.fx + (r.tx - r.fx) * e;
        let pz = r.fz + (r.tz - r.fz) * e;
        if (r.dist > 0 && r.weave) {
          const nx = -(r.tz - r.fz) / r.dist;
          const nz = (r.tx - r.fx) / r.dist;
          const w = Math.sin(Math.PI * e) * r.weave;
          px += nx * w; pz += nz * w;
        }
        this.x = px; this.z = pz;
        if (r.hops) {
          const q = p >= 1 ? 1 : (p * r.hops) % 1;
          const a = MOTION.squashTake; const b = 1 - MOTION.squashLand;
          if (q < a) { sy = 0.86; sxz = 1.08; }
          else if (q > b) { sy = 0.9; sxz = 1.06; }
          else { const k = (q - a) / (b - a); y = MOTION.hopH * Math.sin(Math.PI * k) * sc; sy = 1.04; sxz = 0.97; }
        }
        if (p >= 1) { this.mode = 'idle'; this.x = r.tx; this.z = r.tz; this.arriveT = t; }
      }
    } else if (this.mode === 'idle') {
      const k = Math.sin(t * this.freq * 2 + this.ph);
      y = 0.015 * sc * (0.5 + 0.5 * k);
      sy = 1 + 0.015 * k;
    } else if (this.mode === 'cheer') {
      const s = t - this.t0;
      if (s >= 0) {
        const q = (s % 0.7) / 0.7;
        y = sc * 0.22 * Math.sin(Math.PI * q);
        sy = q < 0.18 || q > 0.82 ? 0.96 : 1.05;
      }
    } else if (this.mode === 'sad') {
      sy = 0.85;
      sxz = 1.05;
      y = -sc * 0.05;
    }
    const dt = Math.min(0.05, Math.max(0, t - (this._pt || t)));
    this._pt = t;
    const follow = this._scaleSnap ? 1 : 1 - Math.exp(-dt * 8);
    this.scale += ((this.scaleTo ?? sc) - this.scale) * follow;
    this._scaleSnap = false;
    this.m.squash.scale.set(sxz, sy, sxz);
    this.m.root.position.set(this.x, y, this.z);
  }
}

function centersFor(mode, D) {
  if (mode === 'ox') {
    return {
      hub: { x: 0, z: 0, r: 2.3 * D },
      O: { x: -4.6 * D, z: 0.15 * D, r: 3.5 * D },
      X: { x: 4.6 * D, z: 0.15 * D, r: 3.5 * D },
    };
  }
  return {
    hub: { x: 0, z: 0, r: 2.1 * D },
    A: { x: -5.4 * D, z: -4.8 * D, r: 2.8 * D },
    B: { x: 5.4 * D, z: -4.8 * D, r: 2.8 * D },
    C: { x: -5.4 * D, z: 5.2 * D, r: 2.8 * D },
    D: { x: 5.4 * D, z: 5.2 * D, r: 2.8 * D },
  };
}

export async function createStage(opts) {
  const { canvas, mode = 'abcd', width = 1280, height = 720 } = opts;
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  let viewW = width; let viewH = height;
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  let ratio = targetRatio(dpr);
  let tier = 0;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#FBF7F2');
  const cam = new THREE.PerspectiveCamera(30, width / Math.max(1, height), 0.1, 80);
  const actors = new Map();
  const platforms = {};
  let currentMode = mode;
  let diameter = 1;
  const maxN = 80;
  const bodyGeoHi = new THREE.SphereGeometry(1, 40, 28);
  const headGeoHi = new THREE.SphereGeometry(1, 40, 28);
  const bodyGeoLo = new THREE.SphereGeometry(1, 18, 12);
  const headGeoLo = new THREE.SphereGeometry(1, 20, 14);
  const faceGeo = new THREE.PlaneGeometry(1, 1);
  const shadowGeo = new THREE.CircleGeometry(1, 32);
  const discGeo = new THREE.CircleGeometry(1, 96);
  const bodyMat = new THREE.MeshPhongMaterial({
    color: 0xffffff, shininess: 70, specular: new THREE.Color('#fff6ee'),
  });
  const bodyMatFast = new THREE.MeshLambertMaterial({ color: 0xffffff });
  addRim(bodyMat);
  addRim(bodyMatFast);
  const maxAniso = renderer.capabilities.getMaxAnisotropy() || 8;
  function tuneTex(tex) {
    if (!tex) return;
    tex.anisotropy = Math.min(16, maxAniso);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
  }
  const shadowMap = radialTex([[0, 'rgba(40,30,40,0.28)'], [0.55, 'rgba(40,30,40,0.08)'], [1, 'rgba(40,30,40,0)']]);
  tuneTex(shadowMap);
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false });
  function faceMat(kind) {
    const map = faceTex(kind);
    tuneTex(map);
    return new THREE.MeshBasicMaterial({
      map, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    });
  }
  const bodyIM = new THREE.InstancedMesh(bodyGeoHi, bodyMat, maxN);
  const headIM = new THREE.InstancedMesh(headGeoHi, bodyMat, maxN);
  const faceIdleIM = new THREE.InstancedMesh(faceGeo, faceMat('idle'), maxN);
  const faceCheerIM = new THREE.InstancedMesh(faceGeo, faceMat('cheer'), maxN);
  const faceSadIM = new THREE.InstancedMesh(faceGeo, faceMat('sad'), maxN);
  const shadowIM = new THREE.InstancedMesh(shadowGeo, shadowMat, maxN);
  bodyIM.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxN * 3), 3);
  headIM.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxN * 3), 3);
  [bodyIM, headIM, faceIdleIM, faceCheerIM, faceSadIM, shadowIM].forEach((mesh) => {
    mesh.count = 0;
    mesh.frustumCulled = false;
    scene.add(mesh);
  });
  const dummy = new THREE.Object3D();
  const look = new THREE.Vector3();
  const tint = new THREE.Color();
  const colorCache = { hub: WHITE.clone() };
  Object.entries(ZONE_HEX).forEach(([id, hex]) => { colorCache[id] = new THREE.Color(hex); });

  scene.add(new THREE.HemisphereLight(0xfff6ee, 0xe7e2f4, 0.72));
  const key = new THREE.DirectionalLight(0xfff3e6, 1.35);
  key.position.set(4, 12, 6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.55);
  fill.position.set(-8, 6, -4);
  scene.add(fill);

  function applySize(w, h) {
    viewW = Math.max(2, w); viewH = Math.max(2, h);
    renderer.setPixelRatio(ratio);
    renderer.setSize(viewW, viewH, false);
    cam.aspect = viewW / viewH;
    cam.updateProjectionMatrix();
  }
  applySize(width, height);

  function frameCamera() {
    const dist = 16.5;
    const elev = 52 * DEG;
    cam.fov = 30;
    cam.position.set(0, dist * Math.sin(elev), dist * Math.cos(elev));
    cam.lookAt(0, 0, 0.2);
    cam.updateProjectionMatrix();
    const vSpan = 2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    diameter = vSpan / 15;
  }
  frameCamera();

  function makeDisc(id) {
    const pair = DISC_TINT[id] || DISC_TINT.hub;
    const map = radialTex([[0, pair[0]], [0.42, pair[0]], [0.7, pair[1]], [0.86, pair[2] || pair[1]], [1, 'rgba(255,255,255,0)']]);
    tuneTex(map);
    const mat = new THREE.MeshBasicMaterial({
      map, transparent: true, depthWrite: false,
    });
    const mesh = new THREE.Mesh(discGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.002;
    const glowMat = new THREE.MeshBasicMaterial({ color: ZONE_HEX[id] || '#ffffff', transparent: true, opacity: 0, depthWrite: false });
    const glow = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.08, 96), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.004;
    const group = new THREE.Group();
    group.add(mesh); group.add(glow);
    scene.add(group);
    platforms[id] = { group, mesh, glow, glowMat };
  }

  function layoutDiscs() {
    Object.values(platforms).forEach((p) => scene.remove(p.group));
    Object.keys(platforms).forEach((k) => delete platforms[k]);
    const map = centersFor(currentMode, diameter);
    Object.keys(map).forEach((id) => makeDisc(id));
    api.centers = map;
  }

  const api = {
    renderer, scene, cam, actors, platforms, scale: 1, t: 0, diameter: 1,
    pixelRatio: () => ratio,
    tier: () => tier,
    canRelax: () => tier < 2 || ratio > 1.51,
    relax() {
      if (tier < 2) {
        tier += 1;
        const low = tier >= 2;
        bodyIM.geometry = low ? bodyGeoLo : bodyGeoHi;
        headIM.geometry = low ? headGeoLo : headGeoHi;
        bodyIM.material = low ? bodyMatFast : bodyMat;
        headIM.material = bodyIM.material;
        return ratio;
      }
      const next = Math.max(1.5, +(ratio - 0.5).toFixed(2));
      if (next >= ratio - 0.001) return ratio;
      ratio = next;
      applySize(viewW, viewH);
      return ratio;
    },
    async setPlayers(list) {
      const keep = new Set(list.map((p) => p.id));
      for (const id of actors.keys()) {
        if (!keep.has(id)) actors.delete(id);
      }
      for (const p of list) {
        if (actors.has(p.id)) { actors.get(p.id).p = p; continue; }
        actors.set(p.id, new Actor(p));
      }
    },
    setZones() {},
    setMode(next) {
      if (next === currentMode) return;
      currentMode = next;
      layoutDiscs();
    },
    layout(players, opts = {}) {
      const map = centersFor(currentMode, diameter);
      api.centers = map;
      api.diameter = diameter;
      const groups = { hub: [] };
      Object.keys(map).forEach((k) => { if (k !== 'hub') groups[k] = []; });
      players.forEach((p) => {
        const k = p.zone && groups[p.zone] ? p.zone : 'hub';
        groups[k].push(p);
      });
      const positions = {};
      const counts = {};
      Object.keys(groups).forEach((k) => {
        const arr = groups[k].slice().sort((a, b) => (a.seq || 0) - (b.seq || 0) || (a.id < b.id ? -1 : 1));
        counts[k] = arr.length;
        const c = map[k] || map.hub;
        arr.forEach((p, i) => {
          const off = pile(i, diameter);
          positions[p.id] = { x: c.x + off.x, z: c.z + off.z, region: k, index: i };
        });
      });
      api.lastLayout = { counts, positions, scale: 1 };
      api.scale = 1;
      actors.forEach((a) => { a.shown = false; });
      players.forEach((p) => {
        const a = actors.get(p.id);
        const pos = positions[p.id];
        if (!a || !pos) return;
        a.p = p;
        a.scaleTo = diameter;
        a.shown = true;
        if (opts.instant || !a.born) {
          a.place(pos.x, pos.z);
          a.region = pos.region;
          a.born = true;
          a.scale = diameter;
          a._scaleSnap = true;
          const reacting = opts.keepReaction && (a.mode === 'cheer' || a.mode === 'sad');
          if (!reacting) { a.mode = 'idle'; a.run = null; }
          return;
        }
        const regionChanged = a.region !== pos.region;
        a.region = pos.region;
        const dist = Math.hypot(a.x - pos.x, a.z - pos.z);
        if ((a.mode === 'cheer' || a.mode === 'sad') && !regionChanged) return;
        if (regionChanged) a.mode = 'idle';
        if (a.mode === 'run' && a.run && !regionChanged) {
          if (Math.hypot(a.run.tx - pos.x, a.run.tz - pos.z) > 0.08) { a.run.tx = pos.x; a.run.tz = pos.z; }
          return;
        }
        if (regionChanged || dist > diameter * 0.35) a.runTo(pos.x, pos.z, api.t, hash01(p.id, 'd') * 0.12);
        else if (dist > 0.02) a.glideTo(pos.x, pos.z, api.t);
      });
      Object.entries(platforms).forEach(([id, platform]) => {
        const c = map[id];
        if (!c) return;
        platform.group.position.set(c.x, 0, c.z);
        platform.mesh.scale.setScalar(c.r);
        platform.glow.scale.setScalar(c.r);
      });
      return api.lastLayout;
    },
    update(t) {
      api.t = t;
      actors.forEach((a) => a.update(t));
      cam.getWorldDirection(look);
      const faces = { idle: [], cheer: [], sad: [] };
      let i = 0;
      actors.forEach((a) => {
        if (a.shown === false || i >= maxN) return;
        const sy = a.m.squash.scale.y || 1;
        const rad = (a.scale || diameter) * 0.5;
        const px = a.m.root.position.x;
        const py = a.m.root.position.y;
        const pz = a.m.root.position.z;
        tint.copy(colorCache[a.region] || WHITE);
        dummy.rotation.set(0, 0, 0);
        dummy.quaternion.identity();
        dummy.position.set(px, py + rad * 0.34 * sy, pz);
        dummy.scale.set(rad * 0.92, rad * 0.4 * sy, rad * 0.92);
        dummy.updateMatrix();
        bodyIM.setMatrixAt(i, dummy.matrix);
        bodyIM.setColorAt(i, tint);
        const headY = py + rad * 0.86 * sy;
        const headR = rad * 0.7 * sy;
        a.headTop = headY + headR;
        a.drawX = px;
        a.drawZ = pz;
        dummy.position.set(px, headY, pz);
        dummy.scale.set(rad * 0.7, rad * 0.66 * sy, rad * 0.7);
        dummy.updateMatrix();
        headIM.setMatrixAt(i, dummy.matrix);
        headIM.setColorAt(i, tint);
        const air = clamp((py - 0.02) / Math.max(0.12, rad * 0.85), 0, 1);
        const ss = rad * 0.95 * (1 - 0.92 * air);
        dummy.position.set(px, 0.012, pz);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(Math.max(0.0001, ss), Math.max(0.0001, ss), 1);
        dummy.updateMatrix();
        shadowIM.setMatrixAt(i, dummy.matrix);
        const face = a.mode === 'cheer' ? 'cheer' : a.mode === 'sad' ? 'sad' : 'idle';
        faces[face].push({ x: px, y: headY, z: pz, s: rad * 0.92 });
        i += 1;
      });
      const parkFrom = (mesh, used) => {
        const prev = mesh.userData.parked ?? maxN;
        if (prev > used) {
          dummy.position.set(0, -40, 0);
          dummy.quaternion.identity();
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0.0001);
          dummy.updateMatrix();
          for (let n = used; n < prev; n += 1) mesh.setMatrixAt(n, dummy.matrix);
        }
        mesh.userData.parked = used;
        mesh.count = used;
        mesh.instanceMatrix.needsUpdate = true;
      };
      const writeFaces = (mesh, list) => {
        list.forEach((f, n) => {
          dummy.position.set(f.x, f.y, f.z).addScaledVector(look, -f.s * 0.95);
          dummy.quaternion.copy(cam.quaternion);
          dummy.scale.set(f.s * 1.15, f.s * 1.15, 1);
          dummy.updateMatrix();
          mesh.setMatrixAt(n, dummy.matrix);
        });
        parkFrom(mesh, list.length);
      };
      writeFaces(faceIdleIM, faces.idle);
      writeFaces(faceCheerIM, faces.cheer);
      writeFaces(faceSadIM, faces.sad);
      parkFrom(bodyIM, i);
      parkFrom(headIM, i);
      parkFrom(shadowIM, tier >= 1 ? 0 : i);
      bodyIM.instanceMatrix.needsUpdate = true;
      headIM.instanceMatrix.needsUpdate = true;
      if (bodyIM.instanceColor) bodyIM.instanceColor.needsUpdate = true;
      if (headIM.instanceColor) headIM.instanceColor.needsUpdate = true;
      shadowIM.instanceMatrix.needsUpdate = true;
    },
    highlight(zoneId) {
      Object.entries(platforms).forEach(([id, p]) => {
        if (!p.glowMat) return;
        p.glowMat.opacity = id === zoneId ? 0.55 : 0;
      });
    },
    project(x, y, z) {
      const v = new THREE.Vector3(x, y, z).project(cam);
      return { x: (v.x * 0.5 + 0.5) * viewW, y: (-v.y * 0.5 + 0.5) * viewH };
    },
    resize(w, h) { applySize(w, h); frameCamera(); layoutDiscs(); },
    render() { renderer.render(scene, cam); },
  };
  layoutDiscs();
  return api;
}
