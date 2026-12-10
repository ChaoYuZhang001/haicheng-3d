// The Bund (外滩): one continuous riverfront row of early-20th-century stone buildings.
// Blocks cx=-155, z -440..0 are replaced wholesale; the promenade strip x -89..-70 is dressed in build().
import * as THREE from 'three';
import { BLOCK_OVERRIDE, bld, addBox, CURB, instances } from './world.js';

const Y0 = CURB, CORN = Y0 + 23.2; // shared main cornice line, ~6-7 storeys
const X0 = -199, X1 = -111, Z0 = -429, Z1 = -11; // block interiors x -199..-111

// windowed facade tile: 4 bays x 4 floors = 16 m x 14 m, same convention as textures.js
function tile(wall, win, arch, litCol, rust) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 224;
  const g = c.getContext('2d');
  g.fillStyle = wall; g.fillRect(0, 0, 256, 224);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.05})`; g.fillRect(Math.random() * 256, Math.random() * 224, 2, 1); }
  if (rust) { // rusticated base courses
    g.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 168; y < 224; y += 14) g.fillRect(0, y, 256, 3);
  }
  const lit = new Set(); for (let k = 0; k < 5; k++) lit.add(((Math.random() * 16) | 0));
  for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) {
    const x = 14 + col * 64, y = 16 + row * 56, on = lit.has(row * 4 + col);
    g.fillStyle = on ? litCol : win; g.fillRect(x, y, 36, 42);
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2; g.strokeRect(x, y, 36, 42);
    if (arch) { g.fillStyle = wall; g.fillRect(x, y, 36, 7); g.beginPath(); g.arc(x + 18, y + 7, 18, Math.PI, 0); g.fillStyle = on ? litCol : win; g.fill(); }
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 18, y); g.lineTo(x + 18, y + 42); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  const e = document.createElement('canvas'); e.width = 256; e.height = 224; const eg = e.getContext('2d');
  eg.fillStyle = '#000'; eg.fillRect(0, 0, 256, 224);
  for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) if (lit.has(row * 4 + col)) { eg.fillStyle = litCol; eg.fillRect(14 + col * 64, 16 + row * 56, 36, 42); }
  const et = new THREE.CanvasTexture(e); et.colorSpace = THREE.SRGBColorSpace; et.wrapS = et.wrapT = THREE.RepeatWrapping;
  return [t, et];
}
const MATS = [
  ['#cfc3ab', '#2a261f', true, '#ffd08a', true],   // warm limestone
  ['#b7aea0', '#26231d', true, '#ffc878', true],   // granite grey
  ['#d8cbb0', '#2e291f', false, '#ffe0a0', false], // pale cream
  ['#a79d90', '#1f1d19', true, '#ffbe6e', true],   // dark granite
  ['#e2d6bd', '#332d24', false, '#fff0c0', false], // pale stone
  ['#c2b49a', '#2b261e', true, '#ffcf88', true],   // buff stone
];
let mats = null;
function mat(i) {
  if (!mats) mats = MATS.map(([w, n, a, l, r]) => {
    const [map, em] = tile(w, n, a, l, r);
    const m = new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.82, metalness: 0.04 });
    m.userData.nightGlow = 1.5; return m;
  });
  return mats[((i % mats.length) + mats.length) % mats.length];
}
const SOLID = { stone: 0xc9bda6, dark: 0x3a3834, cream: 0xe6dcc6, green: 0x2f6b58, bronze: 0x8a6a3a, flag: 0xb22222 };
const solid = {};
function sm(k) {
  if (!solid[k]) { solid[k] = new THREE.MeshStandardMaterial({ color: SOLID[k], roughness: k === 'bronze' ? 0.4 : 0.8, metalness: k === 'bronze' ? 0.6 : 0.02 }); if (k === 'flag') solid[k].side = THREE.DoubleSide; }
  return solid[k];
}
const glowMat = () => { const m = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffc56a, emissiveIntensity: 0, roughness: 0.5 }); m.userData.nightGlow = 2.2; return m; };

// merged mesh per material key
const P = {};
function part(k) { return P[k] || (P[k] = new THREE.Group ? null : null, new (class { constructor() { this.p = []; this.n = []; this.uv = []; this.i = []; } })()); }
class B {
  constructor(k) { this.k = k; const o = part(k); this.p = o.p; this.n = o.n; this.uv = o.uv; this.i = o.i; }
  quad(a, b, c, d, n, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const s = this.p.length / 3; this.p.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) this.n.push(...n); this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
  box(x, y, z, w, h, d, u = 1, v = 1) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], 0, 0, u, v);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], 0, 0, u, v);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], 0, 0, u, v);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], 0, 0, u, v);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
  }
}
const bx = (k, x, y, z, w, h, d) => new B(k).box(x, y, z, w, h, d);

// ---- one building of the row. faces the river (+x). body x -193..-120, river face at -120
function facade(b, x, z, w, d, h, kind) {
  const u = w / 16, v = h / 14;
  const bld = new B('f' + (kind % 6));
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = Y0 + h;
  bld.quad([x1, Y0, z1], [x1, Y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], 0, 0, d / 16, v); // river face
  bld.quad([x0, Y0, z0], [x0, Y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], 0, 0, d / 16, v);
  bld.quad([x0, Y0, z1], [x1, Y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], 0, 0, u, v);
  bld.quad([x1, Y0, z0], [x0, Y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], 0, 0, u, v);
  bx('cream', x, y1, z, w, 0.35, d); // roof slab
}

// rusticated base, colonnade piers, cornice, attic, parapet — shared vocabulary
function dress(x, z, w, d, h, kind) {
  const xf = x + w / 2; // river face
  bx('dark', xf + 0.35, Y0, z, 0.7, 4.6, d * 0.98);                 // rusticated plinth
  bx('cream', xf + 0.5, Y0 + h - 1.1, z, 1.0, 1.3, d + 0.6);         // main cornice
  bx('stone', xf + 0.25, Y0 + h + 0.2, z, 0.5, 1.5, d * 0.96);       // parapet
  // colonnade: square piers every ~5.5 m on the ground floor, facing the river
  const n = Math.max(3, Math.round(d / 5.6));
  for (let i = 0; i < n; i++) {
    const zz = z - d / 2 + 2 + (i + 0.5) * ((d - 4) / n);
    bx('cream', xf + 0.55, Y0, zz, 0.9, 5.2, 0.8);
  }
  // pilaster strips up the facade
  const p = Math.max(2, Math.round(d / 9));
  for (let i = 0; i <= p; i++) bx('stone', xf + 0.18, Y0 + 4.6, z - d / 2 + (d * i) / p, 0.36, h - 5.8, 0.5);
  // a band of floodlight just under the cornice
  bx('glow', xf + 0.7, Y0 + h - 2.4, z, 0.25, 0.35, d * 0.9);
  void kind;
}

function dome(x, z, r, y, seg = 10) {
  const b = new B('cream'), g = new THREE.SphereGeometry(r, seg, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  g.translate(x, y, z);
  const p = g.attributes.position, nm = g.attributes.normal, ix = g.index.array;
  const s0 = b.p.length / 3;
  for (let i = 0; i < p.count; i++) { b.p.push(p.getX(i), p.getY(i), p.getZ(i)); b.n.push(nm.getX(i), nm.getY(i), nm.getZ(i)); b.uv.push(0, 0); }
  for (let i = 0; i < ix.length; i++) b.i.push(s0 + ix[i]);
  bx('bronze', x, y + r * 0.92, z, 0.5, r * 0.55, 0.5); // lantern
}

// the row, south to north. landmark blocks (-275, -165) keep a gap for landmarks.js
const ROW = [
  { z0: -427, z1: -404, k: 0, h: 26, attic: 4 },
  { z0: -402, z1: -372, k: 1, h: 31, setback: [0.72, 6] },          // art deco setbacks
  { z0: -370, z1: -338, k: 2, h: 24, attic: 3.2 },
  { z0: -336, z1: -312, k: 3, h: 29, dome: 7 },
  { z0: -310, z1: -292, k: 4, h: 23, attic: 5 },
  // green pyramid roof ~(-135,-275) occupies z -310..-240
  { z0: -238, z1: -214, k: 5, h: 27, attic: 3.5 },
  { z0: -212, z1: -188, k: 2, h: 34, setback: [0.66, 7] },
  // clock tower ~(-135,-165) occupies z -200..-130
  { z0: -128, z1: -100, k: 4, h: 25, attic: 4 },
  { z0: -98, z1: -60, k: 1, h: 30, dome: 11, bank: true },          // neo-classical bank, big dome
  { z0: -58, z1: -34, k: 0, h: 28, setback: [0.78, 5] },
  { z0: -32, z1: -13, k: 3, h: 23, attic: 3 },
];

function buildRow() {
  for (const r of ROW) {
    const d = r.z1 - r.z0, z = (r.z0 + r.z1) / 2, w = 66, x = -156;
    facade(0, x, z, w, d - 1.2, r.h, r.k);
    dress(x, z, w, d - 1.2, Math.min(r.h, CORN - Y0), r.k);
    addBox(x - w / 2, x + w / 2, z - d / 2 + 0.6, z + d / 2 - 0.6, Y0 + r.h);
    if (r.attic) {
      bx('stone', x + 4, Y0 + r.h, z, w * 0.62, r.attic, d * 0.55);
      bx('cream', x + 4, Y0 + r.h + r.attic, z, w * 0.66, 0.8, d * 0.6);
      addBox(x + 4 - w * 0.33, x + 4 + w * 0.33, z - d * 0.3, z + d * 0.3, Y0 + r.h + r.attic + 1);
    }
    if (r.setback) {
      const [sc, hh] = r.setback;
      bx('f' + r.k, x + 2, Y0 + r.h, z, w * sc, hh, (d - 1.2) * sc);
      bx('cream', x + 2, Y0 + r.h + hh, z, w * sc + 1.2, 1, (d - 1.2) * sc + 1);
      bx('glow', x + 2 + w * sc / 2, Y0 + r.h + hh - 1.2, z, 0.3, 0.3, (d - 1.2) * sc * 0.8);
      addBox(x + 2 - w * sc / 2, x + 2 + w * sc / 2, z - (d * sc) / 2, z + (d * sc) / 2, Y0 + r.h + hh + 1);
    }
    if (r.dome) {
      const dy = Y0 + r.h + (r.bank ? 6 : 1);
      if (r.bank) { // drum
        bx('cream', x + 6, Y0 + r.h, z, r.dome * 2.4, 6, r.dome * 2.4);
        bx('glow', x + 6, Y0 + r.h + 2.4, z, r.dome * 2.5, 0.5, r.dome * 2.5);
        addBox(x + 6 - r.dome * 1.2, x + 6 + r.dome * 1.2, z - r.dome * 1.2, z + r.dome * 1.2, dy);
      }
      dome(x + 6, z, r.dome, dy);
      addBox(x + 6 - r.dome, x + 6 + r.dome, z - r.dome, z + r.dome, dy + r.dome);
    }
    // courtyard behind the row, toward the street (x -210)
    bld('plaza').top(-184, z, 26, d - 2, CURB + 0.02);
  }
  // front forecourt paving between the row and the promenade
  bld('plaza').top(-108, (Z0 + Z1) / 2, 14, Z1 - Z0, CURB + 0.02);
}

// ---- promenade dressing: raised flood wall, granite balustrade, benches, flagpoles, old lamps
function buildProm(scene) {
  const a = -429, b = -11, cz = (a + b) / 2, d = b - a;
  // raised flood wall just inland of the existing railing at x=-70.4
  bx('stone', -73.6, 0, cz, 1.1, 1.35, d);
  addBox(-74.3, -72.9, a, b, 1.5);
  // balustrade: rail + posts every 4 m
  bx('cream', -72.9, 1.35, cz, 0.28, 0.42, d);
  const posts = [];
  for (let z = a + 2; z < b; z += 4) posts.push(z);
  const postG = new THREE.BoxGeometry(0.34, 0.85, 0.34);
  const pm = new THREE.InstancedMesh(postG, sm('cream'), posts.length);
  const o = new THREE.Object3D();
  posts.forEach((z, i) => { o.position.set(-72.9, 1.35, z); o.updateMatrix(); pm.setMatrixAt(i, o.matrix); });
  pm.castShadow = true; scene.add(pm);
  // old lamps: short bronze post, glowing globe, every 22 m — beside the wall, clear of the pier at z~-116
  const lampZ = [];
  for (let z = a + 9; z < b; z += 22) if (Math.abs(z + 116.5) > 9) lampZ.push(z);
  const lampM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.1, 3.1, 7), sm('bronze'), lampZ.length);
  const globeM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.26, 8, 6), glowMat(), lampZ.length);
  lampZ.forEach((z, i) => {
    o.position.set(-75.2, 1.55, z); o.scale.set(1, 1, 1); o.updateMatrix(); lampM.setMatrixAt(i, o.matrix);
    o.position.set(-75.2, 3.25, z); o.updateMatrix(); globeM.setMatrixAt(i, o.matrix);
    instances.light.push([-75.2, z]);
  });
  lampM.castShadow = true; scene.add(lampM, globeM);
  // benches facing the river, between the lamps
  for (let z = a + 16; z < b; z += 22) if (Math.abs(z + 116.5) > 8) instances.bench.push([-77.4, z, Math.PI / 2]);
  // flagpoles every ~70 m
  const poles = [];
  for (let z = a + 30; z < b; z += 70) poles.push(z);
  const poleM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.09, 9, 6), sm('bronze'), poles.length);
  const flagG = new THREE.PlaneGeometry(2.2, 1.3); flagG.translate(1.2, 0, 0);
  const flagM = new THREE.InstancedMesh(flagG, sm('flag'), poles.length);
  poles.forEach((z, i) => {
    o.position.set(-76.6, 4.6, z); o.updateMatrix(); poleM.setMatrixAt(i, o.matrix);
    o.position.set(-76.6, 8.4, z); o.updateMatrix(); flagM.setMatrixAt(i, o.matrix);
  });
  scene.add(poleM, flagM);
}

function flush(scene) {
  const geo = (o) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
    g.setIndex(o.i); g.computeBoundingSphere(); return g;
  };
  for (const k in P) {
    const m = k === 'glow' ? glowMat() : k[0] === 'f' ? mat(+k.slice(1)) : sm(k);
    const mesh = new THREE.Mesh(geo(P[k]), m);
    mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  }
}

let built = false;
export const plugin = {
  name: 'bund2',
  preCity() {
    for (let cz = -385; cz <= -55; cz += 110) {
      BLOCK_OVERRIDE.set(`-155,${cz}`, (b) => {
        if (built) return;
        built = true;
        bld('plaza').top(b.cx, b.cz, b.w - 2, b.d - 2, CURB + 0.01);
        buildRow();
      });
    }
  },
  build(scene) { buildProm(scene); flush(scene); },
};
