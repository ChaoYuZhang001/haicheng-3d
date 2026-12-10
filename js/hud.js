// HUD: minimap/radar, full map, health/armor, wanted stars, weapon, subtitles, banners
import { G, clamp } from './state.js';
import { XR, ZR, BRIDGES, isPedEdge, blocks, areaName, RIVER, parks } from './world.js';
import { WEAPONS } from './actors.js';
import { missionBlips as storyBlips, GIVERS } from './missions.js';
import { sideBlips } from './side.js';
import { fleetBlips } from './fleet.js';
import { garageBlips, garagePrompt } from './garage.js';
import { enterDist } from './vehicles.js';
const missionBlips = () => [...storyBlips(), ...sideBlips(), ...fleetBlips(), ...garageBlips(), ...(G.blipFns || []).flatMap((f) => f())]; // G.blipFns: feature modules add their own blip lists
import { radioName } from './audio.js';
import { suspicion, guards, alarm } from './stealth.js';

const $ = (id) => document.getElementById(id);
let mapCanvas, mm, mmx, big, bigx;

// pre-render city map to an offscreen canvas (1px = 1m / scale)
function renderMap() {
  const S = 1600, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), k = S / 1600, X = (x) => (x + 800) * k, Z = (z) => (z + 800) * k;
  g.fillStyle = '#1d2228'; g.fillRect(0, 0, S, S);
  for (const b of blocks) {
    g.fillStyle = b.dist === 'park' || b.dist === 'square' ? '#2f4a2c' : b.dist === 'lujiazui' || b.dist === 'cbd' ? '#2d3640' : b.dist === 'bund' ? '#3b3528' : b.dist === 'oldtown' || b.dist === 'shikumen' ? '#3a2e2a' : '#2a2f35';
    g.fillRect(X(b.x0), Z(b.z0), b.w * k, b.d * k);
  }
  g.fillStyle = '#2d5c7a'; g.fillRect(X(-RIVER), 0, RIVER * 2 * k, S);
  g.fillStyle = '#6c7178';
  for (const x of XR) g.fillRect(X(x - 11), Z(-770 - 11), 22 * k, 1540 * k);
  for (const z of ZR) for (let i = 0; i < XR.length - 1; i++) {
    if (XR[i] === -100 && !BRIDGES.includes(z)) continue;
    g.fillStyle = isPedEdge(z, XR[i], XR[i + 1]) ? '#8a7a5a' : '#6c7178';
    g.fillRect(X(XR[i]), Z(z - 11), (XR[i + 1] - XR[i]) * k, 22 * k);
  }
  g.font = 'bold 22px "PingFang SC","Microsoft YaHei",sans-serif'; g.fillStyle = 'rgba(255,255,255,0.55)'; g.textAlign = 'center';
  for (const [t, x, z] of [['外滩', -150, -300], ['南京路', -260, -125], ['人民广场', -485, -80], ['静安', -620, -200], ['新天地', -300, 55], ['老城厢', -250, 260], ['虹口', -300, -620], ['徐汇', -620, 400], ['陆家嘴', 265, -220], ['世纪公园', 595, -40], ['张江', 600, 200], ['世博园', 220, 450], ['外高桥码头', 650, 600], ['黄浦江', 0, 700]]) g.fillText(t, X(x), Z(z));
  return c;
}

export function initHud() {
  mapCanvas = renderMap();
  mm = $('minimap'); mmx = mm.getContext('2d');
  big = $('bigmap'); bigx = big.getContext('2d');
  // touch devices have no keyboard: key hints in on-screen text name the matching button instead
  const tk = (t) => {
    if (typeof t !== 'string' || !t || !document.body.classList.contains('touch')) return t;
    const B = { F: '「上车」键', Y: '「重试任务」', E: '「武器」键', Q: '「武器」键', R: '「换弹」键', C: '「蹲下」键', G: '「活动」键', M: '「地图」键', Space: '「跳」键', '空格': '「跳」键', Shift: '摇杆推到底', Esc: '「Ⅱ」键', '右键': '「瞄准」键', '左键': '「射击」键' };
    return t.replace(/按\s*<(kbd|b)>\s*([^<]+?)\s*<\/\1>/g, (m, tag, k) => B[k] ? '点' + B[k] : m).replace(/<kbd>\s*([^<]+?)\s*<\/kbd>/g, (m, k) => B[k] || m).replace(/按\s*([FYERCGMQ])(?![A-Za-z])/g, (m, k) => '点' + B[k]);
  };
  G.toast = (t, ...a) => toast(tk(t), ...a); G.subtitle = (t, ...a) => subtitle(tk(t), ...a); G.banner = (a1, a2, ...r) => banner(tk(a1), tk(a2), ...r);
  G.objective = (t) => { t = tk(t); $('objective').innerHTML = t; $('objective').style.display = t ? 'block' : 'none'; };
  G.touchText = tk;
  G.bubble = (p, t) => subtitle('路人', t, 1.6);
  G.radioName = radioName;
}

