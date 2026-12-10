// Side content, outside the story missions: taxi fares, street races, collectible postcards, gun shops.
// Taxi and races only run while no story mission is active; postcards and shops are always there.
import * as THREE from 'three';
import { G, clamp } from './state.js';
import { blocks, groundY, CURB, collideCircle, raycastWorld, areaName, RESERVED, ARENAS, BRIDGES, addBox } from './world.js';
import { Vehicle, steerTo } from './vehicles.js';
import { Ped, WEAPONS } from './actors.js';
import { sfx } from './audio.js';

let s = 90517;
const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const $ = (id) => document.getElementById(id);
const P = () => G.player;
const PP = () => (P().vehicle ? P().vehicle.pos : P().pos);
const dist = (a, x, z) => Math.hypot(a.x - x, a.z - z);
const say = (who, t, d = 3.5) => G.subtitle?.(who, t, d);
const blip = (x, z, color, label, small) => ({ x, z, color, label, small });
function freeSpot(x, z, r) { const p = { x, z }; collideCircle(p, r, 0.5); return Math.abs(p.x - x) < 0.01 && Math.abs(p.z - z) < 0.01; }

const ringMats = {};
function ring(x, z, r, color, opacity = 0.4) {
  const k = color + ':' + opacity;
  const mat = ringMats[k] || (ringMats[k] = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 3, 32, 1, true), mat);
  m.position.set(x, groundY(x, z) + 1.5, z); G.scene.add(m); return m;
}
const unring = (m) => m && G.scene.remove(m);

// a sidewalk point on one side of a block: side 0..3 = north/south/west/east edge, u = 0..1 along it, inset = metres in from the kerb
function kerbSpot(b, side, u, inset) {
  const [x0, z0, x1, z1, nx, nz] = [[b.x0, b.z0, b.x1, b.z0, 0, -1], [b.x0, b.z1, b.x1, b.z1, 0, 1], [b.x0, b.z0, b.x0, b.z1, -1, 0], [b.x1, b.z0, b.x1, b.z1, 1, 0]][side];
  return { x: x0 + (x1 - x0) * u - nx * inset, z: z0 + (z1 - z0) * u - nz * inset, nx, nz };
}
// rough driving distance: across the river you have to go round by a bridge
function roadDist(ax, az, bx, bz) {
  if (Math.sign(ax) === Math.sign(bx)) return Math.abs(ax - bx) + Math.abs(az - bz);
  const bz0 = BRIDGES.reduce((m, z) => (Math.abs(az - z) + Math.abs(bz - z) < Math.abs(az - m) + Math.abs(bz - m) ? z : m));
  return Math.abs(ax - bx) + Math.abs(az - bz0) + Math.abs(bz - bz0);
}

// ================================================================ save data
const fresh = () => ({ cards: [], fares: 0, earned: 0, best: {}, wins: 0 });
export function sideSave() { return G.sideSave || (G.sideSave = fresh()); }

