// Pedestrian life ("行人行为"): daily activities for civilians who are just walking (waiting at crosswalks and
// crossing on green, chatting in small groups, sitting on the Bund benches, queueing at street stalls, joggers and
// strollers on the riverside promenades, an evening square dance at People's Square with its own little tune),
// umbrellas and hurrying in the rain, and reactions: panic that spreads from gunfire, filming crashes and fires on
// phones, cowering with hands on the head when the player aims at them. Plus floating Shanghai-flavoured speech
// bubbles and more look variety (hats, bags, backpacks, colours).
// Every activity hands control straight back to the normal AI (actors.js Ped.think) on any threat.
import * as THREE from 'three';
import { G, clamp, angDiff, dist2 } from './state.js';
import { blockAt, near, instances, XR, ZR, collideCircle, groundY } from './world.js';
import { Ped } from './actors.js';
import { nodes } from './vehicles.js';
import { G_steam } from './street.js';
import { audioCtx, audioMaster, audioNoise } from './audio.js';

const Q = () => G.settings?.quality ?? 1;
const focus = () => (G.player.vehicle ? G.player.vehicle.pos : G.player.pos);
const R = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
const alive = (p) => p && !p.dead && !!p.mesh.parent;
const _v = new THREE.Vector3(), _f = new THREE.Vector3();

// ------------------------------------------------------------------ lines (Shanghai-flavoured Mandarin)
const SAY = {
  amb: ['侬好呀！', '今朝天气老好额。', '饭吃过了伐？', '阿拉去兜兜马路。', '覅急，慢慢叫。', '交关闹忙！', '老嗲额！', '晚歇碰头。'],
  chat: ['真额假额？', '侬讲讲看。', '笑煞我了！', '阿拉屋里厢也是格能样子。', '房价又涨了伐？', '小囡读书老辛苦额。', '对额对额！', '晓得了，晓得了。', '今朝菜场小菜老贵额。'],
  queue: ['老板，来两客生煎！', '覅插队呀！', '一碗小馄饨，谢谢。', '香是香得来！', '排队排队。'],
  wait: ['红灯，等一歇。', '车子开得老快额。'],
  go: ['绿灯了，走！', '快点过马路。'],
  rain: ['落雨了，快点跑！', '伞也没带，倒霉！', '格雨落得老大额。'],
  dance: ['一二三四，跳起来！', '阿姨们，跟上节奏！', '再来一遍！'],
  film: ['快拍快拍！', '格么事体大了！', '拍下来，发到网上去！', '吓煞人了，侬看！'],
  fire: ['着火了！快打119！', '烧起来了！', '离远一点！'],
  panic: ['杀人啦！', '快逃呀！', '吓煞人了！', '救命啊！', '有枪！快跑！'],
  cower: ['覅开枪！', '阿拉啥也没看到！', '饶了我吧！', '钞票侬拿去！'],
  jog: ['早上好！', '再跑一圈。'],
};

// ------------------------------------------------------------------ shared geometry / materials
const mats = new Map();
function mat(c, o) {
  const k = c + (o ? JSON.stringify(o) : '');
  let m = mats.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, ...o }); mats.set(k, m); }
  return m;
}
let GE;
function geos() {
  if (GE) return GE;
  GE = {
    bucketCrown: new THREE.CylinderGeometry(0.1, 0.12, 0.1, 12).translate(0, 0.29, -0.005),
    bucketBrim: new THREE.CylinderGeometry(0.17, 0.185, 0.014, 14).translate(0, 0.245, 0),
    beanie: new THREE.SphereGeometry(0.132, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.95, 1.05, 1.03).translate(0, 0.195, -0.01),
    bobble: new THREE.SphereGeometry(0.035, 6, 5).translate(0, 0.335, -0.01),
    strawBrim: new THREE.CylinderGeometry(0.25, 0.26, 0.012, 16).translate(0, 0.25, 0),
    strawCrown: new THREE.CylinderGeometry(0.095, 0.118, 0.09, 12).translate(0, 0.29, -0.005),
    pack: new THREE.BoxGeometry(0.27, 0.34, 0.13).translate(0, 0.36, -0.19),
    packPocket: new THREE.BoxGeometry(0.2, 0.13, 0.04).translate(0, 0.27, -0.265),
    bag: new THREE.BoxGeometry(0.07, 0.19, 0.25),
    strap: new THREE.BoxGeometry(0.03, 0.68, 0.012),
    tote: new THREE.BoxGeometry(0.22, 0.2, 0.07).translate(0, -0.45, 0.01),
    phone: new THREE.BoxGeometry(0.075, 0.012, 0.15),
    screen: new THREE.PlaneGeometry(0.064, 0.13).rotateX(-Math.PI / 2),
    umbTop: new THREE.ConeGeometry(0.62, 0.26, 8, 1, true).translate(0, 0.96, 0),
    umbPole: new THREE.CylinderGeometry(0.011, 0.011, 1.12, 5).translate(0, 0.5, 0),
    fan: new THREE.CircleGeometry(0.2, 10, Math.PI * 0.05, Math.PI * 0.9),
  };
  return GE;
}
const mesh = (parent, g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); parent.add(o); return o; };

