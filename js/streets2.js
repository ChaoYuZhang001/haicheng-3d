// Shanghai greenery: plane-tree tunnels in Xuhui, camphor in Puxi parks and compounds, ginkgo lines on Pudong avenues,
// planted medians on the wide Pudong roads. Instanced, tiled, and skipped entirely at quality 0.
import * as THREE from 'three';
import { blocks, CURB, groundY, addCircle, XR, ZR, BRIDGES, isPedEdge } from './world.js';
import { species } from './street.js';
import { G } from './state.js';

const wide = (a, b) => (b - a) >= 200; // the river crossing and the wide Pudong avenues

export function buildGreenery(scene) {
  const SP = species(), q = G.settings.quality || 0;
  const trees = { plane: [], camphor: [], ginkgo: [] };
  const shrub = [], flower = [], hedge = [];
  const add = (k, x, z, sc) => trees[k].push([x, z, sc, Math.random() * 6.3, Math.random()]);

  // 1) Xuhui plane-tree tunnels: extra big plane trees mid-sidewalk, crowns arch over the carriageway
  for (const b of blocks) {
    if (!(b.cx < -430 && b.cz > 110)) continue;
    for (let x = b.x0 + 9; x < b.x1 - 3; x += 18) { add('plane', x, b.z0 + 1.4, 1.9); add('plane', x, b.z1 - 1.4, 1.9); }
    for (let z = b.z0 + 9; z < b.z1 - 3; z += 18) { add('plane', b.x0 + 1.4, z, 1.9); add('plane', b.x1 - 1.4, z, 1.9); }
  }
  // 2) camphor in Puxi parks and inside residential compounds
  for (const b of blocks) {
    if (b.cx > 0) continue;
    if (b.dist === 'park' || b.dist === 'square') {
      const n = q ? 8 : 4;
      for (let k = 0; k < n; k++) add('camphor', b.cx + (Math.random() - 0.5) * b.w * 0.7, b.cz + (Math.random() - 0.5) * b.d * 0.7, 1.1 + Math.random() * 0.4);
    }
    if (b.dist === 'resi') {
      for (let k = 0; k < 6; k++) add('camphor', b.cx + (k % 3 - 1) * b.w * 0.28, b.cz + (k < 3 ? -1 : 1) * b.d * 0.3, 0.9);
    }
  }
  // 3) ginkgo lines on Pudong avenues, one in three turning gold
  for (const b of blocks) {
    if (b.cx < 100 || b.dist === 'docks' || b.dist === 'park') continue;
    const step = q ? 20 : 40;
    for (let x = b.x0 + 10; x < b.x1 - 4; x += step) { add('ginkgo', x, b.z0 + 1.4, 1); add('ginkgo', x, b.z1 - 1.4, 1); }
    for (let z = b.z0 + 10; z < b.z1 - 4; z += step) { add('ginkgo', b.x0 + 1.4, z, 1); add('ginkgo', b.x1 - 1.4, z, 1); }
  }
  // 4) planted medians on wide Pudong roads: shrubs, flowers and low hedges down the centre
  const span = (a, b, fn) => { for (let u = a + 14; u < b - 14; u += q ? 4 : 8) fn(u); };
  for (const x of XR) {
    if (x < 100) continue;
    for (let k = 0; k < ZR.length - 1; k++) {
      if (!wide(ZR[k], ZR[k + 1])) continue;
      const z0 = ZR[k] + 11, z1 = ZR[k + 1] - 11;
      span(z0, z1, (z) => { shrub.push([x, z]); if (q && (z | 0) % 8 < 4) flower.push([x + 0.7, z + 1.2]); });
      hedge.push([x, (z0 + z1) / 2, 1.2, z1 - z0 - 30, 0]);
    }
  }
  for (const z of ZR) {
    for (let i = 0; i < XR.length - 1; i++) {
      const a = XR[i], c = XR[i + 1];
      if (!wide(a, c) || isPedEdge(z, a, c) || (a === -100 && !BRIDGES.includes(z))) continue;
      const x0 = a + 11, x1 = c - 11;
      span(x0, x1, (x) => { shrub.push([x, z]); if (q && (x | 0) % 8 < 4) flower.push([x + 1.2, z + 0.7]); });
      hedge.push([(x0 + x1) / 2, z, x1 - x0 - 30, 1.2, 0]);
    }
  }

  // one InstancedMesh per species part for the whole city: few draw calls, and instancing stays cheap at quality 0
  const mesh = (geo, mat, list, place, tint, shadow = true) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length), d = new THREE.Object3D(), col = new THREE.Color();
    list.forEach((it, i) => { place(it, d); d.updateMatrix(); m.setMatrixAt(i, d.matrix); if (tint) m.setColorAt(i, tint(it, col)); });
    m.castShadow = shadow; m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
  };
  const place = ([x, z, sc, rot], d) => { d.position.set(x, groundY(x, z) - CURB, z); d.rotation.set(0, rot, 0); d.scale.setScalar(sc); };
  let n = 0;
  for (const k in trees) {
    const list = trees[k]; if (!list.length) continue; n += list.length;
    const sp = SP[k], [h, sat, l] = sp.leaf;
    mesh(sp.trunk, new THREE.MeshStandardMaterial({ color: sp.bark, roughness: 1 }), list, place, null);
    mesh(sp.leaves, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }), list, place,
      ([, , , , v], col) => (k === 'ginkgo' && v < 0.33 ? col.setHSL(0.12 + v * 0.05, 0.75, 0.45) : col.setHSL(h + (v - 0.5) * 0.05, sat, l * (0.6 + v * 0.25))));
    for (const [x, z, sc] of list) addCircle(x, z, 0.25 * sc, 4);
  }
  if (shrub.length) mesh(new THREE.IcosahedronGeometry(0.55, 0), new THREE.MeshStandardMaterial({ color: 0x3d6b2e, roughness: 1, flatShading: true }),
    shrub, ([x, z], d) => { d.position.set(x, groundY(x, z) + 0.35, z); d.scale.set(1, 0.7, 1); }, null, false);
  if (flower.length) mesh(new THREE.SphereGeometry(0.22, 5, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
    flower, ([x, z], d) => { d.position.set(x, groundY(x, z) + 0.25, z); }, (it, col) => col.setHSL(((it[0] * 7 + it[1]) % 360 + 360) % 360 / 360 * 0.12, 0.7, 0.55), false);
  if (hedge.length) mesh(new THREE.BoxGeometry(1, 0.7, 1), new THREE.MeshStandardMaterial({ color: 0x2f5a28, roughness: 1 }),
    hedge, ([x, z, w, d], o) => { o.position.set(x, groundY(x, z) + 0.35, z); o.scale.set(w, 1, d); }, null, false);
  return { trees: n, shrubs: shrub.length, flowers: flower.length, hedges: hedge.length };
}

export const plugin = { name: 'streets2', build(scene) { if (!/nogreen/.test(location.search)) G.greenStats = buildGreenery(scene); } };
