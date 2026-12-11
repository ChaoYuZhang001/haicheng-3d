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
  const tube = new THREE.Group(); gun.add(tube); // barrel and muzzle brake slide back together on recoil
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.2, 10).rotateX(Math.PI / 2), metal); barrel.position.z = 2.6; tube.add(barrel);
  const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.5, 10).rotateX(Math.PI / 2), metal); brake.position.z = 5.1; tube.add(brake);
  return { root, body, wheels, extra: { turret, gun, tube }, paint: hull };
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
      e.gun.rotation.x = clamp((P.pitch - 0.18) * 0.8, -0.35, 0.12); // the driving camera rests at pitch 0.18: barrel level there, raise it by looking up
      G.turretRate = Math.abs(e.turret.rotation.y - (this.turY ?? e.turret.rotation.y)) / (G.dt || 0.016); this.turY = e.turret.rotation.y; // drives the traverse servo sound
    }
    // recoil: the tube slams back 0.9 m and runs out again; the hull rocks back a little
    const k = this.kick || 0; e.tube.position.z = -0.9 * k; this.model.body.rotation.x = -0.05 * k;
    if (k > 0) this.kick = Math.max(0, k - (G.dt || 0.016) * 2.2);
  }
  return r;
};
Vehicle.prototype.damage = function (n, src) { if (this.type === 'tank') n *= 0.12; if (this.cheatGod) return; return baseDamage.call(this, n, src); };

