// Population manager: pedestrians, traffic, parked cars, police / wanted system
import * as THREE from 'three';
import { G, rpick, clamp, angDiff } from './state.js';
import { blocks, groundY, CURB, collideCircle, near, RIVER, bridgeAt } from './world.js';
import { Vehicle, startTraffic, updateTraffic, randomLaneSpot, steerTo } from './vehicles.js';
import { Ped, LOOKS } from './actors.js';
import { vehHit } from './player.js';
import { sfx } from './audio.js';

const PED_MAX = () => (G.settings?.quality > 1 ? 70 : 48);
const CAR_MAX = () => (G.settings?.quality > 1 ? 45 : 32);
const PED_R = 110, CAR_R = 230;

function focus() { return G.player.vehicle ? G.player.vehicle.pos : G.player.pos; }

function freeSpot(x, z, r) { const p = { x, z }; collideCircle(p, r, 0.5); return Math.abs(p.x - x) < 0.01 && Math.abs(p.z - z) < 0.01; }

export function spawnPed(nearPos, rMin = 40, rMax = PED_R, opts = {}) {
  for (let t = 0; t < 12; t++) {
    const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
    const x = nearPos.x + Math.cos(a) * r, z = nearPos.z + Math.sin(a) * r;
    const b = blocks.find((bb) => x > bb.x0 && x < bb.x1 && z > bb.z0 && z < bb.z1);
    if (!b) continue;
    // snap to sidewalk ring
    const e = 2.6, cands = [[x, b.z0 + e], [x, b.z1 - e], [b.x0 + e, z], [b.x1 - e, z]];
    const [sx, sz] = rpick(cands);
    if (!freeSpot(sx, sz, 0.4)) continue;
    const role = opts.role || 'civ';
    const look = role === 'cop' ? LOOKS.cop : role === 'gang' ? LOOKS.gang() : { skirt: Math.random() < 0.3 };
    const p = new Ped({ x: sx, z: sz, look, role, weapon: opts.weapon || (role === 'cop' ? 'pistol' : role === 'gang' ? rpick(['pistol', 'smg', 'fist']) : 'fist'), health: role === 'cop' ? 80 : 60, aggressive: opts.aggressive });
    p.block = b; G.peds.push(p); return p;
  }
  return null;
}

export function spawnTraffic(rMin = 80, rMax = CAR_R, type) {
  const f = focus(), spot = randomLaneSpot(f.x, f.z, rMin, rMax);
  if (!spot) return null;
  const t = type || pickType();
  const v = new Vehicle(t, undefined, 0, 0, 0);
  startTraffic(v, spot.a, spot.b, spot.s);
  // avoid stacking
  for (const o of G.vehicles) if (o !== v && o.pos.distanceTo(v.pos) < 8) { v.remove(); return null; }
  const drv = new Ped({ x: v.pos.x, z: v.pos.z, look: t === 'police' ? LOOKS.cop : {}, role: t === 'police' ? 'cop' : 'civ', weapon: t === 'police' ? 'pistol' : 'fist' });
  drv.vehicle = v; drv.mesh.visible = false; v.driver = drv;
  if (v.kind === 'bike') v.mount(drv); // riders are out in the open
  v.sync(); return v;
}
// Shanghai traffic: plenty of electric cars, the odd supercar
// feature modules add [type, share] pairs here; each share is taken off the top before the stock mix
export const TRAFFIC_EXT = [];
function pickType() { let x = Math.random(); for (const [t, s] of TRAFFIC_EXT) { if (x < s) return t; x -= s; } const r = Math.random(); return r < 0.36 ? 'sedan' : r < 0.52 ? 'taxi' : r < 0.62 ? 'suv' : r < 0.7 ? 'ev' : r < 0.77 ? 'van' : r < 0.83 ? 'bus' : r < 0.88 ? 'sports' : r < 0.895 ? 'super' : r < 0.93 ? 'police' : 'bike'; }

export function spawnParked(x, z, heading, type) { let t = type || pickType(); if (!type && t === 'bike') t = 'sedan'; const v = new Vehicle(t, undefined, x, z, heading); v.parked = true; v.sync(); return v; }

