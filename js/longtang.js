// Shikumen longtang lanes and old-town lanterns: block overrides registered by streets2.js in preCity.
// Built with bld() into a few shared merged meshes; lanterns are one InstancedMesh. No rand(): a local hash per block.
import * as THREE from 'three';
import { M, bld, addBox, addCircle, signs, upturnedRoof, parcels, CURB, BLOCK_OVERRIDE, blocks, RESERVED } from './world.js';
import { G } from './state.js';

const hashRng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const LANE_NAMES = ['福安里', '德庆里', '永宁坊', '承兴里', '余庆里', '尚贤坊', '如意里', '吉祥里', '同福里', '仁寿里', '安康坊', '长乐里'];
export const lanterns = []; // [x, y, z]
const UNIT = 4.4, STOREY = 3.3;

function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; }
function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }

// grey brick terrace, two units (8.8 m) by one storey (3.3 m): red brick band at the floor line, one window per unit
function greyBrick() {
  const [c, g] = cv(256, 96), [e, ge] = cv(256, 96);
  g.fillStyle = '#4e5358'; g.fillRect(0, 0, 256, 96); // dark enough to read against the pale sky
  for (let y = 0; y < 96; y += 4) for (let x = (y / 4) % 2 ? -4 : 0; x < 256; x += 9) {
    const v = 98 + Math.random() * 22; g.fillStyle = `rgb(${v},${v + 3},${v + 6})`; g.fillRect(x + 1, y + 1, 7, 2.6);
  }
  g.fillStyle = '#8b3b2b'; g.fillRect(0, 0, 256, 9); g.fillStyle = 'rgba(0,0,0,0.25)'; for (let x = 0; x < 256; x += 6) g.fillRect(x, 0, 1, 9);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 96);
  for (const [u, lit] of [[0, 1], [128, 0]]) {
    g.fillStyle = '#e4dccb'; g.fillRect(u + 38, 20, 52, 4); g.fillRect(u + 38, 70, 52, 5); // stone lintel and sill
    g.fillStyle = '#4a2e1f'; g.fillRect(u + 42, 24, 44, 46);
    g.fillStyle = '#23272b'; g.fillRect(u + 45, 27, 17, 40); g.fillRect(u + 66, 27, 17, 40);
    g.fillStyle = '#4a2e1f'; for (let y = 37; y < 67; y += 10) g.fillRect(u + 45, y, 38, 2);
    if (lit) { ge.fillStyle = '#c98a3e'; ge.fillRect(u + 45, 27, 17, 40); ge.fillRect(u + 66, 27, 17, 40); }
  }
  return { map: tex(c), emissiveMap: tex(e) };
}
// old-town front, 3.6 m by two storeys (7.2 m): wooden shop boards below, whitewash and lattice windows above
function oldFront() {
  const [c, g] = cv(128, 256), [e, ge] = cv(128, 256);
  g.fillStyle = '#c9c2b0'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#5b2a1c'; g.fillRect(0, 128, 128, 128);
  for (let x = 0; x < 128; x += 8) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x, 136, 1, 104); }
  g.fillStyle = '#3d3f42'; g.fillRect(0, 240, 128, 16); // stone plinth
  g.fillStyle = '#6b3020'; g.fillRect(20, 30, 88, 66);
  g.fillStyle = '#c9a46a'; g.fillRect(26, 36, 76, 54);
  g.strokeStyle = '#6b3020'; g.lineWidth = 3; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(26 + i * 9.5, 36); g.lineTo(26 + i * 9.5, 90); g.stroke(); g.beginPath(); g.moveTo(26, 36 + i * 6.75); g.lineTo(102, 36 + i * 6.75); g.stroke(); }
  g.fillStyle = '#c9a46a'; g.fillRect(24, 150, 80, 60); g.fillStyle = '#5b2a1c'; for (let x = 24; x < 104; x += 10) g.fillRect(x, 150, 3, 60);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, 128, 256); ge.fillStyle = '#d08a3a'; ge.fillRect(26, 36, 76, 54); ge.fillStyle = '#e0a050'; ge.fillRect(24, 150, 80, 60);
  return { map: tex(c), emissiveMap: tex(e) };
}
function clothTex() {
  const [c, g] = cv(128, 32), cols = ['#d9d4c8', '#3f6fae', '#c23a32', '#e8c547', '#5a8f4e', '#e7e7ea', '#8a5aa8', '#2c2f36'];
  cols.forEach((col, i) => { g.fillStyle = col; g.fillRect(i * 16, 0, 16, 32); g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(i * 16, 26, 16, 6); });
  return tex(c);
}
function mats() {
  if (M.ltgrey) return;
  const gb = greyBrick(), of = oldFront();
  M.ltgrey = new THREE.MeshStandardMaterial({ map: gb.map, emissiveMap: gb.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9 });
  M.ltgrey.userData.nightGlow = 1.0;
  M.ltwhite = new THREE.MeshStandardMaterial({ map: of.map, emissiveMap: of.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85 });
  M.ltwhite.userData.nightGlow = 1.2;
  M.ltstone = new THREE.MeshStandardMaterial({ color: 0xd8cfbc, roughness: 0.8 });
  M.ltpole = new THREE.MeshStandardMaterial({ color: 0x8f7a52, roughness: 0.7 });
  M.ltcloth = new THREE.MeshStandardMaterial({ map: clothTex(), roughness: 0.95, side: THREE.DoubleSide });
}
function house(x, z, w, d, h, faceX, front) {
  const y0 = CURB, face = faceX ? x + front * (w / 2 - 0.01) : z + front * (d / 2 - 0.01);
  if (faceX) { bld('ltgrey').walls(x, z, w, d, y0, h, [UNIT, STOREY]); bld('ltgrey').walls(face, z, 0.02, d, y0, h, [UNIT, STOREY]); }
  else { bld('ltgrey').walls(x, z, w, d, y0, h, [UNIT, STOREY]); bld('ltgrey').walls(x, face, w, 0.02, y0, h, [UNIT, STOREY]); }
  bld('roof').top(x, z, w, d, y0 + h);
  addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y0 + h);
  // black door in a carved stone frame, centred on the ground floor of the lane face
  const dw = 1.1, dh = 2.2, fw = 1.9, fh = 2.9, fo = 0.03, do_ = 0.06; // stone frame, black door, proud of the wall
  if (faceX) { bld('ltstone').box(face + front * fo, z, 0.06, fw, y0, fh, [8, 8]); bld('dark').box(face + front * do_, z, 0.06, dw, y0, dh, [8, 8]); }
  else { bld('ltstone').box(x, face + front * fo, fw, 0.06, y0, fh, [8, 8]); bld('dark').box(x, face + front * do_, dw, 0.06, y0, dh, [8, 8]); }
  // laundry pole sticking out of the lane face
  // laundry pole sticking out over the lane, with a sheet hanging from it
  const py = y0 + h * 0.62, len = 1.6, f = face + front * 0.1;
  if (faceX) { bld('ltpole').box(f + front * len / 2, z, len, 0.08, py, 0.08); bld('ltcloth').quad([f + front * 0.2, py - 0.9, z - 0.35], [f + front * 1.3, py - 1.05, z - 0.35], [f + front * 1.3, py, z - 0.35], [f + front * 0.2, py, z - 0.35], [0, 0, 1], 0, 0, 1, 1); }
  else { bld('ltpole').box(x, f + front * len / 2, 0.08, len, py, 0.08); bld('ltcloth').quad([x - 0.35, py - 0.9, f + front * 0.2], [x - 0.35, py - 1.05, f + front * 1.3], [x - 0.35, py, f + front * 1.3], [x - 0.35, py, f + front * 0.2], [1, 0, 0], 0, 0, 1, 1); }
}

