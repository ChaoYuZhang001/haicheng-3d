// Shared helpers for story missions: markers, dialogue, game-time timers, spawning mission cars and people.
import * as THREE from 'three';
import { G } from './state.js';
import { Vehicle, TYPES } from './vehicles.js';
import { Ped, LOOKS } from './actors.js';
import { groundY } from './world.js';

export const markerMat = new THREE.MeshBasicMaterial({ color: 0xffd23b, transparent: true, opacity: 0.35, depthWrite: false });
export const cpMat = new THREE.MeshBasicMaterial({ color: 0xffd23b, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
// glowing cylinder marker; y defaults to the ground under it (pass a height for rooftops)
export function ring(x, z, r = 2.2, mat = markerMat, y = groundY(x, z)) {
  const g = new THREE.Group();
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 3, 32, 1, true), mat);
  cyl.position.y = 1.5; g.add(cyl);
  g.position.set(x, y, z); G.scene.add(g); return g;
}

export const hero = (s) => s.replaceAll('陈龙', G.heroName || '陈龙').replaceAll('阿龙', G.heroNick || '阿龙');
export const say = (who, text, t = 4.5) => G.subtitle?.(hero(who), hero(text), t);
export const objective = (t) => G.objective?.(t);
export function dist(a, x, z) { return Math.hypot(a.x - x, a.z - z); }
export const P = () => G.player;
export const PP = () => (P().vehicle ? P().vehicle.pos : P().pos);

// game-time timers (pause-safe, cleared when a mission ends)
let timers = [];
export function later(fn, ms) { timers.push({ t: ms / 1000, fn }); }
export function clearTimers() { timers = []; }
export function tickTimers(dt) {
  for (const t of timers) if ((t.t -= dt) <= 0 && !t.done) { t.done = true; t.fn(); }
  timers = timers.filter((t) => !t.done);
}
// a line of dialogue after `ms`, then the next one when it has been read: lines = [[who, text, seconds], ...]
export function talk(lines, ms = 0) {
  let at = ms;
  for (const [who, text, t = 4] of lines) { later(() => say(who, text, t), at); at += t * 1000 + 250; }
  return at; // when the last line has finished
}

export function spawnCar(type, x, z, heading, color) { const v = new Vehicle(type, color, x, z, heading); v.keep = true; v.sync(); return v; }
export function spawnEnemy(x, z, weapon = 'pistol', health = 70, look) {
  const p = new Ped({ x, z, look: look || LOOKS.gang(), role: 'gang', weapon, health, aggressive: true });
  p.keep = true; p.mood = 'walk'; p.state = 'idle'; G.peds.push(p); p.missionEnemy = true; return p;
}
export function npc(x, z, look, heading = 0) {
  const p = new Ped({ x, z, look, role: 'mission', weapon: 'fist', health: 100 });
  p.keep = true; p.god = true; p.heading = heading; p.mood = 'idle'; p.think = function (dt) { this.vel.set(0, 0, 0); this.physics(dt); }; G.peds.push(p); return p;
}
export function blipAt(x, z, color = '#ffd23b') { return { x, z, color }; }
// a hidden gunman at the wheel of a mission vehicle (he shoots out of it with crewFire)
export function crew(v, weapon = 'smg', look) {
  const d = new Ped({ x: v.pos.x, z: v.pos.z, look: look || LOOKS.gang(), role: 'gang', weapon, health: 80 });
  d.vehicle = v; d.mesh.visible = false; d.keep = true; d.missionEnemy = true; v.driver = d; v.locked = true; v.mode = 'mission'; v.ai = {};
  return d;
}
// fire from a vehicle at a point, with some scatter
const _o = new THREE.Vector3(), _d = new THREE.Vector3();
export function crewFire(v, at, spread = 0.08, up = 1.4) {
  const g = v.driver; if (!g || g.dead || v.dead) return;
  // the gunman isn't in G.peds, so nothing else runs his weapon clock: catch it up here
  g.tickWeapon(Math.min(1, G.time - (g.lastFireCheck ?? G.time))); g.lastFireCheck = G.time;
  _o.copy(v.pos); _o.y += up;
  _d.set(at.x - _o.x, at.y + 1 - _o.y, at.z - _o.z).normalize();
  _d.x += (Math.random() - 0.5) * spread; _d.y += (Math.random() - 0.5) * spread * 0.5; _d.z += (Math.random() - 0.5) * spread;
  _d.normalize();
  v.driver.fire(_d.clone(), _o.clone().addScaledVector(_d, v.t.L * 0.4 + 1.2));
}
// a mission vehicle with its own top speed (TYPES are shared, so copy before changing)
export function tune(v, over) { v.t = { ...TYPES[v.type], ...over }; return v; }
