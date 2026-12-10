// Models for the motorbike, speedboat and helicopter (cars are built in vehicles.js).
// Each returns { root, body, wheels, extra, paint, seat }; `seat` is where a rider's own body is parented while aboard.
import * as THREE from 'three';

const geo = {};
const cached = (k, f) => geo[k] || (geo[k] = f());
const up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();

function mesh(g, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = true;
  if (parent) parent.add(m);
  return m;
}
// a round tube from point a to point b (radius r at a, r2 at b)
function tube(a, b, r, mat, parent, r2 = r) {
  _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _d.length();
  const g = cached(`t${len.toFixed(2)}:${r}:${r2}`, () => new THREE.CylinderGeometry(r2, r, len, 8));
  const m = mesh(g, mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, parent);
  m.quaternion.setFromUnitVectors(up, _d.normalize());
  return m;
}
const box = (w, h, d) => cached(`b${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d));
const ball = (r, sx = 1, sy = 1, sz = 1) => cached(`s${r}:${sx}:${sy}:${sz}`, () => new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz));

// ------------------------------------------------------------------ motorbike
// Naked street bike: tank, seat, engine block, exhaust, a raked fork that steers about its own axis.
export function bikeModel(color, M) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color);
  const wheelGeo = cached('bwheel', () => new THREE.TorusGeometry(0.255, 0.07, 8, 22).rotateY(Math.PI / 2));
  const spokeGeo = cached('bspoke', () => {
    const g = new THREE.CylinderGeometry(0.06, 0.06, 0.1, 10).rotateZ(Math.PI / 2); // hub
    const parts = [g];
    for (let i = 0; i < 5; i++) parts.push(new THREE.BoxGeometry(0.025, 0.47, 0.035).rotateX((i / 5) * Math.PI));
    return mergeGeos(parts);
  });
  const discGeo = cached('bdisc', () => new THREE.CylinderGeometry(0.13, 0.13, 0.012, 16).rotateZ(Math.PI / 2));
  const mkWheel = () => {
    const w = new THREE.Group();
    mesh(wheelGeo, M.tire, 0, 0, 0, w); mesh(spokeGeo, M.metal, 0, 0, 0, w); mesh(discGeo, M.chrome, 0.06, 0, 0, w);
    return w;
  };
  const rear = mkWheel(); rear.position.set(0, 0.325, -0.7); root.add(rear);
  // fork: the head sits at (0, .98, .52), the front axle at (0, .325, .74); the fork group tilts back by the rake
  const fork = new THREE.Group(); fork.position.set(0, 0.98, 0.52); fork.rotation.x = -Math.atan2(0.22, 0.655); root.add(fork);
  const steer = new THREE.Group(); fork.add(steer);
  const fl = Math.hypot(0.22, 0.655);
  const front = mkWheel(); front.position.set(0, -fl, 0); steer.add(front);
  for (const sx of [-1, 1]) tube([sx * 0.085, 0.05, 0], [sx * 0.085, -fl, 0], 0.028, M.chrome, steer);
  mesh(box(0.24, 0.05, 0.1), M.metal, 0, 0.04, 0, steer); // triple clamp
  tube([-0.36, 0.13, -0.08], [0.36, 0.13, -0.08], 0.017, M.trim, steer); // handlebar
  for (const sx of [-1, 1]) {
    tube([sx * 0.3, 0.13, -0.08], [sx * 0.39, 0.13, -0.08], 0.024, M.seat, steer); // grips
    tube([sx * 0.25, 0.13, -0.08], [sx * 0.3, 0.33, -0.1], 0.008, M.chrome, steer); // mirror stalks
    mesh(box(0.11, 0.07, 0.02), M.trim, sx * 0.31, 0.36, -0.1, steer);
  }
  mesh(ball(0.1, 1, 1, 0.9), pm, 0, -0.06, 0.13, steer); // headlight shell
  const lamp = mesh(cached('blamp', () => new THREE.CircleGeometry(0.075, 16)), M.head, 0, -0.06, 0.222, steer); lamp.castShadow = false;
  mesh(box(0.11, 0.02, 0.36), pm, 0, -fl + 0.33, 0.02, steer); // front fender
  // frame and body
  mesh(ball(0.21, 0.92, 0.72, 1.55), pm, 0, 0.93, 0.2, body); // tank
  mesh(box(0.25, 0.2, 0.34), pm, 0, 0.71, -0.28, body); // side panels
  mesh(box(0.27, 0.09, 0.56), M.seat, 0, 0.86, -0.27, body);
  mesh(ball(0.13, 1, 0.75, 1.5), pm, 0, 0.9, -0.66, body); // tail cowl
  const tl = mesh(box(0.14, 0.05, 0.03), M.tail, 0, 0.89, -0.86, body); tl.castShadow = false;
  mesh(box(0.2, 0.1, 0.015), M.plate, 0, 0.7, -0.9, body);
  mesh(box(0.13, 0.02, 0.32), M.trim, 0, 0.7, -0.78, body).rotation.x = -0.45; // rear hugger
  mesh(box(0.3, 0.3, 0.42), M.metal, 0, 0.5, 0.06, body); // engine
  for (let i = 0; i < 3; i++) mesh(box(0.33, 0.016, 0.27), M.chrome, 0, 0.63 + i * 0.04, 0.2, body); // cylinder fins
  mesh(box(0.26, 0.07, 0.24), M.metal, 0, 0.75, 0.2, body);
  tube([0, 0.95, 0.5], [0, 0.55, -0.2], 0.035, M.trim, body); // backbone
  tube([0, 0.86, 0.52], [0, 0.36, 0.26], 0.03, M.trim, body); // down tube
  for (const sx of [-1, 1]) tube([sx * 0.1, 0.5, -0.2], [sx * 0.08, 0.325, -0.7], 0.03, M.metal, body); // swingarm
  tube([0, 0.82, -0.34], [0, 0.46, -0.5], 0.022, M.chrome, body); // shock
  tube([0.15, 0.36, 0.14], [0.19, 0.42, -0.42], 0.035, M.chrome, body); // header pipe
  tube([0.19, 0.42, -0.42], [0.21, 0.5, -0.8], 0.065, M.chrome, body, 0.055); // muffler
  for (const sx of [-1, 1]) mesh(box(0.1, 0.03, 0.05), M.trim, sx * 0.19, 0.4, -0.14, body); // foot pegs
  const seat = new THREE.Group(); seat.position.set(0, 0.905, -0.22); root.add(seat);
  return { root, body, wheels: [front, rear], extra: { steer }, paint: pm, seat };
}

// ------------------------------------------------------------------ speedboat
// A deep-V runabout: faceted hull built from cross-sections, foredeck, windshield, helm console, seats, outboard.
const BOAT_L = 6.4, BOAT_W = 2.3;
function hullGeos() {
  return cached('hull', () => {
    const L = BOAT_L, W = BOAT_W, N = 18, S = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, b = Math.max(0, (u - 0.55) / 0.45);
      S.push({
        z: -L / 2 + u * L,
        hw: (W / 2) * Math.max(0.002, u < 0.5 ? 1 : Math.sqrt(Math.max(0, 1 - ((u - 0.5) / 0.5) ** 2))),
        keel: -0.42 + b ** 1.5 * 0.66, chine: -0.02 + b * 0.32, gun: 0.62 + u * 0.2,
      });
    }
    const top = [], bot = [], deck = [], stern = [];
    const q = (arr, a, b, c, d) => arr.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < N; i++) {
      const s0 = S[i], s1 = S[i + 1];
      const k0 = [0, s0.keel, s0.z], k1 = [0, s1.keel, s1.z];
      for (const sx of [-1, 1]) {
        const c0 = [sx * s0.hw * 0.9, s0.chine, s0.z], c1 = [sx * s1.hw * 0.9, s1.chine, s1.z];
        const g0 = [sx * s0.hw, s0.gun, s0.z], g1 = [sx * s1.hw, s1.gun, s1.z];
        if (sx > 0) { q(bot, k0, c0, c1, k1); q(top, c0, g0, g1, c1); } else { q(bot, k0, k1, c1, c0); q(top, c0, c1, g1, g0); }
        // foredeck from the windshield forward, crowned along the centreline
        if (s0.z > 0.3) {
          const m0 = [0, s0.gun + 0.07, s0.z], m1 = [0, s1.gun + 0.07, s1.z];
          if (sx > 0) q(deck, m0, m1, g1, g0); else q(deck, m0, g0, g1, m1);
        }
      }
    }
    // transom
    const s = S[0], k = [0, s.keel, s.z], cl = [-s.hw * 0.9, s.chine, s.z], cr = [s.hw * 0.9, s.chine, s.z], gl = [-s.hw, s.gun, s.z], gr = [s.hw, s.gun, s.z];
    stern.push(...k, ...gl, ...gr, ...k, ...cl, ...gl, ...k, ...gr, ...cr);
    const mk = (arr) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.computeVertexNormals(); return g; };
    const liner = mk(top); liner.scale(0.95, 0.97, 0.985);
    return { top: mk(top), bot: mk(bot), deck: mk(deck), stern: mk(stern), liner };
  });
}
const boatMats = new Map();
function boatMat(c) {
  if (!boatMats.has(c)) boatMats.set(c, new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.2, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }));
  return boatMats.get(c);
}
let screenMat, cushionMat, deckMat, linerMat, foulMat, portMat, stbdMat;
export function boatModel(color, M) {
  screenMat ??= new THREE.MeshPhysicalMaterial({ color: 0x9fc6d8, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false });
  cushionMat ??= new THREE.MeshStandardMaterial({ color: 0xebe4d2, roughness: 0.75 });
  deckMat ??= new THREE.MeshStandardMaterial({ color: 0xf3f1ea, roughness: 0.55 });
  linerMat ??= new THREE.MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.5, side: THREE.BackSide });
  foulMat ??= new THREE.MeshStandardMaterial({ color: 0x7c1f22, roughness: 0.6 });
  portMat ??= new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff2020, emissiveIntensity: 1.5 });
  stbdMat ??= new THREE.MeshStandardMaterial({ color: 0x003300, emissive: 0x20ff40, emissiveIntensity: 1.5 });
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const H = hullGeos(), pm = boatMat(color);
  mesh(H.top, pm, 0, 0, 0, body); mesh(H.bot, foulMat, 0, 0, 0, body); mesh(H.stern, pm, 0, 0, 0, body);
  mesh(H.deck, deckMat, 0, 0, 0, body); mesh(H.liner, linerMat, 0, 0, 0, body).castShadow = false;
  mesh(box(BOAT_W * 0.84, 0.05, 3.5), deckMat, 0, 0.17, -1.35, body).receiveShadow = true; // cockpit sole
  // curved windshield: an open cone section facing forward, raked back
  const ws = mesh(cached('wscreen', () => new THREE.CylinderGeometry(0.88, 1.0, 0.42, 18, 1, true, -1.12, 2.24)), screenMat, 0, 1.05, -0.62, body); ws.castShadow = false;
  const rim = mesh(cached('wsrim', () => new THREE.TorusGeometry(0.88, 0.016, 4, 18, 2.24).rotateX(Math.PI / 2).rotateY(1.12 - Math.PI / 2)), M.chrome, 0, 1.26, -0.62, body); rim.castShadow = false;
  // helm console (starboard = -x) with wheel and throttle; seats; rear bench
  mesh(box(0.6, 0.62, 0.5), deckMat, -0.42, 0.48, 0.2, body);
  mesh(box(0.5, 0.04, 0.3), M.trim, -0.42, 0.8, 0.12, body).rotation.x = 0.5;
  const wheel = mesh(cached('bwhl', () => new THREE.TorusGeometry(0.15, 0.018, 6, 18)), M.trim, -0.42, 0.86, -0.08, body); wheel.rotation.x = -0.45;
  mesh(box(0.05, 0.16, 0.05), M.chrome, -0.16, 0.86, 0.05, body); // throttle
  mesh(box(0.6, 0.62, 0.5), deckMat, 0.42, 0.48, 0.2, body); // passenger console
  for (const sx of [-1, 1]) {
    mesh(box(0.6, 0.36, 0.5), cushionMat, sx * 0.45, 0.36, -0.55, body);
    mesh(box(0.6, 0.44, 0.1), cushionMat, sx * 0.45, 0.66, -0.83, body);
    tube([sx * 0.72, 0.9, 1.0], [sx * 0.08, 0.93, 2.85], 0.016, M.chrome, body); // bow rails
    mesh(ball(0.05), sx > 0 ? portMat : stbdMat, sx * 0.86, 0.9, 1.45, body).castShadow = false;
  }
  mesh(box(1.9, 0.34, 0.5), cushionMat, 0, 0.35, -2.5, body);
  mesh(box(1.9, 0.36, 0.1), cushionMat, 0, 0.63, -2.78, body);
  // outboard motor, turns with the helm
  const motor = new THREE.Group(); motor.position.set(0, 0.5, -BOAT_L / 2 - 0.08); root.add(motor);
  mesh(box(0.44, 0.52, 0.56), M.gloss, 0, 0.28, -0.2, motor);
  mesh(box(0.12, 0.95, 0.17), M.metal, 0, -0.32, -0.24, motor);
  mesh(box(0.36, 0.02, 0.32), M.metal, 0, -0.72, -0.24, motor);
  for (let i = 0; i < 3; i++) { const b = mesh(box(0.04, 0.26, 0.05), M.chrome, 0, -0.86, -0.36, motor); b.rotation.z = (i / 3) * Math.PI; }
  const seat = new THREE.Group(); seat.position.set(-0.45, 0.09, -0.55); root.add(seat);
  return { root, body, wheels: [], extra: { motor }, paint: pm, seat };
}

// ------------------------------------------------------------------ helicopter
// Light utility helicopter: bubble cabin, tail boom, four-blade main rotor (with a blur disc at speed), tail rotor, skids.
export function heliModel(color, M) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color);
  mesh(ball(1, 1.15, 1.0, 1.95), pm, 0, 1.55, 0.7, body); // cabin
  const glass = mesh(cached('hcan', () => new THREE.SphereGeometry(1.015, 20, 12, Math.PI / 2 - 1.05, 2.1, 0.32, 1.0).scale(1.15, 1.0, 1.95)), M.glass, 0, 1.55, 0.7, body);
  glass.castShadow = false;
  mesh(box(0.95, 0.52, 1.5), pm, 0, 2.42, -0.15, body); // engine cowling
  tube([0.3, 2.45, -0.9], [0.42, 2.5, -1.35], 0.1, M.metal, body); // exhaust
  tube([0, 1.85, -0.9], [0, 2.02, -6.3], 0.42, pm, body, 0.15); // tail boom
  const fin = mesh(box(0.07, 1.25, 0.72), pm, 0, 2.5, -6.25, body); fin.rotation.x = 0.32;
  mesh(box(1.5, 0.05, 0.4), pm, 0, 1.98, -5.35, body); // stabiliser
  mesh(box(0.06, 0.5, 2.1), M.trim, 1.16, 1.45, 0.75, body); // door seams
  mesh(box(0.06, 0.5, 2.1), M.trim, -1.16, 1.45, 0.75, body);
  // skids
  for (const sx of [-1, 1]) {
    tube([sx * 1.05, 0.07, -1.1], [sx * 1.05, 0.07, 1.9], 0.05, M.metal, body);
    tube([sx * 1.05, 0.07, 1.9], [sx * 1.05, 0.26, 2.25], 0.05, M.metal, body);
    tube([sx * 1.03, 0.07, 1.25], [sx * 0.72, 0.72, 1.15], 0.04, M.metal, body);
    tube([sx * 1.03, 0.07, -0.55], [sx * 0.72, 0.72, -0.45], 0.04, M.metal, body);
  }
  // main rotor
  tube([0, 2.66, 0.45], [0, 3.06, 0.45], 0.12, M.metal, body, 0.09);
  const rotor = new THREE.Group(); rotor.position.set(0, 3.08, 0.45); root.add(rotor);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.6, transparent: true });
  const blades = mesh(cached('hblades', () => { const parts = []; for (let i = 0; i < 4; i++) parts.push(new THREE.BoxGeometry(5.3, 0.04, 0.28).translate(2.75, 0, 0).rotateY((i * Math.PI) / 2)); return mergeGeos(parts); }), bladeMat, 0, 0, 0, rotor);
  mesh(cached('hhub', () => new THREE.CylinderGeometry(0.2, 0.2, 0.14, 10)), M.metal, 0, 0, 0, rotor);
  const disc = mesh(cached('hdisc', () => new THREE.CircleGeometry(5.5, 40).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ color: 0x0c0c0c, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), 0, 0.01, 0, rotor);
  disc.castShadow = false;
  // tail rotor
  const tail = new THREE.Group(); tail.position.set(0.12, 2.55, -6.42); root.add(tail);
  mesh(box(0.03, 1.3, 0.12), M.trim, 0, 0, 0, tail); mesh(box(0.03, 0.12, 1.3), M.trim, 0, 0, 0, tail);
  // anti-collision beacons
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a1a, emissiveIntensity: 0 });
  mesh(ball(0.07), beaconMat, 0, 3.12, -6.5, body).castShadow = false;
  mesh(ball(0.07), beaconMat, 0, 0.5, 0.6, body).castShadow = false;
  return { root, body, wheels: [], extra: { rotor, blades, bladeMat, disc, tail, beaconMat }, paint: pm };
}

function mergeGeos(list) {
  const pos = [], nor = [], idx = []; let off = 0;
  for (const g0 of list) {
    const g = g0.index ? g0 : g0.toNonIndexed();
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    if (g.index) for (const i of g.index.array) idx.push(i + off); else for (let i = 0; i < g.attributes.position.count; i++) idx.push(i + off);
    off += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
