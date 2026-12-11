import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { G, clamp } from './state.js';
import { buildCity, finalizeCity, groundY, instances } from './world.js';
import { buildStreet, updateStreet, G_steam } from './street.js';
import { buildLandmarks, makeSigns } from './landmarks.js';
import { initEnv, updateEnv } from './env.js';
import { initFx, updateFx, updatePickups, addPickup } from './fx.js';
import { Player } from './player.js';
import { updatePopulation, spawnTraffic, spawnParked } from './spawn.js';
import { initMissions, updateMissions, onPlayerDied, GIVERS, MISSION_TITLES, refreshGivers, retryMission } from './missions.js';
import { buildStory, updateStory } from './story2.js';
import { cutsceneKey } from './cutscene.js';
import { collectSmall, updateCull, initPacing, shouldRender, adaptResolution, refit, fitWindow, syncCanvas } from './perf.js';
import { loadPlugins, callPlugins, savePlugins, loadPluginSaves } from './plugins.js';
import { initHud, updateHud } from './hud.js';
import { initSide, updateSide, sideKey, shopKey, resetSide } from './side.js';
import { buildFleet, initFleet, updateFleet } from './fleet.js';
import { initGarage, updateGarage, garageKey, resetGarage } from './garage.js';
import { initAudio, updateAudio, nextStation, sfx, playScore, startMenuMusic, stopMenuMusic, menuMusicPlaying } from './audio.js';
import { headMat, tailMat } from './vehicles.js';
import { initSignals, updateSignals, initBeams, updateBeams, initWeather, updateWeather, playIntro } from './extras.js';
import { spawnPlayer } from './spawnpoint.js';

const $ = (id) => document.getElementById(id);
let clockHands = [];
const status = (t) => { $('loadtxt').textContent = t; };
// phones that fail to load show the reason instead of a screen that ignores taps
addEventListener('error', (e) => { if (!G.started && $('loading').style.display !== 'none') status('加载出错：' + (e.message || e.error)); });
addEventListener('unhandledrejection', (e) => { if (!G.started && $('loading').style.display !== 'none') status('加载出错：' + (e.reason?.message || e.reason)); });
const tick = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// ------------------------------------------------------------ settings
const saved = JSON.parse(localStorage.getItem('haicheng-save') || 'null');
const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)) || /[?&]touch\b/.test(location.search); // iPadOS reports a desktop UA; ?touch forces the touch layout
G.settings = { quality: saved?.quality ?? (isMobile ? 0 : 1), sens: saved?.sens ?? 1, timeMode: saved?.timeMode ?? 'real', fpsCap: saved?.fpsCap ?? (isMobile ? 30 : 60) }; // timeMode: 'real' follows the device clock, 'fast' = 24-minute days
G.save = () => localStorage.setItem('haicheng-save', JSON.stringify({ progress: G.progress, money: G.money, quality: G.settings.quality, sens: G.settings.sens, timeMode: G.settings.timeMode, fpsCap: G.settings.fpsCap, inv: G.player.inv, ammo: G.player.ammo, clock: G.clock, side: G.sideSave, ending: G.ending || null, plugins: savePlugins(), name: $('heroName').value.trim() || '陈龙', played: G.started || !!saved?.played }));

