// Characters (player, pedestrians, police on foot), weapons and combat
import * as THREE from 'three';
import { G, clamp, angDiff, rpick, dist2 } from './state.js';
import { collideCircle, groundY, raycastWorld, blocks, CURB, RIVER, WATER_Y } from './world.js';
import { makeHuman, animateHuman, attachGun } from './human.js';
import { sfx } from './audio.js';
import { addPickup } from './fx.js';

export const WEAPONS = {
  fist:    { name: '拳头', dmg: 12, rate: 0.45, range: 1.8, spread: 0, mag: 0, melee: true },
  pistol:  { name: '手枪', dmg: 26, rate: 0.28, range: 120, spread: 0.012, mag: 12, reload: 1.2, sfx: 'pistol' },
  smg:     { name: '冲锋枪', dmg: 16, rate: 0.08, range: 90, spread: 0.035, mag: 30, reload: 1.6, sfx: 'smg', auto: true },
  shotgun: { name: '霰弹枪', dmg: 14, rate: 0.85, range: 40, spread: 0.08, mag: 6, reload: 2.2, sfx: 'shotgun', pellets: 8 },
  rifle:   { name: '步枪', dmg: 34, rate: 0.12, range: 200, spread: 0.018, mag: 30, reload: 1.9, sfx: 'rifle', auto: true },
};

