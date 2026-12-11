// City layout, colliders, ground height, roads and generic buildings
import * as THREE from 'three';
import { G, rand, rr, rpick, srand, seedNow } from './state.js';
import * as T from './textures.js';

export const ROAD_HALF = 11, WALK = 5, CURB = 0.15;
export const XR = [-760, -650, -540, -430, -320, -210, -100, 100, 210, 320, 430, 540, 650, 760];
export const ZR = []; for (let k = 0; k < 15; k++) ZR.push(-770 + 110 * k);
export const BRIDGES = [-550, 330];
export const RIVER = 70, WATER_Y = -3, WORLD = 800;
export const PED_STREET = -110; // Nanjing Rd pedestrian section
export const isPedEdge = (z, x0, x1) => z === PED_STREET && x0 >= -430 && x1 <= -100;

// ---------------------------------------------------------------- geometry builder
export class Builder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.i = []; }
  quad(a, b, c, d, n, u0, v0, u1, v1) { // a=bottom-left b=bottom-right c=top-right d=top-left (CCW seen from front)
    const s = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) this.n.push(...n);
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
  tri(a, b, c, n, uvs) {
    const s = this.p.length / 3;
    this.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) this.n.push(...n);
    this.uv.push(...uvs);
    this.i.push(s, s + 1, s + 2);
  }
  // walls of an axis aligned box; tile = [uMeters, vMeters]
  walls(cx, cz, w, d, y0, h, tile = [16, 14], off = [0, 0]) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    const [tu, tv] = tile, [ou, ov] = off, v0 = ov + y0 / tv, v1 = ov + y1 / tv;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], ou, v0, ou + w / tu, v1);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], ou + 0.5, v0, ou + 0.5 + w / tu, v1);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], ou + 0.25, v0, ou + 0.25 + d / tu, v1);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], ou + 0.75, v0, ou + 0.75 + d / tu, v1);
  }
  top(cx, cz, w, d, y, tile = 10) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], x0 / tile, -z1 / tile, x1 / tile, -z0 / tile);
  }
  box(cx, cz, w, d, y0, h, tile, off) { this.walls(cx, cz, w, d, y0, h, tile, off); this.top(cx, cz, w, d, y0 + h, tile ? tile[0] : 10); }
  // gable roof prism along x (ridge along x) or z
  gable(cx, cz, w, d, y0, rh, alongX = true) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + rh;
    if (alongX) {
      const nz = new THREE.Vector3(0, d / 2, rh).normalize();
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, cz], [x0, y1, cz], [0, nz.y, nz.z], 0, 0, w / 4, d / 8);
      this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, cz], [x1, y1, cz], [0, nz.y, -nz.z], 0, 0, w / 4, d / 8);
      this.tri([x1, y0, z1], [x1, y0, z0], [x1, y1, cz], [1, 0, 0], [0, 0, 1, 0, 0.5, 0.5]);
      this.tri([x0, y0, z0], [x0, y0, z1], [x0, y1, cz], [-1, 0, 0], [0, 0, 1, 0, 0.5, 0.5]);
    } else {
      const nx = new THREE.Vector3(rh, w / 2, 0).normalize();
      this.quad([x1, y0, z1], [x1, y0, z0], [cx, y1, z0], [cx, y1, z1], [nx.x, nx.y, 0], 0, 0, d / 4, w / 8);
      this.quad([x0, y0, z0], [x0, y0, z1], [cx, y1, z1], [cx, y1, z0], [-nx.x, nx.y, 0], 0, 0, d / 4, w / 8);
      this.tri([x0, y0, z1], [x1, y0, z1], [cx, y1, z1], [0, 0, 1], [0, 0, 1, 0, 0.5, 0.5]);
      this.tri([x1, y0, z0], [x0, y0, z0], [cx, y1, z0], [0, 0, -1], [0, 0, 1, 0, 0.5, 0.5]);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
  get empty() { return this.p.length === 0; }
}

// ---------------------------------------------------------------- colliders
const CELL = 40, grid = new Map();
export const colliders = [];
const key = (cx, cz) => cx * 100003 + cz;
function cellsFor(c, fn) {
  const a = Math.floor(c.minX / CELL), b = Math.floor(c.maxX / CELL), d = Math.floor(c.minZ / CELL), e = Math.floor(c.maxZ / CELL);
  for (let i = a; i <= b; i++) for (let j = d; j <= e; j++) fn(key(i, j));
}
export function addBox(minX, maxX, minZ, maxZ, h = 200, y0 = -10) {
  const c = { type: 0, minX, maxX, minZ, maxZ, y0, h };
  if (DRY) return c;
  colliders.push(c);
  cellsFor(c, (k) => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(c); });
  return c;
}
export function addCircle(x, z, r, h = 200, y0 = -10) {
  const c = { type: 1, x, z, r, minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, y0, h };
  if (DRY) return c;
  colliders.push(c);
  cellsFor(c, (k) => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(c); });
  return c;
}
export function near(x, z) { return grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || []; }
// the highest collider top at or below maxY that covers (x, z): a rooftop to stand or land on (-Infinity if none)
export function roofAt(x, z, maxY) {
  let best = -Infinity;
  for (const c of near(x, z)) {
    if (c.h > maxY || c.h <= best) continue;
    if (c.type === 0 ? x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ : (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) best = c.h;
  }
  return best;
}

// low, small boxes (crates, barriers) near a point: things a crouching person can hide behind
export function lowCover(x, z, r) {
  const out = new Set();
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of grid.get(key(Math.floor(x / CELL) + i, Math.floor(z / CELL) + j)) || []) {
    if (c.type !== 0 || out.has(c)) continue;
    if (c.maxX - c.minX > 6 || c.maxZ - c.minZ > 6) continue;
    const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2, top = c.h - groundY(cx, cz);
    if (top < 1.18 || top > 1.4 || Math.hypot(cx - x, cz - z) > r) continue; // hides a crouch (head top 1.17 m), low enough to shoot over standing (gun at 1.45 m)
    out.add(c);
  }
  return [...out];
}