async function boot() {
  const q = G.settings.quality;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  // mobile GPUs drop the context when memory runs out: say so instead of freezing on a black screen
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); $('loading').style.display = 'flex'; $('loading').classList.remove('ready'); status('显存不足，图形已中断 · 轻触重新加载（会自动用流畅画质）'); try { const sv = JSON.parse(localStorage.getItem('haicheng-save') || '{}'); sv.quality = 0; localStorage.setItem('haicheng-save', JSON.stringify(sv)); } catch (err) { /* private mode */ } $('loading').onclick = () => location.reload(); });
  const pr0 = Math.min(window.devicePixelRatio, q > 1 ? 1.5 : q > 0 ? 1.25 : 1);
  const prCap = () => Math.min(window.devicePixelRatio, q > 1 ? 1.5 : q > 0 ? 1.25 : 1);
  renderer.setPixelRatio(pr0);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = q > 0; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.6;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('game').appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 9000);
  Object.assign(G, { renderer, scene, camera });

  status('正在生成城市街区…'); await tick();
  await loadPlugins(); callPlugins('preCity', scene); // modules may register block overrides before the generator runs
  buildCity(scene);
  status('正在建造地标建筑…'); await tick();
  clockHands = buildLandmarks(scene).hands;
  finalizeCity(scene); makeSigns(scene);
  if (!/nostreet/.test(location.search)) G.streetStats = buildStreet(scene, instances);
  buildFleet(scene); buildStory(scene); // before initEnv, which collects the glowing materials
  callPlugins('build', scene);
  status('正在布置天空与黄浦江…'); await tick();
  initEnv(scene, renderer, q); initFx(scene);
  initSignals(scene); initBeams(scene); initWeather(scene);

  // composer with bloom
  // the canvas 'antialias' flag does nothing once we render through a composer:
  // high quality multisamples the composer's target (4x), balanced uses a cheap SMAA pass instead
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q > 1 ? 4 : 0 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.5, 0.5, 0.85);
  if (q > 0) composer.addPass(bloom);
  composer.addPass(new OutputPass());
  if (q === 1) composer.addPass(new SMAAPass(window.innerWidth * pr0, window.innerHeight * pr0));
  composer.setSize(window.innerWidth, window.innerHeight);
  G.composer = composer; G.bloom = bloom; initPacing(renderer);

  status('正在召唤市民与车流…'); await tick();
  const start = GIVERS[0];
  G.player = new Player(start.x + 6, start.z + 4);
  G.player.yaw = Math.PI * 0.5;
  if (saved) {
    G.progress = saved.progress || 0; G.money = saved.money ?? 500; G.ending = saved.ending || null; G.endingName = { A: '结局一 · 以血还血', B: '结局二 · 法网恢恢' }[G.ending] || ''; if (G.settings.timeMode === 'fast') G.clock = saved.clock ?? 12.5;
    for (const w of saved.inv || []) if (w !== 'fist') G.player.give(w, saved.ammo?.[w] || 30);
  }
  // put the player near the current mission giver
  const gv = GIVERS[Math.min(G.progress, GIVERS.length - 1)];
  spawnPlayer(G.player, gv.x, gv.z); // on the pavement, facing the open street and the mission marker

  initMissions(); initHud(); initSide();
  G.sideSave = saved?.side ?? null;
  initGarage(); // tuning shops, and the player's own car from the save
  // parked cars + world pickups
  spawnParked(-330, -92, 0, 'sports'); spawnParked(-100, -470, Math.PI, 'sedan'); spawnParked(100, -60, 0, 'suv');
  spawnParked(210, 120, Math.PI, 'police'); spawnParked(-540, 200, 0, 'sports'); spawnParked(430, 300, 0, 'van');
  spawnParked(-641, 300, 0, 'super'); spawnParked(219, -300, Math.PI, 'super'); spawnParked(-421, 520, 0, 'ev'); spawnParked(-311, 80, Math.PI, 'ev');
  initFleet(); // boats at the docks, helicopters on the pads, motorbikes at the kerb
  callPlugins('init'); loadPluginSaves(saved?.plugins);
  for (const [k, x, z, a] of [['pistol', -440, -60, 48], ['smg', -150, -470, 90], ['shotgun', 300, -60, 24], ['rifle', -660, 640, 90], ['health', -310, -220, 0], ['health', 220, -330, 0], ['armor', -95, -500, 0], ['armor', 556, 300, 0], ['health', -150, 200, 0], ['smg', 556, 120, 90]])
    addPickup(k, x, 0.15, z, a, 60);
  for (let i = 0; i < 26; i++) spawnTraffic(15, 220);

  // a display change (page zoom, the window dragged to a screen with another pixel ratio) shows up as a matchMedia change
  try { matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => refit(prCap())); } catch (e) { /* the per-frame fit covers it */ }
  // resize: correct the buffers in the handler itself, so the frame that follows the resize cannot be drawn through the
  // old (and possibly fractional) render targets before the loop's own fitWindow gets to it
  window.addEventListener('resize', () => { syncCanvas(); refit(prCap()); });
  // warmup render (compile shaders)
  G.player.updateCamera(0.016); updateEnv(0, G.player.pos);
  renderer.compile(scene, camera);
  status('准备就绪'); await tick();
  if (musicOn) await pressToContinue();
  $('loading').style.display = 'none';
  $('menu').style.display = 'flex';
  $('continueInfo').textContent = G.progress > 0 ? `进度：${MISSION_TITLES[G.progress] ? '下一个任务：' + MISSION_TITLES[G.progress] : '主线已通关' + (G.endingName ? `（${G.endingName}）` : '')} · ¥${G.money}` : '';
  $('quality').value = $('quality2').value = String(G.settings.quality);
  $('sens').value = String(G.settings.sens);
  $('timeMode').value = $('timeMode2').value = G.settings.timeMode;
  $('fpsCap').value = String(G.settings.fpsCap);
  G.smallMeshes = collectSmall(G.scene); // after the plugins built their props
  if (saved?.name) $('heroName').value = saved.name;
  // first visit: one primary "start" button that plays the opening; returning players get continue / new / replay
  const hasSave = !!saved && (saved.progress > 0 || !!saved.played);
  $('btnContinue').style.display = hasSave ? '' : 'none';
  $('btnIntro').style.display = hasSave ? '' : 'none';
  $('btnNew').textContent = hasSave ? '新游戏' : '开始游戏';
  $('btnNew').classList.toggle('sec', hasSave);
  setupMenuMusic();
  loop();
}

