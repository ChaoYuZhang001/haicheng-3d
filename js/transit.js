// Public transport and the riverside show: metro stations (F at an entrance opens a ticket menu, then a short letterboxed
// ride in a carriage set built far below the map), a lit tour boat looping on the Huangpu (board at the Bund pier),
// and the Bund light show at night on the hour and half hour (G.lightShow(true) starts it at any time).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G, clamp, smooth } from './state.js';
import { blocks, collideCircle, onRoad, instances, roofs, addBox, CURB, WATER_Y, groundY } from './world.js';
import { makeHuman, animateHuman } from './human.js';
import { sfxTone, sfxNoise, audioCtx, audioMaster, audioNoise } from './audio.js';
import { GIVERS } from './missions.js';
import { spawnPlayer } from './spawnpoint.js';

const $ = (id) => document.getElementById(id);
const P = () => G.player;

// ================================================================ metro stations
const STATIONS = [['人民广场', -470, -100], ['南京东路', -180, -100], ['陆家嘴', 150, -110], ['世纪大道', 470, -110],
  ['新天地', -300, 40], ['徐家汇', -600, 330], ['世博园', 250, 400], ['豫园', -180, 260]];
const AVOID = [[-306, -40], [-114, -250], [113, -190], [-140, 317], [-600, 100], [-300, -600], [430, 200], [300, 520]]; // kerbside bikes
export const KIOSKS = [];
const free = (x, z, r) => { const p = { x, z }; collideCircle(p, r, 0.5); return Math.abs(p.x - x) < 1e-3 && Math.abs(p.z - z) < 1e-3; };

function findSpot(tx, tz, lamps) {
  const near = blocks.map((b) => ({ b, d: Math.hypot(clamp(tx, b.x0, b.x1) - tx, clamp(tz, b.z0, b.z1) - tz) })).sort((a, b) => a.d - b.d).slice(0, 4);
  let best = null;
  const ok = (x, z, r) => free(x, z, r) && !onRoad(x, z) && lamps.every(([lx, lz]) => (lx - x) ** 2 + (lz - z) ** 2 > (r + 1) ** 2)
    && GIVERS.every((g) => (g.x - x) ** 2 + (g.z - z) ** 2 > 64) && AVOID.every(([ax, az]) => (ax - x) ** 2 + (az - z) ** 2 > 49);
  for (const { b } of near) {
    const edges = [];
    for (let x = b.x0 + 12; x < b.x1 - 12; x += 3) { edges.push([x, b.z0 + 3.3, 1, 0]); edges.push([x, b.z1 - 3.3, 1, 0]); }
    for (let z = b.z0 + 12; z < b.z1 - 12; z += 3) { edges.push([b.x0 + 3.3, z, 0, 1]); edges.push([b.x1 - 3.3, z, 0, 1]); }
    for (const [x, z, ux, uz] of edges) {
      const d = Math.hypot(x - tx, z - tz); if (best && d >= best.d) continue;
      if (!ok(x, z, 1.3) || !ok(x + ux * 1.7, z + uz * 1.7, 1.3) || !ok(x - ux * 1.7, z - uz * 1.7, 1.3)) continue;
      for (const s of [1, -1]) {
        const sx = x + ux * s * 3.2, sz = z + uz * s * 3.2;
        if (ok(sx, sz, 0.6)) { best = { x, z, ax: ux * s, az: uz * s, sx, sz, d }; break; }
      }
    }
  }
  return best;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const FONT = '"PingFang SC","Microsoft YaHei",sans-serif';

function buildKiosks(scene) {
  const lampsAll = instances.lamp;
  STATIONS.forEach(([name, tx, tz], si) => {
    const lamps = lampsAll.filter(([x, z]) => Math.abs(x - tx) < 160 && Math.abs(z - tz) < 160);
    const s = findSpot(tx, tz, lamps);
    if (s) KIOSKS.push({ name, ...s, i: si });
  });
  const N = STATIONS.length;
  const atlas = canvasTex(512, 64 * N, (g, w) => {
    for (let i = 0; i < N; i++) {
      const y = i * 64; g.fillStyle = '#0d2a5c'; g.fillRect(0, y, w, 64); g.fillStyle = '#e8262d'; g.fillRect(0, y + 56, w, 8);
      g.fillStyle = '#e8262d'; g.beginPath(); g.arc(34, y + 29, 21, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.font = `bold 26px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('地', 34, y + 30);
      g.textAlign = 'left'; g.font = `bold 34px ${FONT}`; g.fillText(STATIONS[i][0] + '站', 70, y + 29);
      g.font = `18px ${FONT}`; g.fillStyle = '#9fc0ff'; g.textAlign = 'right'; g.fillText('海城地铁', w - 14, y + 30);
    }
  });
  const logo = canvasTex(128, 128, (g) => {
    g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#e8262d'; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.font = `900 70px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('地', 64, 68);
  });
  const stairs = canvasTex(64, 256, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#6b6f75'); gr.addColorStop(1, '#050608'); g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
    g.fillStyle = 'rgba(0,0,0,0.55)'; for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 64, 4);
    g.fillStyle = '#c9a227'; g.fillRect(0, 0, 64, 5);
  });
  const mats = {
    frame: new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.5, roughness: 0.35 }),
    strip: new THREE.MeshStandardMaterial({ color: 0xfff4dc, emissive: 0xfff0d0, emissiveIntensity: 0.3 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xb8dcef, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false, emissive: 0x4a7a9a, emissiveIntensity: 0.15 }),
    stairs: new THREE.MeshStandardMaterial({ map: stairs, roughness: 0.8 }),
    name: new THREE.MeshStandardMaterial({ map: atlas, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: 0.4, roughness: 0.5 }),
    logo: new THREE.MeshStandardMaterial({ map: logo, emissive: 0xffffff, emissiveMap: logo, emissiveIntensity: 0.4, roughness: 0.5 }),
  };
  mats.strip.userData.nightGlow = 2.4; mats.strip.userData.dayGlow = 0.3;
  mats.name.userData.nightGlow = 1.2; mats.name.userData.dayGlow = 0.35;
  mats.logo.userData.nightGlow = 1.4; mats.logo.userData.dayGlow = 0.35;
  const lists = { frame: [], glass: [], stairs: [], name: [], logo: [], strip: [] };
  const km = new THREE.Matrix4();
  const part = (k, geo, x, y, z, ry = 0, rx = 0) => { geo.rotateX(rx); geo.rotateY(ry); geo.translate(x, y, z); geo.applyMatrix4(km); lists[k].push(geo); };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  for (const k of KIOSKS) {
    const rot = Math.atan2(k.ax, k.az); k.rot = rot;
    km.makeRotationY(rot).setPosition(k.x, CURB, k.z);
    part('frame', box(2.2, 0.12, 4.2), 0, 0.06, 0);
    part('stairs', new THREE.PlaneGeometry(1.5, 3.3), 0, 0.125, 0.1, Math.PI, -Math.PI / 2);
    for (const sx of [-1, 1]) {
      part('glass', box(0.04, 1.0, 4.0), sx * 1.05, 0.65, 0);
      part('frame', box(0.08, 0.08, 4.1), sx * 1.05, 1.17, 0);
      for (const sz of [-1, 1]) part('frame', box(0.1, 2.7, 0.1), sx * 1.05, 1.35, sz * 2.05);
      part('frame', box(0.06, 0.52, 3.8), sx * 1.29, 2.45, 0);
      const pl = new THREE.PlaneGeometry(3.7, 0.44), uv = pl.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setY(j, (N - 1 - k.i + uv.getY(j)) / N);
      part('name', pl, sx * 1.33, 2.45, 0, sx * Math.PI / 2);
    }
    part('glass', box(2.1, 2.5, 0.04), 0, 1.35, -2.05);
    part('frame', box(2.6, 0.14, 4.6), 0, 2.78, 0, 0, 0.05);
    part('strip', box(0.5, 0.05, 3.6), 0, 2.69, 0);
    part('frame', box(0.14, 3.2, 0.14), -0.8, 1.6, -2.32);
    part('logo', box(0.72, 0.72, 0.72), -0.8, 3.45, -2.32);
    // a solid footprint (the open end faces the sidewalk; F is used just in front of it)
    const c = [[-1.15, -2.45], [1.15, -2.45], [1.15, 2.1], [-1.15, 2.1]].map(([x, z]) => [k.x + x * Math.cos(rot) + z * Math.sin(rot), k.z - x * Math.sin(rot) + z * Math.cos(rot)]);
    addBox(Math.min(...c.map((p) => p[0])), Math.max(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[1])), CURB + 2.8);
  }
  for (const k in lists) if (lists[k].length) {
    const m = new THREE.Mesh(mergeGeometries(lists[k]), mats[k]); m.castShadow = k === 'frame'; m.receiveShadow = true; scene.add(m);
  }
}
export const transitBlips = () => (ride ? [] : BLIPS);
const BLIPS = [];

