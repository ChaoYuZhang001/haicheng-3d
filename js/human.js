// Procedural low-poly humans with simple skeletal animation
import * as THREE from 'three';

const geoCache = {};
const G_ = (k, f) => geoCache[k] || (geoCache[k] = f());
const matCache = new Map();
function mat(c, rough = 0.8) {
  const k = c + ':' + rough;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: rough }));
  return matCache.get(k);
}
const SKIN = [0xe8c4a0, 0xdcb08a, 0xd2a17a, 0xc69070, 0xf0d0b0];
const HAIR = [0x111111, 0x1c1410, 0x2a1d14, 0x3b2a1e, 0x777777];
const TOPS = [0x1f3a5f, 0xb33a3a, 0xe8e6e0, 0x2d2d2d, 0x5d7c4a, 0xd9a441, 0x8b5fa8, 0x3f8fbf, 0xc76a8a, 0x6e6e6e];
const BOTTOMS = [0x1b2230, 0x2e2a26, 0x4a4f57, 0x203040, 0x5a4a3a, 0x111111];
const pk = (a) => a[(Math.random() * a.length) | 0];

// tapered capsule: rounded ends so joints don't show seams when they bend
function limb(len, r0, r1, color, rough) {
  const g = G_(`l${len}${r0}${r1}`, () => {
    const pts = [], n = 6;
    for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r0, -len + Math.sin(a) * r0 + r0 * 0.2)); }
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1, Math.sin(a) * r1 * 0.9)); }
    return new THREE.LatheGeometry(pts, 10);
  });
  const m = new THREE.Mesh(g, mat(color, rough)); m.castShadow = true; return m;
}
// torso: a lathe profile (hips -> waist -> chest -> shoulders) flattened front-to-back
function torsoGeo(female) {
  return G_(`torso${female}`, () => {
    const prof = female
      ? [[0.001, -0.02], [0.155, 0], [0.165, 0.06], [0.135, 0.2], [0.15, 0.34], [0.168, 0.44], [0.17, 0.52], [0.15, 0.6], [0.07, 0.66], [0.001, 0.665]]
      : [[0.001, -0.02], [0.16, 0], [0.165, 0.08], [0.158, 0.22], [0.18, 0.38], [0.2, 0.5], [0.205, 0.56], [0.17, 0.63], [0.07, 0.67], [0.001, 0.675]];
    const g = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 14);
    g.scale(1, 1, 0.6); return g;
  });
}
const DARK = 0x1a1210;
export function makeHuman(o = {}) {
  const skin = o.skin ?? pk(SKIN), hair = o.hair ?? pk(HAIR), top = o.top ?? pk(TOPS), bottom = o.bottom ?? pk(BOTTOMS);
  const female = o.female ?? Math.random() < 0.45;
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body); // hips pivot at y=0.95
  body.position.y = 0.95;
  const torso = new THREE.Mesh(torsoGeo(female), mat(top, 0.85));
  torso.castShadow = true; body.add(torso);
  if (o.jacket) {
    // open jacket: a slightly bigger shell with a gap down the front, plus a collar
    const j = new THREE.Mesh(G_(`jacket${female}`, () => {
      const prof = [[0.17, 0.06], [0.17, 0.22], [0.19, 0.38], [0.212, 0.5], [0.215, 0.56], [0.18, 0.635], [0.09, 0.67]];
      const g = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 14, Math.PI * 0.08, Math.PI * 1.84); g.scale(1, 1, 0.64); return g; // lathe angle 0 faces +z (front), so the gap is down the front
    }), new THREE.MeshStandardMaterial({ color: o.jacket, roughness: 0.6, side: THREE.DoubleSide }));
    j.castShadow = true; body.add(j);
    const collar = new THREE.Mesh(G_('collar', () => new THREE.TorusGeometry(0.085, 0.025, 6, 12, Math.PI * 1.5).rotateX(Math.PI / 2).rotateY(Math.PI * 0.75).translate(0, 0.655, 0)), mat(o.jacket, 0.6));
    body.add(collar);
  }
  // hips / pelvis and a belt line
  const hips = new THREE.Mesh(G_(`hips${female}`, () => new THREE.SphereGeometry(female ? 0.175 : 0.17, 12, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65).scale(1, 0.8, 0.62).translate(0, 0.05, 0)), mat(bottom));
  hips.castShadow = true; body.add(hips);
  const belt = new THREE.Mesh(G_(`belt${female}`, () => new THREE.CylinderGeometry(0.163, 0.163, 0.035, 14, 1, true).scale(1, 1, 0.61).translate(0, 0.02, 0)), mat(o.beltColor ?? 0x1b1b1b, 0.5));
  body.add(belt);
  const neck = new THREE.Group(); neck.position.y = 0.64; body.add(neck);
  const neckM = new THREE.Mesh(G_('neckm', () => new THREE.CylinderGeometry(0.048, 0.056, 0.1, 8).translate(0, 0.035, 0)), mat(skin, 0.6)); neck.add(neckM);
  // head: egg shape with a jaw, nose, ears, eyes and brows so it reads as a face from the follow camera
  const head = new THREE.Mesh(G_('head', () => {
    const g = new THREE.SphereGeometry(0.112, 16, 12); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), z = p.getZ(i); let k = 1; if (y < 0) k = 1 - Math.min(0.28, -y * 2.2) * (z < 0 ? 0.5 : 1); p.setX(i, p.getX(i) * k * 0.88); p.setZ(i, z * (y < 0 ? k : 1) * 1.02); p.setY(i, y * 1.12); }
    g.computeVertexNormals(); g.translate(0, 0.165, 0.005); return g;
  }), mat(skin, 0.6));
  head.castShadow = true; neck.add(head);
  const nose = new THREE.Mesh(G_('nose', () => new THREE.ConeGeometry(0.018, 0.045, 5).rotateX(Math.PI / 2 + 0.25).translate(0, 0.152, 0.112)), mat(skin, 0.6)); neck.add(nose);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(G_('ear', () => new THREE.SphereGeometry(0.024, 6, 5).scale(0.45, 1, 0.8)), mat(skin, 0.6)); ear.position.set(sx * 0.1, 0.165, -0.005); neck.add(ear);
    const eye = new THREE.Mesh(G_('eye', () => new THREE.SphereGeometry(0.013, 6, 5).scale(1.2, 0.8, 0.5)), mat(DARK, 0.3)); eye.position.set(sx * 0.038, 0.184, 0.108); neck.add(eye);
    const brow = new THREE.Mesh(G_('brow', () => new THREE.BoxGeometry(0.036, 0.008, 0.012)), mat(hair, 0.9)); brow.position.set(sx * 0.038, 0.205, 0.106); brow.rotation.z = -sx * 0.12; neck.add(brow);
  }
  const mouth = new THREE.Mesh(G_('mouth', () => new THREE.BoxGeometry(0.034, 0.006, 0.01)), mat(0x7a3a30, 0.6)); mouth.position.set(0, 0.12, 0.103); neck.add(mouth);
  // hair: a cap over the skull plus a fringe; women get longer hair at the back and a ponytail
  const hairM = new THREE.Mesh(G_(`hair${female}`, () => {
    // a cap tilted back: hairline just above the brows at the front, down to the nape at the back
    const g = new THREE.SphereGeometry(0.123, 16, 10, 0, Math.PI * 2, 0, female ? Math.PI * 0.62 : Math.PI * 0.55);
    g.scale(0.93, 1.08, 1.05); g.rotateX(-0.45); g.translate(0, 0.176, -0.008); return g;
  }), mat(hair, 0.9));
  hairM.castShadow = true; neck.add(hairM);
  if (female) {
    const back = new THREE.Mesh(G_('hairback', () => new THREE.CylinderGeometry(0.1, 0.085, 0.2, 10, 1, true, Math.PI * 0.55, Math.PI * 0.9).translate(0, 0.12, -0.015)), new THREE.MeshStandardMaterial({ color: hair, roughness: 0.9, side: THREE.DoubleSide }));
    neck.add(back);
    if (!o.cap) { const pony = new THREE.Mesh(G_('pony', () => new THREE.CapsuleGeometry(0.035, 0.14, 3, 6).translate(0, -0.06, -0.125)), mat(hair)); pony.position.y = 0.2; neck.add(pony); }
  }
  if (o.cap) {
    const cap = new THREE.Mesh(G_('cap', () => new THREE.SphereGeometry(0.128, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(0.95, 0.9, 1.05).translate(0, 0.2, -0.005)), mat(o.cap));
    const brim = new THREE.Mesh(G_('brim', () => new THREE.CylinderGeometry(0.1, 0.1, 0.012, 12, 1, false, -Math.PI * 0.5, Math.PI).scale(1, 1, 1.1).translate(0, 0.222, 0.085)), mat(o.cap));
    neck.add(cap, brim);
  }
  if (o.glasses) {
    const gm = mat(0x050505, 0.15);
    for (const sx of [-1, 1]) { const l = new THREE.Mesh(G_('lens', () => new THREE.BoxGeometry(0.048, 0.026, 0.008)), gm); l.position.set(sx * 0.038, 0.186, 0.106); neck.add(l); }
    const br = new THREE.Mesh(G_('gbr', () => new THREE.BoxGeometry(0.2, 0.008, 0.006)), gm); br.position.set(0, 0.195, 0.107); neck.add(br);
  }
  // arms: shoulder ball, upper arm, forearm, a mitten hand with a thumb
  const sleeve = o.sleeves === false ? skin : (o.jacket || top);
  const mkArm = (side) => {
    const sh = new THREE.Group(); sh.position.set(side * (female ? 0.19 : 0.225), 0.575, 0); body.add(sh);
    const ball = new THREE.Mesh(G_('shball' + female, () => new THREE.SphereGeometry(female ? 0.058 : 0.068, 8, 6)), mat(sleeve, 0.8)); ball.castShadow = true; sh.add(ball);
    const up = limb(0.29, 0.046, female ? 0.052 : 0.06, sleeve); sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.29; sh.add(el);
    const lo = limb(0.26, 0.036, 0.046, o.sleeves === false || !o.jacket ? skin : o.jacket); el.add(lo);
    const hand = new THREE.Mesh(G_('hand', () => new THREE.SphereGeometry(0.042, 8, 6).scale(0.75, 1.25, 1).translate(0, -0.3, 0.005)), mat(skin)); el.add(hand);
    const thumb = new THREE.Mesh(G_('thumb', () => new THREE.CapsuleGeometry(0.013, 0.03, 2, 5).rotateX(0.6).translate(0, -0.29, 0.04)), mat(skin)); el.add(thumb);
    return { sh, el };
  };
  // legs: thigh, shin, and a shoe with a sole and a rounded toe
  const mkLeg = (side) => {
    const hp = new THREE.Group(); hp.position.set(side * 0.095, -0.02, 0); body.add(hp);
    const up = limb(0.44, 0.06, female ? 0.08 : 0.085, bottom); hp.add(up);
    const kn = new THREE.Group(); kn.position.y = -0.44; hp.add(kn);
    const lo = limb(0.43, 0.045, 0.062, female && o.skirt ? skin : bottom); kn.add(lo);
    const shoeC = o.shoes ?? 0x1a1a1a;
    const shoe = new THREE.Mesh(G_('shoe', () => { const g = new THREE.CapsuleGeometry(0.048, 0.13, 3, 8).rotateX(Math.PI / 2); g.scale(1.05, 0.72, 1); g.translate(0, -0.455, 0.045); return g; }), mat(shoeC, 0.55));
    const sole = new THREE.Mesh(G_('sole', () => new THREE.BoxGeometry(0.098, 0.022, 0.24).translate(0, -0.486, 0.045)), mat(shoeC === 0xeeeeee ? 0xdddddd : 0x222222, 0.9));
    shoe.castShadow = true; kn.add(shoe, sole);
    return { hp, kn };
  };
  if (female && o.skirt) { const sk = new THREE.Mesh(G_('skirt', () => new THREE.CylinderGeometry(0.18, 0.25, 0.42, 14, 1, true).scale(1, 1, 0.75).translate(0, -0.18, 0)), new THREE.MeshStandardMaterial({ color: bottom, side: THREE.DoubleSide })); sk.castShadow = true; body.add(sk); }
  const L = { root, body, torso, neck, aL: mkArm(-1), aR: mkArm(1), lL: mkLeg(-1), lR: mkLeg(1), phase: Math.random() * 6, gun: null };
  root.userData.h = L;
  return L;
}

