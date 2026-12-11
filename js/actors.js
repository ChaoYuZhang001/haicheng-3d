// Characters (player, pedestrians, police on foot), weapons and combat
import * as THREE from 'three';
import { G, clamp, angDiff, rpick, dist2 } from './state.js';
import { collideCircle, groundY, raycastWorld, lowCover, blocks, CURB, RIVER, WATER_Y } from './world.js';
import { makeHuman, animateHuman, attachGun, flinch, setDeathPose } from './human.js';
import { sfx } from './audio.js';
import { addPickup } from './fx.js';

export const WEAPONS = {
  fist:    { name: '拳头', dmg: 12, rate: 0.45, range: 1.8, spread: 0, mag: 0, melee: true },
  // kick = camera recoil per shot
  pistol:  { name: '手枪', dmg: 26, rate: 0.28, range: 120, spread: 0.012, mag: 12, reload: 1.2, sfx: 'pistol', kick: 0.035 },
  smg:     { name: '冲锋枪', dmg: 16, rate: 0.08, range: 90, spread: 0.035, mag: 30, reload: 1.6, sfx: 'smg', auto: true, kick: 0.012 },
  shotgun: { name: '霰弹枪', dmg: 14, rate: 0.85, range: 40, spread: 0.08, mag: 6, reload: 2.2, sfx: 'shotgun', pellets: 8, kick: 0.08 },
  rifle:   { name: '步枪', dmg: 34, rate: 0.12, range: 200, spread: 0.018, mag: 30, reload: 1.9, sfx: 'rifle', auto: true, kick: 0.02 },
  // pin-point through the scope (right mouse), wild from the hip
  sniper:  { name: '狙击枪', dmg: 150, rate: 1.15, range: 460, spread: 0.0006, mag: 5, reload: 2.8, sfx: 'sniper', kick: 0.1, scope: true },
};

