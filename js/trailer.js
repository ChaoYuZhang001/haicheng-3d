// 宣传片: an original in-engine trailer (~88 s) with its own synthesized score.
// Every frame is a pure function of the trailer time t (camera, scripted actors, clock, weather, overlay, post FX),
// so G.trailerFrame(t) can drive a frame-by-frame video export and G.trailerAudio() renders the score offline as a WAV.
// G.playTrailer() plays it live (only for the video export, or ?trailer=1; no menu entry); any key / click / tap skips; all state is restored.
// Tests: G.trailerFrame(t), G.stopTrailer(), G.trailerCheck() (camera paths vs. the world colliders), G.TRAILER_LENGTH.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { G, clamp, lerp, smooth } from './state.js';
import { groundY, raycastWorld, near, WATER_Y, CURB } from './world.js';
import { updateEnv } from './env.js';
import { updateWeather, updateBeams } from './extras.js';
import { updateStreet } from './street.js';
import { carModel, headMat, tailMat } from './vehicles.js';
import { makeHuman, animateHuman, attachGun } from './human.js';
import { LOOKS } from './actors.js';
import { initAudio, audioCtx, audioMaster, stopMenuMusic, startMenuMusic } from './audio.js';
import { createMixer, band } from './instruments.js';
import { THEME_A, THEME_B, THEME_B2, shift } from './score.js';

const $ = (id) => document.getElementById(id);
const BAR = 2.4, BEAT = 0.6; // 100 BPM, 4/4: every cut lands on a bar line of the score
const ease = (k) => 0.5 * k + 0.5 * smooth(k);
const env = (lt, dur, a, r) => clamp(lt / a, 0, 1) * clamp((dur - lt) / r, 0, 1);

// ------------------------------------------------------------------ shots
// cam(lt, k, s) writes the camera position into P and the look target into L and returns the fov.
// scene: which scripted actors appear, driven by s = t - (start of that scene). trans: how the cut INTO the shot looks.
const P = new THREE.Vector3(), L = new THREE.Vector3();
const path = (a, b, la, lb, f0 = 50, f1 = f0) => (lt, k) => { P.set(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)); L.set(lerp(la[0], lb[0], k), lerp(la[1], lb[1], k), lerp(la[2], lb[2], k)); return lerp(f0, f1, k); };

// the chase runs down the Lujiazui avenue (z = -220) between the towers
const CH = { x: (s) => 125 + 33 * s, z: (s) => -217.5 + 1.2 * Math.sin(s * 1.1) };
const heliAt = (s) => [10 + 3 * Math.sin(s * 0.4), 38 + s * 0.6, 80 - 22 * s];
const boatAt = (s) => [-25 + 4 * Math.sin(s * 0.9), WATER_Y + 0.23, -330 + 28 * s];
const HERO_AT = [-76.5, -160], WALK_X = (s) => -392 + 1.5 * s;
// gunfire on the Bund promenade: [time within the scene, shooter] (0 = hero, 1-3 = gang), on the score's 8th notes
const GUNS = [[0.15, 0], [0.45, 0], [0.75, 0], [1.05, 0], [1.35, 1], [1.65, 2], [1.95, 3], [2.25, 1], [2.55, 0], [2.7, 2], [2.85, 0], [3.0, 3], [3.15, 0], [3.3, 1]];
const SHOOT_HERO = [-80.5, -300], SHOOT_GANG = [[-78, -322], [-82.5, -326], [-80, -331]];

const SHOTS = [
  { id: 'cold', bars: 2.5, black: true, clock: 21, sub: '三年前，他们说那是一场意外。', subAt: [1.0, 5.3] },
  { id: 'river', bars: 3, clock: [17.8, 18.1], loc: ['黄浦江', '黄昏'], fadeIn: 1.1, cam: path([-25, 115, 230], [-5, 92, 60], [90, 70, -220], [100, 78, -240], 50, 46) },
  { id: 'lujiazui', bars: 2, clock: 19.1, loc: ['陆家嘴', '金融城'], cam: path([30, 22, -70], [48, 55, -130], [200, 150, -190], [230, 210, -215], 55, 50) },
  { id: 'bund', bars: 2, clock: 21, loc: ['外滩', '万国建筑群'], scene: 'bund', cam: path([-35, 12, -120], [-35, 16, -250], [-140, 22, -170], [-140, 24, -235], 48) },
  { id: 'nanjing', bars: 2, clock: 20.6, loc: ['南京路步行街'], scene: 'crowd', cam: path([-205, 2.0, -106.4], [-222, 2.3, -106.8], [-320, 5, -112], [-330, 5, -112], 52) },
  { id: 'card', bars: 1.5, black: true, clock: 22, card: ['有些账', '迟早要算'] },
  { id: 'chaseA', bars: 1, clock: 22, scene: 'chase', sceneFrom: 'chaseA', trans: 'flash', shake: 0.05,
    cam: (lt, k, s) => { const x = CH.x(s); P.set(x - 9 + lt * 1.5, 1.05, -211.8); L.set(x + 1.5, 0.75, CH.z(s)); return 46; } },
  { id: 'chaseB', bars: 1, clock: 22, scene: 'chase', sceneFrom: 'chaseA', trans: 'whip', shake: 0.04,
    cam: (lt, k, s) => { const x = CH.x(s); P.set(x + 17 - lt * 1.5, 1.3, -219.8); L.set(x - 8, 0.9, -219); return 36; } },
  { id: 'chaseC', bars: 1, clock: 22, scene: 'chase', sceneFrom: 'chaseA', trans: 'whip',
    cam: (lt, k, s) => { const x = CH.x(s); P.set(x - 34 + lt * 3, 24 - lt * 2, -220); L.set(x + 8, 0, -219); return 55; } },
  { id: 'heli', bars: 2, clock: 22.3, loc: ['黄浦江上空'], scene: 'heli', trans: 'cut',
    cam: (lt, k, s) => { const h = heliAt(s); P.set(h[0] - 24 + s * 1.2, h[1] + 3, h[2] + 22 - s * 0.8); L.set(h[0], h[1] - 1, h[2] - 6); return 46; } },
  { id: 'boat', bars: 2, clock: 17.4, scene: 'boat', trans: 'whip', shake: 0.03,
    cam: (lt, k, s) => { const b = boatAt(s); P.set(b[0] + 8.5, WATER_Y + 1.5, b[2] + 13 - s * 0.6); L.set(b[0], WATER_Y + 1.1, b[2] - 1); return 44; } },
  { id: 'shoot', bars: 1.5, clock: 23, scene: 'shoot', trans: 'flash', shake: 0.06, cuts: [1.2, 2.4],
    cam: (lt) => {
      if (lt < 1.2) { P.set(-79.1, 1.75, -296.6 + lt * 0.3); L.set(-80.5, 1.2, -326); return 42; }
      if (lt < 2.4) { P.set(-74.2, 1.35, -320.5); L.set(-81, 1.3, -327.5); return 40; }
      P.set(-73.6, 2.4, -305 - (lt - 2.4) * 2); L.set(-80.5, 1.0, -314); return 50;
    } },
  { id: 'hero', bars: 2, clock: 18.7, scene: 'hero', sub: '这一次，我不会再走了。', subAt: [1.2, 4.6],
    cam: path([-80.3, 1.52, -161.3], [-79.7, 1.56, -161.05], [-76.5, 1.6, -160], [-76.5, 1.62, -160], 32, 27) },
  { id: 'rain', bars: 2.5, clock: 21.8, rain: 1, loc: ['南京东路', '雨夜'], scene: 'rain', shake: 0.02,
    cam: (lt, k, s) => { const x = WALK_X(s); P.set(x + 4.6 + s * 0.12, 0.6 + s * 0.05, -109.2); L.set(x, 1.3, -110.4); return 40; } },
  { id: 'show', bars: 2, clock: 21.2, loc: ['外滩', '不夜城'], scene: 'show', cam: path([-62, 7, -140], [-52, 12, -188], [200, 110, -190], [210, 130, -205], 50, 44) },
  { id: 'sunrise', bars: 3, clock: [5.55, 6.45], loc: ['黎明'], sub: '这座城市，会记住你的名字。', subAt: [3.0, 6.9], cam: path([-30, 60, 420], [-10, 85, 280], [90, 70, -150], [110, 90, -180], 52, 48) },
  { id: 'title', bars: 3, clock: 22.4, trans: 'flash', dim: 0.55, title: true, cam: path([0, 30, 60], [0, 34, 28], [120, 120, -200], [125, 125, -205], 50, 47) },
  { id: 'end', bars: 2.5, black: true, clock: 22.4, end: true },
];
let acc = 0;
for (const s of SHOTS) { s.start = acc; s.dur = s.bars * BAR; acc += s.dur; }
for (const s of SHOTS) s.sceneStart = s.sceneFrom ? SHOTS.find((o) => o.id === s.sceneFrom).start : s.start;
export const TRAILER_LENGTH = acc; // 87.6 s
const shotAt = (t) => { let i = 0; while (i < SHOTS.length - 1 && t >= SHOTS[i + 1].start) i++; return i; };
const CUT_FLASH = [], CUT_WHIP = [];
for (const s of SHOTS) { if (s.trans === 'flash') CUT_FLASH.push(s.start); if (s.trans === 'whip') CUT_WHIP.push(s.start); if (s.cuts) for (const c of s.cuts) CUT_FLASH.push(s.start + c); }
const SHOOT_START = SHOTS.find((s) => s.id === 'shoot').start;