// ------------------------------------------------------------ input
const canvasLock = () => { try { const r = document.body.requestPointerLock?.(); r?.catch?.(() => {}); } catch (e) { /* embedded frames may refuse */ } };
addEventListener('keydown', (e) => {
  if (e.code === 'Tab') e.preventDefault();
  if (!G.started) return;
  if (G.shopOpen && !G.paused && (garageKey(e.code) || shopKey(e.code))) { e.preventDefault(); return; } // shop menus take F, Esc and the number keys
  // Escape only. P used to pause too, which swallowed the P in CHOPPER / SPEEDBOAT / SUPERCAR / NOPOLICE and froze the game mid-cheat.
  if (e.code === 'Escape') { if (!e.repeat) togglePause(); return; }
  if (G.paused) return;
  if (G.cutscene) { if (!e.repeat) cutsceneKey(e.code); e.preventDefault(); return; } // skip it, or pick a choice
  if (callPlugins('key', e.code, e)) { e.preventDefault(); return; }
  G.keys[e.code] = true;
  if (e.code === 'KeyF' || e.code === 'Enter') G.player.tryEnter();
  if (e.code === 'KeyY') retryMission();
  if (e.code === 'KeyM') { G.showMap = !G.showMap; $('bigmap').style.display = G.showMap ? 'block' : 'none'; }
  if (e.code === 'KeyR') G.player.startReload();
  if (e.code === 'KeyG') sideKey();
  if (e.code === 'KeyQ') G.player.cycle(-1);
  if (e.code === 'KeyE') G.player.cycle(1);
  if (e.code === 'KeyT' && G.player.vehicle) G.toast(`电台：${nextStation()}`);
  if (/^Digit[1-6]$/.test(e.code)) { const w = ['fist', 'pistol', 'smg', 'shotgun', 'rifle', 'sniper'][+e.code[5] - 1]; if (G.player.inv.includes(w)) G.player.setWeapon(w); }
  if (e.code === 'KeyC' && G.player.vehicle) { G.player.yaw = G.player.vehicle.heading; G.keys.KeyC = false; } // in a car C recentres the camera; on foot it toggles crouch
});
addEventListener('keyup', (e) => { G.keys[e.code] = false; });
addEventListener('mousemove', (e) => { if (document.pointerLockElement && !G.paused) { G.mouse.dx += e.movementX; G.mouse.dy += e.movementY; } });
addEventListener('mousedown', (e) => {
  if (!G.started || G.paused || G.shopOpen || G.choosing) return; // a choice on screen takes the click itself
  if (!document.pointerLockElement) { canvasLock(); return; }
  if (G.cutscene) { cutsceneKey('Mouse' + e.button); return; }
  if (e.button === 0) G.mouse.down = true; if (e.button === 2) G.mouse.right = true;
});
// touch devices have no pointer lock, so the mousedown path above never reaches a cutscene: a tap outside the buttons skips it
addEventListener('touchend', (e) => { if (G.started && !G.paused && G.cutscene && !e.target.closest?.('.tbtn, #choice, #pause')) cutsceneKey('Mouse0'); });
addEventListener('mouseup', (e) => { if (e.button === 0) G.mouse.down = false; if (e.button === 2) G.mouse.right = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => {
  if (!G.started || G.paused || G.cutscene || callPlugins('wheel', e)) return;
  if (G.player.vehicle) return;
  if (G.player.scoped) G.scopeFov = clamp((G.scopeFov || 12) * (e.deltaY > 0 ? 1.25 : 0.8), 4, 24); // scope magnification
  else G.player.cycle(e.deltaY > 0 ? 1 : -1);
});
// losing the pointer pauses, except when a story choice released it on purpose
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && G.started && !G.paused && !isMobile && !G.choosing) togglePause(true); });

