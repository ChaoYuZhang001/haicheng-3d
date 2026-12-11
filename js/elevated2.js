// 高架: visual elevated expressways over the z=0 road (x -760..-110) and the
// x=-430 road (north-south), crossing at a two-level interchange. Not drivable.
import * as THREE from 'three';
import { addCircle, groundY, collideCircle, onRoad } from './world.js';
import { G } from './state.js';

const Y = 13.2;          // deck surface
const DT = 0.7;          // slab thickness
const EW_A = -760, EW_B = -110;   // east-west deck, along z = 0
const NS_A = -770, NS_B = 770;    // north-south deck, along x = -430
const IX = -430, IZ = 0;          // interchange
const COFF = 12.2;       // column offset from road centre: past the lanes, at the curb
const SPAN = 36;         // column spacing
const BAR = 1.15, BT = 0.32;      // barrier height / thickness
const dummy = new THREE.Object3D();

function mesh(geo, mat, cast = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = true;
  m.matrixAutoUpdate = false; m.updateMatrix();
  return m;
}

// axis-aligned box from (x0,y0,z0) to (x1,y1,z1) into a Builder-style buffer
function box(b, x0, y0, z0, x1, y1, z1) {
  const faces = [
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]],
    [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
    [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]],
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]],
    [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]],
  ];
  for (const [a, c, d2, e, n] of faces) {
    const s = b.p.length / 3;
    b.p.push(...a, ...c, ...d2, ...e);
    for (let k = 0; k < 4; k++) b.n.push(...n);
    b.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    b.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
}
function geo(b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.setIndex(b.i); g.computeBoundingSphere();
  return g;
}
const buf = () => ({ p: [], n: [], uv: [], i: [] });

// ------------------------------------------------------------- layout
const cols = [];   // {x, z, h, kind}
// a column (radius ~1 m) must stay off every road, including crossing ones
const clear = (x, z) => !onRoad(x, z) && !onRoad(x + 1.2, z) && !onRoad(x - 1.2, z) && !onRoad(x, z + 1.2) && !onRoad(x, z - 1.2);
function pair(x0, z0, x1, z1, h) { if (clear(x0, z0) && clear(x1, z1)) cols.push({ x: x0, z: z0, h }, { x: x1, z: z1, h }); }

// east-west columns, both curbs; skipped under the upper deck of the interchange
for (let x = EW_A + 6; x <= EW_B - 6; x += SPAN) {
  if (Math.abs(x - IX) < 14) continue;
  pair(x, -COFF, x, COFF, Y - DT);
}
// north-south columns hold the upper deck (clear of the lower deck by 3 m)
const NS_Y = Y + 6.4;
for (let z = NS_A + 6; z <= NS_B - 6; z += SPAN) {
  if (Math.abs(z - IZ) < 14) continue;
  pair(IX - COFF, z, IX + COFF, z, NS_Y - DT);
}
// the central column of the interchange
const DRAGON = { x: IX - 13.5, z: IZ - 13.5, h: NS_Y - DT };

// ------------------------------------------------------------- build
let ledMat, signMat, lampMat, headMat, tailMat, dragonMat, ivyMat;
let cars = null; // { mesh, lanes, n }
const NIGHT = [];

