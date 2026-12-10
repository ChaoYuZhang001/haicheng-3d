// Fully synthesized audio (WebAudio): engine, gunshots, explosions, siren, horn, radio
import { G } from './state.js';
import { createScore } from './score.js';

// volume buses (settings menu): `master` carries the sound effects (feature modules connect to it too); music and the radio have their own buses
let mainOut, musicBus, radioBus; const vols = { master: 1, music: 1, sfx: 1, radio: 1 };
let ctx, master, engOsc, engOsc2, engGain, engFilter, engPulse, pulseLfo, pulseDepth, whineOsc, whineGain, servoOsc, servoGain, clatF, clatLfo, clatLevel, roarF, roarGain, vox = '', sirenOsc, sirenGain, noiseBuf, radio, ambient, chopLfo, chopLevel;
export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  mainOut = ctx.createGain(); mainOut.gain.value = 0.6; mainOut.connect(ctx.destination);
  master = ctx.createGain(); master.connect(mainOut); musicBus = ctx.createGain(); musicBus.connect(mainOut); radioBus = ctx.createGain(); radioBus.connect(mainOut);
  applyVolumes(true);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // engine
  engOsc = ctx.createOscillator(); engOsc.type = 'sawtooth';
  engOsc2 = ctx.createOscillator(); engOsc2.type = 'square';
  engFilter = ctx.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 400;
  engGain = ctx.createGain(); engGain.gain.value = 0;
  engOsc.connect(engFilter); engOsc2.connect(engFilter);
  // per-vehicle voices: an LFO throbs the engine level (diesel and tank pulse, motorbike rasp; depth 0 for cars)
  engPulse = ctx.createGain(); engPulse.gain.value = 1; engFilter.connect(engPulse); engPulse.connect(engGain); engGain.connect(master);
  pulseLfo = ctx.createOscillator(); pulseDepth = ctx.createGain(); pulseDepth.gain.value = 0; pulseLfo.connect(pulseDepth); pulseDepth.connect(engPulse.gain);
  engOsc.start(); engOsc2.start(); pulseLfo.start();
  // tank turbo and jet turbine whine; turret traverse servo
  whineOsc = ctx.createOscillator(); whineOsc.type = 'sine'; whineGain = ctx.createGain(); whineGain.gain.value = 0; whineOsc.connect(whineGain); whineGain.connect(master); whineOsc.start();
  servoOsc = ctx.createOscillator(); servoOsc.type = 'triangle'; servoGain = ctx.createGain(); servoGain.gain.value = 0; servoOsc.connect(servoGain); servoGain.connect(master); servoOsc.start();
  // track clatter: narrow band noise chopped by a square LFO at the track-link rate (squeaky metal rattle)
  const clatSrc = ctx.createBufferSource(); clatSrc.buffer = noiseBuf; clatSrc.loop = true;
  clatF = ctx.createBiquadFilter(); clatF.type = 'bandpass'; clatF.frequency.value = 2200; clatF.Q.value = 3;
  const clatAmp = ctx.createGain(); clatAmp.gain.value = 1; clatLevel = ctx.createGain(); clatLevel.gain.value = 0;
  clatLfo = ctx.createOscillator(); clatLfo.type = 'square'; clatLfo.frequency.value = 10; clatLfo.connect(clatAmp.gain);
  clatSrc.connect(clatF); clatF.connect(clatAmp); clatAmp.connect(clatLevel); clatLevel.connect(master); clatSrc.start(); clatLfo.start();
  // jet: continuous turbine roar
  const roarSrc = ctx.createBufferSource(); roarSrc.buffer = noiseBuf; roarSrc.loop = true; roarSrc.playbackRate.value = 0.9;
  roarF = ctx.createBiquadFilter(); roarF.type = 'lowpass'; roarF.frequency.value = 600; roarF.Q.value = 0.7;
  roarGain = ctx.createGain(); roarGain.gain.value = 0; roarSrc.connect(roarF); roarF.connect(roarGain); roarGain.connect(master); roarSrc.start(0, 0.7);
  // helicopter rotor: low filtered noise whose level an LFO pulses once per blade pass
  const chopSrc = ctx.createBufferSource(); chopSrc.buffer = noiseBuf; chopSrc.loop = true;
  const chopF = ctx.createBiquadFilter(); chopF.type = 'lowpass'; chopF.frequency.value = 260; chopF.Q.value = 1.2;
  const chopAmp = ctx.createGain(); chopAmp.gain.value = 1; // the LFO swings this between 0 and 2: one pulse per cycle
  chopLevel = ctx.createGain(); chopLevel.gain.value = 0;
  chopLfo = ctx.createOscillator(); chopLfo.type = 'sine'; chopLfo.frequency.value = 18;
  const depth = ctx.createGain(); depth.gain.value = 1; chopLfo.connect(depth); depth.connect(chopAmp.gain);
  chopSrc.connect(chopF); chopF.connect(chopAmp); chopAmp.connect(chopLevel); chopLevel.connect(master);
  chopSrc.start(); chopLfo.start();
  // siren
  sirenOsc = ctx.createOscillator(); sirenOsc.type = 'triangle'; sirenGain = ctx.createGain(); sirenGain.gain.value = 0;
  sirenOsc.connect(sirenGain); sirenGain.connect(master); sirenOsc.start();
  // city ambience: filtered noise
  const amb = ctx.createBufferSource(); amb.buffer = noiseBuf; amb.loop = true;
  const af = ctx.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 300;
  ambient = ctx.createGain(); ambient.gain.value = 0.05;
  amb.connect(af); af.connect(ambient); ambient.connect(master); amb.start();
  // silence everything while the tab is hidden (the menu loop and the intro run on the audio clock, so they pause with it)
  document.addEventListener('visibilitychange', () => { (document.hidden ? ctx.suspend() : ctx.resume())?.catch?.(() => {}); });
}