function togglePause(force) {
  G.paused = force ?? !G.paused;
  $('pause').style.display = G.paused ? 'flex' : 'none';
  callPlugins('pause', G.paused);
  if (!G.paused) { canvasLock(); } else { document.exitPointerLock?.(); G.keys = {}; G.mouse.down = G.mouse.right = false; }
}
// ------------------------------------------------------------ main-menu music
// Browsers block sound until the player clicks or presses a key, so a "press any key" title screen opens the menu with its theme playing.
// It listens for 'click' (not pointerdown) so the press can't land on a menu button that appears under the cursor or finger.
// With music switched off the title screen is skipped.
let musicOn = localStorage.getItem('haicheng-music') !== 'off';
const musicLabel = () => { $('btnMusic').textContent = musicOn ? '♪ 音乐：开' : '♪ 音乐：关'; };
function pressToContinue() {
  return new Promise((done) => {
    $('loading').classList.add('ready'); status(isMobile ? '轻触屏幕继续' : '按任意键继续');
    // iOS Safari does not send 'click' to window for taps on plain elements, so listen on the screen itself and also take touchend.
    // The menu opens one frame later, so the same tap can't land on a menu button.
    const el = $('loading'); let fired = false;
    const go = (e) => {
      if (fired) return; fired = true;
      el.removeEventListener('click', go); el.removeEventListener('touchend', go); removeEventListener('keydown', go);
      e?.preventDefault?.();
      el.classList.remove('ready');
      try { initAudio(); startMenuMusic(); } catch (err) { console.warn('menu music unavailable', err); } // no sound must never block the menu
      setTimeout(done, 60);
    };
    el.addEventListener('click', go); el.addEventListener('touchend', go); addEventListener('keydown', go);
  });
}
function setupMenuMusic() {
  musicLabel();
  // mouse presses count as a gesture on pointerdown, touches only on pointerup; a later gesture resumes a context the browser held back
  const kick = (e) => {
    if (G.started || !musicOn || e.target.closest?.('#btnNew, #btnContinue, #btnIntro, #btnMusic')) return; // those buttons handle sound themselves
    try { initAudio(); startMenuMusic(); } catch (err) { /* no sound */ }
  };
  for (const ev of ['pointerdown', 'pointerup', 'keydown']) addEventListener(ev, kick);
  $('btnMusic').onclick = () => {
    if (musicOn && !menuMusicPlaying()) { initAudio(); startMenuMusic(); return; } // shown as on but not started yet: start it
    musicOn = !musicOn; localStorage.setItem('haicheng-music', musicOn ? 'on' : 'off'); musicLabel();
    if (musicOn) { initAudio(); startMenuMusic(); } else stopMenuMusic(0.6);
  };
}