// --------------------------------------------------------- wanted system
G.stats = { kills: 0, crimes: 0, missions: 0 };
G.crime = (level, kind) => {
  // witnesses: any cop nearby or random civilians (most crimes are seen)
  const f = focus();
  const copNear = G.peds.some((p) => p.role === 'cop' && !p.dead && p.pos.distanceTo(f) < 60) || G.vehicles.some((v) => v.type === 'police' && v.driver && v.driver !== G.player && v.pos.distanceTo(f) < 70);
  if (kind === 'carjack' && !copNear && Math.random() < 0.6) return;
  if (kind === 'assault' && !copNear && Math.random() < 0.5) return;
  G.stats.crimes++;
  G.wantedHeat += level * (copNear ? 1.6 : 1);
  const target = G.wantedHeat > 18 ? 5 : G.wantedHeat > 11 ? 4 : G.wantedHeat > 6 ? 3 : G.wantedHeat > 2.5 ? 2 : 1;
  const newW = Math.max(G.wanted, Math.min(5, target));
  if (newW > G.wanted) { sfx('wanted'); G.toast?.(newW >= 4 ? '特警出动！' : '警察正在追捕你'); }
  G.wanted = newW; G.wantedCooldown = 0; G.lastSeen = f.clone();
};
G.setWanted = (n) => { G.wanted = n; G.wantedHeat = [0, 1, 3, 7, 12, 19][n]; G.wantedCooldown = 0; if (n) G.lastSeen = focus().clone(); };

function updateWanted(dt) {
  if (G.wanted <= 0) return;
  const f = focus();
  // can any police see the player?
  let seen = false;
  for (const p of G.peds) if (p.role === 'cop' && !p.dead && p.pos.distanceTo(f) < 50) { seen = true; break; }
  if (!seen) for (const v of G.vehicles) if (v.type === 'police' && !v.dead && v.driver && v.driver !== G.player && v.pos.distanceTo(f) < 65) { seen = true; break; }
  if (seen) { G.wantedCooldown = 0; G.lastSeen = f.clone(); G.evading = false; }
  else {
    G.wantedCooldown += dt; G.evading = true;
    if (G.wantedCooldown > 8 + G.wanted * 4) { G.wanted--; G.wantedHeat = [0, 1, 3, 7, 12, 19][G.wanted]; G.wantedCooldown = 0; if (G.wanted === 0) { G.toast?.('摆脱了警察'); G.evading = false; } }
  }
  G.policeTimer = (G.policeTimer || 0) - dt;
  const cars = G.vehicles.filter((v) => v.type === 'police' && v.chasing && !v.dead).length;
  const cops = G.peds.filter((p) => p.role === 'cop' && !p.dead).length;
  if (G.policeTimer <= 0) {
    G.policeTimer = 6 - G.wanted * 0.8;
    if (cars < [0, 1, 2, 4, 5, 7][G.wanted]) {
      const v = spawnTraffic(90, 180, 'police');
      if (v) { v.chasing = true; v.mode = 'chase'; v.siren = true; v.ai = {}; if (G.wanted >= 4) v.health = 1500; }
    }
    if (cops < G.wanted * 3 && !G.player.vehicle) spawnPed(f, 40, 70, { role: 'cop', weapon: G.wanted >= 3 ? 'smg' : 'pistol' });
    if (cops < G.wanted * 3 && G.wanted >= 4) spawnPed(f, 40, 70, { role: 'cop', weapon: 'rifle' });
  }
  // police helicopter at 3+
  if (G.wanted >= 3) heli(dt, f); else if (G.heli) G.heli.mesh.visible = false;
}

