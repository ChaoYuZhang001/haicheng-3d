// Chapters 7-12, the second half of the story:
//    7 暗夜潜入  sneak through a guarded bonded-warehouse yard and copy the ledger without being seen
//    8 押运      escort the armoured van carrying the witness across town while hit squads ram and shoot it
//    9 狙击      from the Customs House roof, pick off five gang bosses on the far bank before they get away
//   10 江上追击  chase a speedboat down the Huangpu and stop it without sinking the ledger it carries
//   11 死守面馆  hold the noodle shop against three waves until the police arrive
//   12 海城之巅  bring down a helicopter over Pudong and decide what happens to the man who betrayed your father
// Also builds the props these need (the warehouse yard, the Customs House rooftop lift, which stays usable in free roam).
import * as THREE from 'three';
import { G, clamp, angDiff, rpick } from './state.js';
import { Vehicle, TYPES, steerTo } from './vehicles.js';
import { Ped, LOOKS, WEAPONS } from './actors.js';
import { groundY, addBox, addCircle, collideCircle, raycastWorld, onRoad, parks, CURB, RIVER } from './world.js';
import { addPickup } from './fx.js';
import { sfx, playScore } from './audio.js';
import { ring, cpMat, say, talk, objective, dist, P, PP, later, clearTimers, spawnCar, spawnEnemy, npc, blipAt, crew, crewFire, tune } from './mkit.js';
import { makeGuard, clearGuards, takedownTarget, takedown, alarm } from './stealth.js';
import { playCutscene, stopCutscene, askChoice } from './cutscene.js';

