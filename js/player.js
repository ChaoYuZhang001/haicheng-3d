// Player controller, vehicle entry/exit, camera
import * as THREE from 'three';
import { G, clamp, angDiff, lerp } from './state.js';
import { Character, WEAPONS } from './actors.js';
import { raycastWorld, groundY, roofAt, RIVER, CURB, BRIDGES, WATER_Y } from './world.js';
import { enterDist } from './vehicles.js';
import { sfx, nextStation, ensureRadio } from './audio.js';
import { attachGun } from './human.js';

export class Player extends Character {
  constructor(x, z) {
    // Protagonist: 陈龙 (Chen Long) — black hair, dark bomber jacket, white tee, jeans
    super({ x, z, look: { skin: 0xe3bb94, hair: 0x0c0c0c, top: 0xeeeeea, jacket: 0x23272d, bottom: 0x2b3a55, shoes: 0xeeeeee, female: false }, health: 100 });
    this.yaw = Math.PI; this.pitch = 0.15; this.camDist = 5.2; this.inv = ['fist']; this.ammo = { fist: 0 }; this.clip = {};
    this.sprintT = 0; this.stamina = 1; this.enterT = 0; this.wantedLastSeen = new THREE.Vector3();
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3(); this.firstFrame = true;
    this.onDeath = () => G.onPlayerDeath?.();
    this.onDamage = (n, from) => {
      this.sinceHurt = 0; G.hurtFlash = Math.min(0.6, 0.25 + n / 60);
      // remember where the shot came from for the on-screen damage indicator
      const src = from?.pos && from !== this ? (from.vehicle ? from.vehicle.pos : from.pos) : null;
      if (src) G.dmgDirs.push({ x: src.x, z: src.z, t: 1.2 });
      G.shake = Math.max(G.shake || 0, Math.min(0.5, n / 40));
    };
  }
  // rooftops (where a helicopter can drop you off) hold you up, and long falls hurt
  physics(dt) {
    const y0 = this.pos.y, vy0 = this.vy;
    super.physics(dt);
    const p = this.pos;
    if (y0 > groundY(p.x, p.z) + 0.25) {
      const r = roofAt(p.x, p.z, y0 + 0.05);
      if (r > p.y) { p.y = r + 0.01; if (this.vy < 0) this.vy = 0; this.onGround = true; }
    }
    if (this.onGround && vy0 < -14 && !this.swimming && !this.dead) { this.damage((-vy0 - 14) * 8); G.shake = Math.max(G.shake || 0, 0.6); sfx('punch', 0.7); }
  }
  give(w, ammo) {
    if (!this.inv.includes(w)) this.inv.push(w);
    this.ammo[w] = (this.ammo[w] || 0) + ammo;
    if (!this.clip[w]) this.clip[w] = Math.min(WEAPONS[w].mag, this.ammo[w]);
    if (this.weapon === 'fist') this.setWeapon(w);
  }
  cycle(dir) {
    const i = this.inv.indexOf(this.weapon);
    this.setWeapon(this.inv[(i + dir + this.inv.length) % this.inv.length]);
  }
  collect(p) {
    switch (p.kind) {
      case 'cash': G.money += p.amount; sfx('cash'); G.toast?.(`+¥${p.amount}`); break;
      case 'health': if (this.health >= 100) return; this.health = 100; sfx('pickup'); G.toast?.('生命恢复'); break;
      case 'armor': this.armor = 100; sfx('pickup'); G.toast?.('防弹衣'); break;
      default: this.give(p.kind, p.amount || WEAPONS[p.kind].mag * 3); sfx('pickup'); G.toast?.(`获得 ${WEAPONS[p.kind].name}`);
    }
  }