// ------------------------------------------------------------------ look variety
const TOPS2 = [0xff6f61, 0x6b5b95, 0x88b04b, 0xf7cac9, 0x92a8d1, 0xf4a261, 0x2a9d8f, 0xe9c46a, 0xf2f2ee, 0x264653, 0xd62828, 0xfcbf49, 0x8ecae6, 0xffafcc, 0x7f5539, 0x588157, 0xc1121f, 0x48cae4];
const HATS = [0x1b1b1b, 0xe9e2d0, 0x23395b, 0x8a6f4e, 0xb5838d, 0x3d5a40, 0xd8c38a];
const BAGS = [0x2b2b2b, 0x6f4e37, 0xa0522d, 0x1d3557, 0xc9ada7, 0x8b1e3f, 0x495057, 0xe76f51];
const UMB = [0x1d3557, 0xe63946, 0x2a9d8f, 0xf4a261, 0x6d597a, 0x151515, 0xffb703, 0x8ecae6, 0xf1faee, 0x9d4edd];
const isFemale = (h) => Math.abs(h.aL.sh.position.x) < 0.2;
function recolor(h, c) {
  const hex = h.torso.material.color.getHex();
  h.torso.material = mat(c, { roughness: 0.85 });
  for (const a of [h.aL, h.aR]) for (const o of [a.sh.children[0], a.sh.children[1]]) if (o?.isMesh && o.material.color.getHex() === hex) o.material = mat(c, { roughness: 0.8 });
}
function decorate(p) {
  p._p2 = 1;
  const h = p.h, g = geos(), fem = isFemale(h), q = Q(), k = q === 0 ? 0.6 : 1;
  if (Math.random() < 0.55) recolor(h, pick(TOPS2));
  const r = Math.random() / k;
  if (r < 0.13) { const m = mat(pick(HATS)); mesh(h.neck, g.bucketCrown, m); mesh(h.neck, g.bucketBrim, m); }
  else if (r < 0.22) { const m = mat(pick(HATS), { roughness: 0.95 }); mesh(h.neck, g.beanie, m); if (Math.random() < 0.5) mesh(h.neck, g.bobble, m); }
  else if (r < 0.3 && fem) { const m = mat(0xd8c38a, { roughness: 0.95 }); mesh(h.neck, g.strawBrim, m); mesh(h.neck, g.strawCrown, m); }
  const b = Math.random() / k;
  if (b < 0.2) { const m = mat(pick(BAGS), { roughness: 0.6 }); mesh(h.body, g.pack, m); mesh(h.body, g.packPocket, m); }
  else if (b < 0.4) {
    const m = mat(pick(BAGS), { roughness: 0.5 }), s = Math.random() < 0.5 ? 1 : -1;
    mesh(h.body, g.bag, m, -s * 0.215, 0.03, 0);
    for (const z of [0.128, -0.128]) { const st = mesh(h.body, g.strap, mat(0x1e1e1e), -s * 0.02, 0.33, z * 1.06); st.rotation.z = s * 0.57; }
  } else if (b < 0.52 && fem) mesh(h.aL.el, g.tote, mat(pick(BAGS), { roughness: 0.5 }));
}
function phone(p) {
  if (!p._phone) {
    const g = geos(), o = new THREE.Group();
    mesh(o, g.phone, mat(0x111114, { roughness: 0.3, metalness: 0.4 }));
    mesh(o, g.screen, screenMat, 0, 0.007, 0);
    o.position.set(0, -0.34, 0.055); p.h.aR.el.add(o); p._phone = o;
  }
  return p._phone;
}
const screenMat = new THREE.MeshBasicMaterial({ color: 0x9fd4ff, toneMapped: false });
function umbrella(p) {
  if (!p._umb) {
    const g = geos(), o = new THREE.Group(), c = pick(UMB);
    mesh(o, g.umbTop, mat(c, { roughness: 0.55, side: THREE.DoubleSide }));
    mesh(o, g.umbPole, mat(0x222222, { roughness: 0.4, metalness: 0.5 }));
    o.position.set(0.215, 0.36, 0.34); p.h.body.add(o); p._umb = o;
  }
  return p._umb;
}

// ------------------------------------------------------------------ floating speech bubbles
let ui = null; const bubbles = [];
function initBubbles() {
  if (ui) return;
  const st = document.createElement('style');
  st.textContent = '#pedBubbles>div::after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-top-color:rgba(255,255,255,0.93);border-bottom:0}';
  document.head.appendChild(st);
  ui = document.createElement('div'); ui.id = 'pedBubbles';
  ui.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:4;overflow:hidden';
  document.body.appendChild(ui);
  for (let i = 0; i < 5; i++) {
    const e = document.createElement('div');
    e.style.cssText = 'position:absolute;left:0;top:0;padding:4px 10px;border-radius:12px;background:rgba(255,255,255,0.93);color:#1d1d1d;font:600 13px "PingFang SC","Microsoft YaHei",sans-serif;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.3);opacity:0;transition:opacity .25s';
    ui.appendChild(e); bubbles.push({ e, p: null, t: 0, vis: false });
  }
}
function say(p, list, force) {
  if (!ui || !alive(p)) return false;
  const c = G.camera.position;
  if (dist2(p.pos.x, p.pos.z, c.x, c.z) > 36 * 36) return false;
  for (const b of bubbles) if (b.p === p && b.t > 0) return false;
  let b = bubbles.find((x) => x.t <= 0);
  if (!b && force) b = bubbles.reduce((m, x) => (x.t < m.t ? x : m));
  if (!b) return false;
  b.p = p; b.t = 2.8; b.e.textContent = Array.isArray(list) ? pick(list) : list;
  return true;
}
function updateBubbles(dt) {
  const hide = !G.started || G.paused || !!G.cutscene, W = innerWidth, H = innerHeight;
  for (const b of bubbles) {
    if (b.t > 0) b.t -= dt;
    let show = !hide && b.t > 0 && alive(b.p) && b.p.mesh.visible;
    if (show) {
      _v.set(b.p.pos.x, b.p.pos.y + (b.p.crouched() ? 1.45 : 2.2), b.p.pos.z).project(G.camera);
      if (_v.z > 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) show = false;
      else b.e.style.transform = `translate(${Math.round((_v.x + 1) / 2 * W)}px,${Math.round((1 - _v.y) / 2 * H)}px) translate(-50%,-100%)`;
    }
    if (show !== b.vis) { b.vis = show; b.e.style.opacity = show ? 1 : 0; }
  }
}

