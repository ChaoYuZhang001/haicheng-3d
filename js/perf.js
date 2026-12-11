// Performance helpers for laptops and phones.
// 1. Small static meshes (signs, bins, lamps, roof props) are hidden beyond a distance that grows with their size.
//    The city has ~4600 meshes under 1 m and every one costs a draw call in the main pass, the shadow pass and the river reflection.
// 2. Frame cap: the loop never renders faster than G.settings.fpsCap (default 60), so 120 Hz screens don't run the fans twice as hard.
// 3. Adaptive resolution: when frames take too long the render scale drops a step (down to 0.6), and rises again when there is headroom.
import * as THREE from 'three';
import { G } from './state.js';

let small = [], idx = 0;
const _v = new THREE.Vector3();
export function collectSmall(scene) {
  small = [];
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.geometry) return;
    if (o.material?.uniforms?.mirrorSampler) return; // the river
    // skip anything that moves: characters, vehicles, pickups and story props live under groups that update their matrix
    for (let p = o; p; p = p.parent) if (p.userData?.dynamic || p.userData?.vehicle || p.userData?.ped) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    o.updateWorldMatrix(true, false);
    const s = o.getWorldScale(_v), r = o.geometry.boundingSphere.radius * Math.max(s.x, s.y, s.z);
    if (r > 8) return; // buildings and big landmarks stay
    const c = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
    small.push({ o, x: c.x, y: c.y, z: c.z, d2: Math.pow(r < 1 ? 160 : r < 3 ? 260 : 420, 2), on: true });
  });
  return small.length;
}
// called every frame; checks a slice of the list so the cost stays under ~0.1 ms
export function updateCull(cam) {
  const n = small.length; if (!n) return;
  const per = Math.max(200, Math.ceil(n / 8)), scale = G.settings.quality >= 2 ? 1.6 : 1;
  const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
  const hi = Math.max(1, (cy - 40) / 60); // seen from high above, more of the city should show
  for (let k = 0; k < per; k++) {
    if (idx >= n) idx = 0;
    const e = small[idx++], dx = e.x - cx, dy = e.y - cy, dz = e.z - cz;
    const vis = dx * dx + dy * dy + dz * dz < e.d2 * scale * hi * hi;
    if (vis !== e.on) {
      e.on = vis;
      // store our own flag so code that hides a prop on purpose is not overridden
      if (vis) { if (e.o.userData._culled) { e.o.visible = true; e.o.userData._culled = false; } }
      else if (e.o.visible) { e.o.visible = false; e.o.userData._culled = true; }
    }
  }
}
// frame pacing and render scale
let acc = 0, slow = 0, fast = 0, scale = 1, basePR = 1;
let lastW = 0, lastH = 0;
export function initPacing(renderer) { basePR = renderer.getPixelRatio(); lastW = innerWidth; lastH = innerHeight; }
// The drawing buffer must always match the window. Some browsers change it (page zoom, a second display with another
// pixel ratio, window tiling, fullscreen, a resize while the tab was hidden) without delivering a resize event, and a
// buffer left behind draws the world into part of the canvas: the picture shrinks into a strip beside black bands.
// So this compares the buffer itself, not the sizes we last asked for, and repairs it. A few integer reads a frame.
// Same idea for the composer: its render targets must be exactly the drawing buffer, in whole pixels. EffectComposer
// sizes them as width * pixelRatio, so a window height that does not divide by the ratio (925 * 1.25 = 1156.25) leaves
// them fractional. SMAA then builds its edge texture on that half pixel and its lookup coordinates land between
// texels: the whole frame comes out black, and only a strip that happened to alias survived. Driving the composer at
// ratio 1 with the canvas's own integer buffer size keeps every pass one texel to one pixel.
// The composer keeps its own pixel ratio, so it has to be pinned at 1 every time - adaptResolution and refit both raise
// it again, and EffectComposer.setSize then multiplies the window by that ratio and lands back on a fraction.
function fitComposer(R) {
  const C = G.composer; if (!C || !C.setSize) return;
  const bw = R.domElement.width, bh = R.domElement.height; if (!bw || !bh) return;
  if (C._pixelRatio !== 1) C.setPixelRatio(1);
  if (C.renderTarget1?.width === bw && C.renderTarget1.height === bh) return;
  C.setSize(bw, bh);
}

// called from the resize handler and from refit, before the render loop gets a chance to correct it: a frame drawn
// between the resize and the next fitWindow would go through the stale (possibly fractional) buffers
export function syncCanvas() {
  const R = G.renderer; if (!R) return;
  const w = innerWidth, h = innerHeight; if (!w || !h) return;
  R.setSize(w, h);
  G.camera.aspect = w / h; G.camera.updateProjectionMatrix();
  fitComposer(R);
  lastW = w; lastH = h;
}

export function fitWindow() {
  const R = G.renderer; if (!R) return;
  const w = innerWidth, h = innerHeight; if (!w || !h) return;
  const pr = R.getPixelRatio();
  const bw = Math.max(1, Math.floor(w * pr)), bh = Math.max(1, Math.floor(h * pr));
  const cv = R.domElement, rt = G.composer?.renderTarget1;
  const stale = cv.width !== bw || cv.height !== bh || (rt && (rt.width !== bw || rt.height !== bh));
  if (!stale && w === lastW && h === lastH) return;
  lastW = w; lastH = h;
  G.camera.aspect = w / h; G.camera.updateProjectionMatrix();
  R.setSize(w, h);
  fitComposer(R);
}
export function shouldRender(dtMs) {
  const cap = G.settings.fpsCap ?? 60; if (!cap) return true;
  acc += dtMs; const need = 1000 / cap - 1.5;
  if (acc < need) return false;
  acc = acc > need * 3 ? 0 : acc - need; return true;
}
export function adaptResolution(frameMs) {
  fitWindow(); // before any pixel-ratio change, so setSize always gets the current window
  if (G.settings.autoRes === false || G.loopOff) return;
  if (frameMs > 26) { slow++; fast = 0; } else if (frameMs < 13) { fast++; slow = 0; } else { slow = Math.max(0, slow - 1); fast = Math.max(0, fast - 1); }
  let next = scale;
  if (slow > 45 && scale > 0.6) next = Math.max(0.6, scale - 0.1);
  else if (fast > 240 && scale < 1) next = Math.min(1, scale + 0.1);
  if (next !== scale) {
    scale = next; slow = fast = 0;
    G.renderer.setPixelRatio(basePR * scale);
    fitWindow(); // the buffer changed, so the composer is re-fitted to the new integer size (it stays at ratio 1)
  }
}
export const renderScale = () => scale;
// a real window change: re-read the pixel ratio (zoom or another display), then the size
export function refit(pr) {
  if (!G.renderer) return;
  if (pr) basePR = pr;
  G.renderer.setPixelRatio(basePR * scale);
  syncCanvas();
}
