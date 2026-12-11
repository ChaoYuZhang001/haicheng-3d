// Vehicles: models, arcade physics, traffic AI on the road graph, police pursuit
import * as THREE from 'three';
import { G, clamp, angDiff, rpick } from './state.js';
import { XR, ZR, BRIDGES, ROAD_HALF, isPedEdge, collideCircle, groundY, RIVER, WATER_Y, bridgeAt, roofAt } from './world.js';
import { sfx } from './audio.js';
import { animateHuman } from './human.js';
import { bikeModel, boatModel, heliModel } from './craft.js';

// ------------------------------------------------------------ models
export const TYPES = {
  sedan:  { L: 4.6, W: 1.85, H: 1.45, r: 0.33, accel: 9, max: 46, grip: 7, mass: 1, name: '轿车' },
  taxi:   { L: 4.6, W: 1.85, H: 1.45, r: 0.33, accel: 9, max: 44, grip: 7, mass: 1, name: '出租车' },
  suv:    { L: 4.8, W: 1.98, H: 1.78, r: 0.38, accel: 8, max: 42, grip: 6, mass: 1.3, name: 'SUV' },
  sports: { L: 4.4, W: 1.95, H: 1.18, r: 0.34, accel: 15, max: 68, grip: 8.5, mass: 0.9, name: '跑车' },
  van:    { L: 5.0, W: 2.0, H: 2.15, r: 0.36, accel: 6.5, max: 36, grip: 5.5, mass: 1.6, name: '面包车' },
  bus:    { L: 11, W: 2.5, H: 3.1, r: 0.5, accel: 4, max: 26, grip: 5, mass: 5, name: '公交车' },
  police: { L: 4.7, W: 1.88, H: 1.5, r: 0.34, accel: 12, max: 58, grip: 8, mass: 1.1, name: '警车' },
  ev:     { L: 4.72, W: 1.92, H: 1.44, r: 0.35, accel: 15, max: 58, grip: 8, mass: 1.15, name: '电动轿车', electric: true }, // instant torque, quiet
  super:  { L: 4.62, W: 2.04, H: 1.13, r: 0.36, accel: 20, max: 82, grip: 9.5, mass: 0.95, name: '超级跑车' },
  // kind: how it moves (cars have none). wb = effective wheelbase for steering
  bike:   { kind: 'bike', L: 2.1, W: 0.8, H: 1.25, r: 0.32, accel: 14, max: 58, grip: 9, mass: 0.35, wb: 2.8, name: '摩托车' },
  boat:   { kind: 'boat', L: 6.4, W: 2.3, H: 1.5, r: 0.3, accel: 11, max: 52, grip: 1.8, mass: 1.4, name: '快艇' },
  heli:   { kind: 'heli', L: 9.6, W: 2.6, H: 3.2, r: 0.3, accel: 10, max: 52, grip: 2, mass: 2, name: '直升机' },
};
const BIKE_PAINT = [0xc8102e, 0x111214, 0xf2f2f2, 0x1d4fb8, 0xf2a900, 0x2e8b57, 0xff6a13];
const BOAT_PAINT = [0x1d3f7a, 0xb3261e, 0x111214, 0x2b7fd4, 0x2e7d4f, 0xf2f2f2];
const HELI_PAINT = [0x1a1a1c, 0xf2f2f2, 0xb3261e, 0x1d3f7a, 0xd6a400];
export const isWaterKind = (v) => v.kind === 'boat';
const PAINT = [0xf2f2f2, 0x111214, 0x8a8f96, 0x9c1c22, 0x1d3f7a, 0x2c2c33, 0xc9c3b6, 0x3a5a40, 0x5e1d3c, 0xd6d6d6];
const EV_PAINT = [0xf4f4f2, 0x0c0d0f, 0x9aa0a6, 0x1b4f9c, 0xb5121b, 0x3a3d42];
const SUPER_PAINT = [0x8fd400, 0xf2a900, 0xff6a13, 0xb5121b, 0x0c0d0f, 0xf4f4f2, 0x1b4f9c, 0x6a2c91];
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
// materials handed to the bike / boat / helicopter builders in craft.js
const CRAFT = {
  paint, glass: glassMat, tire: tireMat, chrome: chromeMat, trim: trimMat, head: headMat, tail: tailMat, plate: plateMat,
  metal: new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.7, roughness: 0.4 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7 }),
  gloss: new THREE.MeshPhysicalMaterial({ color: 0x101012, metalness: 0.3, roughness: 0.25, clearcoat: 1 }),
};