// push a circle out of colliders. returns normal of last contact or null
const _n = { x: 0, z: 0 };
export function collideCircle(p, r, y = 0) {
  let hit = null;
  const set = new Set([...near(p.x - r, p.z - r), ...near(p.x + r, p.z - r), ...near(p.x - r, p.z + r), ...near(p.x + r, p.z + r)]);
  for (const c of set) {
    if (y > c.h || y + 1.8 < c.y0) continue;
    if (c.type === 0) {
      const qx = Math.max(c.minX, Math.min(p.x, c.maxX)), qz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
      let dx = p.x - qx, dz = p.z - qz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 < 1e-8) { // centre inside box: push out along smallest axis
          const l = p.x - c.minX, rr_ = c.maxX - p.x, t = p.z - c.minZ, b = c.maxZ - p.z, m = Math.min(l, rr_, t, b);
          if (m === l) { p.x = c.minX - r; dx = -1; dz = 0; } else if (m === rr_) { p.x = c.maxX + r; dx = 1; dz = 0; }
          else if (m === t) { p.z = c.minZ - r; dx = 0; dz = -1; } else { p.z = c.maxZ + r; dx = 0; dz = 1; }
        } else {
          const d = Math.sqrt(d2); dx /= d; dz /= d;
          p.x = qx + dx * r; p.z = qz + dz * r;
        }
        _n.x = dx; _n.z = dz; hit = _n;
      }
    } else {
      let dx = p.x - c.x, dz = p.z - c.z; const d = Math.hypot(dx, dz), m = r + c.r;
      if (d < m && d > 1e-6) { dx /= d; dz /= d; p.x = c.x + dx * m; p.z = c.z + dz * m; _n.x = dx; _n.z = dz; hit = _n; }
    }
  }
  return hit;
}

// ray vs world colliders. returns distance or Infinity
// `out` (optional) receives the surface normal (nx, ny, nz) of the nearest hit
export function raycastWorld(o, d, maxD, out) {
  let best = maxD; const seen = new Set();
  const steps = Math.ceil(maxD / (CELL * 0.5));
  for (let s = 0; s <= steps; s++) {
    const t = Math.min(maxD, s * CELL * 0.5);
    if (t > best) break;
    const px = o.x + d.x * t, pz = o.z + d.z * t;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = grid.get(key(Math.floor(px / CELL) + i, Math.floor(pz / CELL) + j));
      if (!list) continue;
      for (const c of list) {
        if (seen.has(c)) continue; seen.add(c);
        const hit = c.type === 0 ? rayBox(o, d, c) : rayCyl(o, d, c);
        if (hit < best) {
          best = hit;
          if (out) {
            if (c.type === 1) { const hx = o.x + d.x * hit - c.x, hz = o.z + d.z * hit - c.z, l = Math.hypot(hx, hz) || 1; out.nx = hx / l; out.ny = 0; out.nz = hz / l; }
            else if (_ax < 0) { out.nx = -d.x; out.ny = -d.y; out.nz = -d.z; }
            else { out.nx = _ax === 0 ? _sg : 0; out.ny = _ax === 1 ? _sg : 0; out.nz = _ax === 2 ? _sg : 0; }
          }
        }
      }
    }
  }
  // ground
  if (d.y < -1e-4) { const tg = (groundY(o.x, o.z) - o.y) / d.y; if (tg > 0 && tg < best) { best = tg; if (out) { out.nx = 0; out.ny = 1; out.nz = 0; } } }
  return best;
}
// axis (0 x, 1 y, 2 z) and sign of the face the last rayBox call entered through (-1 when the ray starts inside)
let _ax = -1, _sg = 0;
function rayBox(o, d, c) {
  let tmin = 0, tmax = Infinity; _ax = -1;
  const ax = [[o.x, d.x, c.minX, c.maxX], [o.y, d.y, c.y0, c.h], [o.z, d.z, c.minZ, c.maxZ]];
  for (let i = 0; i < 3; i++) {
    const [oo, dd, lo, hi] = ax[i];
    if (Math.abs(dd) < 1e-9) { if (oo < lo || oo > hi) return Infinity; continue; }
    let t1 = (lo - oo) / dd, t2 = (hi - oo) / dd; if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) { tmin = t1; _ax = i; _sg = dd > 0 ? -1 : 1; }
    tmax = Math.min(tmax, t2); if (tmin > tmax) return Infinity;
  }
  return tmin;
}
function rayCyl(o, d, c) {
  const fx = o.x - c.x, fz = o.z - c.z, a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) return Infinity;
  const b = 2 * (fx * d.x + fz * d.z), cc = fx * fx + fz * fz - c.r * c.r, disc = b * b - 4 * a * cc;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return cc < 0 ? 0 : Infinity;
  const y = o.y + d.y * t; return y < c.h && y > c.y0 ? t : Infinity;
}

