// Traffic signals, headlight cones, weather (rain + wet roads), intro flyover
import * as THREE from 'three';
import { G, clamp, smooth } from './state.js';
import { ROAD_HALF, M, CURB, addCircle } from './world.js';
import { nodeList, lightGreen } from './vehicles.js';

// ------------------------------------------------------------ traffic lights
let sigMesh, sigLamps, sigData = [];
const red = new THREE.Color(3, 0.1, 0.05), green = new THREE.Color(0.1, 2.6, 0.6), amber = new THREE.Color(3, 1.6, 0);
export function initSignals(scene) {
  // one pole per intersection corner that faces each approach (only 4-way intersections)
  const poles = [];
  for (const n of nodeList) {
    if (n.nb.length < 3) continue;
    const o = ROAD_HALF + 1.2;
    // [x, z, facing yaw, axisZ]  (lamp faces oncoming traffic)
    poles.push([n.x + o, n.z - o, Math.PI, true, n], [n.x - o, n.z + o, 0, true, n], [n.x - o, n.z - o, -Math.PI / 2, false, n], [n.x + o, n.z + o, Math.PI / 2, false, n]);
  }
  const pole = new THREE.CylinderGeometry(0.12, 0.15, 5.5, 6).translate(0, 2.75, 0);
  const arm = new THREE.BoxGeometry(0.12, 0.12, 4.5).translate(0, 5.4, -2.25);
  const box = new THREE.BoxGeometry(0.42, 1.25, 0.32).translate(0, 4.95, -4.2);
  const geo = mergeGeos([pole, arm, box]);
  sigMesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.6, metalness: 0.5 }), poles.length);
  sigLamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), poles.length);
  const d = new THREE.Object3D();
  poles.forEach(([x, z, yaw, axisZ, n], i) => {
    const y = CURB;
    d.position.set(x, y, z); d.rotation.set(0, yaw, 0); d.scale.setScalar(1); d.updateMatrix(); sigMesh.setMatrixAt(i, d.matrix);
    // lamp: on the box, towards the facing direction
    const lx = x + Math.sin(yaw + Math.PI) * 4.2 + Math.sin(yaw) * 0.18, lz = z + Math.cos(yaw + Math.PI) * 4.2 + Math.cos(yaw) * 0.18;
    d.position.set(lx, y + 4.95, lz); d.updateMatrix(); sigLamps.setMatrixAt(i, d.matrix);
    sigData.push({ n, axisZ, y });
    addCircle(x, z, 0.25, 6);
  });
  sigMesh.castShadow = true; scene.add(sigMesh, sigLamps);
}
let sigT = 0;
export function updateSignals(dt) {
  if ((sigT -= dt) > 0) return; sigT = 0.15;
  sigData.forEach((s, i) => {
    const tIn = (G.time + s.n.off) % 14;
    sigLamps.setColorAt(i, lightGreen(s.n, s.axisZ) ? (tIn > 10.5 ? amber : green) : red);
  });
  sigLamps.instanceColor.needsUpdate = true;
}

