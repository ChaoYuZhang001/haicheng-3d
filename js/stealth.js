// Stealth guards for the warehouse infiltration.
// Each guard walks a patrol route (or holds a post and looks around) with a vision cone drawn on the ground. The cone is as long
// as the distance at which he would spot you in your current stance, so it visibly shrinks when you crouch. While he can see you
// his suspicion fills (faster the closer you are); a "?" over his head means he noticed something and is coming to look, a full
// meter (or a gunshot, or hurting a guard) raises the alarm for everyone. From behind you can put one down silently with F;
// a guard who finds a downed colleague searches the area and stays on edge.
import * as THREE from 'three';
import { G, angDiff, clamp } from './state.js';
import { Ped } from './actors.js';
import { sfx } from './audio.js';

const LOOK = { top: 0x2b3440, bottom: 0x1d232b, jacket: 0x1f2a36, cap: 0x15191f, female: false };
const RANGE = 17, CROUCH = 9, HALF = 0.82; // metres standing / crouched, half-angle of the cone (rad)
export const guards = [];
export const alarm = { on: false, by: null };

let coneTex = null;
function coneTexture() {
  if (coneTex) return coneTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.97, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return (coneTex = new THREE.CanvasTexture(c));
}
const markTex = {};
function mark(ch, color) {
  const k = ch + color;
  if (!markTex[k]) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.font = 'bold 56px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(ch, 32, 34); g.fillStyle = color; g.fillText(ch, 32, 34);
    markTex[k] = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true });
  }
  return markTex[k];
}
const _c = new THREE.Color(), YEL = new THREE.Color(0xffe066), RED = new THREE.Color(0xff3020);