function startGame(fresh, intro = fresh) {
  try { initAudio(); stopMenuMusic(intro ? 0.6 : 2); } catch (err) { console.warn('audio unavailable', err); }
  if (fresh) {
    localStorage.removeItem('haicheng-save');
    G.progress = 0; G.money = 500; G.player.inv = ['fist']; G.player.ammo = {}; G.player.setWeapon('fist');
    const gv = GIVERS[0]; spawnPlayer(G.player, gv.x, gv.z); if (G.settings.timeMode === 'fast') G.clock = 17.2;
    refreshGivers(); resetGarage(); resetSide();
  }
  G.heroName = $('heroName').value.trim() || '陈龙';
  G.settings.quality = +$('quality').value;
  $('menu').style.display = 'none';
  G.started = true; G.paused = false; canvasLock();
  const go = () => { if (intro && !G.player.vehicle) { const gv = GIVERS[Math.min(G.progress, GIVERS.length - 1)]; spawnPlayer(G.player, gv.x, gv.z); } $('hud').style.display = 'block'; G.banner(fresh || G.progress === 0 ? '海城风云' : '欢迎回来', `${G.heroName} · 走进黄色光圈开始任务`, '#ffd23b'); };
  if (intro) { $('hud').style.display = 'none'; let music = null; try { music = playScore(); } catch (err) { /* no sound */ } playIntro(go, music); } else go();
  G.save();
}
$('btnNew').onclick = () => { if (G.progress > 0 && !confirm('新游戏会清除当前存档进度，确定吗？')) return; startGame(true); };
$('btnContinue').onclick = () => startGame(false);
$('btnIntro').onclick = () => startGame(false, true);
$('btnResume').onclick = () => togglePause(false);
const applyQuality = (q) => { G.settings.quality = q; G.save(); $('menu').style.display = $('pause').style.display = 'none'; $('loading').style.display = 'flex'; status('正在切换画质…'); location.reload(); };
$('quality').onchange = () => applyQuality(+$('quality').value);
$('sens').oninput = () => { G.settings.sens = +$('sens').value; };
for (const id of ['timeMode', 'timeMode2']) $(id).onchange = () => { G.settings.timeMode = $(id).value; $('timeMode').value = $('timeMode2').value = G.settings.timeMode; G.save(); };
$('btnReload').onclick = () => applyQuality(+$('quality2').value);
$('fpsCap').onchange = () => { G.settings.fpsCap = +$('fpsCap').value; G.save(); };