function build(root) {
  const scene = new THREE.Group(); scene.name = 'elevated2'; root.add(scene);
  const q = G.settings?.quality ?? 1; // ?? keeps quality 0 (|| turned it into 1)
  const conc = new THREE.MeshStandardMaterial({ color: 0x9a9b9e, roughness: 0.9, metalness: 0.05 });
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x3c3e42, roughness: 0.85 });
  const barrier = new THREE.MeshStandardMaterial({ color: 0xcfd2d4, roughness: 0.55, metalness: 0.15 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0xe8e6de, roughness: 0.6 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xd6b23a, roughness: 0.6 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x6d7176, roughness: 0.4, metalness: 0.7 });
  ledMat = new THREE.MeshStandardMaterial({ color: 0x7aa0ff, emissive: 0x2244cc, emissiveIntensity: 0, roughness: 0.4 });
  ledMat.userData.nightGlow = 2.2; ledMat.userData.dayGlow = 0.15;
  signMat = new THREE.MeshStandardMaterial({ color: 0x0e4ea8, emissive: 0x0a2a66, emissiveIntensity: 0.4, roughness: 0.4, metalness: 0.3 });
  signMat.userData.nightGlow = 1.4; signMat.userData.dayGlow = 0.3;
  lampMat = new THREE.MeshBasicMaterial({ color: 0x33302a });
  lampMat.userData.nightGlow = 0;
  dragonMat = new THREE.MeshStandardMaterial({ color: 0xb8893a, roughness: 0.45, metalness: 0.55 });
  ivyMat = new THREE.MeshStandardMaterial({ color: 0x3f6b34, roughness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x8fb4c9, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.55 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 });
  const black = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.6 });

  const deck = buf(), bar = buf(), marks = buf(), extra = buf();

  // decks: 22 m wide slabs (2+2 lanes), asphalt top + concrete soffit
  box(deck, EW_A, Y - DT, -11, EW_B, Y, 11);
  box(deck, IX - 11, NS_Y - DT, NS_A, IX + 11, NS_Y, NS_B);
  // barriers along both edges + median
  for (const side of [-1, 1]) {
    box(bar, EW_A, Y, side * 11 - BT / 2, EW_B, Y + BAR, side * 11 + BT / 2);
    box(bar, IX + side * 11 - BT / 2, NS_Y, NS_A, IX + side * 11 + BT / 2, NS_Y + BAR, NS_B);
  }
  box(bar, EW_A, Y, -BT / 2, EW_B, Y + 0.55, BT / 2);
  box(bar, IX - BT / 2, NS_Y, NS_A, IX + BT / 2, NS_Y + 0.55, NS_B);
  // lane lines: white dashes between lanes, yellow median dashes
  for (let x = EW_A + 2; x < EW_B - 2; x += 6) {
    box(marks, x, Y + 0.02, 5.4, x + 4, Y + 0.05, 5.55);
    box(marks, x, Y + 0.02, -5.55, x + 4, Y + 0.05, -5.4);
  }
  for (let z = NS_A + 2; z < NS_B - 2; z += 6) {
    box(marks, IX + 5.4, NS_Y + 0.02, z, IX + 5.55, NS_Y + 0.05, z + 4);
    box(marks, IX - 5.55, NS_Y + 0.02, z, IX - 5.4, NS_Y + 0.05, z + 4);
  }
  // sound barriers: glazed panels on the outer edge facing the dense blocks
  for (let x = EW_A + 40; x < EW_B - 40; x += 60) {
    box(extra, x, Y + BAR, 11, x + 28, Y + BAR + 2.4, 11.12);
  }
  for (let z = -600; z < 600; z += 90) {
    if (Math.abs(z - IZ) < 40) continue;
    box(extra, IX - 11.12, NS_Y + BAR, z, IX - 11, NS_Y + BAR + 2.4, z + 34);
  }
  // ramps: short visual slopes ending at the curb, not on the road
  ramp(deck, -700, -1, -1);   // west end, south side, descending westwards
  ramp(deck, -160, 1, 1);     // east end, north side, descending eastwards
  rampNS(deck, -602, -1);     // north end, west side (ends at z -648, short of the z -660 road)
  rampNS(deck, 602, 1);       // south end, east side

  scene.add(mesh(geo(deck), conc));
  // asphalt driving surface (thin, no shadow)
  const surf = buf();
  box(surf, EW_A + 0.2, Y, -10.6, EW_B - 0.2, Y + 0.03, 10.6);
  box(surf, IX - 10.6, NS_Y, NS_A + 0.2, IX + 10.6, NS_Y + 0.03, NS_B - 0.2);
  scene.add(mesh(geo(surf), asphalt, false));
  scene.add(mesh(geo(bar), barrier));
  scene.add(mesh(geo(marks), stripe));
  scene.add(mesh(geo(extra), glass));

  // yellow median dashes on their own mesh
  const yel = buf();
  for (let x = EW_A + 4; x < EW_B - 2; x += 8) box(yel, x, Y + 0.06, -0.09, x + 3.2, Y + 0.09, 0.09);
  for (let z = NS_A + 4; z < NS_B - 2; z += 8) box(yel, IX - 0.09, NS_Y + 0.06, z, IX + 0.09, NS_Y + 0.09, z + 3.2);
  scene.add(mesh(geo(yel), yellow, false));

  columns(scene, conc, metal);
  dragon(scene);
  signs(scene, metal, white, black);
  lamps(scene, metal);
  leds(scene);
  planters(scene);
  traffic(scene, q);
  NIGHT.push(ledMat, signMat, lampMat, headMat, tailMat);
}