// ------------------------------------------------------------------ activity plumbing
// p.act = { type, ...state }. An act may carry `back` (the act to resume after it, e.g. a stroll after a bench sit).
function free(p) {
  return !p.act && !p.dead && !p.vehicle && p.role === 'civ' && p.mood === 'walk' && !p.keep && !p.missionEnemy && !p.hidden
    && p.state !== 'sit' && !Object.prototype.hasOwnProperty.call(p, 'think') && !(p.stagT > 0);
}
function cleanup(p, a) {
  if (a.type === 'sit') { p.state = 'walk'; if (a.seat) a.seat.b.seats[a.seat.i] = null; }
  if (a.type === 'queue') { const i = a.s.q.indexOf(p); if (i >= 0) a.s.q.splice(i, 1); }
  if (a.type === 'dance') { p.keep = false; if (p._fan) p._fan.visible = false; }
  p.crouch = false;
  if (p._phone) p._phone.visible = false;
}
function release(p, flee) {
  const a = p.act; if (!a) return;
  p.act = null; cleanup(p, a); if (a.back) cleanup(p, a.back);
  if (a.type === 'dance' || a.back?.type === 'dance') p.keep = false;
  p.wp = null; p.ci = undefined; p.block = a.newBlock || blockAt(p.pos.x, p.pos.z) || null;
  if (flee) { p.mood = 'flee'; p.fleeFrom = flee === true ? G.player : flee; }
}
function end(p) { // the activity finished normally
  const a = p.act; if (!a) return;
  if (a.back) { cleanup(p, a); p.act = a.back; return; }
  release(p, false);
}
function goTo(p, x, z, speed, dt, tol = 0.35) {
  const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
  if (d < tol) { p.vel.multiplyScalar(Math.exp(-dt * 10)); return true; }
  const hd = p.nav(dx / d, dz / d, d < 1.2 ? Math.max(0.6, speed * d / 1.2) : speed, dt);
  p.heading += angDiff(p.heading, hd) * Math.min(1, dt * 6);
  return false;
}
const face = (p, yaw, dt) => { p.heading += angDiff(p.heading, yaw) * Math.min(1, dt * 5); };
const stand = (p, dt) => p.vel.multiplyScalar(Math.exp(-dt * 10));
function laneMove(p, x, dir, speed, dt) {
  const dx = clamp((x - p.pos.x) * 0.4, -0.5, 0.5), l = Math.hypot(dx, 1);
  const hd = p.nav(dx / l, dir / l, speed, dt);
  p.heading += angDiff(p.heading, hd) * Math.min(1, dt * 5);
}

// threats that end any activity (and the normal AI then reacts: flee on gunfire etc.)
let burning = []; // positions of burning cars near the player, refreshed by the event scan
function threat(p, a) {
  const f = focus(), d2 = dist2(p.pos.x, p.pos.z, f.x, f.z);
  if (G.noise > 0 && d2 < 45 * 45) return 'noise';
  const v = G.player.vehicle;
  if (v && v.speed > 7 && d2 < 100 && a.type !== 'cower') return 'car';
  if (a.type !== 'film') for (const b of burning) if (dist2(p.pos.x, p.pos.z, b.x, b.z) < 64) return 'fire';
  if (G.wanted >= 3 && d2 < 30 * 30 && a.type !== 'cower') return 'cops';
  return null;
}

// ------------------------------------------------------------------ crosswalks: wait at the corner, cross on green
// The junction square spans node ±11; the zebras run just inside its edges, crossing the arms of the other road.
function canGo(n, alongX) { // pedestrians crossing along x cross the z-running road: need z traffic red for long enough
  const t = G.time + n.off, tIn = t % 14, ph = Math.floor(t / 14) % 2;
  return alongX ? (ph === 1 && tIn < 2.5) || (ph === 0 && tIn > 12.4) : (ph === 0 && tIn < 2.5) || (ph === 1 && tIn > 12.4);
}
function startCross(p) {
  const b = p.block; if (!b) return false;
  let best = null;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const bx = sx < 0 ? b.x0 : b.x1, bz = sz < 0 ? b.z0 : b.z1;
    if (Math.hypot(bx - sx * 2.6 - p.pos.x, bz - sz * 2.6 - p.pos.z) < 4) best = [bx + sx * 11, bz + sz * 11, -sx, -sz];
  }
  if (!best) return false;
  const [nx, nz, qx, qz] = best, i = XR.indexOf(nx), j = ZR.indexOf(nz);
  const node = i >= 0 && j >= 0 ? nodes.get(i * 100 + j) : null;
  if (!node || node.nb.length < 3) return false;
  const opts = [];
  if (blockAt(nx - qx * 20, nz + qz * 20)) opts.push(true);
  if (blockAt(nx + qx * 20, nz - qz * 20)) opts.push(false);
  if (!opts.length) return false;
  const ax = pick(opts), jt = R(-0.7, 0.7);
  const W = (c, s) => (ax ? [nx + qx * c, nz + qz * s] : [nx + qx * s, nz + qz * c]);
  p.act = { type: 'cross', node, ax, k: 0, t: 0, phone: Math.random() < 0.35, pts: [W(11.6, 13.8 + jt), W(11.3, 10 + jt * 0.4), W(-11.3, 10 + jt * 0.4), W(-11.6, 13.8 + jt)],
    nb: ax ? blockAt(nx - qx * 20, nz + qz * 20) : blockAt(nx + qx * 20, nz - qz * 20) };
  return true;
}
function actCross(p, a, dt) {
  a.t += dt; const P = a.pts;
  if (a.k === 0) { if (goTo(p, P[0][0], P[0][1], p.walkSpeed, dt, 0.45)) { a.k = 1; a.t = 0; } else if (a.t > 15) end(p); return; }
  if (a.k === 1) {
    stand(p, dt); face(p, Math.atan2(P[2][0] - P[1][0], P[2][1] - P[1][1]), dt);
    if (canGo(a.node, a.ax)) { a.k = 2; a.t = 0; if (Math.random() < 0.15) say(p, SAY.go); }
    else { if (a.t > 50) end(p); else if (Math.random() < dt * 0.02) say(p, SAY.wait); }
    return;
  }
  const sp = a.k === 4 ? p.walkSpeed : 2.4;
  if (goTo(p, P[a.k - 1][0], P[a.k - 1][1], sp, dt, 0.6)) { a.k++; if (a.k === 4) a.newBlock = a.nb; if (a.k > 4) { p._crossT = G.time; end(p); } }
  else if (a.t > 32) { a.newBlock = a.k >= 3 ? a.nb : null; end(p); }
}

