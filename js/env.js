// Sky, sun, water, day/night cycle, instanced street props
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { Water } from 'three/addons/objects/Water.js';
import { G, clamp, smooth } from './state.js';
import { instances, containers, M, CURB, WATER_Y, groundY } from './world.js';
import { beacons } from './landmarks.js';

let sky, sun, hemi, water, pmrem, envRT, lampMat, beaconMat, beaconMesh, stars, moon, poolMat;
const sunDir = new THREE.Vector3();
const glowMats = [];

function waterNormals() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  const h = new Float32Array(S * S);
  const waves = []; for (let k = 0; k < 24; k++) waves.push([Math.ceil(Math.random() * 8) * (Math.random() < 0.5 ? -1 : 1), Math.ceil(Math.random() * 8) * (Math.random() < 0.5 ? -1 : 1), Math.random() * 6.28, 1 / (1 + k * 0.4)]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0; for (const [a, b, p, amp] of waves) v += Math.sin((a * x + b * y) / S * Math.PI * 2 + p) * amp;
    h[y * S + x] = v;
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S], dy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x];
    const n = new THREE.Vector3(-dx * 0.6, -dy * 0.6, 1).normalize(), i = (y * S + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

export function initEnv(scene, renderer, quality) {
  sky = new Sky(); sky.scale.setScalar(20000); scene.add(sky);
  const u = sky.material.uniforms;
  u.turbidity.value = 6; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.85;

  sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = quality > 0;
  const s = sun.shadow; s.mapSize.set(quality > 1 ? 4096 : 2048, quality > 1 ? 4096 : 2048);
  s.camera.left = -160; s.camera.right = 160; s.camera.top = 160; s.camera.bottom = -160; s.camera.near = 10; s.camera.far = 900;
  s.bias = -0.0004; s.normalBias = 0.6;
  scene.add(sun); scene.add(sun.target);
  hemi = new THREE.HemisphereLight(0xbfd6ff, 0x5a5040, 0.8); scene.add(hemi);
  scene.fog = new THREE.FogExp2(0xb9c6d2, 0.0009);

  water = new Water(new THREE.PlaneGeometry(140, 3400, 1, 1), {
    textureWidth: quality > 1 ? 1024 : quality > 0 ? 512 : 256, textureHeight: quality > 1 ? 1024 : quality > 0 ? 512 : 256, waterNormals: waterNormals(),
    sunDirection: new THREE.Vector3(), sunColor: 0xffffff, waterColor: 0x2c4a4e, distortionScale: 3.2, fog: true,
  });
  water.rotation.x = -Math.PI / 2; water.position.y = WATER_Y + 0.4; scene.add(water);
  // reflection pass is expensive: refresh every other frame, and skip when the river is far away
  const mirror = water.onBeforeRender; let wf = 0;
  water.onBeforeRender = function (r, s, cam) { wf++; if (Math.abs(cam.position.x) > 380 && wf % 20) return; if (Math.abs(cam.position.x) > 220 && wf % 6) return; const every = quality > 1 ? 1 : quality > 0 ? 3 : 4; if (wf % every) return; mirror.call(this, r, s, cam); };
  water.material.uniforms.size.value = 3;
  // riverbed
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(140, 3400), new THREE.MeshStandardMaterial({ color: 0x1e2a26 }));
  bed.rotation.x = -Math.PI / 2; bed.position.y = WATER_Y - 6; scene.add(bed);

  pmrem = new THREE.PMREMGenerator(renderer);
  props(scene);

  // stars + moon
  const sg = new THREE.BufferGeometry(), sp = [];
  for (let i = 0; i < 500; i++) { const v = new THREE.Vector3().randomDirection(); v.y = Math.abs(v.y) * 0.8 + 0.2; v.normalize(); sp.push(...v.multiplyScalar(4000).toArray()); }
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }));
  scene.add(stars);
  moon = new THREE.Mesh(new THREE.SphereGeometry(70, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf4f0e0, fog: false, transparent: true }));
  scene.add(moon);

  scene.traverse((o) => { if (o.material && o.material.userData && o.material.userData.nightGlow) glowMats.push(o.material); });
  for (const k in M) if (M[k].userData.nightGlow && !glowMats.includes(M[k])) glowMats.push(M[k]);
}

