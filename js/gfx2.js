// Reflections and rooftop detail:
//  - glass towers reflect a PMREM environment built from the Sky plus a ground / city-glow dome, rebuilt only when
//    the time of day or the rain changes notably (assigned per material, so env.js keeps its own scene.environment)
//  - rain at night: fake light streaks on the wet ground under street lamps, neon signs and car lights (one instanced mesh)
//  - rooftop props from world.js roofs[] (local hash, never rand()): HVAC units, water tanks, antennas, dishes, solar panels,
//    helipads, aviation lights, billboard frames, gardens, laundry lines (also across the shikumen lanes)
// Every prop kind is one InstancedMesh: 12 meshes + 1 streak mesh, 3 of them cast shadows.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G, clamp, smooth } from './state.js';
import { lampHeads } from './env.js';
import { roofs, bld, blocks, blockAt, signs, instances, groundY, roofAt, addBox, M, CURB, RESERVED } from './world.js';

// ------------------------------------------------------------ local hash (build time must not touch rand())
function hsh(a, b, k) {
  let h = Math.imul(Math.round(a * 10) | 0, 73856093) ^ Math.imul(Math.round(b * 10) | 0, 19349663) ^ Math.imul(k + 1, 83492791);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const LANDMARKS = [[155, -165], [265, -165], [265, -275], [375, -165], [-135, -165], [-135, -275], [-485, -55], [155, 385], [-155, 275], [210, -110]];
const nearLandmark = (r) => LANDMARKS.some(([x, z]) => {
  const dx = Math.max(0, Math.abs(x - r.cx) - r.w / 2), dz = Math.max(0, Math.abs(z - r.cz) - r.d / 2);
  return dx * dx + dz * dz < 40 * 40;
});

// ------------------------------------------------------------ geometry helpers
function paint(g, hex) {
  if (g.index) g = g.toNonIndexed();
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), hex);
const merge = (list) => { const g = mergeGeometries(list); g.computeBoundingSphere(); return g; };
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function hvacGeo() { // unit 1 x 1 x 1 cabinet with two fan grilles
  const fan = (x) => paint(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 14).translate(x, 1.02, 0), 0x2a2c2e);
  return merge([box(1, 1, 1, 0, 0, 0, 0xffffff), fan(-0.24), fan(0.24), box(1.04, 0.06, 1.04, 0, 0.9, 0, 0xbfc2c4)]);
}
function roundTankGeo() {
  const legs = []; for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) legs.push(box(0.12, 1, 0.12, x, 0, z, 0x3a3c3e));
  return merge([...legs, box(1.7, 0.1, 1.7, 0, 0.95, 0, 0x55585a), paint(new THREE.CylinderGeometry(1, 1, 1.8, 18).translate(0, 1.95, 0), 0xffffff),
    paint(new THREE.ConeGeometry(1.06, 0.4, 18).translate(0, 3.05, 0), 0xd8d8d8), box(0.08, 2.2, 0.35, 1.04, 0.85, 0, 0x3a3c3e)]);
}
function squareTankGeo() {
  return merge([box(2.3, 0.35, 2.3, 0, 0, 0, 0x4a4c4e), box(2, 1.6, 2, 0, 0.35, 0, 0xffffff), box(0.7, 0.12, 0.7, 0.4, 1.95, 0.4, 0x6a6c6e),
    box(0.06, 1.9, 0.4, -1.03, 0.1, 0, 0x2e3032)]);
}
function poleGeo() { return new THREE.CylinderGeometry(0.5, 0.5, 1, 6).translate(0, 0.5, 0); }
function dishGeo() {
  const cap = new THREE.SphereGeometry(0.7, 14, 5, 0, Math.PI * 2, 0, 0.75).translate(0, -0.7, 0).rotateX(Math.PI * 0.72).translate(0, 1.05, 0);
  const arm = new THREE.CylinderGeometry(0.025, 0.025, 0.75, 4).rotateX(Math.PI * 0.22).translate(0, 1.2, 0.3);
  return merge([paint(cap, 0xffffff), paint(new THREE.CylinderGeometry(0.05, 0.07, 1.05, 6).translate(0, 0.52, 0), 0x6a6c6e), paint(arm, 0x6a6c6e)]);
}
function solarGeo() { // one 1 x 1.6 m panel tilted to the sun on a small frame
  const p = new THREE.BoxGeometry(1, 0.05, 1.6); p.rotateX(-0.45); p.translate(0, 0.75, 0);
  const g = merge([paint(p, 0xffffff), box(0.06, 0.4, 0.06, 0, 0, 0.62, 0x777a7d), box(0.06, 1.05, 0.06, 0, 0, -0.62, 0x777a7d)]);
  return g;
}
function padGeo() { return new THREE.CylinderGeometry(1, 1, 0.35, 40).translate(0, 0.175, 0); }
function billboardFrameGeo() { // 12 x 5 m panel, bottom 1.3 m above the roof, front faces +z
  const p = [];
  for (const x of [-5, 0, 5]) { p.push(box(0.28, 6.6, 0.28, x, 0, -0.75, 0x2c2e30)); p.push(paint(new THREE.BoxGeometry(0.16, 3.2, 0.16).rotateX(0.55).translate(x, 1.4, -1.6), 0x2c2e30)); }
  p.push(box(12.3, 5.3, 0.16, 0, 1.15, -0.25, 0x37393b), box(12.3, 0.08, 1.0, 0, 1.0, 0.4, 0x45474a), box(12.3, 0.05, 0.05, 0, 1.9, 0.85, 0x45474a));
  for (const x of [-4, 0, 4]) p.push(paint(new THREE.BoxGeometry(0.12, 0.5, 0.35).translate(x, 6.6, 0.25), 0x3a3c3e)); // lamps over the panel
  return merge(p);
}
function gardenGeo() { // unit 6 x 4 m planter with shrubs and a small tree
  const p = [box(6, 0.45, 0.25, 0, 0, 1.9, 0x8a7a66), box(6, 0.45, 0.25, 0, 0, -1.9, 0x8a7a66), box(0.25, 0.45, 4, 2.9, 0, 0, 0x8a7a66), box(0.25, 0.45, 4, -2.9, 0, 0, 0x8a7a66),
    box(5.6, 0.38, 3.6, 0, 0, 0, 0x4f6e34)];
  const sh = [[-2.2, -1.2, 0.7], [-1.3, 1.1, 0.6], [0.4, -1.3, 0.65], [1.9, 1.0, 0.75], [2.3, -1.1, 0.55], [-0.5, 0.6, 0.5]];
  sh.forEach(([x, z, r], i) => p.push(paint(new THREE.IcosahedronGeometry(r, 0).scale(1, 0.8, 1).translate(x, 0.38 + r * 0.6, z), i % 2 ? 0x3f6a2f : 0x5a8a3a)));
  p.push(paint(new THREE.CylinderGeometry(0.08, 0.12, 1.6, 5).translate(1.0, 1.2, -0.2), 0x5a4632), paint(new THREE.IcosahedronGeometry(1.0, 1).translate(1.0, 2.3, -0.2), 0x4d7a3a));
  return merge(p);
}
function laundryGeo() { // 4 m line along x at y=0 with clothes hanging below it
  const p = [paint(new THREE.BoxGeometry(4, 0.025, 0.025), 0x9a9a9a)];
  const items = [[-1.6, 0.55, 0.7, 0xe8e4da], [-0.95, 0.4, 0.9, 0x3a5a8a], [-0.3, 0.6, 0.65, 0xc04a3a], [0.45, 1.0, 1.05, 0xf2f0ea], [1.2, 0.45, 0.6, 0xe0b040], [1.7, 0.35, 0.85, 0x5a6a4a]];
  for (const [x, w, h, c] of items) p.push(paint(new THREE.PlaneGeometry(w, h).translate(x, -h / 2 - 0.02, 0), c));
  return merge(p);
}