// ================================================================ collectibles: 24 postcards hidden around the city
const CARDS = [];
let cardMat, beamMat;
function cardTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 90; const g = c.getContext('2d');
  g.fillStyle = '#f6e7c1'; g.fillRect(0, 0, 128, 90);
  g.strokeStyle = '#c0392b'; g.lineWidth = 6; g.strokeRect(5, 5, 118, 80);
  g.fillStyle = '#2a6f97'; g.fillRect(14, 14, 62, 44);
  g.fillStyle = '#f3b33d'; g.beginPath(); g.arc(60, 26, 7, 0, 7); g.fill();
  g.fillStyle = '#1d3a2a'; g.fillRect(20, 40, 8, 18); g.fillRect(32, 30, 8, 28); g.fillRect(44, 36, 10, 22); g.fillRect(58, 44, 12, 14);
  g.fillStyle = '#c0392b'; g.fillRect(90, 14, 24, 28);
  g.fillStyle = '#333'; g.font = 'bold 15px "PingFang SC",sans-serif'; g.fillText('海城', 82, 72);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function placeCards() {
  const order = blocks.map((b, i) => [rnd(), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => blocks[i]);
  const spots = [];
  for (const b of order) {
    if (spots.length >= 24) break;
    const bk = `${Math.round(b.cx)},${Math.round(b.cz)}`;
    if (ARENAS.includes(bk)) continue;
    if (spots.filter((q) => Math.sign(q.x) === Math.sign(b.cx)).length >= 12) continue; // 12 on each bank of the river
    for (let t = 0; t < 8; t++) {
      // parks: anywhere inside; streets: tucked against the building line or in a corner
      const p = b.dist === 'park' || b.dist === 'square'
        ? { x: b.x0 + 8 + rnd() * (b.w - 16), z: b.z0 + 8 + rnd() * (b.d - 16) }
        : kerbSpot(b, (rnd() * 4) | 0, 0.08 + rnd() * 0.84, 3.2 + rnd() * 1.4);
      if (!freeSpot(p.x, p.z, 0.7)) continue;
      if (spots.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 120)) break;
      spots.push({ x: p.x, z: p.z }); break;
    }
  }
  const geo = new THREE.BoxGeometry(0.46, 0.32, 0.02), beam = new THREE.CylinderGeometry(0.18, 0.18, 9, 8, 1, true).translate(0, 4.5, 0);
  cardMat = new THREE.MeshStandardMaterial({ map: cardTexture(), emissive: 0xffd88a, emissiveIntensity: 0.35, roughness: 0.6 });
  beamMat = new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending });
  spots.forEach((p, i) => {
    const y = groundY(p.x, p.z), m = new THREE.Mesh(geo, cardMat), bm = new THREE.Mesh(beam, beamMat);
    m.position.set(p.x, y + 1.1, p.z); bm.position.set(p.x, y, p.z);
    G.scene.add(m, bm);
    CARDS.push({ i, x: p.x, z: p.z, m, bm, area: areaName(p.x, p.z) });
  });
}
function updateCards(dt) {
  const f = PP(), got = sideSave().cards;
  for (const c of CARDS) {
    if (got.includes(c.i)) { c.m.visible = c.bm.visible = false; continue; }
    const d = dist(f, c.x, c.z);
    c.m.visible = c.bm.visible = d < 160;
    if (d > 160) continue;
    c.m.rotation.y += dt * 2; c.m.position.y = groundY(c.x, c.z) + 1.1 + Math.sin(G.time * 2.5 + c.i) * 0.12;
    if (d < (P().vehicle ? 3.2 : 1.6) && !P().dead) {
      got.push(c.i); sfx('cash'); G.money += 100;
      if (got.length >= CARDS.length) { G.money += 10000; sfx('mission'); G.banner?.('明信片全收集！', `海城 ${CARDS.length} 处风景 · 奖励 ¥10,000`, '#ffd23b'); }
      else G.toast?.(`明信片 ${got.length}/${CARDS.length} · ${c.area} · +¥100`);
      G.save?.();
    }
  }
}