export class Character {
  constructor(opts = {}) {
    this.h = makeHuman(opts.look || {});
    this.mesh = this.h.root; G.scene.add(this.mesh);
    this.pos = new THREE.Vector3(opts.x || 0, 0, opts.z || 0); this.pos.y = groundY(this.pos.x, this.pos.z);
    this.vel = new THREE.Vector3(); this.vy = 0; this.heading = opts.heading || 0;
    this.health = opts.health ?? 100; this.maxHealth = this.health; this.armor = opts.armor || 0;
    this.dead = false; this.deadT = 0; this.vehicle = null; this.radius = 0.35;
    this.weapon = opts.weapon || 'fist'; this.ammo = {}; this.clip = {}; this.cool = 0; this.reloadT = 0;
    this.aiming = false; this.state = 'walk'; this.punchT = 0; this.swimming = false;
    this.speed = 0;
    if (this.weapon !== 'fist') { this.ammo[this.weapon] = 999; this.clip[this.weapon] = WEAPONS[this.weapon].mag; attachGun(this.h, this.weapon); }
  }
  setWeapon(w) { this.weapon = w; attachGun(this.h, w); }
  move(dx, dz, speed, dt) { // desired direction vector (normalized) and speed
    const target = new THREE.Vector3(dx * speed, 0, dz * speed);
    const acc = this.onGround ? 12 : 2;
    this.vel.x += (target.x - this.vel.x) * Math.min(1, acc * dt);
    this.vel.z += (target.z - this.vel.z) * Math.min(1, acc * dt);
  }
  physics(dt) {
    const p = this.pos, ox = p.x, oz = p.z;
    p.x += this.vel.x * dt; p.z += this.vel.z * dt;
    collideCircle(p, this.radius, p.y);
    this.collideVehicles(dt);
    // step up curbs
    let gy = groundY(p.x, p.z);
    this.swimming = Math.abs(p.x) < RIVER && gy <= WATER_Y + 0.01 && p.y < WATER_Y + 0.5;
    if (this.swimming) gy = WATER_Y - 1.1;
    if (gy - p.y < 0.6 && gy > p.y) p.y = gy;
    this.vy -= 22 * dt; p.y += this.vy * dt;
    this.onGround = p.y <= gy + 0.02;
    if (p.y < gy) { p.y = gy; this.vy = 0; }
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    this.realSpeed = dt > 0 ? Math.hypot(p.x - ox, p.z - oz) / dt : 0;
  }
  collideVehicles(dt) {
    const p = this.pos;
    for (const v of G.vehicles) {
      const dx = p.x - v.pos.x, dz = p.z - v.pos.z;
      if (dx * dx + dz * dz > 49 || p.y > v.pos.y + v.t.H) continue;
      const c = Math.cos(v.heading), s = Math.sin(v.heading);
      const lx = dx * c - dz * s, lz = dx * s + dz * c; // vehicle local (x right, z forward)
      const hw = v.t.W / 2 + this.radius, hl = v.t.L / 2 + this.radius;
      if (Math.abs(lx) >= hw || Math.abs(lz) >= hl) continue;
      const ox = hw - Math.abs(lx), oz = hl - Math.abs(lz);
      let nlx = 0, nlz = 0;
      if (ox < oz) nlx = Math.sign(lx) * ox; else nlz = Math.sign(lz) * oz;
      // back to world
      p.x += nlx * c + nlz * s; p.z += -nlx * s + nlz * c;
      const sp = v.speed;
      if (sp > 5 && v.driver !== this && !(this === G.player && v === G.player.vehicle) && G.time - (this.carHitT || -9) > 0.6) {
        this.carHitT = G.time;
        const from = v.driver === G.player ? G.player : null;
        this.damage(sp * (this === G.player ? 2.2 : 6), from, v.vel.clone().normalize());
        this.vel.copy(v.vel).multiplyScalar(0.7); this.vy = Math.min(6, sp * 0.25);
        sfx('punch', 0.8, p);
      }
    }
  }
  // move with simple obstacle detour (used by AI)
  nav(dx, dz, speed, dt) {
    if (this.detourT > 0) {
      this.detourT -= dt;
      const s = this.detourSide, nx = dx * 0.25 - dz * s, nz = dz * 0.25 + dx * s, l = Math.hypot(nx, nz) || 1;
      dx = nx / l; dz = nz / l;
    }
    this.move(dx, dz, speed, dt); this.wantSpeed = speed;
    return Math.atan2(dx, dz);
  }
  checkStuck(dt) {
    if ((this.wantSpeed || 0) > 1 && this.realSpeed < this.wantSpeed * 0.3) {
      this.stuckT = (this.stuckT || 0) + dt;
      if (this.stuckT > 0.35) {
        const again = G.time - (this.lastDetour ?? -99) < 4;
        if (!again) this.detourSide = Math.random() < 0.5 ? 1 : -1;
        this.detourN = again ? Math.min(5, (this.detourN || 1) + 1) : 1;
        this.detourT = 1.2 * this.detourN + Math.random();
        this.lastDetour = G.time + this.detourT; this.stuckT = 0;
      }
    } else this.stuckT = 0;
    this.wantSpeed = 0;
  }
  sync(dt) {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.heading;
    animateHuman(this.h, this.dead ? 0 : this.speed, dt, this.aiming && this.weapon !== 'fist', this.dead ? 'dead' : this.punchT > 0 ? 'punch' : this.state === 'sit' ? 'sit' : 'walk');
    if (this.swimming && !this.dead) { this.h.body.rotation.x = -1.2; this.h.body.position.y = 0.5; }
  }
  damage(n, from, dir) {
    if (this.dead || this.god) return;
    if (this.armor > 0) { const a = Math.min(this.armor, n * 0.7); this.armor -= a; n -= a; }
    this.health -= n;
    if (dir) G.fx.blood(this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), dir);
    this.onDamage?.(n, from);
    if (this.health <= 0) this.kill(from);
  }
  kill(from) {
    if (this.dead) return;
    this.dead = true; this.health = 0; this.deadT = 0; this.vel.set(0, 0, 0);
    this.onDeath?.(from);
  }
  remove() {
    G.scene.remove(this.mesh);
    const i = G.peds.indexOf(this); if (i >= 0) G.peds.splice(i, 1);
  }
  // fire current weapon along dir from eye
  fire(dir, origin) {
    const w = WEAPONS[this.weapon];
    if (this.cool > 0 || this.reloadT > 0) return false;
    this.cool = this === G.player ? w.rate : w.rate * (w.auto ? 2.6 : 1.8) + Math.random() * 0.25;
    if (w.melee) {
      this.punchT = 0.25; sfx('punch', 0.6, this.pos);
      const tgt = [...G.peds, G.player].filter((c) => c !== this && !c.dead && !c.vehicle && c.pos.distanceTo(this.pos) < w.range + 0.4);
      for (const c of tgt) {
        const to = c.pos.clone().sub(this.pos); to.y = 0; to.normalize();
        if (to.dot(new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading))) > 0.4) { c.damage(w.dmg, this, to); c.vel.addScaledVector(to, 4); }
      }
      return true;
    }
    if (this.clip[this.weapon] <= 0) {
      if ((this.ammo[this.weapon] || 0) <= 0) { if (this === G.player) sfx('empty'); return false; }
      this.startReload(); return false;
    }
    this.clip[this.weapon]--;
    if (this !== G.player || true) this.ammo[this.weapon] = Math.max(0, (this.ammo[this.weapon] || 0) - 1);
    sfx(w.sfx, this === G.player ? 0.8 : 0.6, this === G.player ? null : this.pos);
    const o = origin || this.pos.clone().add(new THREE.Vector3(Math.sin(this.heading) * 0.6, 1.45, Math.cos(this.heading) * 0.6));
    G.fx.flash(o, 6, 0xffbb66, 0.05);
    G.fx.emit(o, { x: dir.x * 2, y: dir.y * 2, z: dir.z * 2 }, [1, 0.8, 0.4], 1, 0.5, 0.05);
    const n = w.pellets || 1, spread = w.spread * (this === G.player ? (this.speed > 1 ? 1.6 : 1) : 1.5);
    for (let k = 0; k < n; k++) {
      const d = dir.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * spread * 2)).normalize();
      shoot(this, o, d, w);
    }
    if (this === G.player) { G.noise = 1; G.recoil = (G.recoil || 0) + (w.pellets ? 0.06 : 0.015); }
    if (this.clip[this.weapon] <= 0 && this.ammo[this.weapon] > 0) this.startReload();
    return true;
  }
  startReload() {
    const w = WEAPONS[this.weapon]; if (!w.mag || this.reloadT > 0) return;
    if (this.clip[this.weapon] >= w.mag || (this.ammo[this.weapon] || 0) <= this.clip[this.weapon]) return;
    this.reloadT = w.reload; if (this === G.player) sfx('reload');
  }
  tickWeapon(dt) {
    this.cool -= dt; this.punchT -= dt;
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { const w = WEAPONS[this.weapon]; this.clip[this.weapon] = Math.min(w.mag, this.ammo[this.weapon] || 0); } }
  }
}