// ramp descending along x from the deck edge to the sidewalk (ends at |z| = 16, off the road)
function ramp(b, x, side, dir) {
  const steps = 10, len = 46;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps, t1 = (i + 1) / steps;
    const y0 = Y * (1 - t0), y1 = Y * (1 - t1);
    box(b, x + dir * len * t0, Math.min(y0, y1) - 0.4, side * 11.4, x + dir * len * t1, Math.max(y0, y1), side * 16);
  }
}
function rampNS(b, z, side) {
  const steps = 10, len = 46, dir = z < 0 ? -1 : 1;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps, t1 = (i + 1) / steps;
    const y0 = NS_Y * (1 - t0), y1 = NS_Y * (1 - t1);
    box(b, IX + side * 11.4, Math.min(y0, y1) - 0.4, z + dir * len * t0, IX + side * 16, Math.max(y0, y1), z + dir * len * t1);
  }
}

function columns(scene, conc, metal) {
  const n = cols.length;
  const shaft = new THREE.CylinderGeometry(0.85, 0.95, 1, 8);
  const cap = new THREE.BoxGeometry(2.6, 0.6, 2.2);
  const shafts = new THREE.InstancedMesh(shaft, conc, n);
  const caps = new THREE.InstancedMesh(cap, metal, n);
  cols.forEach((c, i) => {
    dummy.position.set(c.x, c.h / 2, c.z); dummy.scale.set(1, c.h, 1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    shafts.setMatrixAt(i, dummy.matrix);
    dummy.position.set(c.x, c.h + 0.18, c.z); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
    caps.setMatrixAt(i, dummy.matrix);
    addCircle(c.x, c.z, 1.05, c.h); // small collider, at the curb, clear of the lanes
  });
  shafts.castShadow = caps.castShadow = true;
  shafts.receiveShadow = true;
  scene.add(shafts); scene.add(caps);
  // crossbeams tying each pair of columns under the deck
  const beams = buf();
  for (let i = 0; i < cols.length; i += 2) {
    const a = cols[i], b = cols[i + 1];
    box(beams, Math.min(a.x, b.x), a.h - 1.1, Math.min(a.z, b.z) - 0.4, Math.max(a.x, b.x), a.h - 0.3, Math.max(a.z, b.z) + 0.4);
  }
  scene.add(mesh(geo(beams), conc));
}

// the central column: white shaft wrapped in a gold spiral dragon
function dragon(scene) {
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.5 });
  const h = DRAGON.h;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, h, 16), white);
  shaft.position.set(DRAGON.x, h / 2, DRAGON.z);
  shaft.castShadow = true; scene.add(shaft);
  addCircle(DRAGON.x, DRAGON.z, 1.9, h);
  const turns = 5, seg = 16 * turns, R = 1.35;
  const body = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(
    Array.from({ length: seg + 1 }, (_, i) => {
      const t = i / seg, a = t * turns * Math.PI * 2;
      return new THREE.Vector3(DRAGON.x + Math.cos(a) * R, h * (0.04 + 0.92 * t), DRAGON.z + Math.sin(a) * R);
    })), seg, 0.42, 8, false);
  const m = new THREE.Mesh(body, dragonMat); m.castShadow = true; scene.add(m);
  // head at the top of the spiral
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), dragonMat);
  const a = turns * Math.PI * 2;
  head.position.set(DRAGON.x + Math.cos(a) * R, h * 0.97, DRAGON.z + Math.sin(a) * R);
  head.scale.set(1.4, 0.8, 0.9); scene.add(head);
}