// mobile touch controls
// Left side: a fixed analog stick (also catches a press anywhere on the lower left and recentres there).
//   On foot it moves relative to the camera; in a car X steers and Y is throttle/brake, with analog values.
// Right side: drag to look, with smoothing and a speed curve; the camera re-centres behind the car on its own while driving.
// Buttons: fire, aim, enter/exit, jump/handbrake, weapon, reload, crouch, activity, map, pause, and a retry button after a failed mission.
if (isMobile) {
  document.body.classList.add('touch');
  const stick = $('stick'), knob = $('knob'), R = 56;
  let sid = null, sx = 0, sy = 0, lid = null, lx = 0, ly = 0, lt = 0;
  const home = () => { const r = stick.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const setStick = (dx, dy) => {
    const d = Math.hypot(dx, dy), k = d > R ? R / d : 1, nx = dx * k / R, ny = dy * k / R;
    knob.style.transform = `translate(${dx * k}px,${dy * k}px)`;
    const mag = Math.hypot(nx, ny), dead = 0.12, m = mag < dead ? 0 : (mag - dead) / (1 - dead);
    const ax = mag ? nx / mag * m : 0, ay = mag ? ny / mag * m : 0;
    G.touchStick = { x: ax, y: ay, m };
    // analog paths for the player code; keys stay set too, so menus and older code still see a direction
    G.padMove = m ? { x: -ax, z: -ay } : null;
    G.padDrive = m ? { steer: -Math.sign(ax) * Math.pow(Math.abs(ax), 1.4), throttle: Math.abs(ay) < 0.2 ? 0 : -ay } : null;
    G.keys.KeyW = ay < -0.35; G.keys.KeyS = ay > 0.35; G.keys.KeyA = ax < -0.35; G.keys.KeyD = ax > 0.35;
    G.keys.ShiftLeft = m > 0.92 && G.player.vehicle?.kind !== 'heli' && !G.player.vehicle;
  };
  const release = () => { sid = null; knob.style.transform = ''; stick.classList.remove('on'); G.touchStick = null; G.padMove = null; G.padDrive = null; G.keys.KeyW = G.keys.KeyS = G.keys.KeyA = G.keys.KeyD = G.keys.ShiftLeft = false; };
  const ui = (t) => t.target.closest?.('.tbtn, #menu, #pause, #shop, #choice, #bigmap.open, #uxs, #uxt, button, a, input, select');
  addEventListener('touchstart', (e) => {
    if (!G.started || G.paused) return;
    for (const t of e.changedTouches) {
      if (ui(t)) continue;
      if (t.clientX < innerWidth * 0.42 && t.clientY > innerHeight * 0.3 && sid === null) {
        sid = t.identifier; const h = home();
        // a press near the stick uses it where it is; further away, the stick jumps under the thumb
        if (Math.hypot(t.clientX - h.x, t.clientY - h.y) > R * 1.6) { stick.style.left = t.clientX - 60 + 'px'; stick.style.top = t.clientY - 60 + 'px'; stick.style.bottom = 'auto'; sx = t.clientX; sy = t.clientY; }
        else { sx = h.x; sy = h.y; }
        stick.classList.add('on'); setStick(t.clientX - sx, t.clientY - sy);
      } else if (lid === null) { lid = t.identifier; lx = t.clientX; ly = t.clientY; lt = performance.now(); }
    }
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === sid) setStick(t.clientX - sx, t.clientY - sy);
      else if (t.identifier === lid) {
        const dx = t.clientX - lx, dy = t.clientY - ly; lx = t.clientX; ly = t.clientY;
        // small drags are precise, fast swipes turn quickly; scaled to the screen so phones and tablets feel the same
        const k = 900 / Math.max(600, Math.min(innerWidth, 1400)), sp = Math.hypot(dx, dy), gain = (1.1 + Math.min(sp, 30) * 0.05) * k;
        G.mouse.dx += dx * gain * 2.2; G.mouse.dy += dy * gain * 1.6;
      }
    }
    if (G.started && !G.paused && e.cancelable) e.preventDefault(); // no page scroll or rubber-banding while playing
  }, { passive: false });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === sid) { release(); stick.style.left = stick.style.top = ''; stick.style.bottom = ''; }
      if (t.identifier === lid) lid = null;
    }
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
  const bind = (id, down, up) => { const b = $(id); if (!b) return; b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); b.classList.add('down'); down(); }, { passive: false }); const u = (e) => { e.preventDefault(); b.classList.remove('down'); up?.(); }; b.addEventListener('touchend', u, { passive: false }); b.addEventListener('touchcancel', u, { passive: false }); };
  let aimLock = false;
  bind('tFire', () => { G.mouse.down = true; }, () => { G.mouse.down = false; });
  bind('tAim', () => { aimLock = !aimLock; G.mouse.right = aimLock; $('tAim').classList.toggle('act', aimLock); });
  bind('tEnter', () => G.player.tryEnter());
  bind('tJump', () => { G.keys.Space = true; }, () => { G.keys.Space = false; });
  bind('tDown', () => { G.keys.ControlLeft = true; }, () => { G.keys.ControlLeft = false; }); // helicopter: descend
  bind('tWeapon', () => G.player.cycle(1));
  bind('tReload', () => { G.keys.KeyR = true; setTimeout(() => { G.keys.KeyR = false; }, 120); });
  bind('tCrouch', () => { G.keys.KeyC = true; });
  bind('tSide', () => sideKey());
  bind('tMap', () => { G.showMap = !G.showMap; $('bigmap').style.display = G.showMap ? 'block' : 'none'; });
  bind('tPause', () => togglePause(true));
  bind('tRetry', () => retryMission());
  // labels and visibility follow the situation
  setInterval(() => {
    if (!G.started) return;
    const P = G.player, v = P.vehicle, heli = v?.kind === 'heli';
    $('tEnter').textContent = v ? '下车' : '上车';
    $('tJump').textContent = heli ? '上升' : v ? '手刹' : '跳';
    $('tDown').style.display = heli ? '' : 'none';
    $('tAim').style.display = $('tReload').style.display = $('tCrouch').style.display = v ? 'none' : '';
    $('tFire').textContent = P.weapon === 'fist' && !v ? '出拳' : '射击';
    $('tRetry').style.display = G.retry && !G.mission ? '' : 'none';
    if (v && aimLock) { aimLock = false; G.mouse.right = false; $('tAim').classList.remove('act'); }
  }, 250);
}