function mergeGeos(list) {
  const pos = [], nor = [], idx = []; let off = 0;
  for (const g of list) {
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    for (const i of g.index.array) idx.push(i + off); off += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

// ------------------------------------------------------------ headlight cones (additive, cheap)
let beamMesh, beamMat;
const MAXB = 60;
export function initBeams(scene) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,240,210,0.55)'); gr.addColorStop(1, 'rgba(255,240,210,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 128);
  const r = g.createLinearGradient(0, 0, 64, 0); r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(0.5, 'rgba(0,0,0,0)'); r.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = r; g.fillRect(0, 0, 64, 128);
  beamMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, side: THREE.DoubleSide });
  // a flat trapezoid on the road in front of the car
  const geo = new THREE.BufferGeometry();
  const L = 16, w0 = 1.6, w1 = 6;
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-w0 / 2, 0, 0, w0 / 2, 0, 0, w1 / 2, 0, L, -w1 / 2, 0, L], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  geo.setIndex([0, 2, 1, 0, 3, 2]);
  beamMesh = new THREE.InstancedMesh(geo, beamMat, MAXB); beamMesh.frustumCulled = false; beamMesh.count = 0; beamMesh.renderOrder = 2;
  scene.add(beamMesh);
}
const _d = new THREE.Object3D();
export function updateBeams() {
  const k = smooth(clamp((G.night - 0.35) / 0.4, 0, 1));
  beamMat.opacity = k * 0.5;
  if (k <= 0) { beamMesh.count = 0; return; }
  const f = G.player.vehicle ? G.player.vehicle.pos : G.player.pos;
  let n = 0;
  for (const v of G.vehicles) {
    if (n >= MAXB) break;
    if (v.dead || (!v.driver && v !== G.player.vehicle) || !v.mesh.visible || v.kind === 'heli' || v.kind === 'boat' || v.pos.distanceTo(f) > 140) continue;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    _d.position.set(v.pos.x + fx * v.t.L / 2, v.pos.y + 0.07, v.pos.z + fz * v.t.L / 2);
    _d.rotation.set(0, v.heading, 0); _d.scale.set(v.kind === 'bike' ? 0.45 : 1, 1, v.type === 'bus' ? 1.2 : v.kind === 'bike' ? 0.8 : 1); _d.updateMatrix();
    beamMesh.setMatrixAt(n++, _d.matrix);
  }
  beamMesh.count = n; beamMesh.instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------ weather
let rain, rainMat, rainPos;
const RN = 9000;
G.weather = { rain: 0, target: 0, t: 120 };
export function initWeather(scene) {
  const g = new THREE.BufferGeometry(); rainPos = new Float32Array(RN * 6);
  for (let i = 0; i < RN; i++) { const x = (Math.random() - 0.5) * 80, y = Math.random() * 40, z = (Math.random() - 0.5) * 80; rainPos.set([x, y, z, x, y - 0.7, z], i * 6); }
  g.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  rainMat = new THREE.LineBasicMaterial({ color: 0xaab8c8, transparent: true, opacity: 0, depthWrite: false });
  rain = new THREE.LineSegments(g, rainMat); rain.frustumCulled = false; scene.add(rain); G.weather.mesh = rain;
}
export function updateWeather(dt, focus) {
  const W = G.weather;
  W.t -= dt;
  if (W.t <= 0 && !G.weatherCtl) { W.target = Math.random() < 0.3 ? 0.6 + Math.random() * 0.4 : 0; W.t = 150 + Math.random() * 200; if (W.target) G.toast?.('下雨了'); } // weatherCtl: weather2.js schedules instead
  W.rain += (W.target - W.rain) * Math.min(1, dt * 0.08);
  rainMat.opacity = W.rain * 0.45;
  rain.visible = W.rain > 0.02;
  if (rain.visible) {
    rain.position.set(focus.x, focus.y, focus.z);
    const fall = dt * 30, a = rainPos;
    for (let i = 0; i < RN; i++) {
      const o = i * 6; a[o + 1] -= fall; a[o + 4] -= fall;
      if (a[o + 4] < -4) { const y = 36 + Math.random() * 4; a[o + 1] = y; a[o + 4] = y - 0.7; }
    }
    rain.geometry.attributes.position.needsUpdate = true;
  }
  // wet roads: lower roughness, darker
  const wet = W.rain;
  for (const k of ['road', 'junction', 'walk', 'plaza']) { const m = M[k]; if (!m) continue; m.roughness = 0.92 - wet * 0.55; m.metalness = wet * 0.15; m.color.setScalar(1 - wet * 0.15); }
  G.scene.fog.density *= 1 + wet * 1.4;
  G.weatherPost?.(dt, focus); // weather2.js: fog, sky, lightning, wind after env and rain
}

// ------------------------------------------------------------ intro flyover (synced to the score)
// Each shot = 2 bars of music (6 s). Cuts land on the downbeats at 6 s and 12 s; the title lands on the final hit at 18 s.
const SHOTS = [
  { from: [-60, 18, -330], to: [-60, 22, -120], look: [260, 140, -230], text: '黄浦江 · 陆家嘴' },
  { from: [-40, 60, 200], to: [-200, 45, 160], look: [-160, 0, 280], text: '老城厢 · 豫园' },
  { from: [-200, 8, -160], to: [-380, 10, -100], look: [-500, 4, -110], text: '南京路步行街' },
];
const SHOT = 6, TITLE_AT = 18, TITLE_HOLD = 2.6;
export function playIntro(onDone, music) {
  const cam = G.camera, el = document.getElementById('cine'), cap = el.querySelector('span'), title = document.getElementById('cineTitle');
  el.style.display = 'flex'; title.style.opacity = 0; title.style.transform = 'scale(1.12)';
  let wall = 0, shown = -1, done = false, ending = false;
  const clock = () => (music ? Math.max(0, music.now()) : wall);
  const finish = () => { if (done) return; done = true; el.style.display = 'none'; title.style.opacity = 0; G.cine = null; removeEventListener('keydown', skip); removeEventListener('mousedown', skip); removeEventListener('touchend', skip); onDone(); };
  const skip = () => { if (ending) return; ending = true; music?.skip(); showTitle(); setTimeout(finish, 1600); };
  const showTitle = () => { cap.style.opacity = 0; title.style.opacity = 1; title.style.transform = 'scale(1)'; };
  addEventListener('keydown', skip); addEventListener('mousedown', skip); addEventListener('touchend', skip); // phones: a tap skips
  G.cine = (dt) => {
    wall += dt;
    const t = clock();
    if (ending) return;
    if (t >= TITLE_AT + TITLE_HOLD) return finish();
    if (t >= TITLE_AT) { showTitle(); return; }
    const i = Math.min(SHOTS.length - 1, Math.floor(t / SHOT)), s = SHOTS[i], k = smooth(Math.min(1, (t - i * SHOT) / SHOT));
    if (i !== shown) { shown = i; cap.textContent = s.text; cap.style.opacity = 1; }
    if (t - i * SHOT > SHOT - 0.9) cap.style.opacity = 0;
    cam.position.set(...s.from.map((v, j) => v + (s.to[j] - v) * k));
    cam.lookAt(...s.look); cam.fov = 55; cam.updateProjectionMatrix();
  };
}
