// Tuning shops: drive into the bay, stop, and buy paint, engine and armour upgrades, neon underglow or a repair.
// The last car you tune becomes your own: it stays in the world, is saved with its position, and shows on the map.
import * as THREE from 'three';
import { G } from './state.js';
import { blocks, groundY, CURB, raycastWorld, collideCircle, RESERVED, ARENAS } from './world.js';
import { Vehicle, TYPES, recolor } from './vehicles.js';
import { sideSave } from './side.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const P = () => G.player;
const dist = (a, x, z) => Math.hypot(a.x - x, a.z - z);
const say = (who, t, d = 3) => G.subtitle?.(who, t, d);

const SITES = [[-595, 275, '徐汇改装厂'], [485, 165, '浦东车改坊'], [-375, -605, '虹口车行']];
const PAINTS = [
  [0xf4f4f2, '珍珠白'], [0x0c0d0f, '曜石黑'], [0xb5121b, '中国红'], [0x1b4f9c, '外滩蓝'], [0xc9a227, '香槟金'], [0x8fd400, '荧光绿'],
  [0xff6a13, '落日橙'], [0x6a2c91, '紫罗兰'], [0xe86aa6, '樱花粉'], [0x0f8b8d, '湖水青'], [0xa8adb4, '钛银'], [0x4a5a3a, '军绿'],
];
const GLOWS = [[0x29b6ff, '冰蓝'], [0xff2bd6, '霓虹粉'], [0x7cff4f, '荧光绿'], [0xff3030, '烈焰红'], [0xb36bff, '电光紫'], [0xffd23b, '金黄']];
const ENGINE = [null, { price: 2000, acc: 1.12, max: 1.06 }, { price: 4500, acc: 1.25, max: 1.12 }, { price: 8000, acc: 1.4, max: 1.18 }];
const ARMOR = [null, { price: 1500, mul: 0.75 }, { price: 3500, mul: 0.55 }, { price: 6000, mul: 0.4 }];
const GLOW_PRICE = 800, PAINT_PRICE = 300;

const GARAGES = [];
export const GARAGE_INFO = GARAGES;
let open = null, menu = 'main', left = null, cool = 0;
let mine = null; // the player's own car

// ---------------------------------------------------------------- tuning applied to a vehicle
const tuneOf = (v) => v.tune || (v.tune = { eng: 0, arm: 0, glow: null, color: null });
export function applyTune(v) {
  const t = tuneOf(v), base = TYPES[v.type], e = ENGINE[t.eng];
  v.t = e ? { ...base, accel: base.accel * e.acc, max: base.max * e.max } : base;
  v.dmgMul = ARMOR[t.arm]?.mul ?? 1;
  if (t.color != null) recolor(v, t.color);
  setGlow(v, t.glow);
}
const glowTex = (() => {
  let tex;
  return () => tex || (tex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 64, 4, 32, 64, 62); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 128); g.globalCompositeOperation = 'destination-in';
    const sq = g.createLinearGradient(0, 0, 64, 0); sq.addColorStop(0, 'rgba(0,0,0,0.6)'); sq.addColorStop(0.5, 'rgba(0,0,0,1)'); sq.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = sq; g.fillRect(0, 0, 64, 128);
    return new THREE.CanvasTexture(c);
  })());
})();
function setGlow(v, color) {
  const ex = v.model.extra;
  if (ex.glow) { v.mesh.remove(ex.glow); ex.glow = null; }
  if (color == null) return;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(v.t.W * 1.9, v.t.L * 1.45).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, map: glowTex(), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.position.y = 0.04; m.renderOrder = 2; v.mesh.add(m); ex.glow = m;
}