// ================================================================ metro carriage set (far below the map)
const CAR_Y = -60;
let car, tunnelMove, lineTex, lineCtx, carPeople = [];
function buildCarriage(scene) {
  car = new THREE.Group(); car.position.set(0, CAR_Y, 0); car.visible = false; scene.add(car);
  const B = (c) => new THREE.MeshBasicMaterial({ color: c });
  const floor = B(0x2a2d31), wall = B(0x60666e), wall2 = B(0x50565e), seat = B(0x1f4780), ceil = B(0x5d636a), pole = B(0x8d949c), dark = B(0x0b0c0e);
  const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 0.8, 0.78) });
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); car.add(o); return o; };
  const L = 16, W = 2.9, H = 2.3;
  add(new THREE.BoxGeometry(W, 0.1, L), floor, 0, -0.05, 0);
  add(new THREE.BoxGeometry(W, 0.1, L), ceil, 0, H + 0.05, 0);
  for (const sx of [-1, 1]) {
    const x = sx * W / 2;
    add(new THREE.BoxGeometry(0.08, 0.95, L), wall2, x, 0.475, 0);
    add(new THREE.BoxGeometry(0.08, 0.55, L), wall, x, 2.025, 0);
    for (let z = -8; z <= 8; z += 2.6) add(new THREE.BoxGeometry(0.1, 0.8, 0.5), wall, x, 1.35, z);
    for (const z of [-1, 1]) add(new THREE.BoxGeometry(0.1, 0.8, 1.6), B(0x8d959e), x, 1.35, z * 0.0 + (z < 0 ? -0.85 : 0.85)); // doors
    for (const [z0, z1] of [[-7.5, -1.8], [1.8, 7.5]]) {
      add(new THREE.BoxGeometry(0.5, 0.12, z1 - z0), seat, sx * 1.15, 0.45, (z0 + z1) / 2);
      add(new THREE.BoxGeometry(0.1, 0.45, z1 - z0), seat, sx * 1.37, 0.72, (z0 + z1) / 2);
    }
    add(new THREE.BoxGeometry(0.06, 0.06, L), pole, sx * 0.6, 1.95, 0);
    add(new THREE.BoxGeometry(0.25, 0.04, L - 1), strip, sx * 0.55, H - 0.02, 0);
  }
  for (const z of [-4.5, -1.9, 1.9, 4.5]) for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.025, 0.025, H, 6), pole, sx * 0.6, H / 2, z);
  for (const sz of [-1, 1]) {
    add(new THREE.BoxGeometry(W, H, 0.08), wall, 0, H / 2, sz * L / 2);
    add(new THREE.PlaneGeometry(0.8, 1.0), dark, 0, 1.3, sz * (L / 2 - 0.05)).rotation.y = sz > 0 ? Math.PI : 0;
  }
  // line map above the windows
  const c = document.createElement('canvas'); c.width = 1024; c.height = 64; lineCtx = c.getContext('2d');
  lineTex = new THREE.CanvasTexture(c); lineTex.colorSpace = THREE.SRGBColorSpace;
  add(new THREE.PlaneGeometry(9, 0.3), new THREE.MeshBasicMaterial({ map: lineTex, color: 0x8a8a8a }), -W / 2 + 0.06, 1.95, 0).rotation.y = Math.PI / 2;
  add(new THREE.PlaneGeometry(9, 0.3), new THREE.MeshBasicMaterial({ map: lineTex, color: 0x8a8a8a }), W / 2 - 0.06, 1.95, 0).rotation.y = -Math.PI / 2;
  // tunnel: dark box, plus wall lights and ribs that slide past
  add(new THREE.BoxGeometry(7.5, 5.5, 260), new THREE.MeshBasicMaterial({ color: 0x121417, side: THREE.BackSide }), 0, 1.8, 0);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.15, 0.3, 260), B(0x24272b), sx * 3.5, 0.6, 0);
  tunnelMove = new THREE.Group(); car.add(tunnelMove);
  const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.14, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.0, 1.2) }), 44);
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 5.4, 0.35), B(0x1d2024), 44);
  const d = new THREE.Object3D();
  for (let i = 0; i < 22; i++) for (const sx of [-1, 1]) {
    const n = i * 2 + (sx > 0 ? 1 : 0), z = -120 + i * 12;
    d.position.set(sx * 3.55, 1.4, z); d.updateMatrix(); lights.setMatrixAt(n, d.matrix);
    d.position.set(sx * 3.6, 1.8, z + 6); d.updateMatrix(); ribs.setMatrixAt(n, d.matrix);
  }
  tunnelMove.add(lights, ribs);
  // a few passengers
  for (const [x, z, r, sit] of [[-1.05, -5.2, Math.PI / 2, 1], [1.05, -3.6, -Math.PI / 2, 1], [-1.05, 3.4, Math.PI / 2, 1], [0.35, 2.4, Math.PI * 0.8, 0], [1.05, 5.6, -Math.PI / 2, 1]]) {
    const h = makeHuman(); h.root.position.set(x, sit ? 0.0 : 0, z); h.root.rotation.y = r; car.add(h.root); carPeople.push([h, sit]);
  }
}
function drawLineMap(from, to) {
  const g = lineCtx, n = KIOSKS.length; g.fillStyle = '#f4f5f7'; g.fillRect(0, 0, 1024, 64);
  g.fillStyle = '#e8262d'; g.fillRect(40, 20, 944, 8);
  g.font = `bold 17px ${FONT}`; g.textAlign = 'center';
  KIOSKS.forEach((k, i) => {
    const x = 40 + (944 * i) / Math.max(1, n - 1), hot = k === to, cur = k === from;
    g.fillStyle = hot ? '#e8262d' : '#fff'; g.strokeStyle = '#e8262d'; g.lineWidth = 4; g.beginPath(); g.arc(x, 24, hot ? 11 : 8, 0, 7); g.fill(); g.stroke();
    g.fillStyle = hot ? '#e8262d' : cur ? '#888' : '#222'; g.fillText(k.name, x, 56);
  });
  lineTex.needsUpdate = true;
}