// ---------------------------------------------------------------- ground / areas
export function bridgeAt(z) { for (const b of BRIDGES) if (Math.abs(z - b) < ROAD_HALF) return b; return null; }
export const hump = (x) => (Math.abs(x) < 90 ? 6 * (1 - (x / 90) ** 2) : 0);
export function groundY(x, z) {
  if (Math.abs(x) < RIVER) return bridgeAt(z) !== null ? hump(x) : WATER_Y;
  if (bridgeAt(z) !== null && Math.abs(x) < 90) return hump(x);
  return onRoad(x, z) ? 0 : CURB;
}
export function onRoad(x, z) {
  for (const r of XR) if (Math.abs(x - r) < ROAD_HALF) return true;
  if (Math.abs(x) > 100 - ROAD_HALF || bridgeAt(z) !== null) for (const r of ZR) if (Math.abs(z - r) < ROAD_HALF) return !(r === PED_STREET && x > -430 && x < -100);
  return false;
}
export function areaName(x, z) {
  if (Math.abs(x) < RIVER) return '黄浦江';
  if (x < 0) {
    if (x > -100) return '外滩滨江';
    if (x > -210 && z > -440 && z < 0) return '外滩';
    if (z > -220 && z < 0 && x > -430) return '南京路步行街';
    if (z > -220 && z < 0 && x > -540) return '人民广场';
    if (z >= 0 && z < 110 && x > -430) return '新天地';
    if (z >= 110 && z < 440 && x > -430) return '老城厢';
    if (z < -440 && x > -430) return '虹口';
    if (x < -430 && z < 110) return '静安';
    return '徐汇';
  }
  if (x < 100) return '浦东滨江';
  if (x < 430 && z > -440 && z < 0) return '陆家嘴';
  if (x > 540 && z > 440) return '外高桥码头';
  if (x > 540 && x < 650 && z > -110 && z < 0) return '世纪公园';
  if (x < 430 && z > 330) return '世博园';
  if (z < -440) return '浦东新区';
  return '张江';
}
export function district(cx, cz) {
  if (cx < 0) {
    if (cx > -210 && cz > -440 && cz < 0) return 'bund';
    if (cx > -540 && cx < -430 && cz > -110 && cz < 0) return 'square';
    if (cx > -430 && cz > -220 && cz < 0) return 'nanjing';
    if (cx > -430 && cz > 0 && cz < 110) return 'shikumen';
    if (cx > -430 && cz > 110 && cz < 440) return 'oldtown';
    if (cx > -430 && cz > 440) return 'shikumen';
    if (cx > -430 && cz < -440) return 'hongkou';
    if (cx > -430) return 'commercial';
    if (cz < -440) return 'resi';
    if (cz < 110) return 'jingan';
    return 'resi';
  }
  if (cx < 430 && cz > -440 && cz < 0) return 'lujiazui';
  if (cx > 540 && cz > 440) return 'docks';
  if (cx > 540 && cx < 650 && cz > -110 && cz < 0) return 'park';
  if (cx < 430 && cz > 330) return 'expo';
  if (cx < 650 && cz > -440 && cz < 110) return 'cbd';
  return 'resi';
}