// route: [[x, z, wait seconds, look heading?], ...]; opts.post = { heading, sweep } for a guard who stands and scans
export function makeGuard(x, z, route, opts = {}) {
  const g = new Ped({ x, z, look: LOOK, role: 'gang', weapon: 'pistol', health: 70, aggressive: true });
  g.keep = true; g.missionEnemy = true; g.heading = opts.heading ?? opts.post?.heading ?? 0; g.walkSpeed = 1.35;
  g.st = { route: (route || []).map(([px, pz, wait = 2, look = null]) => ({ x: px, z: pz, wait, look })), wi: 0, wait: 0, sus: 0, alert: 0, inv: null, invT: 0, los: false, losT: 0, ko: false, found: false, post: opts.post || null, phase: Math.random() * 6, range: RANGE };
  const cone = new THREE.Mesh(new THREE.CircleGeometry(1, 28, -Math.PI / 2 - HALF, HALF * 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: coneTexture(), color: YEL, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  cone.position.y = 0.07; cone.renderOrder = 3; cone.scale.setScalar(RANGE); g.mesh.add(cone); g.cone = cone;
  const m = new THREE.Sprite(mark('?', '#ffd23b')); m.scale.set(0.55, 0.55, 1); m.position.y = 2.3; m.visible = false; m.renderOrder = 5; g.mesh.add(m); g.mark = m;
  g.onDamage = (n, from) => { if (!g.st.ko) raiseAlarm(g); }; // getting hurt any other way than a takedown
  g.think = guardThink;
  G.peds.push(g); guards.push(g);
  return g;
}

export function raiseAlarm(g) {
  if (alarm.on) return;
  alarm.on = true; alarm.by = g;
  sfx('wanted'); g?.say?.('有人闯进来了！');
  G.onAlarm?.(g);
}
export function clearGuards() {
  for (const g of guards) { g.keep = false; if (!g.dead) g.remove(); }
  guards.length = 0; alarm.on = false; alarm.by = null;
}
// the most alarmed guard (0..1), for the detection meter
export function suspicion() {
  if (alarm.on) return 1;
  let s = 0; for (const g of guards) if (!g.dead) s = Math.max(s, g.st.sus);
  return s;
}
// a guard you can reach from behind
export function takedownTarget() {
  const P = G.player; if (P.vehicle || P.dead || alarm.on) return null;
  for (const g of guards) {
    if (g.dead || g.st.ko) continue;
    const dx = P.pos.x - g.pos.x, dz = P.pos.z - g.pos.z, d = Math.hypot(dx, dz);
    if (d < 1.8 && Math.abs(P.pos.y - g.pos.y) < 0.6 && Math.abs(angDiff(g.heading, Math.atan2(dx, dz))) > 1.85 && g.st.sus < 0.7) return g;
  }
  return null;
}
export function takedown(g) {
  const P = G.player;
  P.heading = Math.atan2(g.pos.x - P.pos.x, g.pos.z - P.pos.z); P.punchT = 0.35;
  g.st.ko = true; g.quietKill = true; g.hitDir = null; g.hitLx = 0; g.hitLz = 1; // pushed from behind: falls on his face, no blood
  g.cone.visible = false; g.mark.visible = false;
  g.kill(P); sfx('punch', 0.45);
}

function guardThink(dt) {
  const s = this.st;
  if (this.dead) { this.deadT += dt; this.deadSlide(dt); this.cone.visible = false; this.mark.visible = false; return; }
  if (alarm.on) { // everyone fights once the alarm is up
    this.cone.visible = false; this.mark.material = mark('!', '#ff3020'); this.mark.visible = true;
    if (this.mood !== 'fight') { this.mood = 'fight'; this.target = G.player; }
    Ped.prototype.think.call(this, dt);
    return;
  }
  this.tickWeapon(dt);
  // ---- perception
  const P = G.player, pv = P.vehicle, pp = pv ? pv.pos : P.pos;
  const dx = pp.x - this.pos.x, dz = pp.z - this.pos.z, d = Math.hypot(dx, dz);
  const dark = (G.night || 0) > 0.55 ? 0.8 : 1;
  s.range = (pv ? 38 : P.crouched() ? CROUCH : RANGE) * dark * (s.alert > 0 ? 1.25 : 1);
  let vis = 0;
  if (!P.dead && Math.abs(pp.y - this.pos.y) < 4) {
    const ang = Math.abs(angDiff(this.heading, Math.atan2(dx, dz)));
    if (d < s.range && (ang < HALF || d < 1.5)) {
      if ((s.losT -= dt) <= 0) { s.losT = 0.12; s.los = this.los(pp, pv ? 0.9 : P.crouched() ? 0.7 : 1.15); }
      if (s.los) vis = 1 - d / s.range;
    } else s.losT = 0;
    // footsteps: running past close behind him makes him turn round
    if (!pv && d < 7 && P.realSpeed > 5 && !P.crouch && ang >= HALF && s.sus < 0.2) { s.inv = { x: pp.x, z: pp.z }; s.invT = 2.5; s.sus = 0.2; }
    if (G.noise > 0.9 && d < 70) { raiseAlarm(this); return; } // a gunshot
  }
  if (vis > 0) { s.sus = Math.min(1, s.sus + dt * (0.5 + vis * 2.4) * (s.alert > 0 ? 1.4 : 1)); s.inv = { x: pp.x, z: pp.z }; s.invT = 4; }
  else s.sus = Math.max(0, s.sus - dt * (s.inv ? 0.1 : 0.28));
  if (s.sus >= 1) { raiseAlarm(this); return; }
  // a downed colleague in view: search the area and stay on edge
  for (const o of guards) {
    if (o === this || !o.st.ko || o.st.found) continue;
    const ox = o.pos.x - this.pos.x, oz = o.pos.z - this.pos.z, od = Math.hypot(ox, oz);
    if (od < 13 && Math.abs(angDiff(this.heading, Math.atan2(ox, oz))) < HALF && this.los(o.pos, 0.25)) {
      o.st.found = true; s.alert = 40; s.inv = { x: o.pos.x, z: o.pos.z }; s.invT = 6; s.sus = Math.max(s.sus, 0.3);
      this.say?.('喂！醒醒！'); G.toast?.('有守卫发现了倒下的同伴，警戒范围变大了');
    }
  }
  s.alert = Math.max(0, s.alert - dt);
  // ---- movement: investigate what he noticed, else patrol / hold the post
  let tx = null, tz = null, speed = 1.35, face = null;
  if (s.inv) {
    const ix = s.inv.x - this.pos.x, iz = s.inv.z - this.pos.z, id = Math.hypot(ix, iz);
    if (id > 1.6 && (s.sus > 0.4 || s.invT > 3)) { tx = s.inv.x; tz = s.inv.z; speed = s.sus > 0.6 ? 2.4 : 1.7; s.scan = null; }
    else if (id > 1.6) { face = Math.atan2(ix, iz); s.scan = null; } // turn to look
    else { s.scan ??= this.heading; face = s.scan + Math.sin(G.time * 1.2 + s.phase) * 1.3; } // got there: look around
    if (vis === 0) s.invT -= dt;
    if (s.invT <= 0 && s.sus < 0.15) { s.inv = null; s.scan = null; }
  } else if (s.post) face = s.post.heading + Math.sin(G.time * 0.55 + s.phase) * (s.post.sweep ?? 0.6);
  else if (s.route.length) {
    const w = s.route[s.wi], wx = w.x - this.pos.x, wz = w.z - this.pos.z;
    if (Math.hypot(wx, wz) < 0.6) {
      s.wait += dt; face = w.look ?? this.heading;
      if (s.wait > w.wait) { s.wait = 0; s.wi = (s.wi + 1) % s.route.length; }
    } else { tx = w.x; tz = w.z; }
  }
  if (tx != null) {
    const mx = tx - this.pos.x, mz = tz - this.pos.z, md = Math.hypot(mx, mz) || 1;
    const hd = this.nav(mx / md, mz / md, speed, dt);
    this.heading += angDiff(this.heading, hd) * Math.min(1, dt * 5);
  } else {
    this.move(0, 0, 0, dt);
    if (face != null) this.heading += angDiff(this.heading, face) * Math.min(1, dt * 2.2);
  }
  this.physics(dt); this.checkStuck(dt);
  // ---- what the player sees: cone length and colour, ? over the head
  const sc = this.cone.scale.x + (s.range - this.cone.scale.x) * Math.min(1, dt * 6);
  this.cone.scale.setScalar(sc); this.cone.visible = true;
  _c.copy(YEL).lerp(RED, clamp(s.sus * 1.25, 0, 1)); this.cone.material.color.copy(_c);
  this.cone.material.opacity = 0.24 + s.sus * 0.3;
  this.mark.visible = s.sus > 0.06 || !!s.inv;
  if (this.mark.visible) { this.mark.material = mark(s.sus > 0.6 ? '!' : '?', s.sus > 0.6 ? '#ff6a20' : '#ffd23b'); const k = 0.5 + s.sus * 0.35; this.mark.scale.set(k, k, 1); }
}
