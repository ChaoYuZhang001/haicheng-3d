// Vehicles: models, arcade physics, traffic AI on the road graph, police pursuit
import * as THREE from 'three';
import { G, clamp, angDiff, rpick } from './state.js';
import { XR, ZR, BRIDGES, ROAD_HALF, isPedEdge, collideCircle, groundY, RIVER, WATER_Y } from './world.js';
import { sfx } from './audio.js';

// ------------------------------------------------------------ models
export const TYPES = {
  sedan:  { L: 4.6, W: 1.85, H: 1.45, r: 0.33, accel: 9, max: 46, grip: 7, mass: 1, name: '轿车' },
  taxi:   { L: 4.6, W: 1.85, H: 1.45, r: 0.33, accel: 9, max: 44, grip: 7, mass: 1, name: '出租车' },
  suv:    { L: 4.8, W: 1.98, H: 1.78, r: 0.38, accel: 8, max: 42, grip: 6, mass: 1.3, name: 'SUV' },
  sports: { L: 4.4, W: 1.95, H: 1.18, r: 0.34, accel: 15, max: 68, grip: 8.5, mass: 0.9, name: '跑车' },
  van:    { L: 5.0, W: 2.0, H: 2.15, r: 0.36, accel: 6.5, max: 36, grip: 5.5, mass: 1.6, name: '面包车' },
  bus:    { L: 11, W: 2.5, H: 3.1, r: 0.5, accel: 4, max: 26, grip: 5, mass: 5, name: '公交车' },
  police: { L: 4.7, W: 1.88, H: 1.5, r: 0.34, accel: 12, max: 58, grip: 8, mass: 1.1, name: '警车' },
};
const PAINT = [0xf2f2f2, 0x111214, 0x8a8f96, 0x9c1c22, 0x1d3f7a, 0x2c2c33, 0xc9c3b6, 0x3a5a40, 0x5e1d3c, 0xd6d6d6];
const paintCache = new Map();
function paint(c) {
  if (!paintCache.has(c)) paintCache.set(c, new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.55, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 }));
  return paintCache.get(c);
}
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0e161e, metalness: 0.9, roughness: 0.06, clearcoat: 1 });
const tireMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
const hubMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.3 });
const trimMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.6 });
export const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 0.4 });
export const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
const burntMat = new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 1 });
const sirenR = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff0000, emissiveIntensity: 0 });
const sirenB = new THREE.MeshStandardMaterial({ color: 0x000040, emissive: 0x1050ff, emissiveIntensity: 0 });
const geoCache = {};

function profileGeo(pts, depth, bevel = 0.06) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -(depth - bevel * 2) / 2); g.rotateY(-Math.PI / 2); return g;
}

function mergeBoxes(list) {
  const pos = [], nor = [], idx = []; let off = 0;
  for (const g of list) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (const i of g.index.array) idx.push(i + off); off += g.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
const plateMat = new THREE.MeshStandardMaterial({ color: 0x1f4fb4, roughness: 0.4, emissive: 0x0a1c40, emissiveIntensity: 0.3 });
const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8dbe0, metalness: 1, roughness: 0.18 });
const archMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.95, side: THREE.DoubleSide });

