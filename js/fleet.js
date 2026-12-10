// Boats, helicopters and motorbikes waiting at fixed places: river docks, helipads and kerbside bike parking.
// When a spot's vehicle is wrecked, gone or left somewhere else, a fresh one appears there once the player is out of sight of it.
import * as THREE from 'three';
import { G } from './state.js';
import { Vehicle, TYPES } from './vehicles.js';
import { blocks, collideCircle, groundY, onRoad, CURB, RIVER, WATER_Y } from './world.js';

const DOCKS = [[-1, -300, '外滩码头'], [-1, 100, '十六铺码头'], [1, -200, '陆家嘴码头'], [1, 450, '东岸码头']];
const PADS = [[-485, -55, '人民广场直升机坪'], [595, -55, '世纪公园直升机坪'], [650, 600, '外高桥直升机坪']];
const BIKES = [[-306, -40], [-114, -250], [113, -190], [-140, 317], [-600, 100], [-300, -600], [430, 200], [300, 520]];
const SPOTS = [];
export const FLEET = SPOTS;

const free = (x, z, r, y = 0.5) => { const p = { x, z }; collideCircle(p, r, y); return Math.abs(p.x - x) < 1e-3 && Math.abs(p.z - z) < 1e-3; };

function labelTex(text, bg, w = 512, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = '#fff'; g.font = `bold ${Math.round(h * 0.42)}px "PingFang SC","Microsoft YaHei",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// a dock: a sign on the river railing, a lifebuoy and a ladder down the wall to the water
function buildDock(scene, side, z, name) {
  const g = new THREE.Group(); scene.add(g);
  const tex = labelTex(`${name} · 快艇`, '#0d4f7a');
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.3, roughness: 0.6 });
  mat.userData.nightGlow = 0.9; mat.userData.dayGlow = 0.3;
  for (const f of [1, -1]) { // one face toward the promenade, one toward the river
    const s = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), mat);
    s.position.set(side * (70.4 + f * 0.06), 1.75, z); s.rotation.y = f * side * Math.PI / 2; g.add(s);
  }
  const post = new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.6, roughness: 0.4 });
  for (const dz of [-1.6, 1.6]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6), post); m.position.set(side * 70.4, 1.15, z + dz); g.add(m); }
  // lifebuoy hung on the promenade side
  const buoy = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.09, 8, 18), new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.6 }));
  buoy.position.set(side * 70.75, 0.85, z + 2.6); buoy.rotation.y = Math.PI / 2; g.add(buoy);
  // ladder on the river face of the wall
  const lad = new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.8, roughness: 0.35 });
  const lx = side * 69.92, top = CURB + 0.9, bot = WATER_Y + 0.1;
  for (const dz of [-0.25, 0.25]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.05, top - bot, 0.05), lad); r.position.set(lx, (top + bot) / 2, z - 4 + dz); g.add(r); }
  for (let y = bot + 0.3; y < top; y += 0.35) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.5), lad); r.position.set(lx, y, z - 4); g.add(r); }
}

// a helipad: painted circle with an H, edge lights and a windsock
let padTex;
export function buildPad(scene, x, z) {
  padTex ??= (() => {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    g.fillStyle = '#3a3d42'; g.beginPath(); g.arc(256, 256, 254, 0, 7); g.fill();
    g.strokeStyle = '#f2c230'; g.lineWidth = 22; g.beginPath(); g.arc(256, 256, 228, 0, 7); g.stroke();
    g.strokeStyle = '#eeeeee'; g.lineWidth = 6; g.beginPath(); g.arc(256, 256, 196, 0, 7); g.stroke();
    g.fillStyle = '#f4f4f4'; g.fillRect(170, 140, 44, 232); g.fillRect(298, 140, 44, 232); g.fillRect(170, 234, 172, 44);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const y = groundY(x, z) + 0.03;
  const pad = new THREE.Mesh(new THREE.CircleGeometry(6.6, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: padTex, transparent: true, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2 }));
  pad.position.set(x, y, z); pad.receiveShadow = true; scene.add(pad);
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x0a3a12, emissive: 0x3dff6a, emissiveIntensity: 0.4 });
  lightMat.userData.nightGlow = 3; lightMat.userData.dayGlow = 0.4;
  const lg = new THREE.SphereGeometry(0.09, 8, 6);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, m = new THREE.Mesh(lg, lightMat); m.position.set(x + Math.cos(a) * 6.9, y + 0.06, z + Math.sin(a) * 6.9); scene.add(m); }
  // windsock just off the pad
  const wx = x + 8.2, wz = z - 3;
  if (free(wx, wz, 0.6)) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 3.2, 6), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.5, roughness: 0.4 }));
    pole.position.set(wx, groundY(wx, wz) + 1.6, wz); scene.add(pole);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, 1.1, 10, 1, true).rotateZ(Math.PI / 2).translate(0.6, 0, 0), new THREE.MeshStandardMaterial({ color: 0xff6a13, roughness: 0.8, side: THREE.DoubleSide }));
    sock.position.set(wx, groundY(wx, wz) + 3.1, wz); sock.rotation.y = 0.6; scene.add(sock);
  }
}

// open, flat, non-road ground with nothing within reach of the rotor
export function padSpot(ax, az) {
  const ok = (x, z) => {
    for (const [dx, dz] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [4.2, 4.2], [-4.2, 4.2], [4.2, -4.2], [-4.2, -4.2]])
      if (onRoad(x + dx, z + dz) || Math.abs(groundY(x + dx, z + dz) - CURB) > 0.01) return false;
    return free(x, z, 7.5, 0.5) && free(x, z, 6.5, 3);
  };
  for (let r = 0; r <= 60; r += 2) for (let a = 0; a < 6.28; a += 0.3) {
    const x = Math.round(ax + Math.cos(a) * r), z = Math.round(az + Math.sin(a) * r);
    if (ok(x, z)) return { x, z };
  }
  return null;
}

// kerbside spot on the block side nearest the anchor, between the lamps and trees, parallel to the street
function bikeSpot(ax, az) {
  let best = null, bd = Infinity;
  for (const b of blocks) {
    const dx = Math.max(b.x0 - ax, 0, ax - b.x1), dz = Math.max(b.z0 - az, 0, az - b.z1), d = Math.hypot(dx, dz);
    if (d < bd) { bd = d; best = b; }
  }
  if (!best) return null;
  const b = best, inset = 1.45;
  const sides = [
    { d: Math.abs(az - b.z0), fix: (u) => [u, b.z0 + inset], u0: ax, lo: b.x0, hi: b.x1, h: Math.PI / 2 },
    { d: Math.abs(az - b.z1), fix: (u) => [u, b.z1 - inset], u0: ax, lo: b.x0, hi: b.x1, h: -Math.PI / 2 },
    { d: Math.abs(ax - b.x0), fix: (u) => [b.x0 + inset, u], u0: az, lo: b.z0, hi: b.z1, h: 0 },
    { d: Math.abs(ax - b.x1), fix: (u) => [b.x1 - inset, u], u0: az, lo: b.z0, hi: b.z1, h: Math.PI },
  ].sort((p, q) => p.d - q.d);
  for (const s of sides) for (let k = 0; k < 30; k++) {
    const u = s.u0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3;
    if (u < s.lo + 6 || u > s.hi - 6) continue;
    const [x, z] = s.fix(u);
    if (free(x, z, 1.3) && !onRoad(x, z)) return { x, z, heading: s.h };
  }
  return null;
}

function spawnAt(s) {
  const v = new Vehicle(s.type, undefined, s.x, s.z, s.heading);
  v.keep = true; v.parked = true; v.fleet = s; v.sync();
  s.v = v;
}

// docks, pads and parking spots (before initEnv, which collects the glowing materials)
export function buildFleet(scene) {
  for (const [side, z, name] of DOCKS) { SPOTS.push({ type: 'boat', x: side * (RIVER - 2.3), z, heading: 0, name }); buildDock(scene, side, z, name); }
  for (const [ax, az, name] of PADS) { const p = padSpot(ax, az); if (!p) continue; SPOTS.push({ type: 'heli', x: p.x, z: p.z, heading: Math.PI * 0.25, name }); buildPad(scene, p.x, p.z); }
  for (const [ax, az] of BIKES) { const p = bikeSpot(ax, az); if (p) SPOTS.push({ type: 'bike', ...p }); }
}
export function initFleet() { for (const s of SPOTS) spawnAt(s); }

let tick = 0;
export function updateFleet(dt) {
  if ((tick -= dt) > 0) return; tick = 1;
  const P = G.player, f = P.vehicle ? P.vehicle.pos : P.pos;
  for (const s of SPOTS) {
    const v = s.v;
    if (v) {
      const alive = G.vehicles.includes(v) && !v.dead && !v.sinking;
      if (alive && (v === P.vehicle || Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < 30)) continue;
      // wrecked or left elsewhere: it becomes an ordinary vehicle (cleared away once far off) and the spot is restocked later
      v.keep = false; v.fleet = null; s.v = null; s.wait = 20;
    }
    if ((s.wait = (s.wait || 0) - 1) > 0) continue;
    if (Math.hypot(f.x - s.x, f.z - s.z) < 140) continue; // never pop one in while the player is nearby
    if (G.vehicles.some((o) => Math.hypot(o.pos.x - s.x, o.pos.z - s.z) < (TYPES[s.type]?.kind === 'heli' ? 9 : 4))) continue;
    spawnAt(s);
  }
}

export function fleetBlips() {
  const out = [];
  for (const s of SPOTS) { const k = TYPES[s.type]?.kind; if (k !== 'bike' && s.v && !s.v.dead && s.v !== G.player.vehicle) out.push({ x: s.x, z: s.z, color: k === 'boat' ? '#4fc3f7' : '#ffb74d', label: k === 'boat' ? '船' : '直' }); }
  return out;
}