// ------------------------------------------------------------------ scripted actors (built on first use)
const HERO_LOOK = { skin: 0xe3bb94, hair: 0x0c0c0c, top: 0xeeeeea, jacket: 0x23272d, bottom: 0x2b3a55, shoes: 0xeeeeee, female: false };
let A = null;
const hash = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
function buildActors() {
  A = { all: [] };
  const add = (o) => { A.all.push(o); o.visible = false; return o; };
  const human = (look, gun) => { const h = makeHuman(look); if (gun) attachGun(h, gun); add(h.root); return h; };
  A.hero = human(HERO_LOOK); A.heroGun = human(HERO_LOOK, 'rifle'); A.heroBoat = human(HERO_LOOK);
  A.gang = [0, 1, 2].map((i) => human(LOOKS.gang(), i === 1 ? 'pistol' : 'smg'));
  A.crowd = [];
  for (let i = 0; i < 28; i++) {
    const dir = hash(i, 1) < 0.5 ? 1 : -1, x0 = -330 + hash(i, 2) * 118;
    let z = -119 + hash(i, 3) * 18; if (x0 > -240 && z > -109 && z < -104) z -= 5; // keep clear of the camera's line
    A.crowd.push({ h: human({ skirt: hash(i, 4) < 0.3 }), x0, z, dir, sp: 1.05 + hash(i, 5) * 0.55, ph: hash(i, 6) * 6 });
  }
  const car = (type, color) => { const m = carModel(type, color); add(m.root); return m; };
  A.heroCar = car('super', 0xf2a900); A.police = [car('police', 0xf4f4f4), car('police', 0xf4f4f4)];
  A.traffic = ['sedan', 'taxi', 'suv', 'ev', 'van', 'sedan'].map((t, i) => car(t, [0x111214, 0x23b0a5, 0x8a8f96, 0xf4f4f2, 0xc9c3b6, 0x9c1c22][i]));
  A.cover = car('sedan', 0x2c2c33);
  A.heli = car('heli', 0x1a1a1c); A.boat = car('boat', 0x1d3f7a);
  A.boat.seat.add(A.heroBoat.root); A.all.splice(A.all.indexOf(A.heroBoat.root), 1); A.heroBoat.root.visible = true;
  // helicopter searchlight and the speedboat's wake
  const beam = new THREE.Mesh(new THREE.ConeGeometry(7, 46, 20, 1, true).translate(0, -23, 0), new THREE.MeshBasicMaterial({ color: 0xfff1cc, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.set(0, 0.4, 2.6); beam.rotation.x = -0.55; A.heli.root.add(beam);
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
  const gv = g.createLinearGradient(0, 256, 0, 0); gv.addColorStop(0, 'rgba(255,255,255,0.95)'); gv.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gv; g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = 'destination-in'; const gh = g.createLinearGradient(0, 0, 64, 0); gh.addColorStop(0, 'rgba(0,0,0,0)'); gh.addColorStop(0.5, 'rgba(0,0,0,1)'); gh.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gh; g.fillRect(0, 0, 64, 256);
  const wake = new THREE.Mesh(new THREE.PlaneGeometry(4, 26).rotateX(-Math.PI / 2).translate(0, 0.06, -14), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.75 }));
  A.boat.root.add(wake);
  // muzzle flashes (sprites + one light) and tracers for the shootout
  const fm = new THREE.SpriteMaterial({ color: 0xffd27a, blending: THREE.AdditiveBlending, depthWrite: false, map: radial() });
  A.flash = [0, 1, 2, 3].map(() => add(new THREE.Sprite(fm)));
  A.flashLight = add(new THREE.PointLight(0xffb060, 0, 22, 2));
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 6), 3));
  A.tracers = add(new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.9 }))); A.tracers.frustumCulled = false;
}
function radial() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,220,150,0.6)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
function placeCar(m, x, z, heading, spin, y) {
  m.root.visible = true; m.root.position.set(x, y ?? groundY(x, z), z); m.root.rotation.set(0, heading, 0);
  for (let i = 0; i < m.wheels.length; i++) m.wheels[i].rotation.x = spin;
}
function placeHuman(h, x, z, heading, speed, phase, aiming, state) {
  h.root.visible = true; h.root.position.set(x, groundY(x, z), z); h.root.rotation.y = heading;
  h.phase = phase; animateHuman(h, speed, 0, aiming, state);
}
const _v = new THREE.Vector3(), _d = new THREE.Vector3();
function sirens(s) { const ph = Math.floor(s * 6) % 2; for (const m of A.police) { const b = m.extra.bar; if (b) { b.children[0].material.emissiveIntensity = ph ? 4 : 0.2; b.children[1].material.emissiveIntensity = ph ? 0.2 : 4; } } }
const SCENES = {
  bund(s) { // evening traffic on the riverside road
    A.traffic.forEach((m, i) => { const dir = i % 2 ? 1 : -1, z = -60 - i * 38 + dir * 12 * s; placeCar(m, i % 2 ? -96.5 : -103.5, z, dir > 0 ? 0 : Math.PI, s * 30); });
  },
  crowd(s) {
    for (const c of A.crowd) placeHuman(c.h, c.x0 + c.dir * c.sp * s, c.z, c.dir > 0 ? Math.PI / 2 : -Math.PI / 2, c.sp, c.ph + s * (2.2 + c.sp * 1.15), false, 'walk');
  },
  chase(s) {
    const x = CH.x(s), z = CH.z(s), dz = 1.2 * 1.1 * Math.cos(s * 1.1) / 33;
    placeCar(A.heroCar, x, z, Math.PI / 2 - Math.atan(dz), s * 90);
    placeCar(A.police[0], x - 13, -223 + 0.8 * Math.sin(s * 1.3 + 1), Math.PI / 2, s * 90);
    placeCar(A.police[1], x - 25, -216, Math.PI / 2, s * 90);
    sirens(s);
  },
  heli(s) {
    const h = heliAt(s), m = A.heli; m.root.visible = true;
    m.root.position.set(h[0], h[1], h[2]); m.root.rotation.order = 'YXZ'; m.root.rotation.set(0.12, Math.PI + 0.06 * Math.cos(s * 0.4), -0.05 * Math.cos(s * 0.4));
    const e = m.extra; e.rotor.rotation.y = s * 30; e.tail.rotation.x = s * 75; e.bladeMat.opacity = 0.25; e.disc.material.opacity = 0.2;
    e.beaconMat.emissiveIntensity = (s * 1.2) % 1 < 0.12 ? 5 : 0;
  },
  boat(s) {
    const b = boatAt(s), m = A.boat, vx = 3.6 * Math.cos(s * 0.9); m.root.visible = true;
    m.root.position.set(b[0], b[1] + Math.sin(s * 7) * 0.04, b[2]); m.root.rotation.order = 'YXZ';
    m.root.rotation.set(-0.075 + Math.sin(s * 5.3) * 0.012, Math.atan2(vx, 28), -vx * 0.03);
    m.extra.motor.rotation.y = -vx * 0.08;
    A.heroBoat.phase = 0; animateHuman(A.heroBoat, 0, 0, false, 'sit');
  },
  shoot(s) {
    placeCar(A.cover, SHOOT_HERO[0] - 0.3, SHOOT_HERO[1] - 2.6, Math.PI / 2 + 0.25, 0);
    const shooters = [A.heroGun, ...A.gang];
    A.heroGun.cr = 1; placeHuman(A.heroGun, SHOOT_HERO[0], SHOOT_HERO[1], Math.PI, 0, 0, true, 'crouch');
    SHOOT_GANG.forEach(([x, z], i) => { const h = A.gang[i]; h.cr = 0; placeHuman(h, x, z, Math.atan2(SHOOT_HERO[0] - x, SHOOT_HERO[1] - z), 0, 0, true, 'walk'); });
    const pos = A.tracers.geometry.attributes.position, arr = pos.array; arr.fill(0);
    let best = 0, n = 0;
    for (let k = 0; k < 4; k++) A.flash[k].visible = false;
    for (const [ts, who] of GUNS) {
      const age = s - ts; if (age < 0 || age > 0.12) continue;
      const f = Math.exp(-age * 30), h = shooters[who]; h.root.updateMatrixWorld(true);
      h.gun.localToWorld(_v.set(0, 0.01, 0.55));
      const sp = A.flash[who]; sp.visible = true; sp.position.copy(_v); sp.scale.setScalar(0.5 + 0.9 * f); sp.material.opacity = f;
      if (f > best) { best = f; A.flashLight.position.copy(_v); }
      if (age < 0.06 && n < 4) { // tracer toward the other side
        const tx = who === 0 ? SHOOT_GANG[(ts * 10 | 0) % 3] : SHOOT_HERO; _d.set(tx[0], 1.3, tx[1]).sub(_v).normalize();
        arr.set([_v.x, _v.y, _v.z, _v.x + _d.x * 16, _v.y + _d.y * 16, _v.z + _d.z * 16], n * 6); n++;
      }
    }
    A.flashLight.visible = best > 0.02; A.flashLight.intensity = best * 40;
    A.tracers.visible = n > 0; pos.needsUpdate = true; A.tracers.geometry.setDrawRange(0, n * 2);
    return best;
  },
  hero(s) {
    const [x, z] = HERO_AT, h = A.hero; placeHuman(h, x, z, Math.atan2(-3.8, -1.3), 0, 0, false, 'walk');
    h.neck.rotation.y = -0.15 + s * 0.04; h.neck.rotation.x = -0.04; h.body.position.y += Math.sin(s * 1.6) * 0.004;
  },
  rain(s) {
    placeHuman(A.hero, WALK_X(s), -110.4, Math.PI / 2, 1.5, s * 3.9, false, 'walk');
    for (let i = 0; i < 8; i++) { const c = A.crowd[i], dir = i % 2 ? 1 : -1; placeHuman(c.h, -400 + (i % 4) * 9 + dir * c.sp * s, i < 4 ? -116 : -103, dir > 0 ? Math.PI / 2 : -Math.PI / 2, c.sp, c.ph + s * 3, false, 'walk'); }
  },
  show() {},
};