// ================================================================ gun shops
const SHOP_BLOCKS = [[-265, -495, '虹口枪械行'], [485, -275, '浦东猎具行'], [-595, 385, '徐汇枪械行']];
const SHOPS = [];
export const STOCK = [
  { k: 'pistol', name: '手枪', price: 400, desc: '含 36 发子弹' },
  { k: 'smg', name: '冲锋枪', price: 1200, desc: '含 90 发子弹' },
  { k: 'shotgun', name: '霰弹枪', price: 1500, desc: '含 18 发子弹' },
  { k: 'rifle', name: '步枪', price: 3000, desc: '含 90 发子弹' },
  { k: 'sniper', name: '狙击枪', price: 6000, desc: '含 15 发子弹 · 右键开镜 · 滚轮调倍率' },
  { k: 'ammo', name: '补满弹药', price: 0, desc: '已有武器各 +3 弹匣' },
  { k: 'armor', name: '防弹衣', price: 500, desc: '护甲 100' },
  { k: 'health', name: '急救包', price: 150, desc: '生命 100' },
];
const ammoPrice = () => P().inv.filter((w) => w !== 'fist').reduce((s, w) => s + (WEAPONS[w].ammoPrice ?? { pistol: 60, smg: 150, shotgun: 120, rifle: 240, sniper: 300 }[w] ?? 0), 0);
const wallDist = (x, z, nx, nz) => { const t = raycastWorld(new THREE.Vector3(x - nx * 0.3, CURB + 2, z - nz * 0.3), new THREE.Vector3(-nx, 0, -nz), 14); return t < 14 ? t + 0.3 : Infinity; };
function signTexture(text) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#140808'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#ff3b3b'; g.lineWidth = 8; g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#ffdddd'; g.shadowColor = '#ff2020'; g.shadowBlur = 18; g.font = 'bold 64px "PingFang SC","Microsoft YaHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function placeShops() {
  for (const [cx, cz, name] of SHOP_BLOCKS) {
    // the nearest block with a shopfront 4.5–12.5 m back from the kerb (try the three closest blocks)
    const near3 = [...blocks].sort((p, q) => Math.hypot(p.cx - cx, p.cz - cz) - Math.hypot(q.cx - cx, q.cz - cz)).slice(0, 3);
    let spot = null;
    for (const b of near3) for (let side = 0; side < 4 && !spot; side++) for (const u of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      if (spot) break;
      const k = kerbSpot(b, side, u, 0), wd = wallDist(k.x, k.z, k.nx, k.nz);
      if (wd < 4.5 || wd > 12.5) continue;
      const wx = k.x - k.nx * wd, wz = k.z - k.nz * wd, rx = wx + k.nx * 2.4, rz = wz + k.nz * 2.4;
      if (!freeSpot(rx, rz, 1)) continue;
      spot = { wx, wz, rx, rz, nx: k.nx, nz: k.nz }; break;
    }
    if (!spot) continue;
    const y = groundY(spot.rx, spot.rz), yaw = Math.atan2(spot.nx, spot.nz);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), new THREE.MeshStandardMaterial({ map: signTexture(name), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0.0, roughness: 0.5 }));
    sign.material.emissiveMap = sign.material.map; sign.material.emissiveIntensity = 0.9; sign.material.userData.nightGlow = 1.6; sign.material.userData.dayGlow = 0.6;
    sign.position.set(spot.wx + spot.nx * 0.08, y + 3.9, spot.wz + spot.nz * 0.08); sign.rotation.y = yaw; G.scene.add(sign);
    // a counter in front of the door
    const counter = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1, 0.6), new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.7 }));
    const cx0 = spot.wx + spot.nx * 0.9, cz0 = spot.wz + spot.nz * 0.9;
    counter.position.set(cx0, y + 0.5, cz0); counter.rotation.y = yaw; counter.castShadow = true; G.scene.add(counter);
    const c = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw)), hx = 1.1 * c + 0.3 * sn, hz = 1.1 * sn + 0.3 * c;
    addBox(cx0 - hx, cx0 + hx, cz0 - hz, cz0 + hz, y + 1);
    const keeper = new Ped({ x: spot.wx + spot.nx * 0.35, z: spot.wz + spot.nz * 0.35, look: { top: 0x3b4a3a, bottom: 0x222222, jacket: 0x4a3b28, cap: 0x2a2a2a, female: false }, role: 'mission', weapon: 'shotgun', health: 100 });
    keeper.keep = true; keeper.god = true; keeper.heading = yaw; keeper.mood = 'idle';
    keeper.think = function (dt) { this.vel.set(0, 0, 0); this.heading = yaw; this.physics(dt); };
    G.peds.push(keeper);
    const r = ring(spot.rx, spot.rz, 1.3, 0xff4a4a, 0.3);
    SHOPS.push({ name, x: spot.rx, z: spot.rz, ring: r, keeper });
  }
}
const SHOP_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];
let shopAt = null, leftShop = null;
function openShop(sh) {
  shopAt = sh; G.shopOpen = true; sh.ring.visible = false;
  $('shop').style.display = 'block'; renderShop();
  say(sh.name, G.wanted > 0 ? '外面全是警察，你先把尾巴甩掉再来！' : '要什么随便挑，现金交易。', 3);
}
export function closeShop() { if (!shopAt) return; shopAt.ring.visible = true; leftShop = shopAt; shopAt = null; G.shopOpen = false; $('shop').style.display = 'none'; }
function renderShop() {
  const inv = P().inv;
  $('shop').innerHTML = `<div class="sh-t">${shopAt.name}<span>¥${G.money.toLocaleString()}</span></div>` + STOCK.map((it, i) => {
    const price = it.k === 'ammo' ? ammoPrice() : it.price;
    const owned = WEAPONS[it.k] && inv.includes(it.k);
    const dis = (it.k === 'ammo' && !price) || G.money < price || (it.k === 'health' && P().health >= 100) || (it.k === 'armor' && P().armor >= 100);
    return `<div class="sh-i${dis ? ' off' : ''}" data-i="${i}"><kbd>${'1234567890-='[i] ?? ''}</kbd><b>${it.name}${owned ? '<em>已拥有 · 买弹药</em>' : ''}</b><small>${it.k === 'ammo' && !price ? '没有可补的武器' : it.desc}</small><i>¥${price}</i></div>`;
  }).join('') + '<div class="sh-f">数字键购买 · <kbd>F</kbd> 离开</div>';
  for (const el of $('shop').querySelectorAll('.sh-i')) el.onclick = () => buy(+el.dataset.i);
}
function buy(i) {
  const it = STOCK[i]; if (!it || !shopAt) return;
  if (G.wanted > 0) { say(shopAt.name, '有警察盯着，不卖！', 2.5); sfx('empty'); return; }
  const price = it.k === 'ammo' ? ammoPrice() : it.price;
  if (G.money < price || (it.k === 'ammo' && !price)) { sfx('empty'); G.toast?.('钱不够'); return; }
  const p = P();
  if (it.k === 'health') { if (p.health >= 100) return sfx('empty'); p.health = 100; }
  else if (it.k === 'armor') { if (p.armor >= 100) return sfx('empty'); p.armor = 100; }
  else if (it.k === 'ammo') { for (const w of p.inv) if (w !== 'fist') p.give(w, WEAPONS[w].mag * 3); }
  else { const had = p.inv.includes(it.k); p.give(it.k, WEAPONS[it.k].mag * 3); if (!had) p.setWeapon(it.k); }
  G.money -= price; sfx('cash'); G.toast?.(`购买 ${it.name} -¥${price}`); renderShop(); G.save?.();
}
export function shopKey(code) {
  if (!shopAt) return false;
  if (code === 'KeyF' || code === 'Escape' || code === 'Enter') { closeShop(); return true; }
  const k = SHOP_KEYS.indexOf(code); if (k >= 0) { buy(k); return true; }
  return false;
}
let shopCool = 0;
function updateShops(dt) {
  shopCool -= dt;
  const p = P();
  if (shopAt) { if (p.vehicle || p.dead || dist(p.pos, shopAt.x, shopAt.z) > 2.6) closeShop(); return; }
  if (leftShop && (p.vehicle || dist(p.pos, leftShop.x, leftShop.z) > 2.2)) leftShop = null; // walk out of the ring before it opens again
  if (p.vehicle || p.dead || shopCool > 0) return;
  for (const sh of SHOPS) if (sh !== leftShop && dist(p.pos, sh.x, sh.z) < 1.3) { openShop(sh); shopCool = 1; return; }
}