// ------------------------------------------------------------------ chatting groups
function startChat(p) {
  const mates = [];
  for (const o of G.peds) if (o !== p && free(o) && dist2(o.pos.x, o.pos.z, p.pos.x, p.pos.z) < 16) { mates.push(o); if (mates.length >= (Math.random() < 0.5 ? 1 : 2)) break; }
  if (!mates.length) return false;
  const m = [p, ...mates], g = { m, cx: p.pos.x, cz: p.pos.z, t: R(18, 40), spk: 0, st: R(1, 3) };
  const a0 = Math.random() * Math.PI * 2;
  m.forEach((o, i) => { o.act = { type: 'chat', g, ang: a0 + (i / m.length) * Math.PI * 2, t: 0, arr: false }; });
  return true;
}
function actChat(p, a, dt) {
  const g = a.g, r = g.m.length === 2 ? 0.55 : 0.7;
  if (!a.arr) { a.t += dt; if (goTo(p, g.cx + Math.cos(a.ang) * r, g.cz + Math.sin(a.ang) * r, p.walkSpeed, dt, 0.25) || a.t > 6) a.arr = true; }
  else { stand(p, dt); face(p, Math.atan2(g.cx - p.pos.x, g.cz - p.pos.z), dt); }
  if (g.m.find((o) => o.act?.g === g && alive(o)) !== p) return; // one member runs the group clock
  g.t -= dt; g.st -= dt;
  const inG = g.m.filter((o) => o.act?.g === g && alive(o));
  if (g.st <= 0) { g.st = R(2.5, 4.5); g.spk = (g.spk + 1) % g.m.length; if (Math.random() < 0.45) say(g.m[g.spk], SAY.chat); }
  if (g.t <= 0 || inG.length < 2) for (const o of inG) end(o);
}

// ------------------------------------------------------------------ benches (the Bund promenade)
let benches = [];
function nearBench(p, r) {
  let best = null, bd = r * r;
  for (const b of benches) {
    const d = dist2(b.x, b.z, p.pos.x, p.pos.z); if (d > bd) continue;
    for (let k = 0; k < 2; k++) if (b.seats[k] && !(alive(b.seats[k]) && b.seats[k].act?.seat?.b === b)) b.seats[k] = null;
    const i = b.seats[0] ? b.seats[1] ? -1 : 1 : 0; if (i < 0) continue;
    best = { b, i }; bd = d;
  }
  return best;
}
function actSit(p, a, dt) {
  const b = a.seat.b, sz = b.z + (a.seat.i ? 0.5 : -0.5), yaw = b.r - Math.PI; // faces the river
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  if (a.k === 0) { a.t += dt; if (goTo(p, b.x + fx * 0.8, sz + fz * 0.8, p.walkSpeed, dt, 0.35) || a.t > 14) { a.k = 1; a.t = R(15, 45); } return; }
  p.pos.x = b.x - fx * 0.08; p.pos.z = sz - fz * 0.08; p.vel.set(0, 0, 0); p.heading = yaw; p.state = 'sit';
  if ((a.t -= dt) <= 0) { p.state = 'walk'; p.pos.x = b.x + fx * 0.8; p.pos.z = sz + fz * 0.8; end(p); }
}

// ------------------------------------------------------------------ street-stall queues
let stalls = [];
function initStalls() {
  stalls = [];
  for (const [px, , pz] of G_steam) {
    const box = near(px, pz).find((c) => c.type === 0 && px >= c.minX && px <= c.maxX && pz >= c.minZ && pz <= c.maxZ && c.maxX - c.minX < 2.8 && c.maxZ - c.minZ < 2.8);
    if (!box) continue;
    const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2, vx = px - cx, vz = pz - cz;
    const c = (0.75 * vx - 0.15 * vz) / 0.585, s = (-0.15 * vx - 0.75 * vz) / 0.585, l = Math.hypot(c, s) || 1;
    const nx = s / l, nz = c / l, tx = c / l, tz = -s / l; // front (local +z) and along the cart (local +x)
    let spots = [];
    for (const side of [1, -1]) {
      const sp = [];
      for (let k = 0; k < 3; k++) {
        const x = cx + nx * 1.5 + tx * side * k * 0.85, z = cz + nz * 1.5 + tz * side * k * 0.85;
        _v.set(x, 0, z); collideCircle(_v, 0.35, groundY(x, z) + 0.5);
        if (Math.hypot(_v.x - x, _v.z - z) > 0.05) break; sp.push([x, z]);
      }
      if (sp.length > spots.length) spots = sp;
    }
    if (spots.length) stalls.push({ x: cx, z: cz, nx, nz, spots, q: [] });
  }
}
function startQueue(p) {
  for (const s of stalls) {
    if (dist2(s.x, s.z, p.pos.x, p.pos.z) > 13 * 13) continue;
    s.q = s.q.filter((o) => alive(o) && o.act?.s === s);
    if (s.q.length >= s.spots.length || dist2(s.x, s.z, p.pos.x, p.pos.z) > 13 * 13) continue;
    s.q.push(p); p.act = { type: 'queue', s, t: 0, buy: R(5, 9) }; return true;
  }
  return false;
}
function actQueue(p, a, dt) {
  const s = a.s, k = s.q.indexOf(p); if (k < 0) { end(p); return; }
  const [x, z] = s.spots[k]; a.t += dt;
  if (goTo(p, x, z, p.walkSpeed, dt, 0.3) || a.t > 12) {
    if (k === 0) {
      face(p, Math.atan2(-s.nx, -s.nz), dt);
      if (!a.ordered) { a.ordered = true; if (Math.random() < 0.5) say(p, SAY.queue); }
      if ((a.buy -= dt) <= 0) { p.vel.set(s.nx * 1.5, 0, s.nz * 1.5); end(p); }
    } else { const [ax, az] = s.spots[k - 1]; face(p, Math.atan2(ax - x, az - z), dt); }
  }
}