// ------------------------------------------------------------ textures
function padTex() {
  return canvasTex(256, 256, (g, S) => {
    g.fillStyle = '#3a3d40'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#f2c230'; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 118, 0, 7); g.stroke();
    g.strokeStyle = '#f4f4f0'; g.lineWidth = 8; g.beginPath(); g.arc(128, 128, 84, 0, 7); g.stroke();
    g.fillStyle = '#f4f4f0'; g.fillRect(88, 72, 18, 112); g.fillRect(150, 72, 18, 112); g.fillRect(88, 119, 80, 18);
  });
}
function solarTex() {
  return canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#1b2a4a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(190,200,215,0.55)'; g.lineWidth = 1;
    for (let x = 0; x <= w; x += 10.6) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 12.8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = '#c8ccd2'; g.lineWidth = 3; g.strokeRect(1, 1, w - 2, h - 2);
  });
}
const ADS = [
  ['冰镇汽水', '清凉一夏', ['#00a0e0', '#00e0c0'], '#ffffff'],
  ['新款手机', '今日上市', ['#202838', '#5a3aa0'], '#ffd23f'],
  ['海城地铁', '便捷出行 · 畅达全城', ['#d0302a', '#f07a2a'], '#ffffff'],
  ['江景公寓', '东方家园 火热认购', ['#103a2a', '#2a8a5a'], '#f6e6b0'],
];
function adTex() { // 2 x 2 atlas
  return canvasTex(1024, 512, (g) => {
    ADS.forEach(([big, small, [c0, c1], fg], i) => {
      const x = (i % 2) * 512, y = (1 - (i >> 1)) * 256; // atlas cell i at uv offset ((i%2)/2, (i>>1)/2)
      const gr = g.createLinearGradient(x, y, x + 512, y + 256); gr.addColorStop(0, c0); gr.addColorStop(1, c1);
      g.fillStyle = gr; g.fillRect(x, y, 512, 256);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.arc(x + 430, y + 128, 110, 0, 7); g.fill();
      g.fillStyle = fg; g.font = 'bold 104px "PingFang SC","Microsoft YaHei",sans-serif'; g.textBaseline = 'middle';
      g.fillText(big, x + 28, y + 100);
      g.font = '44px "PingFang SC","Microsoft YaHei",sans-serif'; g.fillText(small, x + 32, y + 196);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 8; g.strokeRect(x + 4, y + 4, 504, 248);
    });
  });
}
function streakTex() { // bright foot, long soft tail, rippled by rain
  return canvasTex(64, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w - 0.5, v = (y + 0.5) / h; // v = 0 at the light's foot, 1 toward the viewer
      const along = Math.min(1, v * 8) * Math.pow(1 - v, 1.6);
      const across = Math.exp(-u * u * 26) * (0.75 + 0.25 * Math.sin(y * 0.9 + x * 0.35) * Math.sin(y * 0.37));
      const a = Math.max(0, along * across), i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
  });
}