function signs(scene, metal, white, black) {
  // blue gantry signs over each deck, away from the interchange
  const spots = [[-620, 0, 0, Y], [-240, 0, 0, Y], [IX, -500, 1, NS_Y], [IX, 500, 1, NS_Y]];
  const gantry = buf(), boards = buf();
  for (const [x, z, axis, y] of spots) {
    const w = 16;
    if (axis === 0) {
      box(gantry, x - 0.15, y + BAR, -11, x + 0.15, y + 6.2, -10.6);
      box(gantry, x - 0.15, y + BAR, 10.6, x + 0.15, y + 6.2, 11);
      box(gantry, x - 0.15, y + 5.9, -11, x + 0.15, y + 6.2, 11);
      box(boards, x + 0.16, y + 3.6, -w / 2, x + 0.34, y + 5.5, w / 2);
    } else {
      box(gantry, x - 11, y + BAR, z - 0.15, x - 10.6, y + 6.2, z + 0.15);
      box(gantry, x + 10.6, y + BAR, z - 0.15, x + 11, y + 6.2, z + 0.15);
      box(gantry, x - 11, y + 5.9, z - 0.15, x + 11, y + 6.2, z + 0.15);
      box(boards, x - w / 2, y + 3.6, z + 0.16, x + w / 2, y + 5.5, z + 0.34);
    }
  }
  scene.add(mesh(geo(gantry), metal));
  scene.add(mesh(geo(boards), signMat));
  // white arrow legends (generic, no text)
  const arrows = buf();
  for (const [x, z, axis, y] of spots) {
    const dy0 = y + 4.1, dy1 = y + 5.0;
    if (axis === 0) box(arrows, x + 0.35, dy0, -1.6, x + 0.42, dy1, 1.6);
    else box(arrows, -1.6 + x, dy0, z + 0.35, 1.6 + x, dy1, z + 0.42);
  }
  scene.add(mesh(geo(arrows), white, false));
  void black;
}

function lamps(scene, metal) {
  const pts = [];
  for (let x = EW_A + 10; x < EW_B; x += 30) pts.push([x, 0, 0, Y]);
  for (let z = NS_A + 10; z < NS_B; z += 30) { if (Math.abs(z) < 16) continue; pts.push([IX, z, 1, NS_Y]); }
  const pole = new THREE.CylinderGeometry(0.07, 0.1, 5.2, 6).translate(0, 2.6, 0);
  const arm = new THREE.BoxGeometry(7, 0.1, 0.1).translate(3.2, 5.1, 0);
  const poles = new THREE.InstancedMesh(merge([pole, arm]), metal, pts.length);
  const head = new THREE.BoxGeometry(0.9, 0.1, 0.35).translate(6.4, 5.0, 0);
  const heads = new THREE.InstancedMesh(head, lampMat, pts.length);
  pts.forEach(([x, z, axis, y], i) => {
    dummy.position.set(x, y + BAR, z - 10.2 * (axis ? 0 : 1) + (axis ? 0 : 0));
    const px = axis ? x - 10.2 : x, pz = axis ? z : z - 10.2;
    dummy.position.set(px, y + BAR, pz);
    dummy.rotation.set(0, axis ? -Math.PI / 2 : 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix); heads.setMatrixAt(i, dummy.matrix);
  });
  poles.castShadow = true; scene.add(poles); scene.add(heads);
}

function leds(scene) {
  const b = buf();
  // strips under both long edges of each deck
  box(b, EW_A, Y - DT - 0.12, -11, EW_B, Y - DT, -10.75);
  box(b, EW_A, Y - DT - 0.12, 10.75, EW_B, Y - DT, 11);
  box(b, IX - 11, NS_Y - DT - 0.12, NS_A, IX - 10.75, NS_Y - DT, NS_B);
  box(b, IX + 10.75, NS_Y - DT - 0.12, NS_A, IX + 11, NS_Y - DT, NS_B);
  scene.add(mesh(geo(b), ledMat, false));
}

function planters(scene) {
  if (cols.length === 0) return;
  const every = cols.filter((_, i) => i % 3 === 0);
  const pot = new THREE.CylinderGeometry(0.7, 0.55, 0.5, 7);
  const leaf = new THREE.IcosahedronGeometry(0.55, 0);
  const pots = new THREE.InstancedMesh(pot, new THREE.MeshStandardMaterial({ color: 0x6e6252, roughness: 0.9 }), every.length);
  const leaves = new THREE.InstancedMesh(leaf, ivyMat, every.length);
  every.forEach((c, i) => {
    dummy.position.set(c.x + Math.sign(c.x - IX || c.z - IZ || 1) * 0.9, 0.25, c.z);
    dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
    pots.setMatrixAt(i, dummy.matrix);
    dummy.position.y = 0.8; dummy.scale.set(1.3, 0.8, 1.3); dummy.updateMatrix();
    leaves.setMatrixAt(i, dummy.matrix);
  });
  scene.add(pots); scene.add(leaves);
}