// ------------------------------------------------------------------ riverside promenades: strollers, joggers, benches, the railing
const SEGS = [[-790, -563], [-537, 317], [343, 790]];
const segAt = (z) => SEGS.find(([a, b]) => z > a && z < b);
const jogTime = () => (G.clock >= 5.5 && G.clock < 9.5) || (G.clock >= 17 && G.clock < 21.5);
function spawnProm(side, z, jog) {
  const x = jog ? side * 78.5 + (side < 0 ? -4.5 : -2.5) : side < 0 ? -80.5 : 79.5;
  const look = jog ? { top: pick([0xff3b30, 0x00b4d8, 0xffd60a, 0x8338ec, 0x2ec4b6, 0xf2f2f2, 0xff70a6]), bottom: pick([0x111111, 0x22223b, 0x3a3a3a]), sleeves: false, shoes: 0xeeeeee, cap: Math.random() < 0.4 ? pick([0xffffff, 0x111111, 0xe63946]) : undefined } : {};
  const p = new Ped({ x, z, look, role: 'civ', weapon: 'fist', health: 60, aggressive: false });
  p.aggressive = false; p._prom = side; G.peds.push(p);
  const seg = segAt(z), dir = Math.random() < 0.5 ? 1 : -1;
  p.act = jog ? { type: 'jog', x, dir, seg, sp: R(2.9, 3.6) } : { type: 'prom', x: x + R(-1.5, 1.5), dir, seg, t: R(6, 20) };
  p.walkSpeed = R(1.0, 1.5);
  return p;
}
function actJog(p, a, dt) {
  laneMove(p, a.x, a.dir, a.sp, dt);
  if ((a.dir > 0 && p.pos.z > a.seg[1] - 3) || (a.dir < 0 && p.pos.z < a.seg[0] + 3)) a.dir = -a.dir;
}
function actProm(p, a, dt) {
  const side = p._prom || 1;
  if (a.lean) { // at the railing, looking over the river
    if (goTo(p, side * 71.4, a.lz, p.walkSpeed, dt, 0.3) || (a.lt += dt) > 8) { face(p, side < 0 ? Math.PI / 2 : -Math.PI / 2, dt); a.leaning = true; }
    if ((a.lean -= dt) <= 0) { a.lean = 0; a.leaning = false; }
    return;
  }
  laneMove(p, a.x, a.dir, p.walkSpeed, dt);
  if ((a.dir > 0 && p.pos.z > a.seg[1] - 3) || (a.dir < 0 && p.pos.z < a.seg[0] + 3)) a.dir = -a.dir;
  if ((a.t -= dt) > 0) return;
  a.t = R(8, 22);
  const r = Math.random();
  if (r < 0.4 && side < 0) { const s = nearBench(p, 22); if (s) { s.b.seats[s.i] = p; p.act = { type: 'sit', seat: s, k: 0, t: 0, back: a }; return; } }
  if (r < 0.7) { a.lean = R(8, 16); a.lt = 0; a.lz = p.pos.z + a.dir * 2; }
}

// ------------------------------------------------------------------ evening square dance (广场舞) at People's Square
const SQ = { x: -485, z: -91 }, BPM = 126;
let dance = null, danceCool = 0, speaker = null;
const danceTime = () => G.clock >= 17.5 && G.clock < 22;
function startDance() {
  const q = Q(), cols = q >= 2 ? 5 : 4, rows = q === 0 ? 2 : 3, members = [];
  const leader = { x: SQ.x, z: SQ.z + 4.6, yaw: Math.PI };
  const slots = [leader];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) slots.push({ x: SQ.x + (c - (cols - 1) / 2) * 1.75 + (r % 2) * 0.4, z: SQ.z + 2 - r * 1.8, yaw: 0 });
  dance = { members, t: 0, slots };
  slots.forEach((s, i) => {
    const look = { female: Math.random() < 0.85, top: pick([0xd62839, 0xff5d8f, 0x9d4edd, 0xffbe0b, 0xf15bb5, 0x00bbf9, 0xe63946, 0xffffff]), bottom: pick([0x1b1b1b, 0x2e2a40, 0x3a2030, 0x14213d]), skirt: false, hair: Math.random() < 0.35 ? pick([0x777777, 0x999999]) : undefined, shoes: pick([0xeeeeee, 0x1a1a1a, 0xb22222]) };
    const p = new Ped({ x: s.x + R(-0.3, 0.3), z: s.z + R(-0.3, 0.3), look, role: 'civ', weapon: 'fist', health: 60, aggressive: false });
    p.aggressive = false; p.keep = true; p._p2 = 1; p.heading = s.yaw;
    p.act = { type: 'dance', slot: s, d: dance, lead: i === 0, off: R(-0.06, 0.06) };
    if (Math.random() < 0.55) { const fan = mesh(p.h.aR.el, geos().fan, mat(0xd90429, { side: THREE.DoubleSide, roughness: 0.6 }), 0, -0.36, 0.04); fan.rotation.set(0, Math.PI / 2, -0.4); p._fan = fan; }
    G.peds.push(p); members.push(p);
  });
  if (!speaker) {
    speaker = new THREE.Group();
    mesh(speaker, new THREE.BoxGeometry(0.42, 0.62, 0.32).translate(0, 0.31, 0), mat(0x222428, { roughness: 0.5 }));
    mesh(speaker, new THREE.CylinderGeometry(0.11, 0.11, 0.02, 14).rotateX(Math.PI / 2).translate(0, 0.38, -0.165), mat(0x555555));
    mesh(speaker, new THREE.SphereGeometry(0.025, 6, 4).translate(0.13, 0.55, -0.165), new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false }));
    G.scene.add(speaker);
  }
  speaker.position.set(SQ.x + 2.2, groundY(SQ.x + 2.2, SQ.z + 5.2), SQ.z + 5.2); speaker.rotation.y = Math.PI; speaker.visible = true;
}
function stopDance(remove) {
  if (!dance) return;
  for (const p of dance.members) if (p.act?.d === dance) { release(p, false); if (remove) p.remove(); }
  dance = null; if (speaker) speaker.visible = false;
}
function actDance(p, a, dt) {
  const s = a.slot;
  if (!a.arr) { if (goTo(p, s.x, s.z, 1.3, dt, 0.25)) a.arr = true; return; }
  stand(p, dt); face(p, s.yaw, dt);
}
function manageDance(dt) {
  danceCool -= dt;
  const f = focus(), d = Math.hypot(f.x - SQ.x, f.z - SQ.z);
  if (!dance) {
    if (danceCool <= 0 && danceTime() && G.weather.rain < 0.3 && d < 140 && d > 25 && !G.mission) startDance();
    return;
  }
  const inD = dance.members.filter((p) => p.act?.d === dance && alive(p));
  if (d > 200) { stopDance(true); return; }
  if (inD.length < dance.members.length * 0.6 || !danceTime() || G.weather.rain > 0.35) { stopDance(false); danceCool = inD.length < dance.members.length * 0.6 ? 120 : 30; return; }
  if (Math.random() < dt * 0.08) say(inD[0], SAY.dance);
}
// a little synthesized square-dance tune: bright pentatonic lead over a four-on-the-floor beat
const MEL = [72, 0, 74, 76, 79, 0, 76, 74, 72, 0, 69, 72, 74, -1, -1, 0, 76, 0, 79, 81, 79, 0, 76, 74, 76, 0, 74, 72, 72, -1, -1, 0];
const BASS = [48, 45, 41, 43];
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
let mus = null;
function musicUpdate() {
  const ctx = audioCtx(); if (!ctx || !audioMaster()) return;
  const f = G.debugCam ? G.debugCam.t : focus(), d = Math.hypot(f.x - SQ.x, f.z - SQ.z);
  const vol = dance && !G.paused ? clamp(1 - d / 75, 0, 1) ** 1.5 * 0.42 : 0;
  if (!mus) { if (vol <= 0) return; const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(audioMaster()); mus = { bus, next: ctx.currentTime + 0.1, step: 0, vol: 0 }; }
  if (Math.abs(vol - mus.vol) > 0.005) { mus.bus.gain.setTargetAtTime(vol, ctx.currentTime, 0.25); mus.vol = vol; }
  if (vol <= 0.002) { mus.next = ctx.currentTime + 0.1; return; }
  if (mus.next < ctx.currentTime - 0.3) mus.next = ctx.currentTime + 0.05;
  const e8 = 60 / BPM / 2;
  while (mus.next < ctx.currentTime + 0.3) { schedule(ctx, mus.bus, mus.step, mus.next, e8); mus.step = (mus.step + 1) % 64; mus.next += e8; }
}
function tone(ctx, out, f, t, dur, type, v) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  return o;
}
function hiss(ctx, out, t, dur, freq, type, v) {
  const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = audioNoise();
  fl.type = type; fl.frequency.value = freq; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl); fl.connect(g); g.connect(out); s.start(t, Math.random() * 1.5, dur + 0.05);
}
function schedule(ctx, out, st, t, e8) {
  const s = st % 32, bar = (st >> 3) % 4;
  if (st % 2 === 0) { const k = tone(ctx, out, 110, t, 0.22, 'sine', 0.9); k.frequency.exponentialRampToValueAtTime(42, t + 0.18); }
  if (s % 8 === 2 || s % 8 === 6) hiss(ctx, out, t, 0.14, 1800, 'bandpass', 0.5);
  if (st % 2 === 1) hiss(ctx, out, t, 0.04, 7000, 'highpass', 0.18);
  if (st % 2 === 0) tone(ctx, out, hz(BASS[bar] + (st % 4 === 2 ? 7 : 0)), t, e8 * 1.6, 'triangle', 0.32);
  const m = MEL[s];
  if (m > 0) {
    let len = 1; while (MEL[(s + len) % 32] === -1) len++;
    tone(ctx, out, hz(m), t, e8 * len * 0.95, 'triangle', 0.3);
    tone(ctx, out, hz(m) * 2.003, t, e8 * len * 0.7, 'square', 0.035);
  }
}

