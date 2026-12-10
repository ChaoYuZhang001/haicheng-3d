// Weather: a state machine (晴, 多云, 雾, 小雨, 大雨, 雷暴, 台风) with blended 20-40 s transitions weighted by the hour.
// It drives G.weather.target (extras.js still draws the rain and the wet roads) and adds on top of env.js each frame:
// fog / overcast dome / dimmer sun, lightning flashes with a jagged bolt and distance-delayed thunder,
// wind (slanted rain, tree sway, blowing debris, push on cars / boats / helicopters, rougher river), a HUD label.
// Tests: G.setWeather(name, instant); settings: G.weatherLock = null (dynamic) or a state name.
import * as THREE from 'three';
import { G, clamp, lerp, smooth } from './state.js';
import { groundY } from './world.js';
import { audioCtx, audioMaster, audioNoise, sfxNoise } from './audio.js';

// rain: target for extras.js; fog: 0..1 toward ~150 m visibility; cloud: overcast dome + dimming; wind 0..1; bolt: lightning rate
const STATES = {
  clear:   { label: '晴',   icon: '☀', rain: 0,    fog: 0,    cloud: 0,    wind: 0.08, bolt: 0 },
  cloudy:  { label: '多云', icon: '⛅', rain: 0,    fog: 0.04, cloud: 0.62, wind: 0.22, bolt: 0 },
  fog:     { label: '雾',   icon: '🌫', rain: 0,    fog: 1,    cloud: 0.5,  wind: 0.03, bolt: 0 },
  drizzle: { label: '小雨', icon: '🌦', rain: 0.38, fog: 0.12, cloud: 0.78, wind: 0.25, bolt: 0 },
  rain:    { label: '大雨', icon: '🌧', rain: 0.85, fog: 0.2,  cloud: 0.92, wind: 0.42, bolt: 0 },
  storm:   { label: '雷暴', icon: '⛈', rain: 1,    fog: 0.24, cloud: 1,    wind: 0.6,  bolt: 1 },
  typhoon: { label: '台风', icon: '🌀', rain: 1.25, fog: 0.32, cloud: 1,    wind: 1,    bolt: 0.3 },
};
const KEYS = Object.keys(STATES), PARAMS = ['rain', 'fog', 'cloud', 'wind', 'bolt'];
const FOG_D = 0.0115; // FogExp2 density that hides things at ~150 m
const DUR = { clear: [160, 340], cloudy: [120, 260], fog: [90, 200], drizzle: [90, 200], rain: [80, 180], storm: [90, 180], typhoon: [120, 220] };
const keyOf = (n) => (STATES[n] ? n : KEYS.find((k) => STATES[k].label === n) || null);

// state machine
const W = { from: 'clear', to: 'clear', k: 1, dur: 30, hold: 200, cur: { rain: 0, fog: 0, cloud: 0, wind: 0.08, bolt: 0 } };
G.weatherLock = null;

function weights(h) {
  const morning = h >= 4.5 && h < 9.5, night = h >= 21 || h < 4.5, afternoon = h >= 13 && h < 21;
  return { clear: night ? 2 : 3, cloudy: 2.4, fog: morning ? 3.6 : night ? 0.5 : 0.12, drizzle: 1.2, rain: 0.8, storm: afternoon ? 1.1 : 0.35, typhoon: 0.22 };
}
function pickNext() {
  const w = weights(G.clock || 12); let sum = 0;
  for (const k of KEYS) { if (k === W.to) w[k] *= 0.25; sum += w[k]; }
  let r = Math.random() * sum;
  for (const k of KEYS) { r -= w[k]; if (r <= 0) return k; }
  return 'clear';
}
const holdFor = (k) => DUR[k][0] + Math.random() * (DUR[k][1] - DUR[k][0]);

function announce(k) {
  if (!G.started) return;
  if (k === 'typhoon') G.banner?.('台风预警', '狂风暴雨 · 远离江边，谨慎驾驶', '#ff5a3c');
  else if (k === 'storm') G.toast?.('⛈ 雷暴来袭');
  else if (k === 'fog') G.toast?.('🌫 起雾了，能见度降低');
  else if (k === 'rain' || k === 'drizzle') G.toast?.('下雨了');
}
function setWeather(name, instant = false) {
  const k = keyOf(name); if (!k) return null;
  if (instant) {
    W.from = W.to = k; W.k = 1;
    for (const p of PARAMS) W.cur[p] = STATES[k][p];
    G.weather.target = G.weather.rain = W.cur.rain;
  } else {
    if (k === W.to && W.k >= 1) return k;
    W.snap = { ...W.cur }; W.from = W.to; W.to = k; W.k = 0; W.dur = 20 + Math.random() * 20;
  }
  W.hold = holdFor(k);
  announce(k);
  return k;
}
G.setWeather = setWeather;
G.weatherNow = () => ({ state: W.k < 0.5 ? W.from : W.to, from: W.from, to: W.to, blend: +W.k.toFixed(2), ...W.cur, flash: flash });

