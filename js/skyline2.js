// Lujiazui skyline: three supertalls plus the Pudong CBD blocks around them.
import * as THREE from 'three';
import { beacons } from './landmarks.js';
import { BLOCK_OVERRIDE, addBox, addCircle, bld, instances, CURB, onRoad } from './world.js';

const Y = CURB;
const mats = {};
function mat(k, o) { return mats[k] || (mats[k] = Object.assign(new THREE.MeshStandardMaterial(o), { userData: { nightGlow: o.night || 0, dayGlow: o.day || 0 } })); }
function winTex(rgb, lit) {
  // 4 window columns x 8 floors per tile. At 64 px wide each pane was 11 px, so a facade with dozens of tiles across it
  // resolved to grey mush at the flyover distance; 256x512 keeps a pane at 44 px and the mullions readable.
  const S = 256, c = document.createElement('canvas'); c.width = S; c.height = S * 2; const g = c.getContext('2d');
  g.fillStyle = rgb; g.fillRect(0, 0, S, S * 2);
  const e = document.createElement('canvas'); e.width = S; e.height = S * 2; const ge = e.getContext('2d');
  ge.fillStyle = '#000'; ge.fillRect(0, 0, S, S * 2);
  const cw = S / 4, ch = S * 2 / 8;
  for (let r = 0; r < 8; r++) for (let col = 0; col < 4; col++) {
    const on = ((r * 7 + col * 3 + lit) % 5) > 1;
    const x = col * cw + cw * 0.19, y = r * ch + ch * 0.19, ww = cw * 0.69, hh = ch * 0.69;
    g.fillStyle = on ? '#d7e4f2' : '#0c1218'; g.fillRect(x, y, ww, hh);
    // a mullion down the middle of each pane, and a sill under it, so the grid still reads when the tile is small
    g.fillStyle = 'rgba(150,170,190,0.55)'; g.fillRect(x + ww / 2 - 1.5, y, 3, hh);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y + hh, ww, 4);
    if (on) { ge.fillStyle = 'rgba(255,236,190,0.95)'; ge.fillRect(x, y, ww, hh); }
  }
  const map = new THREE.CanvasTexture(c), em = new THREE.CanvasTexture(e);
  map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  em.wrapS = em.wrapT = THREE.RepeatWrapping;
  return { map, emissiveMap: em };
}
function initMats() {
  // Glass towers mirror the sky when metalness is high: 0.82 with roughness 0.09 reflected as much light as the windows
  // were meant to receive, so the curtain-wall texture washed out to a flat blue slab. Keep a little reflection for the
  // sky to sit in, but low enough that the mullions and window bands still read at street distance.
  const glass = (col, night, tint, lit) => Object.assign({ color: col, roughness: 0.22, metalness: 0.45, envMapIntensity: 0.75, emissive: 0xfff3d0, emissiveIntensity: 0, night }, winTex(tint, lit));
  mat('gA', glass(0xb7c9d8, 1.05, '#6d8498', 1)); mat('gB', glass(0x8fa9c4, 1.0, '#4d6278', 2)); mat('gC', glass(0xc5d4e2, 1.1, '#7e93a8', 3));
  mat('steel', { color: 0xc9cfd6, roughness: 0.32, metalness: 0.85 });
  mat('alum', { color: 0xdfe4ea, roughness: 0.4, metalness: 0.7 });
  mat('dark', { color: 0x12161c, roughness: 0.4, metalness: 0.5, emissive: 0x1c4cff, night: 1.4 });
  mat('crown', { color: 0xe8eef6, roughness: 0.2, metalness: 0.6, emissive: 0xfff6d8, night: 2.4 });
  mat('water', { color: 0x1d4a55, roughness: 0.05, metalness: 0.4, emissive: 0x0a2030, night: 0.4 });
  mat('ledA', { color: 0x0a0d14, roughness: 0.3, emissive: 0xffffff, night: 1, day: 0.5 });
  mat('ledB', { color: 0x0a0d14, roughness: 0.3, emissive: 0xffffff, night: 1, day: 0.5 });
  mat('ledC', { color: 0x0a0d14, roughness: 0.3, emissive: 0xffffff, night: 1, day: 0.5 });
  mat('path', { color: 0xb9b4a6, roughness: 0.9 });
}
const G_ = {};
function geo(k) { return G_[k] || (G_[k] = []); }
function add(k, g, x, y, z, rx = 0, ry = 0, rz = 0) {
  const o = g.clone();
  if (rx || ry || rz) o.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  o.translate(x, y, z); geo(k).push(o);
}
function cyl(r0, r1, h, seg) { return new THREE.CylinderGeometry(r0, r1, h, seg); }
function box(w, h, d) { return new THREE.BoxGeometry(w, h, d); }

