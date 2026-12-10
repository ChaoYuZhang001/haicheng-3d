// The Bund (外滩): one continuous riverfront row of early-20th-century stone buildings,
// replacing the four blocks at cx=-155 between z -440 and 0. The promenade (x -89..-70)
// keeps the generator's paving and gains a flood wall, balustrade, lamps and flagpoles.
import * as THREE from 'three';
import { BLOCK_OVERRIDE, bld, addBox, CURB, instances } from './world.js';

const Y0 = CURB;
const FACE = -117;          // river face of the row
const DEPTH = 52;           // body depth, back wall at -169 (clear of the west sidewalk)
const CORN = Y0 + 22.4;     // the shared main cornice, about six storeys
const BAY = 4.6, FLOOR = 3.6;

// ------------------------------------------------------------------ materials
// one window bay (BAY x FLOOR metres) drawn once and repeated across each facade
function bayTex(wall, win, lit, arch, courses) {
  const W = 128, H = 100, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = wall; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.1})`; g.fillRect(Math.random() * W, Math.random() * H, 3, 1); }
  if (courses) { g.fillStyle = 'rgba(0,0,0,0.13)'; for (let y = 0; y < H; y += 20) g.fillRect(0, y, W, 2); }
  const x = 30, y = 16, w = 68, h = 66, on = Math.random() < 0.4;
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 3, y + 3, w, h); // recess shadow
  g.fillStyle = on ? lit : win;
  if (arch) { g.beginPath(); g.rect(x, y + h * 0.45, w, h * 0.55); g.arc(x + w / 2, y + h * 0.45, w / 2, Math.PI, 0); g.fill(); }
  else g.fillRect(x, y, w, h);
  g.strokeStyle = '#1c1814'; g.lineWidth = 4; g.strokeRect(x - 3, y - 3, w + 6, h + 6);
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  const e = document.createElement('canvas'); e.width = W; e.height = H; const eg = e.getContext('2d');
  eg.fillStyle = '#000'; eg.fillRect(0, 0, W, H);
  if (on) { eg.fillStyle = '#fff'; if (arch) { eg.beginPath(); eg.rect(x, y + h * 0.45, w, h * 0.55); eg.arc(x + w / 2, y + h * 0.45, w / 2, Math.PI, 0); eg.fill(); } else eg.fillRect(x, y, w, h); }
  const et = new THREE.CanvasTexture(e); et.colorSpace = THREE.SRGBColorSpace; et.wrapS = et.wrapT = THREE.RepeatWrapping;
  return [t, et];
}
const WALLS = [
  ['#b7a88a', '#241f18', '#ffd59a', true, true],   // coursed limestone
  ['#8e877c', '#1c1915', '#ffc878', true, false],  // dark granite, arched
  ['#d9cbae', '#2e271d', '#ffe6ae', false, false], // pale cream, square windows
  ['#6f6a63', '#141210', '#ffb86a', false, true],  // charcoal stone, tall windows
  ['#a8906c', '#262015', '#ffd098', true, true],   // buff sandstone
  ['#c3b496', '#2a241b', '#fff0c4', false, true],  // warm grey stone
];
let mats = null;
const mat = (i) => (mats || (mats = WALLS.map(([w, n, l, a, c]) => {
  const [map, em] = bayTex(w, n, l, a, c);
  const m = new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: 0xffe0aa, emissiveIntensity: 0, roughness: 0.84, metalness: 0.03 });
  m.userData.nightGlow = 1.6; return m;
})))[((i % 6) + 6) % 6];

const SOLID = { stone: 0xb3a68c, dark: 0x2e2c29, cream: 0xf2e6cc, bronze: 0x8d6d3b, flag: 0xb42323, green: 0x2f6b58 };
const solid = {};
function sm(k) {
  if (!solid[k]) {
    const m = new THREE.MeshStandardMaterial({ color: SOLID[k], roughness: k === 'bronze' ? 0.45 : 0.82, metalness: k === 'bronze' ? 0.55 : 0.02 });
    if (k === 'flag') m.side = THREE.DoubleSide;
    solid[k] = m;
  }
  return solid[k];
}
const glowMat = () => { const m = new THREE.MeshStandardMaterial({ color: 0xffe6b4, emissive: 0xffc56a, emissiveIntensity: 0, roughness: 0.5 }); m.userData.nightGlow = 2.4; return m; };

// ------------------------------------------------------------------ merged geometry
const P = {};
const part = (k) => P[k] || (P[k] = { p: [], n: [], uv: [], i: [] });
class B {
  constructor(k) { this.o = part(k); }
  quad(a, b, c, d, n, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const o = this.o, s = o.p.length / 3;
    o.p.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) o.n.push(...n);
    o.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    o.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
  // axis aligned box; uv in metres so window tiles repeat once per bay
  box(x, y, z, w, h, d) { this.boxUV(x, y, z, w, h, d, w / BAY, h / FLOOR, d / BAY); }
  boxUV(x, y, z, w, h, d, uw, uh, ud) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], 0, 0, uw, uh);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], 0, 0, uw, uh);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], 0, 0, ud, uh);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], 0, 0, ud, uh);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  }
}
const bx = (k, x, y, z, w, h, d) => new B(k).box(x, y, z, w, h, d);

function dome(x, z, r, y) {
  const b = new B('cream'), g = new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  g.translate(x, y, z);
  const p = g.attributes.position, nm = g.attributes.normal, ix = g.index.array, s0 = b.o.p.length / 3;
  for (let i = 0; i < p.count; i++) { b.o.p.push(p.getX(i), p.getY(i), p.getZ(i)); b.o.n.push(nm.getX(i), nm.getY(i), nm.getZ(i)); b.o.uv.push(i / p.count, 0); }
  for (let i = 0; i < ix.length; i++) b.o.i.push(s0 + ix[i]);
  bx('bronze', x, y + r * 0.9, z, 0.6, r * 0.6, 0.6);
}

// ------------------------------------------------------------------ the row
// south to north; the landmark blocks keep a gap: pyramid roof ~z -275, clock tower ~z -165
const ROW = [
  { z0: -425, z1: -400, k: 0, h: 27, attic: 4.2 },
  { z0: -397, z1: -366, k: 1, h: 33, tiers: [0.74, 6.4, 0.5, 4.2] },
  { z0: -363, z1: -334, k: 2, h: 24, attic: 3.4 },
  { z0: -331, z1: -310, k: 3, h: 30, dome: 6.5 },
  { z0: -307, z1: -292, k: 4, h: 23, attic: 4.6 },
  // pyramid roof landmark occupies about z -310..-240
  { z0: -238, z1: -214, k: 5, h: 28, attic: 3.6 },
  { z0: -211, z1: -190, k: 2, h: 35, tiers: [0.7, 7.2, 0.46, 4.6] },
  // clock tower landmark occupies about z -200..-130
  { z0: -128, z1: -104, k: 4, h: 26, attic: 4 },
  { z0: -101, z1: -62, k: 1, h: 31, dome: 10, bank: true },
  { z0: -59, z1: -36, k: 0, h: 29, tiers: [0.8, 5.4] },
  { z0: -33, z1: -14, k: 3, h: 24, attic: 3.2 },
];

function body(r) {
  const d = r.z1 - r.z0, z = (r.z0 + r.z1) / 2, x = FACE - DEPTH / 2;
  const b = new B('f' + r.k);
  b.boxUV(x, Y0, z, DEPTH, r.h, d, DEPTH / BAY, r.h / FLOOR, d / BAY);
  bx('cream', x, Y0 + r.h, z, DEPTH + 0.4, 0.4, d + 0.4); // roof slab
  addBox(x - DEPTH / 2, x + DEPTH / 2, z - d / 2, z + d / 2, Y0 + r.h);
  // rusticated stone base, two storeys, slightly proud of the facade
  bx('dark', FACE + 0.9, Y0, z, 1.9, 7.4, d + 0.4);
  // colonnade: square piers along the river face
  const n = Math.max(3, Math.round(d / 5.4));
  for (let i = 0; i < n; i++) bx('cream', FACE + 1.7, Y0, z - d / 2 + (i + 0.5) * (d / n), 1.5, 6.9, 1.15);
  // pilaster strips between the bays, from the base up to the cornice
  const p = Math.max(2, Math.round(d / BAY));
  for (let i = 0; i <= p; i++) bx('stone', FACE + 0.55, Y0 + 7.4, z - d / 2 + (d * i) / p, 1.1, CORN - Y0 - 8.6, 0.8);
  // the shared cornice and the parapet above it
  bx('cream', FACE + 1.5, CORN - 1.3, z, 3.2, 1.7, d + 2.2);
  bx('stone', FACE + 0.6, CORN + 0.4, z, 1.2, 1.5, d * 0.98);
  // warm floodlight band just under the cornice
  bx('glow', FACE + 1.9, CORN - 2.9, z, 0.5, 0.55, d * 0.9);
  if (r.attic) {
    bx('stone', x + 3, Y0 + r.h, z, DEPTH * 0.5, r.attic, d * 0.5);
    bx('cream', x + 3, Y0 + r.h + r.attic, z, DEPTH * 0.54, 0.7, d * 0.54);
    addBox(x + 3 - DEPTH * 0.27, x + 3 + DEPTH * 0.27, z - d * 0.27, z + d * 0.27, Y0 + r.h + r.attic + 1);
  }
  if (r.tiers) {
    let y = Y0 + r.h, sc = 1;
    for (let i = 0; i < r.tiers.length; i += 2) {
      sc *= r.tiers[i]; const hh = r.tiers[i + 1];
      bx('f' + r.k, x + 2, y, z, DEPTH * sc, hh, d * sc);
      bx('cream', x + 2, y + hh, z, DEPTH * sc + 1.4, 0.8, d * sc + 1.2);
      bx('glow', FACE - (1 - sc) * DEPTH / 2 + 0.4, y + hh - 1.1, z, 0.3, 0.3, d * sc * 0.85);
      addBox(x + 2 - DEPTH * sc / 2, x + 2 + DEPTH * sc / 2, z - d * sc / 2, z + d * sc / 2, y + hh + 1);
      y += hh;
    }
  }
  if (r.dome) {
    const dy = Y0 + r.h + (r.bank ? 6 : 1.2), dx = x + 4;
    if (r.bank) {
      bx('cream', dx, Y0 + r.h, z, r.dome * 2.5, 6, r.dome * 2.5);
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; bx('stone', dx + Math.cos(a) * r.dome * 1.15, Y0 + r.h, z + Math.sin(a) * r.dome * 1.15, 0.7, 6, 0.7); }
      bx('glow', dx, Y0 + r.h + 2.6, z, r.dome * 2.6, 0.45, r.dome * 2.6);
      addBox(dx - r.dome * 1.25, dx + r.dome * 1.25, z - r.dome * 1.25, z + r.dome * 1.25, dy);
    }
    dome(dx, z, r.dome, dy);
    addBox(dx - r.dome * 0.8, dx + r.dome * 0.8, z - r.dome * 0.8, z + r.dome * 0.8, dy + r.dome);
  }
}

function buildRow() {
  for (const r of ROW) body(r);
  // paved forecourt between the row and the promenade, and the courtyard behind it
  bld('plaza').top((FACE + -100) / 2, -220, -100 - FACE - 1, 418, CURB + 0.02);
  bld('plaza').top(-184, -220, 26, 418, CURB + 0.02);
}

// ------------------------------------------------------------------ promenade
function buildProm(scene) {
  const a = -429, b = -11, cz = (a + b) / 2, len = b - a;
  bx('stone', -73.4, 0, cz, 1.2, 1.3, len);   // raised granite flood wall
  bx('cream', -72.75, 1.3, cz, 0.3, 0.4, len); // balustrade rail
  addBox(-74.1, -72.7, a, b, 1.75);
  const posts = [];
  for (let z = a + 2; z < b; z += 3.6) posts.push(z);
  const o = new THREE.Object3D();
  const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.8, 0.36), sm('cream'), posts.length);
  posts.forEach((z, i) => { o.position.set(-72.75, 1.3, z); o.updateMatrix(); pm.setMatrixAt(i, o.matrix); });
  pm.castShadow = true; pm.userData.bund2 = 1; scene.add(pm);
  // old lamps: bronze post and a warm globe, clear of the cruise pier at z ~ -116
  const lampZ = [];
  for (let z = a + 8; z < b; z += 20) if (Math.abs(z + 116.5) > 9) lampZ.push(z);
  const lampM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.11, 3.2, 7), sm('bronze'), lampZ.length);
  const globeM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 6), glowMat(), lampZ.length);
  lampZ.forEach((z, i) => {
    o.position.set(-75.6, 1.6, z); o.updateMatrix(); lampM.setMatrixAt(i, o.matrix);
    o.position.set(-75.6, 3.35, z); o.updateMatrix(); globeM.setMatrixAt(i, o.matrix);
  });
  lampM.castShadow = true; lampM.userData.bund2 = globeM.userData.bund2 = 1; scene.add(lampM, globeM);
  // benches facing the river, between the lamps
  for (let z = a + 15; z < b; z += 20) if (Math.abs(z + 116.5) > 8) instances.bench.push([-78, z, Math.PI / 2]);
  // flagpoles
  const poles = [];
  for (let z = a + 26; z < b; z += 64) poles.push(z);
  const poleM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.09, 9, 6), sm('bronze'), poles.length);
  const fg = new THREE.PlaneGeometry(2.1, 1.25); fg.translate(1.15, 0, 0);
  const flagM = new THREE.InstancedMesh(fg, sm('flag'), poles.length);
  poles.forEach((z, i) => {
    o.position.set(-77, 4.6, z); o.updateMatrix(); poleM.setMatrixAt(i, o.matrix);
    o.position.set(-77, 8.4, z); o.updateMatrix(); flagM.setMatrixAt(i, o.matrix);
  });
  poleM.userData.bund2 = flagM.userData.bund2 = 1; scene.add(poleM, flagM);
}

function flush(scene) {
  for (const k in P) {
    const o = P[k], g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
    g.setIndex(o.i); g.computeBoundingSphere();
    const m = k === 'glow' ? glowMat() : k[0] === 'f' ? mat(+k.slice(1)) : sm(k);
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.userData.bund2 = 1; scene.add(mesh);
  }
}

let built = false;
export const plugin = {
  name: 'bund2',
  preCity() {
    for (let cz = -385; cz <= -55; cz += 110) BLOCK_OVERRIDE.set(`-155,${cz}`, (b) => {
      if (built) return; built = true;
      bld('plaza').top(b.cx, b.cz, b.w - 2, b.d - 2, CURB + 0.01);
      buildRow();
    });
  },
  build(scene) { try { buildProm(scene); flush(scene); } catch (e) { console.error('bund2 build failed', e); } },
};