let toastT = 0, subT = 0, banT = 0;
function toast(t) { const e = $('toast'); e.textContent = t; e.style.opacity = 1; toastT = 3; }
function subtitle(who, text, t = 4) {
  const show = () => { const e = $('subtitle'); e.innerHTML = `<b>${who}：</b>${text}`; e.style.opacity = 1; subT = t; };
  if (!G.voice?.(who, text, t, show)) show(); // voice.js speaks it and shows it when its turn in the queue comes
}
function banner(title, sub, color = '#fff') { const e = $('banner'); e.innerHTML = `<div style="color:${color}">${title}</div><small>${sub || ''}</small>`; e.style.opacity = 1; e.style.transform = 'translate(-50%,-50%) scale(1)'; banT = 4; }

const pad = (n) => String(n).padStart(2, '0');
let lastArea = '';
export function updateHud(dt) {
  const P = G.player, f = P.vehicle ? P.vehicle.pos : P.pos;
  toastT -= dt; if (toastT < 0) $('toast').style.opacity = 0;
  subT -= dt; if (subT < 0 && !G.speaking) $('subtitle').style.opacity = 0; // stays up while its line is still being spoken
  banT -= dt; if (banT < 0) { $('banner').style.opacity = 0; $('banner').style.transform = 'translate(-50%,-50%) scale(0.9)'; }
  G.hurtFlash = Math.max(0, (G.hurtFlash || 0) - dt);
  $('hurt').style.opacity = Math.min(1, G.hurtFlash * 3 + (P.health < 30 && !P.dead ? 0.35 + Math.sin(G.time * 6) * 0.15 : 0));
  $('money').textContent = '¥' + G.money.toLocaleString();
  const hh = Math.floor(G.clock), mn = Math.floor((G.clock % 1) * 60);
  $('clock').textContent = `${pad(hh)}:${pad(mn)}`;
  $('hp').style.width = clamp(P.health, 0, 100) + '%';
  $('ar').style.width = clamp(P.armor, 0, 100) + '%';
  $('ar').parentElement.style.display = P.armor > 0 ? 'block' : 'none';
  let stars = '';
  for (let i = 0; i < 5; i++) stars += `<span class="${i < G.wanted ? (G.evading && Math.floor(G.time * 3) % 2 ? 'on blink' : 'on') : ''}">★</span>`;
  $('wanted').innerHTML = stars; $('wanted').style.visibility = G.wanted > 0 ? 'visible' : 'hidden';
  const w = WEAPONS[P.weapon];
  if (P.vehicle?.type === 'tank' && !P.vehicle.dead) { const r = (P.vehicle.gunT || 0) - G.time; $('weapon').innerHTML = `<div class="wname">主炮 · ${G.touchText('<kbd>左键</kbd>开炮')}</div><div class="ammo" style="color:${r > 0 ? '#bbb' : '#ffb347'}">${r > 0 ? `装填中 <small>${r.toFixed(1)} s</small>` : '就绪'}</div>`; } // tank gun (cheats.js)
  else $('weapon').innerHTML = `<div class="wname">${w.name}</div>` + (w.mag ? `<div class="ammo">${P.reloadT > 0 ? '换弹中…' : `${P.clip[P.weapon] ?? 0}<small> / ${Math.max(0, (P.ammo[P.weapon] || 0) - (P.clip[P.weapon] || 0))}</small>`}</div>` : '');
  const area = areaName(f.x, f.z);
  if (area !== lastArea) { lastArea = area; const e = $('area'); e.textContent = area; e.style.opacity = 1; setTimeout(() => (e.style.opacity = 0), 3500); }
  if (P.vehicle) {
    const v = P.vehicle, heli = v.kind === 'heli', cond = Math.max(0, Math.round(v.health / v.maxHealth * 100));
    const sub = heli ? `高度 ${Math.max(0, Math.round(v.pos.y - (v.floorY?.() ?? 0)))} m · 海拔 ${Math.round(v.pos.y)} m${v.rotor < 0.8 ? ' · 旋翼启动中…' : ''}` : '';
    $('speedo').style.display = 'block';
    $('speedo').innerHTML = `${Math.round((heli ? v.speed : Math.abs(v.speedF)) * 3.6)}<small> km/h</small>${sub ? `<div class="vh">${sub}</div>` : ''}<div class="vh">${v.t.name} · ${heli ? '机况' : v.kind === 'boat' ? '船况' : '车况'} ${cond}%</div><div class="radio">📻 ${radioName()}</div>`;
  } else $('speedo').style.display = 'none';
  if (document.body.classList.contains('touch')) {
    const heli = P.vehicle?.kind === 'heli';
    if (P.vehicle?.type === 'tank' && $('tFire').textContent !== '开炮') $('tFire').textContent = '开炮'; // main.js relabels it every 250 ms; this runs before each render
    if (G._heliPad !== heli) { G._heliPad = heli; $('tDown').style.display = heli ? '' : 'none'; $('tJump').textContent = heli ? '上升' : '跳/刹'; }
  }
  $('timer').style.display = G.timer != null ? 'block' : 'none';
  if (G.timer != null) { const t = Math.max(0, G.timer); $('timer').textContent = `${Math.floor(t / 60)}:${pad(Math.floor(t % 60))}`; }
  $('crosshair').style.display = !P.scoped && ((P.aiming && !P.vehicle) || (P.vehicle && G.mouse.right)) ? 'block' : 'none';
  $('scope').style.display = P.scoped ? 'block' : 'none';
  if (P.scoped) $('scopeZoom').textContent = `${Math.round(62 / (G.scopeFov || 12))}×`;
  // stealth: how close the most suspicious guard is to raising the alarm
  const sus = guards.length ? suspicion() : -1;
  $('alertbar').style.display = sus >= 0 ? 'block' : 'none';
  if (sus >= 0) { $('alertFill').style.width = Math.round(sus * 100) + '%'; $('alertbar').classList.toggle('hot', sus > 0.6 || alarm.on); $('alertText').textContent = alarm.on ? '警报！' : sus > 0.6 ? '快被发现了' : sus > 0.05 ? '有人起疑' : '未被发现'; }
  $('crosshair').classList.toggle('hit', (G.hitMarker = (G.hitMarker || 0) - dt) > 0);
  $('crosshair').classList.toggle('kill', (G.killMarker = (G.killMarker || 0) - dt) > 0);
  if (G.killMarker > 0 && !P.vehicle && !P.scoped) $('crosshair').style.display = 'block'; // a kill shows even after letting go of aim
  drawDamageDirs(dt, P);
  $('stamina').style.width = P.stamina * 100 + '%';
  $('stamina').parentElement.style.opacity = P.stamina < 0.99 ? 1 : 0;
  drawRadar(f);
  if (G.showMap) drawBigMap(f);
  // prompt
  let prompt = '';
  if (!P.vehicle && !P.dead) {
    const v = G.vehicles.find((v) => !v.dead && !v.locked && !v.sinking && enterDist(v, P.pos) < 5);
    if (v) prompt = `<kbd>F</kbd> ${v.driver ? '抢车' : { bike: '骑上', boat: '上船', heli: '登机' }[v.kind] || '上车'}（${v.t.name}）`;
    const gv = GIVERS[G.progress];
    if (!G.mission && gv && Math.hypot(P.pos.x - gv.x, P.pos.z - gv.z) < 12) prompt = `走进黄圈开始任务：<b>${gv.name}</b>`;
  } else if (P.vehicle && P.vehicle.speed > 12) prompt = '';
  if (G.usePrompt) prompt = G.usePrompt; // rooftop lift, silent takedown: F does these before getting into anything
  if (!prompt) prompt = G.sidePrompt || garagePrompt();
  if (prompt && document.body.classList.contains('touch')) prompt = G.touchText(prompt).replace('「上车」键 ', '点「上车」 '); // phones have no keys: point at the button instead
  $('prompt').innerHTML = prompt; $('prompt').style.display = prompt ? 'block' : 'none';
}