  update(dt) {
    const K = G.keys, M = G.mouse;
    // camera look
    const sens = 0.0024 * (G.settings?.sens || 1) * (this.scoped ? (G.scopeFov || 12) / 62 : 1); // finer through the scope
    this.yaw -= M.dx * sens; this.pitch = clamp(this.pitch + M.dy * sens * (G.settings?.invertY ? -1 : 1), -0.6, 1.2);
    if (M.dx || M.dy) this.lookT = 0; else this.lookT = (this.lookT || 0) + dt;
    M.dx = M.dy = 0;
    if (this.dead) { this.deadT += dt; this.physics(dt); this.deadSlide(dt); this.sync(dt); return; }
    this.tickWeapon(dt);
    this.sinceHurt = (this.sinceHurt || 0) + dt;
    if (this.sinceHurt > 5 && this.health < 60) this.health = Math.min(60, this.health + dt * 2.5);
    if (this.vehicle) { this.scoped = false; return this.updateDriving(dt); }

    // on-foot movement relative to camera yaw
    let ix = 0, iz = 0;
    if (G.padMove) { ix = G.padMove.x; iz = G.padMove.z; } // analog stick (ux.js)
    else { if (K.KeyW) iz += 1; if (K.KeyS) iz -= 1; if (K.KeyA) ix += 1; if (K.KeyD) ix -= 1; }
    const len = Math.hypot(ix, iz);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    if (K.KeyC) { K.KeyC = false; this.crouch = !this.crouch; }
    const sprint = K.ShiftLeft && this.stamina > 0.05 && !this.aiming;
    if (sprint && len) this.crouch = false;
    this.stamina = clamp(this.stamina + (sprint && len ? -0.12 : 0.2) * dt, 0, 1);
    this.aiming = M.right || (M.down && this.weapon !== 'fist');
    this.scoped = this.weapon === 'sniper' && M.right && !this.swimming;
    const speed = (this.swimming ? 2.2 : this.crouch ? (this.aiming ? 1.6 : 2.1) : this.aiming ? 2.4 : sprint ? 7.5 : 4.2) * (G.padMove ? clamp(len, 0.35, 1) : 1);
    if (len) {
      const dx = (fx * iz + fz * ix) / len, dz = (fz * iz - fx * ix) / len;
      this.move(dx, dz, speed, dt);
      if (!this.aiming) this.heading += angDiff(this.heading, Math.atan2(dx, dz)) * Math.min(1, dt * 12);
    } else this.move(0, 0, 0, dt);
    if (this.aiming) this.heading += angDiff(this.heading, this.yaw) * Math.min(1, dt * 20);
    if (K.Space && this.onGround && !this.swimming) { if (this.crouch) this.crouch = false; else this.vy = 6.2; K.Space = false; }
    this.physics(dt);
    if (this.swimming) { this.stamina -= dt * 0.03; }
    // fire
    if (M.down) {
      const w = WEAPONS[this.weapon];
      const dir = this.aimDir();
      if (w.melee) { this.heading = this.aiming ? this.yaw : this.heading; }
      const o = this.pos.clone().add(new THREE.Vector3(Math.sin(this.heading) * 0.55, 1.45, Math.cos(this.heading) * 0.55));
      if (this.fire(dir, o) && !w.auto) M.down = false;
    }
    this.sync(dt);
    if (len && this.onGround) { this.stepT = (this.stepT || 0) + dt * speed; if (this.stepT > 2.2) { this.stepT = 0; sfx('step'); } }
  }
  // ray from camera through crosshair; returns direction from player muzzle
  aimDir() {
    const cam = G.camera, d = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const reach = Math.max(250, WEAPONS[this.weapon]?.range || 0), far = raycastWorld(cam.position, d, reach);
    const target = cam.position.clone().addScaledVector(d, Math.min(far, reach));
    const o = this.pos.clone().add(new THREE.Vector3(Math.sin(this.heading) * 0.55, 1.45, Math.cos(this.heading) * 0.55));
    return target.sub(o).normalize();
  }

