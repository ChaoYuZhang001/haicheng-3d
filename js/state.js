// Shared mutable game state + small helpers
export const G = {
  scene: null, camera: null, renderer: null,
  time: 0, dt: 0, clock: 12.5, // in-game hour
  night: 0,
  player: null, vehicles: [], peds: [], effects: [],
  keys: {}, mouse: { dx: 0, dy: 0, down: false, right: false },
  money: 500, wanted: 0, wantedHeat: 0, wantedCooldown: 0,
  paused: true, started: false, mission: null, flags: {},
  dmgDirs: [], // recent hits on the player: { x, z, t } world position of the shooter, seconds left
};

let seed = 20261210;
export function srand(s) { seed = s >>> 0; }
export const seedNow = () => seed; // lets world.js run optional generator code without shifting the city's random sequence
export function rand() {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const rr = (a, b) => a + rand() * (b - a);
export const rpick = (a) => a[(rand() * a.length) | 0];
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export function angDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export const dist2 = (ax, az, bx, bz) => (ax - bx) ** 2 + (az - bz) ** 2;
