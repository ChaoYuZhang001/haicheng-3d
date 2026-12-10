// Hand-made landmarks inspired by Shanghai's skyline
import * as THREE from 'three';
import { addBox, addCircle, bld, upturnedRoof, M, CURB, WATER_Y, signs } from './world.js';
import { signTex } from './textures.js';

const std = (o) => new THREE.MeshStandardMaterial(o);
function add(scene, geo, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m;
}
export const beacons = []; // blinking aircraft lights

// ---- 明珠塔 (TV tower with pink spheres)
function pearlTower(scene, x, z) {
  const pink = std({ color: 0xd2386c, roughness: 0.25, metalness: 0.5, emissive: 0xff3d7f, emissiveIntensity: 0 });
  pink.userData.nightGlow = 0.55;
  const steel = std({ color: 0xc8ccd2, roughness: 0.35, metalness: 0.8 });
  const g = new THREE.Group(); g.position.set(x, CURB, z); scene.add(g);
  const m = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = true; g.add(o); return o; };
  // three main columns
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    m(new THREE.CylinderGeometry(3.2, 3.6, 175, 16), steel, Math.cos(a) * 6, 87.5, Math.sin(a) * 6);
    const leg = m(new THREE.CylinderGeometry(1.6, 2.2, 70, 10), steel, Math.cos(a) * 22, 30, Math.sin(a) * 22);
    leg.rotation.set(Math.sin(a) * 0.33, 0, -Math.cos(a) * 0.33);
  }
  m(new THREE.SphereGeometry(25, 32, 24), pink, 0, 62, 0);
  for (let k = 0; k < 5; k++) m(new THREE.SphereGeometry(6, 16, 12), pink, 0, 105 + k * 14, 0);
  m(new THREE.SphereGeometry(14, 28, 20), pink, 0, 180, 0);
  m(new THREE.CylinderGeometry(2.6, 3.2, 30, 12), steel, 0, 205, 0);
  m(new THREE.SphereGeometry(5, 16, 12), pink, 0, 222, 0);
  m(new THREE.CylinderGeometry(0.6, 1.5, 55, 8), steel, 0, 252, 0);
  // steel rings
  for (const [y, r] of [[62, 25.5], [180, 14.5]]) { const t = m(new THREE.TorusGeometry(r, 0.5, 6, 48), steel, 0, y, 0); t.rotation.x = Math.PI / 2; }
  beacons.push(new THREE.Vector3(x, 280, z));
  addCircle(x, z, 12, 300);
  for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; addCircle(x + Math.cos(a) * 36, z + Math.sin(a) * 36, 3, 40); }
  bld('grass').top(x, z, 90, 90, CURB + 0.03);
}

// ---- 中心大厦 (twisting tower)
function twistTower(scene, x, z, h = 420) {
  const geo = new THREE.CylinderGeometry(1, 1, h, 3, 40, true);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + h / 2, t = y / h;
    const ang = Math.atan2(p.getZ(i), p.getX(i)) + t * Math.PI * 0.67;
    const r = 30 * (1 - 0.55 * t) * (1 + 0.12 * Math.cos(3 * (ang - t * Math.PI * 0.67)));
    p.setXYZ(i, Math.cos(ang) * r, y, Math.sin(ang) * r);
  }
  // smooth the triangle into rounded shape by using more radial segments
  const geo2 = new THREE.CylinderGeometry(1, 1, h, 48, 60, true);
  const q = geo2.attributes.position, uv = geo2.attributes.uv;
  for (let i = 0; i < q.count; i++) {
    const y = q.getY(i) + h / 2, t = y / h, a = Math.atan2(q.getZ(i), q.getX(i));
    const tw = t * Math.PI * 0.67;
    const tri = Math.cos(3 * (a - tw));
    let r = 34 * (1 - 0.5 * t) * (0.86 + 0.14 * tri);
    if (Math.abs(((a - tw) % (Math.PI * 2 / 3) + Math.PI * 2) % (Math.PI * 2 / 3) - 0.05) < 0.06) r *= 0.93; // notch
    q.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
    uv.setXY(i, uv.getX(i) * 14, (y / 14));
  }
  geo2.computeVertexNormals();
  const t = M.glass.clone(); t.map = M.glass.map.clone(); t.emissiveMap = M.glass.emissiveMap.clone();
  t.color = new THREE.Color(0xc9dcea); t.userData.nightGlow = 1.1;
  add(scene, geo2, t, x, CURB, z);
  const cap = new THREE.CylinderGeometry(2, 34 * 0.5 * 0.9, 18, 24);
  add(scene, cap, M.dark, x, CURB + h + 9, z);
  beacons.push(new THREE.Vector3(x, CURB + h + 20, z));
  addCircle(x, z, 30, h);
  building2(scene, x, z, 80, 80, 14);
}
function building2(scene, x, z, w, d, h) {
  bld('stone').walls(x, z, w, d, CURB, h, [16, 14]); bld('roof').top(x, z, w, d, CURB + h);
  addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h);
}