// ---------------------------------------------------------------- blocks list
export const blocks = [];
for (let i = 0; i < XR.length - 1; i++) {
  if (XR[i] === -100) continue;
  for (let j = 0; j < ZR.length - 1; j++) {
    const x0 = XR[i] + ROAD_HALF, x1 = XR[i + 1] - ROAD_HALF, z0 = ZR[j] + ROAD_HALF, z1 = ZR[j + 1] - ROAD_HALF;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    blocks.push({ x0, x1, z0, z1, cx, cz, w: x1 - x0, d: z1 - z0, dist: district(cx, cz) });
  }
}
export const blockAt = (x, z) => blocks.find((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);

// ---------------------------------------------------------------- materials
export const M = {};
function initMaterials() {
  for (const s of ['glass', 'glass2', 'office', 'resi', 'resi2', 'stone', 'brick', 'metal']) {
    const t = T.facade(s);
    const glass = s.startsWith('glass');
    // A glass facade reads as the window grid only while the reflection stays quieter than the texture. At metalness
    // 0.7 / roughness 0.12 the sky reflection covered the mullions and every tower came out as one flat blue slab.
    M[s] = new THREE.MeshStandardMaterial({
      map: t.map, emissiveMap: t.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0,
      roughness: glass ? 0.26 : 0.8, metalness: glass ? 0.4 : 0.05, envMapIntensity: glass ? 0.7 : 0.6,
    });
    M[s].userData.nightGlow = s === 'stone' ? 1.6 : 1.1;
  }
  M.roof = new THREE.MeshStandardMaterial({ map: T.pavingTex('#7d7b76', 'rgba(0,0,0,0.15)', 64), roughness: 0.95 });
  M.tile = new THREE.MeshStandardMaterial({ map: tileRoofTex(), roughness: 0.85, side: THREE.DoubleSide });
  M.road = new THREE.MeshStandardMaterial({ map: T.roadTex(), roughness: 0.92 });
  M.junction = new THREE.MeshStandardMaterial({ map: T.junctionTex(), roughness: 0.92 });
  M.walk = new THREE.MeshStandardMaterial({ map: T.pavingTex('#a3a097', 'rgba(60,55,50,0.25)', 32), roughness: 0.9 });
  M.plaza = new THREE.MeshStandardMaterial({ map: T.pavingTex('#b9ad98', 'rgba(90,70,50,0.25)', 21), roughness: 0.85 });
  M.grass = new THREE.MeshStandardMaterial({ map: grassTex(), roughness: 1 });
  M.ground = new THREE.MeshStandardMaterial({ color: 0x4a4b4d, roughness: 1 });
  M.curb = new THREE.MeshStandardMaterial({ color: 0x8d8a83, roughness: 0.9 });
  M.dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7, metalness: 0.4 });
  M.white = new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.6 });
  M.redWood = new THREE.MeshStandardMaterial({ color: 0x8e2418, roughness: 0.6 });
  M.rail = new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.4, metalness: 0.8 });
}
function tileRoofTex() {
  const c = T.canvas(128, 128), g = c.getContext('2d');
  g.fillStyle = '#3b3e42'; g.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 8) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, 0, 2, 128); g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x + 3, 0, 2, 128); }
  for (let y = 0; y < 128; y += 6) { g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(0, y, 128, 1); }
  return T.makeTex(c);
}
function grassTex() {
  const c = T.canvas(128, 128), g = c.getContext('2d');
  g.fillStyle = '#4f6b35'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4000; i++) { g.fillStyle = `hsla(${80 + Math.random() * 30},45%,${22 + Math.random() * 22}%,0.6)`; g.fillRect(Math.random() * 128, Math.random() * 128, 1, 2); }
  return T.makeTex(c);
}

// ---------------------------------------------------------------- build city
const B = {}; // material key -> Builder
export const bld = (k) => DRY || B[k] || (B[k] = new Builder());
export const instances = { tree: [], lamp: [], light: [], bench: [] };
export const signs = [];
export const parks = [];

// every flat roof the generator makes: { cx, cz, w, d, y, style } (for rooftop props added later, without rand())
export const roofs = [];
export function building(style, cx, cz, w, d, h, opts = {}) {
  const y0 = opts.y0 ?? CURB;
  if (!opts.noRoof) roofs.push({ cx, cz, w, d, y: y0 + h, style, h });
  const off = [((rand() * 4) | 0) * 0.25, ((rand() * 4) | 0) * 0.25];
  bld(style).walls(cx, cz, w, d, y0, h, [16, 14], off);
  if (!opts.noRoof) {
    bld('roof').top(cx, cz, w, d, y0 + h);
    if (h > 20 && !opts.plain) roofStuff(cx, cz, w, d, y0 + h);
  }
  if (!opts.noCollide) addBox(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, y0 + h);
}
function roofStuff(cx, cz, w, d, y) {
  const n = 1 + ((rand() * 3) | 0);
  for (let i = 0; i < n; i++) {
    const s = rr(2, Math.min(7, w / 3));
    bld('roof').box(cx + rr(-w / 3, w / 3), cz + rr(-d / 3, d / 3), s, s * rr(0.6, 1.4), y, rr(1.2, 3.5));
  }
  if (rand() < 0.15) bld('roof').walls(cx, cz, w, d, y, 1.1, [16, 14]); // parapet
}
// tower with podium & setbacks
export function tower(cx, cz, w, d, h, style) {
  const podH = rr(8, 16);
  building(rpick(['office', 'stone', 'glass2']), cx, cz, w, d, podH);
  let tw = w * rr(0.55, 0.75), td = d * rr(0.55, 0.75), y = CURB + podH, rem = h - podH;
  const tiers = h > 120 ? 3 : h > 60 ? 2 : 1;
  for (let t = 0; t < tiers; t++) {
    const th = t === tiers - 1 ? rem : rem * rr(0.5, 0.7);
    bld(style).walls(cx, cz, tw, td, y, th, [16, 14], [((rand() * 4) | 0) * 0.25, 0]);
    y += th; rem -= th;
    bld('roof').top(cx, cz, tw, td, y);
    if (t === tiers - 1) roofs.push({ cx, cz, w: tw, d: td, y, style, h: y - CURB, tower: true });
    if (t < tiers - 1) { tw *= rr(0.75, 0.9); td *= rr(0.75, 0.9); }
  }
  if (rand() < 0.5) { bld('roof').box(cx, cz, 1, 1, y, rr(8, 25)); }
  else if (rand() < 0.5) bld('roof').box(cx, cz, tw * 0.6, td * 0.6, y, 4);
  addBox(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, h);
}

export function parcels(b, nx, nz, gap, fn) {
  const pw = (b.w - gap * (nx + 1)) / nx, pd = (b.d - gap * (nz + 1)) / nz;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    fn(b.x0 + gap + pw / 2 + i * (pw + gap), b.z0 + gap + pd / 2 + j * (pd + gap), pw, pd, i, j);
  }
}