// volumes 0..1 for master / music / sfx / radio; kept until the context exists
export function setVolumes(v) { Object.assign(vols, v); if (ctx) applyVolumes(); }
function applyVolumes(now) {
  const t = ctx.currentTime, set = (g, v) => (now ? (g.gain.value = v) : g.gain.setTargetAtTime(v, t, 0.04));
  set(mainOut, 0.6 * vols.master); set(master, vols.sfx); set(musicBus, vols.music); set(radioBus, vols.radio);
}
// shared with feature modules (weather thunder, metro chimes, the trailer): the context, master bus and the noise source
export const audioCtx = () => ctx;
export const audioMaster = () => master;
export const audioNoise = () => noiseBuf;
// voice.js: the volume settings, and a short dip of the music and radio while a line is spoken (k = 1 restores)
export const audioVolumes = () => vols;
export function duckMusic(k) { if (!ctx) return; const t = ctx.currentTime; musicBus.gain.setTargetAtTime(vols.music * k, t, 0.25); radioBus.gain.setTargetAtTime(vols.radio * k, t, 0.25); }
export function sfxNoise(dur, freq, q, vol, type = 'lowpass') { if (ctx) noise(dur, freq, q, vol, type); }
export function sfxTone(freq, dur, vol, type = 'sine', slide = 0) { if (ctx) tone(freq, dur, vol, type, slide); }
function noise(dur, freq, q, vol, type = 'lowpass', decay = 4) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); const t = ctx.currentTime;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(freq, dur, vol, type = 'sine', slide = 0) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = ctx.createGain(), t = ctx.currentTime;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

// cinematic intro score; ducks the city ambience and radio while it plays
let score;
export function playScore() {
  if (!ctx) return null;
  if (!score) score = createScore(ctx, musicBus);
  const t0 = ctx.currentTime + 0.15, h = score.play(t0);
  G.scoreUntil = t0 + 22;
  return h;
}
// main-menu theme (loops until stopped); the city ambience stays low under it
let menuTheme = null;
export function startMenuMusic() {
  if (!ctx || menuTheme) return;
  if (!score) score = createScore(ctx, musicBus);
  ambient.gain.setTargetAtTime(0.008, ctx.currentTime, 0.3);
  menuTheme = score.menu();
}
export function stopMenuMusic(fade = 1) {
  if (!menuTheme) return;
  menuTheme.stop(fade); menuTheme = null;
}
export function menuMusicPlaying() { return !!menuTheme; }
export function audioTime() { return ctx ? ctx.currentTime : 0; }