// ================================================================ river cruise
const LX = 44, ZN = -480, ZS = 260, RT = 44, L1 = ZS - ZN, LT = Math.PI * RT, LOOP = 2 * L1 + 2 * LT;
const PIER = { x: -72.6, z: -116.5, s: ZS + 120 }; // boarding spot on the promenade; s = where the boat is alongside the pier
function pathAt(s, o) {
  s = ((s % LOOP) + LOOP) % LOOP;
  if (s < L1) { o.x = -LX; o.z = ZS - s; o.h = Math.PI; return o; } // west lane, northbound (Bund on the left)
  s -= L1;
  if (s < LT) { const a = s / RT; o.x = -RT * Math.cos(a); o.z = ZN - RT * Math.sin(a); o.h = Math.PI - a; return o; }
  s -= LT;
  if (s < L1) { o.x = LX; o.z = ZN + s; o.h = 0; return o; } // east lane, southbound (Lujiazui on the left)
  s -= L1; const a = s / RT; o.x = RT * Math.cos(a); o.z = ZS + RT * Math.sin(a); o.h = -a; return o;
}
const boat = { g: null, s: 120, v: 6, p: { x: 0, z: 0, h: 0 }, bulbs: null, bulbMat: null, crowd: [] };
function buildBoat(scene) {
  const g = new THREE.Group(); boat.g = g; scene.add(g);
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const add = (geo, m, x, y, z, cast = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; g.add(o); return o; };
  const sh = new THREE.Shape(); const pts = [[-3.4, -14], [3.4, -14], [3.4, 8], [1.3, 13.8], [0, 15], [-1.3, 13.8], [-3.4, 8]];
  sh.moveTo(pts[0][0], -pts[0][1]); for (const [x, z] of pts.slice(1)) sh.lineTo(x, -z);
  const hull = new THREE.ExtrudeGeometry(sh, { depth: 2.2, bevelEnabled: false }); hull.rotateX(-Math.PI / 2); hull.translate(0, -0.9, 0);
  add(hull, std({ color: 0xeeeeea, roughness: 0.5 }), 0, 0, 0);
  const hull2 = new THREE.ExtrudeGeometry(sh, { depth: 0.7, bevelEnabled: false }); hull2.rotateX(-Math.PI / 2); hull2.scale(1.02, 1, 1.01); hull2.translate(0, -0.95, 0);
  add(hull2, std({ color: 0x1b2a44, roughness: 0.6 }), 0, 0, 0, false);
  add(new THREE.BoxGeometry(6.6, 0.1, 27), std({ color: 0x8a6a48, roughness: 0.8 }), 0, 1.33, -0.8, false);
  const led = std({ color: 0x113344, emissive: 0x29d6ff, emissiveIntensity: 0.2 }); led.userData.nightGlow = 2.2; led.userData.dayGlow = 0.2;
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.12, 21), led, sx * 3.43, 0.95, -3, false);
  const win = canvasTex(512, 64, (c) => {
    c.fillStyle = '#16202c'; c.fillRect(0, 0, 512, 64);
    for (let x = 6; x < 512; x += 32) { c.fillStyle = (x / 32) % 5 === 2 ? '#3b3a33' : '#ffd38a'; c.fillRect(x, 10, 24, 44); }
  });
  win.wrapS = THREE.RepeatWrapping; win.repeat.set(2, 1);
  const winMat = std({ map: win, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 0.1, roughness: 0.2, metalness: 0.3 }); winMat.userData.nightGlow = 1.5; winMat.userData.dayGlow = 0.05;
  const white = std({ color: 0xf5f5f2, roughness: 0.4 }), roof = std({ color: 0x2b3440, roughness: 0.5, metalness: 0.4 });
  add(new THREE.BoxGeometry(5.8, 2.3, 18), white, 0, 2.5, -3);
  add(new THREE.BoxGeometry(5.86, 1.0, 17.4), winMat, 0, 2.6, -3, false);
  add(new THREE.BoxGeometry(5.0, 1.9, 11), white, 0, 4.6, -5.5);
  add(new THREE.BoxGeometry(5.06, 0.85, 10.4), winMat, 0, 4.7, -5.5, false);
  add(new THREE.BoxGeometry(5.4, 0.15, 11.6), roof, 0, 5.62, -5.5);
  // upper front deck railing and a name board
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.05, 6.8), roof, sx * 2.85, 4.55, 2.6, false);
  add(new THREE.BoxGeometry(5.7, 0.05, 0.05), roof, 0, 4.55, 6, false);
  const nameT = canvasTex(256, 64, (c) => { c.fillStyle = '#0b1c33'; c.fillRect(0, 0, 256, 64); c.fillStyle = '#ffd23b'; c.font = `bold 40px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('海城号', 128, 34); });
  const nameM = std({ map: nameT, emissive: 0xffffff, emissiveMap: nameT, emissiveIntensity: 0.3 }); nameM.userData.nightGlow = 1.2; nameM.userData.dayGlow = 0.3;
  for (const sx of [-1, 1]) add(new THREE.PlaneGeometry(2.6, 0.65), nameM, sx * 3.44, 1.3, 6.5, false).rotation.y = sx * Math.PI / 2;
  // string lights along the cabin roofs and from a bow mast
  const pos = [];
  for (const sx of [-1, 1]) {
    for (let z = -11; z <= 6; z += 0.7) pos.push([sx * 2.95, 3.68, z]);
    for (let z = -11; z <= 0; z += 0.7) pos.push([sx * 2.75, 5.72, z]);
  }
  add(new THREE.CylinderGeometry(0.05, 0.07, 5, 6), roof, 0, 6.2, 9, false);
  for (let i = 0; i <= 14; i++) { const k = i / 14; pos.push([0, 8.6 - k * 7.2 + Math.sin(k * Math.PI) * 0.2, 9 + k * 5.6]); pos.push([0, 8.6 - k * 2.9, 9 - k * 9]); }
  boat.bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 6, 4), boat.bulbMat, pos.length); const d = new THREE.Object3D();
  pos.forEach(([x, y, z], i) => { d.position.set(x, y, z); d.updateMatrix(); bulbs.setMatrixAt(i, d.matrix); bulbs.setColorAt(i, new THREE.Color().setHSL((i * 0.13) % 1, 0.7, 0.62)); });
  g.add(bulbs);
  const nav = (c, x) => add(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: c }), x, 3.75, 6.2, false);
  nav(0xff2020, -2.9); nav(0x20ff40, 2.9);
  for (const [x, z, r] of [[-1.6, 4, 0.2], [1.2, 3.2, -0.4], [0.2, 5.2, 3], [-2.2, -12.5, 2.6], [2.0, -12, 3.6]]) {
    const h = makeHuman(); h.root.position.set(x, z > 0 ? 3.68 : 1.38, z); h.root.rotation.y = r; g.add(h.root); boat.crowd.push(h);
  }
  // the pier: a pontoon on the water, a gangway down from the promenade, a lit sign
  const pz = PIER.z - 3.5, pon = std({ color: 0x3a3f45, roughness: 0.8 }), yel = std({ color: 0xd8a420, roughness: 0.6 });
  const pier = new THREE.Group(); scene.add(pier);
  const pa = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.receiveShadow = true; pier.add(o); return o; };
  pa(new THREE.BoxGeometry(21, 0.9, 10), pon, -59.2, WATER_Y + 0.45, pz);
  pa(new THREE.BoxGeometry(21.1, 0.15, 0.3), yel, -59.2, WATER_Y + 0.95, pz - 5);
  pa(new THREE.BoxGeometry(21.1, 0.15, 0.3), yel, -59.2, WATER_Y + 0.95, pz + 5);
  const gw = pa(new THREE.BoxGeometry(7.4, 0.15, 1.8), pon, -66.4, (CURB + WATER_Y + 0.9) / 2, pz); gw.rotation.z = Math.atan2(CURB - WATER_Y - 0.9, 7);
  const canopy = std({ color: 0xf0f0f0, roughness: 0.4 });
  for (const [x, z] of [[-64, pz - 3.5], [-64, pz + 3.5], [-53, pz - 3.5], [-53, pz + 3.5]]) pa(new THREE.CylinderGeometry(0.08, 0.08, 3, 6), roof, x, WATER_Y + 2.4, z);
  pa(new THREE.BoxGeometry(12, 0.2, 8), canopy, -58.5, WATER_Y + 3.95, pz);
  const sign = canvasTex(512, 96, (c) => { c.fillStyle = '#0b2747'; c.fillRect(0, 0, 512, 96); c.strokeStyle = '#ffd23b'; c.lineWidth = 5; c.strokeRect(6, 6, 500, 84); c.fillStyle = '#fff'; c.font = `bold 40px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('外滩游船码头 · 夜游黄浦江', 256, 50); });
  const sm = std({ map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0.3 }); sm.userData.nightGlow = 1.2; sm.userData.dayGlow = 0.3;
  for (const f of [1, -1]) { const s = pa(new THREE.PlaneGeometry(5, 0.94), sm, -70.4 + f * 0.07, 1.75, PIER.z - 3); s.rotation.y = -f * Math.PI / 2; }
  for (const dz of [-2.4, 2.4]) pa(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6), roof, -70.4, 1.15, PIER.z - 3 + dz);
  const s2 = pa(new THREE.PlaneGeometry(10, 1.6), sm, -58.5, WATER_Y + 4.9, pz - 4); s2.rotation.y = Math.PI;
  updateBoat(0);
}
function updateBoat(dt) {
  boat.v += clamp((ride?.kind === 'cruise' ? 9 : 6) - boat.v, -dt * 2, dt * 2);
  boat.s += boat.v * dt;
  const p = pathAt(boat.s, boat.p);
  boat.g.position.set(p.x, WATER_Y + 0.4 + Math.sin(G.time * 0.9) * 0.06, p.z);
  boat.g.rotation.set(Math.sin(G.time * 0.7) * 0.008, p.h, Math.sin(G.time * 0.8 + 1) * 0.012);
  const f = P()?.pos, near = !f || Math.abs(boat.g.position.x - f.x) + Math.abs(boat.g.position.z - f.z) < 160 || ride?.kind === 'cruise';
  for (const h of boat.crowd) { h.root.visible = near; if (near) animateHuman(h, 0, dt); }
  boat.bulbMat.color.setScalar(0.5 + G.night * 1.6);
}