export const RESERVED = new Set(['155,-165', '265,-165', '265,-275', '375,-165', '-485,-55', '155,385', '-155,275', '-265,-605', '-265,385']);
export const ARENAS = ['-265,-605', '-265,385'];
// feature modules can take over whole blocks: BLOCK_OVERRIDE.set('cx,cz', (b, lot) => {...}) in their preCity hook.
// The callback builds with bld()/building()/addBox() like the generator does; the block's own content is skipped.
// It may use building(), tower(), rr() etc.: the original block is dry-run for its random draws and the seed is restored afterwards, so every other block stays identical.
export const BLOCK_OVERRIDE = new Map();
// runs the generator for its random draws only: geometry goes to a throwaway builder, colliders and lists are rolled back
let DRY = null;
function dryRun(fn) {
  const lists = [roofs, instances.tree, instances.lamp, instances.light, instances.bench, signs, parks, containers], lens = lists.map((l) => l.length);
  DRY = new Builder(); try { fn(); } finally { DRY = null; lists.forEach((l, i) => { l.length = lens[i]; }); }
}
function fillBlock(b) {
  const ov = BLOCK_OVERRIDE.get(`${Math.round(b.cx)},${Math.round(b.cz)}`);
  if (ov) { dryRun(() => fillBlock0(b)); const s0 = seedNow(); try { ov(b, { x0: b.x0 + 5, x1: b.x1 - 5, z0: b.z0 + 5, z1: b.z1 - 5, w: b.w - 10, d: b.d - 10, cx: b.cx, cz: b.cz }); } finally { srand(s0); } return; } // the override may use building(), rr() etc.
  fillBlock0(b);
}
function fillBlock0(b) {
  const inset = 5;
  const lot = { x0: b.x0 + inset, x1: b.x1 - inset, z0: b.z0 + inset, z1: b.z1 - inset };
  lot.w = lot.x1 - lot.x0; lot.d = lot.z1 - lot.z0; lot.cx = b.cx; lot.cz = b.cz;
  const bk = `${Math.round(b.cx)},${Math.round(b.cz)}`;
  if (RESERVED.has(bk) && b.dist !== 'square') {
    bld('plaza').top(b.cx, b.cz, b.w - 10, b.d - 10, CURB + 0.01);
    if (ARENAS.includes(bk)) arena(lot);
    return;
  }
  switch (b.dist) {
    case 'jingan': case 'cbd': {
      const n = rand() < 0.5 ? 1 : 2;
      if (n === 1) tower(lot.cx, lot.cz, lot.w * 0.8, lot.d * 0.8, rr(70, 170), rpick(['glass', 'glass2', 'office']));
      else parcels(lot, 2, 1, 4, (x, z, w, d) => tower(x, z, w, d * 0.8, rr(45, 120), rpick(['glass', 'glass2', 'office'])));
      break;
    }
    case 'lujiazui':
      parcels(lot, 2, 2, 6, (x, z, w, d) => (rand() < 0.75 ? tower(x, z, w, d, rr(90, 210), rpick(['glass', 'glass', 'glass2'])) : building('office', x, z, w, d, rr(20, 40))));
      break;
    case 'commercial': case 'hongkou':
      parcels(lot, 3, 2, 3, (x, z, w, d) => building(rpick(b.dist === 'hongkou' ? ['brick', 'stone', 'resi2', 'office'] : ['office', 'stone', 'glass2', 'brick']), x, z, w, d, rr(14, b.dist === 'hongkou' ? 40 : 70)));
      break;
    case 'resi': case 'expo': {
      if (b.dist === 'expo' && rand() < 0.4) { parcels(lot, 2, 2, 8, (x, z, w, d) => building(rpick(['glass2', 'metal', 'office']), x, z, w, d, rr(10, 24))); break; }
      const style = rpick(['resi', 'resi2']);
      const slabs = 3;
      for (let k = 0; k < slabs; k++) {
        const z = lot.z0 + (k + 0.5) * (lot.d / slabs);
        building(style, lot.cx + rr(-4, 4), z, lot.w * rr(0.6, 0.85), 13, rr(36, 95));
      }
      bld('grass').top(lot.cx, lot.cz, lot.w, lot.d, CURB + 0.02);
      for (let k = 0; k < 8; k++) instances.tree.push([lot.x0 + rand() * lot.w, lot.z0 + rand() * lot.d, rr(0.8, 1.2)]);
      break;
    }
    case 'shikumen': shikumen(lot); break;
    case 'oldtown': oldtown(b, lot); break;
    case 'nanjing': nanjing(b, lot); break;
    case 'bund': bund(b, lot); break;
    case 'square': case 'park': park(b, lot); break;
    case 'docks': docks(lot); break;
  }
}