export function sfx(name, vol = 1, pos = null) {
  if (!ctx) return;
  if (pos && G.player) {
    const pp = G.player.vehicle ? G.player.vehicle.pos : G.player.pos;
    const d = Math.hypot(pos.x - pp.x, pos.z - pp.z); vol *= Math.max(0, 1 - d / 120);
    if (!(vol >= 0.02)) return; // also drops NaN from a bad position
  }
  switch (name) {
    case 'pistol': noise(0.25, 1800, 1, 0.9 * vol); tone(140, 0.12, 0.5 * vol, 'square', -90); break;
    case 'smg': noise(0.12, 2400, 1, 0.6 * vol); tone(180, 0.06, 0.3 * vol, 'square', -100); break;
    case 'rifle': noise(0.35, 1400, 0.8, 1 * vol); tone(90, 0.2, 0.6 * vol, 'sawtooth', -60); break;
    case 'shotgun': noise(0.5, 900, 0.7, 1.2 * vol); tone(70, 0.3, 0.7 * vol, 'sawtooth', -40); break;
    // a hard crack, then the report rolling back off the buildings
    case 'sniper': noise(0.45, 2600, 0.9, 1.25 * vol); tone(62, 0.4, 0.8 * vol, 'sawtooth', -30); setTimeout(() => noise(1.6, 520, 0.5, 0.32 * vol), 130); setTimeout(() => noise(1.2, 380, 0.5, 0.16 * vol), 520); break;
    case 'explosion': noise(1.8, 400, 0.5, 1.6 * vol); tone(55, 1.2, 1 * vol, 'sine', -35); break;
    case 'crash': noise(0.4, 700, 1.5, 0.9 * vol, 'bandpass'); tone(90, 0.25, 0.4 * vol, 'square', -50); break;
    case 'punch': noise(0.08, 500, 2, 0.6 * vol, 'bandpass'); break;
    case 'hit': noise(0.06, 3000, 3, 0.25 * vol, 'highpass'); break;
    case 'splash': noise(1.2, 1200, 0.6, 0.8 * vol); break;
    case 'horn': tone(392, 0.4, 0.25 * vol, 'square'); tone(494, 0.4, 0.2 * vol, 'square'); break;
    case 'door': noise(0.12, 900, 4, 0.4 * vol, 'bandpass'); tone(120, 0.1, 0.2 * vol); break;
    case 'pickup': tone(880, 0.12, 0.25 * vol, 'triangle'); setTimeout(() => tone(1320, 0.18, 0.25 * vol, 'triangle'), 90); break;
    case 'cash': [1046, 1318, 1568, 2093].forEach((f, i) => setTimeout(() => tone(f, 0.25, 0.2 * vol, 'triangle'), i * 70)); break;
    case 'mission': [523, 659, 784, 1046, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.35, 0.18 * vol, 'square'), i * 130)); break;
    case 'fail': [392, 349, 311, 262].forEach((f, i) => setTimeout(() => tone(f, 0.45, 0.2 * vol, 'sawtooth'), i * 200)); break;
    case 'wanted': tone(660, 0.15, 0.2 * vol, 'square'); setTimeout(() => tone(880, 0.2, 0.2 * vol, 'square'), 140); break;
    case 'empty': tone(1600, 0.03, 0.15 * vol, 'square'); break;
    case 'reload': noise(0.05, 2500, 5, 0.3 * vol, 'bandpass'); setTimeout(() => noise(0.06, 1800, 5, 0.35 * vol, 'bandpass'), 400); break;
    case 'step': noise(0.05, 300, 1, 0.05 * vol); break;
    case 'checkpoint': tone(1200, 0.15, 0.25 * vol, 'sine'); break;
    // combat feedback
    case 'whiz': noise(0.16, 2600 + Math.random() * 1500, 4, 0.55 * vol, 'bandpass'); tone(1800 + Math.random() * 900, 0.12, 0.05 * vol, 'sine', -1200); break;
    case 'ric': tone(2400 + Math.random() * 1600, 0.35, 0.08 * vol, 'sine', -900 - Math.random() * 600); noise(0.05, 4000, 2, 0.2 * vol, 'highpass'); break;
    case 'impact': noise(0.07, 650, 1.4, 0.5 * vol, 'bandpass'); tone(110, 0.08, 0.3 * vol, 'sine', -50); break;
    case 'hitmark': tone(1900, 0.045, 0.1 * vol, 'square'); break;
    case 'headshot': tone(2600, 0.05, 0.12 * vol, 'square'); noise(0.06, 5200, 3, 0.25 * vol, 'bandpass'); break;
    case 'kill': tone(1300, 0.07, 0.13 * vol, 'triangle'); setTimeout(() => tone(1950, 0.12, 0.12 * vol, 'triangle'), 55); break;
  }
}