const gunGeo = {};
// feature modules register extra gun models: GUN_EXT[type] = { parts: [geometry...], mats: [material or null...] }
export const GUN_EXT = {};
function gunParts(type) {
  if (GUN_EXT[type]) return GUN_EXT[type].parts;
  if (gunGeo[type]) return gunGeo[type];
  const B = (w, hh, d, x, y, z) => new THREE.BoxGeometry(w, hh, d).translate(x, y, z);
  const C = (r, len, z, y = 0) => new THREE.CylinderGeometry(r, r, len, 8).rotateX(Math.PI / 2).translate(0, y, z);
  const parts = {
    pistol: [B(0.034, 0.042, 0.19, 0, 0.012, 0.08), B(0.03, 0.1, 0.045, 0, -0.045, 0.005), C(0.008, 0.03, 0.185, 0.012)],
    smg: [B(0.045, 0.07, 0.34, 0, 0, 0.12), B(0.035, 0.13, 0.045, 0, -0.08, 0.06), B(0.03, 0.11, 0.04, 0, -0.06, -0.02), C(0.012, 0.12, 0.33, 0.01), B(0.025, 0.03, 0.16, 0, -0.005, -0.12)],
    shotgun: [B(0.05, 0.065, 0.34, 0, 0, 0.1), C(0.018, 0.42, 0.42, 0.012), C(0.016, 0.3, 0.38, -0.025), B(0.04, 0.1, 0.24, 0, -0.035, -0.17), B(0.03, 0.09, 0.04, 0, -0.065, 0.02)],
    sniper: [B(0.05, 0.07, 0.42, 0, 0, 0.1), C(0.011, 0.62, 0.6, 0.012), C(0.022, 0.3, 0.1, 0.075), B(0.012, 0.035, 0.02, 0, 0.045, 0.02), B(0.012, 0.035, 0.02, 0, 0.045, 0.18), B(0.045, 0.1, 0.3, 0, -0.03, -0.22), B(0.03, 0.1, 0.04, 0, -0.07, -0.02), B(0.05, 0.012, 0.012, 0.03, 0.02, 0.0)],
    rifle: [B(0.05, 0.075, 0.38, 0, 0, 0.12), C(0.012, 0.3, 0.45, 0.01), B(0.034, 0.15, 0.05, 0, -0.09, 0.12), B(0.03, 0.1, 0.04, 0, -0.065, -0.01), B(0.042, 0.085, 0.24, 0, -0.02, -0.17), B(0.03, 0.03, 0.1, 0, 0.055, 0.1)],
  }[type];
  return (gunGeo[type] = parts);
}
export function attachGun(h, type) {
  if (h.gun) { h.aR.el.remove(h.gun); h.gun = null; }
  if (!type || type === 'fist') return;
  const g = new THREE.Group(), black = mat(0x151515, 0.4), wood = mat(0x4a2e1a, 0.7), olive = mat(0x3b4030, 0.75);
  gunParts(type).forEach((geo, i) => { const m = new THREE.Mesh(geo, GUN_EXT[type]?.mats?.[i] || (type === 'shotgun' && i === 3 ? wood : type === 'sniper' && i === 5 ? olive : black)); m.castShadow = true; g.add(m); });
  g.position.set(0, -0.3, 0.02); g.rotation.x = -Math.PI / 2;
  h.aR.el.add(g); h.gun = g;
}

