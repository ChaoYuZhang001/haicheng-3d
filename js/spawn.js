// Population manager: pedestrians, traffic, parked cars, police / wanted system
import * as THREE from 'three';
import { G, rpick, clamp, angDiff } from './state.js';
import { blocks, groundY, CURB, collideCircle, near, RIVER, bridgeAt, raycastWorld } from './world.js';
import { Vehicle, startTraffic, updateTraffic, randomLaneSpot, steerTo } from './vehicles.js';
import { Ped, LOOKS } from './actors.js';
import { vehHit } from './player.js';
import { sfx } from './audio.js';

const PED_MAX = () => (G.settings?.quality > 1 ? 70 : 48);
const CAR_MAX = () => (G.settings?.quality > 1 ? 45 : 32);
const PED_R = 110, CAR_R = 230;

const _o = new THREE.Vector3(), _d = new THREE.Vector3();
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
const HEAT = [0, 1, 4, 10, 19, 31]; // heat at the floor of each star level
G.crime = (level, kind) => {
  // witnesses: any cop nearby or random civilians (most crimes are seen)
  const f = focus();
  const copNear = G.peds.some((p) => p.role === 'cop' && !p.dead && p.pos.distanceTo(f) < 60) || G.vehicles.some((v) => v.type === 'police' && v.driver && v.driver !== G.player && v.pos.distanceTo(f) < 70);
  if (kind === 'carjack' && !copNear && Math.random() < 0.6) return;
  if (kind === 'assault' && !copNear && Math.random() < 0.7) return;
  if (kind === 'murder' && !copNear && Math.random() < 0.25) return; // nobody saw it
  G.stats.crimes++;
  // heat builds slowly: one street killing is 1 star, a spree climbs through 2-3, and 4-5 stars need cops dying or a long rampage
  G.wantedHeat += level * (copNear ? 1.3 : 0.7);
  const target = G.wantedHeat > 30 ? 5 : G.wantedHeat > 18 ? 4 : G.wantedHeat > 9 ? 3 : G.wantedHeat > 3.5 ? 2 : 1;
  // stars only climb past 2 when the police are actually there to see it, and by one star per crime at most
  const cap = copNear ? 5 : Math.max(2, G.wanted);
  const newW = Math.max(G.wanted, Math.min(cap, target, G.wanted + 1));
  if (newW > G.wanted) { sfx('wanted'); G.toast?.(newW >= 4 ? '特警出动！' : '警察正在追捕你'); }
  G.wanted = newW; G.wantedCooldown = 0; G.lastSeen = f.clone();
};
G.setWanted = (n) => { G.wanted = n; G.wantedHeat = HEAT[n]; G.wantedCooldown = 0; if (n) G.lastSeen = focus().clone(); };

function updateWanted(dt) {
  if (G.wanted <= 0) return;
  const f = focus();
  // can any police see the player?
  // police see you only within range AND with a clear line of sight (buildings, tunnels and corners break it)
  G.sightT = (G.sightT || 0) - dt;
  if (G.sightT <= 0) {
    G.sightT = 0.25; let seen = false;
    const sees = (o, r) => {
      // arm's reach only: a cop right beside you sees you even with a wall corner between, but 6 m was enough to
      // see through a whole building and keep the wanted level pinned (the cooldown never started)
      const dx = f.x - o.x, dz = f.z - o.z, d = Math.hypot(dx, dz); if (d > r) return false; if (d < 1.5) return true;
      _o.set(o.x, o.y + 1.5, o.z); _d.set(dx, f.y + 1 - _o.y, dz); const l = _d.length(); _d.divideScalar(l);
      return raycastWorld(_o, _d, l) >= l - 1.5;
    };
    for (const p of G.peds) if (p.role === 'cop' && !p.dead && !p.vehicle && sees(p.pos, 40)) { seen = true; break; }
    if (!seen) for (const v of G.vehicles) if (v.type === 'police' && !v.dead && v.driver && v.driver !== G.player && sees(v.pos, 55)) { seen = true; break; }
    if (!seen && G.heli?.mesh.visible && G.heli.locked) seen = true;
    G.policeSees = seen;
  }
  if (G.policeSees) { G.wantedCooldown = 0; G.lastSeen = f.clone(); G.evading = false; }
  else {
    G.wantedCooldown += dt; G.evading = true;
    // out of sight long enough: lose one star at a time (6 s at 1 star, 14 s at 5)
    if (G.wantedCooldown > 4 + G.wanted * 2) { G.wanted--; G.wantedHeat = HEAT[G.wanted]; G.wantedCooldown = 0; if (G.wanted === 0) { G.toast?.('摆脱了警察'); G.evading = false; } }
  }
  G.policeTimer = (G.policeTimer || 0) - dt;
  const cars = G.vehicles.filter((v) => v.type === 'police' && v.chasing && !v.dead).length;
  const cops = G.peds.filter((p) => p.role === 'cop' && !p.dead).length;
  if (G.policeTimer <= 0) {
    G.policeTimer = 7 - G.wanted * 0.8;
    if (cars < [0, 1, 2, 3, 4, 6][G.wanted]) {
      const v = spawnTraffic(90, 180, 'police');
      if (v) { v.chasing = true; v.mode = 'chase'; v.siren = true; v.ai = {}; if (G.wanted >= 4) v.health = 1500; }
    }
    const sp = G.policeSees || !G.lastSeen ? f : G.lastSeen; // reinforcements arrive where the police think you are
    if (cops < G.wanted * 2 && !G.player.vehicle) spawnPed(sp, 40, 70, { role: 'cop', weapon: G.wanted >= 3 ? 'smg' : 'pistol' });
    if (cops < G.wanted * 2 && G.wanted >= 4) spawnPed(sp, 40, 70, { role: 'cop', weapon: 'rifle' });
  }
  // police helicopter at 3+
  if (G.wanted >= 3) heli(dt, f); else if (G.heli) { G.heli.mesh.visible = false; G.heli.locked = false; G.heli.light.intensity = 0; }
}

