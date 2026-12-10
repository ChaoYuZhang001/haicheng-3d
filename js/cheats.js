// Cheat codes, typed during play (no on-screen menu). Letters are buffered; a code fires when the last letters typed match it.
// Two vehicles exist only here: a tank (drives like a heavy car, turret follows the camera, left mouse fires a shell)
// and a jet (flies like a plane: W/S throttle, A/D bank-and-turn, Space/Shift pitch up/down, needs speed to stay up).
// On touch devices, G.cheat('TANK') runs a code from the browser console or a URL like ?cheat=TANK.
import * as THREE from 'three';
import { G, clamp, angDiff } from './state.js';
import { TYPES, MODEL_EXT, Vehicle } from './vehicles.js';
import { WEAPONS } from './actors.js';
import { groundY, collideCircle, raycastWorld, RIVER, bridgeAt } from './world.js';
import { sfx, sfxNoise, sfxTone } from './audio.js';

TYPES.tank = { L: 7.2, W: 3.5, H: 2.4, r: 0.45, accel: 7, max: 22, grip: 12, mass: 12, name: '主战坦克', cheat: true };
TYPES.jet = { kind: 'heli', L: 14, W: 10, H: 3.6, r: 0.3, accel: 18, max: 140, grip: 1, mass: 3, name: '喷气式战机', jet: true, cheat: true };

// ------------------------------------------------------------ models (generic designs, no markings)
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.25, ...o });
function tankModel() {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const hull = M(0x4d5a3a), dark = M(0x1d211a, { roughness: 0.95 }), metal = M(0x3d4530, { metalness: 0.5 });
  const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; return b; };
  body.add(box(3.1, 0.9, 6.8, hull, 0, 0.95, 0));
  const glacis = box(3.1, 0.6, 1.4, hull, 0, 1.05, 3.4); glacis.rotation.x = -0.5; body.add(glacis);
  for (const s of [-1, 1]) {
    body.add(box(0.75, 1.0, 7.0, dark, s * 1.45, 0.55, 0)); // tracks
    body.add(box(0.8, 0.12, 7.0, hull, s * 1.45, 1.1, 0)); // side skirt top
    body.add(box(0.06, 0.75, 6.4, hull, s * 1.86, 0.75, 0)); // side skirt
  }
  const wheels = [];
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 12).rotateZ(Math.PI / 2), metal); w.position.set(s * 1.45, 0.45, -2.6 + i * 1.04); body.add(w); wheels.push(w); }
  const turret = new THREE.Group(); turret.position.set(0, 1.4, -0.3); body.add(turret);
  turret.add(box(2.4, 0.75, 3.2, hull, 0, 0.38, 0));
  const front = box(2.2, 0.6, 0.9, hull, 0, 0.35, 1.8); front.rotation.x = -0.25; turret.add(front);
  turret.add(box(0.8, 0.35, 0.8, metal, 0.6, 0.9, -0.6)); // commander's hatch
  const gun = new THREE.Group(); gun.position.set(0, 0.42, 1.9); turret.add(gun);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.2, 10).rotateX(Math.PI / 2), metal); barrel.position.z = 2.6; gun.add(barrel);
  const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.5, 10).rotateX(Math.PI / 2), metal); brake.position.z = 5.1; gun.add(brake);
  return { root, body, wheels, extra: { turret, gun }, paint: hull };
}
function jetModel() {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const skin = M(0x8a929b, { metalness: 0.55, roughness: 0.4 }), dark = M(0x2a2e33), glass = new THREE.MeshPhysicalMaterial({ color: 0x1a2a38, metalness: 0.9, roughness: 0.05, clearcoat: 1 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0 });
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 12, 14).rotateX(Math.PI / 2), skin); fus.position.y = 1.6; body.add(fus);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.6, 14).rotateX(Math.PI / 2), skin); nose.position.set(0, 1.6, 7.3); body.add(nose);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10).scale(1, 0.8, 2.4), glass); canopy.position.set(0, 2.25, 3.6); body.add(canopy);
  const wingShape = new THREE.Shape(); wingShape.moveTo(0, 2.2); wingShape.lineTo(5.2, -1.6); wingShape.lineTo(5.2, -2.6); wingShape.lineTo(0, -2.2); wingShape.lineTo(0, 2.2);
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.16, bevelEnabled: false }).rotateX(Math.PI / 2);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(wingGeo, skin); w.scale.x = s; w.position.set(0, 1.55, -0.6); body.add(w);
    const t = new THREE.Mesh(wingGeo, skin); t.scale.set(s * 0.42, 1, 0.42); t.position.set(0, 1.6, -5.2); body.add(t);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 2.2), skin); fin.position.set(s * 0.8, 2.7, -5.0); fin.rotation.set(0.35, 0, s * 0.35); body.add(fin);
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 2.6), dark); intake.position.set(s * 1.0, 1.35, 1.8); body.add(intake);
  }
  const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.6, 0.9, 14).rotateX(Math.PI / 2), dark); noz.position.set(0, 1.6, -6.3); body.add(noz);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.55, 3, 12).rotateX(-Math.PI / 2), glow); flame.position.set(0, 1.6, -8.1); body.add(flame);
  for (const z of [4.2, -1.8]) for (const s of (z > 0 ? [0] : [-1, 1])) { const g = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2), dark); g.position.set(s * 1.4, 0.6, z); body.add(g); const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 10).rotateZ(Math.PI / 2), dark); wh.position.set(s * 1.4, 0.3, z); body.add(wh); }
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root, body, wheels: [], extra: { flame, glow }, paint: skin };
}
MODEL_EXT.tank = tankModel; MODEL_EXT.jet = jetModel;