// ------------------------------------------------------------ rooftops
const lists = {}; // kind -> [{ m: Matrix4, c: Color|null }]
const _o = new THREE.Object3D();
function put(kind, x, y, z, ry, sx, sy, sz, color, rx = 0, rz = 0) {
  _o.position.set(x, y, z); _o.rotation.set(rx, ry, rz); _o.scale.set(sx, sy, sz); _o.updateMatrix();
  (lists[kind] || (lists[kind] = [])).push({ m: _o.matrix.clone(), c: color != null ? new THREE.Color(color) : null });
}

// flat "top" quads of the roof builder above a roof = obstacles already up there (masts, plant boxes, upper tiers)
function roofTops() {
  const b = bld('roof'), p = b.p, n = b.n, out = [];
  for (let q = 0; q + 11 < p.length; q += 12) {
    if (n[q + 1] < 0.99 || n[q + 4] < 0.99 || n[q + 7] < 0.99 || n[q + 10] < 0.99) continue;
    const y = p[q + 1]; if (p[q + 4] !== y || p[q + 7] !== y || p[q + 10] !== y) continue;
    const xs = [p[q], p[q + 3], p[q + 6], p[q + 9]], zs = [p[q + 2], p[q + 5], p[q + 8], p[q + 11]];
    out.push({ x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y });
  }
  return out;
}

const overlaps = (a, occ) => occ.some((o) => a.x0 < o.x1 && a.x1 > o.x0 && a.z0 < o.z1 && a.z1 > o.z0);
// try hashed spots for an fw x fd footprint inside the roof's free area; returns the centre or null
function spot(r, R, occ, fw, fd, k, tries = 8) {
  if (R.x1 - R.x0 < fw || R.z1 - R.z0 < fd) return null;
  for (let t = 0; t < tries; t++) {
    const x = R.x0 + fw / 2 + hsh(r.cx, r.cz, k * 31 + t * 7) * (R.x1 - R.x0 - fw), z = R.z0 + fd / 2 + hsh(r.cz, r.cx, k * 37 + t * 11) * (R.z1 - R.z0 - fd);
    const a = { x0: x - fw / 2, x1: x + fw / 2, z0: z - fd / 2, z1: z + fd / 2 };
    if (!overlaps(a, occ)) { occ.push({ x0: a.x0 - 0.4, x1: a.x1 + 0.4, z0: a.z0 - 0.4, z1: a.z1 + 0.4 }); return { x, z }; }
  }
  return null;
}