// ------------------------------------------------------------- helicopter
function heliModel() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 12).scale(1, 0.9, 1.7), new THREE.MeshStandardMaterial({ color: 0x1d3f7a, metalness: 0.5, roughness: 0.4 }));
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.4, 6, 8).rotateX(Math.PI / 2).translate(0, 0.3, -4.5), body.material);
  const rotor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.06, 0.4), new THREE.MeshStandardMaterial({ color: 0x111111 }));
  rotor.position.y = 1.7;
  const light = new THREE.SpotLight(0xdfe8ff, 0, 140, 0.17, 0.6, 1.2); light.position.set(0, -1, 1);
  g.add(body, tail, rotor, light, light.target);
  return { mesh: g, rotor, light };
}
function heli(dt, f) {
  if (!G.heli) { G.heli = heliModel(); G.scene.add(G.heli.mesh); G.heli.mesh.position.set(f.x + 150, 90, f.z); }
  const h = G.heli; h.mesh.visible = true;
  const c = h.locked || !G.lastSeen ? f : G.lastSeen; // circles the player while it has them, the last-seen spot while searching
  const a = G.time * 0.3, tx = c.x + Math.cos(a) * 35, tz = c.z + Math.sin(a) * 35;
  // top speed ~24 m/s (86 km/h), so a fast car can outrun it
  { const mx = (tx - h.mesh.position.x) * 0.6, mz = (tz - h.mesh.position.z) * 0.6, m = Math.hypot(mx, mz), k = m > 24 ? 24 / m : 1; h.mesh.position.x += mx * k * dt; h.mesh.position.z += mz * k * dt; }
  h.mesh.position.y += (Math.max(55, f.y + 25) - h.mesh.position.y) * dt * 0.5; // stays above a player who flies
  h.mesh.lookAt(f.x, h.mesh.position.y, f.z);
  h.rotor.rotation.y += dt * 30;
  // the searchlight sweeps toward where you were last seen; it locks on only with a clear view from above
  const ls = G.lastSeen || f;
  h.aim = h.aim || new THREE.Vector3(ls.x, 0, ls.z);
  const sweep = h.locked ? 0 : 9, sx = ls.x + Math.cos(G.time * 0.9) * sweep, sz = ls.z + Math.sin(G.time * 1.3) * sweep;
  h.aim.x += ((h.locked ? f.x : sx) - h.aim.x) * Math.min(1, dt * (h.locked ? 3 : 0.8)); h.aim.z += ((h.locked ? f.z : sz) - h.aim.z) * Math.min(1, dt * (h.locked ? 3 : 0.8));
  h.light.intensity = G.night > 0.4 ? 260 : 0;
  h.light.target.position.copy(h.mesh.worldToLocal(new THREE.Vector3(h.aim.x, 0, h.aim.z)));
  h.checkT = (h.checkT || 0) - dt;
  if (h.checkT <= 0) {
    h.checkT = 0.3;
    const o = h.mesh.position; _d.set(f.x - o.x, f.y + 1 - o.y, f.z - o.z); const l = _d.length(); _d.divideScalar(l);
    const clear = raycastWorld(o, _d, l) >= l - 1.5, near = Math.hypot(h.aim.x - f.x, h.aim.z - f.z) < 14;
    const range = Math.hypot(o.x - f.x, o.z - f.z) < 75; // too far away and the beam can't follow
    h.locked = clear && range && (near || h.locked);
  }
  if (G.wanted >= 4 && h.locked && Math.random() < dt * 2) {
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
        const tgt = G.policeSees || !G.lastSeen ? f : G.lastSeen; // lost sight: head for where they last saw you
        steerTo(v, onRiver ? (Math.sign(v.pos.x) || 1) * 100 : tgt.x, tgt.z, dt, G.policeSees ? 1.0 : 0.8);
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