function arena(lot) {
  // abandoned yard: warehouse shells along two sides + crates/barriers for cover
  building('metal', lot.x0 + 10, lot.cz, 16, lot.d * 0.7, 9);
  building('brick', lot.x0 + 18 + lot.w * 0.15, lot.z0 + 7, lot.w * 0.3, 10, 7);
  for (let k = 0; k < 14; k++) {
    const x = lot.cx + rr(-lot.w * 0.3, lot.w * 0.4), z = lot.cz + rr(-lot.d * 0.25, lot.d * 0.4), s = rr(1.2, 2.2), d = s * rr(1, 2.5), h0 = rr(1.1, 2), h = k % 2 ? h0 : 1.2 + (h0 - 1.1) * 0.15; // every other crate is a chest-high barrier (1.2-1.34 m) for cover
    bld(rand() < 0.5 ? 'metal' : 'brick').box(x, z, s, d, CURB, h, [4, 4]);
    addBox(x - s / 2, x + s / 2, z - d / 2, z + d / 2, CURB + h);
  }
}
function shikumen(lot) {
  const rows = 6, rd = (lot.d - 4) / rows;
  for (let r = 0; r < rows; r++) {
    const z = lot.z0 + 2 + rd * (r + 0.5), d = rd - 4, h = rr(7, 10);
    for (const half of [-1, 1]) {
      const w = lot.w / 2 - 4, x = lot.cx + half * (w / 2 + 2);
      bld('brick').walls(x, z, w, d, CURB, h, [16, 14]);
      bld('tile').gable(x, z, w + 0.6, d + 1.2, CURB + h, 2.6, true);
      addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h + 2.6);
    }
  }
  bld('plaza').top(lot.cx, lot.cz, lot.w, lot.d, CURB + 0.01);
}

function oldtown(b, lot) {
  bld('plaza').top(lot.cx, lot.cz, lot.w, lot.d, CURB + 0.01);
  parcels(lot, 3, 3, 6, (x, z, w, d) => {
    const h = rr(5, 9);
    bld(rand() < 0.5 ? 'stone' : 'brick').walls(x, z, w, d, CURB, h, [16, 14]);
    upturnedRoof(x, z, w + 2, d + 2, CURB + h, rr(3, 4.5));
    if (rand() < 0.3) { upturnedRoof(x, z, w * 0.6, d * 0.6, CURB + h + 3.5, 2.5); }
    addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h + 4);
    if (rand() < 0.6) signs.push({ text: rpick(['茶', '酒', '面馆', '点心', '小笼包', '绸缎', '药铺', '古玩']), x, z: z + d / 2 + 0.3, y: CURB + h * 0.6, rot: 0, color: rpick(['#ff4a3d', '#ffb02e']), vertical: true, h: 4 });
  });
}
// hip roof with flared corners (Chinese style)
export function upturnedRoof(cx, cz, w, d, y, h, mat = 'tile') {
  const b = bld(mat), lift = h * 0.35, ox = w / 2, oz = d / 2, rx = w * 0.18, rz = d * 0.18;
  const c = [[-ox, -oz], [ox, -oz], [ox, oz], [-ox, oz]].map(([x, z]) => [cx + x * 1.12, y + lift, cz + z * 1.12]);
  const e = [[-ox, -oz], [ox, -oz], [ox, oz], [-ox, oz]].map(([x, z]) => [cx + x, y, cz + z]);
  const mid = (a, bb) => [(a[0] + bb[0]) / 2, y, (a[2] + bb[2]) / 2];
  const r1 = [cx - (w / 2 - rx), y + h, cz], r2 = [cx + (w / 2 - rx), y + h, cz];
  const ridge = w >= d ? [r1, r2] : [[cx, y + h, cz - (d / 2 - rz)], [cx, y + h, cz + (d / 2 - rz)]];
  const up = [0, 1, 0];
  // each side: corner-mid-corner fan to ridge
  const sides = [[c[3], mid(e[3], e[2]), c[2]], [c[1], mid(e[1], e[0]), c[0]], [c[2], mid(e[2], e[1]), c[1]], [c[0], mid(e[0], e[3]), c[3]]];
  const ridgeFor = (i) => (w >= d ? (i === 0 || i === 1 ? (i === 0 ? [ridge[0], ridge[1]] : [ridge[1], ridge[0]]) : i === 2 ? [ridge[1], ridge[1]] : [ridge[0], ridge[0]])
    : (i === 2 ? [ridge[1], ridge[0]] : i === 3 ? [ridge[0], ridge[1]] : i === 0 ? [ridge[1], ridge[1]] : [ridge[0], ridge[0]]));
  sides.forEach((s, i) => {
    const [ra, rb] = ridgeFor(i);
    b.tri(s[0], s[1], ra, up, [0, 0, 0.5, 0, 0, 1]);
    b.tri(s[1], rb, ra, up, [0.5, 0, 1, 1, 0, 1]);
    b.tri(s[1], s[2], rb, up, [0.5, 0, 1, 0, 1, 1]);
  });
}