// ------------------------------------------------------------------ post FX: grain, vignette, chromatic aberration, flashes, whip blur, 2.39:1 bars
const FX = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.075 }, uVig: { value: 0.85 }, uCA: { value: 0.012 }, uFlash: { value: 0 }, uFade: { value: 0 }, uWhip: { value: 0 }, uBar: { value: 0.5 }, uAspect: { value: 1.78 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uGrain, uVig, uCA, uFlash, uFade, uWhip, uBar, uAspect; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv, c = uv - 0.5; float r2 = dot(c, c);
      vec2 off = c * uCA * (0.4 + r2 * 2.0);
      vec3 col = vec3(texture2D(tDiffuse, uv - off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv + off).b);
      if (uWhip > 0.001) { vec3 s = col; for (int i = 1; i <= 6; i++) { float o = float(i) * 0.012 * uWhip; s += texture2D(tDiffuse, uv + vec2(o, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(o, 0.0)).rgb; } col = s / 13.0; }
      float v = smoothstep(0.95, 0.25, length(c * vec2(uAspect / 1.5, 1.0)));
      col *= mix(1.0, v, uVig);
      float n = hash(floor(uv * vec2(1280.0, 720.0)) + fract(uTime * 7.31) * 113.0) - 0.5;
      col += n * uGrain * (1.0 - 0.5 * col);
      col = mix(col, vec3(1.0, 0.97, 0.92), uFlash);
      col *= 1.0 - uFade;
      if (abs(uv.y - 0.5) > uBar) col = vec3(0.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

// ------------------------------------------------------------------ overlay (letterboxed text)
let ui = null;
function buildUI() {
  const st = document.createElement('style');
  st.textContent = `body.trl #hud,body.trl #menu,body.trl #cine,body.trl #bars,body.trl #chapter,body.trl #fade,body.trl #stick,body.trl .touchpad,body.trl .mute{display:none!important}
#trl{position:fixed;inset:0;z-index:36;pointer-events:none;display:none;font-family:inherit;color:#fff}
#trl>div{position:absolute;left:0;right:0;text-align:center;opacity:0}
#trl .sub{font-size:clamp(15px,1.7vw,26px);letter-spacing:.12em;text-shadow:0 2px 10px #000;color:#f1ece4}
#trl .loc{left:6vw;right:auto;text-align:left;border-left:2px solid #ffb02e;padding-left:12px}
#trl .loc b{display:block;font-size:clamp(16px,1.9vw,30px);letter-spacing:.35em;font-weight:800}
#trl .loc small{display:block;font-size:clamp(10px,.85vw,13px);letter-spacing:.4em;color:#ffb02e;margin-top:4px}
#trl .card{top:50%;transform:translateY(-50%)}
#trl .card b{display:block;font-size:clamp(34px,5vw,80px);font-weight:900;text-shadow:0 0 30px rgba(255,59,127,.35)}
#trl .card small{display:block;font-size:clamp(14px,1.5vw,22px);letter-spacing:1em;color:#ffb02e;margin-bottom:14px}
#trl .ttl{top:50%;transform:translateY(-50%)}
#trl .ttl .cn{font-size:clamp(48px,8.4vw,140px);font-weight:900;text-shadow:0 6px 50px rgba(255,60,120,.75),0 3px 8px #000;white-space:nowrap}
#trl .ttl .cn span{color:#ff3b7f}
#trl .ttl .en{font-size:clamp(12px,1.35vw,21px);letter-spacing:1.1em;color:#ffb02e;margin-top:10px;padding-left:1.1em}
#trl .end{top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:2.2vh;align-items:center}
#trl .end .l1{font-size:clamp(22px,2.6vw,42px);font-weight:900;letter-spacing:.3em}
#trl .end .l1 span{color:#ff3b7f}
#trl .end .gh{font-size:clamp(13px,1.3vw,20px);letter-spacing:.12em;color:#ffb02e;font-family:Menlo,Consolas,monospace}
#trl .end .sp{font-size:clamp(12px,1.05vw,16px);letter-spacing:.2em;color:#bbb}
#trl .hint{left:auto;right:4vw;width:auto;font-size:12px;color:#888;letter-spacing:.2em}`;
  document.head.appendChild(st);
  const d = document.createElement('div'); d.id = 'trl';
  d.innerHTML = '<div class="sub"></div><div class="loc"><b></b><small></small></div><div class="card"><small></small><b></b></div>'
    + '<div class="ttl"><div class="cn">海城<span>风云</span></div><div class="en">HAICHENG STORIES</div></div>'
    + '<div class="end"><div class="l1">海城<span>风云</span> · HAICHENG STORIES</div><div class="gh">github.com/ChaoYuZhang001/haicheng-3d</div><div class="sp">感谢 CiYuan2API 赞助的 kiro 高智 opus-5-5</div></div><div class="hint">按任意键跳过</div>';
  document.body.appendChild(d);
  const q = (s) => d.querySelector(s);
  ui = { root: d, sub: q('.sub'), loc: q('.loc'), locB: q('.loc b'), locS: q('.loc small'), card: q('.card'), cardS: q('.card small'), cardB: q('.card b'), ttl: q('.ttl'), cn: q('.ttl .cn'), en: q('.ttl .en'), end: q('.end'), hint: q('.hint'), last: {} };
}
const setText = (el, key, txt) => { if (ui.last[key] !== txt) { ui.last[key] = txt; el.textContent = txt; } };
const hhmm = (h) => { h = ((h % 24) + 24) % 24; const m = Math.floor((h % 1) * 60); return `${String(Math.floor(h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`; };
function overlay(sh, lt, t, clockNow, live) {
  const barPx = Math.max(0, (innerHeight - innerWidth / 2.39) / 2);
  // subtitle line
  let so = 0;
  if (sh.sub) { const [a, b] = sh.subAt; so = clamp((lt - a) / 0.5, 0, 1) * clamp((b - lt) / 0.5, 0, 1); setText(ui.sub, 'sub', sh.sub); }
  ui.sub.style.opacity = so; ui.sub.style.bottom = barPx + innerHeight * 0.06 + 'px';
  // location caption
  let lo = 0;
  if (sh.loc) { lo = clamp((lt - 0.35) / 0.4, 0, 1) * clamp((sh.dur - 0.35 - lt) / 0.4, 0, 1); setText(ui.locB, 'locB', sh.loc[0]); setText(ui.locS, 'locS', (sh.loc[1] ? sh.loc[1] + ' · ' : '') + hhmm(clockNow)); }
  ui.loc.style.opacity = lo; ui.loc.style.bottom = barPx + innerHeight * 0.05 + 'px'; ui.loc.style.transform = `translateX(${(1 - lo) * -14}px)`;
  // title card: letters close in while it fades up
  let co = 0;
  if (sh.card) {
    co = env(lt, sh.dur, 0.45, 0.35); const k = ease(clamp(lt / sh.dur, 0, 1));
    setText(ui.cardS, 'cs', sh.card[0]); setText(ui.cardB, 'cb', sh.card[1]);
    ui.cardB.style.letterSpacing = lerp(1.4, 0.45, k) + 'em'; ui.cardB.style.filter = `blur(${(1 - clamp(lt / 0.6, 0, 1)) * 8}px)`;
    ui.cardS.style.opacity = clamp((lt - 0.4) / 0.5, 0, 1);
  }
  ui.card.style.opacity = co;
  // main title on the bass hit
  let to = 0;
  if (sh.title) {
    to = clamp((sh.dur - lt) / 0.8, 0, 1); const k = 1 - Math.pow(1 - clamp(lt / 3.2, 0, 1), 3);
    ui.cn.style.transform = `scale(${lerp(1.22, 1, k)})`; ui.cn.style.letterSpacing = lerp(0.55, 0.22, k) + 'em';
    ui.en.style.opacity = clamp((lt - 0.7) / 0.8, 0, 1); ui.en.style.letterSpacing = lerp(1.6, 1.1, k) + 'em';
  }
  ui.ttl.style.opacity = to;
  ui.end.style.opacity = sh.end ? env(lt, sh.dur, 0.8, 1.0) : 0;
  ui.hint.style.opacity = live ? 0.7 : 0; ui.hint.style.bottom = barPx * 0.5 - 7 + 'px';
}

// ------------------------------------------------------------------ staging / restoring the game
let staged = null, pass = null, lastT = -1, lastShot = -1, live = null, streetT = 0;
const TRAILER_CUT = { trailer: true };
function stage() {
  if (staged) return;
  if (!A) buildActors();
  if (!ui) buildUI();
  const cam = G.camera, W = G.weather;
  const hidden = [];
  const hide = (o) => { if (o && o.visible) { hidden.push(o); o.visible = false; } };
  for (const p of G.peds) hide(p.mesh); for (const v of G.vehicles) hide(v.mesh); hide(G.player?.mesh);
  staged = {
    timeMode: G.settings.timeMode, clock: G.clock, weather: { rain: W.rain, target: W.target, t: W.t }, w2: G.weatherNow?.().to, lock: G.weatherLock,
    cine: G.cine, cutscene: G.cutscene, paused: G.paused, debugCam: G.debugCam, camP: cam.position.clone(), camQ: cam.quaternion.clone(), fov: cam.fov,
    hidden, bloom: G.bloom?.strength, wx: null,
  };
  G.settings.timeMode = 'fast'; // the env clock follows G.clock instead of the device clock
  G.cine = null; G.debugCam = null; G.cutscene = TRAILER_CUT; G.keys = {}; if (G.mouse) G.mouse.down = G.mouse.right = false;
  if (G.started) G.paused = true; // the world holds still; the trailer drives camera, sky and actors itself
  document.body.classList.add('trl'); // hides the HUD, menu and intro overlays (they may be shown again by timers meanwhile)
  for (const o of A.all) G.scene.add(o);
  pass = new ShaderPass(FX); G.composer.addPass(pass);
  ui.root.style.display = 'block';
  updateBeams();
  lastT = -1; lastShot = -1;
}
function unstage() {
  const s = staged; if (!s) return;
  staged = null;
  if (pass) { G.composer.removePass(pass); pass.dispose?.(); pass = null; }
  for (const o of A.all) { o.visible = false; G.scene.remove(o); }
  for (const o of s.hidden) o.visible = true;
  lightShow(false);
  ui.root.style.display = 'none';
  G.settings.timeMode = s.timeMode; G.clock = s.clock; Object.assign(G.weather, s.weather);
  if (s.w2 && G.setWeather) G.setWeather(s.w2, true);
  if (G.weatherLock !== undefined) G.weatherLock = s.lock;
  G.cine = s.cine; G.cutscene = s.cutscene; G.paused = s.paused; G.debugCam = s.debugCam;
  const cam = G.camera; cam.position.copy(s.camP); cam.quaternion.copy(s.camQ); cam.fov = s.fov; cam.updateProjectionMatrix();
  document.body.classList.remove('trl');
  if (G.bloom && s.bloom != null) G.bloom.strength = s.bloom;
  if (G.player) {
    G.player.firstFrame = true;
    const f = G.player.vehicle ? G.player.vehicle.pos : G.player.pos;
    updateEnv(0, f); updateWeather(0, f); updateStreet(1, cam.position); updateBeams();
  }
}
let showOn = false;
function lightShow(on) {
  if (on === showOn || !G.lightShow) return; showOn = on;
  try {
    const ls = G.lightShow;
    if (typeof ls === 'function') ls(on);
    else if (on) (ls.start || ls.play || ls.on)?.call(ls); else (ls.stop || ls.off)?.call(ls);
  } catch (e) { console.error('trailer: lightShow', e); }
}

// ------------------------------------------------------------------ one frame of the trailer at time t
const _shake = (t, a) => a * (Math.sin(t * 13.1) * 0.6 + Math.sin(t * 23.7 + 1.3) * 0.3 + Math.sin(t * 41.9 + 2.1) * 0.1);
function frame(t, live) {
  stage();
  t = clamp(t, 0, TRAILER_LENGTH - 1e-3);
  const dt = lastT < 0 ? 0 : clamp(t - lastT, 0, 0.1); lastT = t;
  const i = shotAt(t), sh = SHOTS[i], lt = t - sh.start, k = ease(clamp(lt / sh.dur, 0, 1)), s = t - sh.sceneStart;
  const cut = i !== lastShot; lastShot = i;
  // time of day and weather for this shot
  const clockNow = Array.isArray(sh.clock) ? lerp(sh.clock[0], sh.clock[1], k) : sh.clock;
  G.clock = clockNow;
  const rain = sh.rain || 0, W = G.weather; W.rain = W.target = rain; W.t = 1e6;
  const wx = rain > 0.5 ? 'rain' : 'clear';
  if (staged.wx !== wx) { staged.wx = wx; G.setWeather?.(wx, true); }
  lightShow(sh.scene === 'show');
  // actors
  for (const o of A.all) o.visible = false;
  let gun = 0;
  if (sh.scene) gun = SCENES[sh.scene](s, lt) || 0;
  // camera
  const cam = G.camera;
  let fov = 50;
  if (sh.cam) fov = sh.cam(lt, k, s); else { P.set(0, 60, 200); L.set(60, 40, -200); }
  if (sh.shake) { P.x += _shake(t, sh.shake * 4); P.y += _shake(t + 7, sh.shake * 3); L.x += _shake(t + 3, sh.shake * 10); L.y += _shake(t + 11, sh.shake * 8); }
  cam.position.copy(P); cam.lookAt(L);
  let whip = 0, wdir = 1;
  for (const c of CUT_WHIP) { const d = t - c, w = Math.max(0, 1 - Math.abs(d) / 0.16); if (w > whip) { whip = w; wdir = d < 0 ? 1 : -1; } }
  if (whip > 0) cam.rotateY(wdir * whip * whip * 0.45);
  cam.fov = fov; cam.updateProjectionMatrix();
  // sky, sun, rain, street tiles, lights
  updateEnv(dt, L); G.clock = clockNow; updateWeather(dt, L);
  if (cut || (streetT -= dt) <= 0 || !live) { streetT = 0.3; updateStreet(1, cam.position); }
  headMat.emissiveIntensity = 0.3 + G.night * 3; tailMat.emissiveIntensity = 0.3 + G.night * 1.8;
  if (G.bloom) G.bloom.strength = 0.25 + G.night * 0.7;
  // post
  const u = pass.uniforms;
  let flash = 0; for (const c of CUT_FLASH) { const d = t - c; if (d >= 0 && d < 0.6) flash = Math.max(flash, Math.exp(-d * 8) * 0.85); }
  u.uFlash.value = Math.min(1, flash + gun * 0.12);
  let fade = sh.black ? 1 : sh.dim || 0;
  if (sh.fadeIn) fade = Math.max(fade, 1 - clamp(lt / sh.fadeIn, 0, 1));
  if (live && live.skipAt != null) fade = Math.max(fade, clamp((live.now - live.skipAt) / 0.5, 0, 1));
  u.uFade.value = fade; u.uWhip.value = whip; u.uTime.value = t;
  u.uAspect.value = innerWidth / innerHeight; u.uBar.value = Math.min(0.5, innerWidth / 2.39 / innerHeight / 2);
  u.uCA.value = 0.008 + whip * 0.02 + flash * 0.01;
  overlay(sh, lt, t, clockNow, !!live);
  return { shot: sh.id, lt: +lt.toFixed(2), clock: +clockNow.toFixed(2) };
}

// ------------------------------------------------------------------ live playback
function playTrailer() {
  if (live) return live.promise;
  stage();
  initAudio(); stopMenuMusic(0.4);
  const ctx = audioCtx();
  let clockFn, music = null, duck = null;
  if (ctx && ctx.state === 'running') {
    const t0 = ctx.currentTime + 0.25, gm = audioMaster(), out = ctx.createGain();
    // the score goes straight to the speakers at the game's usual level; the game's own bus (engine, ambience, radio) ducks out meanwhile
    out.gain.value = gm.gain.value || 0.6; out.connect(ctx.destination);
    duck = { gm, v: gm.gain.value }; gm.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    music = buildScore(ctx, out, t0);
    clockFn = () => ctx.currentTime - t0;
    G.scoreUntil = t0 + TRAILER_LENGTH + 1;
  } else { const w0 = performance.now() + 250; clockFn = () => (performance.now() - w0) / 1000; }
  let done;
  live = { music, clockFn, now: 0, skipAt: null, startedAt: performance.now(), promise: new Promise((r) => { done = r; }) };
  const L_ = live;
  const swallow = (e) => { e.stopImmediatePropagation(); e.preventDefault?.(); if (performance.now() - L_.startedAt > 600) skip(); };
  const kinds = ['keydown', 'mousedown', 'touchstart', 'pointerdown'];
  for (const k of kinds) addEventListener(k, swallow, { capture: true, passive: false });
  const skip = () => { if (L_.skipAt != null) return; L_.skipAt = L_.now; music?.stop(0.5); };
  const finish = () => {
    if (live !== L_) return;
    for (const k of kinds) removeEventListener(k, swallow, { capture: true });
    music?.stop(0.3); G.scoreUntil = 0; live = null;
    if (duck) { const c = audioCtx(); duck.gm.gain.cancelScheduledValues(c.currentTime); duck.gm.gain.setTargetAtTime(duck.v, c.currentTime + 0.3, 0.3); }
    unstage();
    if (!G.started && localStorage.getItem('haicheng-music') !== 'off') startMenuMusic();
    done();
  };
  L_.skip = skip; L_.finish = finish;
  const tick = () => {
    if (live !== L_) return;
    L_.now = Math.max(0, clockFn());
    if (L_.now >= TRAILER_LENGTH || (L_.skipAt != null && L_.now - L_.skipAt > 0.55)) return finish();
    frame(L_.now, L_);
    if (G.loopOff) G.composer.render(); // tests switch the game's own loop off
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return L_.promise;
}

// ------------------------------------------------------------------ the score
// 100 BPM in D minor (Dm | Bb | F | C), played on the instruments of instruments.js, built on the game's main theme (score.js).
// Cold open: low drone, a ticking clock, a heartbeat, a distant erhu. Build: piano and spiccato ostinato, the dizi and the erhu
// state the theme over the city flyovers, taiko and horns join on Nanjing Road. Card: a snare roll and riser, a breath of silence.
// Drop (chase, helicopter, speedboat): hybrid beat, driven bass, horn stabs, erhu theme an octave up, pipa tremolo.
// Shootout: the beat stutters with the gunfire. Hero: breakdown on piano, guzheng and a quiet erhu. Rain: half-time groove,
// then the full beat for the light show. Sunrise: strings and choir climb into the title hit. End card: guzheng, fade.
function buildScore(ctx, out, t0) {
  const mx = createMixer(ctx, out, { gain: 1, thresh: -16 });
  const G = mx.group(1), live = !mx.offline;
  compose(band(G), t0);
  // live: notes are rendered as they come within the look-ahead; idle time renders the rest of the score before that
  if (live) mx.warm((W) => compose(band(W), t0));
  // section dynamics: quiet cold open, the build grows over the city shots, a breath of silence before the drop, full level
  // for the chase, a breakdown for the hero, the rain builds into the light show, the sunrise climbs into the title, fade out
  const S = (id) => t0 + SHOTS.find((s) => s.id === id).start, END = t0 + TRAILER_LENGTH;
  G.auto((g) => {
    const set = (t, v) => g.setValueAtTime(v, t), lin = (t, v) => g.linearRampToValueAtTime(v, t);
    set(t0, 0.6); set(S('river'), 0.6); lin(S('card'), 0.8); lin(S('chaseA') - 0.32, 0.86); lin(S('chaseA') - 0.05, 0.08); set(S('chaseA'), 1);
    set(S('shoot'), 1); lin(S('hero') - 0.05, 0.95); lin(S('hero') + 0.1, 0.6);
    set(S('rain'), 0.62); lin(S('rain') + 0.05, 0.76); lin(S('show') - 0.05, 0.84); set(S('show'), 1);
    set(S('sunrise') - 0.05, 1); lin(S('sunrise') + 0.1, 0.66); lin(S('title') - 0.1, 0.94); set(S('title'), 1);
    set(S('end'), 1); lin(S('end') + 1, 0.85); set(END - 1.4, 0.85); lin(END, 0);
  });
  G.go(live ? 6 : Infinity);
  return {
    stop(fade = 0.5) { G.fade(0, fade); G.stop(ctx.currentTime + fade + 0.05); },
  };
}
G.trailerScore = buildScore; // tests: render the score into any context
function compose(B, t0) {
  const T = (x) => t0 + x, S = (id) => T(SHOTS.find((s) => s.id === id).start);
  const CHORDS = [[38, [50, 57, 62, 65, 69]], [34, [50, 58, 62, 65]], [41, [53, 57, 60, 65]], [36, [48, 55, 60, 64, 67]]];
  const OST = [0, 12, 7, 12, 0, 12, 7, 19]; // root / fifth / octave, fits every chord
  const full = (tb, j, v = 1, o = {}) => { // one bar of the full hybrid beat
    const [root, ch] = CHORDS[j % 4];
    for (let b = 0; b < 4; b++) B.drum('kick', tb + b * BEAT, 0.9 * v);
    B.drum('snare', tb + BEAT, 0.75 * v); B.drum('snare', tb + 3 * BEAT, 0.8 * v);
    for (let k = 0; k < 16; k++) B.drum(k % 4 === 2 ? 'ohat' : 'hat', tb + k * 0.15, (k % 2 ? 0.45 : 0.8) * v * (k % 4 === 2 ? 0.5 : 1));
    for (let k = 0; k < 16; k++) B.bass(root + ([3, 7, 11, 14].includes(k) ? 12 : 0), tb + k * 0.15, 0.13, 0.42 * v, 650);
    for (let k = 0; k < 8; k++) B.spic(root + 12 + OST[k], tb + k * 0.3, (k % 2 ? 0.3 : 0.45) * v);
    B.taiko(0, tb, 0.55 * v); B.taiko(2, tb + 2.5 * BEAT, 0.3 * v); B.taiko(1, tb + 3.5 * BEAT, 0.35 * v);
    if (!o.noStabs) { B.brass(ch.slice(0, 4).map((m) => m + 12), tb, 0.32, 0.4 * v, { attack: 0.01, release: 0.2, cutoff: 2600 }); B.brass(ch.slice(0, 4).map((m) => m + 12), tb + 1.5, 0.22, 0.32 * v, { attack: 0.01, release: 0.2, cutoff: 2400 }); }
    B.strings(ch, tb, BAR, 0.22 * v, { attack: 0.15, release: 0.5, cutoff: 2600 });
  };

  // cold open: low drone, ticking clock, heartbeat, a distant erhu
  B.boom(T(0.15), 0.7);
  B.strings([26, 38], T(0), 6, 0.5, { attack: 2.5, release: 0.6, cutoff: 500, sweep: [[5.8, 1100]] });
  B.choir([50, 57], T(0.5), 5.3, 0.1, { attack: 3, release: 0.6 });
  for (let k = 0, x = 1.2; x < 5.9; x += BEAT, k++) B.drum(k % 2 ? 'tock' : 'tick', T(x), 0.35);
  for (const x of [3.0, 4.2, 5.4]) { B.taiko(1, T(x), 0.32); B.taiko(1, T(x + 0.24), 0.2); }
  B.erhu([[69, 0, 2, 's'], [72, 2, 1], [74, 3, 2.6, 'v']], T(1.8), BEAT, 0.28);
  B.riser(T(4.5), T(6) - 0.03, 0.2);
  // build (9 bars over the four city shots)
  for (let j = 0; j < 9; j++) {
    const tb = T(6 + j * BAR), [root, ch] = CHORDS[j % 4];
    B.strings(ch, tb, BAR, 0.2 + j * 0.022, { attack: j ? 0.5 : 1.6, release: 0.7, cutoff: 900 + j * 260 });
    B.strings([root, root + 12], tb, BAR, 0.3, { attack: 0.3, release: 0.6, cutoff: 600 + j * 60 });
    for (let k = 0; k < 8; k++) B.piano(ch[[0, 2, 3, 2, 1, 2, 3, 4][k] % ch.length] + 12, tb + k * 0.3, (k % 2 ? 0.16 : 0.24) * (j < 2 ? 1 : 0.75));
    if (j >= 2) for (let k = 0; k < 8; k++) B.spic(root + 12 + OST[k], tb + k * 0.3, (k % 2 ? 0.22 : 0.34) * (0.7 + j * 0.05));
    if (j >= 5) { B.taiko(0, tb, 0.55); B.taiko(2, tb + 1.5 * BEAT, 0.3); B.taiko(1, tb + 2 * BEAT, 0.42); B.taiko(2, tb + 3 * BEAT, 0.28); }
    if (j >= 7) { B.drum('kick', tb, 0.7); B.drum('kick', tb + 2 * BEAT, 0.6); B.drum('snare', tb + 2 * BEAT, 0.5); for (let k = 0; k < 8; k++) B.drum('hat', tb + k * 0.3 + 0.15, 0.45); }
    if (j >= 6 && j % 2) { B.tom(110, tb + 3 * BEAT, 0.45); B.tom(90, tb + 3.5 * BEAT, 0.5); }
    if (j >= 7) B.brass(ch.slice(0, 3), tb, BAR, 0.26 + (j - 7) * 0.08, { attack: 0.6, release: 0.5, cutoff: 1300, sweep: [[BAR, 2400]] });
  }
  B.gliss([62, 65, 67, 69, 72, 74, 77, 79, 81], S('river') + 0.05, 0.06, 0.4);
  B.dizi([[69, 0, 1.5], [72, 1.5, 0.5], [74, 2, 2], [77, 4, 1], [74, 5, 1], [72, 6, 2, 'v']], S('river') + 2 * BAR, BEAT, 0.34);
  B.erhu(THEME_A.concat(THEME_B), S('lujiazui'), BEAT, 0.5);
  B.erhu(shift([[77, 0, 1], [79, 1, 0.5], [81, 1.5, 0.5], [84, 2, 2, 'a'], [86, 4, 1.5, 'v'], [84, 5.5, 0.5], [81, 6, 2]]), S('nanjing'), BEAT, 0.55);
  B.choir([62, 65, 69], S('nanjing'), 2 * BAR, 0.16, { attack: 1.5, release: 0.4 });
  for (const id of ['river', 'lujiazui', 'bund', 'nanjing']) B.hit(S(id), id === 'river' ? 0.6 : 0.4);
  B.boom(S('river'), 0.6);
  // the card: snare roll and riser into the drop, a breath of silence before it
  { const a = S('card'), b = S('chaseA'); B.hit(a, 0.5); B.boom(a, 0.6);
    B.strings([26, 38], a, 3.3, 0.4, { attack: 0.05, release: 0.2, cutoff: 700 });
    B.braam(26, a, 0.5);
    for (let x = a; x < b - 0.4;) { const k = (x - a) / (b - 0.4 - a); B.drum('snare', x, 0.12 + k * 0.5); x += lerp(0.3, 0.035, Math.pow(k, 1.4)); }
    B.riser(a, b - 0.3, 0.38); B.revCym(b - 1.8, b - 0.3, 0.32); } // then the level ducks: a breath of silence, and the drop
  // drop: chase, helicopter, speedboat
  { const a = S('chaseA'); B.hit(a, 1); B.boom(a, 0.85); B.crash(a, 0.5); B.braam(26, a, 0.45); B.gong(a, 0.25);
    for (let j = 0; j < 7; j++) full(a + j * BAR, j, 1, { noStabs: j === 3 || j === 4 });
    B.erhu(shift(THEME_A.concat(THEME_B2), 0, 0), a, BEAT, 0.62);
    B.pipa(81, a + 4 * BAR, 0.32, { trem: 1.2 }); B.pipa(79, a + 4.5 * BAR, 0.3, { trem: 1.2 }); B.pipa(77, a + 5 * BAR, 0.32, { trem: 1.2 }); B.pipa(76, a + 5.5 * BAR, 0.32, { trem: 1.0 });
    B.brass([50, 57, 62], S('heli'), 2 * BAR, 0.5, { attack: 0.4, release: 0.4, cutoff: 1500, sweep: [[1, 2800]] });
    B.choir([62, 69, 74], S('heli'), 2 * BAR, 0.22, { attack: 0.8, release: 0.4 });
    B.dizi([[86, 0, 1, 'a'], [84, 1, 0.5], [81, 1.5, 0.5], [79, 2, 1], [81, 3, 1], [77, 4, 1.5], [79, 5.5, 0.5], [74, 6, 2, 'v']], S('boat'), BEAT, 0.44);
    for (const id of ['chaseB', 'chaseC', 'boat']) B.whoosh(S(id), 0.45);
    for (const id of ['chaseB', 'chaseC', 'heli', 'boat']) B.hit(S(id), id === 'heli' ? 0.8 : 0.45);
    B.crash(S('heli'), 0.4); B.revCym(S('shoot') - 1.2, S('shoot') - 0.03, 0.2); }
  // shootout: the beat stutters with the gunfire
  { const a = S('shoot'); B.hit(a, 0.8); B.braam(26, a, 0.35);
    for (const [s, who] of GUNS) { B.drum('gun', a + s, who ? 0.42 : 0.55); B.drum('kick', a + s, 0.5); B.bass(38, a + s, 0.1, 0.45, 900); }
    for (let k = 0; k < 22; k++) B.drum('hat', a + k * 0.15, 0.4);
    B.strings([50, 51, 57], a, 3.4, 0.25, { attack: 0.05, release: 0.3, cutoff: 3000 });
    B.hit(a + 1.2, 0.35); B.hit(a + 2.4, 0.4); }
  // the hero: breakdown
  { const a = S('hero'); B.boom(a, 0.35);
    B.strings([50, 57, 62, 65], a, 4.4, 0.3, { attack: 0.7, release: 1.4, cutoff: 1500 });
    B.strings([38], a, 4.6, 0.3, { attack: 0.4, release: 1, cutoff: 600 });
    [62, 69, 74, 77, 74, 69, 58, 65, 70, 74].forEach((m, i) => B.piano(m, a + i * 0.45, i % 5 ? 0.18 : 0.26));
    B.erhu([[74, 0, 1], [72, 1, 0.5], [69, 1.5, 0.5], [67, 2, 1, 'g'], [69, 3, 3.5, 'v']], a + 0.6, BEAT, 0.36);
    B.zheng(81, a + 3.6, 0.3, { bend: 2, bendAt: 0.3, bendBack: 0.8 }); }
  // rain: half-time groove, then the full beat with the light show
  { const a = S('rain'); B.hit(a, 0.55); B.boom(a, 0.5);
    for (let j = 0; j < 2; j++) { const tb = a + j * BAR, [root, ch] = CHORDS[j % 4];
      B.drum('kick', tb, 0.8); B.drum('kick', tb + 1.5 * BEAT, 0.55); B.drum('snare', tb + 2 * BEAT, 0.8); B.taiko(0, tb, 0.4);
      for (let k = 0; k < 8; k++) { B.drum('hat', tb + k * 0.3, k % 2 ? 0.4 : 0.6); B.bass(root, tb + k * 0.3, 0.24, 0.36, 420); }
      B.strings(ch, tb, BAR, 0.28, { attack: 0.4, release: 0.6, cutoff: 1600 });
      [0, 2, 3, 5, 6].forEach((k, i) => B.zheng(ch[(i + j) % ch.length] + 12, tb + k * 0.3, 0.28)); }
    B.dizi([[74, 0, 1], [77, 1, 1], [79, 2, 2, 'v'], [77, 4, 1], [74, 5, 0.5], [72, 5.5, 0.5], [74, 6, 2]], a, BEAT, 0.34);
    { const tb = a + 2 * BAR; B.drum('kick', tb, 0.8); B.drum('snare', tb + BEAT, 0.6); for (let k = 0; k < 6; k++) B.tom(130 - k * 12, tb + 0.6 + k * 0.15, 0.4 + k * 0.05); B.riser(tb, S('show') - 0.03, 0.25); }
    const b = S('show'); B.hit(b, 0.8); B.crash(b, 0.45);
    for (let j = 0; j < 2; j++) full(b + j * BAR, j + 1, 1.05);
    B.erhu(shift(THEME_A, 0, 0, 1), b, BEAT, 0.62);
    B.brass([62, 65, 69], b, 2 * BAR, 0.3, { attack: 0.3, release: 0.4, cutoff: 2000 }); }
  // sunrise: strings and choir climb into the title
  { const a = S('sunrise'), b = S('title'); B.hit(a, 0.45); B.gong(a, 0.2);
    [[34, [58, 62, 65, 70]], [41, [57, 60, 65, 69, 72]], [36, [60, 64, 67, 72, 76]]].forEach(([root, ch], j) => {
      B.strings(ch, a + j * BAR, BAR, 0.24 + j * 0.08, { attack: 0.8, release: 0.5, cutoff: 1500 + j * 1300 });
      B.strings([root, root + 12], a + j * BAR, BAR, 0.32, { attack: 0.3, release: 0.4, cutoff: 800 });
      B.choir(ch.slice(1), a + j * BAR, BAR, 0.12 + j * 0.05, { attack: 0.8, release: 0.4 });
    });
    B.high([81, 86], a, 3 * BAR, 0.12, { attack: 2, release: 0.4, cutoff: 7000 });
    B.erhu([[74, 0, 2], [77, 2, 1], [79, 3, 1], [81, 4, 3, 'v'], [84, 7, 1], [86, 8, 3.8, 'av']], a + 0.2, BEAT, 0.5);
    for (let k = 4; k < 12; k++) B.taiko(1, a + k * BEAT, 0.18 + k * 0.03);
    for (let x = a + 2 * BAR; x < b - 0.15;) { const k = (x - a - 2 * BAR) / (BAR - 0.15); B.drum('snare', x, 0.18 + k * 0.45); x += lerp(0.15, 0.035, k); }
    B.riser(a + 1.5 * BAR, b - 0.1, 0.4); B.revCym(b - 1.8, b - 0.08, 0.34); }
  // title: the hit
  { const a = S('title'); B.hit(a, 1.1); B.boom(a, 0.9); B.gong(a + 0.01, 0.5); B.crash(a, 0.5); B.drum('kick', a, 1); B.taiko(0, a, 0.9); B.braam(26, a, 0.45);
    B.brass([38, 45, 50, 57, 62, 65], a, 2.6, 0.62, { attack: 0.03, release: 3, cutoff: 3600, sweep: [[3, 1000]] });
    B.strings([38, 50, 57, 62, 65, 69, 74], a, 3, 0.55, { attack: 0.03, release: 3.5, cutoff: 5000, sweep: [[4, 1500]] });
    B.choir([62, 65, 69, 74], a, 3.5, 0.28, { attack: 0.1, release: 3 });
    B.gliss([62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86], a + 0.06, 0.045, 0.45);
    B.strings([50, 57, 62, 65], a + 2.5, 4.4, 0.22, { attack: 1.5, release: 1.5, cutoff: 1200 }); }
  // end card
  { const a = S('end'); B.strings([50, 57, 62, 64, 69], a, 4.2, 0.24, { attack: 1, release: 1.6, cutoff: 1500 });
    B.strings([38], a, 4.5, 0.26, { attack: 0.6, release: 1.4, cutoff: 600 });
    [74, 69, 67, 62].forEach((m, i) => B.zheng(m, a + 0.8 + i * 0.9, 0.36, i === 3 ? { vib: 0.25 } : undefined));
    B.dizi([[81, 0, 1.5], [79, 1.5, 0.5], [74, 2, 3, 'v']], a + 0.5, BEAT, 0.22); }
}

// renders the whole score offline and returns it as a base64 16-bit stereo WAV
async function trailerAudio(sampleRate = 44100) {
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const len = Math.ceil(sampleRate * TRAILER_LENGTH), ctx = new Off(2, len, sampleRate);
  buildScore(ctx, ctx.destination, 0);
  const buf = await ctx.startRendering();
  const n = buf.length, ch = buf.numberOfChannels, ab = new ArrayBuffer(44 + n * ch * 2), v = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * ch * 2, true);
  const chans = []; for (let c = 0; c < ch; c++) chans.push(buf.getChannelData(c));
  let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, chans[c][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  const bytes = new Uint8Array(ab); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ------------------------------------------------------------------ camera path check against the world colliders
function insideSolid(p) {
  for (const c of near(p.x, p.z)) {
    if (p.y > c.h || p.y < c.y0) continue;
    if (c.type === 0 ? p.x >= c.minX && p.x <= c.maxX && p.z >= c.minZ && p.z <= c.maxZ : (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < c.r * c.r) return true;
  }
  return p.y < groundY(p.x, p.z) + 0.25;
}
function trailerCheck(samples = 16) {
  const out = [];
  for (const sh of SHOTS) {
    if (!sh.cam || sh.black) continue;
    let inside = 0, blocked = 0, minClear = Infinity;
    for (let i = 0; i <= samples; i++) {
      const lt = (i / samples) * sh.dur * 0.999, k = ease(lt / sh.dur), s = sh.start + lt - sh.sceneStart;
      sh.cam(lt, k, s);
      if (insideSolid(P)) inside++;
      const d = _d.copy(L).sub(P), dist = d.length(); d.divideScalar(dist);
      const subj = sh.scene && sh.scene !== 'show' && sh.scene !== 'bund' ? dist : Math.min(dist, 120); // actors must be visible; scenery shots only need open air ahead
      const hit = raycastWorld(P, d, subj);
      if (hit < subj - 1.5) blocked++;
      for (const dir of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) minClear = Math.min(minClear, raycastWorld(P, _v.set(...dir), 30));
    }
    out.push({ shot: sh.id, inside, blocked, minClear: +minClear.toFixed(1) });
  }
  return out;
}

G.playTrailer = playTrailer;
G.trailerFrame = (t) => frame(t, null);
G.stopTrailer = () => { if (live) { live.skip(); live.finish(); } else unstage(); };
G.trailerAudio = trailerAudio;
G.trailerCheck = trailerCheck;
G.TRAILER_LENGTH = TRAILER_LENGTH;
G.TRAILER_SHOTS = SHOTS.map((s) => ({ id: s.id, start: +s.start.toFixed(2), dur: +s.dur.toFixed(2) }));

export const plugin = {
  name: 'trailer',
  init() {
    const b = $('btnTrailer'); if (b) b.onclick = (e) => { e.stopPropagation(); playTrailer(); };
    if (/[?&]trailer=1/.test(location.search)) { // autoplay once the main menu is up (after the "press any key" screen, so the score can play)
      const iv = setInterval(() => { if ($('menu')?.style.display === 'flex') { clearInterval(iv); playTrailer(); } }, 250);
    }
  },
};
