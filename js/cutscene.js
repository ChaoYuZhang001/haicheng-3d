// Letterboxed in-engine cutscenes: chapter openings, the last choice of the story, the endings.
// While one plays the player stands still, the HUD steps aside (subtitles stay), and any key or click except Esc skips it.
import * as THREE from 'three';
import { G, smooth, lerp, clamp } from './state.js';
import { raycastWorld } from './world.js';

const $ = (id) => document.getElementById(id);
const V = (a) => (a.isVector3 ? a.clone() : new THREE.Vector3(...a));
const _l = new THREE.Vector3();
let cut = null;

// shots: [{ dur, from, to?, look, lookTo?, fov?, fovTo? }] with positions as [x, y, z] or Vector3
// opts: { card: '第七章 · 暗夜潜入', cardAt, cardFor, onEnd, tick(t, dt), onKey(code) -> handled, skip: false, hold: true (stay on the last frame until stopCutscene) }
export function playCutscene(shots, opts = {}) {
  stopCutscene(true);
  const list = shots.map((s) => ({ ...s, from: V(s.from), to: V(s.to ?? s.from), look: V(s.look), lookTo: V(s.lookTo ?? s.look) }));
  cut = { shots: list, t: 0, opts, total: list.reduce((a, s) => a + s.dur, 0) };
  G.cutscene = cut; G.keys = {}; G.mouse.down = G.mouse.right = false;
  document.body.classList.add('cine');
  G.cine = (dt) => {
    const c = cut; if (!c) return;
    c.t += dt;
    let t = c.t, i = 0;
    while (i < c.shots.length - 1 && t > c.shots[i].dur) { t -= c.shots[i].dur; i++; }
    const s = c.shots[i], k = smooth(clamp(t / s.dur, 0, 1)), cam = G.camera;
    cam.position.lerpVectors(s.from, s.to, k);
    _l.lerpVectors(s.look, s.lookTo, k); cam.lookAt(_l);
    cam.fov = lerp(s.fov ?? 50, s.fovTo ?? s.fov ?? 50, k); cam.updateProjectionMatrix();
    if (c.opts.card) $('chapter').classList.toggle('on', c.t >= (c.opts.cardAt ?? 0.4) && c.t < (c.opts.cardAt ?? 0.4) + (c.opts.cardFor ?? 3.8));
    c.opts.tick?.(c.t, dt);
    if (cut === c && c.t >= c.total && !c.opts.hold) stopCutscene();
  };
  if (opts.card) {
    const [a, b] = opts.card.includes(' · ') ? opts.card.split(' · ') : ['', opts.card];
    $('chapter').innerHTML = `<small>${a}</small><b>${b}</b>`;
  }
  return cut;
}
export function stopCutscene(silent = false) {
  const c = cut; if (!c) return;
  cut = null; G.cutscene = null; G.cine = null;
  document.body.classList.remove('cine'); $('chapter').classList.remove('on');
  if (G.player) G.player.firstFrame = true; // the follow camera snaps back behind the hero
  if (!silent) c.opts.onEnd?.();
}
// keyboard / mouse while a cutscene plays: a choice takes its digits, otherwise any press skips (after a moment, so a held key doesn't)
export function cutsceneKey(code) {
  const c = cut; if (!c) return false;
  if (c.opts.onKey?.(code)) return true;
  if (c.opts.skip !== false && c.t > 0.6) stopCutscene();
  return true;
}

