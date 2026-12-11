// Tyre marks and drift smoke: one instanced pool of dark quads stamped under the rear wheels of a sliding car,
// plus a little tyre smoke off those wheels. Everything is written in place: no allocation per frame.
import * as THREE from 'three';
import { G } from './state.js';
import { groundY } from './world.js';
import { makeTex } from './textures.js';

const MAX = 2400;
let mesh = null, mat = null, cursor = 0, count = 0, frame = 0;
const _d = new THREE.Object3D(), _p = { x: 0, y: 0, z: 0 }, _v = { x: 0, y: 0, z: 0 }; // scratch: the per-frame path allocates nothing
const SMOKE = [0.72, 0.72, 0.72], SMOKE_OPT = { drag: 0.6, grow: 1.4 };

function markTex() {
  const c = document.createElement('canvas'); c.width = 32; c.height = 64; const g = c.getContext('2d');
  // soft-edged dark strip: solid down the middle, feathered across the tread and at both ends
  const across = g.createLinearGradient(0, 0, 32, 0);
  across.addColorStop(0, 'rgba(0,0,0,0)'); across.addColorStop(0.28, 'rgba(0,0,0,0.85)');
  across.addColorStop(0.72, 'rgba(0,0,0,0.85)'); across.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = across; g.fillRect(0, 0, 32, 64);
  const along = g.createLinearGradient(0, 0, 0, 64);
  along.addColorStop(0, 'rgba(0,0,0,0.25)'); along.addColorStop(0.15, 'rgba(0,0,0,1)');
  along.addColorStop(0.85, 'rgba(0,0,0,1)'); along.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = along; g.fillRect(0, 0, 32, 64);
  return makeTex(c, false, true);
}

// the quad lies in the road plane, spanning local z 0..1 from its origin; scale z stretches it to the distance travelled
function skidGeo() {
  return new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
}

export function initSkid(scene) {
  if ((G.settings?.quality ?? 1) === 0) return; // quality 0: the system is never built (a quality change reloads the page)
  mat = new THREE.MeshBasicMaterial({
    map: markTex(), color: 0x141414, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  mesh = new THREE.InstancedMesh(skidGeo(), mat, MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false; mesh.renderOrder = 1; mesh.name = 'skid-marks';
  scene.add(mesh);
}

function stamp(x, z, y, heading, len, wide) {
  _d.position.set(x, y, z); _d.rotation.set(0, heading, 0); _d.scale.set(wide, 1, len); _d.updateMatrix();
  mesh.setMatrixAt(cursor, _d.matrix);
  cursor = (cursor + 1) % MAX;
  if (count < MAX) count++;
}

export function updateSkid(dt) {
  if (!mesh) return; // quality 0 never built the pool
  frame++;
  const cam = G.camera, cx = cam.position.x, cz = cam.position.z;
  const pv = G.player.vehicle;
  let stamped = false;
  for (const v of G.vehicles) {
    if (v.kind !== 'car' || v.dead || v.sinking || !v.mesh.visible) continue;
    const d = Math.hypot(v.pos.x - cx, v.pos.z - cz);
    if (d > 120) continue; // budget: far cars leave no marks
    const sp = Math.abs(v.speedF);
    const hb = v === pv && !!G.keys?.Space; // the handbrake at speed locks the rears too
    if (!((v.drifting && sp > 3) || (hb && sp > 6)) || v.pos.y - groundY(v.pos.x, v.pos.z) >= 0.3) { v.skOn = false; continue; }
    if (d > 45 && (frame & 1)) continue; // the middle distance is stamped at half the frame rate; past 120 m nothing is
    const h = v.heading, fx = Math.sin(h), fz = Math.cos(h), lx = Math.cos(h), lz = -Math.sin(h);
    const back = -v.t.L * 0.32, halfW = v.t.W / 2 - 0.1, y = v.pos.y + 0.02;
    let stampedHere = false;
    for (let s = 0; s < 2; s++) {
      const side = s ? -1 : 1;
      const wx = v.pos.x + fx * back + lx * halfW * side, wz = v.pos.z + fz * back + lz * halfW * side;
      // one quad per rear wheel, from where it was last stamped so consecutive quads join into a streak
      const kx = s ? 'sk2x' : 'sk1x', kz = s ? 'sk2z' : 'sk1z';
      if (!v.skOn || v[kx] === undefined) { v[kx] = wx; v[kz] = wz; continue; }
      const dx = wx - v[kx], dz = wz - v[kz], len = Math.hypot(dx, dz);
      if (len > 6) { v[kx] = wx; v[kz] = wz; continue; } // teleport or a huge step: restart the streak instead of smearing it
      if (len < 0.35) continue; // below a quad's minimum length keep the old point, so marks do not bunch up
      stamp((wx + v[kx]) / 2, (wz + v[kz]) / 2, y, h, len + 0.06, 0.26);
      v[kx] = wx; v[kz] = wz; stampedHere = true;
    }
    if (stampedHere) stamped = true;
    if ((v.smokeT = (v.smokeT || 0) - dt) <= 0) { // drift smoke: a throttled puff at each rear wheel, near the camera only
      v.smokeT = 0.06;
      if (d < 60 && stampedHere) for (let s = 0; s < 2; s++) {
        const side = s ? -1 : 1;
        _p.x = v.pos.x + fx * back + lx * halfW * side; _p.y = v.pos.y + 0.15; _p.z = v.pos.z + fz * back + lz * halfW * side;
        _v.x = (Math.random() - 0.5) * 1.6; _v.y = 1.6 + Math.random() * 1.6; _v.z = (Math.random() - 0.5) * 1.6;
        G.fx?.emit(_p, _v, SMOKE, 0.42, 0.5, 1.1, SMOKE_OPT); // fx.emit writes straight into the particle pool: no allocation
      }
    }
    v.skOn = true;
  }
  if (stamped) { mesh.count = count; mesh.instanceMatrix.needsUpdate = true; }
  // count only grows, so once the first mark exists the pool stays drawable (they are still on the road)
  if (count > 0 && !mesh.visible) mesh.visible = true;
}

export const plugin = { name: 'skid', build(scene) { initSkid(scene); }, update(dt) { updateSkid(dt); } };
