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

function limb(len, r0, r1, color) {
  const g = G_(`l${len}${r0}${r1}`, () => new THREE.CylinderGeometry(r1, r0, len, 7).translate(0, -len / 2, 0));
  const m = new THREE.Mesh(g, mat(color)); m.castShadow = true; return m;
}

export function makeHuman(o = {}) {
  const skin = o.skin ?? pk(SKIN), hair = o.hair ?? pk(HAIR), top = o.top ?? pk(TOPS), bottom = o.bottom ?? pk(BOTTOMS);
  const female = o.female ?? Math.random() < 0.45;
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body); // hips pivot at y=0.95
  body.position.y = 0.95;
  const torso = new THREE.Mesh(G_(`torso${female}`, () => {
    const g = new THREE.CylinderGeometry(female ? 0.17 : 0.2, female ? 0.15 : 0.17, 0.62, 8, 1); g.translate(0, 0.31, 0); g.scale(1, 1, 0.62); return g;
  }), mat(top, 0.85));
  torso.castShadow = true; body.add(torso);
  if (o.jacket) { const j = new THREE.Mesh(G_('jacket', () => { const g = new THREE.CylinderGeometry(0.215, 0.185, 0.5, 8, 1, true); g.translate(0, 0.37, 0); g.scale(1, 1, 0.66); return g; }), new THREE.MeshStandardMaterial({ color: o.jacket, roughness: 0.6, side: THREE.DoubleSide })); body.add(j); }
  const hips = new THREE.Mesh(G_('hips', () => new THREE.BoxGeometry(0.34, 0.16, 0.2).translate(0, 0, 0)), mat(bottom));
  body.add(hips);
  const neck = new THREE.Group(); neck.position.y = 0.64; body.add(neck);
  const head = new THREE.Mesh(G_('head', () => { const g = new THREE.SphereGeometry(0.12, 12, 10); g.scale(0.9, 1.1, 1); g.translate(0, 0.15, 0); return g; }), mat(skin, 0.6));
  head.castShadow = true; neck.add(head);
  const hairM = new THREE.Mesh(G_(`hair${female}`, () => {
    const g = new THREE.SphereGeometry(0.128, 12, 8, 0, Math.PI * 2, 0, female ? Math.PI * 0.62 : Math.PI * 0.45); g.scale(0.93, 1.1, 1.04); g.translate(0, 0.17, -0.01); return g;
  }), mat(hair, 0.9));
  neck.add(hairM);
  if (female) { const pony = new THREE.Mesh(G_('pony', () => new THREE.CylinderGeometry(0.05, 0.03, 0.22, 6).translate(0, -0.08, -0.12)), mat(hair)); pony.position.y = 0.2; neck.add(pony); }
  if (o.cap) { const cap = new THREE.Mesh(G_('cap', () => { const g = new THREE.CylinderGeometry(0.135, 0.135, 0.08, 12); g.translate(0, 0.27, 0); return g; }), mat(o.cap)); const brim = new THREE.Mesh(G_('brim', () => new THREE.BoxGeometry(0.2, 0.015, 0.14).translate(0, 0.24, 0.15)), mat(o.cap)); neck.add(cap, brim); }
  if (o.glasses) { const gl = new THREE.Mesh(G_('gl', () => new THREE.BoxGeometry(0.2, 0.04, 0.02).translate(0, 0.17, 0.115)), mat(0x050505, 0.2)); neck.add(gl); }
  // arms
  const mkArm = (side) => {
    const sh = new THREE.Group(); sh.position.set(side * (female ? 0.2 : 0.235), 0.58, 0); body.add(sh);
    const up = limb(0.3, 0.05, 0.06, o.sleeves === false ? skin : (o.jacket || top)); sh.add(up);
    const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
    const lo = limb(0.27, 0.04, 0.05, o.sleeves === false || !o.jacket ? skin : o.jacket); el.add(lo);
    const hand = new THREE.Mesh(G_('hand', () => new THREE.SphereGeometry(0.045, 6, 5).translate(0, -0.3, 0)), mat(skin)); el.add(hand);
    return { sh, el };
  };
  const mkLeg = (side) => {
    const hp = new THREE.Group(); hp.position.set(side * 0.1, -0.02, 0); body.add(hp);
    const up = limb(0.44, 0.065, 0.085, bottom); hp.add(up);
    const kn = new THREE.Group(); kn.position.y = -0.44; hp.add(kn);
    const lo = limb(0.44, 0.05, 0.065, female && o.skirt ? skin : bottom); kn.add(lo);
    const shoe = new THREE.Mesh(G_('shoe', () => new THREE.BoxGeometry(0.1, 0.07, 0.24).translate(0, -0.47, 0.05)), mat(o.shoes ?? 0x1a1a1a)); kn.add(shoe);
    return { hp, kn };
  };
  if (female && o.skirt) { const sk = new THREE.Mesh(G_('skirt', () => new THREE.CylinderGeometry(0.19, 0.26, 0.4, 10, 1, true).translate(0, -0.2, 0)), new THREE.MeshStandardMaterial({ color: bottom, side: THREE.DoubleSide })); body.add(sk); }
  const L = { root, body, torso, neck, aL: mkArm(-1), aR: mkArm(1), lL: mkLeg(-1), lR: mkLeg(1), phase: Math.random() * 6, gun: null };
  root.userData.h = L;
  return L;
}