// hitscan
const _tmp = new THREE.Vector3();
function shoot(shooter, o, d, w) {
  let best = raycastWorld(o, d, w.range), hitC = null, hitV = null;
  const cands = [...G.peds, G.player];
  for (const c of cands) {
    if (c === shooter || c.dead || (c.vehicle && c !== G.player)) continue;
    if (c.vehicle) continue;
    // capsule approx: sphere at chest + sphere at legs
    for (const hy of [0.45, 1.05, 1.5]) {
      _tmp.set(c.pos.x, c.pos.y + hy, c.pos.z).sub(o);
      const t = _tmp.dot(d); if (t < 0 || t > best) continue;
      const perp2 = _tmp.lengthSq() - t * t, r = hy === 1.5 ? 0.22 : 0.33;
      if (perp2 < r * r) { best = t; hitC = c; hitV = null; c._head = hy === 1.5; }
    }
  }
  for (const v of G.vehicles) {
    if (v === shooter.vehicle) continue;
    _tmp.copy(v.pos).sub(o); _tmp.y += 0.8;
    const t = _tmp.dot(d); if (t < 0 || t > best + 3) continue;
    const perp2 = _tmp.lengthSq() - t * t, r = Math.max(v.t.W, v.t.L) * 0.45;
    if (perp2 < r * r) {
      // refine with oriented box test
      const lt = rayOBB(o, d, v);
      if (lt < best) { best = lt; hitV = v; hitC = null; }
    }
  }
  const end = o.clone().addScaledVector(d, best);
  G.fx.tracer(o, end);
  if (hitC) {
    const npcVsPlayer = hitC === G.player && shooter !== G.player;
    hitC.damage(w.dmg * (hitC._head && !npcVsPlayer ? 2.5 : 1) * (npcVsPlayer ? 0.4 : 1), shooter, d);
    if (shooter === G.player) G.hitMarker = 0.15;
  } else if (hitV) {
    hitV.damage(w.dmg * 0.9, shooter); G.fx.sparks(end); sfx('hit', 0.4, end);
    if (shooter === G.player) { G.hitMarker = 0.1; if (hitV.driver && hitV.driver !== G.player && Math.random() < 0.08) hitV.driver.damage(w.dmg, shooter, d); }
  } else if (best < w.range) { G.fx.sparks(end); G.fx.smoke(end, 0.6); }
}
function rayOBB(o, d, v) {
  const c = Math.cos(-v.heading), s = Math.sin(-v.heading);
  const ox = o.x - v.pos.x, oz = o.z - v.pos.z, oy = o.y - v.pos.y;
  const lo = { x: ox * c + oz * s, y: oy, z: -ox * s + oz * c }, ld = { x: d.x * c + d.z * s, y: d.y, z: -d.x * s + d.z * c };
  const hw = v.t.W / 2, hl = v.t.L / 2; let tmin = 0, tmax = 1e9;
  for (const [oo, dd, a, b] of [[lo.x, ld.x, -hw, hw], [lo.y, ld.y, 0.2, v.t.H], [lo.z, ld.z, -hl, hl]]) {
    if (Math.abs(dd) < 1e-9) { if (oo < a || oo > b) return Infinity; continue; }
    let t1 = (a - oo) / dd, t2 = (b - oo) / dd; if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) return Infinity;
  }
  return tmin;
}