// ---- the twisting glass tower: rounded triangle, spiral notch, lit crown
function twist(x, z, H) {
  const g = new THREE.CylinderGeometry(1, 1, H, 72, 90, true);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + H / 2, t = y / H, a = Math.atan2(p.getZ(i), p.getX(i));
    const tw = t * Math.PI * 0.72;
    const lobe = Math.cos(3 * (a - tw));
    let r = 32 * (1 - 0.52 * t) * (0.84 + 0.16 * Math.max(-0.6, lobe));
    const notch = Math.abs(Math.sin(1.5 * (a - tw)));
    if (notch < 0.09) r *= 0.9 + notch; // one spiral seam per lobe
    p.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
    // 4 window columns per tile, so a tile should be ~12 m of perimeter, not 1/10 of the whole circle: at radius 32 m
    // the old a/2pi*10 packed 200 m of facade into 10 tiles (3.2 m each) and the panes aliased into flat bands.
    // 17 whole tiles around the ring (201 m / 17 = 11.8 m) so u meets itself at the a = +-pi seam; 16.75 would leave
    // a hard vertical join in the window grid at the spiral notch.
    uv.setXY(i, (a / (Math.PI * 2) + 0.5) * 17, y / 24);
  }
  g.computeVertexNormals();
  // the loop already lifts every vertex to 0..H (y = getY + H/2), so the mesh is placed at Y only. Translating by
  // Y + H/2 as well floated the whole shaft 210 m up: the tower's lower half was missing, and what you saw below it
  // was sky showing between the neighbours (the "transparent" column in the aerial).
  add('gA', g, x, Y, z);
  add('crown', cyl(3.2, 16, 14, 24), x, Y + H + 7, z);
  add('crown', cyl(0.5, 1.6, 22, 8), x, Y + H + 25, z);
  // colliders follow the taper: one circle per band (a single cylinder was wide at the top, narrow at the foot)
  const NB = 8;
  for (let i = 0; i < NB; i++) {
    const t0 = i / NB, t1 = (i + 1) / NB;
    addCircle(x, z, 32 * (1 - 0.52 * (t0 + t1) / 2) + 1, Y + t1 * H + 1, Y + t0 * H - 1);
  }
  addCircle(x, z, 16.5, Y + H + 14, Y + H - 1); // the crown capsule
  beacons.push(new THREE.Vector3(x, Y + H + 38, z));
  bld('plaza').top(x, z, 74, 74, Y + 0.02);
  bld('stone').walls(x, z, 74, 74, Y, 6, [16, 14]); addBox(x - 37, x + 37, z - 37, z + 37, Y + 6);
}