// ------------------------------------------------------------ tank: heavy car physics, crushes cars, turret follows the camera
const _v = new THREE.Vector3(), _d = new THREE.Vector3();
const baseDrive = Vehicle.prototype.drive, baseSync = Vehicle.prototype.sync, baseDamage = Vehicle.prototype.damage;
Vehicle.prototype.drive = function (inp, dt) {
  if (this.type === 'jet') return driveJet(this, inp, dt);
  const r = baseDrive.call(this, inp, dt);
  if (this.type === 'tank' && !this.dead) {
    // anything in the way gets crushed
    for (const o of G.vehicles) {
      if (o === this || o.dead || o.kind === 'heli' || o.kind === 'boat') continue;
      if (Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z) < 4.6) { o.damage(900 * dt * Math.max(1, this.speed), this.driver === G.player ? G.player : 'crash'); o.vel.addScaledVector(_v.set(o.pos.x - this.pos.x, 0, o.pos.z - this.pos.z).normalize(), 6 * dt); }
    }
  }
  return r;
};
Vehicle.prototype.sync = function () {
  if (this.type === 'jet') return syncJet(this);
  const r = baseSync.call(this);
  if (this.type === 'tank') {
    const e = this.model.extra, P = G.player;
    if (P.vehicle === this) {
      // turret turns toward the camera's facing; the gun elevates with the pitch
      const want = P.yaw - this.heading;
      e.turret.rotation.y += angDiff(e.turret.rotation.y, want) * Math.min(1, (G.dt || 0.016) * 2.5);
      e.gun.rotation.x = clamp(-P.pitch * 0.6 + 0.05, -0.35, 0.12);
    }
  }
  return r;
};
Vehicle.prototype.damage = function (n, src) { if (this.type === 'tank') n *= 0.12; if (this.cheatGod) return; return baseDamage.call(this, n, src); };

function tankFire(v) {
  if ((v.gunT || 0) > G.time) return; v.gunT = G.time + 1.6;
  const e = v.model.extra; e.gun.updateWorldMatrix(true, true);
  const o = new THREE.Vector3(0, 0, 5.4).applyMatrix4(e.gun.matrixWorld), dir = new THREE.Vector3(0, 0, 1).transformDirection(e.gun.matrixWorld);
  const hitD = Math.min(raycastWorld(o, dir, 260), 260);
  // nearest vehicle or person along the line ends the shell early
  let best = hitD;
  for (const c of [...G.vehicles, ...G.peds]) { if (c === v || c.dead || c.vehicle) continue; _v.copy(c.pos).sub(o); const t = _v.dot(dir); if (t < 0 || t > best) continue; _d.copy(o).addScaledVector(dir, t); if (_d.distanceTo(c.pos) < (c.t ? 2.4 : 1.2)) best = t; }
  const hit = o.clone().addScaledVector(dir, best);
  G.fx.tracer(o, hit); G.fx.flash?.(o); G.fx.explosion(hit, 1.4); G.shake = 0.8;
  sfx('explosion', 1, hit); sfxTone(48, 0.6, 0.9, 'sine', -20);
  G.onExplosion?.(hit, 9, G.player);
}