function arch(cx, cz, rotX) {
  const y0 = CURB, w = 7, h = 5.6, t = 0.8;
  const p = (x, y, z) => rotX ? [cx + z, y, cz + x] : [cx + x, y, cz + z];
  const q = (a, b, c, d, n) => bld('ltstone').quad(p(...a), p(...b), p(...c), p(...d), n, 0, 0, 1, 1);
  const faces = [[-w / 2, y0, -t / 2, -w / 2 + 1.4, y0 + h, t / 2], [w / 2 - 1.4, y0, -t / 2, w / 2, y0 + h, t / 2], [-w / 2 + 1.4, y0 + h - 0.6, -t / 2, w / 2 - 1.4, y0 + h, t / 2]];
  for (const [x0, y0b, z0, x1, y1, z1] of faces) {
    q([x0, y0b, z1], [x1, y0b, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    q([x1, y0b, z0], [x0, y0b, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    q([x1, y0b, z1], [x1, y0b, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
    q([x0, y0b, z0], [x0, y0b, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
    q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
  }
  const piers = rotX ? [[cz - w / 2, cz - w / 2 + 1.4], [cz + w / 2 - 1.4, cz + w / 2]] : [[cx - w / 2, cx - w / 2 + 1.4], [cx + w / 2 - 1.4, cx + w / 2]];
  for (const [a, b] of piers) addBox(rotX ? cx - t / 2 : a, rotX ? cx + t / 2 : b, rotX ? a : cz - t / 2, rotX ? b : cz + t / 2, y0 + h);
  signs.push({ text: LANE_NAMES[(Math.abs(cx + cz * 3) | 0) % LANE_NAMES.length], x: cx, z: cz, y: y0 + h - 0.9, rot: rotX ? Math.PI / 2 : 0, color: '#2a2c30', vertical: false, h: 0.7 });
}

export function shikumen(lot) {
  const rnd = hashRng((lot.cx * 13 + lot.cz * 7) | 0);
  const rows = 5, rd = lot.d / rows, lane = 4.2;
  for (let k = 0; k < 3; k++) addCircle(lot.cx, lot.z0 + rd * (k + 1), 0.2, 2.2); // bollards marking the lane, low so they never block a shop door
  const d = rd - lane, w = lot.w / 2 - lane / 2;
  for (let r = 0; r < rows; r++) {
    const z = lot.z0 + rd * (r + 0.5), h = (2 + (rnd() < 0.35 ? 1 : 0)) * STOREY;
    for (const half of [-1, 1]) house(lot.cx + half * (lane / 2 + w / 2), z, w, d, h, true, -half); // doors face the central lane
  }
  arch(lot.cx, lot.z0 + 0.4, false);
  bld('plaza').top(lot.cx, lot.cz, lot.w, lot.d, CURB + 0.01);
}

const OLD_SIGNS = ['茶', '酒', '面馆', '点心', '小笼包', '绸缎', '药铺', '古玩'];
export function oldtown(lot) {
  const rnd = hashRng((lot.cx * 5 + lot.cz * 11) | 0), pick = (a) => a[(rnd() * a.length) | 0];
  bld('plaza').top(lot.cx, lot.cz, lot.w, lot.d, CURB + 0.01);
  parcels(lot, 3, 3, 5, (x, z, w, d) => {
    const h = 3.6 + (rnd() < 0.5 ? 3.6 : 0);
    bld('ltwhite').walls(x, z, w, d, CURB, h, [3.6, 7.2]);
    upturnedRoof(x, z, w + 2, d + 2, CURB + h, 2.4 + rnd() * 1.2);
    if (rnd() < 0.3) upturnedRoof(x, z, w * 0.55, d * 0.55, CURB + h + 3, 2.2);
    addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h + 4);
    signs.push({ text: pick(OLD_SIGNS), x, z: z + d / 2 + 0.3, y: CURB + h * 0.6, rot: 0, color: pick(['#ff4a3d', '#ffb02e']), vertical: true, h: 4 });
    for (let k = 0; k < 2; k++) lanterns.push([x + (k ? 1 : -1) * w * 0.35, CURB + h * 0.75, z + d / 2 + 0.8]);
  });
}

const SKIP = new Set(['-155,275', '-265,385', '-265,-605']);
export function buildLongtang(scene) {
  mats();
  const keys = blocks.filter((b) => (b.dist === 'shikumen' || b.dist === 'oldtown') && !SKIP.has(`${Math.round(b.cx)},${Math.round(b.cz)}`))
    .map((b) => `${Math.round(b.cx)},${Math.round(b.cz)}`);
  const q = G.settings.quality || 0;
  const geo = new THREE.SphereGeometry(0.22, q ? 8 : 5, q ? 6 : 4);
  const mat = new THREE.MeshStandardMaterial({ color: 0xc23a32, emissive: 0xff3a2a, emissiveIntensity: 0.15, roughness: 0.6 });
  mat.userData.nightGlow = 2.4; mat.userData.dayGlow = 0.15;
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, lanterns.length)); mesh.name = 'streets2-lanterns';
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1.3, 1);
  lanterns.forEach((l, i) => mesh.setMatrixAt(i, m.compose(p.set(l[0], l[1], l[2]), new THREE.Quaternion(), s)));
  mesh.count = lanterns.length; mesh.instanceMatrix.needsUpdate = true; mesh.castShadow = q > 0; scene.add(mesh);
  return { blocks: keys.length, lanterns: lanterns.length };
}
export function registerLongtang() {
  for (const b of blocks) {
    const k = `${Math.round(b.cx)},${Math.round(b.cz)}`;
    if (SKIP.has(k)) continue;
    if (b.dist === 'shikumen') BLOCK_OVERRIDE.set(k, (bb, lot) => { mats(); shikumen(lot); }); // materials must exist before finalizeCity
    else if (b.dist === 'oldtown') BLOCK_OVERRIDE.set(k, (bb, lot) => { mats(); oldtown(lot); });
  }
}