  tryEnter() {
    if (this.dead) return;
    if (!this.vehicle && G.onUse?.()) return; // the story's own F actions (rooftop lift, takedowns) come first
    if (this.vehicle) return this.exitVehicle();
    let best = null, bd = 5.5;
    for (const v of G.vehicles) {
      if (v.dead || v.locked || v.sinking) continue;
      const d = enterDist(v, this.pos); if (d < bd) { bd = d; best = v; }
    }
    if (!best) return;
    if (best.driver && best.driver !== this) {
      const drv = best.driver;
      best.dismount(); best.driver = null; drv.vehicle = null;
      drv.pos.copy(best.pos).add(new THREE.Vector3(Math.cos(best.heading) * 2.2, 0, -Math.sin(best.heading) * 2.2));
      drv.mesh.visible = true; drv.mood = drv.role === 'cop' ? 'fight' : 'flee'; drv.fleeFrom = this; drv.target = this;
      if (!G.peds.includes(drv)) G.peds.push(drv);
      drv.say?.('我的车！');
      G.crime?.(best.type === 'police' ? 2 : 1, 'carjack');
    }
    best.driver = this; best.mode = 'player'; best.ai = null; this.vehicle = best;
    this.mesh.visible = false; sfx('door'); ensureRadio();
    if (best.kind === 'bike' || best.kind === 'boat') best.mount(this); // you can see yourself riding
    best.fallen = false;
    if (best.type === 'police') best.siren = false;
    G.onEnterVehicle?.(best);
    const hint = { heli: '空格 上升 · Shift 下降 · W/S 前进后退 · A/D 转向', boat: 'W/S 油门 · A/D 转向 · 空格 甩尾', bike: '撞车会被甩出去，小心驾驶' }[best.kind];
    G.toast?.(hint ? `${best.t.name}：${hint}` : `${best.t.name}  ·  电台：${G.radioName?.() || ''}`);
  }
  // how = 'thrown' when a crash knocks you off a bike (the caller sets where you fly)
  exitVehicle(how) {
    const v = this.vehicle; if (!v) return;
    const k = v.kind, bail = how !== 'thrown' && v.speed > 9 && k !== 'heli'; this.crouch = false;
    v.dismount(); v.driver = null; v.mode = 'free'; this.vehicle = null;
    const side = new THREE.Vector3(-Math.cos(v.heading), 0, Math.sin(v.heading));
    if (k === 'boat') {
      // alongside the quay you step up onto the promenade, otherwise over the side into the river
      const bank = Math.sign(v.pos.x) || 1, quay = Math.abs(v.pos.x) > RIVER - 5 && Math.abs(v.pos.z) < 795 && BRIDGES.every((b) => Math.abs(v.pos.z - b) > 13);
      if (quay) this.pos.set(bank * (RIVER + 1.6), CURB, v.pos.z);
      else { this.pos.copy(v.pos).addScaledVector(side, v.t.W / 2 + 0.6); this.pos.y = WATER_Y - 1.1; }
    } else if (k === 'heli') {
      this.pos.copy(v.pos).addScaledVector(side, 1.9); this.pos.y = v.pos.y + 0.2; // in the air you drop
    } else {
      this.pos.copy(v.pos).addScaledVector(side, v.t.W / 2 + 0.7); this.pos.y = Math.max(groundY(this.pos.x, this.pos.z), roofAt(this.pos.x, this.pos.z, v.pos.y + 0.5)) + 0.1;
    }
    this.vel.set(0, 0, 0); this.vy = 0; this.heading = v.heading; this.mesh.visible = true;
    if (how !== 'thrown') sfx('door');
    if (bail) { this.vel.copy(v.vel).multiplyScalar(0.35).addScaledVector(side, 3); this.damage(Math.min(25, v.speed * 0.6)); G.toast?.(k === 'boat' ? '跳船！' : '跳车！'); }
  }
  updateDriving(dt) {
    const v = this.vehicle, K = G.keys;
    if (v.dead || v.sinking && v.pos.y < -5) { this.exitVehicle(); if (this.vehicle) { this.vehicle.driver = null; this.vehicle = null; this.mesh.visible = true; } return; }
    const steer = G.padDrive?.steer ?? (K.KeyA ? 1 : 0) - (K.KeyD ? 1 : 0); // analog gamepad input (ux.js) when the pad is in use
    const thr = G.padDrive?.throttle ?? (K.KeyW ? 1 : 0) - (K.KeyS ? 1 : 0);
    v.drive({ throttle: thr, steer, brake: false, handbrake: !!K.Space, up: !!K.Space, down: !!(K.ShiftLeft || K.ShiftRight || K.ControlLeft) }, dt);
    if (K.KeyH) { if (!this.hornT || this.hornT < 0) { sfx('horn'); this.hornT = 0.5; } }
    this.hornT -= dt;
    this.pos.copy(v.pos); this.heading = v.heading;
    // drive-by: aim with mouse (shoot sideways/forwards)
    if (G.mouse.down && v.type !== 'tank' && (['pistol', 'smg'].includes(this.weapon) || (this.weapon === 'rifle' && (v.kind === 'heli' || v.kind === 'boat')))) {
      const dir = this.aimDir(), o = v.pos.clone().add(new THREE.Vector3(0, v.kind === 'heli' ? 1.6 : 1.4, 0)).addScaledVector(dir, v.kind === 'heli' ? 3 : 1.5);
      this.fire(dir, o);
      if (!WEAPONS[this.weapon].auto) G.mouse.down = false;
    }
    // run over peds
    for (const p of G.peds) {
      if (p.dead || p.vehicle || v.kind === 'heli' || Math.abs(p.pos.y - v.pos.y) > 1.6) continue;
      const dx = p.pos.x - v.pos.x, dz = p.pos.z - v.pos.z;
      const c = Math.cos(v.heading), s = Math.sin(v.heading);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) < v.t.W / 2 + 0.3 && Math.abs(lz) < v.t.L / 2 + 0.3) {
        const sp = v.speed;
        if (sp > 4) { p.damage(sp * 6, this, v.vel.clone().normalize()); p.vel.copy(v.vel).multiplyScalar(0.6); p.vy = sp * 0.25; sfx('punch', 0.8); }
        else { p.pos.x += (lx > 0 ? 1 : -1) * 0.1 * c; }
      }
    }
    // collide with other vehicles (simple impulse)
    for (const o of G.vehicles) if (o !== v) vehHit(v, o);
  }
  updateCamera(dt) {
    const cam = G.camera;
    const v = this.vehicle;
    if (this.scoped && !v && !this.dead) {
      // through the scope: first person from the eye, body hidden, magnification on the mouse wheel
      const eye = this.pos.clone(); eye.y += this.crouch ? 1.2 : 1.62;
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), fwd = new THREE.Vector3(Math.sin(this.yaw) * cp, -sp, Math.cos(this.yaw) * cp);
      cam.position.copy(eye).addScaledVector(fwd, 0.3); this.camPos.copy(cam.position);
      this.camLook.copy(eye).addScaledVector(fwd, 20); cam.lookAt(this.camLook);
      if (G.recoil > 0) { this.pitch -= G.recoil * 0.25; G.recoil *= Math.exp(-dt * 12); }
      cam.fov = G.scopeFov || 12; cam.updateProjectionMatrix();
      this.mesh.visible = false; this.wasScoped = true;
      return;
    }
    if (this.wasScoped) { this.wasScoped = false; if (!v) this.mesh.visible = true; this.firstFrame = true; }
    let target, dist, height;
    if (v) {
      target = v.pos.clone().add(new THREE.Vector3(0, v.t.H * 0.9, 0));
      dist = v.kind === 'heli' ? 15 + Math.min(v.speed * 0.08, 4) : v.t.L * 1.35 + 3 + Math.min(v.speed * 0.06, 2.5); height = v.kind === 'heli' ? 3.2 : 1.2 + v.t.H * 0.4;
      // auto align yaw behind car after idle mouse
      if (this.lookT > (G.touchStick !== undefined ? 0.6 : 1.2) && v.speed > 2) { // touch players re-centre sooner
        const behind = v.speedF >= -1 ? v.heading : v.heading + Math.PI;
        this.yaw += angDiff(this.yaw, behind) * Math.min(1, dt * 2.5);
        this.pitch += (0.18 - this.pitch) * Math.min(1, dt * 1.5);
      }
    } else {
      this.camH = lerp(this.camH ?? 1.55, this.swimming ? 0.6 : this.crouch && !this.aiming ? 1.05 : this.crouch ? 1.25 : 1.55, Math.min(1, dt * 10));
      target = this.pos.clone().add(new THREE.Vector3(0, this.camH, 0));
      dist = this.aiming ? 2.6 : this.camDist; height = 0.25;
    }
    const sh = this.aiming && !v ? 0.75 : 0; // over-shoulder offset
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const back = new THREE.Vector3(-Math.sin(this.yaw) * cp, sp, -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const pivot = target.clone().addScaledVector(right, sh); pivot.y += height * 0.3;
    let desired = pivot.clone().addScaledVector(back, dist); desired.y += height * 0.7;
    // collision
    const dir = desired.clone().sub(pivot), L = dir.length(); dir.divideScalar(L);
    const hit = raycastWorld(pivot, dir, L);
    if (hit < L) desired = pivot.clone().addScaledVector(dir, Math.max(0.8, hit - 0.4));
    if (desired.y < groundY(desired.x, desired.z) + 0.4) desired.y = groundY(desired.x, desired.z) + 0.4;
    const k = this.firstFrame ? 1 : 1 - Math.exp(-dt * (v ? 10 : 18));
    this.camPos.lerp(desired, k); this.firstFrame = false;
    this.camLook.copy(pivot).addScaledVector(back, -6);
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    if (G.shake > 0) { cam.position.x += (Math.random() - 0.5) * G.shake * 0.3; cam.position.y += (Math.random() - 0.5) * G.shake * 0.3; G.shake = Math.max(0, G.shake - dt * 2.5); }
    if (G.recoil > 0) { this.pitch -= G.recoil * 0.25; G.recoil *= Math.exp(-dt * 12); }
    const F0 = G.settings?.fov || 62; // field of view from the settings menu
    const fov = v ? F0 + Math.min(v.speed * 0.25, 14) : this.aiming ? (this.weapon === 'rifle' ? 42 : 50) * F0 / 62 : F0;
    cam.fov = lerp(cam.fov, fov, Math.min(1, dt * 5)); cam.updateProjectionMatrix();
  }
}