// ------------------------------------------------------------------ reactions: filming crashes / fires, cowering, panic
const events = []; const vst = new WeakMap();
function addEvent(x, z, kind) {
  for (const e of events) if (G.time - e.t < 20 && dist2(e.x, e.z, x, z) < 225) return;
  const e = { x, z, t: G.time, kind }; events.push(e); if (events.length > 6) events.shift();
  let n = 0;
  for (const p of G.peds) {
    if (n >= (Q() === 0 ? 4 : 6)) break;
    const ok = free(p) || (p.act && !p.act.back && ['chat', 'queue', 'cross', 'prom', 'jog'].includes(p.act.type) && !(p.act.type === 'cross' && p.act.k >= 2));
    if (!ok) continue;
    const d = Math.hypot(p.pos.x - x, p.pos.z - z);
    if (d < (kind === 'boom' ? 16 : 6) || d > 42 || Math.random() < 0.3) continue;
    release(p, false);
    const ux = (p.pos.x - x) / d, uz = (p.pos.z - z) / d, r = kind === 'crash' ? R(6, 9) : R(10, 14);
    p.act = { type: 'film', e, spot: [x + ux * r, z + uz * r], t: 0, dur: R(14, 24), on: false };
    n++;
  }
}
function scanVehicles() {
  const f = focus(); burning = [];
  for (const v of G.vehicles) {
    if (dist2(v.pos.x, v.pos.z, f.x, f.z) > 70 * 70) { vst.delete(v); continue; }
    let s = vst.get(v); if (!s) { vst.set(v, (s = { h: v.health, burn: !!v.burning, dead: !!v.dead })); continue; }
    if (v.burning) burning.push(v.pos);
    if (v.burning && !s.burn) addEvent(v.pos.x, v.pos.z, 'fire');
    if (v.dead && !s.dead) {
      // explosion: everyone close runs, the ones further off get their phones out
      for (const p of G.peds) if (p.role === 'civ' && !p.dead && !p.vehicle && p.mood === 'walk' && !p.keep && dist2(p.pos.x, p.pos.z, v.pos.x, v.pos.z) < 18 * 18) { release(p, false); p.mood = 'flee'; p.fleeFrom = { pos: v.pos.clone() }; }
      addEvent(v.pos.x, v.pos.z, 'boom');
    }
    if (s.h - v.health > 90 && !v.burning && !v.dead && v.kind !== 'heli' && G.noise < 0.05) addEvent(v.pos.x, v.pos.z, 'crash');
    s.h = v.health; s.burn = !!v.burning; s.dead = !!v.dead;
  }
}
function actFilm(p, a, dt) {
  const e = a.e; a.t += dt;
  if (!a.on) { if (goTo(p, a.spot[0], a.spot[1], 1.7, dt, 0.6) || a.t > 9) { a.on = true; if (Math.random() < 0.6) say(p, e.kind === 'crash' ? SAY.film : SAY.fire); } return; }
  stand(p, dt); face(p, Math.atan2(e.x - p.pos.x, e.z - p.pos.z), dt);
  if (a.t > a.dur) end(p);
}
function scanAim() {
  const P = G.player;
  if (P.dead || P.vehicle || !P.aiming || P.weapon === 'fist') return;
  _f.set(0, 0, -1).applyQuaternion(G.camera.quaternion);
  const c = G.camera.position;
  for (const p of G.peds) {
    if (p.role !== 'civ' || p.dead || p.vehicle || p.keep || p.missionEnemy || Object.prototype.hasOwnProperty.call(p, 'think')) continue;
    if (dist2(p.pos.x, p.pos.z, P.pos.x, P.pos.z) > 13 * 13) continue;
    _v.set(p.pos.x - c.x, p.pos.y + 1.1 - c.y, p.pos.z - c.z);
    const along = _v.dot(_f); if (along <= 0) continue;
    const perp = Math.sqrt(Math.max(0, _v.lengthSq() - along * along));
    if (perp > 1.1) continue;
    if (p.act?.type === 'cower') { p.act.aimT = G.time; continue; }
    if (p.mood !== 'walk' && p.mood !== 'flee') continue;
    if (p.act) release(p, false);
    p.mood = 'walk'; p.act = { type: 'cower', aimT: G.time, t: 0 };
    say(p, SAY.cower, true);
  }
}
function actCower(p, a, dt) {
  const P = G.player; a.t += dt;
  stand(p, dt); p.crouch = true;
  face(p, Math.atan2(P.pos.x - p.pos.x, P.pos.z - p.pos.z), dt);
  if (G.time - a.aimT > 2.5) { const run = Math.random() < 0.6; release(p, run ? true : false); }
}
const fleeing = new WeakMap(); // ped -> { t: when it started running, gen: 0 = saw the threat itself, 1 = caught the panic }
function spreadPanic() {
  const src = [];
  for (const p of G.peds) {
    if (p.role !== 'civ' || p.dead || p.vehicle) continue;
    if (p.mood === 'flee') {
      let f = fleeing.get(p);
      if (!f) { fleeing.set(p, (f = { t: G.time, gen: 0 })); if (Math.random() < 0.25) say(p, SAY.panic); }
      if (G.time - f.t < 6 && f.gen < 2) src.push(p);
    } else if (fleeing.has(p)) fleeing.delete(p);
  }
  if (!src.length) return;
  for (const p of G.peds) {
    if (p.role !== 'civ' || p.dead || p.vehicle || p.mood !== 'walk' || p.keep && !p.act || Object.prototype.hasOwnProperty.call(p, 'think') || p.act?.type === 'cower') continue;
    for (const s of src) {
      if (dist2(s.pos.x, s.pos.z, p.pos.x, p.pos.z) > 13 * 13 || Math.random() < 0.4) continue;
      release(p, false); p.mood = 'flee'; p.fleeFrom = s.fleeFrom || G.player;
      fleeing.set(p, { t: G.time + R(0.3, 1.5), gen: fleeing.get(s).gen + 1 });
      if (Math.random() < 0.2) say(p, SAY.panic);
      break;
    }
  }
}

