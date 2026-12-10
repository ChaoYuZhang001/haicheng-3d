// Arsenal: real-world-inspired generic vehicles, an air taxi, two boats and four weapons.
// Vehicles register in TYPES + MODEL_EXT (vehicles.js), weapons in WEAPONS + GUN_EXT (human.js), traffic shares in TRAFFIC_EXT (spawn.js),
// docks / pads in FLEET (fleet.js) and the gun-shop list in STOCK (side.js). Per-type animation runs in a `postSync` after the stock sync.
import * as THREE from 'three';
import { G, clamp } from './state.js';
import { TYPES, MODEL_EXT, Vehicle } from './vehicles.js';
import { boatModel } from './craft.js';
import { WEAPONS } from './actors.js';
import { GUN_EXT, animateHuman } from './human.js';
import { TRAFFIC_EXT } from './spawn.js';
import { FLEET, buildPad, padSpot } from './fleet.js';
import { STOCK } from './side.js';
import { RIVER, WATER_Y, raycastWorld, groundY, collideCircle, blocks, onRoad } from './world.js';
import { sfx, sfxTone, sfxNoise } from './audio.js';

// ================================================================ vehicle types (distinct handling)
Object.assign(TYPES, {
  evpickup: { L: 5.7, W: 2.08, H: 1.92, r: 0.44, accel: 13, max: 54, grip: 6.5, mass: 1.9, name: '电动皮卡', electric: true, paints: [0xb4b8bc, 0xb4b8bc, 0xb4b8bc, 0x1c1d20, 0xe9e9e6] },
  evsuv: { L: 5.05, W: 2.0, H: 1.68, r: 0.4, accel: 14, max: 60, grip: 7.5, mass: 1.5, name: '豪华电动SUV', electric: true, paints: [0xf4f4f2, 0x0c0d0f, 0x1b3f7a, 0x9aa0a6, 0x7a1018] },
  robotaxi: { L: 4.5, W: 1.95, H: 1.85, r: 0.36, accel: 8, max: 38, grip: 7, mass: 1.25, name: '无人驾驶出租车', electric: true, paints: [0xf3f5f5, 0xe6eaec] },
  offroad: { L: 4.7, W: 2.0, H: 1.98, r: 0.44, accel: 9.5, max: 44, grip: 6, mass: 1.6, name: '越野车', paints: [0x4b5232, 0xb9a57c, 0x161718, 0xe8e6df, 0x6e1d1d, 0x2f4f5f] },
  vintage: { L: 4.9, W: 1.8, H: 1.78, r: 0.38, accel: 6, max: 34, grip: 5, mass: 1.35, name: '复古老爷车', paints: [0x111112, 0x5a1420, 0xe8dcc0, 0x1f3b2c, 0x1d2a4a] },
  roadster: { L: 4.25, W: 1.85, H: 1.22, r: 0.33, accel: 13.5, max: 63, grip: 9.2, mass: 0.85, name: '敞篷跑车', paints: [0xc0141c, 0x1d4a2e, 0xc9ccd0, 0xf2c200, 0xf4f4f2, 0x0f2a5a] },
  ebike: { kind: 'bike', L: 2.05, W: 0.8, H: 1.2, r: 0.32, accel: 17, max: 54, grip: 9.5, mass: 0.3, wb: 2.6, name: '电动摩托', electric: true, paints: [0x101114, 0xf2f2f2, 0x18a0a0, 0xff6a13, 0x7a8088] },
  evtol: { kind: 'heli', L: 7.4, W: 2.4, H: 2.9, r: 0.3, accel: 10, max: 50, grip: 2, mass: 1.6, name: '电动垂直起降飞行器', electric: true, quiet: 0.35, paints: [0xf4f5f6, 0x1b2a44, 0xd9dde2] },
  foilboat: { kind: 'boat', L: 6.4, W: 2.3, H: 1.5, r: 0.3, accel: 12, max: 62, grip: 2.1, mass: 1.3, name: '水翼快艇', electric: true, paints: [0xf2f2f2, 0x0e4d6e, 0x111214, 0xe0601a] },
  jetski: { kind: 'boat', L: 3.2, W: 1.2, H: 1.1, r: 0.3, accel: 15, max: 46, grip: 2.8, mass: 0.5, name: '摩托艇', paints: [0xffd400, 0x1d4fb8, 0xb3261e, 0x111214, 0x18a0a0] },
});
// traffic: the robotaxi is common, the rest are occasional
TRAFFIC_EXT.push(['robotaxi', 0.05], ['evpickup', 0.022], ['evsuv', 0.025], ['offroad', 0.018], ['roadster', 0.01], ['vintage', 0.006], ['ebike', 0.02]);

