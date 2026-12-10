// Street dressing: shop awnings, food stalls, extra tree species (plane trees, camphor, palms, ginkgo, bamboo).
// Uses its own seeded RNG so adding props never shifts the city layout, and instanced meshes so it stays cheap.
import * as THREE from 'three';
import { blocks, CURB, groundY, addBox, addCircle, raycastWorld, ARENAS, RESERVED, PED_STREET } from './world.js';

let s = 77123;
const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a);
const pick = (a) => a[(rnd() * a.length) | 0];

const AWNING_COLS = [0xb3261e, 0x1f5f8b, 0x2e7d4f, 0xd08a1a, 0x7a2d6b, 0x2b2b2b, 0xc9b28a];
const STALL_GOODS = [0xe0503c, 0xf0c03a, 0x5fae4a, 0xf08a2a, 0xd8d0c0, 0x9a5a3a];

// ---------------------------------------------------------------- geometry helpers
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
// bumpy crown: displace by a smooth function of position, so vertices shared by several faces (non-indexed copies) move together and the surface stays closed
const jitter = (g, k, seed) => {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), l = Math.hypot(x, y, z) || 1;
    const n = Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 - seed * 0.7) + Math.sin(y * 3.7 + seed * 1.3) * 0.6;
    const f = 1 + n * k * 0.5;
    p.setXYZ(i, x * f, y * f * 0.9, z * f);
  }
  g.computeVertexNormals(); return g;
};