const avLights = []; // [x, y, z]
let stats = {};
function decorateRoof(r, tops, i) {
  const { cx, cz, w, d, y, style } = r, H = (k) => hsh(cx, cz, k);
  const R = { x0: cx - w / 2 + 1.4, x1: cx + w / 2 - 1.4, z0: cz - d / 2 + 1.4, z1: cz + d / 2 - 1.4 };
  const occ = [];
  let topY = y, topX = cx, topZ = cz;
  for (const t of tops) {
    const mx = (t.x0 + t.x1) / 2, mz = (t.z0 + t.z1) / 2;
    if (t.y <= y + 0.2 || mx < cx - w / 2 || mx > cx + w / 2 || mz < cz - d / 2 || mz > cz + d / 2) continue;
    occ.push({ x0: t.x0 - 0.6, x1: t.x1 + 0.6, z0: t.z0 - 0.6, z1: t.z1 + 0.6, y: t.y, top: t });
    if (t.y > topY) { topY = t.y; topX = mx; topZ = mz; }
  }
  // aviation lights on everything above 80 m: top of the highest point, plus the corners of the tallest
  if (y > 80) {
    avLights.push([topX, topY + 0.8, topZ]);
    if (y > 140) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) avLights.push([cx + sx * (w / 2 - 0.4), y + 0.6, cz + sz * (d / 2 - 0.4)]);
  }
  if (w < 6 || d < 6) return;
  const area = w * d, b = blockAt(cx, cz), dist = b?.dist || '';
  const old = style === 'resi2' || style === 'brick' || (dist === 'hongkou' && style !== 'office' && style !== 'glass2');
  const resi = style === 'resi' || style === 'resi2';
  const office = !resi && !old && style !== 'metal';

  // helipad: some tall towers, on the roof itself or on top of a big central plant box
  if (r.tower && y > 100 && H(1) < 0.45) {
    const rad = clamp(Math.min(w, d) * 0.42, 6, 11);
    let py = null, px = cx, pz = cz;
    const c = { x0: cx - rad, x1: cx + rad, z0: cz - rad, z1: cz + rad };
    if (!overlaps(c, occ) && Math.min(w, d) > rad * 2 + 1) py = y;
    else {
      const big = occ.find((o) => o.top && Math.min(o.top.x1 - o.top.x0, o.top.z1 - o.top.z0) > 13 && o.y === topY);
      if (big) { px = (big.top.x0 + big.top.x1) / 2; pz = (big.top.z0 + big.top.z1) / 2; py = big.y; }
    }
    if (py !== null) {
      const pr = py === y ? rad : clamp(Math.min(...big2(occ, topY)) * 0.45, 6, 11);
      put('pad', px, py, pz, H(2) * 6.28, pr, 1, pr, null);
      addBox(px - pr * 0.7, px + pr * 0.7, pz - pr * 0.7, pz + pr * 0.7, py + 0.35, py - 1);
      if (py === y) occ.push({ x0: px - pr - 0.5, x1: px + pr + 0.5, z0: pz - pr - 0.5, z1: pz + pr + 0.5 });
      stats.pad = (stats.pad || 0) + 1;
    }
  }
  // billboard frames on mid-rise commercial roofs, facing the nearest street
  if (!r.tower && !resi && y > 14 && y < 60 && w > 11 && d > 11 && H(3) < 0.3 && /nanjing|commercial|hongkou|jingan|cbd|bund/.test(dist) && b) {
    const gaps = [[cx - w / 2 - b.x0, -Math.PI / 2, 0], [b.x1 - cx - w / 2, Math.PI / 2, 1], [cz - d / 2 - b.z0, Math.PI, 2], [b.z1 - cz - d / 2, 0, 3]].sort((p, q) => p[0] - q[0]);
    const [, ry, side] = gaps[0], along = side < 2 ? d : w, s = Math.min(1.05, (along - 3) / 12.3), half = 6.3 * s;
    const ex = side === 0 ? cx - w / 2 + 2.3 : side === 1 ? cx + w / 2 - 2.3 : cx, ez = side === 2 ? cz - d / 2 + 2.3 : side === 3 ? cz + d / 2 - 2.3 : cz;
    const a = side < 2 ? { x0: ex - 1.8, x1: ex + 1.8, z0: ez - half, z1: ez + half } : { x0: ex - half, x1: ex + half, z0: ez - 1.8, z1: ez + 1.8 };
    if (s > 0.5 && !overlaps(a, occ)) {
      occ.push(a);
      put('bbFrame', ex, y, ez, ry, s, s, s, null);
      put('bbPanel', ex, y, ez, ry, s, s, s, null);
      (lists.bbPanel.at(-1)).ad = (H(4) * 4) | 0;
      addBox(a.x0 + 1, a.x1 - 1, a.z0 + (side < 2 ? 0 : 1), a.z1 - (side < 2 ? 0 : 1), y + 6.6 * s, y);
      stats.bb = (stats.bb || 0) + 1;
    }
  }
  // rooftop garden
  if (!r.tower && y < 70 && (office || style === 'resi') && H(5) < 0.12) {
    const rot = w < d, p = spot(r, R, occ, rot ? 4 : 6, rot ? 6 : 4, 5);
    if (p) { put('garden', p.x, y, p.z, rot ? Math.PI / 2 : 0, 1, 1, 1, null); stats.garden = (stats.garden || 0) + 1; }
  }
  // water tanks on old and residential roofs
  if (old || resi) {
    const n = 1 + ((H(6) * (area > 500 ? 3 : 2)) | 0);
    for (let k = 0; k < n; k++) {
      const round = old ? H(7 + k) < 0.65 : H(7 + k) < 0.3, s = 0.85 + H(9 + k) * 0.4;
      const p = spot(r, R, occ, (round ? 2.2 : 2.4) * s, (round ? 2.2 : 2.4) * s, 10 + k);
      if (!p) continue;
      const tint = round ? [0xe8e8e4, 0xb8c8d8, 0xd8ccb0, 0x9a8a78][(H(12 + k) * 4) | 0] : [0xc8c4bc, 0xe0e0dc, 0x8aa0b0][(H(12 + k) * 3) | 0];
      put(round ? 'rtank' : 'stank', p.x, y, p.z, (H(14 + k) * 4 | 0) * Math.PI / 2, s, s, s, tint);
      addBox(p.x - s, p.x + s, p.z - s, p.z + s, y + (round ? 3.2 : 2) * s, y);
    }
  }
  // HVAC units
  if (!resi || H(15) < 0.3) {
    const n = office || style === 'metal' ? clamp(Math.round(area / 260 + H(16) * 2), 1, 7) : 1;
    for (let k = 0; k < n; k++) {
      const sx = 2 + H(20 + k) * 2.2, sy = 1.1 + H(30 + k) * 0.8, sz = 1.4 + H(40 + k) * 1.2, rot = H(50 + k) < 0.5;
      const p = spot(r, R, occ, rot ? sz : sx, rot ? sx : sz, 20 + k);
      if (!p) continue;
      put('hvac', p.x, y, p.z, rot ? Math.PI / 2 : 0, sx, sy, sz, [0xd4d6d8, 0xc2c6c8, 0xe2e2de, 0xaeb4b8][(H(60 + k) * 4) | 0]);
      addBox(p.x - (rot ? sz : sx) / 2, p.x + (rot ? sz : sx) / 2, p.z - (rot ? sx : sz) / 2, p.z + (rot ? sx : sz) / 2, y + sy + 0.1, y);
    }
  }
  // solar panels: modern housing, sheds, low offices
  if ((style === 'resi' && H(70) < 0.45) || style === 'metal' || (office && y < 35 && H(70) < 0.25)) {
    const cols = clamp(Math.floor((w - 4) / 1.25), 0, 10), rows = clamp(Math.floor((d - 4) / 2.4), 0, 4);
    if (cols >= 2 && rows >= 1) {
      const nc = Math.min(cols, 3 + ((H(71) * 6) | 0)), nr = Math.min(rows, 1 + ((H(72) * 3) | 0));
      const fw = nc * 1.25, fd = nr * 2.4, p = spot(r, R, occ, fw, fd, 70, 6);
      if (p) for (let a = 0; a < nc; a++) for (let c = 0; c < nr; c++) put('solar', p.x - fw / 2 + 0.62 + a * 1.25, y, p.z - fd / 2 + 1.2 + c * 2.4, 0, 1.1, 1, 1, null);
    }
  }
  // satellite dishes
  if ((resi || old) ? H(80) < 0.55 : H(80) < 0.18) {
    const n = 1 + ((H(81) * (resi ? 3 : 1.5)) | 0);
    for (let k = 0; k < n; k++) {
      const p = spot(r, R, occ, 1.4, 1.4, 80 + k);
      if (p) put('dish', p.x, y, p.z, H(83 + k) * 6.28, 1, 1, 1, [0xf0f0ec, 0xdadcd8, 0x9aa0a4][(H(86 + k) * 3) | 0]);
    }
  }
  // antennas: a mast with cross bars
  if (old || resi || r.tower || H(90) < 0.25) {
    const n = r.tower ? 1 + ((H(91) * 2) | 0) : old ? 1 + ((H(91) * 3) | 0) : 1;
    for (let k = 0; k < n; k++) {
      const p = spot(r, R, occ, 0.8, 0.8, 90 + k);
      if (!p) continue;
      const hh = r.tower ? 6 + H(93 + k) * 8 : 2.5 + H(93 + k) * 3.5, ry = H(95 + k) * 3.14, col = H(97 + k) < 0.3 ? 0x7a5a40 : 0x8a8e92;
      put('pole', p.x, y, p.z, 0, 0.09, hh, 0.09, col);
      for (let c = 0; c < (r.tower ? 2 : 3); c++) {
        const len = 0.8 + c * 0.4 + H(99 + c) * 0.5, cy = y + hh * (0.6 + c * 0.13);
        put('pole', p.x - Math.cos(ry) * len / 2, cy, p.z + Math.sin(ry) * len / 2, ry, 0.05, len, 0.05, col, 0, -Math.PI / 2);
      }
    }
  }
  // laundry lines on old residential roofs
  if (old && H(100) < 0.6) {
    const n = 1 + ((H(101) * 2) | 0);
    for (let k = 0; k < n; k++) {
      const rot = H(102 + k) < 0.5, p = spot(r, R, occ, rot ? 1 : 4.4, rot ? 4.4 : 1, 100 + k);
      if (!p) continue;
      const ry = rot ? Math.PI / 2 : 0, ex = rot ? 0 : 2, ez = rot ? 2 : 0;
      put('laundry', p.x, y + 1.75, p.z, ry, H(104 + k) < 0.5 ? -1 : 1, 1, 1, [0xffffff, 0xf0e8e0, 0xe0e8f0][(H(106 + k) * 3) | 0]);
      put('pole', p.x - ex, y, p.z - ez, 0, 0.06, 1.8, 0.06, 0x6a6c6e); put('pole', p.x + ex, y, p.z + ez, 0, 0.06, 1.8, 0.06, 0x6a6c6e);
      stats.laundry = (stats.laundry || 0) + 1;
    }
  }
}
function big2(occ, topY) { const o = occ.find((t) => t.top && t.y === topY); return o ? [o.top.x1 - o.top.x0, o.top.z1 - o.top.z0] : [12]; }