// ------------------------------------------------------------ scene objects (found in init, after env.js built them)
let sun, hemi, water, moon, stars, dome, domeMat, bolt, boltMat, boltPos, debris, debrisMat, debrisP, debrisN = 0, hudIcon, hudLabel;
let baseWater = null;
const leafU = { uWTime: { value: 0 }, uWDir: { value: new THREE.Vector2(1, 0) }, uWBase: { value: 0.1 }, uWNear: { value: 0 }, uWFocus: { value: new THREE.Vector3() } };
const tmpC = new THREE.Color(), ocC = new THREE.Color(), tmpV = new THREE.Vector3(), downV = new THREE.Vector3(0, -1, 0), slantV = new THREE.Vector3(), dummy = new THREE.Object3D();
const wind = { x: 1, z: 0, s: 0, ang: Math.random() * 6.28 }; G.wind = wind;

const BP = 18, BR = 3, BRP = 7, BPTS = BP + BR * BRP;
function buildBolt(scene) {
  const g = new THREE.BufferGeometry(); boltPos = new Float32Array(BPTS * 2 * 3);
  const idx = [], quad = (s, n) => { for (let i = 0; i < n - 1; i++) { const a = (s + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } };
  quad(0, BP); for (let b = 0; b < BR; b++) quad(BP + b * BRP, BRP);
  g.setAttribute('position', new THREE.BufferAttribute(boltPos, 3)); g.setIndex(idx);
  boltMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, fog: false, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  boltMat.color.setRGB(3, 3.2, 4.5);
  bolt = new THREE.Mesh(g, boltMat); bolt.frustumCulled = false; bolt.visible = false; bolt.renderOrder = 3; scene.add(bolt);
}
function shapeBolt(H) {
  const a = boltPos, put = (i, x, y, w) => { const o = i * 6; a[o] = x - w / 2; a[o + 1] = y; a[o + 2] = 0; a[o + 3] = x + w / 2; a[o + 4] = y; a[o + 5] = 0; };
  const step = H / (BP - 1), mx = new Float32Array(BP); let x = 0;
  for (let i = 0; i < BP; i++) { if (i) x += (Math.random() - 0.5) * step * 1.5; mx[i] = x; put(i, x, H - i * step, 5.5 - i * 0.15); }
  for (let b = 0; b < BR; b++) {
    const j = 2 + ((Math.random() * (BP - 8)) | 0), side = Math.random() < 0.5 ? -1 : 1; let bx = mx[j], by = H - j * step;
    for (let i = 0; i < BRP; i++) { if (i) { bx += side * step * (0.4 + Math.random() * 0.6); by -= step * (0.4 + Math.random() * 0.5); } put(BP + b * BRP + i, bx, by, 2.4 - i * 0.25); }
  }
  bolt.geometry.attributes.position.needsUpdate = true;
}

function buildDome(scene) {
  const g = new THREE.SphereGeometry(3400, 24, 12), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 3400, f = y > 0 ? 1 - y * 0.38 : 1; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = f; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  domeMat = new THREE.MeshBasicMaterial({ color: 0x808080, vertexColors: true, side: THREE.BackSide, transparent: true, opacity: 0, fog: false, depthWrite: false });
  dome = new THREE.Mesh(g, domeMat); dome.frustumCulled = false; dome.renderOrder = -1; dome.visible = false; scene.add(dome);
}

function buildDebris(scene) {
  const N = G.settings?.quality > 0 ? 160 : 70;
  const geo = new THREE.PlaneGeometry(0.32, 0.22);
  debrisMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  debris = new THREE.InstancedMesh(geo, debrisMat, N); debris.frustumCulled = false; debris.visible = false; debris.count = 0;
  debrisP = new Float32Array(N * 5); debrisN = N;
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const o = i * 5; debrisP[o] = (Math.random() - 0.5) * 70; debrisP[o + 1] = Math.random() * 10; debrisP[o + 2] = (Math.random() - 0.5) * 70; debrisP[o + 3] = Math.random() * 6.28; debrisP[o + 4] = 0.6 + Math.random() * 0.8;
    const r = Math.random(); debris.setColorAt(i, r < 0.45 ? c.setHSL(0.25 + Math.random() * 0.08, 0.5, 0.25) : r < 0.75 ? c.setHSL(0.08, 0.5, 0.3) : c.setHSL(0, 0, 0.8));
  }
  scene.add(debris);
}