// ------------------------------------------------------------ explosions hurt everything nearby
G.onExplosion = (pos, radius, src) => {
  const blame = src && src.lastAttacker === G.player ? G.player : null;
  for (const c of [...G.peds, G.player]) {
    if (c.dead || c.vehicle) continue;
    const d = c.pos.distanceTo(pos); if (d > radius) continue;
    const dir = c.pos.clone().sub(pos).setY(0).normalize();
    c.damage(110 * (1 - d / radius), blame, dir); c.vel.addScaledVector(dir, 9 * (1 - d / radius)); c.vy = 5 * (1 - d / radius);
  }
  if (G.player.vehicle && G.player.vehicle !== src) { const d = G.player.vehicle.pos.distanceTo(pos); if (d < radius) G.player.vehicle.damage(500 * (1 - d / radius), blame); }
  for (const v of G.vehicles) {
    if (v === src || v.dead || v === G.player.vehicle) continue;
    const d = v.pos.distanceTo(pos); if (d < radius) { v.damage(700 * (1 - d / radius), blame); v.lastAttacker = blame; v.vy = 4 * (1 - d / radius); }
  }
};

// ------------------------------------------------------------ death / respawn
G.onPlayerDeath = () => {
  onPlayerDied();
  const P0 = G.player;
  if (P0.vehicle) { const v = P0.vehicle; v.dismount(); v.driver = null; v.mode = 'free'; P0.vehicle = null; P0.pos.copy(v.pos).add(new P0.pos.constructor(-Math.cos(v.heading) * 1.8, 0, Math.sin(v.heading) * 1.8)); P0.mesh.visible = true; }
  const fee = Math.min(G.money, 300 + G.wanted * 200);
  setTimeout(() => {
    $('wasted').style.opacity = 1;
    setTimeout(() => {
      G.money -= fee;
      const P = G.player; P.dead = false; P.health = 100; P.armor = 0; P.h.body.rotation.x = 0; P.h.body.position.y = 0.95;
      const near = [[-545, -60], [545, 120], [-210, 330], [105, -330]].reduce((m, h) => (Math.hypot(h[0] - P.pos.x, h[1] - P.pos.z) < Math.hypot(m[0] - P.pos.x, m[1] - P.pos.z) ? h : m));
      spawnPlayer(P, near[0], near[1], { look: false, min: 0 }); // kerbside by the hospital, facing the open street (not toward the next mission)
      G.setWanted(0); $('wasted').style.opacity = 0;
      G.toast(`医院治疗费 -¥${fee}`);
    }, 3500);
  }, 600);
};