// laundry strung across the shikumen lanes (same lot maths as world.js shikumen(); heights read back from the colliders)
function shikumenLaundry() {
  for (const b of blocks) {
    if (b.dist !== 'shikumen' || RESERVED.has(`${Math.round(b.cx)},${Math.round(b.cz)}`)) continue;
    const z0 = b.z0 + 5, ld = b.d - 10, lw = b.w - 10, rows = 6, rd = (ld - 4) / rows;
    for (let r = 0; r < rows - 1; r++) {
      const zg = z0 + 2 + rd * (r + 1);
      for (const half of [-1, 1]) {
        const w = lw / 2 - 4, x = b.cx + half * (w / 2 + 2), n = Math.floor(w / 6);
        for (let k = 0; k < n; k++) {
          if (hsh(x, zg, k) > 0.45) continue;
          const lx = x - w / 2 + 3 + k * 6 + (hsh(zg, x, k) - 0.5) * 2;
          const e1 = roofAt(lx, zg - rd / 2, 60), e2 = roofAt(lx, zg + rd / 2, 60);
          if (!(e1 > 5 && e2 > 5)) continue;
          const eave = CURB + Math.min(e1, e2) - 2.6;
          put('laundry', lx, eave - 0.9 - hsh(lx, zg, 9) * 1.5, zg, Math.PI / 2, hsh(lx, zg, 3) < 0.5 ? -1.05 : 1.05, 1, 1, [0xffffff, 0xf4ece0, 0xe4ecf4][(hsh(lx, zg, 4) * 3) | 0]);
        }
      }
    }
  }
}