// ------------------------------------------------------------------ rain: umbrellas or hurrying
let rainOn = false;
function manageRain() {
  const want = G.weather.rain > 0.3, stop = G.weather.rain < 0.2, f = focus();
  if (want) rainOn = true; else if (stop) rainOn = false;
  for (const p of G.peds) {
    if (p.role !== 'civ' || p.vehicle || p.keep && !p.act) continue;
    if (p._ws === undefined) p._ws = p.walkSpeed;
    if (rainOn && !p._rain && dist2(p.pos.x, p.pos.z, f.x, f.z) < 95 * 95) {
      p._rain = Math.random() < 0.68 ? 1 : 2;
      if (p._rain === 1) { umbrella(p).visible = true; p.walkSpeed = p._ws * 1.08; } else p.walkSpeed = 2.7 + Math.random() * 0.5;
    } else if (!rainOn && p._rain) { p._rain = 0; p.walkSpeed = p._ws; if (p._umb) p._umb.visible = false; }
  }
}

// ------------------------------------------------------------------ poses applied on top of animateHuman
const ARMS = { film: 1, cower: 1, dance: 1 };
const POSE = {
  cross(p, a, h) { if (a.k === 1 && a.phone && p._rain !== 1) phonePose(p, h, 0); },
  film(p, a, h) { if (a.on) phonePose(p, h, 1); },
  chat(p, a, h) {
    const g = a.g;
    if (a.arr && g.m[g.spk] === p) { const t = G.time * 4.5 + p.h.phase; h.aR.sh.rotation.set(-0.55 + Math.sin(t) * 0.25, 0, 0.12); h.aR.el.rotation.x = -1.25 + Math.sin(t * 1.3) * 0.2; }
  },
  queue(p, a, h) { if (a.ordered && a.s.q[0] === p) { h.aR.sh.rotation.set(-0.9, 0, 0); h.aR.el.rotation.x = -0.5; } },
  prom(p, a, h) { if (a.leaning) { h.aL.sh.rotation.set(-1.1, 0, -0.15); h.aR.sh.rotation.set(-1.1, 0, 0.15); h.aL.el.rotation.x = h.aR.el.rotation.x = -0.7; h.torso.rotation.x = 0.18; } },
  sit(p, a, h) { if (p.state === 'sit') p.mesh.position.y += 0.2; },
  cower(p, a, h) {
    h.aL.sh.rotation.set(-2.75, 0, -0.55); h.aR.sh.rotation.set(-2.75, 0, 0.55);
    h.aL.el.rotation.x = h.aR.el.rotation.x = -2.1; h.neck.rotation.x = 0.35;
  },
  dance(p, a, h) {
    if (!a.arr) return;
    const b = G.time * BPM / 60 + a.off, s = Math.sin(Math.PI * b), mv = Math.floor(b / 16) % 3;
    // weight shift and a little turn with the beat
    const sway = Math.sin(Math.PI * b / 2);
    p.mesh.rotation.y += sway * 0.28;
    const c = Math.cos(p.mesh.rotation.y), sn = Math.sin(p.mesh.rotation.y);
    p.mesh.position.x += c * sway * 0.12; p.mesh.position.z -= sn * sway * 0.12;
    const st = Math.max(0, s);
    h.lL.hp.rotation.x = -st * 0.4; h.lL.kn.rotation.x = st * 0.75 + 0.05;
    h.lR.hp.rotation.x = -Math.max(0, -s) * 0.4; h.lR.kn.rotation.x = Math.max(0, -s) * 0.75 + 0.05;
    h.body.position.y = 0.95 - Math.abs(s) * 0.035;
    if (mv === 0) { // arms swinging forward and back, opposite to the steps
      h.aL.sh.rotation.set(-0.2 - s * 0.9, 0, -0.15); h.aR.sh.rotation.set(-0.2 + s * 0.9, 0, 0.15);
      h.aL.el.rotation.x = h.aR.el.rotation.x = -0.5;
    } else if (mv === 1) { // arms up, waving side to side
      h.aL.sh.rotation.set(-2.6, 0, -0.35 - sway * 0.35); h.aR.sh.rotation.set(-2.6, 0, 0.35 - sway * 0.35);
      h.aL.el.rotation.x = h.aR.el.rotation.x = -0.25;
    } else { // open out to the sides and clap in front on the beat
      const k = Math.abs(Math.sin(Math.PI * b));
      h.aL.sh.rotation.set(-1.35, 0, -0.15 - k * 0.9); h.aR.sh.rotation.set(-1.35, 0, 0.15 + k * 0.9);
      h.aL.el.rotation.x = h.aR.el.rotation.x = -0.35;
    }
  },
};
function phonePose(p, h, film) {
  phone(p).visible = true;
  if (film) { h.aR.sh.rotation.set(-1.5, 0, -0.18); h.aR.el.rotation.x = -0.3; h.aL.sh.rotation.set(-1.4, 0, 0.32); h.aL.el.rotation.x = -0.55; }
  else { h.aR.sh.rotation.set(-0.45, 0, -0.1); h.aR.el.rotation.x = -1.35; h.neck.rotation.x = 0.4; }
}

