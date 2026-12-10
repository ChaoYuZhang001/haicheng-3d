// Particles: muzzle flash, tracers, blood, sparks, smoke, fire, explosions; pickups
import * as THREE from 'three';
import { G } from './state.js';
import { sfx } from './audio.js';

const MAX = 1500;
let pts, pos, col, size, data = [];
let tracerGeo, tracerLines;
const flashes = [];

export function initFx(scene) {
  const g = new THREE.BufferGeometry();
  pos = new Float32Array(MAX * 3); col = new Float32Array(MAX * 4); size = new Float32Array(MAX);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const m = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, scale: { value: window.innerHeight } },
    vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize = size * 300. / -mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform sampler2D map; varying vec4 vC; void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vC.rgb, vC.a*t.a); if(gl_FragColor.a<0.01) discard; }`,
    transparent: true, depthWrite: false,
  });
  pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
  for (let i = 0; i < MAX; i++) data.push({ life: 0 });
  // tracer lines
  tracerGeo = new THREE.BufferGeometry(); tracerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 6), 3));
  tracerLines = new THREE.LineSegments(tracerGeo, new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.8 }));
  tracerLines.frustumCulled = false; scene.add(tracerLines);
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffaa55, 0, 18, 2); scene.add(l); flashes.push({ l, t: 0 }); }
  initDecals(scene);
  G.fx = { emit, explosion, blood, sparks, smoke, fire, tracer, flash, muzzle, casing, impact, bloodPool };
}

let cursor = 0;
function emit(p, v, color, alpha, s, life, opts = {}) {
  const d = data[cursor]; cursor = (cursor + 1) % MAX;
  d.x = p.x; d.y = p.y; d.z = p.z; d.vx = v.x; d.vy = v.y; d.vz = v.z;
  d.r = color[0]; d.g = color[1]; d.b = color[2]; d.a = alpha; d.s = s; d.life = life; d.max = life;
  d.grav = opts.grav ?? 0; d.grow = opts.grow ?? 0; d.drag = opts.drag ?? 0.5; d.fade = opts.fade ?? 1;
}
const R = (a) => (Math.random() - 0.5) * a;
function explosion(p, scale = 1) {
  sfx('explosion', 1, p);
  for (let i = 0; i < 70 * scale; i++) emit(p, { x: R(26), y: Math.random() * 16, z: R(26) }, [1, 0.5 + Math.random() * 0.4, 0.1], 1, 2.4 + Math.random() * 2, 0.6 + Math.random() * 0.5, { drag: 3, grow: 2 });
  for (let i = 0; i < 40 * scale; i++) emit(p, { x: R(8), y: 2 + Math.random() * 6, z: R(8) }, [0.15, 0.13, 0.12], 0.7, 3, 2.5 + Math.random() * 2, { drag: 1, grow: 3 });
  for (let i = 0; i < 30; i++) emit(p, { x: R(40), y: Math.random() * 20, z: R(40) }, [1, 0.8, 0.3], 1, 0.3, 1.2, { grav: 20, drag: 0.2 });
  flash(p, 60, 0xff8844, 0.6);
  const pp = G.player.vehicle ? G.player.vehicle.pos : G.player.pos;
  const d = p.distanceTo(pp); if (d < 80) G.shake = Math.max(G.shake || 0, 1.5 * (1 - d / 80));
}
function blood(p, dir) { for (let i = 0; i < 12; i++) emit(p, { x: dir.x * 3 + R(3), y: Math.random() * 3, z: dir.z * 3 + R(3) }, [0.55, 0.02, 0.02], 1, 0.18, 0.6, { grav: 12 }); }
function sparks(p) { for (let i = 0; i < 8; i++) emit(p, { x: R(8), y: Math.random() * 5, z: R(8) }, [1, 0.85, 0.4], 1, 0.12, 0.3, { grav: 15 }); }
function smoke(p, dark = 0.3, n = 1) { for (let i = 0; i < n; i++) emit({ x: p.x + R(0.6), y: p.y, z: p.z + R(0.6) }, { x: R(1), y: 2 + Math.random() * 2, z: R(1) }, [dark, dark, dark], 0.5, 0.8, 2.5, { drag: 0.6, grow: 1.4 }); }
function fire(p) { emit({ x: p.x + R(1), y: p.y, z: p.z + R(1) }, { x: R(1), y: 3 + Math.random() * 3, z: R(1) }, [1, 0.45 + Math.random() * 0.3, 0.1], 0.9, 1, 0.5, { drag: 1, grow: -0.8 }); }
// muzzle: a bright core plus a short forward cone of sparks
function muzzle(o, d, k = 1) {
  emit(o, { x: d.x * 2, y: d.y * 2, z: d.z * 2 }, [1, 0.85, 0.45], 1, 0.55 * k, 0.05);
  for (let i = 0; i < 4 * k; i++) emit(o, { x: d.x * 14 + R(4), y: d.y * 14 + R(4), z: d.z * 14 + R(4) }, [1, 0.7, 0.3], 1, 0.06, 0.06 + Math.random() * 0.05);
  emit(o, { x: d.x * 1.5 + R(0.5), y: 0.6, z: d.z * 1.5 + R(0.5) }, [0.6, 0.6, 0.6], 0.25 * k, 0.25, 0.9, { grow: 0.8, drag: 2 });
}
// spent shell flips out to the right of the shooter
function casing(o, heading) {
  const rx = -Math.cos(heading), rz = Math.sin(heading);
  emit({ x: o.x + rx * 0.1, y: o.y, z: o.z + rz * 0.1 }, { x: rx * (2 + Math.random()) + R(0.6), y: 2.4 + Math.random(), z: rz * (2 + Math.random()) + R(0.6) }, [0.95, 0.72, 0.25], 1, 0.05, 0.7, { grav: 14, drag: 0.4 });
}
// bullet hitting the world: sparks or dust along the surface normal, plus a lasting hole
function impact(p, n) {
  const metal = Math.random() < 0.4;
  for (let i = 0; i < 6; i++) emit(p, { x: n.nx * 4 + R(4), y: n.ny * 4 + Math.random() * 3, z: n.nz * 4 + R(4) }, metal ? [1, 0.85, 0.4] : [0.95, 0.8, 0.5], 1, 0.08, 0.25, { grav: 15 });
  for (let i = 0; i < 3; i++) emit({ x: p.x + n.nx * 0.1, y: p.y + n.ny * 0.1, z: p.z + n.nz * 0.1 }, { x: n.nx * 1.5 + R(1), y: n.ny * 1.5 + 0.4 + Math.random() * 0.5, z: n.nz * 1.5 + R(1) }, [0.55, 0.52, 0.48], 0.45, 0.22, 0.9, { grow: 0.9, drag: 2.5 });
  decal(p, n, 0.09 + Math.random() * 0.04, 0);
}
function bloodPool(p) {
  decal({ x: p.x, y: p.y + 0.02, z: p.z }, { nx: 0, ny: 1, nz: 0 }, 1.1 + Math.random() * 0.4, 1, 2.5); // spreads out over 2.5 s
}

// ---------------------------------------------------- decals: bullet holes and blood pools (ring buffers of instanced quads)
const DMAX = 160, PMAX = 40;
let holes, pools, holeN = 0, poolN = 0;
const poolGrow = [];
function decalTex(draw) { const c = document.createElement('canvas'); c.width = c.height = 64; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function initDecals(scene) {
  const holeTex = decalTex((g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(10,10,10,1)'); gr.addColorStop(0.25, 'rgba(25,22,20,0.95)'); gr.addColorStop(0.5, 'rgba(60,55,50,0.5)'); gr.addColorStop(1, 'rgba(60,55,50,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const poolTex = decalTex((g) => {
    g.fillStyle = 'rgba(90,6,6,0.92)';
    for (let i = 0; i < 9; i++) { const a = Math.random() * 6.3, r = Math.random() * 14; g.beginPath(); g.arc(32 + Math.cos(a) * r, 32 + Math.sin(a) * r, 9 + Math.random() * 9, 0, 7); g.fill(); }
  });
  const mk = (tex, n) => {
    const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.35 });
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), m, n);
    im.count = 0; im.frustumCulled = false; im.renderOrder = 1; scene.add(im); return im;
  };
  holes = mk(holeTex, DMAX); pools = mk(poolTex, PMAX);
}
const _o = new THREE.Object3D(), _nv = new THREE.Vector3(), _up = new THREE.Vector3(0, 0, 1);
function decal(p, n, size, kind, grow = 0) {
  const im = kind ? pools : holes, max = kind ? PMAX : DMAX, i = kind ? poolN++ % max : holeN++ % max;
  _nv.set(n.nx, n.ny, n.nz).normalize();
  _o.position.set(p.x + _nv.x * 0.015, p.y + _nv.y * 0.015, p.z + _nv.z * 0.015);
  _o.quaternion.setFromUnitVectors(_up, _nv); _o.rotateZ(Math.random() * 6.3);
  _o.scale.setScalar(grow ? size * 0.2 : size); _o.updateMatrix();
  im.setMatrixAt(i, _o.matrix); im.count = Math.min(max, Math.max(im.count, i + 1)); im.instanceMatrix.needsUpdate = true;
  if (grow) poolGrow.push({ i, m: _o.matrix.clone(), s: size, t: 0, dur: grow });
}
function growPools(dt) {
  for (let k = poolGrow.length - 1; k >= 0; k--) {
    const g = poolGrow[k]; g.t += dt;
    const f = 0.2 + 0.8 * Math.min(1, g.t / g.dur), m = g.m.clone(), e = m.elements;
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) e[c * 4 + r] *= f / 0.2;
    pools.setMatrixAt(g.i, m); pools.instanceMatrix.needsUpdate = true;
    if (g.t >= g.dur) poolGrow.splice(k, 1);
  }
}

let tracers = [];
function tracer(a, b) { tracers.push({ a: a.clone(), b: b.clone(), t: 0.05 }); }
function flash(p, intensity = 8, color = 0xffaa55, t = 0.06) {
  const f = flashes.reduce((m, x) => (x.t < m.t ? x : m), flashes[0]);
  f.l.position.copy(p); f.l.color.set(color); f.l.intensity = intensity; f.t = t; f.max = t; f.i = intensity;
}

export function updateFx(dt) {
  for (let i = 0; i < MAX; i++) {
    const d = data[i];
    if (d.life <= 0) { size[i] = 0; col[i * 4 + 3] = 0; continue; }
    d.life -= dt;
    const k = Math.exp(-d.drag * dt);
    d.vx *= k; d.vz *= k; d.vy = d.vy * k - d.grav * dt;
    d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.s = Math.max(0.02, d.s + d.grow * dt);
    pos[i * 3] = d.x; pos[i * 3 + 1] = d.y; pos[i * 3 + 2] = d.z;
    col[i * 4] = d.r; col[i * 4 + 1] = d.g; col[i * 4 + 2] = d.b; col[i * 4 + 3] = d.a * Math.min(1, d.life / d.max * 1.5);
    size[i] = d.s;
  }
  pts.geometry.attributes.position.needsUpdate = true; pts.geometry.attributes.color.needsUpdate = true; pts.geometry.attributes.size.needsUpdate = true;
  tracers = tracers.filter((t) => (t.t -= dt) > 0).slice(-64);
  const tp = tracerGeo.attributes.position.array; tp.fill(0);
  tracers.forEach((t, i) => { tp.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], i * 6); });
  tracerGeo.attributes.position.needsUpdate = true;
  growPools(dt);
  for (const f of flashes) { if (f.t > 0) { f.t -= dt; f.l.intensity = f.i * Math.max(0, f.t / f.max); } else f.l.intensity = 0; }
}

// ---------------------------------------------------- pickups (cash / weapons / health / armor)
export const pickups = [];
const pickMats = {};
export function addPickup(kind, x, y, z, amount = 0, respawn = 0) {
  const colors = { cash: 0x39d353, health: 0xff3b3b, armor: 0x3ba7ff, pistol: 0xffd23b, smg: 0xffa53b, shotgun: 0xff7b3b, rifle: 0xff3bd8, sniper: 0x3bd8ff };
  if (!pickMats[kind]) pickMats[kind] = new THREE.MeshStandardMaterial({ color: colors[kind], emissive: colors[kind], emissiveIntensity: 0.8, transparent: true, opacity: 0.9 });
  const geo = kind === 'cash' ? new THREE.BoxGeometry(0.5, 0.25, 0.3) : kind === 'health' ? new THREE.OctahedronGeometry(0.35) : kind === 'armor' ? new THREE.CylinderGeometry(0.3, 0.3, 0.12, 12).rotateX(Math.PI / 2) : new THREE.BoxGeometry(0.15, 0.2, 0.6);
  const m = new THREE.Mesh(geo, pickMats[kind]); m.position.set(x, y + 0.7, z); G.scene.add(m);
  const p = { kind, mesh: m, amount, respawn, t: 0, active: true, base: y + 0.7 };
  pickups.push(p); return p;
}
export function updatePickups(dt, player) {
  for (const p of pickups) {
    if (!p.active) { if (p.respawn && (p.t -= dt) <= 0) { p.active = true; p.mesh.visible = true; } continue; }
    p.mesh.rotation.y += dt * 2; p.mesh.position.y = p.base + Math.sin(G.time * 3) * 0.15;
    if (player.vehicle) continue;
    if (p.mesh.position.distanceTo(player.pos) < 1.6 + 0.7) {
      player.collect(p);
      p.active = false; p.mesh.visible = false; p.t = p.respawn;
      if (!p.respawn) { G.scene.remove(p.mesh); p.dead = true; }
    }
  }
  for (let i = pickups.length - 1; i >= 0; i--) if (pickups[i].dead) pickups.splice(i, 1);
}