// ---- tapering square tower with a see-through trapezoid opening at the top
function opener(x, z, H) {
  const W0 = 46, W1 = 10, D0 = 46, D1 = 40, N = 16, cut0 = 0.8, cut1 = 0.965;
  const w = (t) => W0 + (W1 - W0) * t, d = (t) => D0 + (D1 - D0) * t;
  let ga = 1, gb = 0;
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N, h = H / N;
    const ww = (w(t0) + w(t1)) / 2, dd = (d(t0) + d(t1)) / 2, yy = Y + (t0 + t1) / 2 * H;
    if (t0 >= cut0 && t1 <= cut1) { ga = Math.min(ga, t0); gb = Math.max(gb, t1); continue; }
    // One 64x128 window tile per 12 m x 12 m, like the city facades: a box segment stretched the single tile over
    // its whole 20-30 m face, so the window rows smeared into horizontal bands instead of reading as windows.
    const seg = box(ww, h + 0.2, dd), uv = seg.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * (ww / 12), uv.getY(k) * ((h + 0.2) / 24));
    add('gC', seg, x, yy, z);
  }
  // aperture through the z faces: an inverted trapezoid, wide under the lintel and narrow at the sill.
  // Two legs whose inner faces slope outward going up (one box each, vertices moved).
  const hb = w(ga) / 2 * 0.22, ht = w(gb) / 2 * 0.72, dd = (d(ga) + d(gb)) / 2, gh = (gb - ga) * H;
  for (const sd of [-1, 1]) {
    const g = box(1, 1, dd), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) + 0.5, outer = p.getX(i) * sd > 0;
      const r = outer ? w(ga + (gb - ga) * t) / 2 : hb + (ht - hb) * t;
      p.setXYZ(i, sd * r, (t - 0.5) * (gh + 0.2), p.getZ(i));
    }
    g.computeVertexNormals();
    add('gC', g, x, Y + (ga + gb) / 2 * H, z);
  }
  add('crown', box(W1 + 3, 4, D1 * 0.7), x, Y + H + 2, z);
  // colliders follow the taper, band by band: one box of the shaft's full width was ~40 m too wide at the crown,
  // so you hit empty air beside the tower (and the jet did, at altitude)
  const NS = 10;
  for (let i = 0; i < NS; i++) {
    const t0 = i / NS, t1 = (i + 1) / NS;
    if (t0 >= cut0 && t1 <= cut1) continue; // the see-through opening
    // above the sill only the two legs beside the opening are solid; below it the section is whole
    const upper = t0 >= cut0;
    const hw = upper ? w(t1) / 2 + 0.4 : w((t0 + t1) / 2) / 2 + 0.6;
    const hd = d((t0 + t1) / 2) / 2 + 0.6;
    const inner = upper ? Math.max(1.5, w(t0) / 2 * 0.2) : -1; // the legs' inner edge at the sill
    if (upper) {
      for (const sd of [-1, 1]) addBox(x + sd * inner, x + sd * hw, z - hd, z + hd, Y + t1 * H, Y + t0 * H - 0.5);
    } else addBox(x - hw, x + hw, z - hd, z + hd, Y + t1 * H, Y + t0 * H - 0.5);
  }
  const hwT = W1 / 2 + 1.5, hdT = D1 / 2 + 1;
  addBox(x - hwT, x + hwT, z - hdT, z + hdT, Y + H + 4, Y + H - 0.5); // the crown slab
  beacons.push(new THREE.Vector3(x, Y + H + 6, z));
  bld('plaza').top(x, z, 70, 70, Y + 0.02);
  bld('stone').walls(x, z, 70, 70, Y, 8, [16, 14]); addBox(x - 35, x + 35, z - 35, z + 35, Y + 8);
}

// ---- pagoda tower: diminishing setbacks, metal fins, spire
function pagoda(x, z, H) {
  let y = Y, w = 40;
  const steps = 13;
  for (let k = 0; k < steps; k++) {
    const h = (H * 0.8) * (k < 6 ? 1 : 0.72) / (6 + 7 * 0.72);
    // one 64x128 window tile per 12 m, like the other towers: the default box UV stretched a whole tile over a 40 m
    // wide tier (~13 floors of windows in one band), which read as a flat tan slab instead of a glass facade.
    const tier = box(w, h, w); { const uv = tier.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 12), uv.getY(i) * (h / 24)); }
    add('gB', tier, x, y + h / 2, z);
    add('alum', box(w + 3.2, 1.1, w + 3.2), x, y + h, z);
    // each setback gets its own collider; one box at the base width left an invisible skirt for the top 6 tiers
    addBox(x - w / 2 - 0.4, x + w / 2 + 0.4, z - w / 2 - 0.4, z + w / 2 + 0.4, y + h, y - 0.5);
    for (const s of [-1, 1]) {
      add('steel', box(0.5, h * 0.92, w * 0.16), x + s * (w / 2 + 0.4), y + h * 0.5, z);
      add('steel', box(w * 0.16, h * 0.92, 0.5), x, y + h * 0.5, z + s * (w / 2 + 0.4));
    }
    y += h; w *= k < 6 ? 0.97 : 0.9;
  }
  add('steel', new THREE.ConeGeometry(w * 0.85, 26, 4), x, y + 13, z);
  add('steel', cyl(0.35, 0.9, 34, 6), x, y + 40, z);
  addCircle(x, z, w * 0.5 + 1, y + 60, y - 0.5); beacons.push(new THREE.Vector3(x, y + 58, z)); // the spire and the top tier
  bld('plaza').top(x, z, 64, 64, Y + 0.02);
  bld('stone').walls(x, z, 64, 64, Y, 5, [16, 14]); addBox(x - 32, x + 32, z - 32, z + 32, Y + 5);
}