// ------------------------------------------------------------- helicopter
function heliModel() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 12).scale(1, 0.9, 1.7), new THREE.MeshStandardMaterial({ color: 0x1d3f7a, metalness: 0.5, roughness: 0.4 }));
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.4, 6, 8).rotateX(Math.PI / 2).translate(0, 0.3, -4.5), body.material);
  const rotor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.06, 0.4), new THREE.MeshStandardMaterial({ color: 0x111111 }));
  rotor.position.y = 1.7;
  const light = new THREE.SpotLight(0xffffff, 0, 160, 0.22, 0.4, 1); light.position.set(0, -1, 1);
  g.add(body, tail, rotor, light, light.target);
  return { mesh: g, rotor, light };
}
function heli(dt, f) {
  if (!G.heli) { G.heli = heliModel(); G.scene.add(G.heli.mesh); G.heli.mesh.position.set(f.x + 150, 90, f.z); }
  const h = G.heli; h.mesh.visible = true;
  const a = G.time * 0.3, tx = f.x + Math.cos(a) * 35, tz = f.z + Math.sin(a) * 35;
  h.mesh.position.x += (tx - h.mesh.position.x) * dt * 0.6; h.mesh.position.z += (tz - h.mesh.position.z) * dt * 0.6;
  h.mesh.position.y += (Math.max(55, f.y + 25) - h.mesh.position.y) * dt * 0.5; // stays above a player who flies
  h.mesh.lookAt(f.x, h.mesh.position.y, f.z);
  h.rotor.rotation.y += dt * 30;
  h.light.intensity = G.night > 0.4 ? 800 : 0; h.light.target.position.set(0, -60, 25);
  h.light.target.position.copy(h.mesh.worldToLocal(new THREE.Vector3(f.x, 0, f.z)));
  G.wantedCooldown = Math.min(G.wantedCooldown, 4); // helicopter keeps eyes on you, unless under cover
  if (G.wanted >= 4 && Math.random() < dt * 2) {
    const o = h.mesh.position.clone(), d = new THREE.Vector3(f.x, f.y + 1, f.z).sub(o).normalize();
    d.x += (Math.random() - 0.5) * 0.06; d.z += (Math.random() - 0.5) * 0.06;
    const fake = { pos: o, heading: 0, vehicle: null };
    G.fx.tracer(o, o.clone().addScaledVector(d, o.distanceTo(f)));
    sfx('rifle', 0.5, o);
    if (Math.random() < 0.25) { const pl = G.player; if (pl.vehicle) pl.vehicle.damage(20, 'heli'); else pl.damage(6, fake, d); }
  }
}