// ================================================================ light show
const show = { on: false, t: 0, slot: -1, overlay: null, beams: null, beamPos: [], pink: null, fw: 0 };
const facadeShader = {
  uniforms: { uT: { value: 0 }, uA: { value: 0 } },
  vertexShader: `attribute vec3 aInfo; varying vec3 vP; varying vec3 vI;
    void main(){ vI = aInfo; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform float uT, uA; varying vec3 vP; varying vec3 vI;
    vec3 hsv(float h, float s, float v){ vec3 p = abs(fract(vec3(h) + vec3(0.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0); return v * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), s); }
    void main(){
      float h = clamp((vP.y - vI.y) / max(1.0, vI.z - vI.y), 0.0, 1.0), sd = vI.x, t = uT;
      float mask = 0.3 + 0.7 * step(0.5, fract(vP.y / 3.6));
      vec3 c; float b;
      if (t < 15.0) { c = hsv(fract(h * 1.4 - t * 0.3 + sd * 0.07), 0.85, 1.0); b = 0.55 + 0.45 * sin(h * 24.0 - t * 7.0); }
      else if (t < 30.0) { float w = 0.5 + 0.5 * sin(vP.x * 0.035 - t * 2.4); c = mix(vec3(0.1, 0.35, 1.0), vec3(1.0, 0.15, 0.6), w); b = 0.12 + 1.2 * w * w * w; }
      else if (t < 45.0) { float beat = fract(t * 2.0 + sd * 0.25); c = hsv(fract(sd * 0.37 + floor(t * 2.0) * 0.13), 0.8, 1.0); b = 0.1 + 1.4 * exp(-beat * 4.0); }
      else { float fill = clamp((t - 45.0) / 9.0, 0.0, 1.0); c = vec3(1.0, 0.72, 0.32); b = 0.15 + 0.9 * step(h, fill)
        + 0.8 * step(0.96, fract(sin(dot(floor(vP * 0.6), vec3(12.9898, 78.233, 37.719))) * 43758.5453 + t * 2.0)); }
      gl_FragColor = vec4(c * b * mask * uA, 1.0);
    }`,
};
function buildShow(scene) {
  const parts = [];
  const push = (geo, seed, y0, y1) => {
    const g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute('uv'); g.deleteAttribute('normal');
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = seed; a[i * 3 + 1] = y0; a[i * 3 + 2] = y1; }
    g.setAttribute('aInfo', new THREE.BufferAttribute(a, 3)); parts.push(g);
  };
  const shell = (cx, cz, w, d, y0, y1, seed, top = y1) => push(new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4).scale(w, y1 - y0, d).translate(cx, (y0 + y1) / 2, cz), seed, CURB, top);
  let seed = 0;
  for (const r of roofs) {
    if (r.cx < 100 || r.cx > 430 || r.cz < -440 || r.cz > 0 || r.h < 30) continue;
    shell(r.cx, r.cz, r.w + 0.5, r.d + 0.5, CURB + 0.5, r.y + 0.05, seed++);
  }
  // the three supertall towers, copied from landmarks.js with a slightly bigger skin
  { const h = 420, g = new THREE.CylinderGeometry(1, 1, h, 48, 40, true), q = g.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const y = q.getY(i) + h / 2, t = y / h, a = Math.atan2(q.getZ(i), q.getX(i)), r = 34 * (1 - 0.5 * t) * (0.86 + 0.14 * Math.cos(3 * (a - t * Math.PI * 0.67))) + 0.6;
      q.setXYZ(i, 265 + Math.cos(a) * r, CURB + y, -275 + Math.sin(a) * r);
    }
    push(g, seed++, CURB, CURB + h); }
  { const h = 360, g = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 30, true).rotateY(Math.PI / 4), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = p.getY(i) + 0.5; p.setXYZ(i, 375 + p.getX(i) * (50 * (1 - 0.82 * t) + 8.8), CURB + t * h, -165 + p.getZ(i) * (50 * (1 - 0.15 * t) + 0.8)); }
    push(g, seed++, CURB, CURB + h); }
  { let y = CURB, w = 36; const s = seed++;
    for (let k = 0; k < 16; k++) { const hh = k < 8 ? 18 - k * 0.8 : 11 - (k - 8) * 0.8; shell(265, -165, w + 3, w + 3, y, y + hh, s, 190); y += hh; w *= k < 8 ? 0.975 : 0.93; } }
  const mat = new THREE.ShaderMaterial({ ...facadeShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide });
  show.overlay = new THREE.Mesh(mergeGeometries(parts), mat); show.overlay.visible = false; show.overlay.frustumCulled = false; show.overlay.renderOrder = 3; scene.add(show.overlay);
  // Bund rooftop searchlights
  const cand = roofs.filter((r) => r.cx > -210 && r.cx < -100 && r.cz > -440 && r.cz < 0 && r.y > 12).sort((a, b) => b.y - a.y);
  for (const r of cand) { if (show.beamPos.length >= 8) break; if (show.beamPos.every((p) => Math.hypot(p.x - r.cx, p.z - r.cz) > 35)) show.beamPos.push(new THREE.Vector3(r.cx, r.y + 0.6, r.cz)); }
  if (show.beamPos.length < 4) for (const z of [-400, -300, -60, -20]) show.beamPos.push(new THREE.Vector3(-92, 3, z));
  const beamTex = canvasTex(8, 256, (c) => { const gr = c.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0.8)'); c.fillStyle = gr; c.fillRect(0, 0, 8, 256); });
  const bm = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  show.beams = new THREE.InstancedMesh(new THREE.CylinderGeometry(6, 0.35, 300, 14, 1, true).translate(0, 150, 0), bm, show.beamPos.length);
  show.beams.visible = false; show.beams.frustumCulled = false; show.beams.renderOrder = 4; scene.add(show.beams);
  for (let i = 0; i < show.beamPos.length; i++) show.beams.setColorAt(i, new THREE.Color(1, 1, 1));
  scene.traverse((o) => { if (!show.pink && o.isMesh && o.material?.emissive?.getHex?.() === 0xff3d7f && o.material.userData.nightGlow) show.pink = o.material; });
}
const _o = new THREE.Object3D(), _c = new THREE.Color(), _fp = { x: 0, y: 0, z: 0 }, _fv = { x: 0, y: 0, z: 0 }, _fc = [1, 1, 1], FW = { grav: 7, drag: 1.1, grow: 0 };
function startShow() {
  if (show.on) return;
  show.on = true; show.t = 0; show.fw = 0; show.overlay.visible = show.beams.visible = true;
  if (show.pink) { show.pinkGlow = show.pink.userData.nightGlow; show.pink.userData.nightGlow = 1.5; }
  G.toast?.('外滩灯光秀开始了');
}
function stopShow() {
  if (!show.on) return;
  show.on = false; show.overlay.visible = show.beams.visible = false;
  if (show.pink) { show.pink.emissive.setHex(0xff3d7f); show.pink.userData.nightGlow = show.pinkGlow ?? 0.55; }
  musicStop();
}
function updateShow(dt) {
  const slot = Math.floor(G.clock * 2);
  if (slot !== show.slot) { if ((slot - show.slot + 48) % 48 === 1 && G.night > 0.55 && G.time - show.t0 > 5) startShow(); show.slot = slot; } // only when time ticks into the next :00/:30 (not on clock jumps), not while the clock settles after boot
  if (!show.on) return;
  const t = (show.t += dt);
  if (t >= 60) { stopShow(); return; }
  const a = smooth(clamp(t / 2.5, 0, 1)) * smooth(clamp((60 - t) / 2.5, 0, 1));
  show.overlay.material.uniforms.uT.value = t; show.overlay.material.uniforms.uA.value = a * (0.55 + G.night * 0.45);
  show.beams.material.opacity = a * (0.35 + G.night * 0.65);
  show.beamPos.forEach((p, i) => {
    _o.position.copy(p); _o.rotation.set(0.45 + 0.22 * Math.sin(t * 0.5 + i * 1.3), Math.PI / 2 + 0.75 * Math.sin(t * 0.6 + i * 0.9), 0, 'YXZ'); _o.updateMatrix();
    show.beams.setMatrixAt(i, _o.matrix);
    if (t > 45) show.beams.setColorAt(i, _c.setHSL((t * 0.1 + i * 0.125) % 1, 0.8, 0.6)); else show.beams.setColorAt(i, _c.setRGB(0.85, 0.92, 1));
  });
  show.beams.instanceMatrix.needsUpdate = true; if (show.beams.instanceColor) show.beams.instanceColor.needsUpdate = true;
  if (show.pink) show.pink.emissive.setHSL((t * 0.15) % 1, 1, t > 30 && t < 45 ? 0.3 + 0.25 * Math.exp(-((t * 2) % 1) * 4) : 0.5);
  // fireworks finale over the river
  if (t > 47 && t < 58 && G.fx && (show.fw -= dt) <= 0) {
    show.fw = 0.35 + Math.random() * 0.3;
    _fp.x = (Math.random() - 0.5) * 70; _fp.y = 110 + Math.random() * 90; _fp.z = -260 + Math.random() * 200;
    _c.setHSL(Math.random(), 0.9, 0.6); _fc[0] = _c.r * 1.6; _fc[1] = _c.g * 1.6; _fc[2] = _c.b * 1.6;
    const n = G.settings.quality > 0 ? 70 : 40;
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * 6.283, s = Math.sqrt(1 - u * u), sp = 22 + Math.random() * 6;
      _fv.x = s * Math.cos(th) * sp; _fv.y = u * sp; _fv.z = s * Math.sin(th) * sp;
      G.fx.emit(_fp, _fv, _fc, 1, 9, 1.8 + Math.random() * 0.8, FW);
    }
    const f = G.player.pos, d = Math.hypot(f.x - _fp.x, f.z - _fp.z);
    sfxNoise(1.2, 180, 0.8, 0.5 * clamp(1 - d / 900, 0, 1));
  }
  musicTick(t);
}
// synth cue: an arpeggio over Am-F-C-G at 120 bpm, louder near the river
const PROG = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
let mus = null;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
function musicTick(t) {
  const ctx = audioCtx(); if (!ctx) return;
  if (!mus) {
    const g = ctx.createGain(); g.gain.value = 0; g.connect(audioMaster());
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600; f.connect(g);
    mus = { g, f, next: ctx.currentTime + 0.1, step: 0 };
  }
  const f = P().pos, d = Math.hypot(f.x, f.z + 165), vol = 0.5 * clamp(1 - (d - 250) / 800, 0, 1) * smooth(clamp((60 - t) / 3, 0, 1));
  mus.g.gain.setTargetAtTime(vol, ctx.currentTime, 0.3);
  while (mus.next < ctx.currentTime + 0.3) {
    const s = mus.step++, at = mus.next, ch = PROG[Math.floor(s / 8) % 4];
    note(ctx, hz(ch[s % 3] + 12 * (1 + ((s >> 1) & 1))), at, 0.22, 0.07, 'sawtooth');
    if (s % 4 === 0) note(ctx, hz(ch[0] - 24), at, 0.5, 0.18, 'triangle');
    if (s % 2 === 0) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(40, at + 0.15); g.gain.setValueAtTime(0.3, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.2); o.connect(g); g.connect(mus.f); o.start(at); o.stop(at + 0.25); }
    mus.next += 0.25;
  }
}
function note(ctx, freq, at, dur, vol, type) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.01); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g); g.connect(mus.f); o.start(at); o.stop(at + dur + 0.05);
}
function musicStop() {
  if (!mus) return; const m = mus, ctx = audioCtx(); mus = null;
  m.g.gain.setTargetAtTime(0, ctx.currentTime, 0.4); setTimeout(() => m.g.disconnect(), 2500);
}
G.lightShow = (on = true) => (on ? startShow() : stopShow());
G.lightShowOn = () => show.on;

