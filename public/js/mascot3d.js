// mascot3d.js — 糰糰 3D 角色（three.js）。設計原型，非產品程式。
// 貼圖重用 2D：Mochi.render({bodyOnly}) / ({faceOnly}) → SVG → Canvas → CanvasTexture；以「相機對齊投影」貼到橢球。
import * as THREE from '/vendor/three.module.js';

const DEG = Math.PI / 180;
export const BODY_R = { x: 0.52, y: 0.47, z: 0.52 };   // 飽滿的扁圓：直徑略大於 1，臉比較好認
export const BODY_Y = 0.5;                            // 身體中心離地高度（腳高 ≈0.1）
const INK = 0x3a2a4a;

function svgToCanvas(svg, size) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = size; c.getContext('2d').drawImage(img, 0, 0, size, size); resolve(c); };
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
function hex(h) { return new THREE.Color(h); }
function mixHex(a, b, t) { return new THREE.Color(a).lerp(new THREE.Color(b), t); }

export function createFactory(opts = {}) {
  const Mochi = window.Mochi;
  const elev = (opts.faceElevationDeg ?? 46) * DEG;       // 臉朝向的仰角（≈ 相機仰角再低一點，看起來「抬頭看你」）
  const ex = new THREE.Vector3(1, 0, 0), ez = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev)), ey = new THREE.Vector3(0, Math.cos(elev), -Math.sin(elev));

  // 4 階卡通漸層
  const grad = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 175, 175, 175, 255, 220, 220, 220, 255, 255, 255, 255, 255]), 4, 1, THREE.RGBAFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;

  function toon(params) {
    // Phong 取代逐隻 toon+rim：SwiftShader 上 toon 的自訂著色器把 40 隻拖到 12fps。
    // 高光與半球光仍保留圓潤光澤；貼圖、臉、芽、腳的造型不變。
    return new THREE.MeshPhongMaterial({ shininess: 28, specular: new THREE.Color('#fff4e4'), ...params });
  }

  // ---- 共用幾何 ----
  const bodyGeo = new THREE.SphereGeometry(1, 16, 12);
  { const p = bodyGeo.attributes.position, uv = bodyGeo.attributes.uv, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); uv.setXY(i, (100 + 84 * v.dot(ex)) / 200, 1 - (114 - 68 * v.dot(ey)) / 200); } }
  // 臉貼片：把 2D 藝術座標 (26..174, 84..156) 以同一個投影反推到球面
  const faceGeo = (() => {
    const NX = 16, NY = 10, pos = [], uvs = [], idx = [];
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
      const ax = 26 + (148 * i) / NX, ay = 84 + (72 * j) / NY;
      let px = (ax - 100) / 84, py = (114 - ay) / 68; const rho = Math.hypot(px, py); if (rho > 0.97) { px *= 0.97 / rho; py *= 0.97 / rho; }
      const pz = Math.sqrt(Math.max(0.0001, 1 - px * px - py * py));
      const p = new THREE.Vector3().addScaledVector(ex, px).addScaledVector(ey, py).addScaledVector(ez, pz).multiplyScalar(1.012);
      pos.push(p.x, p.y, p.z); uvs.push(ax / 200, 1 - ay / 200);
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  })();
  const footGeo = new THREE.SphereGeometry(1, 8, 6), leafGeo = new THREE.SphereGeometry(1, 6, 4), stemGeo = new THREE.CylinderGeometry(0.018, 0.026, 0.2, 5);
  const crownRing = new THREE.CylinderGeometry(0.2, 0.15, 0.13, 5, 1, true), crownTip = new THREE.ConeGeometry(0.05, 0.12, 4), gemGeo = new THREE.SphereGeometry(0.035, 8, 6);
  const circleGeo = new THREE.CircleGeometry(1, 40), ringGeo = new THREE.RingGeometry(0.82, 1, 48);

  const outlineMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  const sproutMat = toon({ color: hex('#6FCB8C') });

  // 光圈與接觸陰影貼圖（放射漸層）
  function radialTex(inner, outer) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, inner); gr.addColorStop(0.7, outer); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const shadowTex = radialTex('rgba(40,20,70,.38)', 'rgba(40,20,70,.18)');
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  const whiteRing = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 20, 64, 64, 62);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,.33)');
    gr.addColorStop(0.86, 'rgba(255,255,255,.93)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const MAX = 128;
  const batch = new THREE.Group();
  const live = [];
  function batchMesh(geo, mat, n, colored) {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    mesh.count = 0;
    if (colored) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    batch.add(mesh);
    return mesh;
  }
  const footIM = batchMesh(footGeo, new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 16, specular: new THREE.Color('#fff4e4') }), MAX, true);
  const stemIM = batchMesh(stemGeo, sproutMat, 64, false);
  const leafIM = batchMesh(leafGeo, sproutMat, MAX, false);
  const shadowIM = batchMesh(circleGeo, shadowMat, 64, false);
  const ringIM = batchMesh(circleGeo, new THREE.MeshBasicMaterial({ map: whiteRing, transparent: true, depthWrite: false }), 64, true);
  const tint = new THREE.Color();
  function poke(mesh) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  function sync() {
    let fi = 0; let si = 0; let li = 0; let shi = 0; let ri = 0;
    for (const m of live) {
      m.root.updateWorldMatrix(true, true);
      for (const sphere of m.footSpheres) {
        footIM.setMatrixAt(fi, sphere.matrixWorld);
        footIM.setColorAt(fi, tint.set(m.footColor));
        fi += 1;
      }
      stemIM.setMatrixAt(si, m.stem.matrixWorld); si += 1;
      for (const leaf of m.leaves) { leafIM.setMatrixAt(li, leaf.matrixWorld); li += 1; }
      shadowIM.setMatrixAt(shi, m.shadow.matrixWorld); shi += 1;
      if (m.ringDraw) {
        ringIM.setMatrixAt(ri, m.ring.matrixWorld);
        ringIM.setColorAt(ri, tint.set(m.ringColor || '#ffffff'));
        ri += 1;
      }
    }
    footIM.count = fi; stemIM.count = si; leafIM.count = li; shadowIM.count = shi; ringIM.count = ri;
    poke(footIM); poke(stemIM); poke(leafIM); poke(shadowIM); poke(ringIM);
  }

  const ringTexCache = {};
  function ringMat(color) {
    if (!ringTexCache[color]) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
      const gr = g.createRadialGradient(64, 64, 20, 64, 64, 62); gr.addColorStop(0, color + '00'); gr.addColorStop(0.55, color + '55'); gr.addColorStop(0.86, color + 'EE'); gr.addColorStop(1, color + '00');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      ringTexCache[color] = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
    }
    return ringTexCache[color];
  }

  // ---- 貼圖/材質快取 ----
  const bodyTex = {}, bodyMat = {}, footMat = {}, faceMat = {}, crownMat = {};
  const key = (c, p) => c + '-' + p;
  async function preload(combos) {
    const jobs = [];
    for (const [c, p] of combos) {
      const k = key(c, p);
      if (!bodyTex[k]) bodyTex[k] = svgToCanvas(Mochi.render({ color: c, pattern: p, face: 'none', bodyOnly: true, uid: 'b' + k }), 512).then((cv) => {
        const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; bodyMat[k] = toon({ map: t });
        const sh = Mochi.PALETTE[c].hex; footMat[c] = toon({ color: mixHex(sh, '#7A5A8A', 0.22) });
      });
      jobs.push(bodyTex[k]);
    }
    for (const f of Mochi.FACES) if (!faceMat[f.id]) jobs.push(svgToCanvas(Mochi.render({ face: f.id, faceOnly: true }), 512).then((cv) => {
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      faceMat[f.id] = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
    }));
    for (const [k, c] of [['gold', '#FFD93D'], ['silver', '#E3E7F2'], ['bronze', '#E8A068']]) crownMat[k] = crownMat[k] || new THREE.MeshStandardMaterial({ color: hex(c), metalness: 0.45, roughness: 0.38 });
    await Promise.all(jobs);
  }

  function make({ id, color, pattern, face = 'idle' }) {
    const k = key(color, pattern);
    const root = new THREE.Group(); root.name = 'mochi-' + id;
    const squash = new THREE.Group(); root.add(squash);
    const lean = new THREE.Group(); squash.add(lean);         // 前傾/側傾（跑步）
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat[k]); bodyMesh.scale.set(BODY_R.x, BODY_R.y, BODY_R.z); bodyMesh.position.y = BODY_Y; lean.add(bodyMesh);
    const faceMesh = new THREE.Mesh(faceGeo, faceMat[face]); faceMesh.renderOrder = 2; bodyMesh.add(faceMesh);
    const feet = [-1, 1].map((s) => {
      const g = new THREE.Group(); g.position.set(s * 0.2, 0.09, 0.1);
      const m = new THREE.Mesh(footGeo, footIM.material); m.scale.set(0.17, 0.09, 0.21); m.visible = false; g.add(m); lean.add(g); return g;
    });
    const sprout = new THREE.Group(); sprout.position.set(0, BODY_Y + BODY_R.y - 0.015, 0);
    const stem = new THREE.Mesh(stemGeo, sproutMat); stem.position.y = 0.07; stem.visible = false; sprout.add(stem);
    const leaves = [-1, 1].map((s) => { const lf = new THREE.Mesh(leafGeo, sproutMat); lf.scale.set(0.12, 0.022, 0.07); lf.position.set(s * 0.1, 0.17, 0); lf.rotation.z = s * 0.45; lf.visible = false; sprout.add(lf); return lf; });
    lean.add(sprout);
    const crown = new THREE.Group(); crown.visible = false; crown.position.set(-0.2, BODY_Y + BODY_R.y - 0.03, 0.02); crown.rotation.z = 0.55; crown.scale.setScalar(1.45);
    lean.add(crown);
    const shadow = new THREE.Mesh(circleGeo, shadowMat); shadow.rotation.x = -Math.PI / 2; shadow.scale.set(0.62, 0.62, 1); shadow.position.set(0.04, 0.012, 0.05); shadow.visible = false; root.add(shadow);
    const ring = new THREE.Mesh(circleGeo, ringIM.material); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; ring.visible = false; root.add(ring);

    const api = {
      id, root, squash, lean, bodyMesh, faceMesh, feet, footSpheres: feet.map((g) => g.children[0]),
      footColor: (Mochi.PALETTE[color] && mixHex(Mochi.PALETTE[color].hex, '#7A5A8A', 0.22)) || '#c8b4d4',
      stem, leaves, sprout, crown, shadow, ring, face, ringOn: false, ringDraw: false, ringColor: null,
      setFace(f) { if (f !== api.face && faceMat[f]) { api.face = f; faceMesh.material = faceMat[f]; } },
      setCrown(kind) {
        crown.clear(); crown.visible = !!kind; if (!kind) return; const mat = crownMat[kind];
        crown.add(new THREE.Mesh(crownRing, Object.assign(mat.clone(), { side: THREE.DoubleSide })));
        for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, t = new THREE.Mesh(crownTip, mat); t.position.set(Math.cos(a) * 0.19, 0.12, Math.sin(a) * 0.19); crown.add(t); }
        const gem = new THREE.Mesh(gemGeo, new THREE.MeshBasicMaterial({ color: kind === 'gold' ? 0xe5603c : kind === 'silver' ? 0x4a74de : 0x5cbf8f })); gem.position.set(0, 0.0, 0.2); crown.add(gem);
      },
      setRing(colorHex, show) { api.ringOn = !!show; api.ringColor = colorHex; ring.visible = false; },
    };
    live.push(api);
    return api;
  }
  return { make, preload, sync, batch, THREE, ringMat };
}