// ------------------------------------------------------------- update loop
export function updatePopulation(dt) {
  const f = focus();
  // despawn far
  for (let i = G.peds.length - 1; i >= 0; i--) {
    const p = G.peds[i];
    if (p.keep) continue;
    const d = p.pos.distanceTo(f);
    if (d > PED_R + 40 || (p.dead && p.deadT > 25)) p.remove();
  }
  for (let i = G.vehicles.length - 1; i >= 0; i--) {
    const v = G.vehicles[i];
    if (v.keep || v === G.player.vehicle) continue;
    const d = v.pos.distanceTo(f);
    if (d > CAR_R + 60 || (v.dead && d > 80) || (v.sinking && v.pos.y < -6.5)) v.remove();
    else if (v.chasing && G.wanted === 0 && d > 90) v.remove();
  }
  // spawn
  const liveP = G.peds.filter((p) => !p.dead && !p.vehicle).length;
  if (liveP < PED_MAX() && Math.random() < 0.5) { const p = spawnPed(f, 45, PED_R); if (p && G.night > 0.6 && Math.random() < 0.25) { p.role = 'gang'; } }
  const liveC = G.vehicles.filter((v) => v.mode === 'traffic').length;
  if (liveC < CAR_MAX() && Math.random() < 0.4) spawnTraffic(G.started ? 120 : 30, CAR_R);

  // AI
  for (const p of G.peds) { p.think(dt); const near = p.pos.distanceTo(f) < (p.farVis || 85); p.mesh.visible = near && !p.vehicle && !p.hidden; if (near) p.sync(dt); } // farVis: story targets seen through a scope or from the air
  for (const v of G.vehicles) {
    if (v === G.player.vehicle) { v.sync(); continue; }
    if (v.burning) { v.fireT -= dt; if (Math.random() < 0.5) G.fx.fire(v.pos.clone().add(new THREE.Vector3(0, v.t.H, v.t.L * 0.35).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0))); if (v.fireT <= 0) v.explode(); }
    else if (v.health < 350 && !v.dead && Math.random() < 0.3) G.fx.smoke(v.pos.clone().add(new THREE.Vector3(Math.sin(v.heading) * v.t.L * 0.35, v.t.H * 0.8, Math.cos(v.heading) * v.t.L * 0.35)), 0.25);
    if (v.dead && Math.random() < 0.2) G.fx.smoke(v.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 0.1);
    if (v.mode === 'traffic') updateTraffic(v, dt);
    else if (v.mode === 'chase' && v.driver && !v.driver.dead) {
      if (G.wanted === 0) { v.mode = 'free'; v.siren = false; }
      else {
        // they can't follow onto the water: a boat (or a swimmer) is shadowed along the riverside road
        const pv = G.player.vehicle, onRiver = Math.abs(f.x) < RIVER && bridgeAt(f.z) === null;
        steerTo(v, onRiver ? (Math.sign(v.pos.x) || 1) * 100 : f.x, f.z, dt, 1.0);
        const d = Math.hypot(f.x - v.pos.x, f.z - v.pos.z);
        // cops leave car when close and player on foot
        if (!pv && d < 14 && v.speed < 3) {
          const cop = v.driver; v.driver = null; v.mode = 'free';
          cop.vehicle = null; cop.pos.copy(v.pos).add(new THREE.Vector3(-Math.cos(v.heading) * 2, 0, Math.sin(v.heading) * 2));
          cop.mesh.visible = true; cop.mood = 'fight'; cop.target = G.player; if (!G.peds.includes(cop)) G.peds.push(cop);
          if (G.wanted >= 3) { const c2 = new Ped({ x: v.pos.x + Math.cos(v.heading) * 2, z: v.pos.z - Math.sin(v.heading) * 2, look: LOOKS.cop, role: 'cop', weapon: G.wanted >= 4 ? 'rifle' : 'smg', health: 80 }); c2.mood = 'fight'; c2.target = G.player; G.peds.push(c2); }
        }
        // cops in cars shoot at 4+
        if (G.wanted >= 4 && d < 30 && Math.random() < dt * 1.5) {
          const o = v.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), dir = new THREE.Vector3(f.x, f.y + 1, f.z).sub(o).normalize();
          dir.x += (Math.random() - 0.5) * 0.1; dir.z += (Math.random() - 0.5) * 0.1;
          v.driver.fire(dir.normalize(), o.addScaledVector(dir, 2.5));
        }
      }
    } else if (v.mode === 'flee' && v.driver && !v.driver.dead) {
      steerTo(v, f.x, f.z, dt, 1, true); v.fleeT -= dt; if (v.fleeT <= 0) v.mode = 'free';
    } else if (v.mode === 'mission') { v.missionAI?.(v, dt); }
    else if (v.mode === 'free' || v.mode === 'player') {
      v.drive({ throttle: 0, steer: 0, brake: true }, dt);
      if (v.driver && v.driver !== G.player && !v.driver.dead && !v.dead && v.hitByPlayer > 0) {
        v.hitByPlayer -= dt;
        if (v.hitByPlayer <= 0) { // resume: re-snap to the nearest lane
          const spot = randomLaneSpot(v.pos.x, v.pos.z, 0, 25);
          if (spot) startTraffic(v, spot.a, spot.b, spot.s);
        }
      }
    }
    if (v !== G.player.vehicle && v.mode !== 'traffic') for (const o of G.vehicles) if (o !== v && o !== G.player.vehicle && o.pos.distanceTo(v.pos) < 12) vehHit(v, o);
    const dv = v.pos.distanceTo(f); v.mesh.visible = dv < (v.farVis || 330); if (dv < (v.farVis || 260)) v.sync();
  }
  updateWanted(dt);
  G.noise = Math.max(0, (G.noise || 0) - dt * 2);
}