// ================================================================ taxi fares
const DEST_LINES = ['师傅，去{a}，麻烦快一点。', '到{a}，我赶时间！', '去{a}，开稳点啊。', '师傅，{a}，谢谢。', '去{a}，打表就行。'];
const T = { on: false, fare: null, wait: 0 };
function fareSpot(near, rMin, rMax) {
  for (let t = 0; t < 60; t++) {
    const b = blocks[(rnd() * blocks.length) | 0];
    if (b.dist === 'park' || b.dist === 'square' || ARENAS.includes(`${Math.round(b.cx)},${Math.round(b.cz)}`)) continue;
    const k = kerbSpot(b, (rnd() * 4) | 0, 0.15 + rnd() * 0.7, 1.2), d = dist(near, k.x, k.z);
    if (d < rMin || d > rMax || !freeSpot(k.x, k.z, 0.5)) continue;
    return k;
  }
  return null;
}
function taxiStart() {
  T.on = true; T.fare = null; T.wait = 1;
  sfx('checkpoint'); G.toast?.('开始载客 · 再按 G 收工'); G.objective?.('开着出租车去接<b>乘客</b>（地图蓝点）');
}
function taxiStop(why) {
  if (T.fare) dropFare(false);
  T.on = false; T.fare = null; G.timer = null; G.objective?.('');
  if (why) G.toast?.(why);
}
function dropFare(arrived) {
  const f = T.fare; if (!f) return;
  unring(f.mark); unring(f.dest);
  const p = f.ped;
  if (p && !p.dead) {
    p.vehicle = null; p.hidden = false; delete p.think; p.keep = false; p.mood = 'walk'; p.wp = null; p.block = null; p.ci = undefined;
    if (f.inCar) { const v = f.car, side = new THREE.Vector3(Math.cos(v.heading), 0, -Math.sin(v.heading)); p.pos.copy(v.pos).addScaledVector(side, v.t.W / 2 + 0.8); p.pos.y = groundY(p.pos.x, p.pos.z); }
    if (!arrived && f.inCar) p.say?.('我自己走！');
  }
  T.fare = null;
}
function newFare() {
  if (G.wanted >= 2) { T.wait = 3; G.objective?.('先<b>甩掉警察</b>，乘客不敢上车'); return; }
  const k = fareSpot(PP(), 70, 240); if (!k) { T.wait = 2; return; }
  const ped = new Ped({ x: k.x, z: k.z, look: { skirt: rnd() < 0.3 }, role: 'civ', weapon: 'fist', health: 60 });
  ped.keep = true; ped.heading = Math.atan2(k.nx, k.nz); G.peds.push(ped);
  const f = { ped, x: k.x, z: k.z, inCar: false, walkT: 0, car: null, mark: ring(k.x, k.z, 1.2, 0x3ba7ff, 0.35) };
  ped.think = function (dt) {
    if (this.dead) { this.deadT += dt; this.deadSlide(dt); return; }
    if (f.inCar) { this.pos.copy(f.car.pos); return; }
    const v = P().vehicle;
    if (f.boarding && v) {
      // walk to the rear door on whichever side of the car is nearer
      const rx = Math.cos(v.heading), rz = -Math.sin(v.heading), sd = (this.pos.x - v.pos.x) * rx + (this.pos.z - v.pos.z) * rz >= 0 ? 1 : -1;
      const tx = v.pos.x + rx * sd * (v.t.W / 2 + 0.45) - Math.sin(v.heading) * 0.5, tz = v.pos.z + rz * sd * (v.t.W / 2 + 0.45) - Math.cos(v.heading) * 0.5;
      const dx = tx - this.pos.x, dz = tz - this.pos.z, d = Math.hypot(dx, dz) || 1;
      if (d > 0.6 && (f.walkT += dt) < 7) { this.move(dx / d, dz / d, 2.6, dt); this.heading = Math.atan2(dx, dz); }
      else { f.inCar = true; f.car = v; this.vehicle = v; this.hidden = true; sfx('door'); }
    } else this.move(0, 0, 0, dt);
    this.physics(dt);
  };
  const base = ped.onDamage;
  ped.onDamage = (n, from) => { base(n, from); if (T.fare === f && !f.inCar) { T.fare = null; unring(f.mark); delete ped.think; ped.keep = false; G.toast?.('乘客被吓跑了'); T.wait = 4; } };
  T.fare = f;
  G.objective?.('去接<b>乘客</b>（地图蓝点）');
}
function chooseDest(f) {
  const from = { x: f.x, z: f.z };
  const k = fareSpot(from, 280, 900) || fareSpot(from, 150, 1200);
  f.dx = k.x + k.nx * 4; f.dz = k.z + k.nz * 4; f.road = roadDist(f.x, f.z, k.x, k.z);
  f.limit = Math.round(f.road / 11 + 25); f.left = f.limit; f.health0 = f.car.health;
  f.dest = ring(f.dx, f.dz, 4, 0xffd23b, 0.35);
  const a = areaName(k.x, k.z);
  say('乘客', DEST_LINES[(rnd() * DEST_LINES.length) | 0].replace('{a}', a), 3.5);
  G.objective?.(`送乘客到<b>${a}</b>`);
}
function updateTaxi(dt) {
  const p = P(), v = p.vehicle;
  if (!T.on) return;
  if (G.mission) return taxiStop();
  if (!v || v.type !== 'taxi') return taxiStop(T.fare?.inCar ? '乘客下车走了' : '收工了');
  if (v.dead) return taxiStop('车毁了，乘客跑了');
  const f = T.fare;
  if (!f) { if ((T.wait -= dt) <= 0) newFare(); return; }
  if (!f.inCar) {
    if (f.ped.dead) { T.fare = null; unring(f.mark); T.wait = 3; return; }
    if (dist(v.pos, f.x, f.z) < 11 && v.speed < 3 && !f.boarding) { f.boarding = true; G.objective?.('等乘客<b>上车</b>'); }
    if (f.boarding && dist(v.pos, f.x, f.z) > 16) { f.boarding = false; f.walkT = 0; G.objective?.('去接<b>乘客</b>（地图蓝点）'); }
    return;
  }
  if (f.dx === undefined) { unring(f.mark); f.mark = null; chooseDest(f); } // just got in (boarding happens in the ped's think)
  f.left -= dt; G.timer = Math.max(0, f.left);
  if (G.wanted >= 2) { taxiStop(); say('乘客', '你被警察追着？！停车，我要下去！', 3); T.on = true; T.wait = 8; G.objective?.('先甩掉警察，再去接下一位乘客'); return; }
  if (f.left <= 0) { G.timer = null; say('乘客', '太慢了！我不坐了。', 2.5); sfx('fail'); dropFare(false); T.wait = 4; G.objective?.('去接下一位<b>乘客</b>'); return; }
  if (dist(v.pos, f.dx, f.dz) < 8 && v.speed < 3) {
    const dmg = Math.max(0, f.health0 - v.health), quick = f.left / f.limit;
    const fare = Math.round(25 + f.road * 0.12), tip = dmg > 150 ? 0 : Math.round(fare * clamp(quick, 0, 0.6));
    G.money += fare + tip; const sv = sideSave(); sv.fares++; sv.earned += fare + tip;
    sfx('cash'); G.timer = null;
    G.toast?.(`车费 ¥${fare}${tip ? ` · 小费 ¥${tip}` : dmg > 150 ? ' · 车开太猛，没有小费' : ''}  （已载 ${sv.fares} 位）`);
    say('乘客', dmg > 150 ? '你这是开车还是撞车？' : quick > 0.4 ? '这么快！师傅技术真好。' : '谢谢师傅。', 2.5);
    if (sv.fares % 10 === 0) { G.money += 1000; G.banner?.('金牌司机', `累计载客 ${sv.fares} 位 · 奖金 ¥1000`, '#ffd23b'); }
    dropFare(true); T.wait = 2.5; G.objective?.('去接下一位<b>乘客</b>'); G.save?.();
  }
}