// ---------------------------------------------------------------- tiled instancing
// Items are grouped into 160 m tiles, one InstancedMesh per tile, so the camera and shadow passes can cull whole tiles
// and tiles beyond FAR metres are hidden outright (fog has swallowed them by then).
const TILE = 160, FAR = 340, tiles = [];
export function tiled(scene, geo, mat, items, place, tint, shadow = true) {
  const groups = new Map();
  for (const it of items) { const k = `${Math.floor(it[0] / TILE)},${Math.floor(it[1] / TILE)}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  const d = new THREE.Object3D(), col = new THREE.Color();
  for (const [k, list] of groups) {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { place(it, d); d.updateMatrix(); m.setMatrixAt(i, d.matrix); if (tint) m.setColorAt(i, tint(it, col)); });
    m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere();
    const [tx, tz] = k.split(',').map(Number);
    tiles.push({ m, x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE });
    scene.add(m);
  }
}
let tileT = 0;
export function updateStreet(dt, focus) {
  if ((tileT -= dt) > 0) return; tileT = 0.3;
  const r = FAR + TILE * 0.71;
  for (const t of tiles) t.m.visible = Math.abs(t.x - focus.x) < r && Math.abs(t.z - focus.z) < r && Math.hypot(t.x - focus.x, t.z - focus.z) < r;
}

// ---------------------------------------------------------------- trees
// Each species: trunk geometry, canopy geometry (both at scale 1), colours.
export function species() {
  const blob = (r, y, x = 0, z = 0, seed = 1) => jitter(new THREE.IcosahedronGeometry(r, 1), 0.3, seed).translate(x, y, z);
  return {
    // 法国梧桐 (London plane): tall pale trunk forking into a broad, high crown — the classic old French Concession street tree
    plane: {
      trunk: merge([new THREE.CylinderGeometry(0.2, 0.3, 4, 7).translate(0, 2, 0), new THREE.CylinderGeometry(0.1, 0.17, 2.4, 6).rotateZ(0.5).translate(-0.6, 4.6, 0), new THREE.CylinderGeometry(0.1, 0.17, 2.4, 6).rotateZ(-0.45).translate(0.6, 4.6, 0.1)]),
      leaves: merge([blob(2.2, 6.2, -1.2, 0, 3), blob(2.4, 6.6, 1.2, 0.3, 5), blob(1.9, 7.4, 0, -0.6, 7)]),
      bark: 0xa79a84, leaf: [0.24, 0.45, 0.24],
    },
    // 香樟 (camphor): dense, round, dark glossy crown on a short trunk
    camphor: {
      trunk: new THREE.CylinderGeometry(0.2, 0.32, 3, 7).translate(0, 1.5, 0),
      leaves: merge([blob(2.3, 4.6, 0, 0, 11), blob(1.7, 4.2, 1.4, 0.4, 13), blob(1.6, 4.4, -1.3, -0.5, 17), blob(1.5, 5.8, 0.2, 0.2, 19)]),
      bark: 0x4e3d2c, leaf: [0.3, 0.5, 0.17],
    },
    // 棕榈 (palm): thin curved trunk with drooping fronds — riverside and Pudong boulevards
    palm: {
      trunk: (() => { const parts = []; for (let i = 0; i < 6; i++) parts.push(new THREE.CylinderGeometry(0.16 - i * 0.01, 0.19 - i * 0.01, 1.2, 6).translate(i * 0.05, 0.6 + i * 1.15, 0)); return merge(parts); })(),
      leaves: (() => { const parts = []; for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; const f = new THREE.BoxGeometry(0.5, 0.06, 2.6).translate(0, 0, 1.3); f.rotateX(0.55); f.rotateY(a); f.translate(0.3, 7, 0); parts.push(f); } parts.push(new THREE.IcosahedronGeometry(0.4, 0).translate(0.3, 7, 0)); return merge(parts); })(),
      bark: 0x7a6a52, leaf: [0.28, 0.5, 0.22],
    },
    // 银杏 (ginkgo): narrow upright cone; turns gold (we tint some instances yellow)
    ginkgo: {
      trunk: new THREE.CylinderGeometry(0.14, 0.22, 3.5, 6).translate(0, 1.75, 0),
      leaves: merge([jitter(new THREE.ConeGeometry(1.7, 5, 9, 2), 0.25, 23).translate(0, 5.3, 0), blob(1.3, 3.8, 0, 0, 29)]),
      bark: 0x5b4a38, leaf: [0.2, 0.55, 0.3],
    },
    // 竹 (bamboo clump): a bundle of thin green canes topped with feathery tufts — old town courtyards and parks
    bamboo: {
      trunk: (() => { const parts = []; for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.25 + (i % 3) * 0.2, h = 5 + (i % 4); parts.push(new THREE.CylinderGeometry(0.05, 0.06, h, 5).translate(0, h / 2, 0).rotateZ((i % 3 - 1) * 0.06).translate(Math.cos(a) * r, 0, Math.sin(a) * r)); } return merge(parts); })(),
      leaves: merge([blob(1.1, 5.6, 0.3, 0, 31), blob(1, 6.6, -0.3, 0.3, 37), blob(0.9, 7.4, 0, -0.2, 41), blob(0.9, 4.8, -0.4, -0.4, 43)]),
      bark: 0x5c7a32, leaf: [0.27, 0.5, 0.26],
    },
  };
}

// ---------------------------------------------------------------- placement
function frontage(b) {
  // all four street sides of a block, as segments [x0, z0, x1, z1, outward normal x, z]
  return [
    [b.x0, b.z0, b.x1, b.z0, 0, -1], [b.x0, b.z1, b.x1, b.z1, 0, 1],
    [b.x0, b.z0, b.x0, b.z1, -1, 0], [b.x1, b.z0, b.x1, b.z1, 1, 0],
  ];
}
// trees that belong to the street-tree layer (same spacing as world.js sidewalks, so they sit between its lamps)
function streetTreeSpecies(b) {
  if (b.dist === 'bund' || b.dist === 'nanjing') return null;
  if (b.cx > 0) return b.dist === 'lujiazui' || b.dist === 'cbd' ? 'ginkgo' : rnd() < 0.5 ? 'palm' : 'camphor';
  return null; // Puxi blocks already get street trees from world.js; we restyle those as plane trees instead
}

// distance from the kerb to the first wall behind it, measured with a ray at shop height (Infinity if there is none within 14 m)
const _o = new THREE.Vector3(), _d = new THREE.Vector3();
function wallDist(px, pz, nx, nz) {
  _o.set(px - nx * 0.3, CURB + 2, pz - nz * 0.3); _d.set(-nx, 0, -nz);
  const t = raycastWorld(_o, _d, 14); return t < 14 ? t + 0.3 : Infinity;
}
function shopFronts(scene) {
  const aw = [], stalls = [];
  for (const b of blocks) {
    const bk = `${Math.round(b.cx)},${Math.round(b.cz)}`;
    if (RESERVED.has(bk) || ARENAS.includes(bk)) continue;
    const shops = { nanjing: 0.9, oldtown: 0.75, shikumen: 0.55, hongkou: 0.5, commercial: 0.45, jingan: 0.3, resi: 0.2 }[b.dist];
    if (!shops) continue;
    for (const [x0, z0, x1, z1, nx, nz] of frontage(b)) {
      const ped = nz !== 0 && Math.abs((nz < 0 ? b.z0 : b.z1) - (PED_STREET + (nz < 0 ? 11 : -11))) < 1; // the Nanjing Rd pedestrian street side
      const len = Math.hypot(x1 - x0, z1 - z0), tx = (x1 - x0) / len, tz = (z1 - z0) / len;
      // awnings every 7 m along the frontage, hung on the actual wall
      for (let u = 9.5; u < len - 9; u += 7) {
        if (rnd() > (ped ? 0.95 : shops)) continue;
        const px = x0 + tx * u, pz = z0 + tz * u, wd = wallDist(px, pz, nx, nz);
        if (wd < 3.6 || wd > 12) continue;
        aw.push([px - nx * wd, pz - nz * wd, Math.atan2(nx, nz), rr(4.5, 6.2), pick(AWNING_COLS), rnd() < 0.5]);
      }
      // stalls back against the wall, at 4 m past each 8 m lamp/tree spot so they never sit on a trunk; clear of the pedestrian path at 2.6 m
      const nStall = b.dist === 'oldtown' ? 3 : b.dist === 'nanjing' ? (ped ? 4 : 1) : b.dist === 'shikumen' || b.dist === 'hongkou' ? 1 : 0;
      for (let k = 0; k < nStall; k++) {
        if (rnd() < 0.35) continue;
        const u = 12 + 8 * Math.floor(rnd() * Math.max(1, (len - 24) / 8)), px = x0 + tx * u, pz = z0 + tz * u, wd = wallDist(px, pz, nx, nz);
        if (wd < 4.6 || wd > 12) continue;
        stalls.push([px - nx * (wd - 0.8), pz - nz * (wd - 0.8), Math.atan2(nx, nz), pick(AWNING_COLS), pick(STALL_GOODS), rnd()]);
      }
    }
  }
  buildAwnings(scene, aw);
  buildStalls(scene, stalls);
  return { awnings: aw.length, stalls: stalls.length };
}

export function buildStreet(scene, instances) {
  const shop = shopFronts(scene); // first, so its wall rays don't hit the tree trunks added below
  const SP = species(), trees = { plane: [], camphor: [], palm: [], ginkgo: [], bamboo: [] };
  // 1) restyle world.js trees: Puxi street trees become plane trees, park trees mix camphor/ginkgo/bamboo, riverside -> palms
  for (const t of instances.tree) {
    const [x, z] = t, b = blocks.find((bb) => x > bb.x0 - 3 && x < bb.x1 + 3 && z > bb.z0 - 3 && z < bb.z1 + 3);
    let k;
    if (x > 75 && x < 90) k = 'palm';
    else if (b && (b.dist === 'park' || b.dist === 'square')) k = pick(['camphor', 'camphor', 'ginkgo', 'plane', 'bamboo']);
    else if (b && b.dist === 'oldtown') k = pick(['camphor', 'bamboo']);
    else k = x < 0 ? 'plane' : 'camphor';
    trees[k].push([x, z, t[2], rnd() * 6.3, rnd()]);
  }
  instances.tree.length = 0; // env.js no longer draws the generic tree
  // 2) 徐汇 (the old French Concession): rows of big plane trees every 9 m along both kerbs, their crowns meeting over the road
  for (const b of blocks) {
    if (!(b.cx < -430 && b.cz > 110)) continue;
    if (RESERVED.has(`${Math.round(b.cx)},${Math.round(b.cz)}`)) continue;
    const add = (x, z) => { if (!trees.plane.some((t) => Math.abs(t[0] - x) < 3 && Math.abs(t[1] - z) < 3)) trees.plane.push([x, z, rr(1.6, 1.85), rnd() * 6.3, rnd(), true]); };
    for (let x = b.x0 + 4.5; x < b.x1 - 2; x += 9) { add(x, b.z0 + 1.6); add(x, b.z1 - 1.6); }
    for (let z = b.z0 + 4.5; z < b.z1 - 2; z += 9) { add(b.x0 + 1.6, z); add(b.x1 - 1.6, z); }
  }
  // 3) Pudong street trees (world.js only plants them in Puxi)
  for (const b of blocks) {
    const k = streetTreeSpecies(b); if (!k) continue;
    if (RESERVED.has(`${Math.round(b.cx)},${Math.round(b.cz)}`)) continue;
    for (let x = b.x0 + 16; x < b.x1 - 4; x += 16) { trees[k].push([x, b.z0 + 2.2, rr(0.85, 1.1), rnd() * 6.3, rnd()]); trees[k].push([x, b.z1 - 2.2, rr(0.85, 1.1), rnd() * 6.3, rnd()]); }
    for (let z = b.z0 + 16; z < b.z1 - 4; z += 16) { trees[k].push([b.x0 + 2.2, z, rr(0.85, 1.1), rnd() * 6.3, rnd()]); trees[k].push([b.x1 - 2.2, z, rr(0.85, 1.1), rnd() * 6.3, rnd()]); }
  }
  let treeCount = 0;
  for (const k in trees) {
    const list = trees[k]; if (!list.length) continue; treeCount += list.length;
    const sp = SP[k], [h, sat, l] = sp.leaf;
    const place = ([x, z, sc, rot, , big], d) => {
      d.position.set(x, groundY(x, z), z); d.rotation.set(0, rot, 0); d.scale.setScalar(sc);
      if (big) { // tip the crown toward the street: the trunks rise from the kerb and arch over the carriageway
        const b = blocks.find((bb) => x >= bb.x0 - 1 && x <= bb.x1 + 1 && z >= bb.z0 - 1 && z <= bb.z1 + 1);
        if (b) {
          const e = [[x - b.x0, -1, 0], [b.x1 - x, 1, 0], [z - b.z0, 0, -1], [b.z1 - z, 0, 1]].sort((p, q) => p[0] - q[0])[0];
          const k = 0.34; // ~20°: at 1.6x scale the crown (about 10 m up) reaches ~3.5 m out over the carriageway
          d.quaternion.setFromEuler(new THREE.Euler(e[2] * k, 0, -e[1] * k)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot));
          d.scale.set(sc * 1.25, sc, sc * 1.25); // wider, flatter crowns
        }
      }
    };
    tiled(scene, sp.trunk, new THREE.MeshStandardMaterial({ color: sp.bark, roughness: 1 }), list, place, null);
    tiled(scene, sp.leaves, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }), list, place,
      ([, , , , v], col) => (k === 'ginkgo' && v < 0.35 ? col.setHSL(0.12 + v * 0.05, 0.75, 0.45) : col.setHSL(h + (v - 0.5) * 0.05, sat, l * (0.6 + v * 0.25))));
    for (const [x, z, sc] of list) if (k !== 'bamboo') addCircle(x, z, 0.3 * sc, 5);
  }
  return { trees: treeCount, ...shop };
}

// ---------------------------------------------------------------- awnings: a sloped canvas with a scalloped valance, striped or plain
function buildAwnings(scene, list) {
  if (!list.length) return;
  const stripeTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 8; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 8); g.fillStyle = 'rgba(255,255,255,0.35)'; for (let i = 0; i < 8; i++) g.fillRect(i * 8, 0, 4, 8);
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  // sloped canvas 1.6 m deep, from y=3.6 at the wall down to y=3.0, plus a 0.3 m valance and two thin support arms
  const mk = (w) => {
    const top = new THREE.PlaneGeometry(1, 1.65); top.rotateX(-Math.PI / 2 + 0.36); top.translate(0, 3.3, 0.78);
    const val = new THREE.PlaneGeometry(1, 0.3); val.translate(0, 2.88, 1.55);
    const uvs = (g, rep) => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * rep); };
    uvs(top, w / 0.5); uvs(val, w / 0.5);
    return [top, val];
  };
  const [top, val] = mk(5);
  const geo = (() => { const g = new THREE.BufferGeometry(); const a = top.toNonIndexed(), b = val.toNonIndexed(); const cat = (k, n) => { const out = new Float32Array(a.attributes[k].count * n + b.attributes[k].count * n); out.set(a.attributes[k].array); out.set(b.attributes[k].array, a.attributes[k].array.length); return out; }; g.setAttribute('position', new THREE.BufferAttribute(cat('position', 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(cat('normal', 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(cat('uv', 2), 2)); return g; })();
  const striped = list.filter((a) => a[5]), plain = list.filter((a) => !a[5]);
  for (const [group, map] of [[striped, stripeTex], [plain, null]]) {
    if (!group.length) continue;
    tiled(scene, geo, new THREE.MeshStandardMaterial({ color: 0xffffff, map, roughness: 0.9, side: THREE.DoubleSide }), group,
      ([x, z, yaw, w], d) => { d.position.set(x, groundY(x, z), z); d.rotation.set(0, yaw, 0); d.scale.set(w, 1, 1); }, (it, col) => col.set(it[4]));
  }
}

// ---------------------------------------------------------------- food stalls: cart, canopy on poles, goods, a steaming pot, a little lantern
function buildStalls(scene, list) {
  if (!list.length) return;
  const B = (w, h, dd, x, y, z) => new THREE.BoxGeometry(w, h, dd).translate(x, y, z);
  const cart = merge([B(2.2, 0.9, 1.1, 0, 0.55, 0), B(2.3, 0.06, 1.2, 0, 1.03, 0)]);
  const wheels = merge([new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12).rotateX(Math.PI / 2).rotateY(Math.PI / 2).translate(-1.15, 0.28, 0.3), new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12).rotateX(Math.PI / 2).rotateY(Math.PI / 2).translate(-1.15, 0.28, -0.3)]);
  const poles = merge([[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]].map(([x, z]) => new THREE.CylinderGeometry(0.03, 0.03, 1.5, 5).translate(x, 1.8, z)));
  const canopy = (() => { const g = new THREE.ConeGeometry(1.75, 0.55, 4, 1, true); g.rotateY(Math.PI / 4); g.scale(1, 1, 0.7); g.translate(0, 2.75, 0); return g; })();
  const goods = merge([B(0.4, 0.18, 0.3, -0.6, 1.15, 0.2), B(0.35, 0.22, 0.3, -0.15, 1.17, 0.25), B(0.4, 0.15, 0.3, 0.35, 1.13, 0.2), new THREE.SphereGeometry(0.09, 6, 4).translate(-0.4, 1.15, -0.25), new THREE.SphereGeometry(0.09, 6, 4).translate(-0.2, 1.15, -0.3)]);
  const pot = merge([new THREE.CylinderGeometry(0.28, 0.24, 0.32, 12).translate(0.75, 1.22, -0.15), new THREE.CylinderGeometry(0.3, 0.3, 0.03, 12).translate(0.75, 1.39, -0.15)]);
  const lantern = new THREE.SphereGeometry(0.16, 10, 8).scale(1, 1.2, 1).translate(0.95, 2.3, 0.55);
  const mats = {
    cart: new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.8 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.35 }),
    canopy: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }),
    goods: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }),
    lantern: new THREE.MeshStandardMaterial({ color: 0xd22a1a, emissive: 0xff3a1a, emissiveIntensity: 0.15 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 }),
  };
  mats.lantern.userData.nightGlow = 1.4; mats.lantern.userData.dayGlow = 0.15;
  const parts = [[cart, mats.cart, false], [wheels, mats.tire, false], [poles, mats.metal, false], [canopy, mats.canopy, 'canopy'], [goods, mats.goods, 'goods'], [pot, mats.metal, false], [lantern, mats.lantern, false]];
  for (const [geo, mat, tint] of parts) {
    tiled(scene, geo, mat, list, ([x, z, yaw], d) => { d.position.set(x, groundY(x, z), z); d.rotation.set(0, yaw, 0); d.scale.setScalar(1); },
      tint ? (it, col) => col.set(tint === 'canopy' ? it[3] : it[4]) : null, geo === canopy || geo === cart);
  }
  // stalls block movement and bullets like a crate (low enough to hide behind when crouched)
  for (const [x, z, yaw] of list) {
    const c = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw)), hx = 1.15 * c + 0.6 * sn, hz = 1.15 * sn + 0.6 * c;
    addBox(x - hx, x + hx, z - hz, z + hz, groundY(x, z) + 1.1);
  }
  G_steam.push(...list.map(([x, z, yaw]) => { const c = Math.cos(yaw), sn = Math.sin(yaw); return [x + 0.75 * c - 0.15 * sn, groundY(x, z) + 1.45, z - 0.75 * sn - 0.15 * c]; }));
}
// pots that steam (fx.js smoke is emitted from main loop when near)
export const G_steam = [];