// ================================================================ model toolkit
const geo = {};
const cached = (k, f) => geo[k] || (geo[k] = f());
const _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function mesh(g, mat, x = 0, y = 0, z = 0, parent, shadow = true) {
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = shadow;
  if (parent) parent.add(m);
  return m;
}
const box = (w, h, d) => cached(`b${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d));
const ball = (r, sx = 1, sy = 1, sz = 1) => cached(`s${r}:${sx}:${sy}:${sz}`, () => new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz));
const cyl = (r1, r2, h, n = 12) => cached(`c${r1}:${r2}:${h}:${n}`, () => new THREE.CylinderGeometry(r1, r2, h, n));
function tube(a, b, r, mat, parent, r2 = r) {
  _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _d.length();
  const m = mesh(cached(`t${len.toFixed(2)}:${r}:${r2}`, () => new THREE.CylinderGeometry(r2, r, len, 8)), mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, parent);
  m.quaternion.setFromUnitVectors(_up, _d.normalize());
  return m;
}
// a side profile (points [along the car, up]) extruded across the width, centred on x = 0, front toward +z
function prof(pts, depth, bevel = 0.05) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
  const b = Math.min(bevel, depth / 3);
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - b * 2, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -(depth - b * 2) / 2); g.rotateY(-Math.PI / 2); return g;
}
const profC = (key, pts, depth, bevel) => cached(key, () => prof(pts, depth, bevel));

let MM; // shared materials, built on first use
function mats() {
  if (MM) return MM;
  const S = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
  MM = {
    stainless: new THREE.MeshPhysicalMaterial({ color: 0xb4b8bc, metalness: 0.95, roughness: 0.38, clearcoat: 0.2 }),
    arch: S(0x0b0b0c, { roughness: 0.95, side: THREE.DoubleSide }),
    clad: S(0x1a1b1d, { roughness: 0.85 }),
    interior: S(0x1c1a18, { roughness: 0.9 }),
    leather: S(0x6b3a24, { roughness: 0.55 }),
    white: S(0xf1f1ef, { roughness: 0.45 }),
    teal: S(0x0aa6a6, { emissive: 0x0ad6d6, emissiveIntensity: 1.2 }),
    lidar: S(0x111316, { metalness: 0.6, roughness: 0.25 }),
    whitewall: S(0xeeeeea, { roughness: 0.7 }),
    rotorBlade: S(0x1b1c1e, { roughness: 0.5, transparent: true }),
    disc: new THREE.MeshBasicMaterial({ color: 0x101214, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    beacon: S(0x400000, { emissive: 0xff1a1a, emissiveIntensity: 0 }),
    navR: S(0x550000, { emissive: 0xff2020, emissiveIntensity: 1.5 }),
    navG: S(0x003300, { emissive: 0x20ff40, emissiveIntensity: 1.5 }),
    foil: S(0x2a2d31, { metalness: 0.8, roughness: 0.3 }),
    hullW: new THREE.MeshPhysicalMaterial({ color: 0xf3f2ee, roughness: 0.3, clearcoat: 1 }),
  };
  return MM;
}

// four wheels, front pair first (they steer); style: 'aero' | 'chunky' | 'wire' | 'sport'
function wheels(root, body, M, t, zs, xOff, style, widthW = 0.26) {
  const r = t.r, out = [], m = mats();
  const tire = cached(`wt${r}:${widthW}`, () => new THREE.CylinderGeometry(r, r, widthW, 18).rotateZ(Math.PI / 2));
  const face = cached(`wf${r}:${style}`, () => new THREE.CylinderGeometry(r * (style === 'wire' ? 0.7 : 0.66), r * 0.66, 0.04, 16).rotateZ(Math.PI / 2));
  const spokes = cached(`ws${r}:${style}`, () => {
    const n = style === 'wire' ? 14 : style === 'chunky' ? 6 : style === 'aero' ? 3 : 5, parts = [];
    for (let i = 0; i < n; i++) parts.push(new THREE.BoxGeometry(0.03, r * (style === 'wire' ? 1.3 : 1.1), style === 'wire' ? 0.012 : 0.07).rotateX((i * Math.PI) / n));
    return merge(parts);
  });
  const arch = cached(`wa${r}`, () => new THREE.CircleGeometry(r * 1.2, 16, 0, Math.PI).rotateY(Math.PI / 2));
  const ww = cached(`ww${r}`, () => new THREE.TorusGeometry(r * 0.8, r * 0.08, 6, 20).rotateY(Math.PI / 2));
  for (const z of zs) for (const sx of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(sx * xOff, r, z);
    mesh(tire, M.tire, 0, 0, 0, w);
    const fm = style === 'chunky' ? M.metal : style === 'aero' ? m.clad : style === 'wire' ? M.chrome : M.chrome;
    mesh(face, fm, sx * (widthW / 2 - 0.01), 0, 0, w, false);
    mesh(spokes, style === 'aero' ? M.chrome : style === 'chunky' ? M.trim : M.chrome, sx * (widthW / 2 + 0.01), 0, 0, w, false);
    if (style === 'wire') mesh(ww, m.whitewall, sx * (widthW / 2 + 0.005), 0, 0, w, false);
    root.add(w); out.push(w);
    if (body) mesh(arch, m.arch, sx * (t.W / 2 + 0.006), r - 0.02, z, body, false);
  }
  return out;
}
function lightBar(body, mat, w, y, z, h = 0.04) { return mesh(box(w, h, 0.04), mat, 0, y, z, body, false); }
function mirrors(body, pm, W, y, z) { for (const sx of [-1, 1]) { const m = mesh(box(0.2, 0.11, 0.09), pm, sx * (W / 2 + 0.06), y, z, body); m.castShadow = false; } }

// ---------------------------------------------------------------- 电动皮卡: an angular stainless wedge
MODEL_EXT.evpickup = (color, M) => {
  const t = TYPES.evpickup, { L, W, H } = t, l = L / 2, m = mats();
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = color === 0xb4b8bc ? m.stainless : M.paint(color);
  const base = 0.5, noseY = 1.1, apexZ = -0.35, tailY = 1.3;
  const yF = (z) => noseY + ((l - 0.05 - z) / (l - 0.05 - apexZ)) * (H - noseY), yR = (z) => H - ((apexZ - z) / (apexZ + l)) * (H - tailY);
  mesh(profC('pk-body', [[-l, base], [l, base], [l, noseY - 0.04], [l - 0.05, noseY], [apexZ, H], [-l, tailY], [-l, base]], W, 0.03), pm, 0, 0, 0, body).receiveShadow = true;
  const z1 = 1.05, zr = -1.05;
  mesh(profC('pk-glass', [[z1, yF(z1) + 0.012], [apexZ, H + 0.012], [zr, yR(zr) + 0.012], [zr, yR(zr) - 0.05], [apexZ, H - 0.05], [z1, yF(z1) - 0.05]], W * 0.9, 0), M.glass, 0, 0, 0, body, false);
  mesh(profC('pk-side', [[z1, 1.24], [z1, yF(z1) - 0.07], [apexZ, H - 0.07], [zr, yR(zr) - 0.07], [zr, 1.24]], W + 0.02, 0), M.glass, 0, 0, 0, body, false);
  // tonneau cover over the bed, black lower cladding, angular flares
  mesh(profC('pk-bed', [[zr - 0.05, yR(zr - 0.05) + 0.01], [-l + 0.05, tailY + 0.01], [-l + 0.05, tailY - 0.02], [zr - 0.05, yR(zr - 0.05) - 0.02]], W * 0.92, 0), m.clad, 0, 0, 0, body, false);
  mesh(box(W + 0.02, 0.14, L * 0.62), m.clad, 0, base + 0.08, 0, body, false);
  const r = t.r, wz = [l - 1.0, -l + 1.05];
  const flare = cached('pk-flare', () => prof([[-1.3 * r, 0.62], [-0.85 * r, r + r * 1.08], [0.85 * r, r + r * 1.08], [1.3 * r, 0.62], [1.05 * r, 0.62], [0.68 * r, r + r * 0.95], [-0.68 * r, r + r * 0.95], [-1.05 * r, 0.62]], 0.08, 0));
  for (const z of wz) for (const sx of [-1, 1]) mesh(flare, m.clad, sx * (W / 2 + 0.02), 0, z, body, false);
  lightBar(body, M.head, W * 0.96, noseY - 0.05, l + 0.02, 0.035);
  lightBar(body, M.tail, W * 0.96, tailY - 0.06, -l - 0.02, 0.05);
  mirrors(body, m.clad, W, 1.3, z1 - 0.05);
  mesh(box(0.44, 0.13, 0.02), M.plate, 0, base + 0.25, -l - 0.02, body, false);
  const wh = wheels(root, body, M, t, wz, W / 2 - 0.14, 'aero', 0.32);
  return { root, body, wheels: wh, extra: {}, paint: pm };
};

// ---------------------------------------------------------------- 豪华电动SUV: smooth crossover with roof-hinged rear doors
MODEL_EXT.evsuv = (color, M) => {
  const t = TYPES.evsuv, { L, W, H } = t, l = L / 2;
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color), base = 0.38, belt = 1.0;
  mesh(profC('sv-low', [[-l, base], [l, base], [l, 0.8], [l - 0.18, 0.93], [l - 0.6, belt], [-l + 0.12, belt + 0.04], [-l, 0.9]], W, 0.07), pm, 0, 0, 0, body).receiveShadow = true;
  const wsTop = l - 1.5, rTop = -l + 0.6;
  mesh(profC('sv-cab', [[-l + 0.16, belt + 0.02], [l - 0.62, belt], [wsTop, H - 0.04], [rTop, H - 0.04]], W * 0.88, 0.05), M.glass, 0, 0, 0, body);
  mesh(box(W * 0.3, 0.05, wsTop - rTop), pm, 0, H - 0.03, (wsTop + rTop) / 2, body, false); // roof spine
  // A-pillars and the front door seam
  for (const sx of [-1, 1]) mesh(box(0.012, belt - base - 0.15, 0.012), M.trim, sx * (W / 2 + 0.004), (belt + base) / 2, 0.55, body, false);
  // falcon-wing doors: each hinges on the roof spine and swings up
  const doors = [], dz = -0.35, dl = 1.25;
  for (const sx of [-1, 1]) {
    const d = new THREE.Group(); d.position.set(sx * W * 0.15, H - 0.03, dz); body.add(d);
    mesh(box(W * 0.3, 0.05, dl), pm, sx * W * 0.15, 0, 0, d, false); // its half of the roof
    const gw = mesh(box(0.03, H - belt - 0.12, dl), M.glass, sx * (W * 0.41 - W * 0.15), -(H - belt) / 2 - 0.02, 0, d, false); gw.rotation.z = -sx * 0.32;
    mesh(box(0.03, belt - base - 0.2, dl), pm, sx * (W / 2 + 0.012 - W * 0.15), (belt + base) / 2 - H + 0.08, 0, d, false); // lower door skin
    mesh(box(0.012, belt - base - 0.15, 0.012), M.trim, sx * (W / 2 + 0.02 - W * 0.15), (belt + base) / 2 - H + 0.03, dl / 2, d, false);
    doors.push({ g: d, sx });
  }
  lightBar(body, M.head, W * 0.86, 0.86, l + 0.01, 0.035);
  lightBar(body, M.tail, W * 0.92, 0.95, -l - 0.01, 0.05);
  mirrors(body, pm, W, belt + 0.08, l - 0.75);
  mesh(box(0.44, 0.13, 0.02), M.plate, 0, base + 0.2, -l - 0.02, body, false);
  const wh = wheels(root, body, M, t, [l - 0.88, -l + 0.95], W / 2 - 0.12, 'aero', 0.28);
  return { root, body, wheels: wh, extra: { doors, open: 0 }, paint: pm };
};

// ---------------------------------------------------------------- 无人驾驶出租车: a tall pod with roof lidar and sensor pods
let taxiSignMat;
MODEL_EXT.robotaxi = (color, M) => {
  const t = TYPES.robotaxi, { L, W, H } = t, l = L / 2, m = mats();
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color), base = 0.32;
  mesh(profC('rt-low', [[-l, base], [l, base], [l, 0.9], [l - 0.25, 1.04], [-l + 0.12, 1.06], [-l, 0.94]], W, 0.1), pm, 0, 0, 0, body).receiveShadow = true;
  mesh(profC('rt-cab', [[-l + 0.14, 1.04], [l - 0.28, 1.02], [l - 0.95, H - 0.08], [-l + 0.38, H - 0.08]], W * 0.9, 0.08), M.glass, 0, 0, 0, body);
  mesh(box(W * 0.86, 0.07, L - 1.5), pm, 0, H - 0.07, -0.25, body);
  mesh(box(W + 0.02, 0.07, L * 0.82), m.teal, 0, 0.62, 0, body, false); // accent stripe
  // lidar: fixed base, spinning drum; small camera / radar pods on the roof corners and wings
  mesh(cyl(0.2, 0.24, 0.08, 16), m.lidar, 0, H + 0.0, -0.15, body);
  const drum = new THREE.Group(); drum.position.set(0, H + 0.14, -0.15); body.add(drum);
  mesh(cyl(0.15, 0.15, 0.18, 16), m.lidar, 0, 0, 0, drum);
  mesh(box(0.08, 0.06, 0.02), m.teal, 0, 0, 0.15, drum, false);
  for (const sx of [-1, 1]) {
    mesh(box(0.14, 0.1, 0.16), m.lidar, sx * (W * 0.42), H - 0.02, l - 0.95, body);
    mesh(box(0.14, 0.1, 0.16), m.lidar, sx * (W * 0.42), H - 0.02, -l + 0.45, body);
    mesh(box(0.1, 0.16, 0.12), m.lidar, sx * (W / 2 + 0.05), 1.08, l - 0.62, body); // fender-mounted sensors instead of mirrors
  }
  taxiSignMat ??= new THREE.MeshStandardMaterial({ color: 0x0a1a1a, emissive: 0x2af0e0, emissiveIntensity: 1.4 });
  mesh(box(W * 0.6, 0.06, 0.04), taxiSignMat, 0, H - 0.2, l - 0.98, body, false); // status light in the windscreen
  lightBar(body, M.head, W * 0.8, 0.85, l + 0.01, 0.04);
  lightBar(body, M.tail, W * 0.9, 0.92, -l - 0.01, 0.06);
  mesh(box(0.44, 0.13, 0.02), M.plate, 0, base + 0.2, -l - 0.02, body, false);
  const wh = wheels(root, body, M, t, [l - 0.78, -l + 0.78], W / 2 - 0.11, 'aero', 0.25);
  return { root, body, wheels: wh, extra: { drum }, paint: pm };
};

// ---------------------------------------------------------------- 越野车: boxy, upright glass, spare wheel, roof rack
MODEL_EXT.offroad = (color, M) => {
  const t = TYPES.offroad, { L, W, H } = t, l = L / 2, m = mats();
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color), base = 0.56, belt = 1.18;
  mesh(profC('or-low', [[-l, base], [l, base], [l, belt - 0.06], [l - 0.06, belt], [-l, belt]], W, 0.04), pm, 0, 0, 0, body).receiveShadow = true;
  const wsZ = l - 1.48;
  mesh(profC('or-cab', [[-l + 0.06, belt], [wsZ, belt], [wsZ - 0.14, H - 0.06], [-l + 0.06, H - 0.06]], W * 0.93, 0.03), M.glass, 0, 0, 0, body);
  mesh(box(W * 0.95, 0.07, wsZ + l - 0.2), pm, 0, H - 0.05, (wsZ - 0.14 - l + 0.06) / 2, body);
  // pillars break up the glass box
  for (const sx of [-1, 1]) for (const z of [wsZ - 0.07, -0.25, -l + 0.12]) mesh(box(0.05, H - belt - 0.08, 0.1), pm, sx * W * 0.465, (H + belt) / 2 - 0.04, z, body, false);
  // roof rack
  for (const sx of [-1, 1]) mesh(box(0.04, 0.04, L * 0.62), M.trim, sx * W * 0.4, H + 0.06, -0.35, body, false);
  for (let i = 0; i < 4; i++) mesh(box(W * 0.82, 0.03, 0.04), M.trim, 0, H + 0.06, -1.6 + i * 0.6, body, false);
  // chunky bumpers, flares, round headlamps in a slotted grille, spare wheel on the tailgate
  mesh(box(W + 0.06, 0.24, 0.22), m.clad, 0, base + 0.08, l + 0.06, body);
  mesh(box(W + 0.06, 0.24, 0.2), m.clad, 0, base + 0.08, -l - 0.05, body);
  mesh(box(W * 0.6, 0.36, 0.03), M.trim, 0, belt - 0.26, l + 0.02, body, false);
  for (let i = -3; i <= 3; i++) mesh(box(0.035, 0.32, 0.02), pm, i * 0.15, belt - 0.26, l + 0.035, body, false);
  const lampG = cached('or-lamp', () => new THREE.CylinderGeometry(0.11, 0.11, 0.06, 18).rotateX(Math.PI / 2));
  for (const sx of [-1, 1]) {
    mesh(lampG, M.chrome, sx * (W / 2 - 0.25), belt - 0.24, l + 0.02, body, false);
    mesh(cached('or-lampf', () => new THREE.CircleGeometry(0.085, 18)), M.head, sx * (W / 2 - 0.25), belt - 0.24, l + 0.056, body, false);
    mesh(box(0.1, 0.18, 0.04), M.tail, sx * (W / 2 - 0.12), belt - 0.25, -l - 0.01, body, false);
  }
  const r = t.r, wz = [l - 0.82, -l + 0.9];
  for (const z of wz) for (const sx of [-1, 1]) mesh(box(0.14, 0.08, r * 2.5), m.clad, sx * (W / 2 + 0.03), r + r * 1.02, z, body, false);
  const spare = new THREE.Group(); spare.position.set(0, 1.02, -l - 0.2); body.add(spare);
  mesh(cached('or-spare', () => new THREE.CylinderGeometry(r * 0.95, r * 0.95, 0.26, 18).rotateX(Math.PI / 2)), M.tire, 0, 0, 0, spare);
  mesh(cached('or-spareh', () => new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.28, 10).rotateX(Math.PI / 2)), M.metal, 0, 0, 0, spare, false);
  mirrors(body, M.trim, W, belt + 0.12, wsZ - 0.1);
  mesh(box(0.44, 0.13, 0.02), M.plate, 0, base + 0.24, -l - 0.16, body, false);
  const wh = wheels(root, body, M, t, wz, W / 2 - 0.1, 'chunky', 0.34);
  return { root, body, wheels: wh, extra: {}, paint: pm };
};

// ---------------------------------------------------------------- 复古老爷车: 1930s sedan, separate fenders and running boards
MODEL_EXT.vintage = (color, M) => {
  const t = TYPES.vintage, { L, H } = t, l = L / 2, m = mats(), r = t.r;
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color), bw = 1.32;
  // narrow body: long hood, upright cabin, sloping tail
  mesh(profC('vt-low', [[-l + 0.3, 0.5], [l - 0.3, 0.5], [l - 0.3, 1.04], [l - 1.7, 1.12], [-l + 0.55, 1.12], [-l + 0.25, 0.92]], bw, 0.06), pm, 0, 0, 0, body).receiveShadow = true;
  mesh(profC('vt-cab', [[-l + 0.5, 1.1], [l - 1.72, 1.1], [l - 1.84, H - 0.04], [-l + 0.82, H - 0.04]], bw - 0.02, 0.05), pm, 0, 0, 0, body);
  // windows: windscreen and two side lights each side
  mesh(box(bw * 0.84, 0.42, 0.03), M.glass, 0, 1.4, l - 1.79, body, false).rotation.x = -0.08;
  for (const sx of [-1, 1]) for (const [z, len] of [[0.25, 0.85], [-0.72, 0.8]]) mesh(box(0.03, 0.4, len), M.glass, sx * (bw / 2 + 0.002), 1.4, z, body, false);
  // tall chrome grille, round headlamps on a bar, bumpers, a spare wheel on the tail
  mesh(box(0.52, 0.56, 0.08), M.chrome, 0, 0.8, l - 0.27, body);
  for (let i = -3; i <= 3; i++) mesh(box(0.025, 0.48, 0.02), M.trim, i * 0.06, 0.8, l - 0.225, body, false);
  mesh(box(1.0, 0.04, 0.04), M.chrome, 0, 0.82, l - 0.12, body, false);
  for (const sx of [-1, 1]) {
    mesh(ball(0.13, 1, 1, 0.9), M.chrome, sx * 0.52, 0.9, l - 0.08, body);
    mesh(cached('vt-lens', () => new THREE.CircleGeometry(0.11, 18)), M.head, sx * 0.52, 0.9, l + 0.04, body, false);
    mesh(ball(0.05), M.tail, sx * 0.62, 0.62, -l + 0.08, body, false);
  }
  mesh(box(1.72, 0.08, 0.1), M.chrome, 0, 0.42, l + 0.02, body);
  mesh(box(1.72, 0.08, 0.1), M.chrome, 0, 0.42, -l - 0.02, body);
  const spare = new THREE.Group(); spare.position.set(0, 0.85, -l + 0.12); spare.rotation.x = 0.2; body.add(spare);
  mesh(cached('vt-spare', () => new THREE.CylinderGeometry(r, r, 0.16, 18).rotateX(Math.PI / 2)), pm, 0, 0, 0, spare);
  // fenders: arcs over each wheel, joined by running boards
  const wz = [l - 0.75, -l + 0.85];
  const fender = cached('vt-fender', () => {
    const pts = [], ro = r + 0.16, ri = r + 0.04, N = 10;
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 0.95 + 0.06; pts.push([Math.cos(a) * ro, r + Math.sin(a) * ro]); }
    pts.push([-ro - 0.25, 0.52]); pts.push([-ri - 0.2, 0.52]);
    for (let i = N; i >= 0; i--) { const a = (i / N) * Math.PI * 0.95 + 0.06; pts.push([Math.cos(a) * ri, r + Math.sin(a) * ri]); }
    return prof(pts, 0.32, 0.03);
  });
  for (const sx of [-1, 1]) {
    const f1 = mesh(fender, pm, sx * 0.79, 0, wz[0], body); f1.receiveShadow = true;
    const f2 = mesh(fender, pm, sx * 0.79, 0, wz[1], body); f2.scale.z = -1; // rear fender trails forward
    mesh(box(0.34, 0.05, wz[0] - wz[1] - (r + 0.36) * 2 + 0.2), M.trim, sx * 0.79, 0.5, (wz[0] + wz[1]) / 2, body, false);
  }
  mesh(box(0.44, 0.13, 0.02), M.plate, 0, 0.62, -l + 0.06, body, false);
  const wh = wheels(root, null, M, t, wz, 0.79, 'wire', 0.16);
  return { root, body, wheels: wh, extra: {}, paint: pm };
};

// ---------------------------------------------------------------- 敞篷跑车: open two-seater, long hood, roll hoops
MODEL_EXT.roadster = (color, M) => {
  const t = TYPES.roadster, { L, W } = t, l = L / 2, m = mats();
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color), base = 0.28;
  mesh(profC('rd-low', [[-l, base], [l, base], [l, 0.5], [l - 0.3, 0.66], [l - 1.55, 0.8], [-l + 0.95, 0.84], [-l + 0.2, 0.82], [-l, 0.64]], W, 0.08), pm, 0, 0, 0, body).receiveShadow = true;
  // the open cockpit: dark tub, two seats, a wheel
  mesh(box(W * 0.74, 0.03, 1.25), m.interior, 0, 0.83, -0.35, body, false);
  for (const sx of [-1, 1]) {
    mesh(box(0.46, 0.12, 0.5), m.leather, sx * 0.38, 0.86, -0.4, body);
    const back = mesh(box(0.46, 0.5, 0.1), m.leather, sx * 0.38, 1.08, -0.72, body); back.rotation.x = -0.2;
    mesh(ball(0.2, 1, 0.9, 1.6), pm, sx * 0.38, 0.86, -1.15, body); // headrest fairings
    tube([sx * 0.2, 0.84, -0.88], [sx * 0.2, 1.26, -0.86], 0.022, M.chrome, body);
    tube([sx * 0.56, 0.84, -0.88], [sx * 0.56, 1.26, -0.86], 0.022, M.chrome, body);
    tube([sx * 0.2, 1.26, -0.86], [sx * 0.56, 1.26, -0.86], 0.022, M.chrome, body);
  }
  const sw = mesh(cached('rd-wheel', () => new THREE.TorusGeometry(0.16, 0.02, 6, 18)), M.trim, 0.38, 1.0, 0.0, body, false); sw.rotation.x = -0.4;
  // raked windscreen with a chrome frame
  const ws = new THREE.Group(); ws.position.set(0, 0.84, 0.32); ws.rotation.x = -0.55; body.add(ws);
  mesh(box(W * 0.8, 0.38, 0.02), M.glass, 0, 0.19, 0, ws, false);
  mesh(box(W * 0.82, 0.03, 0.03), M.chrome, 0, 0.38, 0, ws, false);
  for (const sx of [-1, 1]) mesh(box(0.03, 0.4, 0.03), M.chrome, sx * W * 0.41, 0.19, 0, ws, false);
  // slim swept headlamps, round tails, side vents
  for (const sx of [-1, 1]) {
    const h = mesh(box(0.38, 0.06, 0.18), M.head, sx * (W / 2 - 0.3), 0.6, l - 0.2, body, false); h.rotation.x = 0.35; h.rotation.y = sx * 0.2;
    mesh(cached('rd-tail', () => new THREE.CylinderGeometry(0.07, 0.07, 0.04, 14).rotateX(Math.PI / 2)), M.tail, sx * (W / 2 - 0.3), 0.62, -l - 0.01, body, false);
    for (let i = 0; i < 3; i++) mesh(box(0.02, 0.03, 0.3), M.trim, sx * (W / 2 + 0.005), 0.6 - i * 0.06, l - 1.3, body, false);
  }
  mesh(box(W * 0.4, 0.1, 0.03), M.trim, 0, 0.42, l + 0.01, body, false);
  mirrors(body, pm, W - 0.1, 0.9, 0.25);
  mesh(box(0.44, 0.13, 0.02), M.plate, 0, base + 0.15, -l - 0.02, body, false);
  const wh = wheels(root, body, M, t, [l - 0.78, -l + 0.82], W / 2 - 0.12, 'sport', 0.27);
  return { root, body, wheels: wh, extra: {}, paint: pm };
};

// ---------------------------------------------------------------- 电动摩托: battery block instead of an engine, belt drive, LED ring lamp
MODEL_EXT.ebike = (color, M) => {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color), m = mats();
  const tor = cached('eb-wheel', () => new THREE.TorusGeometry(0.26, 0.075, 8, 22).rotateY(Math.PI / 2));
  const disc = cached('eb-disc', () => new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20).rotateZ(Math.PI / 2));
  const mkWheel = (hub) => { const w = new THREE.Group(); mesh(tor, M.tire, 0, 0, 0, w); mesh(disc, hub ? M.chrome : m.clad, 0, 0, 0, w, false); mesh(box(0.06, 0.04, 0.3), m.teal, 0.03, 0, 0, w, false); return w; };
  const rear = mkWheel(true); rear.position.set(0, 0.33, -0.7); root.add(rear);
  const fork = new THREE.Group(); fork.position.set(0, 0.98, 0.52); fork.rotation.x = -Math.atan2(0.22, 0.655); root.add(fork);
  const steer = new THREE.Group(); fork.add(steer);
  const fl = Math.hypot(0.22, 0.655);
  const front = mkWheel(false); front.position.set(0, -fl, 0); steer.add(front);
  for (const sx of [-1, 1]) tube([sx * 0.085, 0.05, 0], [sx * 0.085, -fl, 0], 0.03, M.trim, steer);
  tube([-0.34, 0.12, -0.08], [0.34, 0.12, -0.08], 0.017, M.trim, steer);
  for (const sx of [-1, 1]) tube([sx * 0.28, 0.12, -0.08], [sx * 0.37, 0.12, -0.08], 0.024, M.seat, steer);
  mesh(cached('eb-ring', () => new THREE.TorusGeometry(0.08, 0.016, 6, 20)), M.head, 0, -0.06, 0.16, steer, false);
  mesh(ball(0.1, 1, 1, 0.8), pm, 0, -0.06, 0.1, steer);
  mesh(cached('eb-lens', () => new THREE.CircleGeometry(0.065, 16)), M.glass, 0, -0.06, 0.165, steer, false);
  // the battery block and a sculpted shell over it
  mesh(box(0.3, 0.36, 0.78), M.metal, 0, 0.56, 0.02, body);
  for (let i = 0; i < 4; i++) mesh(box(0.32, 0.02, 0.7), m.clad, 0, 0.42 + i * 0.08, 0.02, body, false); // cooling fins
  mesh(ball(0.22, 0.9, 0.62, 1.6), pm, 0, 0.88, 0.18, body);
  mesh(box(0.27, 0.09, 0.55), M.seat, 0, 0.86, -0.28, body);
  mesh(ball(0.13, 1, 0.6, 1.6), pm, 0, 0.88, -0.66, body);
  mesh(box(0.2, 0.03, 0.03), M.tail, 0, 0.88, -0.88, body, false);
  mesh(box(0.2, 0.1, 0.015), M.plate, 0, 0.66, -0.88, body, false);
  tube([0, 0.95, 0.5], [0, 0.6, -0.25], 0.035, M.trim, body);
  tube([0.1, 0.48, -0.15], [0.1, 0.33, -0.7], 0.035, M.metal, body); // single-sided swingarm
  mesh(box(0.03, 0.06, 0.6), m.teal, -0.09, 0.4, -0.42, body, false); // drive belt
  mesh(cyl(0.12, 0.12, 0.1, 16), M.metal, 0, 0.42, -0.05, body).rotation.z = Math.PI / 2; // motor
  tube([0, 0.82, -0.34], [0, 0.46, -0.5], 0.022, M.chrome, body);
  for (const sx of [-1, 1]) mesh(box(0.1, 0.03, 0.05), M.trim, sx * 0.19, 0.4, -0.14, body, false);
  const seat = new THREE.Group(); seat.position.set(0, 0.905, -0.22); root.add(seat);
  return { root, body, wheels: [front, rear], extra: { steer }, paint: pm, seat };
};

// ---------------------------------------------------------------- 电动垂直起降飞行器: a pod with a high wing, booms and six small rotors
MODEL_EXT.evtol = (color, M) => {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color), m = mats();
  mesh(ball(1, 1.05, 0.85, 2.3), pm, 0, 1.3, 0.3, body);
  mesh(cached('ev-can', () => new THREE.SphereGeometry(1.015, 20, 12, Math.PI / 2 - 1.0, 2.0, 0.35, 1.05).scale(1.05, 0.85, 2.3)), M.glass, 0, 1.3, 0.3, body, false);
  tube([0, 1.5, -1.5], [0, 1.85, -3.7], 0.55, pm, body, 0.16);
  for (const sx of [-1, 1]) { const f = mesh(box(0.06, 1.0, 0.6), pm, sx * 0.32, 2.25, -3.55, body); f.rotation.z = sx * 0.6; f.rotation.x = 0.35; }
  mesh(box(9.2, 0.1, 0.85), pm, 0, 2.25, 0.25, body); // wing
  mesh(box(0.9, 0.3, 1.4), pm, 0, 2.08, 0.25, body); // pylon
  const blade = cached('ev-blade', () => merge([new THREE.BoxGeometry(2.0, 0.03, 0.16), new THREE.BoxGeometry(0.16, 0.03, 2.0)]));
  const discG = cached('ev-disc', () => new THREE.CircleGeometry(1.05, 28).rotateX(-Math.PI / 2));
  const rotors = [], hubs = [[-2.4, 2.75], [2.4, 2.75], [-2.4, -2.15], [2.4, -2.15], [-4.5, 0.25], [4.5, 0.25]];
  let disc0 = null;
  for (const sx of [-1, 1]) mesh(box(0.18, 0.18, 5.3), pm, sx * 2.4, 2.22, 0.3, body);
  hubs.forEach(([x, z], i) => {
    mesh(cyl(0.12, 0.14, 0.32, 10), M.metal, x, 2.42, z, body);
    const g = new THREE.Group(); g.position.set(x, 2.6, z); root.add(g);
    mesh(blade, m.rotorBlade, 0, 0, 0, g); mesh(cyl(0.1, 0.1, 0.08, 8), M.metal, 0, 0, 0, g, false);
    const d = mesh(discG, m.disc, 0, 0.01, 0, g, false); disc0 ??= d;
    rotors.push({ g, dir: i % 2 ? 1 : -1 });
  });
  // landing gear, nav lights, beacon
  for (const sx of [-1, 1]) {
    tube([sx * 0.9, 0.06, -0.9], [sx * 0.9, 0.06, 1.6], 0.05, M.metal, body);
    tube([sx * 0.9, 0.06, 1.0], [sx * 0.6, 0.62, 0.95], 0.04, M.metal, body);
    tube([sx * 0.9, 0.06, -0.5], [sx * 0.6, 0.62, -0.45], 0.04, M.metal, body);
    mesh(ball(0.07), sx > 0 ? m.navG : m.navR, sx * 4.6, 2.25, 0.25, body, false);
  }
  mesh(box(1.4, 0.04, 0.04), m.teal, 0, 0.82, 1.6, body, false);
  mesh(ball(0.07), m.beacon, 0, 2.42, 0.25, body, false);
  const dummy = new THREE.Group(), tail = new THREE.Group(); root.add(dummy, tail);
  return { root, body, wheels: [], extra: { rotor: dummy, tail, bladeMat: m.rotorBlade, disc: disc0, beaconMat: m.beacon, rotors }, paint: pm };
};

// ---------------------------------------------------------------- 水翼快艇: the runabout hull on struts and foils
MODEL_EXT.foilboat = (color, M) => {
  const md = boatModel(color, M), m = mats(), b = md.body;
  const foils = new THREE.Group(); b.add(foils);
  for (const sx of [-1, 1]) { mesh(box(0.06, 1.1, 0.24), m.foil, sx * 0.75, -0.55, 1.7, foils); }
  mesh(box(2.2, 0.05, 0.42), m.foil, 0, -1.1, 1.7, foils);
  mesh(box(0.07, 1.25, 0.3), m.foil, 0, -0.7, -2.7, foils);
  mesh(box(1.6, 0.05, 0.36), m.foil, 0, -1.3, -2.7, foils);
  mesh(box(2.0, 0.04, 0.06), m.teal, 0, 0.9, 0.95, b, false); // light strip along the foredeck
  md.extra.foils = foils;
  return md;
};

// ---------------------------------------------------------------- 摩托艇: a sit-down jet-ski with handlebar and steerable nozzle
MODEL_EXT.jetski = (color, M) => {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pm = M.paint(color), m = mats();
  mesh(profC('js-hull', [[-1.6, -0.22], [0.9, -0.3], [1.6, 0.05], [1.5, 0.28], [-1.55, 0.3], [-1.6, 0.1]], 1.15, 0.12), m.hullW, 0, 0, 0, body);
  mesh(profC('js-deck', [[-1.5, 0.28], [1.45, 0.28], [1.2, 0.5], [0.55, 0.62], [-0.2, 0.52], [-1.45, 0.45]], 1.0, 0.1), pm, 0, 0, 0, body);
  mesh(box(0.42, 0.14, 1.05), M.seat, 0, 0.62, -0.62, body);
  const bar = new THREE.Group(); bar.position.set(0, 0.78, 0.35); body.add(bar);
  tube([0, -0.1, 0], [0, 0.12, -0.05], 0.04, M.trim, bar);
  tube([-0.32, 0.14, -0.06], [0.32, 0.14, -0.06], 0.02, M.trim, bar);
  for (const sx of [-1, 1]) tube([sx * 0.26, 0.14, -0.06], [sx * 0.35, 0.14, -0.06], 0.028, M.seat, bar);
  mesh(box(0.5, 0.05, 0.2), M.glass, 0, 0.66, 0.72, body, false).rotation.x = -0.5;
  mesh(box(0.3, 0.04, 0.03), M.head, 0, 0.5, 1.37, body, false);
  for (const sx of [-1, 1]) mesh(box(0.22, 0.03, 0.9), M.trim, sx * 0.36, 0.33, -0.55, body, false); // footwells
  const motor = new THREE.Group(); motor.position.set(0, 0.02, -1.62); root.add(motor);
  mesh(cyl(0.09, 0.11, 0.25, 12), M.metal, 0, 0, -0.06, motor).rotation.x = Math.PI / 2;
  const seat = new THREE.Group(); seat.position.set(0, 0.7, -0.55); root.add(seat);
  return { root, body, wheels: [], extra: { motor, bar }, paint: pm, seat };
};

// ---------------------------------------------------------------- per-type animation after the stock sync
const POST = {
  robotaxi(v, dt) { v.model.extra.drum.rotation.y += dt * 14; },
  evsuv(v, dt) {
    // the falcon-wing doors lift when you walk up to a parked one
    const e = v.model.extra, P = G.player; if (!P) return;
    const want = !v.dead && !v.driver && v.speed < 0.5 && !P.vehicle && Math.hypot(P.pos.x - v.pos.x, P.pos.z - v.pos.z) < 4.5 ? 1 : 0;
    if (e.open === want) return;
    e.open += clamp(want - e.open, -dt * 1.2, dt * 1.2);
    const a = e.open * e.open * (3 - 2 * e.open) * 1.25;
    for (const d of e.doors) d.g.rotation.z = d.sx * a;
  },
  evtol(v, dt) {
    const e = v.model.extra, s = dt * 34 * v.rotor;
    for (const r of e.rotors) r.g.rotation.y += r.dir * s;
  },
  foilboat(v, dt) {
    // climbs out of the water on its foils above ~35 km/h and the bow levels off
    const want = v.sinking || v.dead ? 0 : clamp((v.speed - 9) / 9, 0, 1);
    v.foil = (v.foil || 0) + (want - (v.foil || 0)) * Math.min(1, dt * 1.6);
    const m = v.mesh; m.position.y += v.foil * 0.9; m.rotation.x *= 1 - v.foil * 0.8;
  },
  jetski(v, dt) {
    v.model.extra.bar.rotation.y = v.steer * 0.7;
    if (v.rider) animateHuman(v.rider.h, 0, dt, false, 'ride');
    v.mesh.rotation.z *= 1.6; // carves into the turn
  },
  ebike() {},
};
for (const k in POST) TYPES[k].postSync = POST[k];
const _sync = Vehicle.prototype.sync;
Vehicle.prototype.sync = function () { _sync.call(this); if (this.t.postSync) this.t.postSync(this, G.dt || 1 / 60); };

// ================================================================ weapons
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _n = { nx: 0, ny: 1, nz: 0 };
const CYAN = [0.45, 1, 1], BLUE = [0.6, 0.8, 1], RED = [1, 0.15, 0.1];
const people = (shooter) => { const out = []; for (const p of G.peds) if (p !== shooter && !p.dead && !p.vehicle) out.push(p); if (shooter !== G.player && !G.player.dead && !G.player.vehicle) out.push(G.player); return out; };
function muzzleOf(c) { return c.pos.clone().add(_w.set(Math.sin(c.heading) * 0.55, 1.45, Math.cos(c.heading) * 0.55)); }
function hitFeedback(byPlayer, wasAlive, c) { if (!byPlayer) return; G.hitMarker = 0.15; sfx('hitmark', 0.5); if (wasAlive && c.dead) { G.killMarker = 0.45; sfx('kill', 0.6); } }
// closest character along a ray (legs / chest / head spheres) within maxD
function rayChar(o, d, maxD, list) {
  let best = maxD, hit = null;
  for (const c of list) for (const hy of [0.45, 1.05, 1.5]) {
    _v.set(c.pos.x, c.pos.y + hy, c.pos.z).sub(o);
    const t = _v.dot(d); if (t < 0 || t > best) continue;
    const r = hy > 1.4 ? 0.24 : 0.36;
    if (_v.lengthSq() - t * t < r * r) { best = t; hit = c; }
  }
  return { c: hit, t: best };
}

// beams (railgun bolt, taser wires): a small pool of additive cylinders that fade out
const beams = [];
function beamPool() {
  if (beams.length) return;
  const g = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0);
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x66f6ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.visible = false; m.frustumCulled = false; G.scene.add(m); beams.push({ m, t: 0, max: 1, r: 0.05 });
  }
}
function beam(a, b, color, r, life) {
  beamPool();
  const B = beams.reduce((p, q) => (q.t < p.t ? q : p), beams[0]);
  _d.subVectors(b, a); const len = _d.length(); if (len < 0.01) return;
  B.m.position.copy(a); B.m.quaternion.setFromUnitVectors(_up, _d.normalize()); B.m.scale.set(r, len, r);
  B.m.material.color.setHex(color); B.m.material.opacity = 1; B.m.visible = true; B.t = life; B.max = life; B.r = r;
}
function updateBeams(dt) {
  for (const B of beams) {
    if (B.t <= 0) continue;
    B.t -= dt; const k = Math.max(0, B.t / B.max);
    B.m.material.opacity = k; B.m.scale.x = B.m.scale.z = B.r * (0.4 + k * 0.6);
    if (B.t <= 0) B.m.visible = false;
  }
}

// ---------------------------------------------------------------- 电磁步枪: charges for half a second, then a bolt that goes through everyone in line
const charges = [];
function railShoot(shooter, o, dir) {
  charges.push({ s: shooter, t: 0.45, dir: dir.clone(), w: shooter.weapon });
  if (shooter === G.player) sfxTone(180, 0.5, 0.07, 'sawtooth', 1500); else sfxTone(180, 0.5, 0.03, 'sawtooth', 1500);
}
function railFire(s, dir) {
  const o = muzzleOf(s), w = WEAPONS.railgun, byPlayer = s === G.player;
  const wall = raycastWorld(o, dir, w.range, _n), end = o.clone().addScaledVector(dir, wall);
  for (const c of people(s)) {
    let hit = false;
    for (const hy of [0.6, 1.1, 1.5]) {
      _v.set(c.pos.x, c.pos.y + hy, c.pos.z).sub(o);
      const t = _v.dot(dir); if (t > 0 && t < wall && _v.lengthSq() - t * t < 0.42 * 0.42) { hit = true; break; }
    }
    if (!hit) continue;
    const alive = !c.dead; c.damage(w.dmg * (byPlayer || c !== G.player ? 1 : 0.4), s, dir); c.vel.addScaledVector(dir, 6);
    hitFeedback(byPlayer, alive, c);
  }
  for (const v of G.vehicles) {
    if (v === s.vehicle || v.dead) continue;
    _v.copy(v.pos).sub(o); _v.y += 0.8;
    const t = _v.dot(dir), r = Math.max(v.t.W, v.t.L) * 0.42;
    if (t > 0 && t < wall + 1 && _v.lengthSq() - t * t < r * r) { v.damage(260, s); if (byPlayer) { v.lastAttacker = G.player; G.hitMarker = 0.1; } G.fx.sparks(o.clone().addScaledVector(dir, t)); }
  }
  beam(o, end, 0x66f6ff, 0.07, 0.35); beam(o, end, 0xffffff, 0.025, 0.2);
  const n = Math.min(40, Math.floor(wall / 1.5));
  for (let i = 1; i <= n; i++) { const p = o.clone().addScaledVector(dir, (i / n) * wall); G.fx.emit(p, { x: (Math.random() - 0.5) * 0.6, y: Math.random() * 0.5, z: (Math.random() - 0.5) * 0.6 }, CYAN, 0.7, 0.18, 0.5 + Math.random() * 0.4, { drag: 1.5 }); }
  if (wall < w.range) { G.fx.impact(end, _n); for (let i = 0; i < 14; i++) G.fx.emit(end, { x: (Math.random() - 0.5) * 9, y: Math.random() * 6, z: (Math.random() - 0.5) * 9 }, CYAN, 1, 0.12, 0.4, { grav: 10 }); }
  G.fx.flash(o, 14, 0x55eeff, 0.12);
  sfx('sniper', byPlayer ? 0.9 : 0.6, byPlayer ? null : o); sfxTone(2400, 0.25, byPlayer ? 0.09 : 0.03, 'square', -2000);
  if (byPlayer) { G.noise = 1; G.recoil = (G.recoil || 0) + w.kick; G.shake = Math.max(G.shake || 0, 0.35); }
}
function updateCharges(dt) {
  for (let i = charges.length - 1; i >= 0; i--) {
    const c = charges[i], s = c.s;
    if (s.dead || s.weapon !== c.w || (s === G.player && s.vehicle)) { charges.splice(i, 1); continue; }
    c.t -= dt;
    const o = muzzleOf(s);
    for (let k = 0; k < 3; k++) { const dx = (Math.random() - 0.5) * 0.5, dy = (Math.random() - 0.5) * 0.5, dz = (Math.random() - 0.5) * 0.5; G.fx.emit({ x: o.x + dx, y: o.y + dy, z: o.z + dz }, { x: -dx * 3, y: -dy * 3, z: -dz * 3 }, CYAN, 0.9, 0.08, 0.15, { drag: 0 }); } // sparks drawn into the coils
    if (c.t > 0) continue;
    charges.splice(i, 1);
    railFire(s, s === G.player ? G.player.aimDir() : c.dir);
  }
}

// ---------------------------------------------------------------- 智能手枪: rounds bend toward the target nearest the crosshair
function smartTarget(o, dir, maxAng = 0.1) {
  let best = null, ba = maxAng;
  for (const c of people(G.player)) {
    if (c.god || (c.role === 'mission' && !c.missionEnemy)) continue;
    _v.set(c.pos.x, c.pos.y + 1.15, c.pos.z).sub(o);
    const d = _v.length(); if (d > 70 || d < 1) continue;
    const a = Math.acos(clamp(_v.dot(dir) / d, -1, 1));
    if (a < ba && raycastWorld(o, _v.normalize(), d) >= d - 0.3) { ba = a; best = c; }
  }
  return best;
}
function smartShoot(shooter, o, dir, stock) {
  const w = WEAPONS.smartpistol, d = dir.clone();
  if (shooter === G.player) {
    const c = smartTarget(o, dir);
    if (c) { _v.set(c.pos.x, c.pos.y + 1.15, c.pos.z).sub(o).normalize(); d.lerp(_v, 0.8); }
  }
  const sp = w.spread * (shooter === G.player ? 1 : 1.5);
  d.x += (Math.random() - 0.5) * sp * 2; d.y += (Math.random() - 0.5) * sp * 2; d.z += (Math.random() - 0.5) * sp * 2;
  stock(shooter, o, d.normalize(), w);
}

// ---------------------------------------------------------------- 榴弹发射器: an arcing grenade that bursts on contact
const nades = [];
let nadeGeo, nadeMat;
function nadeShoot(shooter, o, dir) {
  nadeGeo ??= new THREE.SphereGeometry(0.07, 8, 6).scale(1, 1, 1.6); nadeMat ??= new THREE.MeshStandardMaterial({ color: 0x3b4030, roughness: 0.6 });
  let n = nades.find((x) => !x.live);
  if (!n) { if (nades.length >= 10) n = nades[0]; else { n = { m: new THREE.Mesh(nadeGeo, nadeMat), p: new THREE.Vector3(), v: new THREE.Vector3() }; G.scene.add(n.m); nades.push(n); } }
  n.live = true; n.s = shooter; n.t = 4; n.p.copy(o); n.v.copy(dir).multiplyScalar(34); n.v.y += 2.5; n.m.visible = true; n.m.position.copy(o);
  sfx('shotgun', shooter === G.player ? 0.45 : 0.3, shooter === G.player ? null : o); sfxTone(90, 0.15, 0.12, 'sine', -40);
}
function burst(n) {
  n.live = false; n.m.visible = false;
  const p = n.p;
  if (Math.abs(p.x) < RIVER && p.y < WATER_Y + 0.4) { // into the river: a plume of water, no blast
    sfx('splash', 1, p);
    for (let i = 0; i < 30; i++) G.fx.emit({ x: p.x, y: WATER_Y + 0.2, z: p.z }, { x: (Math.random() - 0.5) * 4, y: 6 + Math.random() * 6, z: (Math.random() - 0.5) * 4 }, [0.9, 0.95, 1], 0.8, 0.35, 1.2, { grav: 14, drag: 0.4 });
    return;
  }
  G.fx.explosion(p.clone(), 0.6);
  G.onExplosion?.(p, 7.5, { lastAttacker: n.s === G.player ? G.player : null });
  if (n.s === G.player) G.noise = 1;
}
function updateNades(dt) {
  for (const n of nades) {
    if (!n.live) continue;
    const steps = 3, h = dt / steps;
    for (let k = 0; k < steps && n.live; k++) {
      n.t -= h; n.v.y -= 9.8 * h;
      const sp = n.v.length(), step = sp * h;
      _d.copy(n.v).divideScalar(sp || 1);
      const wall = raycastWorld(n.p, _d, step + 0.1);
      const hc = rayChar(n.p, _d, step + 0.2, people(n.t > 3.9 ? n.s : null));
      let hitV = false;
      for (const v of G.vehicles) { if (v === n.s.vehicle || v.dead) continue; const dx = n.p.x - v.pos.x, dz = n.p.z - v.pos.z; if (dx * dx + dz * dz < (v.t.W * 0.6) ** 2 + 0.5 && n.p.y < v.pos.y + v.t.H && n.p.y > v.pos.y) { hitV = true; break; } }
      n.p.addScaledVector(_d, Math.min(step, wall, hc.t));
      if (hc.c || hitV || wall <= step || n.p.y <= groundY(n.p.x, n.p.z) + 0.05 || n.t <= 0) { burst(n); break; }
    }
    if (!n.live) continue;
    n.m.position.copy(n.p); n.m.lookAt(_v.copy(n.p).add(n.v));
    if (Math.random() < 0.7) G.fx.emit(n.p, { x: 0, y: 0.3, z: 0 }, [0.7, 0.7, 0.7], 0.35, 0.18, 0.6, { grow: 0.6, drag: 1 });
  }
}

// ---------------------------------------------------------------- 电击枪: two wires, a stun of a few seconds, nobody gets hurt
function taserShoot(shooter, o, dir) {
  const w = WEAPONS.taser, wall = raycastWorld(o, dir, w.range);
  const { c, t } = rayChar(o, dir, wall, people(shooter));
  const end = o.clone().addScaledVector(dir, Math.min(t, wall));
  const side = _w.set(-dir.z, 0, dir.x).normalize().multiplyScalar(0.05);
  beam(o.clone().add(side), end.clone().add(side).setY(end.y + 0.12), 0xd8ecff, 0.006, 0.6);
  beam(o.clone().sub(side), end.clone().sub(side).setY(end.y - 0.12), 0xd8ecff, 0.006, 0.6);
  sfxNoise(0.35, 3200, 2, shooter === G.player ? 0.35 : 0.15, 'bandpass'); sfxTone(70, 0.4, 0.05, 'square');
  if (!c) return;
  if (c === G.player) { c.damage(4, shooter, dir); G.shake = Math.max(G.shake || 0, 0.5); return; }
  c.stunT = 4.5; c.stunMax = 4.5; c.stagT = Math.max(c.stagT || 0, 0.1);
  c.vel.set(dir.x * 1.5, 0, dir.z * 1.5);
  c.onDamage?.(0, shooter); // they react (flee, call the police or come for you) once they are back on their feet
  if (shooter === G.player) { G.hitMarker = 0.15; sfx('hitmark', 0.5); }
  for (let i = 0; i < 16; i++) G.fx.emit({ x: c.pos.x, y: c.pos.y + 1.1, z: c.pos.z }, { x: (Math.random() - 0.5) * 6, y: Math.random() * 4, z: (Math.random() - 0.5) * 6 }, BLUE, 1, 0.09, 0.3, { grav: 8 });
}
function updateStunned(dt) {
  const f = G.player.pos;
  for (const p of G.peds) {
    if (!(p.stunT > 0)) continue;
    if (p.dead) { p.stunT = 0; continue; }
    p.stunT -= dt;
    p.stagT = Math.max(p.stagT || 0, 0.06); p.cool = Math.max(p.cool, 0.3); p.aiming = false;
    if (!p.mesh.visible || Math.abs(p.pos.x - f.x) > 90 || Math.abs(p.pos.z - f.z) > 90) continue;
    // on the ground, twitching while the current runs, then getting up over the last half second
    const h = p.h, k = clamp(p.stunT / 0.5, 0, 1), el = p.stunMax - p.stunT;
    h.body.rotation.x = -1.45 * k; h.body.position.y = 0.95 - 0.75 * k;
    h.body.rotation.z = el < 1.6 ? Math.sin(G.time * 60) * 0.06 : 0;
    h.aL.sh.rotation.x = h.aR.sh.rotation.x = -0.5 * k; h.lL.kn.rotation.x = h.lR.kn.rotation.x = 0.5 * k;
    if (el < 1.6 && Math.random() < 0.5) G.fx.emit({ x: p.pos.x + (Math.random() - 0.5) * 0.6, y: p.pos.y + 0.3, z: p.pos.z + (Math.random() - 0.5) * 0.6 }, { x: 0, y: 1, z: 0 }, BLUE, 1, 0.06, 0.15);
  }
}

const isPlayerGun = (w) => G.player && G.player.weapon === w;
Object.assign(WEAPONS, {
  railgun: { name: '电磁步枪', dmg: 130, rate: 1.4, range: 420, spread: 0, mag: 4, reload: 2.6, kick: 0.09, ammoPrice: 420, shoot: railShoot },
  smartpistol: { name: '智能手枪', dmg: 24, rate: 0.22, range: 110, spread: 0.012, mag: 15, reload: 1.1, sfx: 'pistol', kick: 0.028, ammoPrice: 90, shoot: smartShoot },
  launcher: { name: '榴弹发射器', dmg: 0, rate: 0.95, range: 160, spread: 0, mag: 6, reload: 3, kick: 0.12, ammoPrice: 520, shoot: nadeShoot },
  taser: { name: '电击枪', dmg: 0, rate: 1.0, range: 11, spread: 0, mag: 1, reload: 1.3, kick: 0.02, ammoPrice: 40, shoot: taserShoot },
});

// gun models (z = along the barrel, y = up, the grip near the origin)
{
  const B = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const C = (r, len, z, y = 0, x = 0, n = 10) => new THREE.CylinderGeometry(r, r, len, n).rotateX(Math.PI / 2).translate(x, y, z);
  const R = (r, tb, z, y = 0) => new THREE.TorusGeometry(r, tb, 6, 16).translate(0, y, z);
  const S = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, ...o });
  const black = S(0x18191b), gun = S(0x2c3036, { metalness: 0.7, roughness: 0.35 }), glow = S(0x0a5a60, { emissive: 0x33f0ff, emissiveIntensity: 2.2 });
  const olive = S(0x4a5038, { roughness: 0.7 }), yellow = S(0xf2c200, { roughness: 0.5 }), red = S(0x400000, { emissive: 0xff3030, emissiveIntensity: 2 });
  GUN_EXT.railgun = {
    parts: [B(0.06, 0.09, 0.5, 0, 0, 0.1), B(0.014, 0.018, 0.5, 0, 0.034, 0.55), B(0.014, 0.018, 0.5, 0, -0.022, 0.55), R(0.04, 0.009, 0.4, 0.006), R(0.04, 0.009, 0.52, 0.006), R(0.04, 0.009, 0.64, 0.006),
      B(0.034, 0.12, 0.05, 0, -0.08, 0.02), B(0.05, 0.1, 0.26, 0, -0.02, -0.26), B(0.064, 0.02, 0.3, 0, 0.052, 0.08), B(0.066, 0.012, 0.24, 0, -0.01, 0.12)],
    mats: [gun, gun, gun, glow, glow, glow, black, black, black, glow],
  };
  GUN_EXT.smartpistol = {
    parts: [B(0.036, 0.046, 0.21, 0, 0.012, 0.085), B(0.032, 0.105, 0.048, 0, -0.048, 0.0), C(0.009, 0.03, 0.2, 0.012), B(0.026, 0.03, 0.05, 0, 0.05, 0.05), B(0.038, 0.008, 0.16, 0, -0.004, 0.09), B(0.014, 0.012, 0.012, 0, 0.05, 0.078)],
    mats: [gun, black, black, black, glow, red],
  };
  GUN_EXT.launcher = {
    parts: [C(0.042, 0.36, 0.3, 0.0, 0, 14), C(0.07, 0.15, 0.06, -0.01, 0, 12), B(0.032, 0.11, 0.045, 0, -0.08, -0.04), B(0.03, 0.1, 0.04, 0, -0.06, 0.3), B(0.022, 0.05, 0.28, 0, 0.0, -0.22), B(0.04, 0.09, 0.03, 0, -0.01, -0.36), B(0.02, 0.03, 0.08, 0, 0.055, 0.16)],
    mats: [olive, black, black, black, black, black, black],
  };
  GUN_EXT.taser = {
    parts: [B(0.036, 0.05, 0.16, 0, 0.01, 0.07), B(0.032, 0.1, 0.045, 0, -0.045, 0.0), B(0.04, 0.056, 0.05, 0, 0.01, 0.17), B(0.03, 0.01, 0.1, 0, 0.04, 0.06)],
    mats: [yellow, black, black, red],
  };
}

// gun shop: the new guns go in before the ammo / armour / first-aid lines
{
  const at = STOCK.findIndex((it) => it.k === 'ammo');
  STOCK.splice(at < 0 ? STOCK.length : at, 0,
    { k: 'taser', name: '电击枪', price: 600, desc: '含 3 发电极 · 击倒不致命' },
    { k: 'smartpistol', name: '智能手枪', price: 1800, desc: '含 45 发子弹 · 子弹自动偏向准星附近的目标' },
    { k: 'launcher', name: '榴弹发射器', price: 5200, desc: '含 18 发榴弹 · 抛物线弹道 · 范围爆炸' },
    { k: 'railgun', name: '电磁步枪', price: 8500, desc: '含 12 发 · 蓄能半秒 · 一发贯穿一排目标' });
}

// ================================================================ placing things in the world
const DOCK_EXTRA = [['jetski', -1, -289, '外滩码头'], ['foilboat', -1, 88, '十六铺码头'], ['foilboat', 1, -212, '陆家嘴码头'], ['jetski', 1, 461, '东岸码头']];
const AIR_TAXI = [[-255, 60, '新天地空中出租车站'], [330, 420, '世博空中出租车站'], [160, -390, '陆家嘴空中出租车站']];
const LINEUP = ['evpickup', 'evsuv', 'robotaxi', 'offroad', 'vintage', 'roadster', 'ebike'];
const free = (x, z, r, y = 0.5) => { const p = { x, z }; collideCircle(p, r, y); return Math.abs(p.x - x) < 1e-3 && Math.abs(p.z - z) < 1e-3; };

// parked kerbside along the block nearest (ax, az): each car on the pavement, parallel to the street
function parkRow(ax, az, types) {
  let b = null, bd = Infinity;
  for (const q of blocks) { const d = Math.hypot(Math.max(q.x0 - ax, 0, ax - q.x1), Math.max(q.z0 - az, 0, az - q.z1)); if (d < bd) { bd = d; b = q; } }
  if (!b) return [];
  const out = [], sides = [[0, b.z0, Math.PI / 2, 1], [0, b.z1, -Math.PI / 2, -1], [1, b.x0, 0, 1], [1, b.x1, Math.PI, -1]];
  sides.sort((p, q) => Math.abs((p[0] ? ax : az) - p[1]) - Math.abs((q[0] ? ax : az) - q[1]));
  let ti = 0;
  for (const [alongZ, edge, heading, inward] of sides) {
    const lo = alongZ ? b.z0 : b.x0, hi = alongZ ? b.z1 : b.x1;
    for (let u = lo + 8; u < hi - 8 && ti < types.length; u += 1.5) {
      const type = types[ti], t = TYPES[type], inset = t.W / 2 + 0.35;
      const x = alongZ ? edge + inward * inset : u, z = alongZ ? u : edge + inward * inset;
      const fx = Math.sin(heading), fz = Math.cos(heading), n = Math.max(2, Math.ceil(t.L / t.W));
      let ok = !onRoad(x, z);
      for (let k = 0; k <= n && ok; k++) { const off = (k / n - 0.5) * (t.L - t.W); ok = free(x + fx * off, z + fz * off, t.W / 2 + 0.15) && free(x + fx * off, z + fz * off, t.W / 2 + 0.1, 1.4); }
      if (!ok) continue;
      const v = new Vehicle(type, undefined, x, z, heading); v.parked = true; v.sync(); out.push(v);
      ti++; u += t.L + 1.2;
    }
    if (ti >= types.length) break;
  }
  return out;
}

export const plugin = {
  name: 'garage2',
  build(scene) {
    for (const [type, side, z, name] of DOCK_EXTRA) FLEET.push({ type, x: side * (RIVER - TYPES[type].W / 2 - 1.2), z, heading: 0, name });
    let n = 0;
    for (const [ax, az, name] of AIR_TAXI) {
      if (n >= 2) break;
      const p = padSpot(ax, az); if (!p) continue;
      if (FLEET.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 20)) continue;
      FLEET.push({ type: 'evtol', x: p.x, z: p.z, heading: Math.PI * 0.5, name }); buildPad(scene, p.x, p.z); n++;
    }
  },
  init() {
    beamPool();
    // the docks were stocked before this module's spots existed in some load orders: fill any empty ones now
    for (const s of FLEET) if (!s.v && ['jetski', 'foilboat', 'evtol'].includes(s.type)) {
      const v = new Vehicle(s.type, undefined, s.x, s.z, s.heading); v.keep = true; v.parked = true; v.fleet = s; v.sync(); s.v = v;
    }
    G.arsenalRow = parkRow(-290, -20, LINEUP); // a row of the new cars near the first mission giver
  },
  update(dt) {
    const pv = G.player.vehicle; // electric lift motors spool up twice as fast as a turbine
    if (pv?.type === 'evtol' && !pv.dead && !pv.sinking) pv.rotor = Math.min(1, pv.rotor + dt / 2.5);
    updateCharges(dt); updateNades(dt); updateStunned(dt); updateBeams(dt);
    // smart pistol: a red marker over whoever the rounds would bend toward
    if (isPlayerGun('smartpistol') && G.player.aiming && !G.player.vehicle && (this.lockT = (this.lockT || 0) - dt) <= 0) {
      this.lockT = 0.07;
      const o = muzzleOf(G.player), c = smartTarget(o, G.player.aimDir());
      if (c) G.fx.emit({ x: c.pos.x, y: c.pos.y + 2.05, z: c.pos.z }, { x: 0, y: 0, z: 0 }, RED, 1, 0.22, 0.09, { drag: 0 });
    }
  },
};

function merge(list) {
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