function buildGeos(type) {
  if (geoCache[type]) return geoCache[type];
  const t = TYPES[type], L = t.L, W = t.W, H = t.H, r = t.r, l = L / 2;
  const base = r * 0.9, belt = type === 'sports' ? H * 0.62 : type === 'bus' || type === 'van' ? H * 0.5 : H * 0.64;
  let lower, cabin, roofLen, roofZ;
  if (type === 'bus') {
    lower = [[-l, base], [l, base], [l, belt], [-l, belt]];
    cabin = [[-l + 0.1, belt], [l - 0.05, belt], [l - 0.15, H - 0.15], [-l + 0.1, H - 0.15]];
    roofLen = L - 0.3; roofZ = 0;
  } else if (type === 'van') {
    lower = [[-l, base], [l, base], [l, belt], [l - 0.6, belt + 0.1], [-l, belt + 0.1]];
    cabin = [[-l + 0.1, belt + 0.1], [l - 0.6, belt + 0.1], [l - 1.3, H - 0.08], [-l + 0.1, H - 0.08]];
    roofLen = L - 1.4; roofZ = -0.6;
  } else {
    const hoodEnd = l - L * (type === 'sports' ? 0.32 : 0.27), trunkStart = -l + L * (type === 'suv' ? 0.08 : 0.2);
    lower = [[-l, base], [l, base], [l, belt - 0.12], [l - 0.25, belt], [-l + 0.1, belt + 0.02], [-l, belt - 0.1]];
    const top = H - 0.06, wsTop = hoodEnd - L * (type === 'sports' ? 0.2 : 0.17), rwTop = trunkStart + L * (type === 'suv' ? 0.04 : 0.13);
    cabin = [[trunkStart, belt], [hoodEnd, belt], [wsTop, top], [rwTop, top]];
    roofLen = wsTop - rwTop - 0.05; roofZ = (wsTop + rwTop) / 2;
  }
  const g = {
    lower: profileGeo(lower, W),
    cabin: profileGeo(cabin, W * 0.86, 0.04),
    roof: new THREE.BoxGeometry(W * 0.84, 0.06, roofLen).translate(0, H - 0.06, roofZ),
    wheel: new THREE.CylinderGeometry(r, r, 0.26, 16).rotateZ(Math.PI / 2),
    hub: new THREE.CylinderGeometry(r * 0.58, r * 0.58, 0.28, 10).rotateZ(Math.PI / 2),
    head: new THREE.BoxGeometry(0.42, 0.13, 0.05), tail: new THREE.BoxGeometry(0.45, 0.13, 0.05),
    bumper: new THREE.BoxGeometry(W * 0.98, 0.18, 0.12),
    // detail parts
    rim: (() => { const gg = new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.05, 14).rotateZ(Math.PI / 2); return gg; })(),
    spokes: (() => { const parts = []; for (let i = 0; i < 5; i++) { const b = new THREE.BoxGeometry(0.03, r * 1.05, 0.06); b.rotateX(i * Math.PI * 2 / 5); parts.push(b); } return mergeBoxes(parts); })(),
    arch: new THREE.CircleGeometry(r * 1.22, 16, 0, Math.PI).rotateY(Math.PI / 2), // dark half-disc on the body side behind each wheel
    mirror: new THREE.BoxGeometry(0.2, 0.12, 0.1).translate(0.1, 0, 0),
    grille: new THREE.BoxGeometry(W * 0.5, type === 'bus' || type === 'van' ? 0.3 : 0.16, 0.04),
    plate: new THREE.BoxGeometry(0.44, 0.13, 0.02),
    handle: new THREE.BoxGeometry(0.03, 0.045, 0.2),
    seam: new THREE.BoxGeometry(0.01, (belt - base) * 0.8, 0.012),
    belt, base,
  };
  return (geoCache[type] = g);
}