const LIN = { skin: 0xf0d0b0, hair: 0x111111, top: 0xb33a3a, bottom: 0x111111, female: true, skirt: true };
const ZHOU = { skin: 0xdcb08a, hair: 0x333333, top: 0xeeeeee, jacket: 0x1b1b1b, bottom: 0x1b1b1b, glasses: true, female: false };
const WANG = { skin: 0xd2a17a, hair: 0x777777, top: 0x2d2d2d, bottom: 0x2d2d2d, female: false };
const GRAN = { skin: 0xe0b896, hair: 0x9a9a9a, top: 0x6b2e2e, bottom: 0x2a2a2a, female: true };
const WITNESS = { skin: 0xe8c4a0, hair: 0x222222, top: 0x5d7c4a, bottom: 0x2e2a26, female: false };
const SUIT = () => ({ top: 0xf2f2f2, jacket: rpick([0x1c1c22, 0x2a2622, 0x22262e, 0x3a2a2a]), bottom: 0x1c1c22, glasses: Math.random() < 0.6, female: false });
const free = (x, z, r, y = 0.5) => { const p = { x, z }; collideCircle(p, r, y); return Math.abs(p.x - x) < 1e-3 && Math.abs(p.z - z) < 1e-3; };
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- props
const YARD = { x0: 666, x1: 744, z0: 676, z1: 754 }; // the bonded-warehouse lot in the docks block at (705, 715)
const LAPTOP = { x: 684, z: 738.7 };
const LIFT = { street: { x: -114.5, z: -165 }, roof: { x: -123.8, z: -171 }, roofY: CURB + 30 };
const ROOF_ARRIVE = { x: -121, z: -165 }, STREET_ARRIVE = { x: -114.5, z: -160.5 };
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
function glow(color, night = 2.2, day = 0.5) { const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: day }); m.userData.nightGlow = night; m.userData.dayGlow = day; return m; }
// a box mesh, and (unless told not to) a collider of the same size; y is its centre
function box(scene, m, x, y, z, w, h, d, collide = true) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; scene.add(o);
  if (collide) addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y + h / 2, y - h / 2 < 1 ? -10 : y - h / 2);
  return o;
}
function textTex(text, { w = 512, h = 128, bg = '#0b1a2e', fg = '#ffffff', size = 56, border = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = border; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12); }
  g.fillStyle = fg; g.font = `bold ${size}px "PingFang SC","Microsoft YaHei",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function plane(scene, m, x, y, z, w, h, ry) { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(x, y, z); o.rotation.y = ry; scene.add(o); return o; }
function fenceTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#2f5d9e'; g.fillRect(0, 0, 64, 64);
  for (let x = 0; x < 64; x += 8) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 3, 64); g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x + 4, 0, 2, 64); }
  g.fillStyle = '#e8e8e4'; g.fillRect(0, 0, 64, 5); g.fillRect(0, 59, 64, 5);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
// corrugated site fencing (blocks movement and sight), axis-aligned
function fence(scene, m, x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0), h = 2.6, geo = new THREE.BoxGeometry(len, h, 0.12), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 2.6);
  const o = new THREE.Mesh(geo, m); o.position.set((x0 + x1) / 2, CURB + h / 2, (z0 + z1) / 2); o.rotation.y = -Math.atan2(z1 - z0, x1 - x0); o.castShadow = o.receiveShadow = true; scene.add(o);
  addBox(Math.min(x0, x1) - 0.1, Math.max(x0, x1) + 0.1, Math.min(z0, z1) - 0.1, Math.max(z0, z1) + 0.1, CURB + h);
}
function buildYard(scene) {
  const { x0, x1, z0, z1 } = YARD, fm = new THREE.MeshStandardMaterial({ map: fenceTex(), roughness: 0.55, metalness: 0.35 });
  // fence with the main gate in the north side and a torn panel in the east side
  for (const [a, b, c, d] of [[x0, z0, 679.4, z0], [688.6, z0, x1, z0], [x1, z0, x1, 678.6], [x1, 680.8, x1, z1], [x0, z1, x1, z1], [x0, z0, x0, z1]]) fence(scene, fm, a, b, c, d);
  const torn = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.4, 2.2), fm); torn.position.set(x1 + 0.68, CURB + 1.05, 679.7); torn.rotation.z = -0.5; scene.add(torn);
  const concrete = mat(0x9a978f, { roughness: 0.9 }), white = mat(0xe9e6dc, { roughness: 0.8 }), dark = mat(0x2a2d33);
  box(scene, concrete, 679.2, CURB + 1.5, z0, 0.6, 3, 0.6); box(scene, concrete, 688.8, CURB + 1.5, z0, 0.6, 3, 0.6);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.6, 0.12), new THREE.MeshStandardMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = 8; c.height = 64; const g = c.getContext('2d'); for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#d22' : '#eee'; g.fillRect(0, i * 8, 8, 8); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })() }));
  arm.position.set(688.8, CURB + 3.4, z0 + 0.2); arm.rotation.z = 0.12; scene.add(arm); // raised boom barrier
  box(scene, white, 692.2, CURB + 1.3, 679.3, 2.2, 2.6, 2.2); // gatehouse
  plane(scene, glow(0x9fd8ff, 1.2, 0.15), 692.2, CURB + 1.6, 678.18, 1.6, 0.7, Math.PI);
  plane(scene, new THREE.MeshStandardMaterial({ map: textTex('华盛保税仓库 · 闲人免进', { bg: '#f2f2ee', fg: '#b3121b', size: 50, border: '#b3121b' }) }), 672.5, CURB + 1.55, z0 - 0.08, 5.2, 1.1, Math.PI);
  // the site office where the ledger is kept: open doorway on its south side, desk, laptop, safe
  const H = 2.7, T = 0.15, y = CURB + H / 2;
  box(scene, white, 684, y, 737 + T / 2, 8, H, T);
  box(scene, white, 680 + T / 2, y, 738.75, T, H, 3.5); box(scene, white, 688 - T / 2, y, 738.75, T, H, 3.5);
  box(scene, white, 681.55, y, 740.5 - T / 2, 3.1, H, T); box(scene, white, 686.45, y, 740.5 - T / 2, 3.1, H, T);
  const roof = box(scene, dark, 684, CURB + H + 0.08, 738.75, 8.4, 0.16, 3.9, false); addBox(679.8, 688.2, 736.8, 740.7, CURB + H + 0.16, CURB + H);
  roof.castShadow = true;
  plane(scene, glow(0xffd9a0, 1.6, 0.25), 686.45, CURB + 1.6, 740.53, 1.8, 0.9, 0);
  box(scene, mat(0x6b4a2e), 684, CURB + 0.375, 737.6, 1.8, 0.75, 0.75);
  box(scene, mat(0x1c1d20), 684, CURB + 0.76, 737.6, 0.36, 0.02, 0.26, false);
  const scr = plane(scene, glow(0x7fe0ff, 2.5, 1.2), 684, CURB + 0.88, 737.5, 0.34, 0.22, 0); scr.rotation.x = -0.25;
  box(scene, mat(0x3a3d42, { metalness: 0.6, roughness: 0.4 }), 686.9, CURB + 0.45, 737.55, 0.7, 0.9, 0.6);
  box(scene, glow(0xfff0d0, 2, 0.6), 684, CURB + 2.6, 738.7, 0.8, 0.05, 0.2, false);
  // floodlights
  const pole = mat(0x55595f, { metalness: 0.6, roughness: 0.4 }), lamp = glow(0xfff2d0, 3, 0.3);
  for (const [x, z] of [[667.6, 752.4], [742.4, 752.4], [703.5, 677.6], [667.6, 700]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 7.5, 8), pole); p.position.set(x, CURB + 3.75, z); p.castShadow = true; scene.add(p);
    box(scene, lamp, x, CURB + 7.6, z, 0.9, 0.3, 0.5, false); addCircle(x, z, 0.16, CURB + 7.5);
  }
}
const liftMarks = [];
function buildLift(scene) {
  // street entrance on the Customs House's river face, and a lift kiosk on its roof against the clock tower
  plane(scene, new THREE.MeshStandardMaterial({ map: textTex('观景电梯 · 楼顶天台', { bg: '#1d1a14', fg: '#f1d48a', size: 52, border: '#c9a24a' }), emissive: 0xffffff, emissiveIntensity: 0.25 }), -117.93, CURB + 3.4, -165, 2.8, 0.7, Math.PI / 2);
  plane(scene, mat(0x2a2620, { metalness: 0.7, roughness: 0.3 }), -117.92, CURB + 1.3, -165, 1.8, 2.6, Math.PI / 2);
  const stone = mat(0xbdb5a2, { roughness: 0.85 });
  box(scene, stone, -126.1, LIFT.roofY + 1.3, -171, 1.8, 2.6, 4.2);
  plane(scene, mat(0x2a2620, { metalness: 0.7, roughness: 0.3 }), -125.18, LIFT.roofY + 1.2, -171, 1.4, 2.3, Math.PI / 2);
  const mk = new THREE.MeshBasicMaterial({ color: 0x5fd8ff, transparent: true, opacity: 0.35, depthWrite: false });
  for (const [p, y] of [[LIFT.street, CURB + 0.03], [LIFT.roof, LIFT.roofY + 0.03]]) {
    const d = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.85, 32).rotateX(-Math.PI / 2), mk); d.position.set(p.x, y, p.z); scene.add(d); liftMarks.push(d);
  }
}
// before initEnv (which collects the glowing materials)
export function buildStory(scene) { buildYard(scene); buildLift(scene); }

// ---------------------------------------------------------------- F: lift, takedown
function liftTo(p, y, yaw) {
  const pl = P(); G.fade?.(900); sfx('door');
  pl.pos.set(p.x, y + 0.01, p.z); pl.vel.set(0, 0, 0); pl.vy = 0; pl.yaw = pl.heading = yaw; pl.firstFrame = true;
}
G.onUse = () => {
  const p = P(); if (p.vehicle || p.dead || G.cutscene) return false;
  const g = G.mission?.takedownOk ? takedownTarget() : null;
  if (g) { takedown(g); return true; }
  if (dist(p.pos, LIFT.street.x, LIFT.street.z) < 1.5 && p.pos.y < 3) { liftTo(ROOF_ARRIVE, LIFT.roofY, Math.PI / 2); G.toast?.('海关大楼楼顶 · 按住右键用狙击枪开镜可以看得很远'); return true; }
  if (dist(p.pos, LIFT.roof.x, LIFT.roof.z) < 1.5 && Math.abs(p.pos.y - LIFT.roofY) < 2) { liftTo(STREET_ARRIVE, CURB, Math.PI / 2); return true; }
  return false;
};
export function updateStory(dt) {
  const p = P();
  for (const d of liftMarks) d.material.opacity = 0.25 + Math.sin(G.time * 3) * 0.1;
  let u = '';
  if (!p.vehicle && !p.dead && !G.cutscene) {
    if (G.mission?.takedownOk && takedownTarget()) u = '<kbd>F</kbd> 悄悄制服守卫';
    else if (dist(p.pos, LIFT.street.x, LIFT.street.z) < 1.5 && p.pos.y < 3) u = '<kbd>F</kbd> 乘电梯上海关大楼楼顶';
    else if (dist(p.pos, LIFT.roof.x, LIFT.roof.z) < 1.5 && Math.abs(p.pos.y - LIFT.roofY) < 2) u = '<kbd>F</kbd> 乘电梯下楼';
  }
  G.usePrompt = u;
}

// ---------------------------------------------------------------- shared AI bits
// drive a mission vehicle along waypoints at up to maxV, slowing for sharp corners; returns true at the last point
function cruise(v, s, dt, maxV) {
  const [tx, tz] = s.path[s.i], dx = tx - v.pos.x, dz = tz - v.pos.z, d = Math.hypot(dx, dz), last = s.i === s.path.length - 1;
  if (d < (last ? 6 : 9)) { if (last) { v.drive({ throttle: 0, steer: 0, brake: true }, dt); return true; } s.i++; return false; }
  let target = maxV;
  if (!last) { const [nx, nz] = s.path[s.i + 1], turn = Math.abs(angDiff(Math.atan2(dx, dz), Math.atan2(nx - tx, nz - tz))); if (turn > 0.4) target = Math.min(target, 7 + Math.max(0, d - 10) * 0.45); }
  else target = Math.min(target, 3 + d * 0.5);
  if (s.hold) target = 0;
  const ad = angDiff(v.heading, Math.atan2(dx, dz)), ai = v.ai || (v.ai = {});
  ai.stuck = clamp((ai.stuck || 0) + (target > 2 && v.speed < 1 ? dt : -dt * 2), 0, 5);
  if (ai.stuck > 2) { ai.reverseT = 1.3; ai.stuck = 0; }
  if (ai.reverseT > 0) { ai.reverseT -= dt; v.drive({ throttle: -1, steer: -Math.sign(ad), brake: false }, dt); return false; }
  v.drive({ throttle: v.speedF < target - 0.5 ? 1 : 0, steer: clamp(ad * 2, -1, 1), brake: v.speedF > target + 2 }, dt);
  return false;
}
// a hit-squad vehicle: chases `prey` (a vehicle), rams it, and its gunman shoots at it (or at you when you're closer)
function hitCar(type, x, z, heading, prey, weapon = 'smg', health = 750) {
  const v = spawnCar(type, x, z, heading, type === 'bike' ? 0x111111 : rpick([0x15151a, 0x2a2a30, 0x3a1010]));
  const d = crew(v, weapon); v.health = v.maxHealth = health;
  if (v.kind === 'bike') v.mount(d);
  v.missionAI = (vv, dt) => {
    const T = prey(), tp = T && !T.dead ? T.pos : PP(), tv = T && !T.dead ? T.vel : P().vel;
    const dd = dist(vv.pos, tp.x, tp.z), lead = Math.min(1.1, dd / 28);
    steerTo(vv, tp.x + tv.x * lead, tp.z + tv.z * lead, dt, 1);
    const pd = dist(vv.pos, PP().x, PP().z);
    if (Math.min(dd, pd) < 30 && Math.random() < dt * 2.2) crewFire(vv, pd < dd * 0.7 ? PP() : tp, 0.1);
  };
  return v;
}
const alive = (v) => v && !v.dead && v.health > 0;

// ================================================================ 7 · stealth
function yardGuards() {
  makeGuard(684, 680, null, { post: { heading: Math.PI, sweep: 0.8 } }); // at the gate, looking out
  makeGuard(670, 687, [[670, 687, 2.5, Math.PI / 2], [700, 687, 2.5, -Math.PI / 2]]); // north yard
  makeGuard(706.5, 690, [[706.5, 690, 2], [706.5, 741, 2]]); // lane beside the warehouse
  makeGuard(716.5, 741, [[716.5, 741, 2.5], [716.5, 682, 2.5]]); // container aisles
  makeGuard(730.5, 682, [[730.5, 682, 2.5], [730.5, 741, 2.5]]);
  makeGuard(708, 748, [[672, 748, 3, 0], [740, 748, 3, 0]]); // along the back fence, past the office
  makeGuard(739.5, 745, [[739.5, 745, 2.5, 0], [739.5, 687, 3, 0]]); // east lane (the torn panel is at its north end)
}
const CH7 = { title: '第七章 · 暗夜潜入', reward: 9000, giver: 6, stages: [
  { start(m) {
    m.lin = npc(635.5, 697, LIN, Math.PI);
    m.car = spawnCar('ev', 643.5, 702, 0, 0xf4f4f2);
    const t = talk([
      ['林静', '赵董的账本就锁在华盛的保税仓库里。这些年谁收过他们的钱，上面一笔一笔都记着。', 5.5],
      ['林静', '里面全是保安。千万别开枪——一有动静，他们会马上把账本烧掉。', 5],
      ['林静', '仓库东边的围挡破了一块，从那儿进去最安全。', 4],
      ['陈龙', '明白。悄悄进去，悄悄出来。', 3],
    ], 400);
    later(() => G.mission === m && G.toast?.('潜入：C 蹲下，守卫脚下的视野锥会变短 · 从背后靠近按 F 悄悄制服 · 头顶出现"?"说明他起疑了'), t - 1500);
    objective('潜入<b>华盛保税仓库</b>，找到<b>账本</b>（别被发现，别开枪）');
    yardGuards(); m.takedownOk = true;
    G.onAlarm = () => { if (G.mission === m && !m.copied) later(() => G.mission === m && !m.copied && G.failMission('你被发现了——账本被他们转移了'), 1400); };
  }, update(m) { m.blip = blipAt(LAPTOP.x, LAPTOP.z); return !P().vehicle && dist(P().pos, LAPTOP.x, LAPTOP.z) < 1.1; } },
  { start(m) { m.prog = 0; say('陈龙', '找到了。插上U盘，开始拷贝。', 2.5); sfx('pickup', 0.4); }, update(m, dt) {
    const at = dist(P().pos, LAPTOP.x, LAPTOP.z) < 1.6 && !P().vehicle;
    if (at) m.prog = Math.min(1, m.prog + dt / 5);
    objective(`正在拷贝账本… <b>${Math.floor(m.prog * 100)}%</b>${at ? '' : '（回到电脑前继续）'}`);
    if (m.prog >= 1) { m.copied = true; sfx('checkpoint'); return true; }
  } },
  { start(m) { objective('拷贝完成！原路离开，回到<b>林静</b>身边'); say('林静(耳机)', '数据收到了！快出来，别惊动他们。', 3.5); m.dest = ring(m.lin.pos.x, m.lin.pos.z - 2.5, 2.2, cpMat); }, update(m) {
    m.blip = blipAt(m.lin.pos.x, m.lin.pos.z, '#39d353');
    if (alarm.on && !m.loud) { m.loud = true; objective('被发现了！冲出去，回到<b>林静</b>身边'); }
    return dist(PP(), m.lin.pos.x, m.lin.pos.z - 2.5) < 3.2;
  } },
  { start(m) {
    G.scene.remove(m.dest); m.dest = null; m.takedownOk = false;
    const t = talk([
      ['林静', '拿到了！可是账本加了密，我得花几天时间破解。', 4.5],
      ['林静', '还有件事：王师傅来电话，那个证人明天出庭，华盛的残党到处在找他。', 5],
      ['陈龙', '我这就去老城厢。', 3],
    ]);
    m.endT = t / 1000;
  }, update(m, dt) { return (m.endT -= dt) <= 0; } },
], cleanup(m) { clearGuards(); G.onAlarm = null; m.takedownOk = false; m.lin?.remove(); if (m.car) m.car.keep = false; if (m.dest) G.scene.remove(m.dest); } };

// ================================================================ 8 · escort
const ROUTE8 = [[-206, 230], [-206, 110], [-206, 4], [-320, 4], [-426, 4], [-426, -52]];
const COURT = { x: -446, z: -52 };
const CH8 = { title: '第八章 · 押运', reward: 10000, giver: 7, stages: [
  { start(m) {
    m.wang = npc(-225, 258, WANG, Math.PI); m.witness = npc(-223.4, 258.6, WITNESS, Math.PI);
    m.van = tune(spawnCar('van', -205, 262, Math.PI, 0x3d5a3a), { max: 19, name: '押运车' });
    m.van.health = m.van.maxHealth = 2600; m.van.locked = true; m.van.mode = 'mission'; m.van.ai = {}; m.van.missionAI = () => {};
    m.car = spawnCar('suv', -205, 274, Math.PI, 0x1d2a3a);
    const t = talk([
      ['王师傅', '证人明天出庭指证华盛。可他们的残党放话了，要他活不到法院。', 5],
      ['王师傅', '警方派了辆押运车，我信不过——阿龙，你开车跟着，一路护送到人民广场的高级法院。', 5.5],
      ['证人', '……拜托了。', 2.5],
    ], 300);
    m.readyT = t / 1000;
    objective('上<b>车</b>，准备护送<b>押运车</b>');
  }, update(m, dt) {
    m.readyT -= dt;
    if (m.readyT < 1 && m.witness) { m.witness.remove(); m.witness = null; } // gets into the van
    m.blip = P().vehicle ? blipAt(m.van.pos.x, m.van.pos.z, '#39d353') : blipAt(m.car.pos.x, m.car.pos.z, '#3ba7ff');
    return m.readyT <= 0 && !!P().vehicle;
  } },
  { start(m) {
    m.s = { path: ROUTE8, i: 0 }; m.waves = 0; m.hit = []; m.lostT = 0;
    m.van.missionAI = (v, dt) => {
      const far = dist(v.pos, PP().x, PP().z);
      m.s.hold = far > 70 || (m.s.hold && far > 45); // waits for you to catch up
      m.arrived = cruise(v, m.s, dt, 19);
    };
    say('押运员(对讲机)', '押运车出发。跟紧点。', 3);
  }, update(m, dt) {
    const v = m.van;
    if (!alive(v)) return G.failMission('押运车被毁了，证人没能活下来');
    // hit squads: from behind, then head-on along the road west, then from the north on the last stretch
    if (m.waves === 0 && m.s.i >= 1) { m.waves = 1; m.hit.push(hitCar('sedan', -203, 345, Math.PI, () => m.van), hitCar('sedan', -209, 360, Math.PI, () => m.van)); say('陈龙', '后面有车追上来了！', 2.5); }
    if (m.waves === 1 && m.s.i >= 3) { m.waves = 2; m.hit.push(hitCar('sedan', -500, -2, Math.PI / 2, () => m.van), hitCar('suv', -515, 7, Math.PI / 2, () => m.van, 'smg', 900), hitCar('bike', -485, 2, Math.PI / 2, () => m.van, 'pistol', 450)); say('押运员(对讲机)', '前面！正面来了！', 2.5); }
    if (m.waves === 2 && m.s.i >= 5) { m.waves = 3; m.hit.push(hitCar('suv', -423, -170, 0, () => m.van, 'smg', 900), hitCar('sedan', -429, -185, 0, () => m.van)); say('王师傅(电话)', '最后一段了，撑住！', 2.5); }
    m.extraBlips = m.hit.filter(alive).map((h) => blipAt(h.pos.x, h.pos.z, '#ff3b3b'));
    m.blip = blipAt(v.pos.x, v.pos.z, '#39d353');
    const left = m.hit.filter(alive).length, cond = Math.max(0, Math.round(v.health / v.maxHealth * 100));
    objective(`护送<b>押运车</b>到人民广场 · 押运车 ${cond}%${left ? ` · 追兵 ${left}` : ''}${m.s.hold ? ' · <b>押运车在等你</b>' : ''}`);
    m.lostT = dist(v.pos, PP().x, PP().z) > 250 ? m.lostT + dt : 0;
    if (m.lostT > 8) return G.failMission('你把押运车跟丢了');
    return m.arrived && m.waves >= 3;
  } },
  { start(m) {
    m.van.missionAI = (v, dt) => v.drive({ throttle: 0, steer: 0, brake: true }, dt);
    for (const h of m.hit) if (alive(h)) { h.mode = 'free'; h.missionAI = null; }
    const w = m.witness2 = npc(m.van.pos.x - 3, m.van.pos.z, WITNESS, -Math.PI / 2);
    w.think = function (dt) { const dx = COURT.x - this.pos.x, dz = COURT.z - this.pos.z, d = Math.hypot(dx, dz); if (d > 1) { this.heading = this.nav(dx / d, dz / d, 1.6, dt); } else this.vel.set(0, 0, 0); this.physics(dt); };
    const t = talk([
      ['证人', '谢谢你……二十年前那个晚上，我也在场。', 4],
      ['证人', '除了赵董的人，还有一个人。我没看清他的脸，只记得他手上戴着一枚玉扳指。', 5.5],
      ['陈龙', '……玉扳指？', 2.5],
    ], 600);
    m.endT = t / 1000;
  }, update(m, dt) { m.blip = null; m.extraBlips = null; return (m.endT -= dt) <= 0; } },
], cleanup(m) {
  m.wang?.remove(); m.witness?.remove(); m.witness2?.remove(); m.extraBlips = null;
  if (m.van) { m.van.keep = false; m.van.mode = 'free'; m.van.locked = false; } if (m.car) m.car.keep = false;
  for (const h of m.hit || []) { h.keep = false; if (h.mode === 'mission') { h.mode = 'free'; h.missionAI = null; } }
} };

// ================================================================ 9 · sniper
const MEET = { x: 79, z: -169 }; // on the Pudong riverside promenade, across the river from the Customs House roof
const EXITS = [[175, -235], [176, -100], [125, -45], [125, -300]];
let tagMat = null;
function tagSprite() {
  tagMat ??= (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#ff2a2a'; g.strokeStyle = '#000'; g.lineWidth = 5; g.beginPath(); g.moveTo(10, 14); g.lineTo(54, 14); g.lineTo(32, 52); g.closePath(); g.stroke(); g.fill();
    return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true, sizeAttenuation: false });
  })();
  const s = new THREE.Sprite(tagMat); s.scale.set(0.028, 0.028, 1); s.position.y = 2.35; s.renderOrder = 6; return s;
}
// someone at the meeting: stands facing the circle until it all goes wrong, then runs for one of the side streets
function meetThink(dt) {
  if (this.dead) { this.deadT += dt; this.deadSlide(dt); if (this.tag) this.tag.visible = false; return; }
  this.tickWeapon(dt);
  if (this.stagT > 0) { this.stagT -= dt; this.vel.multiplyScalar(Math.exp(-dt * 5)); this.physics(dt); return; }
  if (!this.run) { this.move(0, 0, 0, dt); this.heading += angDiff(this.heading, this.faceH) * Math.min(1, dt * 3); }
  else { const dx = this.run[0] - this.pos.x, dz = this.run[1] - this.pos.z, d = Math.hypot(dx, dz) || 1; const hd = this.nav(dx / d, dz / d, 4.4, dt); this.heading += angDiff(this.heading, hd) * Math.min(1, dt * 8); }
  this.physics(dt); this.checkStuck(dt);
}
const CH9 = { title: '第九章 · 狙击', reward: 11000, giver: 8, stages: [
  { start(m) {
    m.zhou = npc(-114.5, -193, ZHOU, 0);
    m.gun = addPickup('sniper', -116.5, CURB, -188.5, 20);
    const t = talk([
      ['周老板', '（转着手上的玉扳指）阿龙，华盛剩下的五个头目今晚在对岸滨江碰头，商量怎么分赵董的地盘。', 6],
      ['周老板', '海关大楼楼顶视野最好。这把狙击枪你拿着——一个都别放跑。', 4.5],
      ['陈龙', '周叔，你这枚扳指……戴了很多年了吧？', 3.5],
      ['周老板', '你爸送的。去吧，别让他们跑了。', 3.5],
    ], 300);
    objective('拿上<b>狙击枪</b>');
    m.t0 = t;
  }, update(m) { m.blip = blipAt(-116.5, -188.5, '#3bd8ff'); return P().inv.includes('sniper'); } },
  { start(m) { objective('走到<b>海关大楼</b>门口，按 <kbd>F</kbd> 乘电梯上楼顶'); if (P().weapon !== 'sniper') P().setWeapon('sniper'); }, update(m) { m.blip = blipAt(LIFT.street.x, LIFT.street.z, '#5fd8ff'); return P().pos.y > LIFT.roofY - 1 && dist(P().pos, -135, -165) < 25; } },
  { start(m) {
    m.marks = []; m.guards = []; m.escaped = 0; m.panic = false; m.waitT = 0;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, x = MEET.x + Math.cos(a) * 1.7, z = MEET.z + Math.sin(a) * 1.7;
      const p = spawnEnemy(x, z, 'pistol', 100, i === 0 ? { top: 0x111111, jacket: 0xf0f0ec, bottom: 0xf0f0ec, glasses: true, female: false } : SUIT());
      p.farVis = 460; p.think = meetThink; p.faceH = Math.atan2(MEET.x - x, MEET.z - z); p.heading = p.faceH;
      p.tag = tagSprite(); p.mesh.add(p.tag); m.marks.push(p);
    }
    for (const [x, z] of [[84.5, -163.5], [74.5, -174]]) { const g = spawnEnemy(x, z, 'pistol', 80); g.farVis = 460; g.think = meetThink; g.faceH = -Math.PI / 2; m.guards.push(g); }
    say('周老板(电话)', '看到江对岸那几个穿西装的了吗？红色标记的五个，一个都别留。', 5);
    G.toast?.('按住右键开镜 · 滚轮调节倍率 · 开第一枪后他们会四散逃跑');
  }, update(m, dt) {
    const left = m.marks.filter((p) => !p.dead && !p.gone);
    // the first shot (or a long wait) and they scatter
    m.waitT += dt;
    if (!m.panic && (G.noise > 0.5 || m.marks.some((p) => p.dead || p.health < p.maxHealth) || m.waitT > 100)) {
      m.panic = true; if (m.waitT > 100) say('周老板(电话)', '他们要散了！快开枪！', 3);
      [...m.marks, ...m.guards].forEach((p, i) => { p.run = EXITS[(i + (Math.random() * 4 | 0)) % EXITS.length]; });
    }
    for (const p of left) if (dist(p.pos, MEET.x, MEET.z) > 100) { p.gone = true; p.tag.visible = false; p.keep = false; m.escaped++; G.toast?.(`一个头目跑掉了（${m.escaped}/2）`); }
    if (m.escaped >= 2) return G.failMission('两个头目跑掉了');
    const n = m.marks.filter((p) => p.dead).length;
    objective(`消灭江对岸的华盛头目（<b>${n}/5</b>）${m.escaped ? ` · 跑掉 ${m.escaped}` : ''}${P().pos.y < LIFT.roofY - 2 ? ' · 回到楼顶！' : ''}`);
    m.extraBlips = left.map((p) => blipAt(p.pos.x, p.pos.z, '#ff3b3b')); m.blip = null;
    return left.length === 0;
  } },
  { start(m) {
    m.extraBlips = null;
    const t = talk([
      ['周老板(电话)', '漂亮！从今往后，海城就是我们的了。', 4],
      ['陈龙', '……"我们"？', 2.5],
      ['林静(电话)', '陈龙，账本解开了。你一个人来十六铺码头——别告诉任何人，尤其是周老板。', 5.5],
    ], 1200);
    m.endT = t / 1000;
  }, update(m, dt) { return (m.endT -= dt) <= 0; } },
], cleanup(m) { m.zhou?.remove(); m.extraBlips = null; for (const p of [...(m.marks || []), ...(m.guards || [])]) { p.keep = false; if (p.tag) p.tag.visible = false; } } };

// ================================================================ 10 · river chase
function riverPath() { const out = []; for (let z = 200, k = 0; z <= 760; z += 70, k++) out.push([k % 2 ? 30 : -30, z]); return out; }
const CH10 = { title: '第十章 · 江上追击', reward: 12000, giver: 9, stages: [
  { start(m) {
    m.lin = npc(-79, 91, LIN, Math.PI);
    m.boat = spawnCar('boat', -67.7, 79, 0, 0xf4f4f2);
    m.target = tune(spawnCar('boat', -22, 118, 0, 0x1a1a1a), { max: 45, accel: 10 }); crew(m.target, 'smg'); m.target.health = m.target.maxHealth = 720;
    m.escort = tune(spawnCar('boat', 18, 132, 0, 0x7a1010), { max: 50 }); crew(m.escort, 'smg'); m.escort.health = m.escort.maxHealth = 480;
    m.path = riverPath(); m.pi = 0; m.go = false;
    m.target.missionAI = (v, dt) => {
      if (!m.go) { v.drive({ throttle: 0, steer: 0 }, dt); return; }
      const [tx, tz] = m.path[Math.min(m.pi, m.path.length - 1)];
      if (steerTo(v, tx, tz, dt, 1) < 18) m.pi++;
      if (dist(v.pos, PP().x, PP().z) < 55 && Math.random() < dt * 2.4) crewFire(v, PP(), 0.09, 1.1);
    };
    m.escort.missionAI = (v, dt) => {
      if (!m.go) { v.drive({ throttle: 0, steer: 0 }, dt); return; }
      const pv = P().vehicle, tp = PP(), tv = pv ? pv.vel : P().vel, d = dist(v.pos, tp.x, tp.z);
      if (Math.abs(tp.x) < RIVER - 3) steerTo(v, tp.x + tv.x * 0.6, tp.z + tv.z * 0.6, dt, 1);
      else steerTo(v, Math.sign(tp.x) * (RIVER - 8), tp.z, dt, 0.6);
      if (d < 42 && Math.random() < dt * 2.2) crewFire(v, tp, 0.1, 1.1);
    };
    if (!P().inv.includes('smg')) P().give('smg', 120); else P().give('smg', 60);
    const t = talk([
      ['林静', '账本最后一页，收款人代号叫"老周"。二十年前收了华盛的钱、把你爸的地契交出去的人……是周老板。', 6.5],
      ['陈龙', '……不可能。他是我爸的兄弟。', 3],
      ['林静', '证人说的那枚玉扳指，就是他手上那枚。我也希望不是他。', 4.5],
      ['林静', '更糟的是，他的人刚抢走了账本原件——就是江上那条黑色快艇！拿着这把冲锋枪，快追！', 5.5],
    ], 300);
    m.goT = t / 1000 - 4;
    objective('上<b>快艇</b>（码头边那条白色的）');
  }, update(m, dt) {
    m.goT -= dt;
    if (!m.go && (m.goT <= 0 || P().vehicle?.kind === 'boat')) { m.go = true; sfx('horn', 0.6, m.target.pos); }
    m.blip = P().vehicle?.kind === 'boat' ? blipAt(m.target.pos.x, m.target.pos.z, '#ff3b3b') : blipAt(m.boat.pos.x, m.boat.pos.z, '#3ba7ff');
    return m.go && P().vehicle?.kind === 'boat';
  } },
  { start(m) { say('陈龙', '别想跑！', 2); }, update(m) {
    const v = m.target;
    if (v.dead || v.sinking) return G.failMission('快艇沉了，账本也沉进了江底');
    if (v.pos.z > 742) return G.failMission('快艇逃出了江口');
    if (dist(v.pos, PP().x, PP().z) > 330) return G.failMission('你跟丢了快艇');
    m.blip = blipAt(v.pos.x, v.pos.z, '#ff3b3b');
    m.extraBlips = alive(m.escort) && !m.escort.sinking ? [blipAt(m.escort.pos.x, m.escort.pos.z, '#ff8a3b')] : null;
    objective(`追上黑色<b>快艇</b>，打坏它的引擎（射击或撞击） · 快艇船况 <b>${Math.max(0, Math.round((v.health - 260) / (v.maxHealth - 260) * 100))}%</b>`);
    if (v.health < 260) {
      v.dmgMul = 0; v.health = Math.max(v.health, 120); v.burning = false; // the engine dies; it must not sink with the ledger aboard
      const d = v.driver; v.driver = null; if (d) { d.vehicle = null; d.keep = false; d.dead = true; } v.missionAI = null; v.mode = 'free';
      sfx('crash', 0.6, v.pos); return true;
    }
  } },
  { start(m) { objective('快艇熄火了！靠过去，拿回<b>账本</b>'); say('陈龙', '引擎冒烟了……人都跳江了。', 3); }, update(m) {
    const v = m.target; m.blip = blipAt(v.pos.x, v.pos.z, '#39d353'); m.extraBlips = null;
    if (Math.random() < 0.3) G.fx.smoke(v.pos.clone().add(V3(0, 1.2, -2.6)), 0.3);
    if (dist(PP(), v.pos.x, v.pos.z) < 7) { sfx('pickup'); G.toast?.('拿回了账本原件'); return true; }
  } },
  { start(m) {
    m.blip = null;
    const t = talk([
      ['林静(电话)', '原件拿回来了？太好了！可周老板一定知道我们知道了……', 4.5],
      ['林静(电话)', '阿婆！他会对阿婆下手！我先过去，你快回面馆！', 4],
    ], 500);
    m.endT = t / 1000;
  }, update(m, dt) { return (m.endT -= dt) <= 0; } },
], cleanup(m) {
  m.lin?.remove(); m.extraBlips = null;
  for (const v of [m.boat, m.target, m.escort]) if (v) { v.keep = false; v.locked = false; if (v.mode === 'mission') { v.mode = 'free'; v.missionAI = null; } }
} };

// ---------------------------------------------------------------- bits for 11-12
const hush = () => { const s = document.getElementById('subtitle'); if (s) s.style.opacity = 0; };
// the nearest open spot to (x, z), so nobody is placed inside a lamp post or a tree
function freeNear(x, z, r = 0.45) {
  if (free(x, z, r)) return [x, z];
  for (let k = 1; k <= 30; k++) { const a = k * 2.4, d = 0.5 + k * 0.3, xx = x + Math.cos(a) * d, zz = z + Math.sin(a) * d; if (free(xx, zz, r)) return [xx, zz]; }
  return [x, z];
}
function dropPickup(p) { if (p && !p.dead) { p.active = false; p.mesh.visible = false; G.scene.remove(p.mesh); p.dead = true; } }
function patrolCar(x, z, h, to) {
  const v = spawnCar('police', x, z, h); v.siren = true; v.mode = 'mission'; v.locked = true; v.ai = {};
  const s = { path: [to], i: 0 }; v.missionAI = (vv, dt) => cruise(vv, s, dt, 20); return v;
}

// ================================================================ 11 · the noodle shop
const SHOP = { x: -307.5, z: -40 };
// what the attackers go for while nobody stops them: the shop front
const shopFront = { pos: new THREE.Vector3(SHOP.x, CURB, SHOP.z), vel: new THREE.Vector3(), dead: false, vehicle: null, speed: 0, crouched: () => false };
// each wave: cars that drive up from one side, stop short of the shop and let their crew out
const WAVES11 = [
  [{ from: [-325, -215, 0], to: [-325, -78], n: 3 }],
  [{ from: [-315, 118, Math.PI], to: [-315, -4], n: 3 }, { from: [-470, 5, Math.PI / 2], to: [-338, 5], n: 3 }],
  [{ from: [-325, -235, 0], to: [-325, -72], n: 3 }, { from: [-315, 128, Math.PI], to: [-315, -8], n: 4, boss: true }],
];
const WAVE_CALL = [['林静(屋里)', '南边来车了！', 2.5], ['林静(屋里)', '北边和西边都有！小心！', 3], ['林静(屋里)', '是黑虎帮的"疯狗"！他拿着霰弹枪，别让他靠近！', 4]];
const MADDOG = { skin: 0xd8a882, hair: 0x111111, top: 0x8a1212, jacket: 0x151515, bottom: 0x151515, glasses: true, female: false };
function stockShop(m) {
  for (const p of m.packs || []) dropPickup(p);
  m.packs = [addPickup('health', -309.3, CURB, -35.5), addPickup('armor', -309.3, CURB, -44.5), addPickup('smg', -309.5, CURB, -40, 90)];
}
// a raider walks up to the shop front and smashes it, until you come into view (or hurt him): then he fights you
function raiderThink(dt) {
  if (this.dead || this.target !== shopFront) return Ped.prototype.think.call(this, dt);
  this.tickWeapon(dt);
  if (this.stagT > 0) { this.stagT -= dt; this.vel.multiplyScalar(Math.exp(-dt * 5)); this.physics(dt); return; }
  const pl = P(), pp = PP();
  if ((this.spotT = (this.spotT || 0) - dt) <= 0) {
    this.spotT = 0.4;
    if (!pl.dead && this.pos.distanceTo(pp) < 13 && this.los(pp, 1.1)) { this.mood = 'fight'; this.target = pl; this.smashing = false; return; }
  }
  const tx = SHOP.x, tz = SHOP.z + (this.slot || 0), dx = tx - this.pos.x, dz = tz - this.pos.z, d = Math.hypot(dx, dz) || 1;
  if (d > 1.2) { const hd = this.nav(dx / d, dz / d, d > 12 ? 5 : 3, dt); this.heading += angDiff(this.heading, hd) * Math.min(1, dt * 8); this.smashing = false; }
  else {
    this.move(0, 0, 0, dt); this.smashing = true;
    this.heading += angDiff(this.heading, Math.PI / 2) * Math.min(1, dt * 6); // facing the shop window (east)
    if ((this.smashT = (this.smashT || 0) - dt) <= 0) { this.smashT = 0.7 + Math.random() * 0.5; this.punchT = 0.3; sfx('crash', 0.35, this.pos); }
  }
  this.physics(dt); this.checkStuck(dt);
}
function raidCar(m, def) {
  const [x, z, h] = def.from;
  const v = spawnCar(def.boss ? 'suv' : rpick(['sedan', 'van', 'suv']), x, z, h, rpick([0x15151a, 0x2a2a30, 0x3a1010]));
  crew(v, 'pistol'); v.def = def; v.age = 0; v.health = v.maxHealth = 900;
  const s = { path: [def.to], i: 0 };
  v.missionAI = (vv, dt) => {
    if (vv.unloaded) { vv.drive({ throttle: 0, steer: 0, brake: true }, dt); return; }
    vv.age += dt;
    if (cruise(vv, s, dt, 17) || vv.age > 30 || vv.health < vv.maxHealth * 0.3) unload(m, vv);
  };
  m.cars.push(v);
}
// the crew jumps out on the side facing the shop
function unload(m, v) {
  v.unloaded = true; v.locked = false;
  if (v.driver) { v.driver.remove(); v.driver = null; }
  if (v.dead) return;
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz, rz = fx;
  const side = Math.sign((SHOP.x - v.pos.x) * rx + (SHOP.z - v.pos.z) * rz) || 1, n = v.def.n;
  for (let k = 0; k < n; k++) {
    const along = (k - (n - 1) / 2) * 1.5, out = (v.t.W / 2 + 0.9) * side;
    let x = v.pos.x + rx * out + fx * along, z = v.pos.z + rz * out + fz * along;
    if (!free(x, z, 0.4)) { x = v.pos.x - rx * out + fx * along; z = v.pos.z - rz * out + fz * along; }
    const boss = v.def.boss && k === 0;
    const e = spawnEnemy(x, z, boss ? 'shotgun' : rpick(['pistol', 'smg', 'pistol']), boss ? 300 : 75, boss ? MADDOG : undefined);
    e.mood = 'fight'; e.target = shopFront; e.think = raiderThink; e.slot = (m.foes.length % 5 - 2) * 1.3;
    if (boss) { e.armor = 100; m.boss = e; later(() => G.mission === m && !e.dead && say('疯狗', '老太婆的破店，今天给我砸了！', 3), 600); }
    m.foes.push(e);
  }
  sfx('door', 0.8, v.pos);
}
const CH11 = { title: '第十一章 · 死守面馆', reward: 14000, giver: 10, stages: [
  { start(m) {
    m.gran = npc(...freeNear(-305.6, -37.2), GRAN, Math.PI); m.lin = npc(...freeNear(-307.6, -36.4), LIN, Math.PI);
    m.cars = []; m.foes = []; stockShop(m);
    const t = talk([
      ['李阿婆', '阿龙，你来啦。小林都跟我说了……老周他，唉。', 4.5],
      ['林静', '周老板的人已经在路上了。我劝阿婆先躲一躲，她不肯走。', 4.5],
      ['李阿婆', '这家店是我跟你爸妈一起开起来的。我活了七十多年，什么场面没见过？', 5],
      ['陈龙', '阿婆，你和林静进里屋，把门锁好。外面交给我。', 4],
    ], 300);
    m.prepT = t / 1000;
    objective('和<b>阿婆</b>、<b>林静</b>说话');
  }, update(m, dt) { m.blip = blipAt(SHOP.x, SHOP.z, '#39d353'); return (m.prepT -= dt) <= 0; } },
  { start(m) {
    m.gran.remove(); m.lin.remove(); m.gran = m.lin = null; sfx('door'); // inside, door locked
    m.hp = 100; m.wave = 0; m.breakT = 6; m.active = false;
    G.toast?.('守住面馆：敌人会冲到店门口砸店，你在附近时他们会先冲你来 · 店门口有补给');
  }, update(m, dt) {
    m.blip = blipAt(SHOP.x, SHOP.z, '#39d353');
    if (dist(PP(), SHOP.x, SHOP.z) > 220) return G.failMission('你丢下了阿婆的面馆');
    if (!m.active) {
      m.breakT -= dt;
      objective(`守住<b>阿婆的面馆</b> · 第 ${m.wave + 1}/3 波 <b>${Math.ceil(m.breakT)}</b> 秒后到 · 面馆完好 <b>${Math.ceil(m.hp)}%</b>`);
      if (m.breakT <= 0) { m.active = true; for (const d of WAVES11[m.wave]) raidCar(m, d); later(() => G.mission === m && say(...WAVE_CALL[m.wave]), 2500); }
      return false;
    }
    let drain = 0;
    for (const e of m.foes) { if (e.dead) continue; if (e.smashing) drain += 2.4; else if (dist(e.pos, SHOP.x, SHOP.z) < 14) drain += 0.4; }
    if (drain > 0 && !m.warned) { m.warned = true; say('李阿婆(屋里)', '阿龙！他们在砸门！', 2.5); }
    m.hp -= drain * dt;
    if (m.hp <= 0) return G.failMission('面馆被砸烂了');
    const cars = m.cars.filter((v) => !v.unloaded && alive(v)), foes = m.foes.filter((e) => !e.dead);
    const coming = cars.reduce((a, v) => a + v.def.n, 0);
    m.extraBlips = [...cars.map((v) => blipAt(v.pos.x, v.pos.z, '#ff8a3b')), ...foes.map((e) => blipAt(e.pos.x, e.pos.z, '#ff3b3b'))];
    objective(`守住<b>阿婆的面馆</b> · 第 ${m.wave + 1}/3 波 · 敌人 <b>${foes.length + coming}</b> · 面馆完好 <b>${Math.ceil(m.hp)}%</b>${foes.some((e) => e.smashing) ? ' · <b>有人在砸店！</b>' : ''}`);
    if (cars.length || foes.length) return false;
    m.wave++; m.active = false; m.breakT = 9; m.warned = false; m.extraBlips = null;
    if (m.wave >= WAVES11.length) return true;
    stockShop(m); sfx('checkpoint'); G.toast?.('这一波打退了！店门口补充了补给');
    return false;
  } },
  { start(m) {
    m.blip = null; m.extraBlips = null; G.setWanted?.(0);
    m.police = [patrolCar(-325, -230, 0, [-325, -62]), patrolCar(-315, 150, Math.PI, [-315, -16])];
    m.gran = npc(...freeNear(-305.6, -37.2), GRAN, Math.PI); m.lin = npc(...freeNear(-307.6, -36.4), LIN, Math.PI);
    const t = talk([
      ['李阿婆', '阿龙……没伤着吧？', 3],
      ['王师傅(电话)', '警察到了！阿龙，周老板要跑——他的直升机刚从陆家嘴起飞。', 5],
      ['王师傅(电话)', '我在人民广场停机坪弄到一架直升机，快过来！', 4],
      ['林静', '去吧。这一次，别让他跑了。', 3],
    ], 1500);
    m.endT = t / 1000;
  }, update(m, dt) { return (m.endT -= dt) <= 0; } },
], cleanup(m) {
  m.gran?.remove(); m.lin?.remove(); m.extraBlips = null;
  for (const p of m.packs || []) dropPickup(p);
  for (const e of m.foes || []) { e.keep = false; if (!e.dead) e.remove(); }
  for (const v of [...(m.cars || []), ...(m.police || [])]) {
    v.keep = false; v.locked = false;
    if (v.driver && v.driver !== P()) { v.driver.remove(); v.driver = null; }
    if (v.mode === 'mission') { v.mode = 'free'; v.missionAI = null; }
  }
} };

// ================================================================ 12 · finale
const PAD = { x: -483, z: -25 };
// Zhou circles the Huangpu on a racetrack: up the Pudong side, round, down the Bund side, clear of every building
const TRK = { x: 44, z0: -420, z1: 230 }, TRK_S = TRK.z1 - TRK.z0, TRK_HALF = Math.PI * TRK.x, TRK_LEN = 2 * (TRK_S + TRK_HALF);
function trackAt(s) {
  s = ((s % TRK_LEN) + TRK_LEN) % TRK_LEN; const R = TRK.x;
  if (s < TRK_S) return { x: R, z: TRK.z0 + s, h: 0 };
  if ((s -= TRK_S) < TRK_HALF) { const a = s / R; return { x: R * Math.cos(a), z: TRK.z1 + R * Math.sin(a), h: Math.atan2(-Math.sin(a), Math.cos(a)) }; }
  if ((s -= TRK_HALF) < TRK_S) return { x: -R, z: TRK.z1 - s, h: Math.PI };
  s -= TRK_S; const a = Math.PI + s / R;
  return { x: R * Math.cos(a), z: TRK.z0 + R * Math.sin(a), h: Math.atan2(-Math.sin(a), Math.cos(a)) };
}
const heliAt = (x, z) => G.vehicles.find((v) => v.kind === 'heli' && !v.dead && !v.sinking && dist(v.pos, x, z) < 15);
// a clear stretch of riverside promenade on the bank nearest (x, z), long enough for a helicopter lying along it
function landingSpot(x, z) {
  const lx = (Math.sign(x) || 1) * 79, z0 = clamp(z, -390, 200);
  for (let k = 0; k < 50; k++) {
    const zz = z0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 5;
    if (free(lx, zz, 2.2) && free(lx, zz + 4.2, 1.8) && free(lx, zz - 4.2, 1.8)) return { x: lx, z: zz };
  }
  return { x: lx, z: z0 };
}
function zhouFly(m, v, dt) {
  if (!(dt > 0)) return;
  if (v.health < 320) { v.health = Math.max(v.health, 200); v.dmgMul = 0; v.burning = false; m.hitDown = true; }
  if (m.crash) return crashFly(m, v, dt);
  const far = dist(v.pos, PP().x, PP().z) > 380; // he dawdles until you catch up
  m.spd += ((far ? 13 : 27) - m.spd) * Math.min(1, dt * 0.6);
  m.s += m.spd * dt;
  const q = trackAt(m.s), y = 80 + 9 * Math.sin(m.s / 150);
  v.vel.set((q.x - v.pos.x) / dt, 0, (q.z - v.pos.z) / dt); // what the airframe's nose-down and bank read
  v.yawV = clamp(angDiff(v.heading, q.h) / dt, -2, 2);
  v.pos.set(q.x, y, q.z); v.heading = q.h; v.rotor = 1; v.air = true; v.accF = 0;
  const tp = PP(); // the gunner in the open door
  if (!P().dead && v.pos.distanceTo(tp) < 150 && Math.random() < dt * 1.3) crewFire(v, tp, 0.05, 0.6);
}
// tail rotor shot away: it spins down onto the promenade, trailing smoke and fire
function crashFly(m, v, dt) {
  const L = m.land, dx = L.x - v.pos.x, dz = L.z - v.pos.z, d = Math.hypot(dx, dz), gy = groundY(L.x, L.z);
  if (m.landed) {
    v.rotor = Math.max(0, v.rotor - dt / 5); v.vel.set(0, 0, 0); v.yawV = 0; v.air = false;
    if (Math.random() < 0.35) G.fx.smoke(v.pos.clone().add(V3(0, 2.4, 0)), 0.15);
    return;
  }
  const sp = Math.min(17, 3 + d * 0.6), step = Math.min(d, sp * dt);
  if (d > 0.01) { v.pos.x += dx / d * step; v.pos.z += dz / d * step; }
  const hgt = v.pos.y - gy, eta = Math.max(0.6, d / sp);
  v.pos.y = Math.max(gy, v.pos.y - Math.max(2.5, hgt / eta) * dt);
  // spinning while high; straightens out along the promenade for the last few metres
  if (hgt > 12) { v.yawV = 2.2 * clamp(hgt / 30, 0.4, 1); v.heading += v.yawV * dt; }
  else { const goal = Math.round(v.heading / Math.PI) * Math.PI; v.yawV = angDiff(v.heading, goal) * 2; v.heading += v.yawV * dt; }
  v.vel.set(d > 0.01 ? dx / d * sp : 0, 0, d > 0.01 ? dz / d * sp : 0); v.rotor = Math.max(0.55, v.rotor - dt * 0.05); v.air = true;
  if (Math.random() < 0.7) G.fx.smoke(v.pos.clone().add(V3(0, 2.6, 0)), 0.12, 2);
  if (Math.random() < 0.5) G.fx.fire(v.pos.clone().add(V3(0, 2.4, 0)));
  if (hgt < 0.05 && d < 0.6) {
    m.landed = true; v.pos.y = gy; v.vel.set(0, 0, 0); v.yawV = 0; v.air = false; v.heading = Math.round(v.heading / Math.PI) * Math.PI;
    sfx('crash', 1, v.pos); sfx('explosion', 0.6, v.pos); G.fx.sparks(v.pos.clone().add(V3(0, 0.5, 0)));
    G.shake = Math.max(G.shake || 0, 0.6 * Math.max(0, 1 - dist(PP(), v.pos.x, v.pos.z) / 120));
  }
}
function giveUp(m, z) {
  z.gaveUp = true; z.god = true; z.missionEnemy = false; z.setWeapon('fist'); z.mood = 'idle'; z.target = null; z.leaveCover?.();
  z.think = function (dt) {
    if (this.dead) { this.deadT += dt; this.deadSlide(dt); return; }
    this.vel.set(0, 0, 0); this.crouch = true; this.aiming = false;
    const pp = PP(); this.heading += angDiff(this.heading, Math.atan2(pp.x - this.pos.x, pp.z - this.pos.z)) * Math.min(1, dt * 3);
    this.physics(dt);
  };
  say('周老板', '别开枪！别开枪……我投降！', 3); G.toast?.('周老板投降了');
}
// the ending's last shots: the Bund from Pudong, Lujiazui from the Bund, then up over the river
const cityShots = () => [
  { dur: 7, from: [88, 5, -238], to: [88, 8, -192], look: [-130, 26, -215], lookTo: [-130, 30, -185], fov: 50 },
  { dur: 7, from: [-84, 4, -130], to: [-84, 7, -178], look: [250, 150, -200], lookTo: [250, 170, -225], fov: 52 },
  { dur: 9, from: [0, 90, 260], to: [0, 150, 120], look: [120, 90, -230], lookTo: [80, 70, -260], fov: 55 },
];
const ENDING_LINES = {
  A: [
    ['陈龙', '周叔，下辈子……别再做兄弟了。', 2.6],
    ['陈龙(旁白)', '那一夜之后，华盛垮了，黑虎帮也散了。', 4.5],
    ['陈龙(旁白)', '报纸上只有一行字：浦江夜袭，一名商人身亡，凶手不明。', 5.5],
    ['陈龙(旁白)', '二十年的债，我亲手讨回来了。可这座城里，再也没有人叫我一声"阿龙"。', 6.5],
    ['陈龙(旁白)', '海城的灯还是那么亮。只是从那天起，我再也看不清它了。', 6],
  ],
  B: [
    ['陈龙', '你欠我爸的，让法律跟你算。', 3.5],
    ['周老板', '……你跟你爸一样倔。', 3],
    ['王师傅(电话)', '警察到了。阿龙，你做得对。', 3.5],
    ['陈龙(旁白)', '三个月后，华盛集团案开庭。账本、证人、二十年前的地契，一样不少。', 6],
    ['陈龙(旁白)', '周老板被判了无期。阿婆的面馆重新开张，那天整条街的人都来了。', 6],
    ['陈龙(旁白)', '海城还是那个海城。只是这一回，它欠我们的，都还回来了。', 6],
  ],
};
function ask(m) {
  if (m.asked) return; m.asked = true; hush();
  askChoice('怎么处置周老板？', ['亲手了结他（复仇）', '交给法律（法网）'], (i) => { m.choice = i; });
}
const CH12 = { title: '终章 · 海城之巅', reward: 20000, giver: 11, stages: [
  { start(m) {
    m.wang = npc(...freeNear(-470, -13.4), WANG, Math.PI);
    m.heli = heliAt(PAD.x, PAD.z); if (!m.heli) { m.heli = spawnCar('heli', PAD.x, PAD.z, 0, 0x1d3f7a); m.ownHeli = true; }
    m.heli.health = m.heli.maxHealth = 2000; m.heli.locked = false;
    P().give('smg', 150); P().give('rifle', 120);
    m.zv = spawnCar('heli', TRK.x, -95, 0, 0x111214); crew(m.zv, 'rifle');
    m.zv.health = m.zv.maxHealth = 900; m.zv.farVis = 800; m.zv.rotor = 1;
    m.s = TRK_S * 0.5; m.spd = 13; m.zv.missionAI = (v, dt) => zhouFly(m, v, dt);
    const t = talk([
      ['王师傅', '警队借我的直升机，油加满了。周老板的直升机在黄浦江上空兜圈子，等接应他出海的游艇。', 6],
      ['王师傅', '二十年前那晚，我欠你爸一条命。', 3.5],
      ['王师傅', '去吧，阿龙。把他带回来——怎么处置，你说了算。', 4.5],
      ['陈龙', '王叔，帮我照顾好阿婆。', 3],
    ], 300);
    m.readyT = t / 1000;
    objective('听<b>王师傅</b>说');
  }, update(m, dt) {
    m.blip = blipAt(m.heli.pos.x, m.heli.pos.z, '#3ba7ff'); m.extraBlips = [blipAt(m.zv.pos.x, m.zv.pos.z, '#ff3b3b')];
    return (m.readyT -= dt) <= 0 || P().vehicle === m.heli;
  } },
  { start(m) {
    m.time = 300; G.timer = m.time;
    G.toast?.('直升机：W/S 前后 · A/D 转向 · 空格上升 · Shift 下降 · 按住左键用冲锋枪或步枪扫射');
  }, update(m, dt) {
    m.time -= dt; G.timer = m.time;
    if (m.time <= 0) return G.failMission('游艇接走了周老板，他逃出了海城');
    const v = m.zv, inHeli = P().vehicle?.kind === 'heli';
    m.blip = blipAt(v.pos.x, v.pos.z, '#ff3b3b'); m.extraBlips = inHeli ? null : [blipAt(m.heli.pos.x, m.heli.pos.z, '#3ba7ff')];
    const pct = Math.max(0, Math.round((v.health - 320) / (v.maxHealth - 320) * 100));
    objective(`${inHeli ? '追上' : '坐<b>直升机</b>追上'}<b>周老板</b>的直升机，把它打下来 · 机身 <b>${pct}%</b>`);
    return !!m.hitDown;
  } },
  { start(m) {
    G.timer = null; const v = m.zv; m.crash = true; m.extraBlips = null;
    m.land = landingSpot(v.pos.x, v.pos.z + Math.cos(v.heading) * 45);
    say('周老板(无线电)', '尾桨被打坏了！要掉下去了——！', 3);
    sfx('explosion', 0.7, v.pos); G.fx.explosion(v.pos.clone().add(V3(0, 1.5, 0)), 0.6);
  }, update(m) {
    m.blip = blipAt(m.zv.pos.x, m.zv.pos.z, '#ff3b3b');
    objective('周老板的直升机冒着烟，朝江边栽了下去……');
    return !!m.landed;
  } },
  { start(m) {
    const L = m.land, side = Math.sign(L.x) || 1;
    if (m.zv.driver) { m.zv.driver.remove(); m.zv.driver = null; }
    const at = ([dx, dz]) => freeNear(L.x + dx, L.z + dz);
    const z = m.zhou = spawnEnemy(...at([-side * 2.6, 1]), 'rifle', 420, ZHOU);
    z.farVis = 300; z.mood = 'fight'; z.target = P();
    const base = z.onDamage;
    z.onDamage = (n, from) => { base(n, from); if (!z.gaveUp && z.health < 150) { z.health = Math.max(z.health, 40); giveUp(m, z); } };
    m.guards = [[2.5, 6.5], [-2.5, 6.5], [2.5, -6.5], [-2.5, -6.5]].map((o) => {
      const g = spawnEnemy(...at(o), rpick(['smg', 'rifle']), 90); g.farVis = 300; g.mood = 'fight'; g.target = P(); return g;
    });
    say('陈龙', '他掉在江边了！', 2.5);
    later(() => G.mission === m && !z.gaveUp && say('周老板', '阿龙！你非要赶尽杀绝吗？给我打！', 3.5), 2800);
  }, update(m) {
    const z = m.zhou, left = m.guards.filter((g) => !g.dead);
    m.extraBlips = left.map((g) => blipAt(g.pos.x, g.pos.z, '#ff3b3b'));
    m.blip = blipAt(z.pos.x, z.pos.z, z.gaveUp ? '#39d353' : '#ff3b3b');
    if (left.length) objective(`消灭<b>周老板</b>的保镖（还剩 <b>${left.length}</b>）`);
    else if (!z.gaveUp) objective('制服<b>周老板</b>（打到他认输）');
    else objective('走到<b>周老板</b>面前');
    return !left.length && z.gaveUp && !P().vehicle && P().pos.distanceTo(z.pos) < 4.5;
  } },
  { start(m) {
    const p = P(), z = m.zhou; G.setWanted?.(0); p.god = true; m.blip = null; m.extraBlips = null;
    for (const e of G.peds) if (!e.dead && e !== z && e.mood === 'fight' && e.role !== 'cop' && e.pos.distanceTo(p.pos) < 70) { e.mood = 'flee'; e.fleeFrom = p; }
    p.vel.set(0, 0, 0); p.crouch = false;
    const a = p.pos, b = z.pos, dl = Math.hypot(b.x - a.x, b.z - a.z) || 1, ux = (b.x - a.x) / dl, uz = (b.z - a.z) / dl;
    p.heading = p.yaw = Math.atan2(ux, uz);
    const gun = ['pistol', 'smg', 'rifle', 'shotgun'].find((w) => p.inv.includes(w)); if (gun) p.setWeapon(gun);
    // the wide two-shot goes on whichever side has more room
    const mid = V3((a.x + b.x) / 2, a.y + 1.2, (a.z + b.z) / 2);
    const room = (s) => raycastWorld(mid, V3(-uz * s, 0.1, ux * s).normalize(), 7);
    const s = room(1) >= room(-1) ? 1 : -1, rx = -uz * s, rz = ux * s;
    m.rx = rx; m.rz = rz;
    m.cut = playCutscene([
      { dur: 7, from: [a.x - ux * 1.9 + rx * 0.75, a.y + 1.75, a.z - uz * 1.9 + rz * 0.75], to: [a.x - ux * 1.5 + rx * 0.62, a.y + 1.7, a.z - uz * 1.5 + rz * 0.62], look: [b.x, b.y + 0.9, b.z], fov: 42, fovTo: 36 },
      { dur: 7, from: [b.x + ux * 1.25 - rx * 0.8, b.y + 0.75, b.z + uz * 1.25 - rz * 0.8], to: [b.x + ux * 1.05 - rx * 0.7, b.y + 0.7, b.z + uz * 1.05 - rz * 0.7], look: [a.x, a.y + 1.6, a.z], fov: 44, fovTo: 40 },
      { dur: 40, from: [mid.x + rx * 6, mid.y + 1.2, mid.z + rz * 6], to: [mid.x + rx * 5.2 + ux * 1.5, mid.y + 0.8, mid.z + rz * 5.2 + uz * 1.5], look: [mid.x, mid.y - 0.1, mid.z], fov: 46 },
    ], { hold: true, skip: false, onKey: (code) => {
      if (G.choosing) { const i = { Digit1: 0, Numpad1: 0, Digit2: 1, Numpad2: 1 }[code]; if (i != null) G.choosing(i); return true; }
      if (!m.asked && m.cut.t > 1.5) { clearTimers(); ask(m); } // any key: skip to the choice
      return true;
    } });
    const t = talk([
      ['周老板', '阿龙……二十年前，华盛开的价，够我在海城重新活一回。', 5],
      ['周老板', '你爸死活不肯卖地。我只是把地契交了出去……我没想到他们会下死手。', 5.5],
      ['陈龙', '他把你当亲兄弟。', 3],
      ['周老板', '这些年我一直在补偿你！面馆、王师傅的修车铺，哪一样不是我在照应？', 5],
      ['林静(耳机)', '陈龙，账本原件和证人都在，够他把牢底坐穿。……你自己决定。', 5],
    ], 600);
    later(() => G.mission === m && ask(m), t);
  }, update(m) { return m.choice != null; } },
  { start(m) {
    const p = P(), z = m.zhou, revenge = m.choice === 0, a = p.pos.clone(), b = z.pos.clone();
    G.ending = revenge ? 'A' : 'B'; G.endingName = revenge ? '结局一 · 以血还血' : '结局二 · 法网恢恢';
    const mid = V3((a.x + b.x) / 2, a.y, (a.z + b.z) / 2), rx = m.rx, rz = m.rz;
    const ux = b.x - a.x, uz = b.z - a.z, ul = Math.hypot(ux, uz) || 1;
    const side = Math.sign(b.x) || 1;
    const shots = [
      { dur: 4.2, from: [mid.x + rx * 3.4, mid.y + 1.5, mid.z + rz * 3.4], to: [mid.x + rx * 3.0, mid.y + 1.45, mid.z + rz * 3.0], look: [mid.x, mid.y + 1.15, mid.z], fov: 40 },
      revenge
        ? { dur: 6, from: [mid.x + rx * 4, mid.y + 2, mid.z + rz * 4], to: [mid.x + rx * 12 - ux / ul * 4, mid.y + 12, mid.z + rz * 12 - uz / ul * 4], look: [mid.x, mid.y + 0.6, mid.z], fov: 45, fovTo: 50 }
        : { dur: 6, from: [side * 80, b.y + 1.6, b.z - 16], to: [side * 81, b.y + 1.8, b.z - 13], look: [side * 99, b.y + 0.8, b.z - 2], lookTo: [mid.x, mid.y + 1, mid.z], fov: 48 },
      ...cityShots(),
    ];
    const tEnd = talk(ENDING_LINES[G.ending], 300) / 1000;
    const total = shots.reduce((s, x) => s + x.dur, 0);
    if (total < tEnd + 7) shots[shots.length - 1].dur += tEnd + 7 - total;
    const T = shots.reduce((s, x) => s + x.dur, 0), cityAt = shots[0].dur + shots[1].dur;
    if (!revenge) m.police = [patrolCar(side * 100 - side * 5, b.z - 75, 0, [side * 95, b.z - 8]), patrolCar(side * 100 + side * 5, b.z + 75, Math.PI, [side * 105, b.z + 8])];
    playScore();
    stopCutscene(true);
    playCutscene(shots, {
      card: G.endingName, cardAt: tEnd + 0.4, cardFor: T - tEnd - 0.7,
      tick: (t) => {
        if (revenge && !m.fired && t > 3.1) { // the shot, off the end of his line
          m.fired = true;
          const dir = V3(b.x - a.x, 0.1, b.z - a.z).normalize(), o = a.clone().add(V3(dir.x * 0.6, 1.45, dir.z * 0.6));
          sfx(m.gunSfx || 'pistol', 1); G.fx.flash(o, 8, 0xffbb66, 0.06); G.fx.muzzle(o, dir, 1); G.shake = 0.15;
          z.god = false; z.missionEnemy = true; z.damage(9999, p, dir);
        }
        if (!revenge && !m.holstered && t > 1) { m.holstered = true; p.setWeapon('fist'); }
        if (!revenge && !m.takenAway && t > cityAt) { m.takenAway = true; z.remove(); }
      },
      onEnd: () => { m.fin = true; },
    });
    m.gunSfx = WEAPONS[p.weapon]?.sfx;
  }, update(m) { return !!m.fin; } },
], cleanup(m) {
  const p = P(); p.god = false; G.timer = null; m.extraBlips = null;
  if (G.cutscene) stopCutscene(true);
  if (G.choosing) { G.choosing = null; const c = document.getElementById('choice'); if (c) c.style.display = 'none'; }
  m.wang?.remove();
  if (m.zv) {
    if (m.zv.driver) { m.zv.driver.remove(); m.zv.driver = null; }
    if (!m.landed) m.zv.remove(); // flew off
    else { m.zv.keep = false; m.zv.mode = 'free'; m.zv.missionAI = null; m.zv.locked = false; }
  }
  for (const g of m.guards || []) { g.keep = false; if (!g.dead) g.remove(); }
  if (m.zhou) { m.zhou.keep = false; if (!m.zhou.dead) m.zhou.remove(); }
  for (const v of m.police || []) { v.keep = false; v.locked = false; if (v.mode === 'mission') { v.mode = 'free'; v.missionAI = null; } }
  if (m.heli && m.ownHeli) m.heli.keep = false;
} };

export const CHAPTERS2 = [CH7, CH8, CH9, CH10, CH11, CH12];