export function updateAudio(dt) {
  if (!ctx) return;
  const v = G.player?.vehicle;
  const t = ctx.currentTime;
  const live = v && !v.dead, jet = live && v.t.jet, tank = live && v.type === 'tank';
  const voice = !live ? '' : jet ? 'jet' : v.kind === 'heli' ? 'heli' : tank ? 'tank' : v.t.electric ? 'ev' : v.kind === 'bike' ? 'bike' : (v.type === 'bus' || v.type === 'van' || v.t.mass >= 1.6) && v.kind !== 'boat' ? 'diesel' : 'car';
  if (voice !== vox) { vox = voice; pulseLfo.type = voice === 'bike' ? 'square' : 'sine'; } // only on a change of vehicle
  let pd = 0, wh = 0, srv = 0, cl = 0, ro = 0; // levels of the extra voices; zero unless the branch below sets them
  if (jet) {
    // jet: a steady turbine roar that opens up with the throttle, a whine rising with spool, a low rumble underneath
    const r = v.thr || 0, sp = Math.min(1, (v.spd || 0) / 140);
    roarF.frequency.setTargetAtTime(380 + r * 2600 + sp * 600, t, 0.25); ro = 0.05 + r * 0.24;
    whineOsc.frequency.setTargetAtTime(1500 + r * 3600 + sp * 700, t, 0.4); wh = 0.006 + r * 0.03;
    engOsc.frequency.setTargetAtTime(45 + r * 40, t, 0.3); engOsc2.frequency.setTargetAtTime(90 + r * 80, t, 0.3);
    engFilter.frequency.setTargetAtTime(260 + r * 400, t, 0.2);
    engGain.gain.setTargetAtTime(0.03 + r * 0.05, t, 0.2);
  } else if (tank) {
    // tank: a slow-revving diesel (deep saw, strong throb at half the firing rate), turbo whine, track clatter, turret servo
    const k = Math.min(1, Math.abs(v.speedF) / v.t.max), push = G.keys.KeyW || G.keys.KeyS || G.padDrive ? 1 : 0, r = Math.min(1, 0.15 + k * 0.7 + push * 0.2);
    const f = 26 + r * 26;
    engOsc.frequency.setTargetAtTime(f, t, 0.15); engOsc2.frequency.setTargetAtTime(f * 0.5, t, 0.15);
    engFilter.frequency.setTargetAtTime(170 + r * 520, t, 0.15);
    engGain.gain.setTargetAtTime(0.15 + r * 0.07, t, 0.15);
    pulseLfo.frequency.setTargetAtTime(f * 0.25 + 3, t, 0.15); pd = 0.85;
    whineOsc.frequency.setTargetAtTime(700 + r * 1500, t, 0.5); wh = 0.003 + r * r * 0.014;
    clatLfo.frequency.setTargetAtTime(3 + Math.abs(v.speedF) * 2.1, t, 0.1); clatF.frequency.setTargetAtTime(1500 + k * 1500, t, 0.15); cl = k > 0.02 ? 0.05 + k * 0.1 : 0;
    const tr = Math.min(1, (G.turretRate || 0) / 1.2); servoOsc.frequency.setTargetAtTime(240 + tr * 320, t, 0.08); srv = tr > 0.04 ? 0.006 + tr * 0.022 : 0;
  } else if (live && v.kind === 'heli') {
    // turbine whine plus blade chop: the gain pulses once per blade pass (4 blades, ~5 rev/s at full spool)
    const r = v.rotor || 0;
    engOsc.frequency.setTargetAtTime(60 + r * 25, t, 0.3); engOsc2.frequency.setTargetAtTime(700 + r * 1100, t, 0.4);
    engFilter.frequency.setTargetAtTime(500 + r * 900, t, 0.2);
    engGain.gain.setTargetAtTime(r * 0.035 * (v.t.quiet ? 0.6 : 1), t, 0.2); // turbine whine under the chop
    chopLfo.frequency.setTargetAtTime(3 + r * 10, t, 0.3); // ~13 blade passes a second at full spool
    chopLevel.gain.setTargetAtTime(r * 1.2 * (v.t.quiet ?? 1), t, 0.2);
  } else if (voice === 'ev') {
    // electric motor: no gears, a thin whine rising smoothly with speed, almost silent at a standstill
    const k = Math.abs(v.speedF) / v.t.max;
    engOsc.frequency.setTargetAtTime(180 + k * 1500, t, 0.08); engOsc2.frequency.setTargetAtTime(90 + k * 750, t, 0.08);
    engFilter.frequency.setTargetAtTime(500 + k * 2200, t, 0.1);
    engGain.gain.setTargetAtTime(0.004 + k * 0.03 + (G.keys.KeyW ? 0.008 : 0), t, 0.15);
  } else if (voice === 'bike') {
    // motorbike: high revs and raspy (square-chopped, bright filter), quick gear changes
    const rpm = Math.min(1, Math.abs(v.speedF) / v.t.max), gear = Math.min(5, Math.floor(rpm * 6)), inGear = rpm * 6 - gear;
    const f = 62 + inGear * 105 + gear * 14 + (G.keys.KeyW ? 14 : 0);
    engOsc.frequency.setTargetAtTime(f, t, 0.03); engOsc2.frequency.setTargetAtTime(f * 1.01, t, 0.03);
    engFilter.frequency.setTargetAtTime(900 + rpm * 2800, t, 0.06);
    engGain.gain.setTargetAtTime(0.06 + rpm * 0.05, t, 0.08);
    pulseLfo.frequency.setTargetAtTime(f * 0.5, t, 0.03); pd = 0.45;
  } else if (voice === 'diesel') {
    // vans, buses and heavy trucks: lower, slower-revving, with a diesel knock
    const rpm = Math.min(1, Math.abs(v.speedF) / v.t.max), gear = Math.min(4, Math.floor(rpm * 5)), inGear = rpm * 5 - gear, bus = v.type === 'bus' ? 0.8 : 1;
    const f = (30 + inGear * 34 + gear * 6 + (G.keys.KeyW ? 7 : 0)) * bus;
    engOsc.frequency.setTargetAtTime(f, t, 0.08); engOsc2.frequency.setTargetAtTime(f * 0.5, t, 0.08);
    engFilter.frequency.setTargetAtTime(230 + rpm * 900, t, 0.1);
    engGain.gain.setTargetAtTime(0.1 + rpm * 0.05, t, 0.1);
    pulseLfo.frequency.setTargetAtTime(f * 0.5, t, 0.08); pd = 0.5;
  } else if (live) {
    const rpm = Math.abs(v.speedF) / v.t.max;
    const gear = Math.min(4, Math.floor(rpm * 5)), inGear = rpm * 5 - gear;
    const big = v.type === 'super' ? 0.8 : 1; // the V12 sits lower and louder
    const f = (38 + inGear * 55 + gear * 8 + (G.keys.KeyW ? 10 : 0)) * big;
    engOsc.frequency.setTargetAtTime(f, t, 0.05); engOsc2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    engFilter.frequency.setTargetAtTime(300 + rpm * 1400, t, 0.1);
    engGain.gain.setTargetAtTime((0.09 + rpm * 0.06) * (v.type === 'super' ? 1.35 : 1), t, 0.1);
  } else engGain.gain.setTargetAtTime(0, t, 0.1);
  if (voice !== 'heli') chopLevel.gain.setTargetAtTime(0, t, 0.3);
  pulseDepth.gain.setTargetAtTime(pd, t, 0.1); whineGain.gain.setTargetAtTime(wh, t, 0.2); servoGain.gain.setTargetAtTime(srv, t, 0.06);
  clatLevel.gain.setTargetAtTime(cl, t, 0.12); roarGain.gain.setTargetAtTime(ro, t, 0.3);
  // siren if any police car with siren near
  let near = 1e9;
  if (G.wanted > 0) for (const c of G.vehicles) if (c.type === 'police' && c.siren && !c.dead) {
    const pp = G.player.vehicle ? G.player.vehicle.pos : G.player.pos;
    near = Math.min(near, Math.hypot(c.pos.x - pp.x, c.pos.z - pp.z));
  }
  const sv = near < 160 ? 0.07 * (1 - near / 160) : 0;
  sirenGain.gain.setTargetAtTime(sv, t, 0.2);
  sirenOsc.frequency.setTargetAtTime(Math.sin(G.time * 2.2) > 0 ? 960 : 720, t, 0.08);
  const duck = G.scoreUntil && t < G.scoreUntil ? 0.15 : 1;
  ambient.gain.setTargetAtTime((0.03 + (1 - G.night) * 0.03) * duck, t, duck < 1 ? 0.2 : 1.5);
  if (radio) radio.update(t, !!v);
}