export function vehHit(a, b) {
  if ((a.racer || b.racer) && a !== G.player.vehicle && b !== G.player.vehicle) return; // race rivals pass through traffic; they only collide with the player
  if (Math.abs(a.pos.y - b.pos.y) > 2.5) return; // a helicopter overhead, a car on the bridge above a boat
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
  const R = Math.hypot(a.t.L, a.t.W) / 2 + Math.hypot(b.t.L, b.t.W) / 2;
  if (d > R || d < 0.01) return;
  // oriented test: transform b into a's frame
  const ca = Math.cos(a.heading), sa = Math.sin(a.heading);
  const lx = dx * ca - dz * sa, lz = dx * sa + dz * ca;
  const rel = b.heading - a.heading;
  const bx = Math.abs(Math.sin(rel)) * b.t.L / 2 + Math.abs(Math.cos(rel)) * b.t.W / 2;
  const bz = Math.abs(Math.cos(rel)) * b.t.L / 2 + Math.abs(Math.sin(rel)) * b.t.W / 2;
  const ox = a.t.W / 2 + bx - Math.abs(lx), oz = a.t.L / 2 + bz - Math.abs(lz);
  if (ox <= 0 || oz <= 0) return;
  let nx, nz, pen;
  if (ox < oz) { const s = Math.sign(lx); nx = s * ca; nz = -s * sa; pen = ox; } else { const s = Math.sign(lz); nx = s * sa; nz = s * ca; pen = oz; }
  const ma = a.t.mass, mb = b.t.mass, tot = ma + mb;
  a.pos.x -= nx * pen * mb / tot; a.pos.z -= nz * pen * mb / tot;
  if (b.mode !== 'traffic') { b.pos.x += nx * pen * ma / tot; b.pos.z += nz * pen * ma / tot; }
  const rv = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
  if (rv < 0) {
    const j = -1.4 * rv / (1 / ma + 1 / mb);
    a.vel.x -= j * nx / ma; a.vel.z -= j * nz / ma;
    b.vel.x += j * nx / mb; b.vel.z += j * nz / mb;
    if (b.mode === 'traffic') { b.mode = 'free'; b.ai = null; b.hitByPlayer = 5; if (b.driver) b.driverAngryT = 4; }
    const imp = -rv;
    if (imp > 4) {
      a.damage(imp * imp * 0.3, 'crash'); b.damage(imp * imp * 0.4, a.driver === G.player ? G.player : 'crash');
      // crumple each shell at the point where the two bodies meet, one radius short of the other car's centre
      a.dent(a.pos.x + nx * (a.t.W / 2), a.pos.z + nz * (a.t.W / 2), imp / 8);
      b.dent(b.pos.x - nx * (b.t.W / 2), b.pos.z - nz * (b.t.W / 2), imp / 8);
    }
    if (imp > 3 && (a === G.player.vehicle || b === G.player.vehicle)) { sfx('crash', Math.min(1, imp / 18)); G.shake = Math.min(1, imp / 14); G.fx.sparks(a.pos.clone().add(new THREE.Vector3(nx * a.t.W / 2, 0.7, nz * a.t.W / 2))); }
    if (b.type === 'police' && a === G.player.vehicle && imp > 4) G.crime?.(1, 'ram');
    if (imp > 7) for (const q of [a, b]) if (q.kind === 'bike' && q.driver) q.throwRider(imp);
  }
}