// ================================================================ street races
const RACES = [
  { id: 'bund', name: '外滩夜赛', prize: [2000, 800, 300], route: [[-210, -440], [-100, -440], [-100, -220], [-100, 0], [-210, 0], [-320, 0], [-320, -220], [-320, -440]] },
  { id: 'bridge', name: '跨江大桥赛', prize: [3000, 1200, 500], route: [[-320, -550], [-210, -550], [-100, -550], [100, -550], [210, -550], [320, -550], [320, -330], [320, -110], [210, -110], [100, -110], [100, -330], [100, -550], [-100, -550], [-210, -550]] },
  { id: 'century', name: '世纪大道赛', prize: [2500, 1000, 400], route: [[430, 0], [540, 0], [650, 0], [650, 220], [650, 440], [540, 440], [430, 440], [430, 220]] },
];
const RIVAL_COLS = [0xd8262e, 0x1d5fd6, 0x29a35a, 0xf2c230, 0x8a3ac7];
let race = null, raceMarks = [];
function placeRaces() { raceMarks = RACES.map((r) => ring(r.route[0][0], r.route[0][1], 7, 0xc77dff, 0.3)); }
function raceProgress(ci, pos, cps) {
  if (ci >= cps.length) return cps.length + 1;
  const [x, z] = cps[ci], prev = ci ? cps[ci - 1] : cps[cps.length - 1];
  const seg = Math.hypot(x - prev[0], z - prev[1]) || 1;
  return ci + 1 - clamp(Math.hypot(pos.x - x, pos.z - z) / seg, 0, 1);
}
function startRace(r) {
  const v = P().vehicle;
  const cps = [...r.route.slice(1), r.route[0]];
  const [sx, sz] = r.route[0], [nx, nz] = r.route[1], l = Math.hypot(nx - sx, nz - sz), dx = (nx - sx) / l, dz = (nz - sz) / l;
  const head = Math.atan2(dx, dz), lx = dz, lz = -dx;
  // unit direction of each leg (into checkpoint i) and the turn angle at each checkpoint
  const segs = cps.map((c, i) => { const p = i ? cps[i - 1] : r.route[0], ex = c[0] - p[0], ez = c[1] - p[1], el = Math.hypot(ex, ez) || 1; return { dx: ex / el, dz: ez / el }; });
  const turns = cps.map((c, i) => (i + 1 < cps.length ? Math.acos(clamp(segs[i].dx * segs[i + 1].dx + segs[i].dz * segs[i + 1].dz, -1, 1)) : 0));
  // clear traffic off the grid
  for (const o of [...G.vehicles]) if (o !== v && !o.keep && !o.parked && Math.hypot(o.pos.x - sx, o.pos.z - sz) < 45) o.remove();
  const grid = [[1, -3.2], [1, 3.2], [2, -3.2], [2, 3.2]];
  const at = (i) => ({ x: sx - dx * (8 + grid[i][0] * 8) + lx * grid[i][1], z: sz - dz * (8 + grid[i][0] * 8) + lz * grid[i][1] });
  const pp = at(3); v.pos.set(pp.x, groundY(pp.x, pp.z), pp.z); v.vel.set(0, 0, 0); v.heading = head; v.steer = 0; P().yaw = head;
  const rivals = [];
  for (let i = 0; i < 3; i++) {
    const q = at(i), rv = new Vehicle(v.type === 'super' ? 'super' : ['sports', 'police'].includes(v.type) || (v.tune?.eng ?? 0) >= 2 ? 'sports' : 'sedan', RIVAL_COLS[i], q.x, q.z, head); // the field matches your car
    rv.keep = true; rv.locked = true; rv.mode = 'mission'; rv.ai = {}; rv.ci = 0; rv.skill = 0.72 + i * 0.05 - (rv.type === 'sports' ? 0.06 : rv.type === 'super' ? 0.09 : 0); rv.racer = true; rv.lane = 2 + i * 2.3;
    rv.vTop = (rv.t.accel - 0.3) / (rv.t.accel / rv.t.max + 0.08); // flat-out speed, where engine force meets drag in vehicles.js drive()
    const d = new Ped({ x: q.x, z: q.z, look: { top: 0x222222, bottom: 0x111111, female: false }, role: 'civ' }); d.vehicle = rv; d.mesh.visible = false; rv.driver = d; d.keep = true;
    // race cars are built tough: knocks from traffic shouldn't knock a rival out of the race
    const dmg0 = rv.damage.bind(rv); rv.damage = (n, src) => dmg0(src === 'crash' ? n * 0.25 : n, src);
    rv.missionAI = (c, dt2) => {
      if (!race || race.count > 0) return;
      if (c.ci >= cps.length) { c.drive({ throttle: 0, steer: 0, brake: true }, dt2); return; }
      const ai = c.ai;
      // blocked (pushing into something without getting closer): back up and swing the nose away
      if (ai.backT > 0) { ai.backT -= dt2; c.drive({ throttle: -1, steer: ai.backSteer, brake: false }, dt2); return; }
      // aim for this rival's lane through the corner: offset right of both the incoming and the outgoing leg
      const nin = segs[c.ci], nout = segs[c.ci + 1] || nin;
      const lane = c.lane;
      // the corner of the two offset lines: lane * (n_in + n_out) / (1 + cos turn); on a straight this is just lane * n
      const no = c.ci + 1 < cps.length ? nout : nin, k = lane / (1 + nin.dx * no.dx + nin.dz * no.dz);
      const tx = cps[c.ci][0] - (nin.dz + no.dz) * k, tz = cps[c.ci][1] + (nin.dx + no.dx) * k;
      const dd = steerTo(c, tx, tz, dt2, c.skill); // part throttle: rivals pull away a little slower than a player flooring it
      ai.prog = (ai.prog ?? dd) ; ai.blockT = (ai.blockT || 0) + dt2;
      if (ai.blockT > 1.2) { if (ai.prog - dd < 4 && c.speed < 6) { ai.backT = 1.1; ai.backSteer = Math.random() < 0.5 ? 1 : -1; } ai.prog = dd; ai.blockT = 0; }
      // top speed from skill, nudged by how far ahead/behind the player is (rubber band)
      const gap = race.pprog - raceProgress(c.ci, c.pos, cps);
      // (mostly helps a trailing player: rivals ahead ease off up to 10%, rivals behind push only 5% harder)
      let cap = c.vTop * clamp(c.skill + clamp(gap * 0.03, -0.1, 0.05), 0.55, 0.92);
      // brake for the corner at this checkpoint: corner speed from the turn angle, braking at ~18 m/s²
      const vc = 10 + (1 - turns[c.ci] / Math.PI) * 22;
      if (c.speed > vc && dd < (c.speed ** 2 - vc ** 2) / 36 + 10) cap = Math.min(cap, Math.max(vc, c.speed - 18 * dt2));
      if (c.speed > cap) c.vel.multiplyScalar(cap / c.speed);
      if (dd < 7) { c.ci++; ai.prog = undefined; if (c.ci >= cps.length) race.finished.push(c); }
    };
    rv.sync(); rivals.push(rv);
  }
  race = { r, cps, ci: 0, rivals, finished: [], count: 3.5, beep: 4, t: 0, pprog: 0, out: 0, hold: { x: v.pos.x, z: v.pos.z, h: head }, mark: null };
  raceMarks.forEach((m) => (m.visible = false));
  G.banner?.(r.name, '街头赛车 · 1 圈', '#c77dff');
  G.objective?.('准备……');
}
function endRace(place, why) {
  if (!race) return;
  unring(race.mark); unring(race.mark2);
  for (const rv of race.rivals) { rv.keep = false; rv.locked = false; rv.mode = 'free'; rv.missionAI = null; rv.racer = false; if (rv.driver) rv.driver.keep = false; }
  const r = race.r, t = race.t; race = null; G.timer = null; G.objective?.('');
  raceMarks.forEach((m) => (m.visible = true));
  if (!place) { sfx('fail'); G.banner?.('比赛失败', why, '#ff4040'); return; }
  const prize = r.prize[place - 1] || 0, sv = sideSave(), prev = sv.best[r.id];
  if (place === 1) sv.wins++;
  const rec = !prev || t < prev; if (rec) sv.best[r.id] = Math.round(t * 10) / 10;
  G.money += prize; sfx(place === 1 ? 'mission' : 'checkpoint');
  const mm = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;
  G.banner?.(place === 1 ? '冠军！' : `第 ${place} 名`, `${r.name} · 用时 ${mm}${rec ? ' · 新纪录' : ''}${prize ? ` · +¥${prize}` : ''}`, place === 1 ? '#ffd23b' : '#ffffff');
  G.save?.();
}
function updateRace(dt) {
  const v = P().vehicle;
  if (!race) return;
  if (G.mission) return endRace(0, '');
  if (!v || v.dead) { race.out += dt; if (race.out > 8 || v?.dead) return endRace(0, v?.dead ? '车毁了' : '你离开了赛车'); G.objective?.(`回到车上！ ${Math.ceil(8 - race.out)}`); return; }
  race.out = 0;
  if (race.count > 0) {
    race.count -= dt;
    v.pos.x = race.hold.x; v.pos.z = race.hold.z; v.heading = race.hold.h; v.vel.set(0, 0, 0);
    const n = Math.ceil(race.count);
    if (n < race.beep && n <= 3) { race.beep = n; if (n > 0) { sfx('checkpoint'); G.banner?.(String(n), '', '#c77dff'); } }
    if (race.count <= 0) { sfx('pickup'); G.banner?.('出发！', '', '#39d353'); race.mark = ring(...race.cps[0], 6, 0xffd23b, 0.4); }
    return;
  }
  race.t += dt; G.timer = race.t;
  const [x, z] = race.cps[race.ci];
  if (dist(v.pos, x, z) < 10) {
    race.ci++; sfx('checkpoint'); unring(race.mark); unring(race.mark2); race.mark2 = null;
    if (race.ci >= race.cps.length) return endRace(race.finished.length + 1);
    race.mark = ring(...race.cps[race.ci], 6, race.ci === race.cps.length - 1 ? 0xffffff : 0xffd23b, 0.4);
  }
  if (!race.mark2 && race.ci + 1 < race.cps.length) race.mark2 = ring(...race.cps[race.ci + 1], 6, 0xffd23b, 0.15);
  race.pprog = raceProgress(race.ci, v.pos, race.cps);
  const place = 1 + race.rivals.filter((rv) => raceProgress(rv.ci, rv.pos, race.cps) > race.pprog).length;
  G.objective?.(`<b>第 ${place}/4 名</b> · 检查点 ${race.ci}/${race.cps.length}${race.ci === race.cps.length - 1 ? ' · 冲线！' : ''}`);
}