// ---- 金融中心 (tapered tower with trapezoid hole)
function openerTower(scene, x, z, h = 360) {
  const geo = new THREE.BoxGeometry(1, 1, 1, 1, 30, 1);
  const p = geo.attributes.position, uv = geo.attributes.uv, n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5, y = t * h;
    const wx = 50 * (1 - 0.82 * t) + 8, wz = 50 * (1 - 0.15 * t);
    p.setXYZ(i, p.getX(i) * wx, y, p.getZ(i) * wz);
  }
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)) > 0.5;
    uv.setXY(i, uv.getX(i) * (nx ? 3.1 : 1.5), p.getY(i) / 14);
  }
  geo.computeVertexNormals();
  const mat = M.glass2.clone(); mat.color = new THREE.Color(0xd8e6ef);
  const mesh = add(scene, geo, mat, x, CURB, z);
  // the "opening" at the top: dark trapezoid panel on both faces
  const hole = std({ color: 0x0b1420, roughness: 0.3, emissive: 0x1d6bff, emissiveIntensity: 0 });
  hole.userData.nightGlow = 1.3;
  for (const s of [-1, 1]) {
    const pl = add(scene, new THREE.PlaneGeometry(10, 26), hole, x, CURB + h - 22, z + s * (50 * 0.85 / 2 + 0.6), false);
    if (s < 0) pl.rotation.y = Math.PI;
  }
  beacons.push(new THREE.Vector3(x, CURB + h + 4, z));
  addBox(x - 29, x + 29, z - 25, z + 25, h);
  return mesh;
}

// ---- 金茂 (pagoda-like stepped tower)
function pagodaTower(scene, x, z) {
  let y = CURB, w = 36;
  const mat = M.office.clone(); mat.color = new THREE.Color(0xa9b4bd);
  const fin = std({ color: 0xb8c2c9, metalness: 0.8, roughness: 0.3 });
  for (let k = 0; k < 16; k++) {
    const h = k < 8 ? 18 - k * 0.8 : 11 - (k - 8) * 0.8;
    const g = new THREE.BoxGeometry(w, h, w);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 16, uv.getY(i) * h / 14);
    add(scene, g, mat, x, y + h / 2, z);
    add(scene, new THREE.BoxGeometry(w + 2.4, 0.8, w + 2.4), fin, x, y + h, z);
    y += h; w *= k < 8 ? 0.975 : 0.93;
  }
  add(scene, new THREE.ConeGeometry(w * 0.7, 30, 4), fin, x, y + 15, z).rotation.y = Math.PI / 4;
  add(scene, new THREE.CylinderGeometry(0.3, 0.8, 30, 6), fin, x, y + 45, z);
  beacons.push(new THREE.Vector3(x, y + 60, z));
  addBox(x - 18, x + 18, z - 18, z + 18, y);
  building2(scene, x, z + 30, 60, 20, 12);
}

