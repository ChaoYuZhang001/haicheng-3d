// Spawn points: given an anchor (a mission giver, a hospital), find a free spot on the pavement near it
// and a facing that looks down the open street (and at the anchor's marker when one is wanted).
// Runs only when the player is placed (new game, continue, death, end of the intro): never per frame.
import * as THREE from 'three';
import { collideCircle, raycastWorld, onRoad, groundY, RIVER, instances } from './world.js';
import { angDiff } from './state.js';

const RINGS = [[5, 6.5, 8, 10, 12.5, 15, 19, 24, 30], [36, 44, 54, 66, 80]], ANG = 16, DIRS = 24, VIEW = 60, CLEAR = 6;
const _p = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3();
let posts = []; // lamp posts and tree trunks near the anchor (not colliders, but they block the chase camera)
const postNear = (x, z, r) => posts.some((q) => (q[0] - x) ** 2 + (q[1] - z) ** 2 < r * r);
// does a post stand on the 5.2 m line from the player back to the chase camera?
const postBehind = (x, z, a) => { for (let t = 0.8; t <= 5.6; t += 0.8) if (postNear(x - Math.sin(a) * t, z - Math.cos(a) * t, 0.6)) return true; return false; };
const ray = (x, z, yaw, max) => { _o.set(x, groundY(x, z) + 1.5, z); _d.set(Math.sin(yaw), 0, Math.cos(yaw)); return raycastWorld(_o, _d, max); };

function free(x, z) {
  if (Math.abs(x) < RIVER + 3) return false; // the Huangpu and its edge
  if (onRoad(x, z)) return false; // never in traffic
  if (postNear(x, z, 1.2)) return false;
  const y = groundY(x, z); if (y < -0.5) return false;
  _p.set(x, 0, z); collideCircle(_p, 0.7, y);
  return Math.hypot(_p.x - x, _p.z - z) < 1e-3;
}

// best facing from (x,z): most open view, a bonus when the target (tx,tz) is in the middle of the screen,
// and room behind for the chase camera (5.2 m back)
function facing(x, z, tx, tz) {
  const ta = tx == null ? null : Math.atan2(tx - x, tz - z);
  let best = -1e9, yaw = 0, open = 0;
  for (let i = 0; i < DIRS; i++) {
    const a = (i / DIRS) * Math.PI * 2, f = ray(x, z, a, VIEW), b = ray(x, z, a + Math.PI, 6);
    let s = Math.min(f, 40) + Math.min(b, 5) * 2 - (postBehind(x, z, a) ? 25 : 0) - (f < CLEAR ? 200 : 0); // never nose to a wall
    if (ta != null) s += Math.max(0, 1 - Math.abs(angDiff(a, ta)) / 0.6) * 30; // marker within ~35 degrees of centre
    if (s > best) { best = s; yaw = a; open = f; }
  }
  return { yaw, open, score: best };
}

// anchor (ax,az); opts.look: keep the anchor in view (mission marker); opts.min: stay at least this far (the giver's 2.5 m trigger);
// opts.toward {x,z}: without look, prefer facing that way (e.g. the next mission after a hospital respawn)
export function findSpawn(ax, az, opts = {}) {
  const look = opts.look !== false, min = opts.min ?? 4;
  const cands = [];
  posts = [];
  for (const q of instances.lamp.concat(instances.tree)) if (Math.abs(q[0] - ax) < 90 && Math.abs(q[1] - az) < 90) posts.push(q);
  // nearest rings first; only when nothing near is free, widen the search
  if (min <= 0 && free(ax, az)) cands.push({ x: ax, z: az, r: 0 }); // the anchor itself when it is clear
  for (let si = 0; si < RINGS.length; si++) {
    if (si && cands.length) break;
    for (const r of RINGS[si]) {
      if (r < min) continue;
      for (let k = 0; k < ANG; k++) {
        const a = ((k + (r % 2) * 0.5) / ANG) * Math.PI * 2, x = ax + Math.sin(a) * r, z = az + Math.cos(a) * r;
        if (!free(x, z)) continue;
        if (look && r < 30 && ray(x, z, Math.atan2(ax - x, az - z), r) < r - 1.5) continue; // the marker must be visible from here
        cands.push({ x, z, r });
      }
    }
  }
  if (!cands.length) { const f = facing(ax, az); return { x: ax, z: az, yaw: f.yaw, open: +f.open.toFixed(1), found: false }; }
  cands.sort((a, b) => a.r - b.r);
  let best = null;
  for (const c of cands.slice(0, 14)) { // the nearest pavement spots; score their best view
    const t = look ? { x: ax, z: az } : opts.toward, f = facing(c.x, c.z, t?.x, t?.z);
    const s = f.score - c.r * 0.8;
    if (!best || s > best.s) best = { x: c.x, z: c.z, r: c.r, yaw: f.yaw, open: f.open, s };
  }
  return { x: best.x, z: best.z, r: best.r, yaw: best.yaw, open: +best.open.toFixed(1), found: true };
}

// place the player there, camera and body both facing the view
export function spawnPlayer(P, ax, az, opts) {
  const s = findSpawn(ax, az, opts);
  P.pos.set(s.x, groundY(s.x, s.z), s.z); P.vel.set(0, 0, 0); P.vy = 0;
  P.yaw = P.heading = s.yaw; P.pitch = 0.15; P.firstFrame = true;
  return s;
}