export function attachGun(h, type) {
  if (h.gun) { h.aR.el.remove(h.gun); h.gun = null; }
  if (!type || type === 'fist') return;
  const g = new THREE.Group();
  const black = mat(0x151515, 0.4);
  if (type === 'pistol') { g.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.2).translate(0, 0, 0.08), black)); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.1, 0.05).translate(0, -0.05, 0), black)); }
  else { g.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.55).translate(0, 0, 0.18), black)); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.13, 0.05).translate(0, -0.07, 0.05), black)); }
  g.position.set(0, -0.3, 0.02); g.rotation.x = -Math.PI / 2;
  h.aR.el.add(g); h.gun = g;
}

// pose: speed (m/s), aiming bool, dt
export function animateHuman(h, speed, dt, aiming = false, state = 'walk') {
  if (state === 'dead') {
    h.body.rotation.x = THREE.MathUtils.lerp(h.body.rotation.x, -Math.PI / 2, Math.min(1, dt * 6));
    h.body.position.y = THREE.MathUtils.lerp(h.body.position.y, 0.15, Math.min(1, dt * 6));
    return;
  }
  if (state === 'sit') {
    h.lL.hp.rotation.x = h.lR.hp.rotation.x = -1.45; h.lL.kn.rotation.x = h.lR.kn.rotation.x = 1.4;
    h.aL.sh.rotation.x = h.aR.sh.rotation.x = -0.9; h.aL.el.rotation.x = h.aR.el.rotation.x = -0.4;
    h.body.position.y = 0.55; h.body.rotation.x = 0; return;
  }
  h.body.rotation.x = 0;
  const run = Math.min(speed / 6, 1.4);
  h.phase += dt * (speed > 0.2 ? 2.2 + speed * 1.15 : 0);
  const s = Math.sin(h.phase), c = Math.cos(h.phase);
  const amp = speed > 0.2 ? 0.35 + run * 0.45 : 0;
  h.lL.hp.rotation.x = s * amp; h.lR.hp.rotation.x = -s * amp;
  h.lL.kn.rotation.x = Math.max(0, -c) * amp * 1.6 + 0.05; h.lR.kn.rotation.x = Math.max(0, c) * amp * 1.6 + 0.05;
  h.body.position.y = 0.95 + Math.abs(c) * 0.04 * run;
  h.torso.rotation.x = run * 0.12;
  if (aiming) {
    h.aR.sh.rotation.set(-Math.PI / 2 + 0.05, 0, 0); h.aR.el.rotation.x = 0;
    h.aL.sh.rotation.set(-Math.PI / 2 + 0.15, 0, 0.5); h.aL.el.rotation.x = -0.4;
  } else {
    h.aL.sh.rotation.set(-s * amp * 0.9, 0, -0.08); h.aR.sh.rotation.set(s * amp * 0.9, 0, 0.08);
    h.aL.el.rotation.x = -0.25 - run * 0.9; h.aR.el.rotation.x = -0.25 - run * 0.9;
  }
  if (state === 'punch') { h.aR.sh.rotation.set(-Math.PI / 2, 0, 0); h.aR.el.rotation.x = 0; }
}