// ------------------------------------------------------------ tank gun: a real shell with flight time, a blast at the muzzle, a crater where it lands
// Everything here is made once in initGun (4 shells, 16 scorch marks, one aim ring); firing and flight allocate nothing.
const RELOAD = 1.6, SHELL_V = 140, SHELL_G = 3, SHELL_LIFE = 2.4, BLAST_R = 9;
const SHELLS = [], _n = { nx: 0, ny: 1, nz: 0 }, _o = new THREE.Vector3(), _dir = new THREE.Vector3(), _t = new THREE.Vector3(), _up = new THREE.Vector3(0, 0, 1), _ob = new THREE.Object3D();
const BLAME = { lastAttacker: null }; // G.onExplosion credits kills to src.lastAttacker
let scorch, scorchN = 0, ring, ringT = 0, ringOn = false;
const SCORCH = 16;
function initGun(scene) {
  const core = new THREE.MeshBasicMaterial({ color: 0xffe7a0, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const geo = new THREE.CylinderGeometry(0.1, 0.03, 1, 6).rotateX(Math.PI / 2).translate(0, 0, -0.5); // tail behind the nose, length scaled per frame
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(geo, core); m.visible = false; m.frustumCulled = false; scene.add(m); SHELLS.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, m }); }
  // scorch: a dark burnt disc with a ragged edge (deterministic, no random at build time)
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(8,6,5,0.95)'); g.addColorStop(0.45, 'rgba(20,16,12,0.85)'); g.addColorStop(0.8, 'rgba(40,32,24,0.35)'); g.addColorStop(1, 'rgba(40,32,24,0)');
  x.fillStyle = g; x.beginPath();
  for (let a = 0; a <= 64; a++) { const t = a / 64 * Math.PI * 2, r = 50 + 9 * Math.sin(t * 5) + 5 * Math.sin(t * 13 + 1); x.lineTo(64 + Math.cos(t) * r, 64 + Math.sin(t) * r); }
  x.fill();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  scorch = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), SCORCH);
  scorch.count = 0; scorch.frustumCulled = false; scorch.renderOrder = 1; scene.add(scorch);
  // aim ring: where the shell will land, drawn over everything so it reads at range
  ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 28), new THREE.MeshBasicMaterial({ color: 0xff7a2e, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
  ring.renderOrder = 10; ring.visible = false; ring.frustumCulled = false; scene.add(ring);
  G.tankShells = SHELLS; G.tankScorch = scorch; // read by the test harness
}
function muzzleRay(v) {
  const e = v.model.extra; e.gun.updateWorldMatrix(true, false);
  _o.set(0, 0, 5.5).applyMatrix4(e.gun.matrixWorld); _dir.set(0, 0, 1).transformDirection(e.gun.matrixWorld);
}
function tankFire(v) {
  if ((v.gunT || 0) > G.time) return false;
  v.gunT = G.time + RELOAD; v.kick = 1; v.readyClick = false;
  muzzleRay(v);
  const s = SHELLS.find((x) => !x.on) || SHELLS[0];
  s.on = true; s.life = SHELL_LIFE; s.p.copy(_o); s.v.copy(_dir).multiplyScalar(SHELL_V); s.v.x += v.vel.x; s.v.z += v.vel.z; s.m.visible = true;
  // muzzle: white-hot core, a big flash, side jets from the muzzle brake and a ring of blast smoke
  const fx = G.fx, q = G.settings?.quality ?? 1;
  fx.muzzle(_o, _dir, 4); fx.flash(_o, 40, 0xffc070, 0.14);
  fx.emit(_o, { x: _dir.x * 6, y: _dir.y * 6, z: _dir.z * 6 }, [1, 0.9, 0.6], 1, 2.6, 0.09);
  const rx = _dir.z, rz = -_dir.x; // sideways from the barrel
  for (let i = 0; i < 6; i++) { const sd = i & 1 ? 1 : -1; fx.emit(_o, { x: rx * sd * (12 + i * 2), y: 1 + i * 0.4, z: rz * sd * (12 + i * 2) }, [1, 0.6, 0.2], 1, 0.9, 0.12, { drag: 6 }); }
  const nS = q ? 14 : 7;
  for (let i = 0; i < nS; i++) { const a = i / nS * Math.PI * 2, k = 3 + (i % 3); fx.emit(_o, { x: _dir.x * 7 + Math.cos(a) * k, y: _dir.y * 7 + Math.sin(a) * k * 0.6 + 1, z: _dir.z * 7 + Math.sin(a) * k }, [0.62, 0.6, 0.56], 0.55, 1.4, 2.2 + (i % 4) * 0.3, { drag: 2.2, grow: 2.2 }); }
  // dust kicked up off the ground under the barrel
  const gy = groundY(_o.x, _o.z) + 0.2;
  for (let i = 0; i < (q ? 8 : 4); i++) fx.emit({ x: _o.x - _dir.x * i * 0.6, y: gy, z: _o.z - _dir.z * i * 0.6 }, { x: rx * (i & 1 ? 5 : -5), y: 0.8, z: rz * (i & 1 ? 5 : -5) }, [0.55, 0.5, 0.42], 0.45, 1.2, 1.6, { drag: 2, grow: 1.6 });
  G.shake = Math.max(G.shake || 0, 1.1); G.recoil = (G.recoil || 0) + 0.06; G.noise = 1;
  sfx('shotgun', 1); sfx('explosion', 0.55); sfxTone(46, 0.7, 0.9, 'sine', -18); sfxNoise(0.9, 180, 0.7, 0.9);
  return true;
}
function shellHit(s, p, n, target, air) {
  s.on = false; s.m.visible = false;
  const fx = G.fx, q = G.settings?.quality ?? 1, P = G.player, tank = P.vehicle?.type === 'tank' ? P.vehicle : null;
  fx.explosion(p, 1.6); fx.flash(p, 70, 0xff9a44, 0.35);
  // debris and dirt thrown up out of the crater
  for (let i = 0; i < (q ? 22 : 10); i++) { const a = i * 2.4, k = 4 + (i % 5) * 2; fx.emit(p, { x: n.nx * 6 + Math.cos(a) * k, y: 7 + (i % 4) * 3, z: n.nz * 6 + Math.sin(a) * k }, i % 3 ? [0.22, 0.19, 0.16] : [0.45, 0.4, 0.33], 1, 0.32 + (i % 3) * 0.12, 1.6, { grav: 22, drag: 0.3 }); }
  for (let i = 0; i < (q ? 10 : 5); i++) { const a = i * 0.63; fx.emit({ x: p.x, y: p.y + 0.3, z: p.z }, { x: Math.cos(a) * 9, y: 0.6, z: Math.sin(a) * 9 }, [0.5, 0.45, 0.38], 0.6, 2, 2.4, { drag: 1.8, grow: 2.5 }); }
  // scorch mark on whatever it hit (ground or wall); a shell that times out in the air leaves none
  if (!air) {
  const i = scorchN++ % SCORCH, size = n.ny > 0.5 ? 6.5 : 3.5;
  _t.set(n.nx, n.ny, n.nz).normalize();
  _ob.position.set(p.x + _t.x * 0.03, p.y + _t.y * 0.03, p.z + _t.z * 0.03);
  _ob.quaternion.setFromUnitVectors(_up, _t); _ob.rotateZ(scorchN * 2.1); _ob.scale.setScalar(size); _ob.updateMatrix();
  scorch.setMatrixAt(i, _ob.matrix); scorch.count = Math.min(SCORCH, Math.max(scorch.count, i + 1)); scorch.instanceMatrix.needsUpdate = true;
  }
  // splash damage (credited to the player), plus a heavy blow to whatever took the direct hit
  if (target && !target.dead) { const car = G.vehicles.includes(target); target.damage(car ? 650 : 200, P, car ? undefined : _t.set(target.pos.x - p.x, 0, target.pos.z - p.z).normalize()); }
  if (tank) { tank.lastAttacker = P; G.onExplosion?.(p, BLAST_R, tank); } else { BLAME.lastAttacker = P; G.onExplosion?.(p, BLAST_R, BLAME); }
  G.noise = 1;
}
function updateShells(dt) {
  const q = G.settings?.quality ?? 1;
  for (const s of SHELLS) {
    if (!s.on) continue;
    s.life -= dt; s.v.y -= SHELL_G * dt;
    const step = s.v.length() * dt; _dir.copy(s.v).divideScalar(step / dt || 1);
    let best = Math.min(raycastWorld(s.p, _dir, step, _n), step), target = null;
    if (best < step) { /* wall or ground */ } else { _n.nx = -_dir.x; _n.ny = -_dir.y; _n.nz = -_dir.z; }
    const tank = G.player.vehicle;
    for (let li = 0; li < 2; li++) for (const c of li ? G.peds : G.vehicles) {
      if (c === tank || c.dead || c.vehicle) continue;
      _t.copy(c.pos).sub(s.p); _t.y += li ? 0.9 : c.t.H * 0.5;
      const tt = _t.dot(_dir); if (tt < 0 || tt > best) continue;
      const r = li ? 0.7 : Math.max(c.t.W, c.t.L) * 0.45;
      if (_t.lengthSq() - tt * tt < r * r) { best = tt; target = c; }
    }
    if (best < step || s.life <= 0) {
      _o.copy(s.p).addScaledVector(_dir, best);
      if (target) { _n.nx = -_dir.x; _n.ny = 0.3; _n.nz = -_dir.z; }
      shellHit(s, _o, _n, target, !target && best >= step); continue;
    }
    s.p.addScaledVector(_dir, step);
    // glowing slug with a tracer tail, a trail of sparks and a thin smoke line
    const fly = SHELL_LIFE - s.life;
    s.m.position.copy(s.p); _t.copy(s.p).add(_dir); s.m.lookAt(_t); s.m.scale.set(1.6, 1.6, Math.min(9, 3 + fly * 40));
    G.fx.emit(s.p, { x: 0, y: 0.2, z: 0 }, [1, 0.75, 0.35], 1, 0.5, 0.12);
    if (q) G.fx.emit(s.p, { x: 0, y: 0.4, z: 0 }, [0.7, 0.68, 0.64], 0.22, 0.35, 1.1, { grow: 0.8, drag: 1 });
  }
}
// predicted landing point of the next shell (ballistic, a few coarse ray steps, 10 times a second)
function updateAim(v, dt) {
  if ((ringT -= dt) > 0) return;
  ringT = 0.1; muzzleRay(v);
  const p = _t.copy(_o), vel = _dir.multiplyScalar(SHELL_V), h = 0.35; let hit = -1;
  for (let k = 0; k < 7 && hit < 0; k++) {
    vel.y -= SHELL_G * h * 0.5; // half the step's gravity before and half after: each chord ends exactly on the parabola
    const sp = vel.length(), L = sp * h; vel.divideScalar(sp);
    const d = raycastWorld(p, vel, L, _n);
    if (d < L) { p.addScaledVector(vel, d); hit = k; } else { p.addScaledVector(vel, L); vel.multiplyScalar(sp); vel.y -= SHELL_G * h * 0.5; }
  }
  ringOn = hit >= 0; ring.visible = ringOn;
  if (!ringOn) return;
  const n = ring.userData.n || (ring.userData.n = new THREE.Vector3());
  n.set(_n.nx, _n.ny, _n.nz); ring.position.copy(p).addScaledVector(n, 0.08);
  ring.scale.setScalar(Math.min(3.5, 0.8 + v.pos.distanceTo(p) * 0.012) * ((v.gunT || 0) > G.time ? 0.7 : 1));
  ring.material.color.setHex((v.gunT || 0) > G.time ? 0x9a9a9a : 0xff7a2e);
  ring.lookAt(_t.copy(ring.position).add(n));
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
  // buildings: a tapered tower is only as wide as its own section at that height, so test the whole airframe
  // (nose, tail, both wing tips) instead of one 3 m circle at the centre — that let the wings slice through walls
  const rx = fz, rz = -fx; // right vector (fx, fz are the nose direction, already computed above)
  let pushed = false;
  for (const [along, side, r] of [[5.5, 0, 1.2], [0, 0, 2.4], [-5.5, 0, 1.6], [0, 5.0, 0.9], [0, -5.0, 0.9]]) {
    const c = { x: p.x + fx * along + rx * side, z: p.z + fz * along + rz * side };
    const ox = c.x, oz = c.z, hit = collideCircle(c, r, p.y + 1.5);
    if (!hit) continue;
    p.x += c.x - ox; p.z += c.z - oz; pushed = true;
  }
  if (pushed) { v.nudgeT = 0.35; }
  else v.nudgeT = Math.max(0, (v.nudgeT || 0) - dt);
  // the damage/audio fires once per contact, not on every frame of a long scrape
  if (v.nudgeT > 0 && !v.nudgeHit) {
    v.nudgeHit = true;
    if (v.spd > 15) { v.damage(v.spd * 30, 'crash'); v.spd *= 0.3; sfx('crash'); }
    else v.spd *= 0.85; // scraping along a wall at low speed grinds it down but does not stop it dead
    if (v.driver === G.player) G.shake = Math.max(G.shake || 0, Math.min(1, 0.4 + v.spd / 120));
  }
  if (v.nudgeT <= 0) v.nudgeHit = false;
  v.air = p.y > floor + 0.5; v.speedF = v.spd; v.vy = vy; v.yawV = -v.roll; v.rotor = 1;
}
function syncJet(v) {
  const m = v.mesh; m.position.copy(v.pos);
  m.rotation.order = 'YXZ'; m.rotation.set(-(v.pitchA || 0), v.heading, v.roll || 0);
  const e = v.model.extra; e.glow.opacity = (v.thr || 0) * 0.9; e.flame.scale.set(1, 1, 0.4 + (v.thr || 0));
}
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
  init() { bindCam(); initGun(G.scene); const q = /[?&]cheat=([A-Za-z,]+)/.exec(location.search); if (q) { const t = setInterval(() => { if (!G.started || G.cutscene || G.cine) return; clearInterval(t); setTimeout(() => q[1].split(',').forEach((c) => G.cheat(c)), 1500); }, 500); } }, // waits for the menu and the opening to finish
  key(code, e) {
    if (code.startsWith('Key') && !e?.repeat) { // a held key must not flood the buffer with one letter and wipe a code being typed
      buf = (buf + code.slice(3)).slice(-12);
      for (const k of G.cheatCodes) if (buf.endsWith(k)) { buf = ''; G.cheat(k); break; }
    }
    // tank gun on the left mouse button is handled in update; nothing here swallows normal keys
    return false;
  },
  update() {
    const P = G.player, v = P.vehicle;
    if (G.noPolice && G.wanted > 0) G.setWanted(0);
    const dt = G.dt || 0.016, tank = v?.type === 'tank' && !v.dead;
    if (tank && G.mouse.down) { tankFire(v); G.mouse.down = false; }
    if (tank && !v.readyClick && G.time >= (v.gunT || 0)) { v.readyClick = true; if (v.gunT) { sfxNoise(0.08, 2200, 5, 0.35, 'bandpass'); sfxTone(220, 0.08, 0.12, 'square'); } } // breech closes: loaded
    updateShells(dt);
    if (tank) updateAim(v, dt); else if (ring.visible) { ring.visible = false; G.turretRate = 0; }
  },
};