// ------------------------------------------------------------ jet: simple arcade flight model
// reuses the helicopter kind (entering, HUD altitude, camera distance), with its own physics
function driveJet(v, inp, dt) {
  const p = v.pos, piloted = !!v.driver && !v.dead;
  v.thr = clamp((v.thr || 0) + (piloted ? (inp.throttle || 0) * dt * 0.6 : -dt), 0, 1);
  const floor = Math.max(groundY(p.x, p.z), Math.abs(p.x) < RIVER && bridgeAt(p.z) === null ? -2 : 0);
  const onGround = p.y <= floor + 0.4;
  v.pitchA = v.pitchA || 0; v.roll = v.roll || 0;
  const up = piloted ? (inp.up ? 1 : 0) - (inp.down ? 1 : 0) : 0, st = piloted ? inp.steer || 0 : 0;
  // forward speed: thrust minus drag; below ~28 m/s the wings stop lifting
  v.spd = clamp((v.spd || 0) + (v.thr * 22 - (v.spd || 0) * 0.24 - (onGround && v.thr < 0.05 ? 18 : 0)) * dt - Math.sin(v.pitchA) * 9.8 * dt, 0, 140);
  const lift = clamp((v.spd - 22) / 20, 0, 1);
  v.roll += ((onGround ? 0 : -st * 0.9) - v.roll) * Math.min(1, dt * 2.5);
  const pitchT = onGround ? (up > 0 && lift > 0.4 ? 0.18 : 0) : up * 0.7;
  v.pitchA += (pitchT - v.pitchA) * Math.min(1, dt * (onGround ? 3 : 1.8));
  if (onGround) v.heading += st * dt * clamp(2.5 - v.spd * 0.05, 0.3, 2.5) * (v.spd > 1 ? 1 : 0);
  else v.heading += -v.roll * dt * 0.9 * clamp(v.spd / 40, 0.3, 1.2);
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading), cp = Math.cos(v.pitchA);
  v.vel.set(fx * v.spd * cp, 0, fz * v.spd * cp);
  let vy = Math.sin(v.pitchA) * v.spd - (1 - lift) * 9.8 * (onGround ? 0 : 1.2);
  if (v.dead) vy = Math.min(vy, -12);
  p.x += v.vel.x * dt; p.z += v.vel.z * dt; p.y += vy * dt;
  if (p.y > 900) p.y = 900;
  if (p.y < floor) {
    const fall = -vy; p.y = floor; if (v.pitchA < 0) v.pitchA = 0;
    if (fall > 9 || (Math.abs(v.roll) > 0.5 && v.spd > 20)) v.damage((fall + v.spd * 0.3) * 40, 'crash');
  }
  // buildings: a hard hit at speed wrecks it
  const c = { x: p.x, z: p.z }, hit = collideCircle(c, 3, p.y + 1.5);
  if (hit && v.spd > 15) { v.damage(v.spd * 30, 'crash'); v.spd *= 0.3; p.x = c.x; p.z = c.z; G.shake = 1; sfx('crash'); }
  v.air = p.y > floor + 0.5; v.speedF = v.spd; v.vy = vy; v.yawV = -v.roll; v.rotor = 1;
  if (v === G.player.vehicle) jetSound(v);
}
function syncJet(v) {
  const m = v.mesh; m.position.copy(v.pos);
  m.rotation.order = 'YXZ'; m.rotation.set(-(v.pitchA || 0), v.heading, v.roll || 0);
  const e = v.model.extra; e.glow.opacity = (v.thr || 0) * 0.9; e.flame.scale.set(1, 1, 0.4 + (v.thr || 0));
}
let jetT = 0;
function jetSound(v) { if ((jetT -= G.dt || 0.016) > 0) return; jetT = 0.18; sfxNoise(0.3, 300 + (v.thr || 0) * 900, 0.6, 0.06 + (v.thr || 0) * 0.14, 'bandpass'); }
// the jet is fast: let the camera sit further back and look along the nose
const bindCam = () => {
  const P = G.player; if (!P || P._jetCam) return; P._jetCam = true;
  const base = P.updateCamera.bind(P);
  P.updateCamera = (dt) => {
    const v = P.vehicle;
    if (v?.type === 'jet' && P.lookT > 0.8) { P.yaw += angDiff(P.yaw, v.heading) * Math.min(1, dt * 3); P.pitch += ((0.12 - (v.pitchA || 0) * 0.6) - P.pitch) * Math.min(1, dt * 2); }
    base(dt);
    if (v?.type === 'jet') { const cam = G.camera; _v.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); cam.position.addScaledVector(_v, 10); cam.position.y += 2.5; cam.lookAt(v.pos.x, v.pos.y + 2, v.pos.z); }
  };
};