// ---- Customs house clock tower & Peace-hotel-like green pyramid on the Bund
function bundLandmarks(scene) {
  const stone = M.stone, green = std({ color: 0x3f7f6a, roughness: 0.5, metalness: 0.3 });
  // customs house at (-127,-165)
  const cx = -135, cz = -165;
  bld('stone').walls(cx, cz, 34, 70, CURB, 30, [16, 14]); bld('roof').top(cx, cz, 34, 70, CURB + 30);
  bld('stone').walls(cx, cz, 16, 16, CURB + 30, 26, [16, 14]); bld('roof').top(cx, cz, 16, 16, CURB + 56);
  // stepped colliders, so the roof terrace (reached by the lift in chapter 9) can be walked on
  addBox(cx - 17, cx + 17, cz - 35, cz + 35, CURB + 30);
  addBox(cx - 8, cx + 8, cz - 8, cz + 8, CURB + 56);
  addCircle(cx, cz, 5.5, CURB + 74);
  // a knee-high parapet round the roof terrace (low enough that a rifle shot from a few metres back clears it)
  for (const [x, z, w, d] of [[cx + 16.75, cz, 0.5, 70], [cx - 16.75, cz, 0.5, 70], [cx, cz + 34.75, 34, 0.5], [cx, cz - 34.75, 34, 0.5]]) {
    add(scene, new THREE.BoxGeometry(w, 0.6, d), stone, x, CURB + 30.3, z);
    addBox(x - w / 2, x + w / 2, z - d / 2, z + d / 2, CURB + 30.6, CURB + 29.8);
  }
  // clock faces
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#efe6c8'; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.fill();
  g.strokeStyle = '#2b2620'; g.lineWidth = 8; g.stroke();
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.fillStyle = '#2b2620'; g.fillRect(128 + Math.cos(a) * 95 - 5, 128 + Math.sin(a) * 95 - 5, 10, 10); }
  const clockTex = new THREE.CanvasTexture(c); clockTex.colorSpace = THREE.SRGBColorSpace;
  const faceMat = std({ map: clockTex, emissive: 0xffe6a0, emissiveMap: clockTex, emissiveIntensity: 0 }); faceMat.userData.nightGlow = 0.6;
  const hands = [];
  for (const [dx, dz, ry] of [[8.05, 0, Math.PI / 2], [-8.05, 0, -Math.PI / 2], [0, 8.05, 0], [0, -8.05, Math.PI]]) {
    const f = add(scene, new THREE.CircleGeometry(5, 32), faceMat, cx + dx, CURB + 48, cz + dz, false); f.rotation.y = ry;
    const hg = new THREE.Group(); hg.position.copy(f.position); hg.rotation.y = ry; scene.add(hg);
    const hm = std({ color: 0x1b1814 });
    const hr = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3, 0.1), hm); hr.geometry.translate(0, 1.4, 0.06);
    const mn = new THREE.Mesh(new THREE.BoxGeometry(0.25, 4.2, 0.1), hm); mn.geometry.translate(0, 2, 0.08);
    hg.add(hr, mn); hands.push([hr, mn]);
  }
  add(scene, new THREE.CylinderGeometry(4, 6, 10, 8), stone, cx, CURB + 61, cz);
  add(scene, new THREE.ConeGeometry(3, 8, 8), green, cx, CURB + 70, cz);
  // peace hotel at (-127,-275)
  const px = -135, pz = -275;
  bld('stone').walls(px, pz, 34, 70, CURB, 46, [16, 14]); bld('roof').top(px, pz, 34, 70, CURB + 46);
  bld('stone').walls(px, pz, 14, 14, CURB + 46, 14, [16, 14]);
  add(scene, new THREE.ConeGeometry(11, 16, 4), green, px, CURB + 68, pz).rotation.y = Math.PI / 4;
  addBox(px - 17, px + 17, pz - 35, pz + 35, CURB + 46);
  addBox(px - 7, px + 7, pz - 7, pz + 7, CURB + 60);
  addCircle(px, pz, 6, CURB + 76);
  return hands;
}

// ---- People's square: museum + fountain
function peopleSquare(scene) {
  const x = -485, z = -55;
  const mat = M.stone;
  add(scene, new THREE.BoxGeometry(44, 12, 44), mat, x, CURB + 6, z);
  add(scene, new THREE.CylinderGeometry(20, 24, 18, 48), mat, x, CURB + 21, z);
  add(scene, new THREE.CylinderGeometry(25, 20, 3, 48), mat, x, CURB + 31.5, z);
  addBox(x - 22, x + 22, z - 22, z + 22, 33);
}