// ================================================================ station menu
let menu = null, ride = null;
const fareOf = (a, b) => clamp(3 + Math.floor(Math.hypot(a.x - b.x, a.z - b.z) / 220), 3, 8);
function openMenu(k) {
  menu = { k, list: KIOSKS.filter((o) => o !== k) }; G.shopOpen = true;
  $('shop').classList.add('metro'); $('shop').style.display = 'block'; renderMenu();
}
function closeMenu() {
  if (!menu) return; menu = null; G.shopOpen = false;
  $('shop').style.display = 'none'; $('shop').classList.remove('metro');
}
function renderMenu() {
  const { k, list } = menu;
  $('shop').innerHTML = `<div class="sh-t">${k.name}站<span>¥${G.money.toLocaleString()}</span></div><div class="sh-h">海城地铁 · 选择目的地</div>` + list.map((d, i) => {
    const fare = fareOf(k, d), m = Math.hypot(k.x - d.x, k.z - d.z);
    return `<div class="sh-i${G.money < fare ? ' off' : ''}" data-i="${i}"><kbd>${i + 1}</kbd><b>${d.name}</b><small>${Math.round(m)} 米 · 约 ${Math.max(2, Math.round(m / 160))} 分钟</small><i>¥${fare}</i></div>`;
  }).join('') + '<div class="sh-f">数字键选择 · <kbd>F</kbd> / <kbd>Esc</kbd> 离开</div>';
  for (const el of $('shop').querySelectorAll('.sh-i')) el.onclick = (e) => { e.stopPropagation(); pick(+el.dataset.i); };
  $('shop').querySelector('.sh-f').onclick = (e) => { e.stopPropagation(); closeMenu(); };
}
function pick(i) {
  if (!menu) return; const from = menu.k, d = menu.list[i]; if (!d) return;
  const fare = fareOf(from, d);
  if (G.money < fare) { G.toast?.('钱不够买票'); sfxTone(220, 0.15, 0.1, 'square'); return; }
  G.money -= fare; G.toast?.(`地铁票 ${from.name} → ${d.name} -¥${fare}`); sfxTone(880, 0.08, 0.08, 'triangle');
  closeMenu();
  startRide({ kind: 'metro', from, to: d, dur: 5 });
}