export function carModel(type, color) {
  const t = TYPES[type], g = buildGeos(type), L = t.L, W = t.W;
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = paint(color);
  const lower = new THREE.Mesh(g.lower, pm), cabin = new THREE.Mesh(g.cabin, glassMat), roof = new THREE.Mesh(g.roof, pm);
  lower.castShadow = cabin.castShadow = roof.castShadow = true; lower.receiveShadow = true;
  body.add(lower, cabin, roof);
  for (const s of [1, -1]) {
    const b = new THREE.Mesh(g.bumper, trimMat); b.position.set(0, g.base + 0.12, s * (L / 2 + 0.02)); body.add(b);
  }
  const lightY = g.belt - 0.18;
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(g.head, headMat); h.position.set(sx * (W / 2 - 0.3), lightY, L / 2 + 0.03); body.add(h);
    const tl = new THREE.Mesh(g.tail, tailMat); tl.position.set(sx * (W / 2 - 0.3), lightY, -L / 2 - 0.03); body.add(tl);
  }
  const wheels = [];
  const wz = type === 'bus' ? [L / 2 - 2, -L / 2 + 2.4] : [L / 2 - L * 0.18, -L / 2 + L * 0.18];
  for (const z of wz) for (const sx of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(sx * (W / 2 - 0.1), t.r, z);
    const tire = new THREE.Mesh(g.wheel, tireMat); tire.castShadow = true; w.add(tire, new THREE.Mesh(g.hub, trimMat));
    // rim face and spokes on the outer side, so the wheel visibly turns
    const rim = new THREE.Mesh(g.rim, hubMat); rim.position.x = sx * 0.13; w.add(rim);
    const sp = new THREE.Mesh(g.spokes, hubMat); sp.position.x = sx * 0.155; w.add(sp);
    root.add(w); wheels.push(w);
    // dark wheel arch in the body above each wheel
    const ar = new THREE.Mesh(g.arch, archMat); ar.position.set(sx * (W / 2 + 0.006), t.r - 0.02, z); body.add(ar);
  }
  // side mirrors, door handles and a door seam (cars only)
  if (type !== 'bus') {
    const mz = type === 'van' ? L / 2 - 1.0 : L / 2 - L * (type === 'sports' ? 0.36 : 0.31);
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(g.mirror, pm); m.position.set(sx * (W / 2 - 0.02), g.belt + 0.08, mz); m.scale.x = sx; body.add(m);
      const hz = type === 'van' ? [0.2] : [mz - 0.55, mz - 1.55].filter((z) => z > -L / 2 + 0.8);
      for (const z of hz) { const h = new THREE.Mesh(g.handle, chromeMat); h.position.set(sx * (W / 2 + 0.005), g.belt - 0.1, z); body.add(h); }
      if (type !== 'van' && type !== 'sports') { const sm = new THREE.Mesh(g.seam, trimMat); sm.position.set(sx * (W / 2 + 0.003), (g.belt + g.base) / 2 + 0.02, mz - 1.05); body.add(sm); }
    }
  }
  // grille and number plates
  const gr = new THREE.Mesh(g.grille, trimMat); gr.position.set(0, lightY - (type === 'bus' || type === 'van' ? 0.2 : 0.02), L / 2 + 0.035); body.add(gr);
  for (const sz of [1, -1]) { const pl = new THREE.Mesh(g.plate, plateMat); pl.position.set(0, g.base + 0.12, sz * (L / 2 + 0.09)); body.add(pl); }
  const extra = {};
  if (type === 'taxi') {
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.25), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffcc33, emissiveIntensity: 0.6 }));
    sign.position.set(0, t.H + 0.08, -0.2); body.add(sign);
  }
  if (type === 'police') {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.02, 0.16, L * 0.7), paint(0x1d4fb8)); stripe.position.y = g.belt - 0.32; body.add(stripe);
    const bar = new THREE.Group(); bar.position.set(0, t.H + 0.02, -0.1); body.add(bar);
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.26), sirenR); a.position.x = -0.3;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.26), sirenB); b.position.x = 0.3;
    bar.add(a, b); extra.bar = bar;
  }
  if (type === 'bus') {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.02, 0.3, L - 0.2), paint(0xd8d8d8)); stripe.position.y = g.belt - 0.3; body.add(stripe);
  }
  return { root, body, wheels, extra, paint: pm };
}

// ------------------------------------------------------------ road graph
const nodes = new Map();
const nk = (i, j) => i * 100 + j;
for (let i = 0; i < XR.length; i++) for (let j = 0; j < ZR.length; j++) nodes.set(nk(i, j), { i, j, x: XR[i], z: ZR[j], nb: [], off: Math.random() * 20 });
function link(a, b) { nodes.get(a).nb.push(b); nodes.get(b).nb.push(a); }
for (let i = 0; i < XR.length; i++) for (let j = 0; j < ZR.length - 1; j++) link(nk(i, j), nk(i, j + 1));
for (let j = 0; j < ZR.length; j++) for (let i = 0; i < XR.length - 1; i++) {
  if (XR[i] === -100 && !BRIDGES.includes(ZR[j])) continue;
  if (isPedEdge(ZR[j], XR[i], XR[i + 1])) continue;
  link(nk(i, j), nk(i + 1, j));
}
const nodeList = [...nodes.values()];
export function lightGreen(node, axisZ) { // axisZ: travelling along z
  const p = Math.floor((G.time + node.off) / 14) % 2;
  const tIn = (G.time + node.off) % 14;
  if (tIn > 12) return false; // all-red clearance
  return axisZ ? p === 0 : p === 1;
}
export { nodes, nodeList };

