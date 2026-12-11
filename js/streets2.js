// Shanghai greenery: plane-tree tunnels in Xuhui, camphor in Puxi parks and compounds, ginkgo lines on Pudong avenues,
// planted medians on the wide Pudong roads. Instanced, tiled, and skipped entirely at quality 0.
import * as THREE from 'three';
import { blocks, CURB, groundY, addCircle, XR, ZR, M, Builder, isPedEdge, ROAD_HALF } from './world.js';
import { species } from './street.js';
import { G } from './state.js';
import { registerLongtang, buildLongtang } from './longtang.js';

// ax 'x' = road runs along x at z=c, from a0 to a1
const MEDIANS = [['x', -110, 100, 650], ['z', 540, -440, 440]];
const GRID = { x: XR, z: ZR }; // positions along a road of that axis (its junctions)
const CROSS = { x: ZR, z: XR }; // where roads of that axis lie (z of x-roads, x of z-roads)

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
  // 4) planted medians on the Pudong boulevards (世纪大道 z=-110 and the x=540 avenue): low hedge, shrubs, flowers
  for (const [ax, c, a0, a1] of MEDIANS) {
    for (let k = 0; k < GRID[ax].length - 1; k++) {
      const p0 = GRID[ax][k] + 11, p1 = GRID[ax][k + 1] - 11;
      if (p0 < a0 || p1 > a1) continue;
      const at = (u, o = 0) => (ax === 'x' ? [u, c + o] : [c + o, u]);
      for (let u = p0 + 14; u < p1 - 14; u += q ? 4 : 8) { shrub.push(at(u)); if (q && (u | 0) % 8 < 4) flower.push(at(u + 2, 0.35)); }
      const m = (p0 + p1) / 2, len = p1 - p0 - 26;
      hedge.push(ax === 'x' ? [m, c, len, 1.2] : [c, m, 1.2, len]);
    }
  }

  // one InstancedMesh per species part for the whole city: few draw calls, and instancing stays cheap at quality 0
  const mesh = (geo, mat, list, place, tint, shadow = true) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length), d = new THREE.Object3D(), col = new THREE.Color();
    list.forEach((it, i) => { place(it, d); d.updateMatrix(); m.setMatrixAt(i, d.matrix); if (tint) m.setColorAt(i, tint(it, col)); });
    m.castShadow = shadow; m.receiveShadow = true; m.frustumCulled = false; m.name = 'streets2-green'; scene.add(m);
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
    shrub, ([x, z], d) => { d.position.set(x, groundY(x, z) + 0.75, z); d.scale.set(1, 0.8, 1); }, null, false);
  if (flower.length) mesh(new THREE.SphereGeometry(0.22, 5, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
    flower, ([x, z], d) => { d.position.set(x, groundY(x, z) + 0.6, z); }, (it, col) => col.setHSL(((it[0] * 7 + it[1]) % 360 + 360) % 360 / 360 * 0.12, 0.7, 0.55), false);
  if (hedge.length) mesh(new THREE.BoxGeometry(1, 0.7, 1), new THREE.MeshStandardMaterial({ color: 0x2f5a28, roughness: 1 }),
    hedge, ([x, z, w, d], o) => { o.position.set(x, groundY(x, z) + 0.25, z); o.scale.set(w, 0.7, d); }, null, false);
  return { trees: n, shrubs: shrub.length, flowers: flower.length, hedges: hedge.length };
}

export const plugin = {
  name: 'streets2',
  preCity() { registerLongtang(); },
  build(scene) {
    if (!/nogreen/.test(location.search)) G.greenStats = buildGreenery(scene);
    G.roadStats = buildRoadPaint(scene);
    G.longtangStats = buildLongtang(scene);
  },
};


// ---------------------------------------------------------------- road paint: bus lanes, stop lines, junction zebras, road-name signs
// Roads: along x at z = ZR[k], along z at x = XR[i]. Traffic keeps right: moving along f, its lanes lie on r = (-f.z, f.x).
const BUS = [['x', 0, -760, -100], ['x', -110, 100, 650], ['z', -430, -440, 440]]; // 延安东路, 世纪大道, a Puxi north-south artery
const NAMES = [ // [axis, coord, from, to, name]
  ['z', -100, -800, 800, '中山东一路'], ['x', -110, -440, -100, '南京东路'], ['x', 0, -800, -100, '延安东路'],
  ['x', -110, 100, 800, '世纪大道'], ['x', 110, -800, -210, '淮海中路'], ['z', -650, 110, 800, '衡山路'],
];
const PUXI_X = ['北京东路', '九江路', '福州路', '金陵东路', '复兴东路', '方浜中路', '中华路', '人民路'];
const PUDONG_X = ['银城中路', '张杨路', '浦东大道', '东方路', '崂山路', '商城路'];
function roadName(ax, c, at) {
  const n = NAMES.find(([a, cc, f, t]) => a === ax && cc === c && at > f && at < t);
  if (n) return n[4];
  const list = (ax === 'x' ? at : c) < 0 ? PUXI_X : PUDONG_X, i = (CROSS[ax].indexOf(c) * 7 + 3) % list.length;
  return list[i];
}
const segExists = (ax, c, a, b) => (ax === 'x' ? !(a === -100 && !BRIDGES_Z.includes(c)) && !isPedEdge(c, a, b) : true);
const BRIDGES_Z = [-550, 330];