// red arcs pointing at whoever just hit the player, relative to where the camera faces
const dmgEls = [];
function drawDamageDirs(dt, P) {
  const list = G.dmgDirs, ring = $('dmgring');
  for (let i = list.length - 1; i >= 0; i--) if ((list[i].t -= dt) <= 0) list.splice(i, 1);
  while (list.length > 6) list.shift();
  const f = P.vehicle ? P.vehicle.pos : P.pos;
  for (let i = 0; i < 6; i++) {
    let e = dmgEls[i];
    if (!e) { e = dmgEls[i] = document.createElement('b'); ring.appendChild(e); }
    const d = list[i];
    if (!d) { e.style.display = 'none'; continue; }
    // angle of the shooter seen from the player, measured against the camera's forward direction (clockwise on screen)
    const a = Math.atan2(d.x - f.x, d.z - f.z), rel = -(a - P.yaw);
    e.style.display = 'block'; e.style.opacity = Math.min(1, d.t * 1.5); e.style.transform = `rotate(${rel}rad)`;
  }
}

function drawRadar(f) {
  const g = mmx, S = mm.width, R = S / 2, scale = G.player.vehicle ? 1.1 : 1.6; // px per m
  g.save(); g.clearRect(0, 0, S, S);
  g.beginPath(); g.arc(R, R, R, 0, 7); g.clip();
  g.fillStyle = '#1d2228'; g.fillRect(0, 0, S, S);
  const rot = G.player.yaw - Math.PI; // camera forward points up
  g.translate(R, R); g.rotate(rot);
  g.drawImage(mapCanvas, (-800 - f.x) * scale, (-800 - f.z) * scale, 1600 * scale, 1600 * scale);
  g.rotate(-rot); g.translate(-R, -R);
  const c = Math.cos(rot), s = Math.sin(rot);
  const tx = (x, z) => R + ((x - f.x) * c - (z - f.z) * s) * scale, ty = (x, z) => R + ((x - f.x) * s + (z - f.z) * c) * scale;
  // blips need both coords: wrap
  const blips = missionBlips();
  for (const b of blips) {
    let x = tx(b.x, b.z), y = ty(b.x, b.z); const dx = x - R, dy = y - R, d = Math.hypot(dx, dy);
    if (d > R - 9) { x = R + dx / d * (R - 9); y = R + dy / d * (R - 9); }
    g.fillStyle = b.color; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, b.label ? 8 : b.small ? 3.5 : 6, 0, 7); g.fill(); g.stroke();
    if (b.label) { g.fillStyle = '#000'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.fillText(b.label, x, y + 4); }
  }
  if (G.wanted) for (const v of G.vehicles) if (v.type === 'police' && !v.dead) { g.fillStyle = Math.floor(G.time * 4) % 2 ? '#ff3030' : '#3060ff'; g.beginPath(); g.arc(tx(v.pos.x, v.pos.z), ty(v.pos.x, v.pos.z), 4, 0, 7); g.fill(); }
  for (const p of G.peds) if ((p.missionEnemy || (p.role === 'cop' && G.wanted)) && !p.dead) { g.fillStyle = p.role === 'cop' ? '#4f7dff' : '#ff4040'; g.fillRect(tx(p.pos.x, p.pos.z) - 2, ty(p.pos.x, p.pos.z) - 2, 4, 4); }
  // player arrow
  g.translate(R, R); g.rotate(-(G.player.vehicle ? G.player.vehicle.heading : G.player.heading) + G.player.yaw);
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
  g.restore();
  // north marker
  const px = R + Math.sin(rot) * (R - 10), py = R - Math.cos(rot) * (R - 10);
  g.fillStyle = '#fff'; g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.fillText('N', px, py + 4);
  if (G.wanted) { g.strokeStyle = Math.floor(G.time * 4) % 2 ? 'rgba(255,40,40,0.9)' : 'rgba(40,90,255,0.9)'; g.lineWidth = 5; g.beginPath(); g.arc(R, R, R - 2.5, 0, 7); g.stroke(); }
}