// ------------------------------------------------------------ vehicle class
const tmpV = new THREE.Vector3();
export class Vehicle {
  constructor(type, color, x, z, heading) {
    this.type = type; this.t = TYPES[type];
    this.model = carModel(type, color ?? (type === 'taxi' ? rpick([0x23b0a5, 0xd8b23a, 0x2b7fd4]) : type === 'police' ? 0xf4f4f4 : type === 'bus' ? 0x2e7d4f : rpick(PAINT)));
    this.mesh = this.model.root; G.scene.add(this.mesh);
    this.pos = new THREE.Vector3(x, groundY(x, z), z); this.vel = new THREE.Vector3(); this.vy = 0;
    this.heading = heading; this.steer = 0; this.speedF = 0;
    this.health = type === 'bus' ? 2000 : 1000; this.dead = false; this.fireT = 0;
    this.driver = null; this.ai = null; this.mode = 'free'; this.siren = type === 'police';
    this.wheelSpin = 0; this.radius = this.t.W / 2; this.circles = Math.max(3, Math.round(this.t.L / this.t.W) + 1);
    this.lastHitT = 0; this.sinking = false; this.locked = false;
    this.sync();
    G.vehicles.push(this);
  }
  get fwd() { return tmpV.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  // arcade physics. input {throttle,steer,brake,handbrake}
  drive(inp, dt) {
    const t = this.t, fx = Math.sin(this.heading), fz = Math.cos(this.heading), rx = -fz, rz = fx;
    let vF = this.vel.x * fx + this.vel.z * fz, vL = this.vel.x * rx + this.vel.z * rz;
    const air = this.pos.y > groundY(this.pos.x, this.pos.z) + 0.3;
    if (!this.dead && !air && !this.sinking) {
      if (inp.throttle > 0) vF += inp.throttle * t.accel * (1 - clamp(vF / t.max, 0, 1)) * dt * (vF < 0 ? 2.5 : 1);
      else if (inp.throttle < 0) vF += (vF > 0.5 ? -26 : -t.accel * 0.6 * (vF > -12 ? 1 : 0)) * -inp.throttle * dt;
      if (inp.brake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 30 * dt);
    }
    vF -= vF * (0.08 + (inp.throttle === 0 ? 0.25 : 0)) * dt + Math.sign(vF) * Math.min(Math.abs(vF), (inp.throttle === 0 ? 1.5 : 0.3) * dt);
    const grip = inp.handbrake ? 1.4 : t.grip;
    if (!air) vL *= Math.exp(-grip * dt);
    if (inp.handbrake && !air) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 8 * dt);
    const steerTarget = inp.steer * (0.62 - clamp(Math.abs(vF) / 90, 0, 0.42));
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * 8);
    const wb = t.L * 0.62;
    if (!air) this.heading += (vF * Math.tan(this.steer) / wb) * dt * (inp.handbrake ? 1.35 : 1);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vel.x = nfx * vF + -nfz * vL; this.vel.z = nfz * vF + nfx * vL;
    this.speedF = vF; this.drifting = Math.abs(vL) > 4;
    this.integrate(dt);
  }
  integrate(dt) {
    const p = this.pos, old = p.clone();
    p.x += this.vel.x * dt; p.z += this.vel.z * dt;
    // world collisions via circles along length
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), n = this.circles, L = this.t.L - this.t.W;
    let impact = 0;
    for (let k = 0; k < n; k++) {
      const off = (k / (n - 1) - 0.5) * L;
      const c = { x: p.x + fx * off, z: p.z + fz * off }, ox = c.x, oz = c.z;
      const hit = collideCircle(c, this.radius, p.y + 0.3);
      if (hit) {
        p.x += c.x - ox; p.z += c.z - oz;
        const vn = this.vel.x * hit.x + this.vel.z * hit.z;
        if (vn < 0) { this.vel.x -= vn * hit.x * 1.35; this.vel.z -= vn * hit.z * 1.35; impact = Math.max(impact, -vn); }
        // torque from off-centre hit
        this.heading += off * (hit.x * fz - hit.z * fx) * 0.002 * Math.abs(vn);
      }
    }
    if (impact > 5) this.damage(impact * impact * 0.6, 'crash');
    if (impact > 3 && this === G.player.vehicle) { G.shake = Math.min(1.2, impact / 15); sfx('crash', Math.min(1, impact / 20)); }
    // vertical
    const gy = groundY(p.x, p.z);
    this.vy -= 22 * dt; p.y += this.vy * dt;
    if (p.y <= gy) { if (this.vy < -8 && this === G.player.vehicle) G.shake = 0.5; p.y = gy; this.vy = Math.max(0, (gy - old.y) / dt * 0.6); if (gy - old.y < -0.5) this.vy = 0; }
    if (Math.abs(p.x) < RIVER && p.y < WATER_Y + 0.6 && !this.sinking) { this.sinking = true; sfx('splash'); this.health = Math.min(this.health, 50); }
    if (this.sinking) { this.vel.multiplyScalar(Math.exp(-2 * dt)); p.y = Math.max(WATER_Y - 4, p.y - dt * 0.6); this.vy = 0; }
  }
  damage(n, src) {
    if (this.dead) return;
    this.health -= n;
    if (src === G.player) this.lastAttacker = G.player;
    if (src && src !== 'crash' && this.ai && this.mode === 'traffic') this.panic();
    if (this.health <= 0 && !this.burning) { this.burning = true; this.fireT = this.sinking ? 0.1 : 4; }
  }
  panic() { if (this.driver && this.mode === 'traffic') { this.mode = 'flee'; this.fleeT = 10; } }
  explode() {
    this.dead = true; this.burning = false;
    this.model.root.traverse((o) => { if (o.isMesh && o.material !== tireMat) o.material = burntMat; });
    G.fx.explosion(this.pos.clone().add(new THREE.Vector3(0, 1, 0)), 1);
    this.vy = 6; this.vel.multiplyScalar(0.3);
    G.onExplosion?.(this.pos, 9, this);
    if (this.driver && this.driver !== G.player) { this.driver.kill(); this.driver = null; }
  }
  sync() {
    const m = this.mesh, p = this.pos;
    m.position.copy(p);
    // pitch along slope
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), h = this.t.L * 0.4;
    const yf = groundY(p.x + fx * h, p.z + fz * h), yb = groundY(p.x - fx * h, p.z - fz * h);
    const onGround = p.y - groundY(p.x, p.z) < 0.3;
    const pitch = onGround ? Math.atan2(yb - yf, h * 2) : (m.rotation.x * 0.98);
    m.rotation.set(0, 0, 0); m.rotation.order = 'YXZ'; m.rotation.y = this.heading; m.rotation.x = clamp(pitch, -0.3, 0.3);
    if (this.sinking) m.rotation.z = 0.15;
    // body roll and wheel anim
    const vL = (this.vel.x * -fz + this.vel.z * fx);
    this.model.body.rotation.z = THREE.MathUtils.lerp(this.model.body.rotation.z, clamp(-vL * 0.02 - this.steer * this.speedF * 0.004, -0.08, 0.08), 0.2);
    this.wheelSpin += this.speedF * 0.016 / this.t.r;
    this.model.wheels.forEach((w, i) => { w.rotation.x = this.wheelSpin; if (i < 2) w.rotation.y = this.steer; });
    if (this.model.extra.bar) {
      const on = this.siren && !this.dead, ph = Math.floor(G.time * 6) % 2;
      sirenR.emissiveIntensity = on ? (ph ? 4 : 0.2) : 0; sirenB.emissiveIntensity = on ? (ph ? 0.2 : 4) : 0;
    }
  }
  remove() {
    G.scene.remove(this.mesh);
    const i = G.vehicles.indexOf(this); if (i >= 0) G.vehicles.splice(i, 1);
    if (this.driver && this.driver !== G.player) this.driver.remove?.();
  }
}