function nanjing(b, lot) {
  bld('plaza').top(lot.cx, lot.cz, lot.w, lot.d, CURB + 0.01);
  parcels(lot, 3, 2, 2, (x, z, w, d, i, j) => {
    const h = rr(16, 48), style = rpick(['stone', 'office', 'glass2', 'stone']);
    building(style, x, z, w, d, h);
    // signs face the street that is closer
    const faceZ = j === 0 ? z - d / 2 - 0.4 : z + d / 2 + 0.4, rot = j === 0 ? Math.PI : 0;
    const txt = rpick(['第一百货', '老凤祥', '海城宾馆', '永安', '酒家', '银楼', '书店', '药房', '茶庄', '大世界', '新世界', '照相馆', '电影院', '饭店', '钟表行', '百货']);
    signs.push({ text: txt, x: x + rr(-w / 4, w / 4), z: faceZ, y: CURB + rr(8, Math.min(h - 6, 20)), rot, color: rpick(['#ff2d55', '#ffcc00', '#00e5ff', '#ff6a00', '#7cff4f', '#ff4fd8']), vertical: true, h: rr(7, 12) });
    if (rand() < 0.5) signs.push({ text: rpick(['购物中心', '美食城', '名品店', '金店', '书城']), x, z: faceZ, y: CURB + 5, rot, color: rpick(['#ff2d55', '#00e5ff', '#ffd000']), vertical: false, h: 2.6 });
  });
}

function bund(b, lot) {
  // Row of grand stone buildings; landmarks.js adds the special ones
  bld('plaza').top(lot.cx, lot.cz, lot.w, lot.d, CURB + 0.01);
  const special = Math.abs(b.cz + 275) < 1 || Math.abs(b.cz + 165) < 1;
  parcels(lot, 2, 2, 4, (x, z, w, d, i) => {
    if (special && i === 1) return;
    const h = rr(20, 34);
    building('stone', x, z, w, d, h, { plain: true });
    bld('stone').walls(x, z, w * 0.8, d * 0.8, CURB + h, 4, [16, 14]); // attic storey
    bld('roof').top(x, z, w * 0.8, d * 0.8, CURB + h + 4);
  });
}

function park(b, lot) {
  bld('grass').top(lot.cx, lot.cz, lot.w + 8, lot.d + 8, CURB + 0.02);
  parks.push(b);
  const r = Math.min(lot.w, lot.d) * 0.22;
  bld('plaza').top(lot.cx, lot.cz, r * 2, r * 2, CURB + 0.04);
  for (let k = 0; k < 40; k++) {
    const x = lot.x0 + rand() * lot.w, z = lot.z0 + rand() * lot.d;
    if (Math.abs(x - lot.cx) < r + 2 && Math.abs(z - lot.cz) < r + 2) continue;
    instances.tree.push([x, z, rr(0.9, 1.5)]);
  }
}

function docks(lot) {
  bld('plaza').top(lot.cx, lot.cz, lot.w, lot.d, CURB + 0.01);
  building('metal', lot.cx - lot.w * 0.25, lot.cz, lot.w * 0.42, lot.d * 0.55, rr(10, 14));
  const cols = ['#b5342a', '#2f6fb0', '#e0a21f', '#2f8a4f', '#d9d4c8', '#7b3fa0'];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
    const stack = 1 + ((rand() * 3) | 0), x = lot.cx + 8 + i * 7, z = lot.z0 + 6 + j * 11;
    for (let s = 0; s < stack; s++) containers.push([x, CURB + s * 2.6, z, rpick(cols)]);
    addBox(x - 1.25, x + 1.25, z - 6, z + 6, CURB + stack * 2.6);
  }
}
export const containers = [];

// roads ---------------------------------------------------------------
function roads() {
  const r = bld('road'), j = bld('junction'), y = 0.02;
  const zMin = ZR[0], zMax = ZR[ZR.length - 1];
  for (const x of XR) {
    for (let k = 0; k < ZR.length - 1; k++) {
      const z0 = ZR[k] + ROAD_HALF, z1 = ZR[k + 1] - ROAD_HALF;
      r.quad([x - 11, y, z1], [x + 11, y, z1], [x + 11, y, z0], [x - 11, y, z0], [0, 1, 0], 0, 0, 1, (z1 - z0) / 24);
    }
    for (const z of ZR) j.quad([x - 11, y, z + 11], [x + 11, y, z + 11], [x + 11, y, z - 11], [x - 11, y, z - 11], [0, 1, 0], 0, 0, 1, 1);
  }
  for (const z of ZR) {
    for (let k = 0; k < XR.length - 1; k++) {
      const a = XR[k], b = XR[k + 1];
      if (a === -100 && !BRIDGES.includes(z)) continue;
      if (isPedEdge(z, a, b)) { bld('plaza').top((a + b) / 2, z, b - a - 22, 22, CURB); continue; }
      const x0 = a + ROAD_HALF, x1 = b - ROAD_HALF;
      if (a === -100) { bridgeDeck(z); continue; }
      r.quad([x1, y, z + 11], [x1, y, z - 11], [x0, y, z - 11], [x0, y, z + 11], [0, 1, 0], 0, 0, 1, (x1 - x0) / 24);
    }
  }
}
function bridgeDeck(z) {
  const r = bld('road'), seg = 36, x0 = -89, x1 = 89;
  for (let i = 0; i < seg; i++) {
    const a = x0 + (x1 - x0) * i / seg, b = x0 + (x1 - x0) * (i + 1) / seg, ya = hump(a) + 0.05, yb = hump(b) + 0.05;
    r.quad([b, yb, z + 11], [b, yb, z - 11], [a, ya, z - 11], [a, ya, z + 11], [0, 1, 0], 0, 0, 1, (b - a) / 24);
    bld('dark').quad([a, ya - 2, z + 11], [b, yb - 2, z + 11], [b, yb, z + 11], [a, ya, z + 11], [0, 0, 1], 0, 0, 1, 1);
    bld('dark').quad([b, yb - 2, z - 11], [a, ya - 2, z - 11], [a, ya, z - 11], [b, yb, z - 11], [0, 0, -1], 0, 0, 1, 1);
    bld('dark').quad([a, ya - 2, z - 11], [b, yb - 2, z - 11], [b, yb - 2, z + 11], [a, ya - 2, z + 11], [0, -1, 0], 0, 0, 1, 1);
    for (const s of [-1, 1]) bld('white').walls((a + b) / 2, z + s * 11.2, b - a + 0.1, 0.4, Math.min(ya, yb), 1.1 + Math.abs(ya - yb), [4, 4]);
  }
  for (const s of [-1, 1]) addBox(-89, 89, z + s * 11.2 - 0.3, z + s * 11.2 + 0.3, 9, -0.5); // starts above the water, so boats pass under
}