// ---------------------------------------------------------------- the player's own car
function saveCar() {
  const s = sideSave();
  if (!mine || mine.dead) { s.car = null; return; }
  const t = tuneOf(mine);
  s.car = { type: mine.type, color: t.color, eng: t.eng, arm: t.arm, glow: t.glow, x: +mine.pos.x.toFixed(1), z: +mine.pos.z.toFixed(1), h: +mine.heading.toFixed(3) };
}
function adopt(v) {
  if (mine === v) return;
  if (mine && !mine.dead) { mine.keep = false; mine.mine = false; } // only one at a time
  mine = v; v.keep = true; v.mine = true; v.parked = true;
  if (v.fleet) { v.fleet.v = null; v.fleet.wait = 20; v.fleet = null; } // a bike taken from the kerb stand is yours now
}
function spawnMine(c) {
  let { x, z, h } = c;
  const p = { x, z }; collideCircle(p, 2.2, 0.5);
  if (Math.hypot(p.x - x, p.z - z) > 0.05 && GARAGES[0]) { x = GARAGES[0].x; z = GARAGES[0].z; h = GARAGES[0].heading; } // its spot got built over: wait at the garage
  const v = new Vehicle(c.type, undefined, x, z, h);
  v.tune = { eng: c.eng || 0, arm: c.arm || 0, glow: c.glow ?? null, color: c.color ?? null };
  applyTune(v); adopt(v); v.sync();
}

// ---------------------------------------------------------------- placement
const wallDist = (x, z, nx, nz) => { const t = raycastWorld(new THREE.Vector3(x - nx * 0.3, CURB + 2, z - nz * 0.3), new THREE.Vector3(-nx, 0, -nz), 14); return t < 14 ? t + 0.3 : Infinity; };
function signTex(text) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#071018'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#2fd6ff'; g.lineWidth = 8; g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#dff8ff'; g.shadowColor = '#18c8ff'; g.shadowBlur = 18; g.font = 'bold 60px "PingFang SC","Microsoft YaHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('🔧 ' + text, 256, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function doorTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#8c949c'; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) { g.fillStyle = '#6d747b'; g.fillRect(0, y, 128, 2); g.fillStyle = '#a7aeb5'; g.fillRect(0, y + 2, 128, 1); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 3); return t;
}
const ringMat = new THREE.MeshBasicMaterial({ color: 0x2fd6ff, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
function place() {
  const kerb = (b, side, u) => {
    const [x0, z0, x1, z1, nx, nz] = [[b.x0, b.z0, b.x1, b.z0, 0, -1], [b.x0, b.z1, b.x1, b.z1, 0, 1], [b.x0, b.z0, b.x0, b.z1, -1, 0], [b.x1, b.z0, b.x1, b.z1, 1, 0]][side];
    return { x: x0 + (x1 - x0) * u, z: z0 + (z1 - z0) * u, nx, nz };
  };
  for (const [cx, cz, name] of SITES) {
    const near = [...blocks].filter((b) => !RESERVED.has(`${Math.round(b.cx)},${Math.round(b.cz)}`) && !ARENAS.includes(`${Math.round(b.cx)},${Math.round(b.cz)}`))
      .sort((p, q) => Math.hypot(p.cx - cx, p.cz - cz) - Math.hypot(q.cx - cx, q.cz - cz)).slice(0, 4);
    let spot = null;
    for (const b of near) for (let side = 0; side < 4 && !spot; side++) for (const u of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      const k = kerb(b, side, u), wd = wallDist(k.x, k.z, k.nx, k.nz);
      if (wd < 3.5 || wd > 12.5) continue;
      spot = { ...k, wd }; break;
    }
    if (!spot) continue;
    const { x, z, nx, nz, wd } = spot, yaw = Math.atan2(nx, nz), y = groundY(x - nx, z - nz);
    const wx = x - nx * wd, wz = z - nz * wd;
    // roller door and a lit sign on the wall, a drive-in bay on the kerb-side lane
    const door = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.6), new THREE.MeshStandardMaterial({ map: doorTex(), metalness: 0.5, roughness: 0.5 }));
    door.position.set(wx + nx * 0.06, y + 1.8, wz + nz * 0.06); door.rotation.y = yaw; G.scene.add(door);
    const smat = new THREE.MeshStandardMaterial({ map: signTex(name), emissive: 0xffffff, roughness: 0.5 });
    smat.emissiveMap = smat.map; smat.emissiveIntensity = 0.9; smat.userData.nightGlow = 1.6; smat.userData.dayGlow = 0.6;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), smat);
    sign.position.set(wx + nx * 0.08, y + 4.35, wz + nz * 0.08); sign.rotation.y = yaw; G.scene.add(sign);
    const bx = x + nx * 3.2, bz = z + nz * 3.2; // centre of the outer lane, 3.2 m off the kerb
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 2.4, 40, 1, true), ringMat);
    ring.position.set(bx, 1.2, bz); G.scene.add(ring);
    GARAGES.push({ name, x: bx, z: bz, heading: Math.atan2(nz, -nx), ring });
  }
}