function slab(style, x, z, w, d, h) {
  bld(style).walls(x, z, w, d, Y, h, [16, 14]); bld('roof').top(x, z, w, d, Y + h);
  addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, Y + h);
}
function tower2(style, x, z, w, d, h, podH) {
  slab(style === 'glass' ? 'office' : 'stone', x, z, w, d, podH);
  const tw = w * 0.62, td = d * 0.62;
  bld(style).walls(x, z, tw, td, Y + podH, h - podH, [16, 14]);
  bld('roof').top(x, z, tw, td, Y + h);
  addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, Y + h);
}
function podium(x, z, w, d, h) { slab('stone', x, z, w, d, h); }
function trees(b, n, s = 1) {
  let i = 0;
  for (let k = 0; k < n * 4 && i < n; k++) {
    const x = b.x0 + 4 + hash(b.cx, b.cz, k) * (b.w - 8);
    const z = b.z0 + 4 + hash(b.cz, b.cx, k + 3) * (b.d - 8);
    if (onRoad(x, z)) continue;
    instances.tree.push([x, z, s * (0.8 + hash(k, b.cx, 1) * 0.6)]); i++;
  }
}
function hash(a, b, c) { let n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return n - Math.floor(n); }

const LEDS = [];
function screen(x, z, y, w, h, rot, key) {
  const m = new THREE.Mesh(box(w, h, 0.4), mats[key]);
  m.position.set(x, y, z); m.rotation.y = rot; m.userData.led = key;
  LEDS.push(m); return m;
}

function parkBlock(b) {
  bld('grass').top(b.cx, b.cz, b.w - 6, b.d - 6, Y + 0.03);
  const lake = new THREE.Mesh(new THREE.CircleGeometry(16, 40), mats.water);
  lake.rotation.x = -Math.PI / 2; lake.position.set(b.cx + 6, Y + 0.12, b.cz - 4);
  bld('path').box(b.cx, b.cz, 3.2, b.d - 10, Y + 0.05, 0.06);
  bld('path').box(b.cx, b.cz, b.w - 10, 3.2, Y + 0.05, 0.06);
  addCircle(b.cx + 6, b.cz - 4, 16, 0.3);
  trees(b, 26, 1.1);
  return lake;
}