function buildGeos(type) {
  if (geoCache[type]) return geoCache[type];
  const t = TYPES[type], L = t.L, W = t.W, H = t.H, r = t.r, l = L / 2;
  const base = r * 0.9, belt = type === 'sports' ? H * 0.62 : type === 'super' ? H * 0.6 : type === 'ev' ? H * 0.62 : type === 'bus' || type === 'van' ? H * 0.5 : H * 0.64;
  let lower, cabin, roofLen, roofZ;
  if (type === 'bus') {
    lower = [[-l, base], [l, base], [l, belt], [-l, belt]];
    cabin = [[-l + 0.1, belt], [l - 0.05, belt], [l - 0.15, H - 0.15], [-l + 0.1, H - 0.15]];
    roofLen = L - 0.3; roofZ = 0;
  } else if (type === 'van') {
    lower = [[-l, base], [l, base], [l, belt], [l - 0.6, belt + 0.1], [-l, belt + 0.1]];
    cabin = [[-l + 0.1, belt + 0.1], [l - 0.6, belt + 0.1], [l - 1.3, H - 0.08], [-l + 0.1, H - 0.08]];
    roofLen = L - 1.4; roofZ = -0.6;
  } else if (type === 'ev') {
    // smooth fastback: short rounded nose, glass running almost to the tail
    lower = [[-l, base], [l, base], [l, belt - 0.2], [l - 0.35, belt - 0.02], [-l + 0.1, belt + 0.04], [-l, belt - 0.08]];
    const top = H - 0.05, hoodEnd = l - L * 0.25, trunkStart = -l + L * 0.07;
    cabin = [[trunkStart, belt + 0.02], [hoodEnd, belt], [hoodEnd - L * 0.22, top], [trunkStart + L * 0.34, top]];
    roofLen = L * 0.2; roofZ = hoodEnd - L * 0.32;
  } else if (type === 'super') {
    // mid-engine wedge: knife-edge nose, cabin pushed forward, long flat engine deck
    lower = [[-l, base], [l, base], [l, base + 0.2], [l - 1.0, belt - 0.06], [-l + 0.15, belt + 0.06], [-l, belt - 0.04]];
    const top = H - 0.04, hoodEnd = l - L * 0.36, trunkStart = -l + L * 0.33;
    cabin = [[trunkStart, belt + 0.03], [hoodEnd, belt - 0.02], [hoodEnd - L * 0.2, top], [trunkStart + L * 0.07, top]];
    roofLen = L * 0.1; roofZ = (hoodEnd - L * 0.2 + trunkStart + L * 0.07) / 2;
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

// feature modules register extra vehicle models here: MODEL_EXT[type] = (color, materials) => { root, body, wheels, extra, paint, seat? }
export const MODEL_EXT = {};
export function carModel(type, color) {
  if (MODEL_EXT[type]) return MODEL_EXT[type](color, CRAFT);
  const kind = TYPES[type].kind;
  if (kind === 'bike') return bikeModel(color, CRAFT);
  if (kind === 'boat') return boatModel(color, CRAFT);
  if (kind === 'heli') return heliModel(color, CRAFT);
  const t = TYPES[type], g = buildGeos(type), L = t.L, W = t.W;
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = paint(color);
  const lower = new THREE.Mesh(g.lower, pm), cabin = new THREE.Mesh(g.cabin, glassMat), roof = new THREE.Mesh(g.roof, pm);
  lower.castShadow = cabin.castShadow = roof.castShadow = true; lower.receiveShadow = true;
  body.add(lower, cabin); if (type !== 'ev') body.add(roof); // the EV's whole cabin top is glass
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
    const mz = type === 'van' ? L / 2 - 1.0 : L / 2 - L * (type === 'sports' ? 0.36 : type === 'super' ? 0.38 : 0.31);
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(g.mirror, pm); m.position.set(sx * (W / 2 - 0.02), g.belt + 0.08, mz); m.scale.x = sx; body.add(m);
      const hz = type === 'van' ? [0.2] : [mz - 0.55, mz - 1.55].filter((z) => z > -L / 2 + 0.8);
      for (const z of hz) { const h = new THREE.Mesh(g.handle, chromeMat); h.position.set(sx * (W / 2 + 0.005), g.belt - 0.1, z); body.add(h); }
      if (type !== 'van' && type !== 'sports' && type !== 'super') { const sm = new THREE.Mesh(g.seam, trimMat); sm.position.set(sx * (W / 2 + 0.003), (g.belt + g.base) / 2 + 0.02, mz - 1.05); body.add(sm); }
    }
  }
  // grille and number plates
  if (type !== 'ev') { const gr = new THREE.Mesh(g.grille, trimMat); gr.position.set(0, lightY - (type === 'bus' || type === 'van' ? 0.2 : type === 'super' ? 0.12 : 0.02), L / 2 + 0.035); if (type === 'super') gr.scale.set(1.5, 0.8, 1); body.add(gr); }
  for (const sz of [1, -1]) { const pl = new THREE.Mesh(g.plate, plateMat); pl.position.set(0, g.base + 0.12, sz * (L / 2 + 0.09)); body.add(pl); }
  const extra = {};
  extra.shell = lower; // the painted body panel, so a crash can dent this one car and not the whole type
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
  if (type === 'ev') {
    // full-width light bars front and back; the roof is the cabin glass itself
    const fb = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.035, 0.04), headMat); fb.position.set(0, lightY + 0.06, L / 2 + 0.02); body.add(fb);
    const rb = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.05, 0.04), tailMat); rb.position.set(0, g.belt - 0.06, -L / 2 - 0.02); body.add(rb);
  }
  if (type === 'super') {
    // side air intakes, slatted engine cover, rear diffuser, a fixed wing, quad exhausts, Y-shaped light strips
    for (const sx of [-1, 1]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.9), archMat); intake.position.set(sx * (W / 2 + 0.005), g.belt - 0.2, -0.45); intake.rotation.x = -0.25; body.add(intake);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.12), trimMat); strut.position.set(sx * 0.55, g.belt + 0.2, -L / 2 + 0.3); body.add(strut);
      const yl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.03), headMat); yl.position.set(sx * (W / 2 - 0.32), lightY + 0.04, L / 2 - 0.02); yl.rotation.z = sx * 0.35; body.add(yl);
    }
    for (let i = 0; i < 4; i++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(W * 0.5, 0.02, 0.06), trimMat); sl.position.set(0, g.belt + 0.075, -L / 2 + 0.55 + i * 0.16); body.add(sl); }
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.04, 0.32), trimMat); wing.position.set(0, g.belt + 0.34, -L / 2 + 0.28); wing.rotation.x = 0.12; body.add(wing);
    const dif = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.14, 0.3), trimMat); dif.position.set(0, g.base + 0.06, -L / 2 + 0.1); body.add(dif);
    for (const sx of [-0.16, -0.05, 0.05, 0.16]) { const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 10).rotateX(Math.PI / 2), chromeMat); ex.position.set(sx, g.base + 0.18, -L / 2 - 0.02); body.add(ex); }
  }
  return { root, body, wheels, extra, paint: pm };
}