// ---------------------------------------------------------------- menu
function items() {
  const v = P().vehicle, t = tuneOf(v), hp = v.maxHealth ?? 1000;
  if (menu === 'paint') return PAINTS.map(([c, n]) => ({ name: n, price: PAINT_PRICE, swatch: c, on: t.color === c, act: () => { t.color = c; } }));
  if (menu === 'glow') return [{ name: '关闭底灯', price: 0, on: t.glow == null, act: () => { t.glow = null; } }, ...GLOWS.map(([c, n]) => ({ name: n, price: t.glow == null ? GLOW_PRICE : 200, swatch: c, on: t.glow === c, act: () => { t.glow = c; } }))];
  const eng = ENGINE[t.eng + 1], arm = ARMOR[t.arm + 1], fix = Math.ceil(((hp - Math.max(0, v.health)) / hp) * 600 / 10) * 10;
  return [
    { name: '车身喷漆', desc: `${PAINTS.length} 种颜色`, price: PAINT_PRICE, sub: 'paint' },
    { name: `引擎升级${eng ? ` → ${t.eng + 1} 级` : ''}`, desc: eng ? `加速 +${Math.round((eng.acc - 1) * 100)}% · 极速 +${Math.round((eng.max - 1) * 100)}%` : '已满级', price: eng ? eng.price : 0, dis: !eng, act: () => { t.eng++; } },
    { name: `装甲强化${arm ? ` → ${t.arm + 1} 级` : ''}`, desc: arm ? `碰撞和枪击伤害 -${Math.round((1 - arm.mul) * 100)}%` : '已满级', price: arm ? arm.price : 0, dis: !arm, act: () => { t.arm++; } },
    { name: '霓虹底灯', desc: t.glow == null ? '夜里车底发光' : '换个颜色', price: t.glow == null ? GLOW_PRICE : 200, sub: 'glow' },
    { name: '维修', desc: fix ? `车况 ${Math.round(Math.max(0, v.health) / hp * 100)}% → 100%` : '车况完好', price: fix, dis: !fix, act: () => { v.health = hp; } },
  ];
}
function render() {
  if (!open) return;
  const v = P().vehicle, t = tuneOf(v), list = items();
  const head = menu === 'main' ? `${v.t.name} · 引擎 ${t.eng} 级 · 装甲 ${t.arm} 级${v.mine ? ' · 你的车' : ''}` : menu === 'paint' ? '选择车身颜色' : '选择底灯颜色';
  $('shop').classList.add('garage');
  $('shop').innerHTML = `<div class="sh-t">${open.name}<span>¥${G.money.toLocaleString()}</span></div><div class="sh-h">${head}</div>` + list.map((it, i) => {
    const off = it.dis || (!it.sub && G.money < it.price) || it.on;
    const sw = it.swatch != null ? `<s style="background:#${it.swatch.toString(16).padStart(6, '0')}"></s>` : '';
    return `<div class="sh-i${off ? ' off' : ''}" data-i="${i}"><kbd>${i < 9 ? i + 1 : i === 9 ? 0 : '-='[i - 10]}</kbd><b>${sw}${it.name}${it.on ? '<em>当前</em>' : ''}</b><small>${it.desc || ''}</small><i>${it.sub ? '›' : it.price ? '¥' + it.price : '免费'}</i></div>`;
  }).join('') + `<div class="sh-f">${menu === 'main' ? '数字键选择 · <kbd>F</kbd> 离开' : '数字键选择 · <kbd>Esc</kbd> 返回'}</div>`;
  for (const el of $('shop').querySelectorAll('.sh-i')) el.onclick = () => pick(+el.dataset.i);
  $('shop').querySelector('.sh-f').onclick = () => (menu === 'main' ? close() : ((menu = 'main'), render()));
}
function pick(i) {
  const it = items()[i]; if (!it || !open) return;
  if (it.sub) { menu = it.sub; render(); return; }
  if (it.dis || it.on) { sfx('empty'); return; }
  if (G.money < it.price) { sfx('empty'); G.toast?.('钱不够'); return; }
  const v = P().vehicle;
  G.money -= it.price; it.act(); applyTune(v);
  if (v.kind !== 'heli' && v.kind !== 'boat') adopt(v);
  sfx('cash'); G.toast?.(`${it.name}${it.price ? ` -¥${it.price}` : ''}`);
  saveCar(); G.save?.(); render();
}
function openGarage(g) {
  open = g; menu = 'main'; G.shopOpen = true; g.ring.visible = false;
  const v = P().vehicle; v.vel.set(0, 0, 0); v.speedF = 0;
  $('shop').style.display = 'block'; render();
  say(g.name, v.mine ? '又来啦？想再改点啥？' : '车不错嘛，想怎么改？', 3);
}
export function closeGarage() {
  if (!open) return;
  open.ring.visible = true; left = open; open = null; G.shopOpen = false;
  $('shop').style.display = 'none'; $('shop').classList.remove('garage');
}
export function garageKey(code) {
  if (!open) return false;
  if (code === 'Escape' && menu !== 'main') { menu = 'main'; render(); return true; }
  if (code === 'KeyF' || code === 'Escape' || code === 'Enter') { closeGarage(); return true; }
  const m = /^Digit(\d)$/.exec(code); if (m) { pick(m[1] === '0' ? 9 : +m[1] - 1); return true; }
  if (code === 'Minus') { pick(10); return true; }
  if (code === 'Equal') { pick(11); return true; }
  return false;
}