// --- tiny procedural radio: pentatonic melody + bass + drum, plays in cars
const STATIONS = ['海城流行 FM 97.7', '江南丝竹台 FM 103.7', '电子夜航 FM 88.1', '关闭'];
export function radioName() { return radio ? STATIONS[radio.st] : STATIONS[0]; }
export function nextStation() { if (!ctx) return; if (!radio) radio = makeRadio(); radio.st = (radio.st + 1) % STATIONS.length; return STATIONS[radio.st]; }
function makeRadio() {
  const out = ctx.createGain(); out.gain.value = 0.0; out.connect(radioBus);
  const r = { st: 0, next: 0, step: 0, out };
  const scales = [[0, 2, 4, 7, 9], [0, 2, 5, 7, 9], [0, 3, 5, 7, 10]];
  const roots = [[57, 53, 55, 52], [62, 60, 57, 55], [45, 45, 48, 43]];
  const bpm = [104, 76, 124];
  const mel = []; for (let i = 0; i < 64; i++) mel.push(Math.random() < 0.7 ? (Math.random() * 7) | 0 : -1);
  const note = (m, dur, vol, type, when) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = 440 * Math.pow(2, (m - 69) / 12);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(vol, when + 0.01); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    o.connect(g); g.connect(out); o.start(when); o.stop(when + dur + 0.05);
  };
  const kick = (when) => { const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, when); o.frequency.exponentialRampToValueAtTime(40, when + 0.15); const g = ctx.createGain(); g.gain.setValueAtTime(0.6, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.2); o.connect(g); g.connect(out); o.start(when); o.stop(when + 0.25); };
  const hat = (when) => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; const g = ctx.createGain(); g.gain.setValueAtTime(0.12, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.05); s.connect(f); f.connect(g); g.connect(out); s.start(when, Math.random()); s.stop(when + 0.06); };
  r.update = (t, inCar) => {
    out.gain.setTargetAtTime(inCar && r.st < 3 ? 0.22 : 0, t, 0.3);
    if (r.st >= 3 || !inCar) { r.next = t; return; }
    const spb = 60 / bpm[r.st] / 2;
    while (r.next < t + 0.2) {
      const w = Math.max(r.next, t), s = r.step, bar = Math.floor(s / 8) % 4, root = roots[r.st][bar], sc = scales[r.st];
      const deg = mel[s % 64];
      if (deg >= 0) { const m = root + 12 + sc[deg % 5] + (deg >= 5 ? 12 : 0); note(m, spb * (r.st === 1 ? 2.5 : 1.5), r.st === 1 ? 0.12 : 0.08, r.st === 1 ? 'triangle' : r.st === 2 ? 'sawtooth' : 'square', w); }
      if (s % 2 === 0) note(root - 12 + (s % 8 === 4 ? 7 : 0), spb * 1.8, 0.16, r.st === 1 ? 'sine' : 'triangle', w);
      if (r.st !== 1) { if (s % 4 === 0) kick(w); hat(w); }
      r.step++; r.next += spb;
    }
  };
  return r;
}
export function ensureRadio() { if (ctx && !radio) radio = makeRadio(); }