export class Character {
  constructor(opts = {}) {
    this.h = makeHuman(opts.look || {});
    this.mesh = this.h.root; this.mesh.userData.dynamic = true; G.scene.add(this.mesh);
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
      if (dx * dx + dz * dz > 49 || p.y > v.pos.y + v.t.H || p.y + 1.8 < v.pos.y) continue;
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
    animateHuman(this.h, this.dead ? 0 : this.speed, dt, this.aiming && this.weapon !== 'fist', this.dead ? 'dead' : this.punchT > 0 ? 'punch' : this.state === 'sit' ? 'sit' : this.crouched() ? 'crouch' : 'walk');
    if (this.swimming && !this.dead) { this.h.body.rotation.x = -1.2; this.h.body.position.y = 0.5; }
  }
  // crouching (and not popping up to shoot): lower pose, smaller target
  crouched() { return !!this.crouch && !this.aiming && !this.swimming && !this.vehicle; }
  damage(n, from, dir) {
    if (this.dead || this.god) return;
    if (this.armor > 0) { const a = Math.min(this.armor, n * 0.7); this.armor -= a; n -= a; }
    this.health -= n;
    if (dir) {
      G.fx.blood(this.pos.clone().add(new THREE.Vector3(0, this.crouched() ? 0.8 : 1.2, 0)), dir);
      // bullet direction in the body's frame (x right, z forward)
      const c = Math.cos(this.heading), s = Math.sin(this.heading);
      this.hitLx = dir.x * c - dir.z * s; this.hitLz = dir.x * s + dir.z * c; this.hitDir = dir;
      flinch(this.h, this.hitLx, this.hitLz, Math.min(1, 0.35 + n / 40));
      // NPCs stagger: a short stumble along the hit, and they can't shoot back during it
      // (at most once every 1.2 s, so a steady stream of fire doesn't pin them forever; the flinch above still shows every hit)
      if (this !== G.player && G.time - (this.lastStag ?? -9) > 1.2) {
        this.lastStag = G.time;
        const st = Math.min(0.5, 0.12 + n / 90);
        this.stagT = Math.max(this.stagT || 0, st); this.cool = Math.max(this.cool, st);
        this.vel.multiplyScalar(0.3).addScaledVector(dir, Math.min(2.5, n / 18)); this.vel.y = 0;
      }
    }
    this.lastHitN = n;
    this.onDamage?.(n, from);
    if (this.health <= 0) this.kill(from);
  }
  kill(from) {
    if (this.dead) return;
    this.dead = true; this.health = 0; this.deadT = 0;
    const d = this.hitDir;
    setDeathPose(this.h, this.hitLx ?? 0, this.hitLz ?? -1);
    // a hard hit carries the body a little way along the shot
    this.slide = d ? new THREE.Vector3(d.x, 0, d.z).normalize().multiplyScalar(Math.min(4.5, 0.8 + (this.lastHitN || 0) / 18)) : null;
    this.vel.set(0, 0, 0); this.crouch = false;
    if (this.mesh.visible && !this.swimming && !this.quietKill) { // a silent takedown leaves no blood
      // where the torso will come to rest: the slide's end point, plus half a body length in the fall direction
      const f = this.h.fall || -1, hx = Math.sin(this.heading) * f * 0.55, hz = Math.cos(this.heading) * f * 0.55;
      const sl = this.slide ? this.slide.clone().multiplyScalar(1 / 5) : new THREE.Vector3();
      G.fx.bloodPool?.({ x: this.pos.x + sl.x + hx, y: this.pos.y, z: this.pos.z + sl.z + hz });
    }
    this.onDeath?.(from);
  }
  deadSlide(dt) {
    if (!this.slide || this.slide.lengthSq() < 0.01) return;
    this.pos.addScaledVector(this.slide, dt); this.slide.multiplyScalar(Math.exp(-dt * 5));
    collideCircle(this.pos, this.radius, this.pos.y);
    const gy = groundY(this.pos.x, this.pos.z); if (Math.abs(gy - this.pos.y) < 0.6) this.pos.y = gy;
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
    G.fx.muzzle(o, dir, w.pellets ? 1.4 : w.auto ? 0.9 : 1);
    if (this === G.player) G.fx.casing(o, this.heading);
    const n = w.pellets || 1, spread = w.scope && this === G.player && !this.scoped ? 0.05 : w.spread * (this === G.player ? (this.speed > 1 ? 1.6 : 1) : 1.5);
    if (w.shoot) w.shoot(this, o, dir, shoot); // custom projectiles / beams (feature modules)
    else for (let k = 0; k < n; k++) {
      const d = dir.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * spread * 2)).normalize();
      shoot(this, o, d, w);
    }
    if (this === G.player) { G.noise = 1; G.recoil = (G.recoil || 0) + (w.kick ?? 0.015); G.shake = Math.max(G.shake || 0, w.pellets ? 0.35 : w.kick > 0.03 ? 0.15 : 0.05); }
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
const _tmp = new THREE.Vector3(), _n = { nx: 0, ny: 1, nz: 0 };
const STAND = [0.45, 1.05, 1.5], CROUCH = [0.35, 0.68, 0.95];
let lastWhiz = 0;
function shoot(shooter, o, d, w) {
  let best = raycastWorld(o, d, w.range, _n), hitC = null, hitV = null, worldN = { ..._n };
  const cands = [...G.peds, G.player];
  for (const c of cands) {
    if (c === shooter || c.dead || c.vehicle) continue;
    // capsule approx: legs, chest, head (lower when crouching)
    const hs = c.crouched() ? CROUCH : STAND;
    for (let i = 0; i < 3; i++) {
      const hy = hs[i];
      _tmp.set(c.pos.x, c.pos.y + hy, c.pos.z).sub(o);
      const t = _tmp.dot(d); if (t < 0 || t > best) continue;
      const perp2 = _tmp.lengthSq() - t * t, r = i === 2 ? 0.22 : 0.33;
      if (perp2 < r * r) { best = t; hitC = c; hitV = null; c._head = i === 2; }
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
  const byPlayer = shooter === G.player, P = G.player;
  // enemy rounds that pass close to the player crack past their head
  if (!byPlayer && hitC !== P && !P.vehicle && !P.dead) {
    _tmp.set(P.pos.x, P.pos.y + 1.3, P.pos.z).sub(o);
    const t = _tmp.dot(d);
    if (t > 2 && t < best + 1) {
      const miss = Math.sqrt(Math.max(0, _tmp.lengthSq() - t * t));
      if (miss < 1.8 && G.time - lastWhiz > 0.09) { lastWhiz = G.time; sfx('whiz', 1 - miss / 2.2); G.shake = Math.max(G.shake || 0, 0.08); }
    }
  }
  if (hitC) {
    const npcVsPlayer = hitC === P && !byPlayer, head = hitC._head && !npcVsPlayer;
    const wasAlive = !hitC.dead;
    hitC.damage(w.dmg * (head ? 2.5 : 1) * (npcVsPlayer ? 0.34 : 1), shooter, d);
    sfx('impact', byPlayer ? 0.5 : 0.35, end);
    if (byPlayer) {
      G.hitMarker = 0.15;
      if (head) sfx('headshot', 0.8); else sfx('hitmark', 0.5);
      if (wasAlive && hitC.dead) { G.killMarker = 0.45; sfx('kill', 0.6); }
    }
  } else if (hitV) {
    hitV.damage(w.dmg * 0.9, shooter); G.fx.sparks(end); sfx('hit', 0.4, end);
    if (w.dmg >= 25) hitV.dent(end.x, end.z, 0.5 + w.dmg / 80); // a heavy round leaves a small crease where it struck the panel
    if (byPlayer) { G.hitMarker = 0.1; if (hitV.driver && hitV.driver !== P && Math.random() < 0.08) hitV.driver.damage(w.dmg, shooter, d); }
  } else if (best < w.range) {
    G.fx.impact(end, worldN);
    if (Math.random() < (byPlayer ? 0.22 : 0.12)) sfx('ric', 0.35, end);
  }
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
      if (this.role === 'cop' || this.role === 'gang' || this.aggressive) {
        // crossfire from an ally (another mission enemy, or a cop hitting a cop) doesn't change who they fight
        const ally = from?.role && (from.missionEnemy && this.missionEnemy || from.role === this.role && this.role === 'cop');
        if (from && !ally) { this.mood = 'fight'; this.target = from; }
        if (this.cover && this.peeking) { this.peeking = false; this.peekT = 1 + Math.random(); } // hit while peeking: duck
      } else if (from) { this.mood = 'flee'; this.fleeFrom = from; this.say(rpick(SPEECH)); }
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
    if (this.dead) { this.deadT += dt; this.deadSlide(dt); return; }
    this.tickWeapon(dt);
    if (this.vehicle) return;
    const P = G.player, pp = P.vehicle ? P.vehicle.pos : P.pos;
    this.aiming = false;
    if (this.stagT > 0) { this.stagT -= dt; this.vel.multiplyScalar(Math.exp(-dt * 5)); this.physics(dt); return; }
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
    if (!T || T.dead) { this.mood = 'walk'; this.leaveCover(); return; }
    // police who have lost sight of the player don't know where they are: they run to the last-seen spot and search around it
    if (this.role === 'cop' && T === G.player && G.wanted > 0 && !G.policeSees && G.lastSeen) {
      this.leaveCover(); this.crouch = false;
      if (!this.searchAt || this.searchAt.distanceToSquared(G.lastSeen) > 1) { this.searchAt = G.lastSeen.clone(); this.searchOff = null; }
      if (!this.searchOff || this.searchT <= 0) { const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 14; this.searchOff = { x: Math.cos(a) * r, z: Math.sin(a) * r }; this.searchT = 3 + Math.random() * 3; }
      this.searchT -= dt;
      const sx = this.searchAt.x + this.searchOff.x - this.pos.x, sz = this.searchAt.z + this.searchOff.z - this.pos.z, sd = Math.hypot(sx, sz) || 1;
      if (sd > 1.5) this.heading = this.nav(sx / sd, sz / sd, sd > 25 ? 4.6 : 2.4, dt); else this.vel.multiplyScalar(0.8);
      return;
    }
    const tp = T.vehicle ? T.vehicle.pos : T.pos;
    const dx = tp.x - this.pos.x, dz = tp.z - this.pos.z, d = Math.hypot(dx, dz) || 1;
    this.heading += angDiff(this.heading, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
    const w = WEAPONS[this.weapon];
    const aimH = T.vehicle ? 0.9 : T.crouched?.() ? 0.75 : 1.1;
    this.losT = (this.losT || 0) - dt;
    if (this.losT <= 0) { this.losT = 0.3 + Math.random() * 0.2; this.hasLos = w.melee || this.los(tp, aimH); }
    this.noLosT = this.hasLos ? 0 : (this.noLosT || 0) + dt;
    let shooting;
    if (!w.melee && !T.vehicle && this.takeCover(dt, tp, w)) shooting = this.peeking && this.reloadT <= 0;
    else {
      this.crouch = false;
      const want = w.melee ? 1.2 : this.role === 'cop' ? 14 : 10;
      if (d > want + 2 || !this.hasLos) this.nav(dx / d, dz / d, d > 30 ? 5.5 : 4, dt);
      else { this.vel.multiplyScalar(0.8); if (Math.random() < 0.01) this.strafe = (Math.random() - 0.5) * 2; if (this.strafe) this.move(-dz / d * this.strafe, dx / d * this.strafe, 1.5, dt); }
      this.burst = (this.burst || 0) - dt;
      if (this.burst < -1.2) this.burst = 0.6 + Math.random();
      shooting = w.melee || this.burst > 0;
    }
    if (d < (w.melee ? 1.9 : w.range * 0.6) && this.hasLos) {
      this.aiming = !w.melee && (shooting || !this.cover);
      if (shooting) {
        const o = this.pos.clone().add(new THREE.Vector3(Math.sin(this.heading) * 0.6, 1.45, Math.cos(this.heading) * 0.6));
        const aimAt = tp.clone().add(new THREE.Vector3(0, aimH, 0));
        const dir = aimAt.sub(o).normalize();
        const moving = T.vehicle ? Math.min(1, T.vehicle.speed / 15) : Math.min(1, T.speed / 6);
        const acc = (this.role === 'cop' ? 0.065 - G.wanted * 0.005 : 0.075) + moving * 0.06;
        dir.x += (Math.random() - 0.5) * acc * 2; dir.y += (Math.random() - 0.5) * acc; dir.z += (Math.random() - 0.5) * acc * 2;
        this.fire(dir.normalize(), o);
      }
    }
    if (d > 200 && this.role !== 'cop') this.mood = 'walk';
  }
  // ---- cover: run to the far side of a nearby crate, crouch, pop up to shoot, duck again
  takeCover(dt, tp, w) {
    this.coverT = (this.coverT ?? Math.random() * 0.5) - dt;
    if (this.noLosT > 5 && this.cover) { this.leaveCover(); this.coverT = 4; this.noLosT = 0; } // pinned without a shot: advance for a while
    if (this.coverT <= 0) { this.coverT = 2.2 + Math.random() * 1.6; this.pickCover(tp, w); }
    const c = this.cover; if (!c) return false;
    const b = c.box, bx = (b.minX + b.maxX) / 2, bz = (b.minZ + b.maxZ) / 2;
    // flanked: the target is now on our side of the box, or right on top of us
    if ((c.spot.x - bx) * (bx - tp.x) + (c.spot.z - bz) * (bz - tp.z) < 0 || Math.hypot(tp.x - c.spot.x, tp.z - c.spot.z) < 5) { this.leaveCover(); this.coverT = 0.8; return false; }
    const sx = c.spot.x - this.pos.x, sz = c.spot.z - this.pos.z, sd = Math.hypot(sx, sz);
    if (sd > 0.45) { this.nav(sx / sd, sz / sd, sd > 3 ? 5.2 : 2.2, dt); this.crouch = sd < 1.5; this.peeking = false; this.atCover = false; return true; }
    this.vel.multiplyScalar(Math.exp(-dt * 10));
    if (!this.atCover) { this.atCover = true; this.peeking = false; this.peekT = 0.5 + Math.random() * 0.8; }
    this.peekT -= dt;
    if (this.peekT <= 0) {
      this.peeking = !this.peeking && this.reloadT <= 0; this.peekT = this.peeking ? 0.9 + Math.random() * 1.1 : 1.1 + Math.random() * 1.5;
      if (this.peeking) this.cool = Math.max(this.cool, 0.45 + Math.random() * 0.3); // takes a moment to aim after popping up: the player's window
    }
    this.crouch = !this.peeking;
    return true;
  }
  pickCover(tp, w) {
    const maxR = Math.min(50, w.range * 0.7);
    let best = null, bs = 1e9;
    for (const b of lowCover(this.pos.x, this.pos.z, 24)) {
      if (b !== this.cover?.box && G.peds.some((p) => p !== this && !p.dead && p.cover?.box === b)) continue; // one per crate
      const bx = (b.minX + b.maxX) / 2, bz = (b.minZ + b.maxZ) / 2;
      let ux = bx - tp.x, uz = bz - tp.z; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
      const ext = Math.abs(ux) * (b.maxX - b.minX) / 2 + Math.abs(uz) * (b.maxZ - b.minZ) / 2;
      const sx = bx + ux * (ext + 0.55), sz = bz + uz * (ext + 0.55);
      const toT = Math.hypot(tp.x - sx, tp.z - sz); if (toT < 7 || toT > maxR) continue;
      _q.set(sx, 0, sz); collideCircle(_q, this.radius, groundY(sx, sz)); if (Math.hypot(_q.x - sx, _q.z - sz) > 0.2) continue; // spot must be free
      const score = Math.hypot(sx - this.pos.x, sz - this.pos.z) + (b === this.cover?.box ? -4 : 0) + Math.random() * 2;
      if (score < bs) { bs = score; best = { box: b, spot: new THREE.Vector3(sx, 0, sz) }; }
    }
    if (best?.box !== this.cover?.box) this.atCover = false;
    this.cover = best;
  }
  leaveCover() { this.cover = null; this.crouch = false; this.atCover = false; this.peeking = false; }
  los(tp, h = 1.1) {
    const o = new THREE.Vector3(this.pos.x, this.pos.y + 1.45, this.pos.z), d = new THREE.Vector3(tp.x - o.x, tp.y + h - o.y, tp.z - o.z);
    const l = d.length(); d.divideScalar(l);
    return raycastWorld(o, d, l) >= l - 0.5;
  }
}
const _q = new THREE.Vector3();

export const LOOKS = {
  cop: { top: 0x1c2f55, bottom: 0x121a2a, cap: 0x101a30, female: false },
  gang: () => ({ top: rpick([0x111111, 0x2a2a2a, 0x5c0f0f]), bottom: 0x111111, jacket: rpick([0x111111, 0x3b2b1b, 0x101820]), glasses: Math.random() < 0.5, female: false }),
};