// ================================================================ rides (metro and cruise): fade in, ride, fade out
let fadeEl = null, rumble = null;
const setFade = (v) => { if (!fadeEl) fadeEl = $('fade'); if (!fadeEl) return; fadeEl.style.transition = 'none'; fadeEl.style.opacity = String(clamp(v, 0, 1)); };
function startRide(r) {
  ride = { ...r, t: 0, phase: 'in', skip: false, line: 0 };
  G.keys = {}; G.mouse.down = G.mouse.right = false; G.transitRide = true;
}
function beginRide() {
  const p = P(); ride.god = p.god; p.god = true; p.mesh.visible = false; p.vel.set(0, 0, 0); p.vy = 0;
  document.body.classList.add('cine');
  if (ride.kind === 'metro') {
    const d = ride.to; p.pos.set(d.sx, groundY(d.sx, d.sz), d.sz); p.heading = p.yaw = Math.atan2(d.ax, d.az); p.firstFrame = true;
    car.visible = true; drawLineMap(ride.from, ride.to);
    for (const [h, sit] of carPeople) animateHuman(h, 0, 0.1, false, sit ? 'sit' : 'walk');
    const ctx = audioCtx();
    if (ctx) {
      const s = ctx.createBufferSource(); s.buffer = audioNoise(); s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220; const g = ctx.createGain(); g.gain.value = 0.0001;
      g.gain.setTargetAtTime(0.22, ctx.currentTime, 0.4); s.connect(f); f.connect(g); g.connect(audioMaster()); s.start(); rumble = { s, g };
    }
    G.cine = metroCam;
  } else {
    boat.s = PIER.s; boat.v = 4; ride.a0 = Math.PI * 0.85;
    G.cine = cruiseCam;
  }
}
function endRide() {
  const p = P(); p.god = ride.god; p.mesh.visible = true; p.firstFrame = true; p.vel.set(0, 0, 0); p.vy = 0;
  if (ride.kind === 'metro') spawnPlayer(p, ride.to.sx, ride.to.sz, { look: false, min: 0 }); // off the road, facing open street
  if (ride.kind === 'cruise') { p.pos.set(PIER.x, groundY(PIER.x, PIER.z), PIER.z); p.heading = p.yaw = -Math.PI / 2; G.toast?.('游船靠岸，欢迎再来'); }
  document.body.classList.remove('cine'); car.visible = false; G.cine = null;
  if (rumble) { const ctx = audioCtx(), r = rumble; rumble = null; r.g.gain.setTargetAtTime(0, ctx.currentTime, 0.2); r.s.stop(ctx.currentTime + 1); }
}
const GUIDE = [[1, '欢迎乘坐黄浦江游船「海城号」，本次航程大约八十秒。'], [6, '左手边就是外滩，那座钟楼是海关大楼，整点会敲钟报时。'],
  [17, '外滩这排老洋行有一百多年历史了，以前这里是远东最热闹的码头。'], [28, '右手边对岸是陆家嘴，粉色球的那座就是明珠塔。'],
  [38, '前面是跨江大桥，我们在这里掉头。'], [52, '现在左手边是陆家嘴金融区，最高那座大厦有四百多米。'], [66, '晚上整点和半点有灯光秀，记得再来看看。'], [74, '航程马上结束，请带好随身物品，注意脚下。']];