// Chapter opening: the hero and the person giving the job face each other; the camera drifts past them
// from whichever side has the most open space, and the chapter's title fades in over the letterbox.
export function chapterIntro(title, speaker) {
  const p = G.player, a = p.pos.clone(), b = speaker ? speaker.pos.clone() : null;
  p.vel.set(0, 0, 0); p.crouch = false;
  if (b) { p.heading = Math.atan2(b.x - a.x, b.z - a.z); speaker.heading = Math.atan2(a.x - b.x, a.z - b.z); }
  const c = b ? a.clone().add(b).multiplyScalar(0.5) : a.clone(); c.y = a.y + 1.45;
  let ax = b ? b.x - a.x : Math.sin(p.heading), az = b ? b.z - a.z : Math.cos(p.heading);
  const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
  const sw = 0.42, heads = b ? [a.clone().setY(a.y + 1.6), b.clone().setY(b.y + 1.6), c.clone()] : [c.clone()]; // both faces and the frame centre
  const camAt = (ang, k, rr, h) => new THREE.Vector3(c.x + Math.sin(ang + k) * rr, c.y + h, c.z + Math.cos(ang + k) * rr);
  // blocked sight lines from a camera spot to the faces (also tested a little to either side, so a lamp post counts)
  const blocked = (cam) => {
    let n = 0;
    for (const hd of heads) {
      const d = hd.clone().sub(cam), L = d.length(); d.divideScalar(L);
      const sx = -d.z, sz = d.x, sl = Math.hypot(sx, sz) || 1;
      for (const off of [-0.35, 0, 0.35]) {
        const o = cam.clone().add(new THREE.Vector3(sx / sl * off, 0, sz / sl * off)), t = hd.clone().add(new THREE.Vector3(sx / sl * off, 0, sz / sl * off));
        const dd = t.sub(o), LL = dd.length(); if (raycastWorld(o, dd.divideScalar(LL), LL) < LL - 0.25) n++;
      }
    }
    return n;
  };
  let best = null;
  for (const side of [1, -1]) for (const tilt of [0, 0.45, -0.45, 0.9, -0.9]) {
    // from the pair's midpoint: perpendicular to the line between them, swung toward one of them by `tilt`
    const px = -az * side, pz = ax * side, dx = px * Math.cos(tilt) + ax * Math.sin(tilt), dz = pz * Math.cos(tilt) + az * Math.sin(tilt);
    const room = Math.min(raycastWorld(c, new THREE.Vector3(dx, 0.08, dz).normalize(), 7), raycastWorld(c, new THREE.Vector3(dx * 0.9 - dz * 0.3, 0.08, dz * 0.9 + dx * 0.3).normalize(), 7));
    const r = clamp(room - 0.7, 2.4, 5.2), ang = Math.atan2(dx, dz);
    const score = room - 2.5 * (blocked(camAt(ang, -sw / 2, r, 0.4)) + blocked(camAt(ang, sw / 2, r * 0.82, 0.12))) - Math.abs(tilt) * 0.3;
    if (!best || score > best.score) best = { score, r, ang };
  }
  const { r, ang } = best;
  const at = (k, rr, h) => camAt(ang, k, rr, h).toArray();
  playCutscene([{ dur: 6.2, from: at(-sw / 2, r, 0.4), to: at(sw / 2, r * 0.82, 0.12), look: [c.x, c.y - 0.05, c.z], fov: 44, fovTo: 38 }], { card: title, cardAt: 0.35, cardFor: 4.2 });
}

// Two buttons over the frozen scene; keys 1/2 or a click (the pointer is released so it can be clicked)
export function askChoice(question, options, done) {
  const el = $('choice');
  el.innerHTML = `<div class="q">${question}</div>` + options.map((o, i) => `<button data-i="${i}"><kbd>${i + 1}</kbd>${o}</button>`).join('');
  el.style.display = 'flex';
  const pick = (i) => { if (!G.choosing) return; G.choosing = null; el.style.display = 'none'; done(i); };
  for (const btn of el.querySelectorAll('button')) btn.onclick = (e) => { e.stopPropagation(); pick(+btn.dataset.i); };
  G.choosing = pick;
  if (document.pointerLockElement) document.exitPointerLock?.();
}

// a quick black flash that fades out (teleports, retries)
G.fade = (ms = 700) => {
  const f = $('fade'); if (!f) return;
  f.style.transition = 'none'; f.style.opacity = 1;
  requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transition = `opacity ${ms}ms ease-out`; f.style.opacity = 0; }));
};