// ------------------------------------------------------------ codes
const spawnNear = (type) => {
  const P = G.player, f = P.vehicle ? P.vehicle.pos : P.pos, a = P.yaw;
  if (P.vehicle) P.exitVehicle?.();
  let x = f.x + Math.sin(a) * (type === 'jet' ? 16 : 8), z = f.z + Math.cos(a) * (type === 'jet' ? 16 : 8);
  const q = { x, z }; collideCircle(q, type === 'jet' ? 6 : 3.5); x = q.x; z = q.z;
  const v = new Vehicle(type, undefined, x, z, a); v.pos.y = groundY(x, z) + (type === 'jet' ? 0.1 : 0); v.parked = true; v.cheat = true; v.sync();
  return v;
};
const giveAll = () => { const P = G.player; for (const w of Object.keys(WEAPONS)) { if (w === 'fist') continue; if (!P.inv.includes(w)) P.inv.push(w); P.ammo[w] = Math.max(P.ammo[w] || 0, (WEAPONS[w].mag || 1) * 12); } };
const CODES = {
  TANK: ['坦克已就位', () => spawnNear('tank')],
  FLYJET: ['战机升空 · W/S 油门 · A/D 转弯 · 空格拉起 · Shift 俯冲', () => {
    // the city has no runway, so the jet starts in the air with you at the controls
    const P = G.player, v = spawnNear('jet'); v.pos.y = Math.max(v.pos.y, 140); v.spd = 60; v.thr = 0.7; v.parked = false; v.sync();
    P.pos.copy(v.pos); P.tryEnter();
    if (P.vehicle !== v) { v.driver = P; v.mode = 'player'; P.vehicle = v; P.mesh.visible = false; }
  }],
  CHOPPER: ['直升机已就位', () => spawnNear('heli')],
  SPEEDBOAT: ['快艇已就位（在江边用）', () => spawnNear('boat')],
  SUPERCAR: ['超跑已就位', () => spawnNear('super')],
  MONEY: ['+¥100,000', () => { G.money += 100000; }],
  GUNS: ['全武器 + 弹药', giveAll],
  HEALTH: ['生命和护甲已满', () => { const P = G.player; P.health = 100; P.armor = 100; if (P.vehicle) P.vehicle.health = P.vehicle.maxHealth; }],
  GODMODE: [null, () => { const P = G.player; P.god = !P.god; return P.god ? '无敌：开' : '无敌：关'; }],
  CLEAN: ['通缉已清除', () => G.setWanted?.(0)],
  WANTED: ['通缉 +1 星', () => G.setWanted?.(Math.min(5, (G.wanted || 0) + 1))],
  NOPOLICE: [null, () => { G.noPolice = !G.noPolice; if (G.noPolice) G.setWanted?.(0); return G.noPolice ? '警察不再追捕：开' : '警察不再追捕：关'; }],
  NIGHT: ['切换到夜晚', () => { G.settings.timeMode = 'fast'; G.clock = 22; }],
  DAYTIME: ['切换到白天', () => { G.settings.timeMode = 'fast'; G.clock = 12; }],
  SUNNY: ['天气：晴', () => G.setWeather ? G.setWeather('clear', true) : (G.weather.target = 0, G.weather.rain = 0)],
  STORM: ['天气：暴雨', () => G.setWeather ? G.setWeather('storm', true) : (G.weather.target = 1, G.weather.rain = 1)],
  FIXCAR: ['车辆已修好', () => { const v = G.player.vehicle; if (v) { v.health = v.maxHealth; v.burning = false; } }],
  CARGOD: [null, () => { const v = G.player.vehicle; if (!v) return '先上一辆车'; v.cheatGod = !v.cheatGod; return v.cheatGod ? '这辆车无敌：开' : '这辆车无敌：关'; }],
};
G.cheatCodes = Object.keys(CODES);
G.cheat = (code) => {
  const c = CODES[String(code).toUpperCase()]; if (!c || !G.started) return false;
  const msg = c[1]() ?? null; const text = typeof msg === 'string' ? msg : c[0];
  G.toast?.('秘籍已启用：' + (text || code)); sfxTone(880, 0.12, 0.25, 'triangle'); setTimeout(() => sfxTone(1320, 0.18, 0.25, 'triangle'), 110);
  G.cheated = true; return true;
};
let buf = '';
export const plugin = {
  name: 'cheats',
  init() { bindCam(); const q = /[?&]cheat=([A-Za-z,]+)/.exec(location.search); if (q) { const t = setInterval(() => { if (!G.started || G.cutscene || G.cine) return; clearInterval(t); setTimeout(() => q[1].split(',').forEach((c) => G.cheat(c)), 1500); }, 500); } }, // waits for the menu and the opening to finish
  key(code) {
    if (code.startsWith('Key')) {
      buf = (buf + code.slice(3)).slice(-12);
      for (const k of G.cheatCodes) if (buf.endsWith(k)) { buf = ''; G.cheat(k); break; }
    }
    // tank gun on the left mouse button is handled in update; nothing here swallows normal keys
    return false;
  },
  update() {
    const P = G.player, v = P.vehicle;
    if (G.noPolice && G.wanted > 0) G.setWanted(0);
    if (v?.type === 'tank' && G.mouse.down) { tankFire(v); G.mouse.down = false; }
  },
};