// a hit: dirLocal = bullet travel direction in the body's frame (x right, z forward), k = strength 0..1
export function flinch(h, lx, lz, k = 1) { h.fl = Math.min(1.4, (h.fl || 0) + k); h.flx = lx; h.flz = lz; }
// which way to fall: bullet travelling backwards through the body (shot from the front) -> fall on the back
export function setDeathPose(h, lx, lz) { h.fall = lz > 0 ? 1 : -1; h.fallSide = Math.max(-0.6, Math.min(0.6, -lx * 0.8)) + (Math.random() - 0.5) * 0.3; h.deadT = 0; }

const L_ = THREE.MathUtils.lerp;
// pose: speed (m/s), aiming bool, dt; state: walk | punch | sit | ride | crouch | dead
export function animateHuman(h, speed, dt, aiming = false, state = 'walk') {
  if (state === 'dead') {
    // knees buckle first, then the body tips over in the direction it was hit
    h.deadT = (h.deadT || 0) + dt;
    const k = Math.min(1, dt * 7), fall = h.fall || -1, t = h.deadT;
    const tip = t < 0.12 ? 0.15 : 1;
    h.body.rotation.x = L_(h.body.rotation.x, fall * Math.PI / 2 * tip, Math.min(1, dt * (t < 0.12 ? 10 : 5.5)));
    h.body.rotation.z = L_(h.body.rotation.z, h.fallSide || 0, k);
    h.body.position.y = L_(h.body.position.y, t < 0.12 ? 0.7 : 0.17, Math.min(1, dt * (t < 0.12 ? 14 : 6)));
    h.torso.rotation.set(0, 0, 0); h.neck.rotation.x = L_(h.neck.rotation.x, -fall * 0.3, k);
    const bend = t < 0.2 ? 1.1 : 0.15;
    for (const l of [h.lL, h.lR]) { l.hp.rotation.x = L_(l.hp.rotation.x, fall > 0 ? -0.2 : 0.25, k); l.kn.rotation.x = L_(l.kn.rotation.x, bend, k); }
    h.aL.sh.rotation.x = L_(h.aL.sh.rotation.x, -fall * 2.4, k); h.aR.sh.rotation.x = L_(h.aR.sh.rotation.x, -fall * 2.1, k);
    h.aL.sh.rotation.z = L_(h.aL.sh.rotation.z, -0.6, k); h.aR.sh.rotation.z = L_(h.aR.sh.rotation.z, 0.7, k);
    h.aL.el.rotation.x = L_(h.aL.el.rotation.x, -0.3, k); h.aR.el.rotation.x = L_(h.aR.el.rotation.x, -0.5, k);
    return;
  }
  h.deadT = 0; h.body.rotation.z = 0;
  if (state === 'sit') {
    h.lL.hp.rotation.x = h.lR.hp.rotation.x = -1.45; h.lL.kn.rotation.x = h.lR.kn.rotation.x = 1.4;
    h.aL.sh.rotation.x = h.aR.sh.rotation.x = -0.9; h.aL.el.rotation.x = h.aR.el.rotation.x = -0.4;
    h.body.position.y = 0.55; h.body.rotation.x = 0; return;
  }
  if (state === 'ride') {
    // astride a motorbike: leaning forward, thighs along the tank, feet on the pegs, hands on the bars
    h.body.position.y = 0.1; h.body.rotation.set(0.5, 0, 0);
    h.torso.rotation.set(0, 0, 0); h.neck.rotation.set(-0.42, 0, 0);
    h.lL.hp.rotation.set(-1.25, 0, -0.14); h.lR.hp.rotation.set(-1.25, 0, 0.14);
    h.lL.kn.rotation.x = h.lR.kn.rotation.x = 1.5;
    h.aL.sh.rotation.set(-1.2, 0, -0.18); h.aR.sh.rotation.set(-1.2, 0, 0.18);
    h.aL.el.rotation.x = h.aR.el.rotation.x = -0.18;
    return;
  }
  h.body.rotation.x = 0;
  const crouch = state === 'crouch';
  // smooth crouch blend so standing up to peek reads as a motion
  h.cr = L_(h.cr || 0, crouch ? 1 : 0, Math.min(1, dt * 10));
  const run = Math.min(speed / 6, 1.4);
  h.phase += dt * (speed > 0.2 ? 2.2 + speed * 1.15 : 0);
  const s = Math.sin(h.phase), c = Math.cos(h.phase);
  const amp = (speed > 0.2 ? 0.35 + run * 0.45 : 0) * (1 - h.cr * 0.55);
  h.lL.hp.rotation.x = s * amp - h.cr * 1.1; h.lR.hp.rotation.x = -s * amp - h.cr * 1.1;
  h.lL.kn.rotation.x = Math.max(0, -c) * amp * 1.6 + 0.05 + h.cr * 1.65; h.lR.kn.rotation.x = Math.max(0, c) * amp * 1.6 + 0.05 + h.cr * 1.65;
  h.body.position.y = 0.95 + Math.abs(c) * 0.04 * run - h.cr * 0.36;
  h.torso.rotation.x = run * 0.12 + h.cr * 0.28; h.torso.rotation.z = 0; h.neck.rotation.x = -h.cr * 0.25; h.neck.rotation.z = 0;
  if (aiming) {
    h.aR.sh.rotation.set(-Math.PI / 2 + 0.05 + h.cr * 0.28, 0, 0); h.aR.el.rotation.x = 0;
    h.aL.sh.rotation.set(-Math.PI / 2 + 0.15 + h.cr * 0.28, 0, 0.5); h.aL.el.rotation.x = -0.4;
  } else {
    h.aL.sh.rotation.set(-s * amp * 0.9, 0, -0.08); h.aR.sh.rotation.set(s * amp * 0.9, 0, 0.08);
    h.aL.el.rotation.x = -0.25 - run * 0.9; h.aR.el.rotation.x = -0.25 - run * 0.9;
  }
  if (state === 'punch') { h.aR.sh.rotation.set(-Math.PI / 2, 0, 0); h.aR.el.rotation.x = 0; }
  // hit flinch: the torso and head snap along the bullet, the arms jerk, then everything settles
  if (h.fl > 0.01) {
    const f = h.fl;
    h.torso.rotation.x += h.flz * f * 0.45; h.torso.rotation.z -= h.flx * f * 0.4;
    h.neck.rotation.x += h.flz * f * 0.5; h.neck.rotation.z -= h.flx * f * 0.4;
    h.aL.sh.rotation.x -= f * 0.35; h.aR.sh.rotation.x -= f * 0.25 * (aiming ? 0.4 : 1);
    h.fl *= Math.exp(-dt * 7);
  }
}