// ------------------------------------------------------------- pedestrians
const SPEECH = ['让一让！', '小心点！', '神经病啊！', '救命啊！', '侬做啥？', '报警了！', '快跑！'];
export class Ped extends Character {
  constructor(opts) {
    super(opts);
    this.role = opts.role || 'civ'; this.mood = 'walk'; this.wp = null; this.t = Math.random() * 5;
    this.aggressive = opts.aggressive ?? Math.random() < 0.12; this.target = null;
    this.walkSpeed = 1.2 + Math.random() * 0.5;
    this.onDamage = (n, from) => {
      if (from === G.player && !this.missionEnemy) {
        if (this.role === 'civ' || this.role === 'gang') G.crime?.(1, 'assault');
        if (this.role === 'cop') G.crime?.(2, 'cop');
      }
      if (this.role === 'cop' || this.role === 'gang' || this.aggressive) { this.mood = 'fight'; this.target = from; }
      else { this.mood = 'flee'; this.fleeFrom = from; this.say(rpick(SPEECH)); }
    };
    this.onDeath = (from) => {
      if (from === G.player) {
        if (!this.missionEnemy) G.crime?.(this.role === 'cop' ? 3 : 2, 'murder');
        G.stats.kills++;
      }
      if (Math.random() < 0.7 && this.role !== 'mission') addPickup('cash', this.pos.x + 0.5, this.pos.y, this.pos.z, 10 + ((Math.random() * 60) | 0));
      if (this.weapon !== 'fist' && Math.random() < 0.6) addPickup(this.weapon, this.pos.x - 0.5, this.pos.y, this.pos.z, 30);
      G.onPedDeath?.(this, from);
    };
  }
  say(txt) { if (this.pos.distanceTo(G.player.pos) < 25) G.bubble?.(this, txt); }
  think(dt) {
    if (this.dead) { this.deadT += dt; return; }
    this.tickWeapon(dt);
    if (this.vehicle) return;
    const P = G.player, pp = P.vehicle ? P.vehicle.pos : P.pos;
    this.aiming = false;
    // react to gunshots / player with gun aimed
    if (this.mood === 'walk' && G.noise > 0 && this.pos.distanceTo(pp) < 45 && this.role === 'civ') { this.mood = 'flee'; this.fleeFrom = P; if (Math.random() < 0.3) this.say(rpick(SPEECH)); }
    if (this.role === 'cop' && G.wanted > 0 && this.mood !== 'fight') { this.mood = 'fight'; this.target = P; }
    if (this.role === 'cop' && G.wanted === 0 && this.mood === 'fight') { this.mood = 'walk'; this.target = null; }
    if (this.mood === 'walk') this.wander(dt);
    else if (this.mood === 'flee') {
      const f = this.fleeFrom?.vehicle ? this.fleeFrom.vehicle.pos : this.fleeFrom?.pos || pp;
      const dx = this.pos.x - f.x, dz = this.pos.z - f.z, d = Math.hypot(dx, dz) || 1;
      this.heading = this.nav(dx / d, dz / d, 5.2, dt);
      if (d > 70) { this.mood = 'walk'; this.wp = null; }
    } else if (this.mood === 'fight') this.fight(dt);
    this.physics(dt); this.checkStuck(dt);
  }
  wander(dt) {
    if (this.state === 'sit') { this.vel.set(0, 0, 0); return; }
    if (!this.wp || this.pos.distanceTo(this.wp) < 1.5 || (this.t += dt) > 30) {
      this.t = 0;
      const b = this.block || (this.block = blocks.reduce((m, bb) => (dist2(bb.cx, bb.cz, this.pos.x, this.pos.z) < dist2(m.cx, m.cz, this.pos.x, this.pos.z) ? bb : m), blocks[0]));
      // walk along the sidewalk ring of the block (2.5m inside the edge)
      const e = 2.6, corners = [[b.x0 + e, b.z0 + e], [b.x1 - e, b.z0 + e], [b.x1 - e, b.z1 - e], [b.x0 + e, b.z1 - e]];
      if (this.ci === undefined) { this.ci = corners.reduce((m, c, i) => (dist2(c[0], c[1], this.pos.x, this.pos.z) < dist2(corners[m][0], corners[m][1], this.pos.x, this.pos.z) ? i : m), 0); this.dir = Math.random() < 0.5 ? 1 : 3; }
      this.ci = (this.ci + this.dir) % 4;
      this.wp = new THREE.Vector3(corners[this.ci][0], 0, corners[this.ci][1]);
    }
    const dx = this.wp.x - this.pos.x, dz = this.wp.z - this.pos.z, d = Math.hypot(dx, dz) || 1;
    const hd = this.nav(dx / d, dz / d, this.walkSpeed, dt);
    this.heading += angDiff(this.heading, hd) * Math.min(1, dt * 5);
  }
  fight(dt) {
    const T = this.target;
    if (!T || T.dead) { this.mood = 'walk'; return; }
    const tp = T.vehicle ? T.vehicle.pos : T.pos;
    const dx = tp.x - this.pos.x, dz = tp.z - this.pos.z, d = Math.hypot(dx, dz) || 1;
    this.heading += angDiff(this.heading, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
    const w = WEAPONS[this.weapon];
    const want = w.melee ? 1.2 : this.role === 'cop' ? 14 : 10;
    this.losT = (this.losT || 0) - dt;
    if (this.losT <= 0) { this.losT = 0.3 + Math.random() * 0.2; this.hasLos = w.melee || this.los(tp); }
    if (d > want + 2 || !this.hasLos) this.nav(dx / d, dz / d, d > 30 ? 5.5 : 4, dt);
    else { this.vel.multiplyScalar(0.8); if (Math.random() < 0.01) this.strafe = (Math.random() - 0.5) * 2; if (this.strafe) this.move(-dz / d * this.strafe, dx / d * this.strafe, 1.5, dt); }
    if (d < (w.melee ? 1.9 : w.range * 0.6) && this.hasLos) {
      this.aiming = !w.melee;
      this.burst = (this.burst || 0) - dt;
      if (this.burst < -1.2) this.burst = 0.6 + Math.random();
      if (w.melee || this.burst > 0) {
        const o = this.pos.clone().add(new THREE.Vector3(Math.sin(this.heading) * 0.6, 1.45, Math.cos(this.heading) * 0.6));
        const aimAt = tp.clone().add(new THREE.Vector3(0, T.vehicle ? 0.9 : 1.1, 0));
        const dir = aimAt.sub(o).normalize();
        const moving = T.vehicle ? Math.min(1, T.vehicle.speed / 15) : Math.min(1, T.speed / 6);
        const acc = (this.role === 'cop' ? 0.065 - G.wanted * 0.005 : 0.075) + moving * 0.06;
        dir.x += (Math.random() - 0.5) * acc * 2; dir.y += (Math.random() - 0.5) * acc; dir.z += (Math.random() - 0.5) * acc * 2;
        this.fire(dir.normalize(), o);
      }
    }
    if (d > 200 && this.role !== 'cop') this.mood = 'walk';
  }
  los(tp) {
    const o = new THREE.Vector3(this.pos.x, this.pos.y + 1.45, this.pos.z), d = new THREE.Vector3(tp.x - o.x, tp.y + 1.1 - o.y, tp.z - o.z);
    const l = d.length(); d.divideScalar(l);
    return raycastWorld(o, d, l) >= l - 0.5;
  }
}

export const LOOKS = {
  cop: { top: 0x1c2f55, bottom: 0x121a2a, cap: 0x101a30, female: false },
  gang: () => ({ top: rpick([0x111111, 0x2a2a2a, 0x5c0f0f]), bottom: 0x111111, jacket: rpick([0x111111, 0x3b2b1b, 0x101820]), glasses: Math.random() < 0.5, female: false }),
};