function updateRide(dt) {
  const r = ride; r.t += dt;
  if (r.phase === 'in') { setFade(r.t / 0.5); if (r.t >= 0.5) { beginRide(); r.phase = 'go'; r.t = 0; } return; }
  if (r.phase === 'go') {
    setFade(1 - r.t / 0.5);
    if (r.kind === 'metro') {
      if (!r.chimed && r.t > r.dur - 2.6) { r.chimed = true; sfxTone(659, 0.5, 0.12, 'triangle'); setTimeout(() => sfxTone(523, 0.8, 0.12, 'triangle'), 380); G.subtitle?.('广播', `下一站 ${r.to.name}，到了。请从左侧车门下车。`, 3); }
      if ((r.clack = (r.clack || 0) - dt) <= 0) { r.clack = 0.55 * (r.t > r.dur - 1.5 ? 2 : 1); sfxNoise(0.07, 1100, 2, 0.05, 'bandpass'); }
    } else {
      while (r.line < GUIDE.length && r.t >= GUIDE[r.line][0]) G.subtitle?.('导游', GUIDE[r.line++][1], 6);
      const b = boat.g.position, p = P(), sx = b.x < 0 ? -86 : 86; // the hidden player walks along the promenade beside the boat, so the city streams in around it
      p.pos.set(sx, CURB, clamp(b.z, -530, 310)); p.vel.set(0, 0, 0); p.vy = 0;
    }
    if (r.t >= r.dur || (r.skip && r.t > 0.8)) { r.phase = 'out'; r.t = 0; }
    return;
  }
  if (r.phase === 'out') { setFade(r.t / 0.5); if (r.t >= 0.5) { endRide(); r.phase = 'done'; r.t = 0; } return; }
  setFade(1 - r.t / 0.5); if (r.t >= 0.5) { setFade(0); ride = null; G.transitRide = false; }
}
const _cp = new THREE.Vector3(), _cl = new THREE.Vector3();
function metroCam() {
  const r = ride, cam = G.camera; if (!r) return;
  const t = r.t, v = 26 * smooth(clamp((r.dur - t) / 2.2, 0, 1)) + 1; r.dist = (r.dist || 0) + v * G.dt;
  tunnelMove.position.z = -(r.dist % 12);
  cam.position.set(0.95 + Math.sin(t * 9) * 0.008, CAR_Y + 1.55 + Math.sin(t * 13) * 0.006, -7.2);
  cam.lookAt(_cl.set(-0.55, CAR_Y + 1.15, 6)); cam.fov = 62; cam.updateProjectionMatrix();
}
function cruiseCam() {
  const r = ride, cam = G.camera; if (!r) return;
  const t = r.t, b = boat.g.position, a = r.a0 + t * 0.075, rad = 36 + 8 * Math.sin(t * 0.11), h = 13 + 5 * Math.sin(t * 0.13);
  _cp.set(b.x + Math.cos(a) * rad, WATER_Y + h, b.z + Math.sin(a) * rad);
  _cp.x = clamp(_cp.x, -64, 64); // stay over the water, clear of the promenade lamps
  cam.position.lerp(_cp, r.t < 0.1 ? 1 : Math.min(1, G.dt * 3));
  cam.lookAt(_cl.set(b.x, b.y + 3, b.z)); cam.fov = 55; cam.updateProjectionMatrix();
}