// ---------------------------------------------------------------- lifecycle
export function initGarage() {
  place();
  const c = sideSave().car;
  if (c && TYPES[c.type]) spawnMine(c);
}
export function resetGarage() { closeGarage(); if (mine) { mine.keep = false; mine.mine = false; mine = null; } }
let saveT = 0;
export function updateGarage(dt) {
  const p = P(), v = p.vehicle;
  if (mine && (mine.dead || !G.vehicles.includes(mine))) { if (mine.dead) G.toast?.('你的爱车被毁了'); mine.mine = false; mine.keep = false; mine = null; saveCar(); }
  if ((saveT -= dt) <= 0) { saveT = 2; if (mine) saveCar(); }
  for (const g of GARAGES) g.ring.material.opacity = 0.22 + Math.sin(G.time * 3) * 0.07;
  cool -= dt;
  if (open) {
    if (!v || v.dead || dist(v.pos, open.x, open.z) > 6) { closeGarage(); return; }
    v.vel.multiplyScalar(0.8); // hold the car still while the menu is up
    return;
  }
  if (left && (!v || dist(v.pos, left.x, left.z) > 6)) left = null; // drive out of the bay before it opens again
  if (!v || v.dead || cool > 0 || G.mission || v.kind === 'heli' || v.kind === 'boat') return;
  for (const g of GARAGES) {
    if (g === left || dist(v.pos, g.x, g.z) > 3.4 || v.speed > 2) continue;
    if (G.wanted > 0) { if (!g.warned) { g.warned = true; say(g.name, '警察在追你？别把麻烦带进我店里！', 3); } continue; }
    g.warned = false; openGarage(g); cool = 1; return;
  }
}
export function garagePrompt() {
  const v = P().vehicle;
  if (!v || open || G.mission || v.kind === 'heli' || v.kind === 'boat') return '';
  const g = GARAGES.find((q) => dist(v.pos, q.x, q.z) < 16);
  return g ? `开进蓝圈停稳，进入<b>${g.name}</b>改装` : '';
}
export function garageBlips() {
  const out = GARAGES.map((g) => ({ x: g.x, z: g.z, color: '#2fd6ff', label: '改' }));
  if (mine && mine !== P().vehicle) out.push({ x: mine.pos.x, z: mine.pos.z, color: '#39d353', label: '车' });
  return out;
}