// ------------------------------------------------------------ traffic AI
const LANES = [3.0, 8.0];
function edgeDir(a, b) { const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz); return { dx: dx / l, dz: dz / l, len: l }; }
function lanePoint(a, b, s, lane) { const e = edgeDir(a, b); return { x: a.x + e.dx * s + -e.dz * lane, z: a.z + e.dz * s + e.dx * lane }; }

export function startTraffic(v, from, to, s) {
  v.mode = 'traffic';
  v.ai = { a: from, b: to, s, lane: rpick(LANES), turn: null, wait: 0, cruise: 11 + Math.random() * 5, honkT: 0 };
  const e = edgeDir(from, to);
  v.heading = Math.atan2(e.dx, e.dz);
  const p = lanePoint(from, to, s, v.ai.lane); v.pos.set(p.x, groundY(p.x, p.z), p.z);
  v.vel.set(0, 0, 0); v.speedF = 0;
}

function pickNext(a, b) {
  const opts = b.nb.filter((k) => k !== nk(a.i, a.j));
  return nodes.get(opts.length ? rpick(opts) : nk(a.i, a.j));
}
function bez(p0, p1, p2, t) { const u = 1 - t; return { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, z: u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z }; }

const STOP = 13.5;
export function updateTraffic(v, dt) {
  const ai = v.ai;
  if (!v.driver || v.driver.dead) { v.mode = 'free'; return; }
  // obstacle check
  let target = ai.cruise;
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  const look = 6 + v.speedF * 1.3;
  for (const o of G.vehicles) {
    if (o === v) continue;
    const dx = o.pos.x - v.pos.x, dz = o.pos.z - v.pos.z, f = dx * fx + dz * fz;
    if (f <= 0 || f > look + o.t.L / 2) continue;
    const lat = Math.abs(dx * -fz + dz * fx);
    if (lat < 2.4) target = Math.min(target, Math.max(0, (f - v.t.L / 2 - o.t.L / 2 - 2) * 0.9));
  }
  const pl = G.player, pp = pl.vehicle ? pl.vehicle.pos : pl.pos;
  { const dx = pp.x - v.pos.x, dz = pp.z - v.pos.z, f = dx * fx + dz * fz, lat = Math.abs(dx * -fz + dz * fx);
    if (f > 0 && f < look + 2 && lat < 2.2) { target = Math.min(target, Math.max(0, (f - v.t.L / 2 - 3))); ai.honkT += dt; if (ai.honkT > 2) { ai.honkT = -4; if (f < 30) sfx('horn', 0.4, v.pos); } } }
  for (const p of G.peds) {
    if (p.dead) continue;
    const dx = p.pos.x - v.pos.x, dz = p.pos.z - v.pos.z, f = dx * fx + dz * fz;
    if (f > 0 && f < look && Math.abs(dx * -fz + dz * fx) < 1.8) target = Math.min(target, Math.max(0, f - v.t.L / 2 - 2.5));
  }
  if (!ai.turn) {
    const e = edgeDir(ai.a, ai.b), stopAt = e.len - STOP;
    if (ai.s > stopAt - 30 && !ai.next) ai.next = pickNext(ai.a, ai.b);
    const axisZ = Math.abs(e.dz) > 0.5;
    const green = lightGreen(ai.b, axisZ);
    const toStop = stopAt - ai.s;
    if (!green && toStop > -0.5 && toStop < 40) target = Math.min(target, Math.max(0, toStop * 0.7));
    const acc = target > v.speedF ? 4 : -10;
    v.speedF = clamp(v.speedF + acc * dt, 0, Math.max(target, 0));
    if (target < v.speedF) v.speedF = Math.max(target, v.speedF - 14 * dt);
    ai.s += v.speedF * dt;
    if (ai.s >= stopAt) {
      // build turn curve
      const n = ai.next || pickNext(ai.a, ai.b);
      const p0 = lanePoint(ai.a, ai.b, stopAt, ai.lane);
      const e2 = edgeDir(ai.b, n);
      const lane2 = rpick(LANES);
      const p2 = lanePoint(ai.b, n, STOP, lane2);
      const straight = Math.abs(e.dx * e2.dx + e.dz * e2.dz) > 0.9;
      let p1;
      if (straight) p1 = { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 };
      else { // intersection of the two lines
        const den = e.dx * e2.dz - e.dz * e2.dx;
        const t = ((p2.x - p0.x) * e2.dz - (p2.z - p0.z) * e2.dx) / den;
        p1 = { x: p0.x + e.dx * t, z: p0.z + e.dz * t };
      }
      const len = Math.hypot(p1.x - p0.x, p1.z - p0.z) + Math.hypot(p2.x - p1.x, p2.z - p1.z);
      ai.turn = { p0, p1, p2, t: 0, len, n, lane2 };
      ai.next = null;
    }
    if (!ai.turn) {
      const p = lanePoint(ai.a, ai.b, ai.s, ai.lane);
      // smooth lane change
      v.pos.x = p.x; v.pos.z = p.z;
      v.heading = Math.atan2(e.dx, e.dz);
    }
  }
  if (ai.turn) {
    const tr = ai.turn;
    const acc = target > v.speedF ? 3 : -12;
    v.speedF = clamp(v.speedF + acc * dt, 0, Math.min(Math.max(target, 0), 9));
    tr.t += (v.speedF * dt) / tr.len;
    const t = Math.min(tr.t, 1), p = bez(tr.p0, tr.p1, tr.p2, t), q = bez(tr.p0, tr.p1, tr.p2, Math.min(1, t + 0.02));
    v.pos.x = p.x; v.pos.z = p.z;
    if (Math.hypot(q.x - p.x, q.z - p.z) > 1e-4) v.heading = Math.atan2(q.x - p.x, q.z - p.z);
    v.steer = clamp(angDiff(Math.atan2(tr.p1.x - tr.p0.x, tr.p1.z - tr.p0.z), Math.atan2(tr.p2.x - tr.p1.x, tr.p2.z - tr.p1.z)) * 0.6, -0.5, 0.5) * (t < 1 ? 1 : 0);
    if (tr.t >= 1) { ai.a = ai.b; ai.b = tr.n; ai.s = STOP; ai.lane = tr.lane2; ai.turn = null; v.steer = 0; }
  }
  v.pos.y = groundY(v.pos.x, v.pos.z);
  v.vel.set(Math.sin(v.heading) * v.speedF, 0, Math.cos(v.heading) * v.speedF);
}