// ------------------------------------------------------------------ Ped hooks (wrap the normal AI)
const ACT = { cross: actCross, chat: actChat, sit: actSit, queue: actQueue, jog: actJog, prom: actProm, dance: actDance, film: actFilm, cower: actCower };
const origThink = Ped.prototype.think, origSync = Ped.prototype.sync;
Ped.prototype.think = function (dt) {
  const a = this.act;
  if (a) {
    let t = null;
    if (this.dead || this.vehicle || this.mood !== 'walk' || this.stagT > 0 || (t = threat(this, a))) release(this, t === 'car' || t === 'fire' || t === 'cops');
    else {
      this.tickWeapon(dt); this.aiming = false;
      ACT[a.type](this, a, dt);
      this.physics(dt); this.checkStuck(dt);
      return;
    }
  }
  origThink.call(this, dt);
};
Ped.prototype.sync = function (dt) {
  origSync.call(this, dt);
  if (this.dead) { if (this._umb) this._umb.visible = false; return; }
  const a = this.act, h = this.h;
  if (this._phone && !(a && (a.type === 'film' || a.type === 'cross'))) this._phone.visible = false;
  if (a && POSE[a.type]) POSE[a.type](this, a, h);
  const armsBusy = a && ARMS[a.type];
  if (this._umb) this._umb.visible = this._rain === 1 && !armsBusy && this.state !== 'sit';
  if (this._rain === 1 && !armsBusy && this.state !== 'sit' && !this.crouched()) { h.aR.sh.rotation.set(-0.3, 0, 0); h.aR.el.rotation.x = -1.5; }
  else if (this._rain === 2 && !a && this.mood === 'walk') { h.aL.sh.rotation.set(-2.7, 0, -0.35); h.aL.el.rotation.x = -2.0; } // a hand shielding the head
};

// ------------------------------------------------------------------ manager
let tRecruit = 0, tScan = 0, tAim = 0, tPanic = 0, tRain = 0, tProm = 0, tAmb = 4, tDance = 0;
function recruit() {
  const f = focus(), cnt = { cross: 0, chat: 0, queue: 0 }, q = Q();
  for (const p of G.peds) if (p.act && cnt[p.act.type] !== undefined) cnt[p.act.type]++;
  for (const p of G.peds) {
    if (p.dead || p.vehicle) continue;
    if (!p._p2 && p.role === 'civ' && !p.keep && dist2(p.pos.x, p.pos.z, f.x, f.z) < 95 * 95) decorate(p);
    if (!free(p) || dist2(p.pos.x, p.pos.z, f.x, f.z) > 75 * 75) continue;
    const r = Math.random();
    if (cnt.cross < 14 && G.time - (p._crossT ?? -99) > 25 && r < 0.18 && startCross(p)) { cnt.cross++; continue; }
    if (cnt.queue < 12 && r < 0.3 && Math.random() < 0.5 && startQueue(p)) { cnt.queue++; continue; }
    if (cnt.chat < (q === 0 ? 6 : 10) && r < 0.06 && startChat(p)) cnt.chat += 2;
  }
}
function managePromenades() {
  const f = focus(), cap = Q() === 0 ? 4 : Q() === 1 ? 6 : 9;
  for (const side of [-1, 1]) {
    if (Math.abs(f.x - side * 79) > 140) continue;
    let n = 0; for (const p of G.peds) if (p._prom === side && !p.dead) n++;
    if (n >= cap) continue;
    const z = f.z + (Math.random() < 0.5 ? -1 : 1) * R(30, 100);
    if (!segAt(z) || !segAt(z + 4) || !segAt(z - 4)) continue;
    spawnProm(side, z, jogTime() && Math.random() < 0.45);
  }
}
function ambientTalk() {
  const c = G.camera.position;
  const cand = G.peds.filter((p) => p.role === 'civ' && !p.dead && !p.vehicle && p.mesh.visible && p.mood === 'walk' && dist2(p.pos.x, p.pos.z, c.x, c.z) < 22 * 22 && (!p.act || p.act.type === 'prom' || p.act.type === 'jog'));
  if (!cand.length) return;
  const p = pick(cand);
  say(p, p._rain === 2 ? SAY.rain : p.act?.type === 'jog' ? SAY.jog : SAY.amb);
}

export const plugin = {
  name: 'peds2',
  init() {
    initBubbles(); initStalls();
    benches = instances.bench.map(([x, z, r]) => ({ x, z, r, seats: [null, null] }));
  },
  update(dt) {
    if (!G.player || !G.started) return;
    if ((tRecruit -= dt) <= 0) { tRecruit = 0.5; recruit(); }
    if ((tScan -= dt) <= 0) { tScan = 0.25; scanVehicles(); }
    if ((tAim -= dt) <= 0) { tAim = 0.1; scanAim(); }
    if ((tPanic -= dt) <= 0) { tPanic = 0.25; spreadPanic(); }
    if ((tRain -= dt) <= 0) { tRain = 0.5; manageRain(); }
    if ((tProm -= dt) <= 0) { tProm = 1; managePromenades(); }
    if ((tDance -= dt) <= 0) { tDance = 0.5; manageDance(0.5); }
    if ((tAmb -= dt) <= 0) { tAmb = R(5, 10); ambientTalk(); }
    musicUpdate();
    updateBubbles(dt);
  },
  // test hooks
  dbg: { get stalls() { return stalls; }, get benches() { return benches; }, get dance() { return dance; }, events, startDance, stopDance, startCross, startChat, startQueue, addEvent, say, spawnProm, canGo },
};