const LAKES = [];
function preCity() {
  initMats();
  const plain = (fn) => (b) => { bld('plaza').top(b.cx, b.cz, b.w - 4, b.d - 4, Y + 0.01); fn(b); };
  BLOCK_OVERRIDE.set('265,-275', plain((b) => twist(265, -275, 420)));
  BLOCK_OVERRIDE.set('375,-165', plain((b) => opener(375, -165, 330)));
  BLOCK_OVERRIDE.set('265,-165', plain((b) => pagoda(265, -165, 280)));
  // twins sharing a podium
  BLOCK_OVERRIDE.set('155,-275', plain(() => {
    podium(155, -275, 74, 60, 12);
    tower2('glass', 138, -275, 30, 44, 168, 12); tower2('glass2', 172, -275, 30, 44, 150, 12);
  }));
  // blue curtain wall
  BLOCK_OVERRIDE.set('375,-275', plain(() => { podium(375, -275, 70, 70, 10); tower2('glass', 375, -275, 52, 40, 210, 10); }));
  // riverside ring of tall towers, facing the Bund
  BLOCK_OVERRIDE.set('155,-385', plain(() => {
    podium(155, -385, 78, 50, 9);
    tower2('glass2', 132, -392, 26, 34, 176, 9); tower2('glass', 178, -392, 26, 34, 198, 9);
    slab('office', 155, -360, 60, 18, 34);
  }));
  BLOCK_OVERRIDE.set('265,-385', plain(() => { tower2('glass', 265, -392, 46, 40, 188, 11); slab('office', 265, -352, 50, 22, 28); }));
  BLOCK_OVERRIDE.set('375,-385', plain(() => { tower2('glass2', 375, -390, 44, 42, 160, 10); slab('stone', 375, -351.5, 56, 20, 22); }));
  // central green park with a lake
  BLOCK_OVERRIDE.set('265,-55', (b) => { LAKES.push(parkBlock(b)); });
  // mid-rise blocks filling the rest
  BLOCK_OVERRIDE.set('155,-55', plain(() => { tower2('office', 140, -70, 40, 36, 96, 8); slab('stone', 176, -40, 30, 40, 40); trees({ x0: 120, x1: 200, z0: -90, z1: -20, cx: 155, cz: -55, w: 80, d: 70 }, 6); }));
  BLOCK_OVERRIDE.set('375,-55', plain(() => { tower2('glass2', 375, -70, 42, 36, 120, 9); slab('office', 375, -34, 56, 22, 30); }));
}
function flush(scene) {
  for (const k of Object.keys(G_)) {
    let merged = null;
    for (const g of G_[k]) merged = merged ? merge(merged, g) : g;
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mats[k]); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }
}
function merge(a, b) {
  const n = a.attributes.position.count;
  const pos = new Float32Array((n + b.attributes.position.count) * 3);
  pos.set(a.attributes.position.array); pos.set(b.attributes.position.array, n * 3);
  const uv = new Float32Array((n + b.attributes.position.count) * 2);
  const au = a.getAttribute('uv'), bu = b.getAttribute('uv');
  if (au) uv.set(au.array); if (bu) uv.set(bu.array, n * 2);
  const ia = a.getIndex() ? a.getIndex().array : seq(n), ib = b.getIndex() ? b.getIndex().array : seq(b.attributes.position.count);
  const idx = new Uint32Array(ia.length + ib.length); idx.set(ia); for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + n;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
  return g;
}
function seq(n) { const a = new Uint32Array(n); for (let i = 0; i < n; i++) a[i] = i; return a; }

const COLS = ['#ff3355', '#33e0ff', '#ffe14a', '#7d5cff', '#39e07a'];
// one tall canvas per screen, painted once; the animation only scrolls the texture offset (a uniform), no uploads
function paint(k, seed) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#07090e'; g.fillRect(0, 0, 64, 512);
  for (let i = 0; i < 16; i++) {
    const y = i * 32, col = COLS[(i + seed) % COLS.length];
    const grd = g.createLinearGradient(0, y, 64, y + 32); grd.addColorStop(0, col); grd.addColorStop(1, COLS[(i + seed + 2) % COLS.length]);
    g.fillStyle = grd; g.globalAlpha = 0.85;
    if ((i + seed) % 3 === 0) g.fillRect(4, y + 4, 56, 24);
    else for (let b = 0; b < 4; b++) g.fillRect(4 + b * 15, y + 6 + ((b * 7 + i) % 9), 11, 14);
  }
  g.globalAlpha = 1; g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif';
  for (const [y, t] of [[100, '海城'], [260, '欢迎'], [420, '陆家嘴']]) g.fillText(t, 4, y);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1, 0.25);
  mats[k].map = tex; mats[k].emissiveMap = tex; mats[k].needsUpdate = true;
}
let tm = 0;
function update(dt) {
  tm += dt;
  const a = mats.ledA; if (!a || !a.map) return;
  a.map.offset.y = (tm * 0.05) % 1;                       // slow scroll
  mats.ledB.map.offset.y = Math.floor(tm / 4) * 0.25 % 1;  // flips a page every 4 s
  mats.ledC.map.offset.y = (-tm * 0.08) % 1;
}

function build(scene) {
  flush(scene);
  for (const l of LAKES) scene.add(l);
  // west faces (toward the Bund) of the twins, the riverside tower and the mid-rise by the TV tower
  scene.add(screen(128.4, -275, 110, 14, 40, -Math.PI / 2, 'ledA'));
  scene.add(screen(123.8, -392, 120, 12, 34, -Math.PI / 2, 'ledB'));
  scene.add(screen(127.4, -70, 60, 16, 30, -Math.PI / 2, 'ledC'));
  paint('ledA', 0); paint('ledB', 1); paint('ledC', 3);
}

export const plugin = { name: 'skyline2', preCity, build, update };