function props(scene) {
  const dummy = new THREE.Object3D();
  const place = (mesh, list, fn) => {
    list.forEach((it, i) => { fn(it, dummy); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
    mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); scene.add(mesh); return mesh;
  };
  // trees: trunk + two leafy blobs (street.js replaces these with species models and empties the list)
  const T = instances.tree, col = new THREE.Color();
  if (T.length) {
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 }), T.length);
  const leafGeo = new THREE.IcosahedronGeometry(1.9, 1);
  { const p = leafGeo.attributes.position; for (let i = 0; i < p.count; i++) { const f = 0.85 + Math.random() * 0.3; p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.85, p.getZ(i) * f); } leafGeo.computeVertexNormals(); leafGeo.translate(0, 4.4, 0); }
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x4d7a3a, roughness: 0.9, flatShading: true }), T.length);
  place(trunk, T, ([x, z, s], d) => { d.position.set(x, groundY(x, z), z); d.scale.setScalar(s); d.rotation.set(0, x * 13.1, 0); });
  place(leaves, T, ([x, z, s], d, i) => { d.position.set(x, groundY(x, z), z); d.scale.set(s * 1.1, s, s * 1.1); d.rotation.set(0, z, 0); });
  T.forEach((_, i) => leaves.setColorAt(i, col.setHSL(0.24 + Math.random() * 0.07, 0.4, 0.26 + Math.random() * 0.1)));
  trunk.castShadow = leaves.castShadow = true; leaves.receiveShadow = true;

  }

  // street lamps
  const L = instances.lamp;
  const pole = new THREE.CylinderGeometry(0.09, 0.13, 7, 6).translate(0, 3.5, 0);
  const arm = new THREE.BoxGeometry(0.1, 0.1, 1.6).translate(0, 7, 0.75);
  const poles = new THREE.InstancedMesh(mergeGeos([pole, arm]), M.rail, L.length);
  place(poles, L, ([x, z, r], d) => { d.position.set(x, groundY(x, z), z); d.rotation.set(0, r, 0); d.scale.setScalar(1); });
  lampMat = new THREE.MeshBasicMaterial({ color: 0x555555 });
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.12, 0.7).translate(0, 6.92, 1.5), lampMat, L.length);
  place(heads, L, ([x, z, r], d) => { d.position.set(x, groundY(x, z), z); d.rotation.set(0, r, 0); });
  poles.castShadow = true;
  // fake light pools on the ground under each lamp (additive decals, visible at night)
  const pc = document.createElement('canvas'); pc.width = pc.height = 128; const px = pc.getContext('2d');
  const gr = px.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,214,150,0.9)'); gr.addColorStop(0.35, 'rgba(255,190,120,0.45)'); gr.addColorStop(1, 'rgba(255,170,100,0)');
  px.fillStyle = gr; px.fillRect(0, 0, 128, 128);
  poolMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(pc), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, fog: true });
  const poolGeo = new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2).translate(0, 0.06, 1.5);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, L.length);
  place(pools, L, ([x, z, r], d) => { d.position.set(x, groundY(x, z), z); d.rotation.set(0, r, 0); });
  pools.renderOrder = 1;

  // benches
  const Bn = instances.bench;
  const bench = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 0.5, 0.6).translate(0, 0.45, 0), new THREE.MeshStandardMaterial({ color: 0x6b4a2f }), Bn.length);
  place(bench, Bn, ([x, z, r], d) => { d.position.set(x, CURB, z); d.rotation.set(0, r, 0); });

  // containers
  const C = containers;
  const ctr = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 2.55, 12).translate(0, 1.28, 0), new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.4 }), C.length);
  place(ctr, C, ([x, y, z], d) => { d.position.set(x, y, z); d.rotation.set(0, 0, 0); });
  C.forEach((c, i) => ctr.setColorAt(i, col.set(c[3])));
  ctr.castShadow = ctr.receiveShadow = true;

  // beacons
  beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2020, fog: false });
  beaconMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1.4, 8, 6), beaconMat, beacons.length);
  place(beaconMesh, beacons, (p, d) => d.position.copy(p));
}