function quadUp(B, near, far, r, hw, y, uv = [0, 0, 1, 1]) {
  // flat quad from `near` to `far` (x,z points), half width hw along r, a bit above the asphalt
  const p = (q, s) => [q[0] + r[0] * s, groundY(q[0] + r[0] * s, q[1] + r[1] * s) + y, q[1] + r[1] * s];
  const a = p(near, hw), b = p(near, -hw), c = p(far, -hw), d = p(far, hw);
  const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); // y of (b-a)x(c-a)
  if (ny > 0) B.quad(a, b, c, d, [0, 1, 0], uv[0], uv[1], uv[2], uv[3]);
  else B.quad(b, a, d, c, [0, 1, 0], uv[2], uv[1], uv[0], uv[3]); // reversed winding, same uv per corner
}

function busText() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#8f2a24'; g.fillRect(0, 0, 64, 1024);
  g.fillStyle = '#f2efe6'; g.font = 'bold 50px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.scale(1, 1.9); // road text is stretched along the lane so it reads from a low driver's eye
  ['用', '专', '交', '公'].forEach((ch, i) => g.fillText(ch, 32, (330 + i * 100) / 1.9)); // read from an approaching car
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
function junctionTex(q) {
  const N = q ? 256 : 128, k = N / 22, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  g.fillStyle = '#3a3b3d'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < N * 18; i++) { const v = 40 + Math.random() * 40; g.fillStyle = `rgba(${v},${v},${v + 3},0.5)`; g.fillRect(Math.random() * N, Math.random() * N, 2, 2); }
  // zebra: 0.45 m bars, 0.6 m gaps, 3 m long, 0.4 m in from each edge, worn a little
  g.fillStyle = '#e9e7df';
  for (let u = 0.8; u < 21.2; u += 1.05) {
    const a = u * k, w = 0.45 * k, l = 3 * k, o = 0.4 * k;
    g.globalAlpha = 0.8 + Math.random() * 0.2;
    g.fillRect(a, o, w, l); g.fillRect(a, N - o - l, w, l); g.fillRect(o, a, l, w); g.fillRect(N - o - l, a, l, w);
  }
  // dashed left-turn guide arcs across the box
  g.globalAlpha = 0.55; g.strokeStyle = '#e9e7df'; g.lineWidth = Math.max(1, 0.15 * k); g.setLineDash([1.2 * k, 1.2 * k]);
  for (const [cx, cy, a0] of [[0, 0, 0], [N, 0, Math.PI / 2], [N, N, Math.PI], [0, N, -Math.PI / 2]]) { g.beginPath(); g.arc(cx, cy, 13.5 * k, a0, a0 + Math.PI / 2); g.stroke(); }
  g.globalAlpha = 1; g.setLineDash([]);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function buildRoadPaint(scene) {
  const q = G.settings.quality || 0, y = 0.035;
  const bus = new Builder(), stop = new Builder();
  const along = (ax) => GRID[ax].map((p, i) => i ? [GRID[ax][i - 1], p] : null).filter(Boolean);
  const right = (ax) => (ax === 'x' ? [0, 1] : [1, 0]); // width direction of a road of that axis
  // bus lanes: the kerbside lane, painted red with 公交专用, on both approaches
  for (const [ax, c, a0, a1] of BUS) {
    const r = right(ax);
    for (const [a, b] of along(ax)) {
      if (b < a0 || a > a1 || !segExists(ax, c, a, b)) continue;
      const u0 = Math.max(a, a0) + 11, u1 = Math.min(b, a1) - 11;
      for (const sgn of [-1, 1]) {
        const off = 8.2 * sgn;
        const pt = (u) => ax === 'x' ? [u, c + off] : [c + off, u];
        // traffic keeps right: the +z lane of an x road runs +x, the +x lane of a z road runs -z.
        // v runs with travel and u from the driver's left to right, so the text is upright and unmirrored for them.
        const dir = ax === 'x' ? sgn : -sgn, f = ax === 'x' ? [dir, 0] : [0, dir];
        quadUp(bus, pt(dir > 0 ? u0 : u1), pt(dir > 0 ? u1 : u0), [f[1], -f[0]], 1.7, y, [0, 0, 1, (u1 - u0) / 30]);
      }
    }
  }
  // stop lines 0.3 m before each junction, across the lanes that approach it (traffic keeps right; see vehicles.js lanePoint)
  for (const ax of ['x', 'z']) for (const c of CROSS[ax]) {
    const r = right(ax), side = ax === 'x' ? 1 : -1; // +x travel uses the +z half; +z travel uses the -x half
    for (const [a, b] of along(ax)) {
      if (!segExists(ax, c, a, b) || (a === -100)) continue;
      const pt = (u, o) => (ax === 'x' ? [u, c + o] : [c + o, u]);
      quadUp(stop, pt(b - ROAD_HALF - 0.8, 5.6 * side), pt(b - ROAD_HALF - 0.3, 5.6 * side), r, 5, y + 0.005);
      quadUp(stop, pt(a + ROAD_HALF + 0.3, -5.6 * side), pt(a + ROAD_HALF + 0.8, -5.6 * side), r, 5, y + 0.005);
    }
  }
  const mesh = (B, mat) => { if (B.empty) return; const m = new THREE.Mesh(B.geometry(), mat); m.name = 'streets2-paint'; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); };
  mesh(bus, new THREE.MeshStandardMaterial({ color: 0xffffff, map: busText(), roughness: 0.85 }));
  mesh(stop, new THREE.MeshBasicMaterial({ color: 0xf2efe6 }));
  // junction boxes: replace the plain junction texture with one that has real zebra bars
  if (M.junction) M.junction.map = junctionTex(q);
  const signs = buildRoadSigns(scene, q);
  return { bus: bus.p.length / 12, stop: stop.p.length / 12, signs };
}