// leaves bend with the wind (more near the player in a typhoon); the shared uniforms are updated once a frame
function patchLeaves(scene) {
  let n = 0;
  scene.traverse((o) => {
    const m = o.material;
    if (!o.isInstancedMesh || !m || Array.isArray(m) || !m.isMeshStandardMaterial || !m.flatShading || m.userData.windSway) return;
    m.userData.windSway = true; n++;
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      Object.assign(sh.uniforms, leafU);
      sh.vertexShader = 'uniform float uWTime, uWBase, uWNear; uniform vec2 uWDir; uniform vec3 uWFocus;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec4 wRoot = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); mat3 wM = mat3(instanceMatrix);
#else
  vec4 wRoot = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0); mat3 wM = mat3(1.0);
#endif
  float wDist = distance(wRoot.xz, uWFocus.xz);
  float wK = uWBase + uWNear * (1.0 - smoothstep(50.0, 130.0, wDist));
  float wH = max(position.y - 1.5, 0.0);
  float wPh = uWTime + wRoot.x * 0.13 + wRoot.z * 0.11;
  float wS = (0.55 + 0.45 * sin(wPh)) * wK * wH * 0.045 + sin(wPh * 2.9 + position.x) * 0.012 * wH * wK;
  vec3 wD = transpose(wM) * vec3(uWDir.x, 0.0, uWDir.y);
  float wL = length(wD); if (wL > 0.0001) wD /= wL;
  transformed += wD * wS * length(uWDir);`);
    };
    const key = m.customProgramCacheKey?.bind(m);
    m.customProgramCacheKey = () => (key ? key() : '') + '|wind';
    m.needsUpdate = true;
  });
  return n;
}

function buildHud() {
  const clock = document.getElementById('clock'); if (!clock || document.getElementById('wxRow')) return;
  const st = document.createElement('style');
  st.textContent = '#wxRow{display:flex;align-items:center;gap:10px;justify-content:flex-end}#wx{font-size:15px;font-weight:700;padding:1px 8px;border-radius:10px;background:rgba(0,0,0,.32);white-space:nowrap}#wx i{font-style:normal;margin-right:4px}#wx.warn{background:rgba(200,40,30,.75)}body.touch #wx{font-size:12px}';
  document.head.appendChild(st);
  const row = document.createElement('div'); row.id = 'wxRow';
  const wx = document.createElement('span'); wx.id = 'wx'; hudIcon = document.createElement('i'); hudLabel = document.createElement('b'); hudLabel.style.fontWeight = '700';
  wx.append(hudIcon, hudLabel);
  clock.parentNode.insertBefore(row, clock); row.append(wx, clock);
}
let hudKey = '';
function updateHudLabel() {
  if (!hudLabel) return;
  const k = W.k < 0.5 ? W.from : W.to;
  if (k === hudKey) return; hudKey = k;
  hudIcon.textContent = STATES[k].icon; hudLabel.textContent = STATES[k].label;
  hudLabel.parentNode.classList.toggle('warn', k === 'typhoon');
}

// ------------------------------------------------------------ lightning + thunder
let flash = 0, flashT = 9, boltT = 6, thunder = [];
function strike() {
  const cam = G.camera; cam.getWorldDirection(tmpV);
  const yaw = Math.atan2(tmpV.x, tmpV.z) + (Math.random() - 0.5) * 1.3, d = 320 + Math.random() * 800;
  const bx = cam.position.x + Math.sin(yaw) * d, bz = cam.position.z + Math.cos(yaw) * d;
  shapeBolt(380 + Math.random() * 160);
  bolt.position.set(bx, -4, bz); bolt.rotation.set(0, Math.atan2(cam.position.x - bx, cam.position.z - bz), 0);
  flashT = 0; flash = 1;
  const dist = Math.hypot(bx - cam.position.x, bz - cam.position.z);
  thunder.push({ t: G.time + dist / 343, dist });
  G.lastStrike = { x: bx, z: bz, dist, t: G.time };
}
function rumble(dist) {
  const c = audioCtx(), nb = audioNoise(); if (!c || !nb || c.state !== 'running') return;
  const vol = clamp(1.3 - dist / 1100, 0.25, 1) * 0.55, t = c.currentTime, len = 3 + Math.random() * 2.5;
  const s = c.createBufferSource(); s.buffer = nb; s.loop = true; s.playbackRate.value = 0.45 + Math.random() * 0.25;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = dist < 500 ? 380 : 190; f.Q.value = 0.7;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.06 + dist / 5000);
  g.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.9); g.gain.linearRampToValueAtTime(vol * 0.6, t + 1.4 + Math.random() * 0.6);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f); f.connect(g); g.connect(audioMaster()); s.start(t, Math.random()); s.stop(t + len + 0.1);
  if (dist < 550) sfxNoise(0.45, 1500, 0.6, vol * 0.7, 'highpass'); // the crack of a close one
}

// rain hiss + wind roar, one looping noise source each
let amb = null;
function updateAmbience(dt, gust) {
  const c = audioCtx(), nb = audioNoise(); if (!c || !nb) return;
  if (!amb) {
    const mk = (type, freq, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(audioMaster()); s.start(0, Math.random()); return { g, f }; };
    amb = { rain: mk('bandpass', 2400, 0.5), wind: mk('lowpass', 420, 1.4) };
  }
  const t = c.currentTime, inside = G.player?.vehicle && G.player.vehicle.kind !== 'bike' ? 0.5 : 1;
  amb.rain.g.gain.setTargetAtTime(Math.min(1.25, G.weather.rain) * 0.06 * inside, t, 0.4);
  amb.wind.g.gain.setTargetAtTime(W.cur.wind * W.cur.wind * 0.12 * gust * inside, t, 0.3);
  amb.wind.f.frequency.setTargetAtTime(260 + gust * 300, t, 0.3);
}

// ------------------------------------------------------------ per frame
function update(dt) {
  if (!dt) return;
  // lock from the settings menu, else the hour-weighted schedule
  const lock = keyOf(G.weatherLock);
  if (lock) { if (W.to !== lock) setWeather(lock); }
  else if (W.k >= 1 && (W.hold -= dt) <= 0) { const n = pickNext(); if (n !== W.to) setWeather(n); else W.hold = holdFor(n); }
  if (W.k < 1) {
    W.k = Math.min(1, W.k + dt / W.dur);
    const s = smooth(W.k), A = W.snap || STATES[W.from], B = STATES[W.to];
    for (const p of PARAMS) W.cur[p] = lerp(A[p], B[p], s);
    if (W.k >= 1) W.snap = null;
  }
  G.weather.target = W.cur.rain;
  updateHudLabel();

  // wind direction drifts; gusts
  wind.ang += (Math.sin(G.time * 0.05) * 0.02 + (Math.random() - 0.5) * 0.01) * dt;
  const gust = 0.72 + 0.2 * Math.sin(G.time * 0.73) + 0.12 * Math.sin(G.time * 2.1 + 1.3) + 0.06 * Math.sin(G.time * 5.3);
  wind.x = Math.cos(wind.ang); wind.z = Math.sin(wind.ang); wind.s = W.cur.wind * gust; wind.gust = gust;
  const storm = clamp((W.cur.wind - 0.6) / 0.4, 0, 1); // 0..1 how typhoon-like it is

  // lightning
  if (W.cur.bolt > 0.15 && (boltT -= dt * W.cur.bolt) <= 0) { boltT = 3 + Math.random() * 9; strike(); }
  flashT += dt;
  flash = flashT < 0.6 ? Math.exp(-flashT * 14) + (flashT > 0.11 ? 0.75 * Math.exp(-(flashT - 0.11) * 16) : 0) + (flashT > 0.26 ? 0.4 * Math.exp(-(flashT - 0.26) * 12) : 0) : 0;
  if (bolt) { bolt.visible = flashT < 0.34; boltMat.opacity = bolt.visible ? clamp(flash * 1.4, 0.25, 1) : 0; }
  for (let i = thunder.length - 1; i >= 0; i--) if (G.time >= thunder[i].t) { rumble(thunder[i].dist); thunder.splice(i, 1); }
  updateAmbience(dt, gust);

  // vehicles: lateral push on cars and bikes, buffeting for boats and helicopters
  const P = G.player, pv = P?.vehicle, ws = W.cur.wind * W.cur.wind * gust;
  if (ws > 0.12) {
    const f = P ? (pv ? pv.pos : P.pos) : null;
    for (const v of G.vehicles) {
      if (v.dead || !f || Math.abs(v.pos.x - f.x) > 160 || Math.abs(v.pos.z - f.z) > 160) continue;
      if (v.kind === 'boat') {
        if (v.sinking) continue;
        if (v === pv || v.speed > 0.5) { v.vel.x += wind.x * ws * 1.6 * dt; v.vel.z += wind.z * ws * 1.6 * dt; }
        const m = v.mesh, t = G.time; // extra pitch and roll on top of syncBoat's ripples (sync rebuilds the rotation every frame)
        m.rotation.x += Math.sin(t * 1.7 + v.pos.z * 0.1) * 0.05 * ws; m.rotation.z += Math.sin(t * 1.3 + v.pos.x * 0.2) * 0.09 * ws; m.position.y += Math.sin(t * 2.1 + v.pos.x) * 0.18 * ws;
      } else if (v.kind === 'heli') {
        if (v.rotor < 0.5 || v.pos.y < groundY(v.pos.x, v.pos.z) + 2) continue;
        v.vel.x += wind.x * ws * 3.2 * dt; v.vel.z += wind.z * ws * 3.2 * dt;
        v.vy += Math.sin(G.time * 3.1 + v.pos.x) * ws * 2.2 * dt; v.yawV += (Math.random() - 0.5) * ws * 1.5 * dt;
        v.mesh.rotation.z += Math.sin(G.time * 4.3) * 0.05 * ws; v.mesh.rotation.x += Math.sin(G.time * 3.7 + 1) * 0.03 * ws;
        if (v === pv) G.shake = Math.max(G.shake || 0, 0.12 * ws);
      } else if (v === pv || v.mode !== 'traffic') { // traffic cars run on lanes; leave them to their rails
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz, rz = fx;
        const side = (wind.x * rx + wind.z * rz) * ws * (v.kind === 'bike' ? 9 : 5.5) * Math.min(1, v.speed / 6);
        v.vel.x += rx * side * dt; v.vel.z += rz * side * dt;
      }
    }
  }

  // debris tumbling past in the wind
  if (debris) {
    const amt = clamp((W.cur.wind - 0.55) / 0.4, 0, 1) * gust;
    const n = Math.floor(debrisN * Math.min(1, amt)); debris.visible = n > 0; debris.count = n;
    if (n > 0 && P) {
      const f = pv ? pv.pos : P.pos, sp = 6 + 16 * amt, a = debrisP, t = G.time, gy = groundY(f.x, f.z);
      for (let i = 0; i < n; i++) {
        const o = i * 5, k = a[o + 4];
        a[o] += wind.x * sp * k * dt + Math.sin(t * 2 + i) * 1.5 * dt; a[o + 2] += wind.z * sp * k * dt + Math.cos(t * 1.7 + i) * 1.5 * dt;
        a[o + 1] += Math.sin(t * 1.3 * k + i * 1.7) * 3 * dt;
        if (a[o] > 35) a[o] -= 70; else if (a[o] < -35) a[o] += 70;
        if (a[o + 2] > 35) a[o + 2] -= 70; else if (a[o + 2] < -35) a[o + 2] += 70;
        if (a[o + 1] < 0.2) a[o + 1] = 0.2 + Math.random(); else if (a[o + 1] > 12) a[o + 1] = 2 + Math.random() * 4;
        a[o + 3] += dt * 9 * k;
        dummy.position.set(f.x + a[o], gy + a[o + 1], f.z + a[o + 2]); dummy.rotation.set(a[o + 3], a[o + 3] * 0.7 + i, a[o + 3] * 1.3);
        dummy.updateMatrix(); debris.setMatrixAt(i, dummy.matrix);
      }
      debris.instanceMatrix.needsUpdate = true;
    }
  }

  // tree sway uniforms
  leafU.uWTime.value += dt * (1 + W.cur.wind * 2.2);
  leafU.uWDir.value.set(wind.x * gust, wind.z * gust);
  leafU.uWBase.value = 0.06 + W.cur.wind * 0.55;
  leafU.uWNear.value = storm * 1.8;
  leafU.uWFocus.value.copy(G.camera.position);
}

// runs from extras.updateWeather, after env.js has set the sky/fog/lights for the hour and the rain has been drawn
function post(dt, focus) {
  const c = W.cur, day = 1 - G.night, fog = G.scene.fog, cam = G.camera.position;
  // overcast colour: grey that follows the daylight; misty mornings a little warm, storms bluish and darker
  const lum = (0.05 + day * 0.68) * (1 - c.cloud * 0.32 - Math.max(0, c.wind - 0.5) * 0.25);
  ocC.setRGB(lum * (0.97 + c.fog * 0.04), lum * (0.99 + c.fog * 0.01), lum * (1.03 - c.fog * 0.03 + c.bolt * 0.03));
  const m = Math.max(c.cloud * 0.85, c.fog);
  fog.color.lerp(ocC, m);
  fog.density = lerp(fog.density, FOG_D, c.fog);
  if (flash > 0) fog.color.offsetHSL(0, 0, flash * 0.18 * c.bolt);
  // the overcast dome hides the sky, sun disc and stars as the clouds close in
  if (dome) {
    dome.visible = m > 0.02; dome.position.copy(cam);
    domeMat.opacity = clamp(m * 1.15, 0, 1);
    domeMat.color.copy(fog.color);
  }
  if (moon) moon.material.opacity *= 1 - m; if (stars) stars.material.opacity *= 1 - m;
  if (sun) sun.intensity *= 1 - c.cloud * 0.72 - c.fog * 0.15;
  if (hemi) hemi.intensity = hemi.intensity * (1 - c.cloud * 0.18) + flash * (1.6 + G.night * 3.5);
  if (flash > 0) G.renderer.toneMappingExposure += flash * 0.35;
  // rain: heavier and slanted by the wind
  const rain = G.weather.mesh;
  if (rain) {
    if (rain.visible) rain.material.opacity = Math.min(0.75, G.weather.rain * 0.45 * (1 + c.wind * 0.4)) * (1 + flash * 0.8);
    const k = c.wind * c.wind * 0.9 * (wind.gust || 1);
    slantV.set(wind.x * k, -1, wind.z * k).normalize();
    rain.quaternion.setFromUnitVectors(downV, slantV);
    rain.scale.set(1, 1 + c.wind * 0.5, 1);
    rain.position.set(focus.x - wind.x * k * 18, focus.y, focus.z - wind.z * k * 18);
  }
  // river: rougher and greyer in wind and rain
  if (water && baseWater) {
    const u = water.material.uniforms, rough = c.wind * c.wind;
    u.distortionScale.value = baseWater.dist + rough * 7 + G.weather.rain * 1.5;
    u.size.value = baseWater.size * (1 - rough * 0.45);
    u.time.value += dt * rough * 1.6;
    u.waterColor.value.copy(baseWater.col).lerp(tmpC.setRGB(0.18, 0.22, 0.22), c.cloud * 0.5);
  }
}

export const plugin = {
  name: 'weather2',
  build(scene) {
    G.weatherCtl = true; // extras.js stops scheduling its own rain
    G.weatherPost = post;
    buildDome(scene); buildBolt(scene); buildDebris(scene);
  },
  init() {
    const scene = G.scene;
    scene.traverse((o) => {
      if (o.isDirectionalLight && o.shadow?.camera?.left === -160 && !sun) sun = o; // env.js's sun
      else if (o.isHemisphereLight && !hemi) hemi = o;
      else if (o.isPoints && o.material?.sizeAttenuation === false && !stars) stars = o;
      else if (o.isMesh && o.geometry?.parameters?.radius === 70 && o.material?.fog === false && !moon) moon = o;
      else if (o.material?.uniforms?.distortionScale && !water) water = o;
    });
    if (water) { const u = water.material.uniforms; baseWater = { dist: u.distortionScale.value, size: u.size.value, col: u.waterColor.value.clone() }; }
    G.weatherLeaves = patchLeaves(scene);
    buildHud();
    setWeather(pickNext(), true);
  },
  update,
  save() { return { state: W.to, lock: G.weatherLock, hold: Math.round(W.hold), ang: +wind.ang.toFixed(2) }; },
  load(d) {
    if (!d) return;
    G.weatherLock = keyOf(d.lock);
    const k = keyOf(G.weatherLock || d.state); if (k) setWeather(k, true);
    if (d.hold > 0 && !G.weatherLock) W.hold = d.hold;
    if (typeof d.ang === 'number') wind.ang = d.ang;
  },
};