function mergeGeos(list) {
  const pos = [], nor = [], idx = []; let off = 0;
  for (const g of list) {
    const gg = g.index ? g : g;
    pos.push(...gg.attributes.position.array); nor.push(...gg.attributes.normal.array);
    for (const i of gg.index.array) idx.push(i + off);
    off += gg.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

let lastEnvHour = -10;
export function updateEnv(dt, focus) {
  if (G.settings?.timeMode === 'fast') G.clock = (G.clock + dt * (24 / 1440)) % 24; // 24 game hours = 24 real minutes
  else { const d = new Date(); G.clock = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 + d.getMilliseconds() / 3.6e6; } // real time: the device's local clock
  const h = G.clock;
  const elev = Math.sin(((h - 6) / 24) * Math.PI * 2) * 70; // degrees
  const azim = 180 - (h - 12) * 15;
  const phi = THREE.MathUtils.degToRad(90 - Math.max(elev, -8)), theta = THREE.MathUtils.degToRad(azim);
  sunDir.setFromSphericalCoords(1, phi, theta);
  sky.material.uniforms.sunPosition.value.copy(sunDir);
  water.material.uniforms.sunDirection.value.copy(sunDir).normalize();

  const day = smooth(clamp((elev + 9) / 21, 0, 1));
  G.night = 1 - day;
  const dusk = clamp(1 - Math.abs(elev - 1) / 11, 0, 1);
  const lightDir = elev > -2 ? sunDir : new THREE.Vector3(-sunDir.x, Math.abs(sunDir.y) + 0.5, -sunDir.z).normalize();
  sun.position.copy(focus).addScaledVector(lightDir, 400);
  sun.target.position.copy(focus);
  // snap shadow camera to texels to avoid shimmering
  sun.intensity = 0.25 + day * 3.0;
  sun.color.setHSL(0.09 + day * 0.04, 0.6 * (1 - day) + dusk * 0.5 + 0.1, 0.55 + day * 0.2);
  if (G.night > 0.6) sun.color.setRGB(0.55, 0.65, 1.0);
  hemi.intensity = 0.55 + day * 0.45;
  hemi.color.setHSL(0.6 - dusk * 0.5, 0.5, 0.3 + day * 0.45);
  hemi.groundColor.setHSL(0.08, 0.3, 0.12 + day * 0.2 + G.night * 0.08);
  const fogC = new THREE.Color().setHSL(0.58 - dusk * 0.5, 0.3 + dusk * 0.25, 0.07 + day * 0.6);
  G.scene.fog.color.copy(fogC);
  G.scene.fog.density = 0.00055 + G.night * 0.0003 + dusk * 0.0002;
  sky.material.uniforms.rayleigh.value = 1 + dusk * 2;
  sky.visible = elev > -11;
  G.scene.background = sky.visible ? null : new THREE.Color(0x070b18);
  G.renderer.toneMappingExposure = 0.45 + day * 0.15 + G.night * 0.25;

  stars.material.opacity = G.night * 0.45;
  moon.position.set(-sunDir.x, Math.abs(sunDir.y) * 0.9 + 0.2, -sunDir.z).multiplyScalar(3800);
  moon.material.opacity = G.night;
  water.material.uniforms.time.value += dt * 0.6;
  water.material.uniforms.sunColor.value.setRGB(1, 0.9 + day * 0.1, 0.8 + day * 0.2).multiplyScalar(0.2 + day * 0.8);

  const glow = G.night;
  for (const m of glowMats) m.emissiveIntensity = (m.userData.dayGlow || 0) + glow * m.userData.nightGlow;
  lampMat.color.setScalar(0.35 + glow * 2.2).multiply(new THREE.Color(1, 0.85, 0.6));
  poolMat.opacity = smooth(clamp((G.night - 0.3) / 0.5, 0, 1)) * 0.55;
  beaconMat.color.setRGB(Math.sin(G.time * 3) > 0.3 ? 2 : 0.2, 0.05, 0.05);

  // environment map for reflections, refreshed each game hour
  if (Math.abs(h - lastEnvHour) > 0.5) {
    lastEnvHour = h;
    if (envRT) envRT.dispose();
    const tmp = new THREE.Scene();
    const sk = new Sky(); sk.scale.setScalar(1000); sk.material.uniforms.sunPosition.value.copy(sunDir);
    sk.material.uniforms.turbidity.value = 6; sk.material.uniforms.rayleigh.value = sky.material.uniforms.rayleigh.value;
    tmp.add(sk);
    if (day < 0.1) tmp.background = new THREE.Color(0x0a1020);
    envRT = pmrem.fromScene(tmp, 0, 1, 2000);
    G.scene.environment = envRT.texture;
    G.scene.environmentIntensity = 0.2 + day * 0.8;
  }
}

export function getSunDir() { return sunDir; }