// ------------------------------------------------------------ loop
let last = performance.now(), fpsT = 0, frames = 0;
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  if (G.loopOff) { last = now; return; } // automated tests step and render on demand
  fitWindow(); // before any early return: the menu and a paused game must recover from a stale buffer too
  if (!shouldRender(now - last)) return; // frame cap: skip this display refresh
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!G.started || G.paused) { if (!G.paused || (frames++ & 1)) G.composer.render(); return; } // menus redraw at half rate
  step(dt);
  fitWindow(); // also inside the simulation step, in case the menu path above was throttled
  updateCull(G.camera);
  // balanced quality redraws the sun's shadow map every other frame (it follows the player, so the lag is invisible)
  if (G.settings.quality === 1) { G.renderer.shadowMap.autoUpdate = false; if (frames & 1) G.renderer.shadowMap.needsUpdate = true; }
  // at night the moon's shadows are faint: high quality refreshes them every 4th frame instead of every frame (~800 draw calls saved)
  else if (G.settings.quality === 2) { G.renderer.shadowMap.autoUpdate = G.night < 0.8; if (!(frames & 3)) G.renderer.shadowMap.needsUpdate = true; }
  G.composer.render();
  adaptResolution(dt * 1000); // the time between frames includes the GPU work of the previous one
  frames++; fpsT += dt; if (fpsT > 1) { $('fps').textContent = frames + ' FPS'; frames = 0; fpsT = 0; }
  if (Math.floor(G.time) % 30 === 0 && Math.floor(G.time - dt) % 30 !== 0) G.save();
}
// one simulation frame (also used by automated tests)
function step(dt) {
  G.time += dt; G.dt = dt;
  const P = G.player;
  // fixed-step simulation for stability
  const steps = Math.ceil(dt / 0.02), h = dt / steps;
  for (let i = 0; i < steps; i++) {
    P.update(h);
    updatePopulation(h);
  }
  updatePickups(dt, P); updateMissions(dt); updateStory(dt); callPlugins('update', dt); updateSide(dt); updateFleet(dt); updateGarage(dt); updateFx(dt);
  // steam rising from street-stall pots near the player
  if ((G.steamT = (G.steamT || 0) - dt) <= 0) { G.steamT = 0.25; const f = P.vehicle ? P.vehicle.pos : P.pos; for (const p of G_steam) if (Math.abs(p[0] - f.x) < 45 && Math.abs(p[2] - f.z) < 45) G.fx.emit({ x: p[0], y: p[1], z: p[2] }, { x: (Math.random() - 0.5) * 0.3, y: 0.7 + Math.random() * 0.4, z: (Math.random() - 0.5) * 0.3 }, [0.92, 0.92, 0.92], 0.22, 0.25, 2.2, { grow: 0.5, drag: 0.6 }); }
  if (G.cine) G.cine(dt);
  else if (G.debugCam) { G.camera.position.copy(G.debugCam.p); G.camera.lookAt(G.debugCam.t); G.camera.fov = G.debugCam.fov || 60; G.camera.updateProjectionMatrix(); }
  else P.updateCamera(dt);
  const focus = G.debugCam ? G.debugCam.t : P.vehicle ? P.vehicle.pos : P.pos;
  updateEnv(dt, focus); updateWeather(dt, focus); updateSignals(dt); updateBeams(); updateStreet(dt, G.camera.position);
  // Customs House clock tower shows the game time (the real time unless the fast clock is on)
  for (const [hr, mn] of clockHands) { hr.rotation.z = -((G.clock % 12) / 12) * Math.PI * 2; mn.rotation.z = -(G.clock % 1) * Math.PI * 2; }
  headMat.emissiveIntensity = 0.3 + G.night * 3; tailMat.emissiveIntensity = 0.3 + G.night * 1.8;
  if (G.bloom) G.bloom.strength = 0.25 + G.night * 0.7;
  updateHud(dt); updateAudio(dt);
}
G.step = (seconds, dt = 1 / 30) => { for (let t = 0; t < seconds; t += dt) step(dt); };

boot().catch((e) => { console.error(e); status('加载失败：' + e.message); });
window.G = G;
