// UX: gamepad, settings menu (tabs, saved in localStorage 'haicheng-settings'), key rebinding, mobile touch layout, new-player tutorial
import { G } from './state.js';
import { setVolumes } from './audio.js';
import { enterDist } from './vehicles.js';
import { spawnParked } from './spawn.js';
import { onRoad, collideCircle, groundY, XR } from './world.js';
import { WEAPONS } from './actors.js';

const $ = (id) => document.getElementById(id);
const touch = () => document.body.classList.contains('touch');

// ------------------------------------------------------------ persisted settings
const DEF = { fov: 62, showFps: true, vol: { master: 1, music: 1, sfx: 1, radio: 1 }, invertY: false, binds: {}, subSize: 'M', subBg: 0.35, weather: 'auto', gyro: false, padSens: 1, vibrate: true, tutorialDone: false };
let S;
try { S = { ...DEF, ...JSON.parse(localStorage.getItem('haicheng-settings') || '{}') }; } catch (e) { S = { ...DEF }; }
S.vol = { ...DEF.vol, ...S.vol }; S.binds = { ...S.binds };
const store = () => { try { localStorage.setItem('haicheng-settings', JSON.stringify(S)); } catch (e) { /* private mode */ } };
const saveGame = () => { if (G.player) G.save?.(); };