function drawBigMap(f) {
  const g = bigx, W = big.width = big.clientWidth, H = big.height = big.clientHeight;
  const S = Math.min(W, H) * 0.95, ox = (W - S) / 2, oy = (H - S) / 2, k = S / 1600;
  g.fillStyle = 'rgba(8,10,14,0.92)'; g.fillRect(0, 0, W, H);
  g.drawImage(mapCanvas, ox, oy, S, S);
  const X = (x) => ox + (x + 800) * k, Y = (z) => oy + (z + 800) * k;
  for (const b of missionBlips()) { g.fillStyle = b.color; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.arc(X(b.x), Y(b.z), b.small ? 5 : 9, 0, 7); g.fill(); g.stroke(); if (b.label) { g.fillStyle = '#000'; g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.fillText(b.label, X(b.x), Y(b.z) + 4); } }
  g.save(); g.translate(X(f.x), Y(f.z)); g.rotate(-(G.player.vehicle ? G.player.vehicle.heading : G.player.heading) + Math.PI);
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.fill(); g.stroke(); g.restore();
  g.fillStyle = '#fff'; g.font = 'bold 26px "PingFang SC",sans-serif'; g.textAlign = 'left'; g.fillText('海城地图', ox + 16, oy + 36);
  g.font = '14px "PingFang SC",sans-serif'; g.fillStyle = '#ccc'; g.fillText('按 M 关闭 · 黄色 M = 任务 · 红色 枪 = 枪械店 · 紫色 赛 = 街头赛车 · 蓝色 船 = 快艇码头 · 橙色 直 = 直升机坪 · 青色 改 = 改装店 · 绿色 车 = 你的车 · 白色箭头 = 你', ox + 16, oy + 60);
}