// chase / flee steering on top of physics
export function steerTo(v, tx, tz, dt, aggressive = 1, flee = false) {
  const dx = tx - v.pos.x, dz = tz - v.pos.z, d = Math.hypot(dx, dz);
  let desired = Math.atan2(dx, dz); if (flee) desired += Math.PI;
  const ad = angDiff(v.heading, desired);
  const ai = v.ai || (v.ai = {});
  ai.stuck = (ai.stuck || 0) + (v.speed < 2 ? dt : -dt * 2); ai.stuck = clamp(ai.stuck, 0, 5);
  if (ai.stuck > 1.6) { ai.reverseT = 1.4; ai.stuck = 0; }
  if (ai.reverseT > 0) { ai.reverseT -= dt; v.drive({ throttle: -1, steer: -Math.sign(ad), brake: false }, dt); return d; }
  const throttle = flee ? 1 : d < 10 ? 0.3 : 1 * aggressive;
  v.drive({ throttle, steer: clamp(ad * 2.2, -1, 1), brake: !flee && Math.abs(ad) > 1.4 && v.speed > 14, handbrake: Math.abs(ad) > 1.2 && v.speed > 16 }, dt);
  return d;
}

// spawn helper: random edge near point at distance range
export function randomLaneSpot(px, pz, rMin, rMax) {
  for (let tries = 0; tries < 40; tries++) {
    const a = rpick(nodeList); if (!a.nb.length) continue;
    const b = nodes.get(rpick(a.nb)), e = edgeDir(a, b);
    const s = STOP + Math.random() * (e.len - STOP * 2 - 4);
    if (s < STOP) continue;
    const p = lanePoint(a, b, s, 5);
    const d = Math.hypot(p.x - px, p.z - pz);
    if (d > rMin && d < rMax) return { a, b, s };
  }
  return null;
}