// ---- Expo China pavilion (red inverted pyramid)
function expoPavilion(scene) {
  const x = 155, z = 385;
  const red = std({ color: 0xb3221c, roughness: 0.55, emissive: 0xff2a1a, emissiveIntensity: 0 }); red.userData.nightGlow = 0.25;
  for (const [dx, dz] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) add(scene, new THREE.BoxGeometry(10, 33, 10), red, x + dx, CURB + 16.5, z + dz);
  for (let k = 0; k < 7; k++) {
    const w = 38 + k * 6;
    add(scene, new THREE.BoxGeometry(w, 3.2, w), red, x, CURB + 33 + k * 3.4, z);
    add(scene, new THREE.BoxGeometry(w + 1, 0.4, w + 1), M.dark, x, CURB + 34.8 + k * 3.4, z, false);
  }
  for (const [dx, dz] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) addBox(x + dx - 5, x + dx + 5, z + dz - 5, z + dz + 5, 60);
}

// ---- Yu-garden teahouse in a pond with zigzag bridge
function teahouse(scene) {
  const x = -155, z = 275;
  const water = std({ color: 0x2f5b55, roughness: 0.1, metalness: 0.3 });
  const pond = add(scene, new THREE.PlaneGeometry(80, 80), water, x, CURB + 0.05, z, false); pond.rotation.x = -Math.PI / 2;
  bld('stone').walls(x, z, 80, 80, 0, CURB + 0.7, [16, 14]);
  // teahouse
  bld('redWood').walls(x, z, 16, 16, CURB, 6, [16, 14]);
  upturnedRoof(x, z, 20, 20, CURB + 6, 3.5);
  bld('redWood').walls(x, z, 11, 11, CURB + 9.5, 3, [16, 14]);
  upturnedRoof(x, z, 14, 14, CURB + 12.5, 3.2);
  addBox(x - 8, x + 8, z - 8, z + 8, 16);
  // zigzag bridge from south edge to teahouse
  const pts = [[x, z + 40], [x + 8, z + 32], [x - 4, z + 22], [x + 4, z + 14], [x, z + 8]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az), m = add(scene, new THREE.BoxGeometry(3, 0.4, len), M.white, (ax + bx) / 2, CURB + 0.6, (az + bz) / 2);
    m.rotation.y = Math.atan2(bx - ax, bz - az);
  }
  // rocks walls of the pond except bridge cannot be walked: colliders for pond with gaps not needed -> pond is shallow, walkable.
  signs.push({ text: '湖心亭', x, z: z + 8.3, y: CURB + 5, rot: 0, color: '#ffbf3d', vertical: false, h: 2 });
  // gate
  signs.push({ text: '豫园', x: x, z: z + 40.6, y: CURB + 1.2, rot: 0, color: '#ff4033', vertical: false, h: 3 });
}

// ---- Lujiazui pedestrian ring (circular skywalk)
function skyRing(scene) {
  const x = 210, z = -110;
  const ring = add(scene, new THREE.TorusGeometry(30, 2.2, 6, 64), std({ color: 0xd6dde3, metalness: 0.7, roughness: 0.3 }), x, 9, z);
  ring.rotation.x = Math.PI / 2;
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; add(scene, new THREE.CylinderGeometry(0.8, 0.8, 9, 8), M.dark, x + Math.cos(a) * 30, 4.5, z + Math.sin(a) * 30); addCircle(x + Math.cos(a) * 30, z + Math.sin(a) * 30, 0.9, 9); }
}

export function buildLandmarks(scene) {
  pearlTower(scene, 155, -165);
  pagodaTower(scene, 265, -165);
  twistTower(scene, 265, -275);
  openerTower(scene, 375, -165);
  const hands = bundLandmarks(scene);
  peopleSquare(scene);
  expoPavilion(scene);
  teahouse(scene);
  skyRing(scene);
  return { hands };
}

// big neon billboards on Lujiazui towers facing the Bund
export function makeSigns(scene) {
  const extra = [
    { text: '海城欢迎你', x: 96, z: -440, y: 30, rot: -Math.PI / 2, color: '#00e5ff', vertical: false, h: 8 },
  ];
  const all = signs.concat(extra);
  const cache = new Map();
  for (const s of all) {
    const k = s.text + s.color + s.vertical;
    if (!cache.has(k)) {
      const { tex, aspect } = signTex(s.text, s.color, s.vertical);
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.5 });
      mat.userData.nightGlow = 2.2; mat.userData.dayGlow = 0.25;
      cache.set(k, { mat, aspect });
    }
    const { mat, aspect } = cache.get(k);
    const h = s.h, w = s.vertical ? h * aspect : h * aspect;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(s.x, s.y + h / 2, s.z); m.rotation.y = s.rot; scene.add(m);
  }
}