let avMat, avMesh, padMat, solarMat, bbPanelMat, group;
const meshes = {};
function buildRooftops(scene) {
  const tops = roofTops();
  let used = 0;
  roofs.forEach((r, i) => { if (!nearLandmark(r)) { decorateRoof(r, tops, i); used++; } });
  shikumenLaundry();
  stats.roofs = used;

  group = new THREE.Group(); group.name = 'gfx2-rooftops'; scene.add(group);
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, ...o });
  padMat = new THREE.MeshStandardMaterial({ map: padTex(), roughness: 0.85 });
  solarMat = new THREE.MeshStandardMaterial({ map: solarTex(), vertexColors: true, roughness: 0.25, metalness: 0.5, envMapIntensity: 1.2 });
  bbPanelMat = new THREE.MeshStandardMaterial({ map: adTex(), emissive: 0xffffff, roughness: 0.6, emissiveIntensity: 0.05 });
  bbPanelMat.emissiveMap = bbPanelMat.map;
  bbPanelMat.userData.nightGlow = 1.1; bbPanelMat.userData.dayGlow = 0.05;
  bbPanelMat.onBeforeCompile = (sh) => { // pick one of the 4 atlas cells per instance
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float adIdx;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvec2 adOff = vec2(mod(adIdx, 2.0), floor(adIdx / 2.0)) * 0.5;\nvMapUv = vMapUv * 0.5 + adOff;\nvEmissiveMapUv = vEmissiveMapUv * 0.5 + adOff;');
  };
  avMat = new THREE.MeshBasicMaterial({ color: 0xff1a10, fog: false });
  const panelGeo = new THREE.PlaneGeometry(12, 5).translate(0, 3.8, 0.02);
  const defs = {
    hvac: [hvacGeo(), std({ metalness: 0.3, roughness: 0.55 }), true],
    rtank: [roundTankGeo(), std({ metalness: 0.4, roughness: 0.45 }), true],
    stank: [squareTankGeo(), std({ roughness: 0.8 }), true],
    pole: [poleGeo(), new THREE.MeshStandardMaterial({ metalness: 0.6, roughness: 0.5 }), false],
    dish: [dishGeo(), std({ side: THREE.DoubleSide, roughness: 0.5 }), false],
    solar: [solarGeo(), solarMat, false],
    pad: [padGeo(), padMat, false],
    bbFrame: [billboardFrameGeo(), std({ metalness: 0.5, roughness: 0.6 }), false],
    bbPanel: [panelGeo, bbPanelMat, false],
    garden: [gardenGeo(), std({ roughness: 0.95, flatShading: true }), false],
    laundry: [laundryGeo(), std({ side: THREE.DoubleSide, roughness: 0.9 }), false],
  };
  for (const k in defs) {
    const L = lists[k]; if (!L || !L.length) continue;
    const [geo, mat, shadow] = defs[k];
    const im = new THREE.InstancedMesh(geo, mat, L.length);
    L.forEach((e, i) => { im.setMatrixAt(i, e.m); if (e.c) im.setColorAt(i, e.c); });
    if (im.instanceColor) for (let i = 0; i < L.length; i++) if (!L[i].c) im.setColorAt(i, new THREE.Color(1, 1, 1));
    if (k === 'bbPanel') geo.setAttribute('adIdx', new THREE.InstancedBufferAttribute(new Float32Array(L.map((e) => e.ad || 0)), 1));
    im.castShadow = shadow; im.receiveShadow = k !== 'laundry';
    im.computeBoundingSphere(); im.matrixAutoUpdate = false; im.name = 'gfx2-' + k;
    group.add(im); meshes[k] = im; stats[k] = L.length;
  }
  // aviation lights (blink at night; scaled with distance so they read from across the river)
  avMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.7, 1), avMat, Math.max(1, avLights.length));
  avMesh.count = avLights.length; avMesh.frustumCulled = false; avMesh.visible = false; avMesh.name = 'gfx2-avlights';
  scaleAvLights(G.camera?.position || new THREE.Vector3());
  group.add(avMesh); stats.av = avLights.length;
  for (const k in lists) lists[k].length = 0;
}
function scaleAvLights(cam) {
  for (let i = 0; i < avLights.length; i++) {
    const [x, y, z] = avLights[i], s = Math.max(1, Math.hypot(x - cam.x, y - cam.y, z - cam.z) / 160);
    _o.position.set(x, y, z); _o.rotation.set(0, 0, 0); _o.scale.setScalar(s); _o.updateMatrix(); avMesh.setMatrixAt(i, _o.matrix);
  }
  avMesh.instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------ glass reflections
let pmrem, envRT, envScene, envSky, dome, sceneSky, lastH = -99, lastRain = -1, lastSky = null;
const glassMats = [];
const DOME_VS = 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const DOME_FS = `
uniform float night, rain, noSky, day; uniform vec3 groundC, glowC, overC, zenC; varying vec3 vDir;
float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec3 d = normalize(vDir); float y = d.y, az = atan(d.z, d.x);
  vec2 cell = vec2(floor(az * 150.0), floor(y * 260.0));
  float lit = step(0.83, hs(cell)) * (0.4 + 0.6 * hs(cell + 7.0));
  vec3 col; float a;
  if (y < 0.0) {
    col = groundC + glowC * 0.35 * night * smoothstep(-0.3, 0.0, y);
    col += glowC * lit * night * 1.6 * smoothstep(-0.45, -0.03, y);
    a = 1.0;
  } else {
    float band = exp(-y * 9.0), towers = step(y, 0.06 + 0.1 * hs(vec2(floor(az * 40.0), 3.0)));
    col = mix(overC, glowC, clamp(band * night * 1.4, 0.0, 1.0));
    a = clamp(band * (0.25 + 0.5 * night) + rain * 0.7, 0.0, 1.0);
    col = mix(col, zenC, noSky * (1.0 - band));
    a = max(a, noSky);
    // the skyline: dark towers with lit windows at night
    col = mix(col, groundC * 1.4 + glowC * lit * night * 1.8, towers); a = max(a, towers);
  }
  gl_FragColor = vec4(col, a);
}`;
function initReflections() {
  sceneSky = G.scene.children.find((o) => o.material?.uniforms?.sunPosition && o.material.uniforms.rayleigh);
  pmrem = new THREE.PMREMGenerator(G.renderer);
  envScene = new THREE.Scene();
  envSky = new Sky(); envSky.scale.setScalar(1000); envScene.add(envSky);
  dome = new THREE.Mesh(new THREE.SphereGeometry(450, 48, 24), new THREE.ShaderMaterial({
    vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide, transparent: true, depthWrite: false,
    uniforms: { night: { value: 0 }, rain: { value: 0 }, noSky: { value: 0 }, day: { value: 1 }, groundC: { value: new THREE.Color() }, glowC: { value: new THREE.Color(1, 0.55, 0.25) }, overC: { value: new THREE.Color() }, zenC: { value: new THREE.Color(0.006, 0.01, 0.025) } },
  }));
  dome.renderOrder = 1; envScene.add(dome);
  // glass facades (world.js glass/glass2 and the landmark clones): smooth, metallic, with a window emissive map
  const seen = new Set();
  G.scene.traverse((o) => {
    const m = o.material; if (!m || Array.isArray(m) || seen.has(m)) return; seen.add(m);
    if (m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial && m.emissiveMap && m.metalness >= 0.6 && m.roughness <= 0.2) glassMats.push(m);
  });
  for (const m of [M.glass, M.glass2, solarMat]) if (m && !glassMats.includes(m)) glassMats.push(m);
}
function refreshEnv() {
  const night = G.night || 0, rain = G.weather?.rain || 0, day = 1 - night;
  if (sceneSky) {
    const a = sceneSky.material.uniforms, b = envSky.material.uniforms;
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) b[k].value = a[k].value;
    b.sunPosition.value.copy(a.sunPosition.value);
    envSky.visible = sceneSky.visible;
  }
  const u = dome.material.uniforms;
  u.night.value = night; u.rain.value = rain; u.day.value = day; u.noSky.value = envSky.visible ? night * 0.85 : 1;
  u.groundC.value.setRGB(0.07, 0.068, 0.065).multiplyScalar(0.15 + day * 0.85);
  u.overC.value.setRGB(0.42, 0.45, 0.5).multiplyScalar(0.05 + day * 0.95);
  const rt = pmrem.fromScene(envScene, 0, 1, 2000);
  for (const m of glassMats) { m.envMap = rt.texture; m.envMapIntensity = (m === solarMat ? 0.8 : 1.0) * (0.55 + day * 0.75); m.needsUpdate = m.needsUpdate || !envRT; }
  if (envRT) envRT.dispose();
  envRT = rt;
  lastH = G.clock; lastRain = rain; lastSky = envSky.visible;
}