// repaint a vehicle: every part that used its body paint takes the new colour
export function recolor(v, c) {
  const old = v.model.paint, pm = v.kind === 'boat' ? old.clone() : paint(c);
  if (v.kind === 'boat') pm.color.setHex(c);
  if (old === pm) return;
  v.model.root.traverse((o) => { if (o.isMesh && o.material === old) o.material = pm; });
  v.model.paint = pm;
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
// helicopter hull test circles: [offset along the nose, radius, height above the skids]; the last one is the rotor disc
const HELI_HULL = [[0.7, 1.45, 0.5], [-3.3, 0.55, 1.6], [-6.0, 0.65, 2.0], [0.45, 5.0, 3.0]];
// how far a character standing at p is from getting in (some height slack, so you can step down into a boat from the quay)
export function enterDist(v, p) {
  return Math.hypot(v.pos.x - p.x, v.pos.z - p.z) - (v.kind === 'heli' ? 2.5 : v.kind === 'boat' ? 1.5 : 0) + Math.max(0, Math.abs(v.pos.y - p.y) - 3.2);
}
export class Vehicle {
  constructor(type, color, x, z, heading) {
    this.type = type; this.t = TYPES[type]; this.kind = this.t.kind || 'car';
    const k = this.kind;
    this.model = carModel(type, color ?? (this.t.paints ? rpick(this.t.paints) : type === 'taxi' ? rpick([0x23b0a5, 0xd8b23a, 0x2b7fd4]) : type === 'police' ? 0xf4f4f4 : type === 'bus' ? 0x2e7d4f
      : type === 'ev' ? rpick(EV_PAINT) : type === 'super' ? rpick(SUPER_PAINT) : k === 'bike' ? rpick(BIKE_PAINT) : k === 'boat' ? rpick(BOAT_PAINT) : k === 'heli' ? rpick(HELI_PAINT) : rpick(PAINT)));
    this.mesh = this.model.root; this.mesh.userData.dynamic = true; G.scene.add(this.mesh);
    this.pos = new THREE.Vector3(x, k === 'boat' ? WATER_Y + 0.23 : groundY(x, z), z); this.vel = new THREE.Vector3(); this.vy = 0;
    this.heading = heading; this.steer = 0; this.speedF = 0;
    this.health = type === 'bus' ? 2000 : k === 'bike' ? 450 : k === 'heli' ? 1400 : 1000; this.maxHealth = this.health; this.dead = false; this.fireT = 0;
    this.rotor = 0; this.yawV = 0; this.tilt = 0; this.bank = 0; this.lean = 0; this.rider = null; this.fallen = false;
    this.driver = null; this.ai = null; this.mode = 'free'; this.siren = type === 'police';
    this.wheelSpin = 0; this.radius = this.t.W / 2; this.circles = Math.max(3, Math.round(this.t.L / this.t.W) + 1);
    this.lastHitT = 0; this.sinking = false; this.locked = false;
    this.dents = 0; this.shellGeo = null; // crumple state: dents taken, and this car's private body-shell geometry once it needs one
    this.sync();
    G.vehicles.push(this);
  }
  get fwd() { return tmpV.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  // arcade physics. input {throttle,steer,brake,handbrake}
  drive(inp, dt) {
    if (this.kind === 'boat') return this.driveBoat(inp, dt);
    if (this.kind === 'heli') return this.driveHeli(inp, dt);
    if (this.fallen) inp = { throttle: 0, steer: 0, brake: true }; // a bike on its side just slides to a stop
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
    if (this.fallen && !air) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 9 * dt);
    if (inp.handbrake && !air) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 8 * dt);
    const steerTarget = inp.steer * (0.62 - clamp(Math.abs(vF) / 90, 0, 0.42));
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * 8);
    const wb = t.wb || t.L * 0.62;
    if (!air) this.heading += (vF * Math.tan(this.steer) / wb) * dt * (inp.handbrake ? 1.35 : 1);
    // The body turns, but the velocity keeps pointing where it was: rebuilding the velocity from the OLD forward
    // axis made the car turn on rails — no yaw ever became side-slip, so it could never slide. Write this frame's
    // velocity in the old axes first, then project it onto the new ones; grip decides how fast it lines up.
    this.vel.x = fx * vF + rx * vL; this.vel.z = fz * vF + rz * vL;
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    const vx0 = this.vel.x, vz0 = this.vel.z;
    const nF = vx0 * nfx + vz0 * nfz, nL = -vx0 * nfz + vz0 * nfx;
    this.vel.x = nfx * nF + -nfz * nL; this.vel.z = nfz * nF + nfx * nL;
    this.speedF = nF; this.drifting = Math.abs(nL) > 1.6;
    this.integrate(dt);
  }
  integrate(dt) {
    const p = this.pos, old = p.clone();
    p.x += this.vel.x * dt; p.z += this.vel.z * dt;
    // world collisions via circles along length
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), n = this.circles, L = this.t.L - this.t.W;
    let impact = 0, ix = 0, iz = 0;
    for (let k = 0; k < n; k++) {
      const off = (k / (n - 1) - 0.5) * L;
      const c = { x: p.x + fx * off, z: p.z + fz * off }, ox = c.x, oz = c.z;
      const hit = collideCircle(c, this.radius, p.y + 0.3);
      if (hit) {
        p.x += c.x - ox; p.z += c.z - oz;
        const vn = this.vel.x * hit.x + this.vel.z * hit.z;
        // c now sits on the surface: that is the contact point the crumple needs
        if (vn < 0) { this.vel.x -= vn * hit.x * 1.35; this.vel.z -= vn * hit.z * 1.35; if (-vn > impact) { impact = -vn; ix = c.x; iz = c.z; } }
        // torque from off-centre hit
        this.heading += off * (hit.x * fz - hit.z * fx) * 0.002 * Math.abs(vn);
      }
    }
    if (impact > 8) { this.damage(impact * impact * (this.kind === 'bike' ? 0.3 : 0.6), 'crash'); if (impact > 14) this.dent(ix, iz, impact / 12); }
    if (this.kind === 'bike' && impact > 9 && this.driver) this.throwRider(impact);
    if (impact > 3 && this === G.player.vehicle) { G.shake = Math.min(1.2, impact / 15); sfx('crash', Math.min(1, impact / 20)); }
    // vertical
    const gy = groundY(p.x, p.z);
    this.vy -= 22 * dt; p.y += this.vy * dt;
    if (p.y <= gy) { if (this.vy < -8 && this === G.player.vehicle) G.shake = 0.5; p.y = gy; this.vy = Math.max(0, (gy - old.y) / dt * 0.6); if (gy - old.y < -0.5) this.vy = 0; }
    if (Math.abs(p.x) < RIVER && p.y < WATER_Y + 0.6 && !this.sinking) { this.sinking = true; sfx('splash'); this.health = Math.min(this.health, 50); }
    if (this.sinking) { this.vel.multiplyScalar(Math.exp(-2 * dt)); p.y = Math.max(WATER_Y - 4, p.y - dt * 0.6); this.vy = 0; }
  }
  // crumple the painted shell where it was hit: hx/hz is the contact point on the ground plane in world space.
  // The first dent gives this car its own copy of the body geometry, so its type's other cars stay straight.
  dent(hx, hz, strength = 1) {
    if (this.kind !== 'car' || this.dents >= 8) return; // boats, bikes, helis and the tank keep their shape
    const shell = this.model.extra.shell; if (!shell) return; // a MODEL_EXT body without a painted panel
    if (!this.shellGeo) {
      const cg = shell.geometry.clone(); // never the cache entry itself: that one is shared by every car of this type
      this.shellGeo = cg; shell.geometry = cg;
      this.shellOrig = cg.attributes.position.array.slice(); // undeformed panel, so cumulative push can be capped
      cg.computeBoundingBox(); this.shellCY = (cg.boundingBox.min.y + cg.boundingBox.max.y) / 2;
    }
    // world hit point -> the shell's own local frame: undo the car's heading and the mesh's offset inside the body
    const dx = hx - this.pos.x, dz = hz - this.pos.z, ch = Math.cos(this.heading), sh = Math.sin(this.heading);
    const bx = dx * ch - dz * sh, bz = dx * sh + dz * ch; // body frame: local +Z is the nose, +X the car's left
    if (!this.shellOff) {
      // profileGeo centres the panel on its own origin (x = height, y = along the car, z = width), so its middle is
      // (0,0,0) and only the depth offset of the mesh itself has to be undone
      const gg = this.shellGeo; gg.computeBoundingBox();
      const bb = gg.boundingBox;
      this.shellOff = { x: (bb.min.x + bb.max.x) / 2, y: (bb.min.y + bb.max.y) / 2, z: (bb.min.z + bb.max.z) / 2 };
      this.shellCY = this.shellOff.y;
    }
    const lx = bx - shell.position.x - this.shellOff.x, lz = bz - shell.position.z - this.shellOff.z;
    // The panel's geometry has x = width, y = height, z = along the car (profileGeo rotates the side profile that way),
    // so the contact lands at (lx, lz) in those axes and the dent spreads over a circle around it.
    // The panel is low-poly (a few hundred vertices, mostly at the corners), so the dent has to be generous in reach
    // to catch any of them at all — a narrow, realistic dent moved nothing and the car looked untouched.
    const halfW = Math.max(0.6, this.t.W / 2), rad = clamp(halfW * (3.0 + (strength - 1) * 0.6), 2.2, 4.2);
    const l = Math.hypot(lx, lz) || 1, nx = -lx / l, nz = -lz / l; // inward: toward the panel's middle
    const depth = clamp(1.1 + (strength - 1) * 0.35, 1.1, 2.2) / (1 + this.dents * 0.18), r2 = rad * rad;
    const pos = this.shellGeo.attributes.position.array, orig = this.shellOrig;
    for (let i = 0; i < pos.length; i += 3) {
      const dw = pos[i] - lx, dl = pos[i + 2] - lz, d2 = dw * dw + dl * dl;
      if (d2 > r2) continue;
      const k = Math.max(0, 1 - Math.sqrt(d2) / rad), f = k * k * (3 - 2 * k); // smoothstep: a flat fold, not a spike
      let mw = pos[i] + nx * depth * f, ml = pos[i + 2] + nz * depth * f;
      // never push a vertex more than 0.55 m from where the panel started: a car cannot be turned inside out
      const ow = mw - orig[i], ol = ml - orig[i + 2], m = Math.hypot(ow, ol);
      if (m > 0.55) { mw = orig[i] + ow * 0.55 / m; ml = orig[i + 2] + ol * 0.55 / m; }
      pos[i] = mw; pos[i + 2] = ml;
    }
    this.shellGeo.attributes.position.needsUpdate = true;
    this.shellGeo.computeVertexNormals();
    this.shellGeo.computeBoundingSphere();
    this.dents++;
  }
  damage(n, src) {
    if (this.dead) return;
    n *= this.dmgMul ?? 1; // garage armour
    this.health -= n;
    if (src === G.player) this.lastAttacker = G.player;
    if (src && src !== 'crash' && this.ai && this.mode === 'traffic') this.panic();
    // a motorbike gives its rider no cover: shots that hit the bike hurt or unseat whoever is on it
    if (this.kind === 'bike' && src && src !== 'crash' && this.driver) {
      if (this.driver === G.player) G.player.damage(n * 0.4, typeof src === 'object' ? src : null);
      else if (n > 15 || Math.random() < 0.35) this.throwRider(6);
    }
    if (this.health <= 0 && !this.burning) { this.burning = true; this.fireT = this.sinking ? 0.1 : this.kind === 'bike' ? 2 : 4; }
  }
  panic() { if (this.driver && this.mode === 'traffic') { this.mode = 'flee'; this.fleeT = 10; } }
  explode() {
    if (this.kind === 'bike' && this.driver === G.player) G.player.exitVehicle('thrown'); // blown off the bike, not shielded by it
    if (this.rider && this.rider !== G.player) { const d = this.rider; this.dismount(); d.pos.copy(this.pos); d.mesh.visible = true; if (!G.peds.includes(d)) G.peds.push(d); }
    this.dead = true; this.burning = false; this.fallen = this.kind === 'bike';
    if (this.kind === 'boat') this.sinking = true;
    this.model.root.traverse((o) => { if (o.isMesh && o.material !== tireMat) o.material = burntMat; });
    G.fx.explosion(this.pos.clone().add(new THREE.Vector3(0, 1, 0)), 1);
    this.vy = 6; this.vel.multiplyScalar(0.3);
    G.onExplosion?.(this.pos, 9, this);
    if (this.driver && this.driver !== G.player) { this.driver.kill(); this.driver = null; }
  }
  sync() {
    if (this.kind === 'heli') return this.syncHeli();
    if (this.kind === 'boat') return this.syncBoat();
    if (this.kind === 'bike') return this.syncBike();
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
  // ---------------------------------------------------------------- riders: on a bike or boat the character's own body sits on the seat
  mount(c) {
    const seat = this.model.seat; if (!seat || !c) return;
    if (this.rider && this.rider !== c) this.dismount();
    c.mesh.parent?.remove(c.mesh); seat.add(c.mesh);
    c.mesh.position.set(0, 0, 0); c.mesh.rotation.set(0, 0, 0); c.mesh.visible = true;
    this.rider = c; this.fallen = false;
  }
  dismount() {
    const c = this.rider; if (!c) return;
    c.mesh.parent?.remove(c.mesh); G.scene.add(c.mesh);
    const h = c.h; h.body.rotation.set(0, 0, 0); h.neck.rotation.x = 0; h.lL.hp.rotation.z = h.lR.hp.rotation.z = 0;
    this.rider = null;
  }
  // a crash or a hit knocks the rider off; they tumble on in the direction the bike was going
  throwRider(k) {
    const d = this.driver; if (!d || (d.dead && d !== G.player)) return;
    const dir = this.vel.clone().setY(0);
    if (dir.lengthSq() < 1) dir.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    dir.normalize();
    if (d === G.player) d.exitVehicle('thrown');
    else {
      this.dismount(); this.driver = null; d.vehicle = null; this.mode = 'free'; this.ai = null;
      d.mesh.visible = true; if (!G.peds.includes(d)) G.peds.push(d);
      d.mood = 'flee'; d.fleeFrom = G.player;
    }
    d.pos.copy(this.pos); d.pos.y += 0.9; d.vel.copy(dir).multiplyScalar(Math.min(13, 2 + k * 0.6)); d.vy = 2.5 + k * 0.12;
    d.damage(Math.min(65, 6 + k * 2.6), null, dir);
    this.fallen = true; this.vel.multiplyScalar(0.6);
    if (d === G.player || this.pos.distanceTo(G.player.pos) < 40) sfx('crash', 0.6, d === G.player ? null : this.pos);
  }
  syncBike() {
    const m = this.mesh, p = this.pos, dt = G.dt || 1 / 60;
    m.position.copy(p);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), h = 0.75;
    const onGround = p.y - groundY(p.x, p.z) < 0.3;
    const pitch = onGround ? Math.atan2(groundY(p.x - fx * h, p.z - fz * h) - groundY(p.x + fx * h, p.z + fz * h), h * 2) : m.rotation.x * 0.98;
    // lean into turns by the angle that balances the cornering force; a parked bike rests on its stand, a dropped one on its side
    const yawRate = this.speedF * Math.tan(this.steer) / this.t.wb; // same turn rate drive() uses, so traffic bikes on rails lean too
    const want = this.fallen ? 1.35 : !this.driver ? (this.speed < 0.5 ? 0.2 : 0) : clamp(Math.atan(this.speedF * yawRate / 9.8), -0.75, 0.75);
    this.lean += (want - this.lean) * Math.min(1, dt * (this.fallen ? 5 : 7));
    m.rotation.order = 'YXZ'; m.rotation.set(clamp(pitch, -0.3, 0.3), this.heading, -this.lean);
    if (this.fallen) m.position.y += 0.05;
    this.wheelSpin += this.speedF * dt / this.t.r;
    const [front, rear] = this.model.wheels;
    front.rotation.x = rear.rotation.x = this.wheelSpin;
    this.model.extra.steer.rotation.y = this.steer * 0.9;
    if (this.rider) animateHuman(this.rider.h, 0, dt, false, 'ride');
  }

  // ---------------------------------------------------------------- speedboat
  driveBoat(inp, dt) {
    if (!this.driver && this.speed < 0.02 && !this.sinking) { this.floatBoat(dt); return; } // moored
    const t = this.t, fx = Math.sin(this.heading), fz = Math.cos(this.heading), rx = -fz, rz = fx;
    let vF = this.vel.x * fx + this.vel.z * fz, vL = this.vel.x * rx + this.vel.z * rz;
    const live = !this.dead && !this.sinking && !!this.driver, thr = live ? inp.throttle || 0 : 0;
    if (thr > 0) vF += thr * t.accel * (1 - clamp(vF / t.max, 0, 1)) * dt;
    else if (thr < 0) vF += (vF > 1 ? -9 : -t.accel * 0.45 * (vF > -7 ? 1 : 0)) * -thr * dt;
    vF -= vF * (0.1 + (thr === 0 ? 0.32 : 0) + (!live ? 0.4 : 0)) * dt;
    vL *= Math.exp(-(inp.handbrake ? 0.7 : t.grip) * dt);
    this.steer += ((live ? inp.steer || 0 : 0) * 0.8 - this.steer) * Math.min(1, dt * 4);
    const sp = Math.abs(vF);
    // the rudder bites with speed; at a crawl the outboard's thrust still swings the stern round
    const turn = this.steer * (Math.min(1, sp / 5) * (1.25 - Math.min(0.55, sp / 70)) * (vF < -0.5 ? -1 : 1) + (sp < 5 ? 0.35 * Math.abs(thr) : 0));
    this.heading += turn * dt * (inp.handbrake ? 1.5 : 1);
    // velocity keeps its world direction while the bow swings: the low side grip above lets the hull slide through the turn
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vel.x = fx * vF + rx * vL; this.vel.z = fz * vF + rz * vL;
    vF = this.vel.x * nfx + this.vel.z * nfz;
    this.speedF = vF; this.drifting = Math.abs(vL) > 3;
    this.integrateBoat(dt);
  }
  floatBoat(dt) {
    const p = this.pos; this.vy = 0;
    if (this.sinking) { p.y = Math.max(WATER_Y - 4, p.y - dt * 0.5); return; }
    const target = WATER_Y + 0.23 + Math.min(0.12, this.speed * 0.005); // rides a little higher on the plane
    p.y += (target - p.y) * Math.min(1, dt * 3);
  }
  integrateBoat(dt) {
    const p = this.pos, fx = Math.sin(this.heading), fz = Math.cos(this.heading), n = this.circles, L = this.t.L - this.t.W;
    p.x += this.vel.x * dt; p.z += this.vel.z * dt;
    let impact = 0;
    const bounce = (nx, nz) => { const vn = this.vel.x * nx + this.vel.z * nz; if (vn < 0) { this.vel.x -= vn * nx * 1.3; this.vel.z -= vn * nz * 1.3; impact = Math.max(impact, -vn); } };
    const lim = RIVER - this.radius - 0.2;
    for (let k = 0; k < n; k++) {
      const off = (k / (n - 1) - 0.5) * L, c = { x: p.x + fx * off, z: p.z + fz * off }, ox = c.x, oz = c.z;
      const hit = collideCircle(c, this.radius, p.y + 0.3);
      if (hit) { p.x += c.x - ox; p.z += c.z - oz; bounce(hit.x, hit.z); }
      const cx = p.x + fx * off; // stay between the river walls, including under the bridges where there is no railing
      if (Math.abs(cx) > lim) { const sg = Math.sign(cx); p.x -= (Math.abs(cx) - lim) * sg; bounce(-sg, 0); }
    }
    if (Math.abs(p.z) > 790) { const sg = Math.sign(p.z); p.z = 790 * sg; bounce(0, -sg); }
    if (impact > 6) this.damage(impact * impact * 0.45, 'crash');
    if (impact > 3 && this === G.player.vehicle) { G.shake = Math.min(1, impact / 14); sfx('crash', Math.min(1, impact / 18)); }
    this.floatBoat(dt);
    // wake: foam off the stern and along both sides, spray thrown off the bow at speed
    const sp = this.speed;
    if (sp > 1.5 && this.mesh.visible && !this.sinking && (this.wakeT = (this.wakeT || 0) - dt) <= 0) {
      this.wakeT = 0.05;
      const k = Math.min(1, sp / 25), c = 0.93 - (G.night || 0) * 0.55, col = [c, c + 0.02, c + 0.05], y = WATER_Y + 0.5;
      const sx = p.x - fx * (this.t.L / 2 + 0.3), sz = p.z - fz * (this.t.L / 2 + 0.3);
      G.fx.emit({ x: sx, y, z: sz }, { x: -fx * 2, y: 0.25 * k, z: -fz * 2 }, col, 0.55, 0.8 + k * 0.9, 1.4, { grow: 1.4, drag: 1.4 });
      for (const s of [-1, 1]) G.fx.emit({ x: p.x + fx * 1.2 + fz * s * 1.05, y, z: p.z + fz * 1.2 - fx * s * 1.05 }, { x: fz * s * (0.6 + k * 2.2), y: 0.1, z: -fx * s * (0.6 + k * 2.2) }, col, 0.45, 0.5 + k * 0.5, 1.8, { grow: 1.2, drag: 0.8 });
      if (sp > 14 && Math.random() < 0.6) for (const s of [-1, 1]) G.fx.emit({ x: p.x + fx * 2.2 + fz * s * 0.8, y: y + 0.3, z: p.z + fz * 2.2 - fx * s * 0.8 }, { x: fz * s * 2.5 + fx * sp * 0.3, y: 1.6 + Math.random() * 1.4, z: -fx * s * 2.5 + fz * sp * 0.3 }, col, 0.5, 0.3, 0.6, { grav: 9, drag: 0.5 });
    }
  }
  syncBoat() {
    const m = this.mesh, p = this.pos, dt = G.dt || 1 / 60, sp = this.speed, t = G.time;
    m.position.copy(p);
    const plane = clamp(sp / 16, 0, 1), rock = 1 - plane * 0.7;
    // the bow lifts as it climbs onto the plane and settles a little at full speed; small waves rock it at rest
    this.tilt += ((-0.085 * plane * (1 - clamp((sp - 22) / 30, 0, 0.5)) + (this.sinking ? 0.2 : 0)) - this.tilt) * Math.min(1, dt * 2.5);
    this.bank += (clamp(-this.steer * sp * 0.011, -0.2, 0.2) - this.bank) * Math.min(1, dt * 3);
    m.position.y += Math.sin(t * 1.4 + p.z * 0.09) * 0.045 * rock;
    m.rotation.order = 'YXZ';
    m.rotation.set(this.tilt + Math.sin(t * 1.1 + p.x * 0.2) * 0.02 * rock, this.heading, this.bank + Math.sin(t * 0.9 + p.z * 0.13) * 0.035 * rock + (this.sinking ? 0.25 : 0));
    this.model.extra.motor.rotation.y = -this.steer * 0.6;
    if (this.rider) animateHuman(this.rider.h, 0, dt, false, 'sit');
  }

  // ---------------------------------------------------------------- helicopter
  floorY() { // what the skids would rest on: the street, a rooftop, a bridge deck or the river
    const p = this.pos;
    return Math.max(Math.abs(p.x) < RIVER && bridgeAt(p.z) === null ? WATER_Y + 0.4 : groundY(p.x, p.z), roofAt(p.x, p.z, p.y + 0.6));
  }
  driveHeli(inp, dt) {
    const p = this.pos, piloted = !!this.driver && !this.dead && !this.sinking;
    this.rotor = clamp(this.rotor + (piloted ? dt / 2.5 : -dt / 7), 0, 1); // 2.5 s to spin up
    if (!piloted && this.rotor === 0 && this.restT > 0.5) return; // parked
    const lift = this.rotor, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let floor = this.floorY();
    const onGround = p.y <= floor + 0.05;
    // A/D yaw (the tail rotor needs the main rotor up to speed); a wreck spins as it falls
    const yawT = this.dead ? (onGround ? 0 : 2.6) : piloted ? (inp.steer || 0) * 1.5 * lift * (onGround && lift < 0.95 ? 0 : 1) : 0;
    this.yawV += (yawT - this.yawV) * Math.min(1, dt * 3);
    this.heading += this.yawV * dt;
    // W/S choose a speed along the nose (forward up to 46 m/s, back 14); the airframe eases toward it
    const thr = piloted ? inp.throttle || 0 : 0, want = thr > 0 ? thr * 46 : thr * 14;
    const vF0 = this.vel.x * fx + this.vel.z * fz;
    if (!onGround && lift > 0.6 && piloted) {
      const k = Math.min(1, dt * (Math.abs(want) > Math.abs(vF0) ? 0.55 : 0.85));
      this.vel.x += (fx * want - this.vel.x) * k; this.vel.z += (fz * want - this.vel.z) * k;
    } else { const f = Math.exp(-(onGround ? 5 : 0.3) * dt); this.vel.x *= f; this.vel.z *= f; }
    this.accF = clamp((want - vF0) / 30, -1, 1);
    // Space climbs, Shift descends, hands off it holds its height
    const up = piloted ? (inp.up ? 1 : 0) - (inp.down ? 1 : 0) : 0;
    if (lift > 0.8 && piloted) this.vy += ((up > 0 ? 9 : up < 0 ? -7 : 0) - this.vy) * Math.min(1, dt * 2.5);
    else this.vy -= (this.dead ? 16 : 13 * (1 - lift)) * dt;
    p.x += this.vel.x * dt; p.z += this.vel.z * dt; p.y += this.vy * dt;
    if (p.y > 360) { p.y = 360; this.vy = Math.min(0, this.vy); }
    if (this.sinking) { this.vel.multiplyScalar(Math.exp(-2 * dt)); p.y = Math.max(WATER_Y - 4, p.y - dt * 0.7 - this.vy * dt); this.vy = 0; this.air = false; return; }
    // fuselage, tail boom and, higher up, the rotor disc against buildings, lamps and trees
    let impact = 0;
    for (const [off, r, hy] of HELI_HULL) {
      const c = { x: p.x + fx * off, z: p.z + fz * off }, ox = c.x, oz = c.z;
      const hit = collideCircle(c, r, p.y + hy);
      if (!hit) continue;
      p.x += c.x - ox; p.z += c.z - oz;
      const vn = this.vel.x * hit.x + this.vel.z * hit.z;
      if (vn < 0) { this.vel.x -= vn * hit.x * 1.5; this.vel.z -= vn * hit.z * 1.5; impact = Math.max(impact, -vn); }
    }
    if (impact > 4) { this.damage(impact * impact * 1.5, 'crash'); this.yawV += (Math.random() - 0.5) * impact * 0.3; }
    if (impact > 2 && this === G.player.vehicle) { G.shake = Math.min(1.2, impact / 10); sfx('crash', Math.min(1, impact / 14)); }
    floor = this.floorY();
    if (p.y < floor) {
      const hit = -this.vy; p.y = floor; this.vy = Math.max(0, this.vy);
      if (hit > 7) { this.damage((hit - 7) * 110, 'crash'); if (this === G.player.vehicle) { G.shake = Math.min(1.2, hit / 10); sfx('crash', Math.min(1, hit / 14)); } }
    }
    // put down on the river and it goes under
    if (Math.abs(p.x) < RIVER && bridgeAt(p.z) === null && p.y < WATER_Y + 0.8) { this.sinking = true; sfx('splash', 1, this.pos); this.health = Math.min(this.health, 50); }
    this.speedF = this.vel.x * fx + this.vel.z * fz;
    this.air = p.y > floor + 0.1;
    this.restT = !this.air && this.speed < 0.05 && this.rotor === 0 ? (this.restT || 0) + dt : 0;
  }
  syncHeli() {
    const m = this.mesh, dt = G.dt || 1 / 60, e = this.model.extra, fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    m.position.copy(this.pos);
    const vF = this.vel.x * fx + this.vel.z * fz;
    // nose dips to fly forward (more while speeding up), banks into turns
    this.tilt += ((this.air ? clamp(vF / 46, -0.35, 1) * 0.13 + (this.accF || 0) * 0.09 : 0) - this.tilt) * Math.min(1, dt * 2.5);
    this.bank += ((this.air ? -clamp(this.yawV * 0.14, -0.3, 0.3) : 0) - this.bank) * Math.min(1, dt * 3);
    m.rotation.order = 'YXZ'; m.rotation.set(this.tilt, this.heading, this.bank + (this.sinking ? 0.3 : 0));
    e.rotor.rotation.y += dt * 30 * this.rotor;
    e.tail.rotation.x += dt * 75 * this.rotor;
    const blur = clamp((this.rotor - 0.35) / 0.5, 0, 1);
    e.bladeMat.opacity = 1 - 0.8 * blur; e.disc.material.opacity = 0.2 * blur;
    e.beaconMat.emissiveIntensity = this.rotor > 0.05 && (G.time * 1.2) % 1 < 0.12 ? 5 : 0;
  }
  remove() {
    G.scene.remove(this.mesh);
    this.shellGeo?.dispose(); // only a dented car owns a private geometry; shared cache entries are never disposed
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