// ------------------------------------------------------------ key rebinding: G.keymap translates the physical e.code into the game's code
const ACTIONS = [
  ['KeyW', '前进 / 油门'], ['KeyS', '后退 / 刹车'], ['KeyA', '左移 / 左转'], ['KeyD', '右移 / 右转'], ['ShiftLeft', '冲刺 / 直升机下降'], ['Space', '跳跃 / 手刹 / 上升'],
  ['KeyF', '上下车 / 互动'], ['KeyR', '换弹'], ['KeyC', '蹲下 / 视角回正'], ['KeyQ', '上一把武器'], ['KeyE', '下一把武器'], ['KeyM', '地图'], ['KeyT', '换电台'], ['KeyH', '喇叭'], ['KeyG', '载客 / 赛车 / 退出活动'], ['KeyY', '任务重试'],
];
const bound = (a) => S.binds[a] || a; // physical key currently bound to game action a
function buildKeymap() {
  const m = {};
  for (const [a] of ACTIONS) if (S.binds[a] && S.binds[a] !== a) m[S.binds[a]] = a;
  for (const [a] of ACTIONS) if (S.binds[a] && S.binds[a] !== a && !(a in m)) m[a] = ''; // the old key of a moved action does nothing, unless another action now lives there
  G.keymap = m;
}
export function keyName(code) {
  const n = { Space: '空格', ShiftLeft: 'Shift', ShiftRight: '右Shift', ControlLeft: 'Ctrl', ControlRight: '右Ctrl', AltLeft: 'Alt', Enter: '回车', Backspace: '退格', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', CapsLock: '大写锁定', Tab: 'Tab' }[code];
  if (n) return n;
  return code.replace(/^Key|^Digit|^Numpad/, (p) => (p === 'Numpad' ? '小键盘' : '')).replace(/^(Bracket|Semicolon|Quote|Comma|Period|Slash|Backslash|Minus|Equal|Backquote)(Left|Right)?$/, (s) => ({ BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`' }[s] || s));
}
const K = (a) => `<b>${keyName(bound(a))}</b>`;

let lastInput = document.body.classList.contains('touch') ? 'touch' : 'kb'; // 'kb' | 'pad' | 'touch': which hints to show
let passing = false, rebinding = null; // passing: re-dispatching a translated or gamepad key event
function relay(type, code, src) { passing = true; try { dispatchEvent(new KeyboardEvent(type, { code, key: src?.key || '', repeat: !!src?.repeat, bubbles: true })); } finally { passing = false; } }
function onKeyCapture(e) {
  if (passing) return;
  lastInput = 'kb';
  if (rebinding && e.type === 'keydown') { e.preventDefault(); e.stopImmediatePropagation(); finishRebind(e.code); return; }
  if (settingsOpen()) { // the settings panel takes Escape (back to the pause menu) and nothing else reaches the game
    if (e.type === 'keydown' && e.code === 'Escape') closeSettings();
    e.stopImmediatePropagation(); return;
  }
  const m = G.keymap; if (!m || !(e.code in m)) return;
  e.stopImmediatePropagation(); e.preventDefault();
  if (m[e.code]) relay(e.type, m[e.code], e);
}
addEventListener('keydown', onKeyCapture, true);
addEventListener('keyup', onKeyCapture, true);
addEventListener('mousemove', () => { if (document.pointerLockElement) lastInput = 'kb'; }, { passive: true });
addEventListener('touchstart', () => { lastInput = 'touch'; }, { passive: true, capture: true });

// ------------------------------------------------------------ gamepad (standard mapping)
// buttons: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 10 L3, 11 R3, 12-15 D-pad up/down/left/right
const pad = { idx: -1, prev: [], held: {}, hp: 100, shake: 0, clip: 0, known: new Set() };
const DZ = 0.18;
const dz = (v) => (Math.abs(v) < DZ ? 0 : Math.sign(v) * (Math.abs(v) - DZ) / (1 - DZ));
function getPads() { try { return navigator.getGamepads ? [...navigator.getGamepads()] : []; } catch (e) { return []; } }
addEventListener('gamepadconnected', (e) => noticePad(e.gamepad));
addEventListener('gamepaddisconnected', (e) => { pad.known.delete(e.gamepad.index); if (pad.idx === e.gamepad.index) { pad.idx = -1; releasePad(); G.toast?.('手柄已断开'); } });
function noticePad(gp) { if (!gp || pad.known.has(gp.index)) return; pad.known.add(gp.index); pad.idx = gp.index; G.toast?.('已连接手柄'); }
function hold(code, on) { // a held pad button behaves like a held key
  if (!!pad.held[code] === on) return;
  pad.held[code] = on; relay(on ? 'keydown' : 'keyup', code);
}
function tap(code) { relay('keydown', code); relay('keyup', code); }
function releasePad() { for (const c in pad.held) hold(c, false); G.padMove = null; G.padDrive = null; if (padFire) { G.mouse.down = G.mouse.right = false; padFire = false; } }
let padFire = false, rtWas = false, sprintLatch = false;
export function rumble(strong, weak, ms) {
  if (!S.vibrate) return;
  const gp = getPads()[pad.idx];
  if (gp && lastInput === 'pad') { const a = gp.vibrationActuator; try { a?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {}); } catch (e) { /* unsupported */ } }
  else if (touch() && navigator.vibrate) { try { navigator.vibrate(Math.min(ms, 120)); } catch (e) { /* unsupported */ } }
}

function pollPad(dt) {
  const pads = getPads();
  for (const gp of pads) if (gp && gp.connected !== false) noticePad(gp);
  const gp = pads[pad.idx] || pads.find((p) => p);
  if (!gp) { if (pad.idx >= 0) { pad.idx = -1; releasePad(); } return; }
  pad.idx = gp.index;
  const b = (i) => { const x = gp.buttons[i]; return !!x && (x.pressed || x.value > 0.5); };
  const bv = (i) => gp.buttons[i]?.value ?? (b(i) ? 1 : 0);
  const now = gp.buttons.map((_, i) => b(i)), was = pad.prev, down = (i) => now[i] && !was[i];
  pad.prev = now;
  const ax = gp.axes, lx = dz(ax[0] || 0), ly = dz(ax[1] || 0), rx = dz(ax[2] || 0), ry = dz(ax[3] || 0), lt = bv(6), rt = bv(7);
  const active = now.some(Boolean) || lx || ly || rx || ry || lt > 0.05 || rt > 0.05;
  if (active) lastInput = 'pad';
  if (lastInput !== 'pad') { if (G.padMove || G.padDrive || padFire) releasePad(); return; }
  const P = G.player, playing = G.started && !G.paused && P;
  // menus: Start pauses / resumes, A presses the main button
  if (down(9)) { if (settingsOpen()) closeSettings(); else if (G.started) tap('Escape'); }
  if (settingsOpen()) { if (down(1)) closeSettings(); return; }
  if (!G.started) { if (down(0)) { const c = $('btnContinue'), n = $('btnNew'), m = $('menu'); if (m && m.style.display === 'flex') (c && c.style.display !== 'none' ? c : n)?.click(); else tap('Space'); } return; }
  if (G.paused) { pad.held = {}; if (down(0)) $('btnResume')?.click(); if (down(1)) $('btnResume')?.click(); if (down(3)) openSettings(); return; }
  if (G.choosing) { if (down(2) || down(14)) G.choosing(0); else if (down(1) || down(15)) G.choosing(1); return; } // story choice: X / ← first, B / → second
  if (down(8)) { if (tut.on) endTutorial(true); else tap('KeyM'); }
  if (!playing) return;
  const veh = P.vehicle;
  // camera: right stick, squared response
  const k = 900 * S.padSens * dt;
  G.mouse.dx += Math.sign(rx) * rx * rx * k; G.mouse.dy += Math.sign(ry) * ry * ry * k * 0.75;
  if (veh) {
    G.padMove = null;
    const thr = rt - lt;
    G.padDrive = lx || Math.abs(thr) > 0.05 ? { steer: -lx, throttle: thr } : null;
    if (padFire) { G.mouse.down = G.mouse.right = false; padFire = false; }
    hold('Space', now[0]); hold('ControlLeft', now[1]); hold('ShiftLeft', false); sprintLatch = false;
  } else {
    G.padDrive = null;
    G.padMove = lx || ly ? { x: -lx, z: -ly } : null;
    const fire = rt > 0.4, aim = lt > 0.4;
    // semi-automatic weapons fire once per pull, automatic ones while the trigger is held
    if (fire || aim || padFire) { G.mouse.down = fire && (!rtWas || !!WEAPONS[P.weapon]?.auto); G.mouse.right = aim; padFire = fire || aim; }
    rtWas = fire;
    if (down(10)) sprintLatch = !sprintLatch; if (!lx && !ly) sprintLatch = false; // click the left stick to run until you stop
    hold('Space', now[0]); hold('ControlLeft', false); hold('ShiftLeft', sprintLatch);
    if (down(1)) tap('KeyC');
  }
  if (down(2)) tap('KeyR');
  if (down(3)) tap('KeyF');
  if (down(4)) tap('KeyQ');
  if (down(5)) tap('KeyE');
  if (down(11)) { if (veh) tap('KeyC'); }
  if (down(12)) tap('KeyM');
  if (down(15)) tap('KeyT');
  if (down(14)) tap('KeyG');
  hold('KeyH', now[13]);
}
// rumble on damage, crashes and shots
function hapticWatch() {
  const P = G.player; if (!P) return;
  if (P.health < pad.hp - 0.5) rumble(Math.min(1, (pad.hp - P.health) / 30), 0.6, 180);
  pad.hp = P.health;
  const sh = G.shake || 0; if (sh > pad.shake + 0.25 && P.vehicle) rumble(Math.min(1, sh), 0.4, 220);
  pad.shake = sh;
  const c = P.clip?.[P.weapon] ?? 0; if (c < pad.clip && lastInput === 'pad') rumble(0.15, 0.45, 60);
  pad.clip = c;
}
// polled on its own frame loop so Start works while the game is paused
let lastT = performance.now();
function frame() {
  requestAnimationFrame(frame);
  const t = performance.now(), dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  if (!G.loopOff && (!G.started || G.paused || settingsOpen())) pollPad(dt); // menus; in play the pad is read in plugin.update
}
requestAnimationFrame(frame);

// ------------------------------------------------------------ styles
const CSS = `
#uxs { position: fixed; inset: 0; z-index: 46; display: none; align-items: center; justify-content: center; background: rgba(6,6,12,0.72); backdrop-filter: blur(4px); color: #eee; }
#uxs .card { width: min(780px, 94vw); height: min(620px, 92vh); display: flex; flex-direction: column; background: rgba(14,14,22,0.94); border: 1px solid rgba(255,255,255,0.12); border-radius: 16px; overflow: hidden; box-shadow: 0 30px 80px rgba(0,0,0,0.6); }
#uxs .hd { display: flex; align-items: center; justify-content: space-between; padding: 16px 22px 10px; }
#uxs .hd b { font-size: 26px; font-weight: 900; letter-spacing: 4px; }
#uxs .hd b span { color: #ff3b7f; }
#uxs button { font-size: 14px; font-weight: 600; padding: 7px 14px; border-radius: 8px; box-shadow: none; background: rgba(255,255,255,0.09); border: 1px solid rgba(255,255,255,0.2); }
#uxs button:hover { transform: none; background: rgba(255,255,255,0.16); }
#uxs button.on, #uxs .tabs button.on { background: linear-gradient(135deg, #ff3b7f, #ff7a3b); border-color: transparent; }
#uxs .x { font-size: 18px; padding: 4px 12px; }
#uxs .tabs { display: flex; gap: 6px; padding: 0 22px 12px; border-bottom: 1px solid rgba(255,255,255,0.1); flex-wrap: wrap; }
#uxs .tabs button { font-size: 15px; padding: 8px 18px; }
#uxs .bd { flex: 1; overflow-y: auto; padding: 8px 26px 20px; }
#uxs .row { display: grid; grid-template-columns: 150px 1fr auto; align-items: center; gap: 14px; padding: 11px 0; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 15px; }
#uxs .row > span:first-child { color: #ccc; }
#uxs .row .v { color: #ffd23b; font-variant-numeric: tabular-nums; min-width: 48px; text-align: right; }
#uxs input[type=range] { width: 100%; accent-color: #ff3b7f; }
#uxs input[type=checkbox] { width: 20px; height: 20px; accent-color: #ff3b7f; }
#uxs select { background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.25); border-radius: 8px; padding: 6px 10px; font-size: 15px; font-family: inherit; }
#uxs select option { color: #000; }
#uxs .seg { display: flex; gap: 6px; flex-wrap: wrap; }
#uxs .keyrow { grid-template-columns: 1fr auto; padding: 7px 0; }
#uxs .keyrow button { min-width: 92px; font-family: inherit; }
#uxs .keyrow button.wait { background: #ffd23b; color: #000; }
#uxs .note { color: #888; font-size: 12.5px; line-height: 1.7; padding-top: 10px; }
#uxs .about { line-height: 2; font-size: 15px; padding-top: 14px; }
#uxs .about a { color: #ffb02e; }
#uxs .about .logo { font-size: 40px; }
#uxs .ft { display: flex; justify-content: space-between; align-items: center; padding: 12px 22px; border-top: 1px solid rgba(255,255,255,0.1); color: #888; font-size: 12.5px; }
#uxt { position: absolute; left: 24px; top: 34%; width: 340px; padding: 14px 18px 14px; background: rgba(8,8,14,0.72); border-left: 4px solid #ffd23b; border-radius: 8px; display: none; pointer-events: auto; text-shadow: none; }
#uxt .h { display: flex; justify-content: space-between; align-items: center; color: #ffd23b; font-size: 13px; letter-spacing: 2px; }
#uxt .h button { font-size: 12px; padding: 3px 10px; font-weight: 600; box-shadow: none; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.25); border-radius: 6px; }
#uxt .t { font-size: 20px; font-weight: 800; margin: 8px 0 4px; }
#uxt .d { font-size: 15px; color: #ddd; line-height: 1.6; }
#uxt .d b { color: #fff; background: rgba(255,255,255,0.14); padding: 0 6px; border-radius: 4px; font-weight: 700; }
#uxt .dots { display: flex; gap: 5px; margin-top: 10px; }
#uxt .dots i { flex: 1; height: 4px; border-radius: 2px; background: rgba(255,255,255,0.18); }
#uxt .dots i.ok { background: #39d353; } #uxt .dots i.cur { background: #ffd23b; }
#uxt.done .t { color: #39d353; }
#uxt .sk { color: #888; font-size: 12px; margin-top: 8px; }
#uxPortrait { display: none; }
#uxtop { display: none; }
body.touch #uxtop { display: flex; gap: 10px; position: absolute; top: calc(10px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); pointer-events: auto; }
body.touch #uxtop .tbtn { width: 60px; height: 44px; border-radius: 12px; font-size: 14px; }
body.touch .touchpad { display: block; position: absolute; width: 290px; height: 290px; right: calc(14px + env(safe-area-inset-right)); bottom: calc(14px + env(safe-area-inset-bottom)); transform-origin: 100% 100%; }
body.touch .touchpad .tbtn { position: absolute; width: 76px; height: 76px; font-size: 15px; font-weight: 700; touch-action: none; -webkit-user-select: none; user-select: none; background: rgba(0,0,0,0.42); }
body.touch .touchpad .tbtn.act { background: rgba(255,210,59,0.55); border-color: #ffd23b; color: #000; }
body.touch #tFire { right: 0; bottom: 0; width: 104px; height: 104px; font-size: 18px; background: rgba(255,59,127,0.5); }
body.touch #tAim { right: 114px; bottom: 6px; }
body.touch #tJump { right: 6px; bottom: 114px; }
body.touch #tEnter { right: 102px; bottom: 102px; background: rgba(57,140,255,0.45); }
body.touch #tWeapon { right: 202px; bottom: 0; }
body.touch #tReload { right: 198px; bottom: 92px; }
body.touch #tCrouch { right: 0; bottom: 204px; }
body.touch #tSide { right: 92px; bottom: 198px; }
body.touch #tDown { right: 190px; bottom: 190px; }
body.touch #topright { top: calc(10px + env(safe-area-inset-top)); right: calc(16px + env(safe-area-inset-right)); transform: scale(0.82); transform-origin: 100% 0; }
body.touch #radarwrap { left: calc(14px + env(safe-area-inset-left)); bottom: calc(14px + env(safe-area-inset-bottom)); }
body.touch #toast { left: calc(16px + env(safe-area-inset-left)); top: calc(64px + env(safe-area-inset-top)); font-size: 15px; }
body.touch #objective { top: calc(62px + env(safe-area-inset-top)); font-size: 15px; max-width: 52vw; padding: 7px 14px; }
body.touch #subtitle { bottom: calc(24px + env(safe-area-inset-bottom)); max-width: 46vw; line-height: 1.4; }
body.touch #speedo { right: auto; left: calc(170px + env(safe-area-inset-left)); bottom: calc(16px + env(safe-area-inset-bottom)); font-size: 34px; }
body.touch #prompt { bottom: 46%; font-size: 15px; }
body.touch #fps { left: calc(6px + env(safe-area-inset-left)); }
body.touch #uxt { left: calc(16px + env(safe-area-inset-left)); top: calc(70px + env(safe-area-inset-top)); width: 300px; }
body.touch #uxt .t { font-size: 17px; } body.touch #uxt .d { font-size: 14px; }
body.touch #shop { right: calc(16px + env(safe-area-inset-right)); top: calc(60px + env(safe-area-inset-top)); max-height: calc(100vh - 80px); }
body.touch #uxs .card { width: 100vw; height: 100vh; max-height: none; border-radius: 0; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
body.touch #uxs button { padding: 10px 16px; }
@media (max-height: 520px) { body.touch .touchpad { transform: scale(0.76); } body.touch #radarwrap { transform: scale(0.8); transform-origin: 0 100%; } body.touch #topright { transform: scale(0.7); } body.touch #uxt { width: 260px; padding: 10px 14px; } }
@media (orientation: portrait) { body.touch #uxPortrait { display: flex; position: fixed; inset: 0; z-index: 80; flex-direction: column; align-items: center; justify-content: center; gap: 18px; background: #0a0a12; color: #fff; font-size: 22px; letter-spacing: 4px; }
  body.touch #uxPortrait i { width: 64px; height: 104px; border: 4px solid #fff; border-radius: 12px; animation: uxrot 2s ease-in-out infinite; }
  body.touch #uxPortrait small { color: #888; font-size: 13px; letter-spacing: 1px; } }
@keyframes uxrot { 0%, 20% { transform: rotate(0); } 60%, 100% { transform: rotate(-90deg); } }
`;

// ------------------------------------------------------------ settings menu
const TABS = [['gfx', '画面'], ['audio', '音频'], ['ctrl', '控制'], ['sub', '字幕'], ['game', '游戏'], ['about', '关于']];
const WEATHERS = [['auto', '动态'], ['clear', '晴'], ['fog', '雾'], ['rain', '雨'], ['storm', '雷暴'], ['typhoon', '台风']];
const SUBSIZE = { S: 16, M: 21, L: 27, XL: 34 };
let tab = 'gfx', returnTo = null;
const settingsOpen = () => $('uxs')?.style.display === 'flex';
const range = (id, min, max, step, val, fmt) => `<input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><span class="v" id="${id}V">${fmt(val)}</span>`;
const pct = (v) => Math.round(v * 100) + '%';
function panel() {
  const q = G.settings?.quality ?? 1;
  switch (tab) {
    case 'gfx': return `
      <div class="row"><span>画质</span><div class="seg">${['流畅（无阴影）', '均衡', '高画质'].map((n, i) => `<button data-q="${i}" class="${i === q ? 'on' : ''}">${n}</button>`).join('')}</div><span></span></div>
      <div class="note">画质切换后会自动保存进度并重新加载。</div>
      <div class="row"><span>视野（FOV）</span>${range('sFov', 50, 90, 1, S.fov, (v) => v + '°')}</div>
      <div class="row"><span>显示帧率</span><input type="checkbox" id="sFps" ${S.showFps ? 'checked' : ''}><span></span></div>`;
    case 'audio': return [['master', '总音量'], ['music', '音乐'], ['sfx', '音效'], ['radio', '电台']].map(([k, n]) => `<div class="row"><span>${n}</span>${range('sVol_' + k, 0, 1, 0.05, S.vol[k], pct)}</div>`).join('');
    case 'ctrl': return `
      <div class="row"><span>鼠标 / 触屏灵敏度</span>${range('sSens', 0.3, 2.5, 0.1, G.settings?.sens ?? 1, (v) => (+v).toFixed(1))}</div>
      <div class="row"><span>手柄视角灵敏度</span>${range('sPad', 0.3, 2.5, 0.1, S.padSens, (v) => (+v).toFixed(1))}</div>
      <div class="row"><span>反转 Y 轴</span><input type="checkbox" id="sInv" ${S.invertY ? 'checked' : ''}><span></span></div>
      <div class="row"><span>手柄 / 手机震动</span><input type="checkbox" id="sVib" ${S.vibrate ? 'checked' : ''}><span></span></div>
      <div class="row"><span>陀螺仪瞄准</span><input type="checkbox" id="sGyro" ${S.gyro ? 'checked' : ''}><span class="v" style="color:#888">仅手机</span></div>
      <div class="row" style="grid-template-columns:1fr auto"><b style="color:#ffd23b">键位设置</b><button id="sKeyReset">恢复默认</button></div>
      ${ACTIONS.map(([a, n]) => `<div class="row keyrow"><span>${n}</span><button data-bind="${a}" class="${rebinding === a ? 'wait' : ''}">${rebinding === a ? '请按新按键…' : keyName(bound(a))}</button></div>`).join('')}
      <div class="note">点击按键后按下新的键（Esc 取消）。与其他动作冲突时会互换。<br>手柄：左摇杆 移动 · 右摇杆 视角 · RT 射击/油门 · LT 瞄准/刹车 · A 跳/手刹 · B 蹲下 · X 换弹 · Y 上下车 · LB/RB 换武器 · 十字键 ↑地图 →电台 ←活动 ↓喇叭 · Start 暂停 · L3 冲刺</div>`;
    case 'sub': return `
      <div class="row"><span>字幕大小</span><div class="seg">${Object.keys(SUBSIZE).map((k) => `<button data-sub="${k}" class="${S.subSize === k ? 'on' : ''}">${{ S: '小', M: '中', L: '大', XL: '特大' }[k]}</button>`).join('')}</div><span></span></div>
      <div class="row"><span>背景不透明度</span>${range('sSubBg', 0, 1, 0.05, S.subBg, pct)}</div>
      <div class="row" style="grid-template-columns:1fr"><div id="sSubDemo" style="text-align:center;padding:8px 14px;border-radius:6px;font-size:${SUBSIZE[S.subSize]}px;background:rgba(0,0,0,${S.subBg})"><b style="color:#ffb02e">李阿婆：</b>阿龙，面还热着，先吃一口再走。</div></div>`;
    case 'game': return `
      <div class="row"><span>游戏时间</span><select id="sTime"><option value="real">真实时间（跟随本机时钟）</option><option value="fast">加速（24 分钟一天）</option></select><span></span></div>
      <div class="row"><span>天气</span><div class="seg">${WEATHERS.map(([k, n]) => `<button data-wx="${k}" class="${S.weather === k ? 'on' : ''}">${n}</button>`).join('')}</div><span></span></div>
      <div class="row"><span>新手教程</span><button id="sTut">重新开始新手教程</button><span></span></div>`;
    case 'about': return `<div class="about">
      <div class="logo">海城<span>风云</span></div>
      <div>原创浏览器 3D 开放世界动作冒险，所有人物、帮派、公司均为虚构。</div>
      <div>GitHub：<a href="https://github.com/ChaoYuZhang001/haicheng-3d" target="_blank" rel="noopener">https://github.com/ChaoYuZhang001/haicheng-3d</a></div>
      <div>感谢 CiYuan2API（https://ciyuan2api.com）赞助的 kiro 高智 opus-5-5</div></div>`;
  }
  return '';
}
function render() {
  const el = $('uxs'); if (!el) return;
  el.querySelector('.tabs').innerHTML = TABS.map(([k, n]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${n}</button>`).join('');
  el.querySelector('.bd').innerHTML = panel();
  if (tab === 'game') $('sTime').value = G.settings?.timeMode || 'real';
}
function buildSettings() {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'uxs';
  el.innerHTML = `<div class="card"><div class="hd"><b>设<span>置</span></b><button class="x" id="sClose">✕</button></div><div class="tabs"></div><div class="bd"></div><div class="ft"><span>设置会自动保存</span><button id="sBack">返回</button></div></div>`;
  document.body.appendChild(el);
  el.addEventListener('click', onClick); el.addEventListener('input', onInput); el.addEventListener('change', onInput);
  for (const ev of ['mousedown', 'touchstart']) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }); // clicks here never fire or grab the pointer
  // entry points: pause menu and main menu
  const pb = $('pause')?.querySelector('.btns');
  if (pb) { const b = document.createElement('button'); b.className = 'sec'; b.id = 'btnSettings'; b.textContent = '设置'; b.onclick = () => openSettings(); pb.insertBefore(b, pb.children[1] || null); }
  const mb = $('btnIntro');
  if (mb) { const a = document.createElement('a'); a.className = 'link'; a.id = 'btnSettingsMenu'; a.textContent = '⚙ 设置'; a.onclick = () => openSettings(); mb.after(a); }
  const port = document.createElement('div'); port.id = 'uxPortrait'; port.innerHTML = '<i></i><div>请横屏游玩</div><small>把手机横过来以获得完整的游戏画面</small>'; document.body.appendChild(port);
}
export function openSettings(t) {
  if (t) tab = t;
  returnTo = G.paused || !G.started ? null : 'game';
  if (G.started && !G.paused) { tap('Escape'); } // pause first
  render(); $('uxs').style.display = 'flex';
}
export function closeSettings() {
  rebinding = null; $('uxs').style.display = 'none';
  const sens = $('sens'); if (sens && G.settings) sens.value = String(G.settings.sens);
}
function onClick(e) {
  const t = e.target.closest('button'); if (!t) return;
  e.stopPropagation();
  if (t.id === 'sClose' || t.id === 'sBack') return closeSettings();
  if (t.dataset.tab) { tab = t.dataset.tab; rebinding = null; return render(); }
  if (t.dataset.q != null) {
    const q = +t.dataset.q; if (q === G.settings.quality) return;
    G.settings.quality = q; for (const id of ['quality', 'quality2']) if ($(id)) $(id).value = String(q);
    saveGame(); store(); location.reload(); return;
  }
  if (t.dataset.sub) { S.subSize = t.dataset.sub; store(); applySubs(); return render(); }
  if (t.dataset.wx) { S.weather = t.dataset.wx; store(); applyWeather(true); return render(); }
  if (t.dataset.bind) { rebinding = t.dataset.bind; return render(); }
  if (t.id === 'sKeyReset') { S.binds = {}; rebinding = null; buildKeymap(); store(); return render(); }
  if (t.id === 'sTut') {
    closeSettings();
    if (G.started) { if (G.paused) $('btnResume')?.click(); startTutorial(); }
    else { S.tutorialDone = false; store(); G.toast?.('开始新游戏时会播放新手教程'); }
  }
}
function finishRebind(code) {
  const a = rebinding; rebinding = null;
  if (code !== 'Escape' && a) {
    const other = ACTIONS.find(([b]) => b !== a && bound(b) === code)?.[0];
    if (other) S.binds[other] = bound(a); // swap
    S.binds[a] = code;
    for (const [b] of ACTIONS) if (S.binds[b] === b) delete S.binds[b];
    buildKeymap(); store();
  }
  render();
}
function onInput(e) {
  const t = e.target, v = +t.value, lab = $(t.id + 'V');
  if (t.id === 'sFov') { S.fov = v; G.settings.fov = v; lab.textContent = v + '°'; }
  else if (t.id === 'sFps') { S.showFps = t.checked; applyFps(); }
  else if (t.id.startsWith('sVol_')) { S.vol[t.id.slice(5)] = v; lab.textContent = pct(v); setVolumes(S.vol); }
  else if (t.id === 'sSens') { G.settings.sens = v; lab.textContent = v.toFixed(1); if ($('sens')) $('sens').value = String(v); if (e.type === 'change') saveGame(); }
  else if (t.id === 'sPad') { S.padSens = v; lab.textContent = v.toFixed(1); }
  else if (t.id === 'sInv') { S.invertY = t.checked; G.settings.invertY = S.invertY; }
  else if (t.id === 'sVib') { S.vibrate = t.checked; if (S.vibrate) rumble(0.5, 0.5, 150); }
  else if (t.id === 'sGyro') { S.gyro = t.checked; setGyro(S.gyro); }
  else if (t.id === 'sSubBg') { S.subBg = v; lab.textContent = pct(v); applySubs(); const d = $('sSubDemo'); if (d) d.style.background = `rgba(0,0,0,${v})`; }
  else if (t.id === 'sTime') { if (e.type !== 'change') return; G.settings.timeMode = t.value; for (const id of ['timeMode', 'timeMode2']) if ($(id)) $(id).value = t.value; saveGame(); }
  else return;
  store();
}
function applyFps() { const f = $('fps'); if (f) f.style.display = S.showFps ? '' : 'none'; }
function applySubs() { const s = $('subtitle'); if (!s) return; s.style.fontSize = SUBSIZE[S.subSize] + 'px'; s.style.background = `rgba(0,0,0,${S.subBg})`; }
// weather lock: the weather module reads G.weatherLock (null = dynamic); the basic rain also follows it when no weather module is loaded
function applyWeather(announce) {
  const w = S.weather === 'auto' ? null : S.weather;
  if (typeof G.weatherLock === 'function') G.weatherLock(w); else G.weatherLock = w;
  if (announce && G.started) G.toast?.(w ? `天气锁定：${WEATHERS.find((x) => x[0] === w)[1]}` : '天气：动态变化');
  if (!w && G.weather) G.weather.t = Math.min(G.weather.t, 60);
}
function holdWeather() {
  const w = S.weather, W = G.weather; if (w === 'auto' || !W || typeof G.weatherLock === 'function') return;
  W.target = w === 'rain' ? 0.8 : w === 'storm' ? 1 : w === 'typhoon' ? 1 : 0; W.t = Math.max(W.t, 30);
}

// ------------------------------------------------------------ gyro aim (phones)
let gyroOn = false;
function onMotion(e) {
  const r = e.rotationRate; if (!r || !G.started || G.paused) return;
  const ang = screen.orientation?.angle ?? window.orientation ?? 90, s = ang === 270 || ang === -90 ? -1 : 1, k = 0.9 * (G.settings?.sens || 1);
  G.mouse.dx += -(r.beta || 0) * s * k * 0.016 * 30; G.mouse.dy += -(r.alpha || 0) * s * k * 0.016 * 30 * 0.6;
}
async function setGyro(on) {
  if (on && typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) {
    try { if ((await DeviceMotionEvent.requestPermission()) !== 'granted') { S.gyro = false; store(); render(); return; } } catch (e) { /* needs a tap; the checkbox click is one */ }
  }
  if (on && !gyroOn) addEventListener('devicemotion', onMotion);
  if (!on && gyroOn) removeEventListener('devicemotion', onMotion);
  gyroOn = on;
}

// ------------------------------------------------------------ extra touch buttons
let ctxLabel = '', ctxT = 0, aimLock = false;
function buildTouch() {
  const padEl = document.querySelector('.touchpad'); if (!padEl) return;
  const mk = (id, text, parent = padEl) => { const b = document.createElement('div'); b.className = 'tbtn'; b.id = id; b.textContent = text; parent.appendChild(b); return b; };
  const top = document.createElement('div'); top.id = 'uxtop'; $('hud').appendChild(top);
  const map = $('tMap'); if (map) top.appendChild(map);
  const pause = mk('tPause', '暂停', top);
  const aim = mk('tAim', '瞄准'), reload = mk('tReload', '换弹'), crouch = mk('tCrouch', '蹲下');
  $('tFire').textContent = '射击';
  const on = (b, down, up) => { b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); down(); }, { passive: false }); b.addEventListener('touchend', (e) => { e.preventDefault(); up?.(); }, { passive: false }); };
  on(pause, () => tap('Escape'));
  on(aim, () => { aimLock = !aimLock; G.mouse.right = aimLock; aim.classList.toggle('act', aimLock); });
  on(reload, () => tap('KeyR'));
  on(crouch, () => tap('KeyC'));
  // the fire button keeps the aim lock on release
  $('tFire').addEventListener('touchend', () => { if (aimLock) G.mouse.right = true; });
}
function updateTouch(dt) {
  const P = G.player; if (!P) return;
  if ((ctxT -= dt) > 0) return; ctxT = 0.25;
  let l = '互动';
  if (P.vehicle) l = '下车';
  else if (G.vehicles.some((v) => !v.dead && !v.locked && enterDist(v, P.pos) < 5.5)) l = '上车';
  if (l !== ctxLabel) { ctxLabel = l; const b = $('tEnter'); if (b) b.textContent = l; }
  if (P.vehicle && aimLock) { aimLock = false; G.mouse.right = false; $('tAim')?.classList.remove('act'); }
}

// ------------------------------------------------------------ tutorial
// each step: title, hints per input device, done(test state) -> true when the player has done it
const tut = { on: false, i: 0, el: null, acc: 0, start: null, doneT: 0, pending: false, yaw: 0, pitch: 0, car: null };
const STEPS = [
  { t: '移动', h: { kb: () => `用 ${K('KeyW')}${K('KeyA')}${K('KeyS')}${K('KeyD')} 走动`, pad: () => '推动 <b>左摇杆</b> 走动', touch: () => '在屏幕<b>左半边</b>按住拖动摇杆' },
    begin: (P) => { tut.start = P.pos.clone(); }, done: (P) => P.pos.distanceTo(tut.start) > 4 },
  { t: '转动视角', h: { kb: () => '移动 <b>鼠标</b> 环顾四周', pad: () => '推动 <b>右摇杆</b> 环顾四周', touch: () => '在屏幕<b>右半边</b>滑动转动视角' },
    begin: (P) => { tut.acc = 0; tut.yaw = P.yaw; tut.pitch = P.pitch; }, tick: (P) => { tut.acc += Math.abs(P.yaw - tut.yaw) + Math.abs(P.pitch - tut.pitch); tut.yaw = P.yaw; tut.pitch = P.pitch; }, done: () => tut.acc > 1.5 },
  { t: '冲刺', h: { kb: () => `按住 ${K('ShiftLeft')} 加方向键奔跑`, pad: () => '按下 <b>左摇杆（L3）</b> 奔跑', touch: () => '把摇杆<b>推到底</b>就会奔跑' },
    begin: () => { tut.acc = 0; }, tick: (P, dt) => { if (P.speed > 6) tut.acc += dt; }, done: () => tut.acc > 0.6 },
  { t: '跳跃', h: { kb: () => `按 ${K('Space')} 跳起来`, pad: () => '按 <b>A</b> 跳起来', touch: () => '点 <b>跳/刹</b> 按钮' },
    done: (P) => P.vy > 2 },
  { t: '上车', h: { kb: () => `走到路边的车旁按 ${K('KeyF')} 上车`, pad: () => '走到路边的车旁按 <b>Y</b> 上车', touch: () => '走到车边点 <b>上车</b> 按钮' },
    begin: (P) => placeCar(P), done: (P) => !!P.vehicle },
  { t: '驾驶', h: { kb: () => `${K('KeyW')} 油门 · ${K('KeyS')} 刹车/倒车 · ${K('KeyA')}${K('KeyD')} 转向 · ${K('Space')} 手刹，开出一段路`, pad: () => '<b>RT</b> 油门 · <b>LT</b> 刹车 · <b>左摇杆</b> 转向 · <b>A</b> 手刹，开出一段路', touch: () => '摇杆 <b>上</b> 油门 · <b>下</b> 刹车 · <b>左右</b> 转向，开出一段路' },
    begin: () => { tut.acc = 0; }, tick: (P, dt) => { if (P.vehicle) tut.acc += P.vehicle.speed * dt; }, done: () => tut.acc > 60 },
  { t: '下车并攻击', h: { kb: () => `按 ${K('KeyF')} 下车，然后 <b>左键</b> 攻击（空手是出拳），<b>右键</b> 瞄准`, pad: () => '按 <b>Y</b> 下车，然后 <b>RT</b> 攻击，<b>LT</b> 瞄准', touch: () => '点 <b>下车</b>，然后点 <b>射击</b> 攻击' },
    done: (P) => !P.vehicle && (P.punchT > 0 || G.mouse.down || P.cool > 0.05) },
  { t: '地图', h: { kb: () => `按 ${K('KeyM')} 打开全城地图，再按一次关闭`, pad: () => '按 <b>十字键 ↑</b> 打开地图，再按一次关闭', touch: () => '点上方的 <b>地图</b> 按钮，再点一次关闭' },
    begin: () => { tut.acc = 0; }, tick: () => { if (G.showMap) tut.acc = 1; }, done: () => tut.acc && !G.showMap },
  { t: '主线任务', h: { kb: () => '小地图上的<b>黄色标记</b>是任务地点，走进黄色光圈开始第一个任务', pad: () => '小地图上的<b>黄色标记</b>是任务地点，走进黄色光圈开始第一个任务', touch: () => '小地图上的<b>黄色标记</b>是任务地点，走进黄色光圈开始第一个任务' },
    done: () => !!G.mission },
];
function placeCar(P) {
  if (G.vehicles.some((v) => v.kind === 'car' && !v.dead && !v.locked && !v.driver && enterDist(v, P.pos) < 18)) return;
  // nearest north-south road beside the player, on a free spot
  let best = null;
  for (const x of XR) for (const off of [-6, 6]) {
    const px = x + off, d = Math.abs(px - P.pos.x); if (d > 45 || (best && d >= best.d)) continue;
    const q = { x: px, z: P.pos.z }; collideCircle(q, 1.6); if (Math.hypot(q.x - px, q.z - P.pos.z) > 0.1 || !onRoad(px, P.pos.z)) continue;
    best = { d, x: px, z: P.pos.z };
  }
  if (!best) { const a = P.heading + Math.PI / 2; best = { x: P.pos.x + Math.sin(a) * 4, z: P.pos.z + Math.cos(a) * 4 }; }
  tut.car = spawnParked(best.x, best.z, 0, 'sedan'); tut.car.pos.y = groundY(best.x, best.z); tut.car.sync?.();
}
function tutDom() {
  if (tut.el) return tut.el;
  const el = document.createElement('div'); el.id = 'uxt';
  el.innerHTML = '<div class="h"><span>新手教程 <i id="uxtN"></i></span><button id="uxtSkip">跳过</button></div><div class="t" id="uxtT"></div><div class="d" id="uxtD"></div><div class="dots" id="uxtDots"></div><div class="sk" id="uxtSk"></div>';
  $('hud').appendChild(el);
  const skip = (e) => { e.preventDefault(); e.stopPropagation(); endTutorial(true); };
  $('uxtSkip').addEventListener('click', skip); $('uxtSkip').addEventListener('touchstart', skip, { passive: false });
  el.addEventListener('mousedown', (e) => e.stopPropagation());
  return (tut.el = el);
}
let shownKey = '';
function drawTut(force) {
  const s = STEPS[tut.i], dev = lastInput, key = tut.i + dev + (tut.doneT > 0) + (tut.ok ? 1 : 0);
  if (!force && key === shownKey) return; shownKey = key;
  $('uxtN').textContent = `${tut.i + 1} / ${STEPS.length}`;
  $('uxtT').textContent = tut.ok ? `✓ ${s.t}` : s.t;
  $('uxtD').innerHTML = s.h[dev]?.() || s.h.kb();
  $('uxtDots').innerHTML = STEPS.map((_, j) => `<i class="${j < tut.i || (j === tut.i && tut.ok) ? 'ok' : j === tut.i ? 'cur' : ''}"></i>`).join('');
  $('uxtSk').textContent = dev === 'pad' ? '按 Back 键跳过教程' : dev === 'touch' ? '' : '按 Tab 跳过教程';
  tut.el.classList.toggle('done', !!tut.ok);
}
export function startTutorial() {
  tutDom(); tut.on = true; tut.pending = false; tut.i = 0; tut.ok = false; tut.doneT = 0;
  STEPS[0].begin?.(G.player); tut.el.style.display = 'block'; drawTut(true);
}
export function endTutorial(skipped) {
  tut.on = false; tut.pending = false; S.tutorialDone = true; store();
  if (tut.el) tut.el.style.display = 'none';
  G.toast?.(skipped ? '已跳过新手教程（可在 设置 › 游戏 中重新开始）' : '新手教程完成！');
}
function updateTut(dt) {
  const P = G.player;
  if (tut.pending && $('hud').style.display === 'block' && !G.cine && !G.cutscene) startTutorial();
  if (!tut.on) return;
  const hidden = !!(G.cine || G.cutscene || G.shopOpen);
  tut.el.style.display = hidden ? 'none' : 'block';
  if (hidden) return;
  const s = STEPS[tut.i];
  if (tut.ok) { // short pause on the tick before the next step
    if ((tut.doneT -= dt) <= 0) { tut.i++; tut.ok = false; if (tut.i >= STEPS.length) return endTutorial(false); STEPS[tut.i].begin?.(P); }
    drawTut(); return;
  }
  s.tick?.(P, dt);
  if (s.done(P)) { tut.ok = true; tut.doneT = 0.9; rumble(0.2, 0.3, 80); }
  drawTut();
}
// a fresh game starts the tutorial once the opening is over (first time only)
function hookNewGame() {
  const b = $('btnNew'); if (!b) return;
  b.addEventListener('click', () => { if (G.started && G.progress === 0 && !S.tutorialDone) tut.pending = true; });
}

// ------------------------------------------------------------ plugin
export const plugin = {
  name: 'ux',
  init() {
    buildSettings(); buildKeymap();
    G.settings.fov = S.fov; G.settings.invertY = S.invertY;
    setVolumes(S.vol); applyFps(); applySubs(); applyWeather(false);
    if (touch()) buildTouch();
    if (S.gyro && touch()) setGyro(true);
    hookNewGame();
    G.uxSettings = S; G.openSettings = openSettings; G.startTutorial = startTutorial;
  },
  update(dt) {
    pollPad(dt); hapticWatch(); holdWeather(); updateTut(dt);
    if (touch()) updateTouch(dt);
  },
  key(code) {
    if (code === 'Tab' && tut.on) { endTutorial(true); return true; }
    return false;
  },
  _tut: tut, _steps: STEPS, // for tests
};