// ------------------------------------------------------------ wet-road light streaks
const SN = 360;
let streak, streakMat, lampFoot, lampGrid, signFoot;
const SC = 60, skey = (i, j) => i * 4096 + j;
function initStreaks(scene) {
  streakMat = new THREE.MeshBasicMaterial({ map: streakTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5); // spans local z 0..1; uv v=1 at the light foot
  streak = new THREE.InstancedMesh(g, streakMat, SN);
  streak.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  streak.setColorAt(0, new THREE.Color(1, 1, 1)); streak.instanceColor.setUsage(THREE.DynamicDrawUsage);
  streak.frustumCulled = false; streak.visible = false; streak.count = 0; streak.renderOrder = 2; streak.name = 'gfx2-streaks';
  scene.add(streak);
  // lamp heads hang 1.5 m out over the road from the pole
  const L = instances.lamp; lampFoot = new Float32Array(L.length * 3); lampGrid = new Map();
  const LH = lampHeads(); // same head positions as env.js light pools (misfacing lamps turned toward the road)
  L.forEach((_, i) => {
    const fx = LH.pos[i * 3], fz = LH.pos[i * 3 + 2];
    lampFoot[i * 3] = fx; lampFoot[i * 3 + 1] = LH.pos[i * 3 + 1] + 0.03; lampFoot[i * 3 + 2] = fz;
    const k = skey(Math.floor(fx / SC) + 2048, Math.floor(fz / SC) + 2048); if (!lampGrid.has(k)) lampGrid.set(k, []); lampGrid.get(k).push(i);
  });
  // neon signs: below the sign, 1 m out from the wall
  signFoot = [];
  for (const s of signs) {
    if (s.y > 45) continue;
    const fx = s.x + Math.sin(s.rot) * 1.2, fz = s.z + Math.cos(s.rot) * 1.2, c = new THREE.Color(s.color);
    signFoot.push({ x: fx, y: groundY(fx, fz) + 0.03, z: fz, h: s.y + s.h / 2, w: Math.min(3.2, 0.9 + s.h * 0.18), c: c.multiplyScalar(0.9) });
  }
}
const WARM = new THREE.Color(1.0, 0.68, 0.36), HEAD = new THREE.Color(0.95, 0.92, 0.82), TAIL = new THREE.Color(1.0, 0.08, 0.05);
let sCount = 0;
function addStreak(cam, x, y, z, h, w, c, k) {
  if (sCount >= SN) return;
  const dx = cam.x - x, dz = cam.z - z, D = Math.hypot(dx, dz);
  if (D < 2.5 || D > 115) return;
  const len = Math.min(D - 1.5, 3 + h * 2.4), cs = dx / D, sn = dz / D; // local +z points at the camera
  const fade = (1 - D / 115) * k, e = streak.instanceMatrix.array, o = sCount * 16;
  e[o] = sn * w; e[o + 1] = 0; e[o + 2] = -cs * w; e[o + 3] = 0;
  e[o + 4] = 0; e[o + 5] = 1; e[o + 6] = 0; e[o + 7] = 0;
  e[o + 8] = cs * len; e[o + 9] = 0; e[o + 10] = sn * len; e[o + 11] = 0;
  e[o + 12] = x; e[o + 13] = y; e[o + 14] = z; e[o + 15] = 1;
  const ca = streak.instanceColor.array, p = sCount * 3;
  ca[p] = c.r * fade; ca[p + 1] = c.g * fade; ca[p + 2] = c.b * fade;
  sCount++;
}
function updateStreaks(amt) {
  streak.visible = amt > 0.01;
  if (!streak.visible) return;
  streakMat.opacity = amt;
  const cam = G.camera.position; sCount = 0;
  if (cam.y > 60) { streak.visible = false; return; }
  const ci = Math.floor(cam.x / SC) + 2048, cj = Math.floor(cam.z / SC) + 2048;
  // cars first (they matter most), then signs, then lamps
  for (const v of G.vehicles) {
    if (v.dead || (v.kind !== 'car' && v.kind !== 'bike') || !v.mesh?.visible) continue;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), hl = v.t.L / 2 + 0.3, y = groundY(v.pos.x, v.pos.z) + 0.03;
    addStreak(cam, v.pos.x + fx * hl, y, v.pos.z + fz * hl, 1.2, v.kind === 'bike' ? 0.7 : 1.5, HEAD, 1.5);
    addStreak(cam, v.pos.x - fx * hl, y, v.pos.z - fz * hl, 0.9, v.kind === 'bike' ? 0.5 : 1.3, TAIL, 1.4);
  }
  for (const s of signFoot) addStreak(cam, s.x, s.y, s.z, Math.min(s.h, 14), s.w * 1.3, s.c, 1.8);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const L = lampGrid.get(skey(ci + i, cj + j)); if (!L) continue;
    for (const n of L) addStreak(cam, lampFoot[n * 3], lampFoot[n * 3 + 1], lampFoot[n * 3 + 2], 6.9, 1.7, WARM, 1.7);
  }
  streak.count = sCount;
  streak.instanceMatrix.needsUpdate = true; streak.instanceColor.needsUpdate = true;
}