// blue road-name boards on a pole at one corner of each junction: names in one atlas texture, boards merged into one mesh
function buildRoadSigns(scene, q) {
  const items = [];
  for (const ax of ['x', 'z']) for (const c of CROSS[ax]) {
    for (const [j, p] of GRID[ax].entries()) {
      if (Math.abs(ax === 'x' ? p : c) < 90) continue; // no corners in the river
      if (ax === 'x' && c === -110 && p > -430 && p < -100) continue; // the pedestrian street has no traffic corners
      if (!q && (CROSS[ax].indexOf(c) + j) % 2) continue; // quality 0: every other junction
      const corner = ax === 'x' ? [p + 12.6, c - 12.6] : [c - 12.6, p + 12.6];
      items.push([corner[0], corner[1], ax, roadName(ax, c, p)]);
    }
  }
  const names = [...new Set(items.map((it) => it[3]))], RW = 256, RH = 64;
  const cv = document.createElement('canvas'); cv.width = RW; cv.height = RH * names.length; const g = cv.getContext('2d');
  names.forEach((n, i) => {
    const y = i * RH; g.fillStyle = '#1d4e89'; g.fillRect(0, y, RW, RH); g.strokeStyle = '#f2efe6'; g.lineWidth = 4; g.strokeRect(4, y + 4, RW - 8, RH - 8);
    g.fillStyle = '#f2efe6'; g.font = 'bold 32px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, RW / 2, y + RH / 2 + 2);
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const B = new Builder(), poles = new Builder();
  for (const [x, z, ax, n] of items) {
    const i = names.indexOf(n), v0 = 1 - (i + 1) / names.length, v1 = 1 - i / names.length, y0 = groundY(x, z) + 2.9, y1 = y0 + 0.65;
    // board faces along the road it names (readable from that road), both sides
    const [ux, uz] = ax === 'x' ? [1.3, 0] : [0, 1.3], [nx, nz] = ax === 'x' ? [0, 1] : [1, 0];
    const L = [x - ux, z - uz], R = [x + ux, z + uz];
    B.quad([L[0], y0, L[1]], [R[0], y0, R[1]], [R[0], y1, R[1]], [L[0], y1, L[1]], [nx, 0, nz], 0, v0, 1, v1);
    B.quad([R[0], y0, R[1]], [L[0], y0, L[1]], [L[0], y1, L[1]], [R[0], y1, R[1]], [-nx, 0, -nz], 0, v0, 1, v1);
    poles.walls(x, z, 0.1, 0.1, groundY(x, z), 3.6);
  }
  const m = new THREE.Mesh(B.geometry(), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })); m.name = 'streets2-signs';
  const pm = new THREE.Mesh(poles.geometry(), new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.5, metalness: 0.6 })); pm.name = 'streets2-poles';
  for (const o of [m, pm]) { o.matrixAutoUpdate = false; o.updateMatrix(); scene.add(o); }
  return items.length;
}