// ================================================================ use / prompts / input
function nearKiosk() { const p = P().pos; for (const k of KIOSKS) if ((p.x - k.sx) ** 2 + (p.z - k.sz) ** 2 < 3.2 && p.y < 2) return k; return null; }
const nearPier = () => { const p = P().pos; return (p.x - PIER.x) ** 2 + (p.z - PIER.z) ** 2 < 5 && p.y < 2; };
function blocked(what) {
  if (G.mission) { G.toast?.(`任务进行中，暂时不能乘坐${what}`); return true; }
  if (G.wanted > 0) { G.toast?.(`你正被通缉，${what}不让上！`); return true; }
  return false;
}
function use() {
  if (ride || menu) return true;
  const k = nearKiosk();
  if (k) { if (!blocked('地铁')) openMenu(k); return true; }
  if (nearPier()) {
    if (blocked('游船')) return true;
    if (G.money < 50) { G.toast?.('钱不够，船票 ¥50'); return true; }
    G.money -= 50; G.toast?.('黄浦江游船 -¥50'); startRide({ kind: 'cruise', dur: 80 });
    return true;
  }
  return false;
}
function onKey(e) {
  if (!G.started || G.paused) return;
  if (menu) {
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (m) pick(+m[1] - 1);
    else if (e.code === 'KeyF' || e.code === 'Escape' || e.code === 'Enter') closeMenu();
    else return;
    e.preventDefault(); e.stopImmediatePropagation(); return;
  }
  if (ride) {
    if (e.code === 'Escape') return; // still pauses (P was removed everywhere so it cannot eat a cheat code)
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat && ride.phase === 'go') ride.skip = true;
  }
}
function onPointer(e) {
  if (!ride || !G.started || G.paused) return;
  e.stopImmediatePropagation(); if (ride.phase === 'go') ride.skip = true;
}

export const plugin = {
  name: 'transit',
  build(scene) {
    buildKiosks(scene); buildCarriage(scene); buildBoat(scene); buildShow(scene);
    for (const k of KIOSKS) BLIPS.push({ x: k.x, z: k.z, color: '#2f7bff', label: '地' });
    BLIPS.push({ x: PIER.x, z: PIER.z, color: '#ffd54f', label: '游' });
    (G.blipFns || (G.blipFns = [])).push(transitBlips);
  },
  init() {
    const prev = G.onUse; G.onUse = () => !!prev?.() || use();
    addEventListener('keydown', onKey, true);
    addEventListener('mousedown', onPointer, true); addEventListener('touchstart', onPointer, { capture: true, passive: true });
    const st = document.createElement('style');
    st.textContent = '#shop.metro{background:rgba(6,10,24,.88);border-color:rgba(70,130,255,.55)}#shop.metro .sh-t{color:#8fb6ff}#shop.metro .sh-i i{color:#ffd23b}';
    document.head.appendChild(st);
    show.t0 = G.time;
  },
  update(dt) {
    updateBoat(dt); updateShow(dt);
    if (ride) { updateRide(dt); return; }
    const p = P();
    if (menu && (p.vehicle || p.dead || G.mission || G.wanted > 0 || nearKiosk() !== menu.k)) closeMenu();
    if (menu || p.vehicle || p.dead || G.cutscene || G.usePrompt) return;
    const k = nearKiosk();
    if (k) G.usePrompt = `<kbd>F</kbd> 进入地铁站（${k.name}）`;
    else if (nearPier()) G.usePrompt = '<kbd>F</kbd> 乘坐黄浦江游船（¥50）';
  },
};