// ------------------------------------------------------------ plugin
let frame = 0;
export const plugin = {
  name: 'gfx2',
  build(scene) { buildRooftops(scene); initStreaks(scene); },
  init() { initReflections(); refreshEnv(); },
  update(dt) {
    frame++;
    const night = G.night || 0, rain = G.weather?.rain || 0;
    // reflections: rebuild only when the hour moved notably, the rain changed, or the sky switched on/off
    let dh = Math.abs(G.clock - lastH); dh = Math.min(dh, 24 - dh);
    if (pmrem && (dh > 0.4 || Math.abs(rain - lastRain) > 0.15 || (sceneSky && sceneSky.visible !== lastSky))) refreshEnv();
    // aviation lights: red, 0.45 s on every 1.5 s
    avMesh.visible = night > 0.25 && avLights.length > 0;
    if (avMesh.visible) {
      const on = (G.time % 1.5) < 0.45;
      avMat.color.setRGB(on ? 1.5 : 0.1, on ? 0.015 : 0.004, on ? 0.01 : 0.004);
      if (frame % 15 === 0) scaleAvLights(G.camera.position);
    }
    // billboard floodlights follow the night glow via env.js (nightGlow); streaks need rain AND darkness
    updateStreaks(clamp(rain * 1.4, 0, 1) * smooth(clamp((night - 0.25) / 0.5, 0, 1)) * (G.settings?.quality === 0 ? 0.8 : 1));
  },
};
export const gfx2Stats = () => ({ ...stats, streaks: streak?.count || 0, glassMats: glassMats.length });