// cheap stand-in cars sliding along the decks
function traffic(scene, q) {
  const n = q === 0 ? 10 : 22;
  const body = new THREE.BoxGeometry(1.7, 0.7, 3.6);
  const colors = [0xd8d8d8, 0x2c2e33, 0xb23b3b, 0x1f4e8c, 0xc8c4bc, 0x8a8e93];
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.4 });
  const mesh2 = new THREE.InstancedMesh(body, mat, n);
  mesh2.castShadow = q > 0;
  headMat = new THREE.MeshBasicMaterial({ color: 0x221e14 });
  tailMat = new THREE.MeshBasicMaterial({ color: 0x1a0505 });
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.12, 0.08).translate(0.5, 0.1, 1.75), headMat, n * 2);
  const tails = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.1, 0.08).translate(0.5, 0.1, -1.75), tailMat, n * 2);
  const lanes = [];
  for (let i = 0; i < n; i++) {
    const ns = i % 2 === 1;
    const lane = (i % 4 < 2 ? 1 : -1) * (3 + (i % 2) * 5);
    lanes.push({
      ns, lane, y: ns ? NS_Y + 0.55 : Y + 0.55,
      s: Math.random(), dir: lane > 0 ? 1 : -1, spd: 0.012 + (i % 5) * 0.002,
      col: colors[i % colors.length],
    });
    mesh2.setColorAt(i, new THREE.Color(colors[i % colors.length]));
  }
  scene.add(mesh2); scene.add(heads); scene.add(tails);
  cars = { mesh: mesh2, heads, tails, lanes };
}

function merge(geos) {
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const p = new Float32Array(n * 3), nm = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) {
    p.set(g.attributes.position.array, o * 3);
    nm.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nm, 3));
  return out;
}

function update(dt) {
  if (!cars) return;
  const px = G.player ? G.player.pos.x : 0, pz = G.player ? G.player.pos.z : 0;
  const night = G.night || 0;
  if (lampMat) lampMat.color.setRGB(0.2 + night * 0.8, 0.18 + night * 0.7, 0.1 + night * 0.35);
  if (headMat) headMat.color.setRGB(0.15 + night * 0.85, 0.14 + night * 0.8, 0.08 + night * 0.4);
  if (tailMat) tailMat.color.setRGB(0.15 + night * 0.85, 0.02, 0.02);
  const { mesh: m, heads, tails, lanes } = cars;
  for (let i = 0; i < lanes.length; i++) {
    const l = lanes[i];
    l.s = (l.s + l.spd * dt * 4) % 1;
    let x, z, yaw;
    if (l.ns) {
      z = NS_A + l.s * (NS_B - NS_A); x = IX + l.lane; yaw = l.dir > 0 ? 0 : Math.PI;
      if (l.dir < 0) z = NS_B - l.s * (NS_B - NS_A);
    } else {
      x = EW_A + l.s * (EW_B - EW_A); z = l.lane; yaw = l.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      if (l.dir < 0) x = EW_B - l.s * (EW_B - EW_A);
    }
    const far = Math.abs(x - px) + Math.abs(z - pz) > 900;
    const yy = far ? -100 : l.y;
    dummy.position.set(x, yy, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
    const sx = Math.cos(yaw), sz = -Math.sin(yaw); // car's local +x (across)
    for (const k of [0, 1]) {
      dummy.position.set(x + sx * (k ? 0.5 : -0.5), yy, z + sz * (k ? 0.5 : -0.5));
      dummy.updateMatrix();
      heads.setMatrixAt(i * 2 + k, dummy.matrix);
      tails.setMatrixAt(i * 2 + k, dummy.matrix);
    }
  }
  m.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  tails.instanceMatrix.needsUpdate = true;
}

window.__elev = { cols, dragon: DRAGON, group: () => G.scene.getObjectByName('elevated2'), probe: (x, z) => { const p = { x, z }; return collideCircle(p, 1.0, 1) ? [+p.x.toFixed(2), +p.z.toFixed(2)] : null; } };
export const plugin = { name: 'elevated2', build, update, probe: (x, z) => { const p = { x, z }; return collideCircle(p, 1.0, 1) ? [+p.x.toFixed(2), +p.z.toFixed(2)] : null; } };