function sidewalks() {
  for (const b of blocks) {
    const x0 = b.x0, x1 = b.x1, z0 = b.z0, z1 = b.z1;
    bld('walk').top(b.cx, b.cz, b.w, b.d, CURB);
    bld('curb').walls(b.cx, b.cz, b.w, b.d, 0, CURB);
    // lamps + trees along the sidewalk
    const puxiTrees = b.cx < 0 && b.dist !== 'bund';
    for (let x = x0 + 8; x < x1 - 4; x += 16) {
      instances.lamp.push([x, z0 + 1, 0]); instances.lamp.push([x, z1 - 1, Math.PI]);
      if (puxiTrees && b.dist !== 'nanjing') { instances.tree.push([x + 8, z0 + 2.2, rr(0.9, 1.1)]); instances.tree.push([x + 8, z1 - 2.2, rr(0.9, 1.1)]); }
    }
    for (let z = z0 + 8; z < z1 - 4; z += 16) {
      instances.lamp.push([x0 + 1, z, -Math.PI / 2]); instances.lamp.push([x1 - 1, z, Math.PI / 2]);
      if (puxiTrees && b.dist !== 'nanjing') { instances.tree.push([x0 + 2.2, z + 8, rr(0.9, 1.1)]); instances.tree.push([x1 - 2.2, z + 8, rr(0.9, 1.1)]); }
    }
    fillBlock(b);
  }
  // promenades along the river (Bund & Pudong riverside)
  for (const side of [-1, 1]) {
    const segs = [[-800, BRIDGES[0] - 11], [BRIDGES[0] + 11, BRIDGES[1] - 11], [BRIDGES[1] + 11, 800]];
    for (const [a, b] of segs) {
      const cx = side * 79.5, cz = (a + b) / 2, d = b - a;
      bld(side < 0 ? 'plaza' : 'walk').top(cx, cz, 19, d, CURB);
      bld('curb').walls(cx, cz, 19, d, 0, CURB);
      bld('curb').walls(cx, cz, 19, d, WATER_Y, -WATER_Y);
      // railing
      bld('rail').walls(side * 70.4, cz, 0.3, d, CURB, 1.1);
      addBox(side * 70.4 - 0.4, side * 70.4 + 0.4, a, b, 2);
      for (let z = a + 6; z < b; z += 14) {
        instances.lamp.push([side * 72, z, side < 0 ? Math.PI / 2 : -Math.PI / 2]);
        if (side < 0) instances.bench.push([-75, z + 7, Math.PI / 2]);
        else instances.tree.push([83, z + 7, rr(0.9, 1.2)]);
      }
    }
  }
}

function boundary() {
  addBox(-1000, 1000, -1000, -800, 500); addBox(-1000, 1000, 800, 1000, 500);
  addBox(-1000, -800, -1000, 1000, 500); addBox(800, 1000, -1000, 1000, 500);
  // distant skyline ring (no collision)
  for (let k = 0; k < 260; k++) {
    const a = rand() * Math.PI * 2, r = rr(880, 1400), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) < 120) continue;
    const h = rr(20, r < 1000 ? 110 : 160), w = rr(20, 45);
    bld(rpick(['glass', 'office', 'resi', 'resi2'])).walls(x, z, w, w * rr(0.6, 1.2), 0, h, [16, 14]);
    bld('roof').top(x, z, w, w, h);
  }
}

export function buildCity(scene) {
  srand(8848);
  initMaterials();
  // land
  const land = new THREE.PlaneGeometry(1500, 3200); land.rotateX(-Math.PI / 2);
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(land, M.ground); m.position.set(side * (RIVER + 750), -0.01, 0); m.receiveShadow = true; scene.add(m);
  }
  roads(); sidewalks(); boundary();
}

// called after landmarks have added geometry
export function finalizeCity(scene) {
  for (const k in B) {
    if (B[k].empty) continue;
    const m = new THREE.Mesh(B[k].geometry(), M[k]);
    m.receiveShadow = true;
    m.castShadow = !['road', 'junction', 'walk', 'plaza', 'grass', 'curb'].includes(k);
    m.matrixAutoUpdate = false; m.updateMatrix();
    scene.add(m);
  }
}