// ================================================================ glue
export function initSide() { placeCards(); placeShops(); placeRaces(); }
export function resetSide() { G.sideSave = fresh(); closeShop(); if (T.on) taxiStop(); if (race) endRace(0, ''); }
// G key: taxi duty on/off, start a race, or quit the current activity
export function sideKey() {
  if (G.mission) return;
  const v = P().vehicle;
  if (race) { endRace(0, '你退出了比赛'); return; }
  if (T.on) { taxiStop('收工了'); return; }
  if (!v) return;
  const r = RACES.find((rr) => dist(v.pos, ...rr.route[0]) < 12);
  if (r) { if (v.speed > 6) { G.toast?.('先停稳'); return; } if (G.wanted > 0) { G.toast?.('被通缉时不能比赛'); return; } return startRace(r); }
  if (v.type === 'taxi') taxiStart();
}
export function sideActive() { return !!race || T.on; }
export function updateSide(dt) {
  updateCards(dt); updateShops(dt); updateTaxi(dt); updateRace(dt);
  raceMarks.forEach((m) => { m.material.opacity = 0.22 + Math.sin(G.time * 3) * 0.08; });
  // prompt for the HUD
  const p = P(), v = p.vehicle;
  let pr = '';
  if (!G.mission && !race && !T.on && v) {
    const r = RACES.find((rr) => dist(v.pos, ...rr.route[0]) < 12);
    if (r) { const b = sideSave().best[r.id]; pr = `<kbd>G</kbd> 开始街头赛车：<b>${r.name}</b>（冠军 ¥${r.prize[0]}${b ? ` · 纪录 ${b}s` : ''}）`; }
    else if (v.type === 'taxi' && v.speed < 12) pr = '<kbd>G</kbd> 开始<b>出租车载客</b>';
  } else if (!v && !p.dead && !shopAt) {
    const sh = SHOPS.find((q) => dist(p.pos, q.x, q.z) < 10); if (sh) pr = `走进红圈进入<b>${sh.name}</b>`;
    else if (!G.mission && RACES.some((rr) => dist(p.pos, ...rr.route[0]) < 14)) pr = '开车进入紫圈参加<b>街头赛车</b>';
  }
  G.sidePrompt = pr;
}
export function sideBlips() {
  const b = [], f = PP();
  if (race) { const c = race.cps[race.ci]; if (c) b.push(blip(c[0], c[1], '#ffd23b')); for (const rv of race.rivals) b.push(blip(rv.pos.x, rv.pos.z, '#c77dff', null, true)); return b; }
  if (T.on && T.fare) { const t = T.fare; b.push(t.inCar ? blip(t.dx, t.dz, '#ffd23b') : blip(t.ped.pos.x, t.ped.pos.z, '#3ba7ff')); return b; }
  if (G.mission) return b;
  for (const sh of SHOPS) b.push(blip(sh.x, sh.z, '#ff5a5a', '枪'));
  for (const r of RACES) b.push(blip(r.route[0][0], r.route[0][1], '#c77dff', '赛'));
  const got = sideSave().cards;
  for (const c of CARDS) if (!got.includes(c.i) && dist(f, c.x, c.z) < 60) b.push(blip(c.x, c.z, '#fff2b0', null, true));
  return b;
}
export const SIDE_INFO = { cards: () => CARDS.length, cardList: CARDS, shops: SHOPS, races: RACES };
