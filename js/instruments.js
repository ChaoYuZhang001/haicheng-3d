// Small sample-free instrument engine. Every note is rendered once in plain JS DSP into an AudioBuffer and cached,
// so playback only costs a BufferSource + Gain per note, and the same code works in OfflineAudioContext.
//   Karplus-Strong guzheng / pipa (bends, vibrato, tremolo), erhu and dizi phrases (portamento, vibrato, bow / breath noise),
//   looped string / brass / choir ensembles, spiccato strings, piano-like keys, synth bass, taiko / toms with room,
//   kit drums, gong, cinematic hits, braams, risers, reverse cymbals, whooshes and sub drops.
// createMixer(ctx, out) gives a master chain (glue compressor, limiter, soft clip) with hall + room reverbs and
// fade-able groups that schedule their notes a few seconds ahead (or all at once offline).

export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// ---------------------------------------------------------------- DSP helpers
// TPT state-variable filter: lp / bp (unity peak) / hp / bell; set() may be called per block for sweeps
function svf(sr) {
  let ic1 = 0, ic2 = 0, k = 1, a1 = 0, a2 = 0, a3 = 0, gl = 1;
  const f = {
    set(fr, q = 0.707, db = 0) {
      const g = Math.tan(Math.PI * clamp(fr, 10, sr * 0.45) / sr); k = 1 / q;
      a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; gl = Math.pow(10, db / 20) - 1; return f;
    },
    tick(v0) { const v3 = v0 - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3; ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2; f.lp = v2; f.bp = k * v1; f.hp = v0 - k * v1 - v2; return v2; },
    bell(v0) { f.tick(v0); return v0 + gl * f.bp; },
    lp: 0, bp: 0, hp: 0,
  };
  return f;
}
function run(x, sr, type, fr, q, db) { const f = svf(sr).set(fr, q, db); for (let i = 0; i < x.length; i++) { f.tick(x[i]); x[i] = type === 'bell' ? x[i] + (Math.pow(10, db / 20) - 1) * f.bp : f[type]; } return x; }
const blep = (t, dt) => { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; };
function peakNorm(chs, peak) { let m = 1e-9; for (const c of chs) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > m) m = a; } const g = peak / m; for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= g; return chs; }
function rmsNorm(chs, target) { let s = 0, n = 0; for (const c of chs) { for (let i = 0; i < c.length; i++) s += c[i] * c[i]; n += c.length; } const g = target / Math.sqrt(s / n + 1e-12); for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= g; return chs; }
function fadeOut(chs, sr, sec) { for (const c of chs) { const n = Math.min(c.length, Math.floor(sr * sec)); for (let i = 0; i < n; i++) c[c.length - 1 - i] *= i / n; } return chs; }
// equal-power crossfade of the tail into the head so the buffer loops seamlessly
function loopify(chs, L, X) {
  return chs.map((raw) => { const o = raw.slice(0, L); for (let i = 0; i < X; i++) { const k = (i / X) * Math.PI / 2; o[i] = raw[i] * Math.sin(k) + raw[L + i] * Math.cos(k); } return o; });
}
// early reflections baked into drums: a few filtered taps, different per channel, for a sense of a room
function room(mono, sr, taps, amt) {
  return taps.map((tp) => {
    const o = mono.slice(); let lp = 0;
    for (const [ms, g] of tp) { const d = Math.floor(sr * ms / 1000); lp = 0; for (let i = d; i < o.length; i++) { lp += 0.35 * (mono[i - d] - lp); o[i] += lp * g * amt; } }
    return o;
  });
}
const TAPS = [[[9.7, 0.42], [23.1, 0.3], [37.9, 0.2], [53.3, 0.13]], [[12.9, 0.42], [27.7, 0.3], [41.3, 0.2], [61.1, 0.13]]];
const sat = (x, d) => Math.tanh(x * d) / Math.tanh(d);

// ---------------------------------------------------------------- renderers: (sr, rnd, ...) -> Float32Array[] channels
function rPluck(sr, rnd, m, o) {
  const pipa = o.kind === 'pipa', f0 = mtof(m);
  const T60 = pipa ? clamp(1.9 * Math.pow(220 / f0, 0.4), 0.5, 2.6) : clamp(5.2 * Math.pow(220 / f0, 0.5), 1.4, 7);
  const trem = o.trem || 0, rate = o.rate || 14;
  const len = Math.ceil(sr * (trem + Math.min(T60 * 0.75, pipa ? 2 : (o.len || 4))));
  const out = new Float32Array(len), SZ = 8192, mask = SZ - 1, line = new Float32Array(SZ);
  const a = pipa ? 0.7 : 0.78, decay = Math.pow(10, -3 / (f0 * T60));
  const N = Math.round(sr / f0), pickAt = Math.max(1, Math.round(N * (pipa ? 0.17 : 0.11)));
  const makeExc = (amp, bright) => {
    const e = new Float32Array(N); let lp = 0;
    for (let i = 0; i < N; i++) { lp += bright * (rnd() * 2 - 1 - lp); e[i] = lp; }
    for (let i = N - 1; i >= pickAt; i--) e[i] -= e[i - pickAt];
    let mx = 1e-9; for (let i = 0; i < N; i++) mx = Math.max(mx, Math.abs(e[i])); for (let i = 0; i < N; i++) e[i] *= amp / mx;
    return e;
  };
  const plucks = [[0, makeExc(1, o.bright ?? (pipa ? 0.8 : 0.62))]];
  if (trem) for (let k = 1, tt = 1 / rate; tt < trem; k++, tt = k / rate + (rnd() - 0.5) * 0.012) plucks.push([Math.floor(tt * sr), makeExc(0.55 + rnd() * 0.25, 0.75)]);
  const bend = o.bend || 0, bAt = o.bendAt ?? 0.22, bBack = o.bendBack, vib = o.vib || 0;
  let w = 0, pi = 0, cur = null, curAt = 0;
  for (let n = 0; n < len; n++) {
    if (pi < plucks.length && n === plucks[pi][0]) { if (pi > 0) for (let i = 0; i < SZ; i++) line[i] *= 0.45; cur = plucks[pi][1]; curAt = n; pi++; }
    const t = n / sr;
    let semi = 0;
    if (bend) { semi = bend * smooth((t - bAt) / 0.14); if (bBack != null) semi *= 1 - smooth((t - bBack) / 0.16); }
    if (vib) semi += vib * smooth((t - 0.3) / 0.3) * Math.sin(2 * Math.PI * 5.4 * t);
    const D = sr / (f0 * Math.pow(2, semi / 12)) - (1 - a);
    const pos = w - D, i0 = Math.floor(pos), fr = pos - i0;
    const r0 = line[i0 & mask] * (1 - fr) + line[(i0 + 1) & mask] * fr, r1 = line[(i0 - 1) & mask] * (1 - fr) + line[i0 & mask] * fr;
    let y = decay * (a * r0 + (1 - a) * r1);
    if (cur && n - curAt < N) y += cur[n - curAt];
    line[w & mask] = y; w++;
    out[n] = y;
  }
  // nail / pick click
  const hp = svf(sr).set(3000, 0.7); for (let i = 0, nc = Math.floor(sr * 0.006); i < nc; i++) { hp.tick(rnd() * 2 - 1); out[i] += hp.hp * (pipa ? 0.35 : 0.18) * (1 - i / nc); }
  // body
  const body = pipa ? [[320, 1.4, 4], [1250, 1.5, 3], [3600, 1.2, 4]] : [[160, 1.2, 5], [480, 1.5, 3], [2400, 1, 3]];
  for (const [fr, q, db] of body) run(out, sr, 'bell', fr, q, db);
  run(out, sr, 'hp', 70, 0.7); run(out, sr, 'lp', 9500, 0.7);
  fadeOut([out], sr, 0.08);
  return peakNorm([out], 0.9);
}

function rPiano(sr, rnd, m) {
  const f0 = mtof(m), t1 = clamp(2.6 * Math.pow(261.6 / f0, 0.55), 0.35, 7), len = Math.ceil(sr * Math.min(t1 * 2.6, 5));
  const out = new Float32Array(len), B = 0.00035, nStr = m < 50 ? 3 : 2;
  const K = Math.min(18, Math.floor(9000 / f0));
  for (let k = 1; k <= K; k++) {
    const fk = k * f0 * Math.sqrt(1 + B * k * k);
    const amp = Math.pow(k, -0.95) * Math.exp(-(k - 1) * f0 / 3200) * (k === 1 ? 0.8 : 1), tau = t1 / (1 + (k * f0) / 1400);
    for (let s = 0; s < nStr; s++) {
      const w = 2 * Math.PI * fk * Math.pow(2, ((s - (nStr - 1) / 2) * 0.9) / 1200) / sr, c = Math.cos(w), sn = Math.sin(w);
      let x = Math.sin(rnd() * 6.28), y = Math.cos(rnd() * 6.28); const nrm = Math.hypot(x, y); x /= nrm; y /= nrm;
      const d1 = Math.exp(-1 / (sr * tau)), d2 = Math.exp(-1 / (sr * tau * 4)); let e1 = 0.72 * amp / nStr, e2 = 0.28 * amp / nStr;
      for (let i = 0; i < len; i++) { const nx = x * c - y * sn; y = x * sn + y * c; x = nx; out[i] += x * (e1 + e2); e1 *= d1; e2 *= d2; }
    }
  }
  const lp = svf(sr).set(900, 0.7); for (let i = 0, nh = Math.floor(sr * 0.02); i < nh; i++) { lp.tick(rnd() * 2 - 1); out[i] += lp.lp * 0.12 * (1 - i / nh); }
  for (let i = 0, na = Math.floor(sr * 0.002); i < na; i++) out[i] *= i / na;
  run(out, sr, 'hp', 40, 0.7);
  fadeOut([out], sr, 0.12);
  return peakNorm([out], 0.9);
}

// a legato phrase: notes = [[midi, start s, dur s, flags, vel]], flags: s = long slide in, g = grace note from above, v = deep vibrato, a = accent
function rPhrase(sr, rnd, kind, notes) {
  const erhu = kind === 'erhu', last = notes[notes.length - 1], rel = erhu ? 0.28 : 0.16;
  const len = Math.ceil(sr * (last[1] + last[2] + rel + 0.3)), out = new Float32Array(len);
  const info = notes.map(([m, s, d, fl = '', v = 1], i) => {
    const prev = notes[i - 1], legato = !!prev && s - (prev[1] + prev[2]) < 0.03, next = notes[i + 1], tied = !!next && next[1] - (s + d) < 0.03;
    return { m, s, d, fl, v, legato, tied, glide: fl.includes('s') ? 0.24 : legato ? (erhu ? 0.075 : 0.035) : 0.05 };
  });
  let ni = 0, ph = 0, vph = 0, from = info[0].m, pitchAt = info[0].m, jit = 0, amp = 0;
  const bow = svf(sr).set(erhu ? 2600 : 2 * mtof(info[0].m), erhu ? 0.8 : 4), hiss = svf(sr).set(4500, 0.7), buzz = svf(sr).set(3600, 1.3);
  const vibRate = erhu ? 5.8 : 5.2, vibD = erhu ? 0.32 : 0.13;
  for (let n = 0; n < len; n++) {
    const t = n / sr;
    while (ni < info.length - 1 && t >= info[ni + 1].s - (info[ni + 1].legato ? 0.02 : 0)) { from = pitchAt; ni++; if (!erhu) bow.set(2 * mtof(info[ni].m), 4); }
    const N = info[ni], lt = t - N.s;
    // pitch: portamento from the previous pitch (or a small scoop), grace note from a tone above
    if (N.fl.includes('g')) pitchAt = lt < 0.07 ? N.m + 2 : N.m + 2 * (1 - smooth((lt - 0.07) / 0.05));
    else { const st = N.legato ? from : N.m - (erhu ? 0.45 : 0.15); pitchAt = st + (N.m - st) * smooth(lt / N.glide); }
    const vd = vibD * (N.fl.includes('v') ? 1.6 : 1) * smooth((lt - 0.2) / 0.4) * (lt > N.d ? 1 - smooth((lt - N.d) / 0.1) : 1);
    vph += (vibRate + 0.35 * Math.sin(t * 0.9)) / sr;
    jit += 0.002 * ((rnd() * 2 - 1) - jit);
    const p = pitchAt + vd * Math.sin(2 * Math.PI * vph) + jit * (erhu ? 1.2 : 0.4), f = mtof(p);
    // amplitude: bow / breath envelope, bow-change dips, swells on long notes, accents
    let target_a = 0;
    if (lt >= 0 && (lt < N.d || N.tied)) {
      const sw = N.d > 1 ? 0.78 + 0.22 * smooth(lt / Math.min(N.d, 1.4)) : 1;
      const acc = N.fl.includes('a') ? 1 + 0.35 * Math.exp(-lt / 0.12) : 1;
      const dip = N.legato && !N.fl.includes('s') ? 1 - (erhu ? 0.16 : 0.3) * Math.exp(-((lt - 0.015) ** 2) / 0.0004) : 1;
      target_a = N.v * sw * acc * dip;
    }
    const atk = N.legato ? 0.02 : erhu ? 0.05 : 0.025;
    amp += (target_a - amp) * (1 - Math.exp(-1 / (sr * (target_a > amp ? atk / 3 : (N.tied ? 0.02 : rel / 3)))));
    const dt = f / sr; ph += dt; if (ph >= 1) ph -= 1;
    let y;
    if (erhu) {
      y = (2 * ph - 1 - blep(ph, dt)) * (1 + 0.04 * jit * 20);
      bow.tick(rnd() * 2 - 1);
      y = y * amp + bow.bp * amp * (0.05 + 0.25 * Math.exp(-lt / 0.04) * (N.legato ? 0.3 : 1));
    } else {
      const s1 = Math.sin(2 * Math.PI * ph);
      y = s1 + 0.32 * Math.sin(4 * Math.PI * ph) + 0.16 * Math.sin(6 * Math.PI * ph) + 0.05 * Math.sin(8 * Math.PI * ph);
      buzz.tick(Math.tanh(3 * y) - 0.6 * y);
      const tremA = 1 + 0.07 * Math.sin(2 * Math.PI * vph) * smooth((lt - 0.2) / 0.4);
      bow.tick(rnd() * 2 - 1); hiss.tick(rnd() * 2 - 1);
      const chiff = N.legato ? 0 : Math.exp(-lt / 0.03) * 0.35;
      y = (y * 0.85 + buzz.bp * 0.22) * amp * tremA + bow.bp * amp * 0.11 + hiss.hp * amp * (0.02 + chiff * 0.4);
    }
    out[n] = y;
  }
  if (erhu) {
    run(out, sr, 'hp', 230, 0.7);
    for (const [fr, q, db] of [[520, 1.5, 4], [1100, 2, 7], [2650, 2.5, 5], [4300, 1, -5]]) run(out, sr, 'bell', fr, q, db);
    run(out, sr, 'lp', 7000, 0.7);
  } else { run(out, sr, 'hp', 180, 0.7); run(out, sr, 'lp', 8500, 0.7); }
  peakNorm([out], 1); for (let i = 0; i < len; i++) out[i] = sat(out[i], erhu ? 1.4 : 1.1) * 0.9;
  return [out];
}

// looped sustained ensemble notes (stereo): 'str' strings, 'brass' horns / low brass, 'choir' aah voices
const LOOP = 2.4, XF = 0.45;
function rSustain(sr, rnd, kind, m) {
  const L = Math.floor(sr * LOOP), X = Math.floor(sr * XF), len = L + X, f0 = mtof(m);
  const chs = [new Float32Array(len), new Float32Array(len)];
  const V = kind === 'brass' ? 3 : 6;
  const det = kind === 'brass' ? [-6, 0, 6] : [-14, -8, -3, 3, 8, 14];
  for (let v = 0; v < V; v++) {
    const d = det[v] + (rnd() - 0.5) * 4, vr = (kind === 'choir' ? 5 : 4.6) + rnd() * 1.3, vdp = kind === 'brass' ? 3 : kind === 'choir' ? 13 : 7;
    const vp = rnd() * 6.28, dr = 0.12 + rnd() * 0.25, dp = rnd() * 6.28, pan = V === 1 ? 0.5 : v / (V - 1);
    const gl = Math.cos(pan * Math.PI / 2), gr = Math.sin(pan * Math.PI / 2);
    let ph = rnd(), dt = 0;
    for (let i = 0; i < len; i++) {
      if ((i & 31) === 0) { const t = i / sr, cents = d + vdp * Math.sin(2 * Math.PI * vr * t + vp) + 3 * Math.sin(2 * Math.PI * dr * t + dp); dt = f0 * Math.pow(2, cents / 1200) / sr; }
      ph += dt; if (ph >= 1) ph -= 1;
      let y = 2 * ph - 1 - blep(ph, dt);
      if (kind === 'brass') y = sat(y, 1.8);
      chs[0][i] += y * gl; chs[1][i] += y * gr;
    }
  }
  for (const c of chs) {
    run(c, sr, 'hp', 45, 0.7);
    if (kind === 'str') { run(c, sr, 'bell', 260, 1, 2); run(c, sr, 'bell', 2900, 1, 3); run(c, sr, 'lp', m > 84 ? 6000 : 8000, 0.7); }
    else if (kind === 'brass') { run(c, sr, 'bell', 1000, 1, 4); run(c, sr, 'bell', 2500, 1.2, 2); run(c, sr, 'lp', 6000, 0.7); }
    else {
      const src = c.slice(); c.fill(0);
      for (const [fr, q, g] of [[680, 4, 1], [1100, 5, 0.5], [2650, 7, 0.24], [3450, 7, 0.1]]) { const f = svf(sr).set(fr, q); for (let i = 0; i < len; i++) { f.tick(src[i]); c[i] += f.bp * g; } }
      for (let i = 0; i < len; i++) c[i] += src[i] * 0.03;
    }
  }
  return rmsNorm(loopify(chs, L, X), 0.2);
}

function rSpic(sr, rnd, m) {
  const len = Math.ceil(sr * 0.55), out = new Float32Array(len), f0 = mtof(m), det = [-9, -3, 4, 10];
  for (const d of det) { let ph = rnd(); const dt = f0 * Math.pow(2, (d + (rnd() - 0.5) * 3) / 1200) / sr; for (let i = 0; i < len; i++) { ph += dt; if (ph >= 1) ph -= 1; out[i] += 2 * ph - 1 - blep(ph, dt); } }
  const f = svf(sr), bn = svf(sr).set(3200, 0.8);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    if ((i & 15) === 0) f.set(900 + 3800 * Math.exp(-t / 0.07), 0.9);
    const env = Math.min(1, t / 0.005) * (0.82 * Math.exp(-t / 0.085) + 0.18 * Math.exp(-t / 0.3));
    bn.tick(rnd() * 2 - 1);
    out[i] = f.tick(out[i]) * env + bn.bp * 0.5 * Math.exp(-t / 0.02);
  }
  run(out, sr, 'hp', 50, 0.7); run(out, sr, 'bell', 280, 1, 3);
  fadeOut([out], sr, 0.05);
  return peakNorm([out], 0.9);
}

function rBass(sr, rnd, m, cut) {
  const len = Math.ceil(sr * 0.8), out = new Float32Array(len), f0 = mtof(m), f = svf(sr);
  let p1 = 0, p2 = 0.3, p3 = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr, d1 = f0 * 0.9965 / sr, d2 = f0 * 1.0035 / sr;
    p1 += d1; if (p1 >= 1) p1 -= 1; p2 += d2; if (p2 >= 1) p2 -= 1; p3 += f0 / 2 / sr; if (p3 >= 1) p3 -= 1;
    const saw = 2 * p1 - 1 - blep(p1, d1);
    let sq = (p2 < 0.5 ? 1 : -1) + blep(p2, d2) - blep((p2 + 0.5) % 1, d2);
    if ((i & 15) === 0) f.set(cut * (1 + 1.8 * Math.exp(-t / 0.05)), 2.2);
    const y = f.tick((saw + sq) * 0.5) + 0.75 * Math.sin(2 * Math.PI * p3);
    out[i] = sat(y * Math.min(1, t / 0.004), 2.2);
  }
  fadeOut([out], sr, 0.05);
  return peakNorm([out], 0.85);
}

function modal(len, sr, modes, pitchK, pitchT) { // sum of decaying sines with a shared pitch drop
  const out = new Float32Array(len);
  for (const [f, a, tau] of modes) { let ph = 0; for (let i = 0; i < len; i++) { const t = i / sr; ph += f * (1 + pitchK * Math.exp(-t / pitchT)) / sr; out[i] += Math.sin(2 * Math.PI * ph) * a * Math.exp(-t / tau); } }
  return out;
}
function rDrum(sr, rnd, name) {
  const D = (sec) => Math.ceil(sr * sec);
  if (name.startsWith('taiko')) { // taiko0 = big o-daiko, taiko1 = mid, taiko2 = small high drum
    const sz = +name[5], f = [52, 82, 140][sz], dk = [1, 0.7, 0.45][sz], len = D([1.7, 1.2, 0.8][sz]);
    const out = modal(len, sr, [[f, 1, 0.75 * dk], [f * 1.59, 0.5, 0.42 * dk], [f * 2.14, 0.3, 0.3 * dk], [f * 2.65, 0.18, 0.22 * dk], [f * 3.2, 0.1, 0.15 * dk]], 0.7, 0.03);
    const sl = svf(sr).set(1300, 0.7), st = svf(sr).set(3200, 1);
    for (let i = 0; i < len; i++) { const t = i / sr, nz = rnd() * 2 - 1; sl.tick(nz); st.tick(nz); out[i] = sat(out[i] + sl.lp * 0.9 * Math.exp(-t / 0.028) + st.bp * 0.35 * Math.exp(-t / 0.005), 1.4); }
    return peakNorm(fadeOut(room(out, sr, TAPS, 0.9), sr, 0.1), 0.95);
  }
  if (name.startsWith('tom')) {
    const f = +name.slice(4), len = D(0.9);
    const out = modal(len, sr, [[f, 1, 0.42], [f * 1.5, 0.45, 0.22], [f * 1.98, 0.22, 0.14]], 0.45, 0.04);
    const sl = svf(sr).set(1800, 0.7); for (let i = 0; i < len; i++) { sl.tick(rnd() * 2 - 1); out[i] = sat(out[i] + sl.lp * 0.5 * Math.exp(-i / sr / 0.02), 1.3); }
    return peakNorm(fadeOut(room(out, sr, TAPS, 0.7), sr, 0.08), 0.95);
  }
  if (name === 'kick') {
    const len = D(0.6), out = new Float32Array(len); let ph = 0; const hp = svf(sr).set(3500, 0.7);
    for (let i = 0; i < len; i++) { const t = i / sr; ph += (46 + 120 * Math.exp(-t / 0.032)) / sr; hp.tick(rnd() * 2 - 1); out[i] = sat(Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.3) * Math.min(1, t / 0.001) + hp.hp * 0.3 * Math.exp(-t / 0.003), 1.6); }
    return peakNorm(fadeOut([out], sr, 0.05), 0.95);
  }
  if (name === 'snare') {
    const len = D(0.5), out = modal(len, sr, [[185, 0.8, 0.07], [330, 0.45, 0.045]], 0.2, 0.02), hp = svf(sr).set(1800, 0.7), bp = svf(sr).set(4800, 0.6);
    for (let i = 0; i < len; i++) { const t = i / sr, n = rnd() * 2 - 1; hp.tick(n); bp.tick(hp.hp); out[i] = sat(out[i] + (hp.hp * 0.55 + bp.bp * 0.5) * Math.exp(-t / 0.12) * Math.min(1, t / 0.001), 1.5); }
    return peakNorm(fadeOut(room(out, sr, TAPS, 0.5), sr, 0.05), 0.95);
  }
  if (name === 'hat' || name === 'ohat') {
    const len = D(name === 'hat' ? 0.15 : 0.9), out = new Float32Array(len), fs = [205.3, 304.4, 369.6, 522.7, 540, 800].map((x) => x * 1.62);
    const bp = svf(sr).set(9500, 1), hp = svf(sr).set(7000, 0.7), tau = name === 'hat' ? 0.028 : 0.3;
    for (let i = 0; i < len; i++) { const t = i / sr; let s = 0; for (const f of fs) s += Math.sin(2 * Math.PI * f * t) > 0 ? 1 : -1; bp.tick(s * 0.15 + (rnd() * 2 - 1) * 0.3); hp.tick(bp.bp); out[i] = hp.hp * Math.exp(-t / tau); }
    return peakNorm(fadeOut([out], sr, 0.02), 0.9);
  }
  if (name === 'crash' || name === 'gong') {
    const crash = name === 'crash', len = D(crash ? 3.2 : 7);
    return peakNorm([0, 1].map((c) => {
      const out = new Float32Array(len);
      if (crash) {
        const hp = svf(sr).set(3800, 0.7), bp = svf(sr).set(6500, 0.5);
        for (let i = 0; i < len; i++) { const t = i / sr, n = rnd() * 2 - 1; hp.tick(n); bp.tick(n); out[i] = (hp.hp * 0.7 + bp.bp * 0.5) * (0.7 * Math.exp(-t / 0.5) + 0.3 * Math.exp(-t / 1.4)) * Math.min(1, t / 0.002); }
      } else {
        [[130.8, 1, 5.5], [180.5, 0.6, 5], [251, 0.5, 4.6], [358, 0.35, 4.2], [481, 0.28, 3.8], [640, 0.2, 3.3], [903, 0.13, 2.8], [1220, 0.08, 2.2]].forEach(([f, a, tau], k) => {
          const bf = 0.25 + rnd() * 0.4, ph0 = rnd() * 6.28, bloom = 0.15 + k * 0.12;
          for (let i = 0; i < len; i++) { const t = i / sr; out[i] += Math.sin(2 * Math.PI * f * (1 + 0.012 * (1 - Math.exp(-t / 1.2))) * t + ph0) * (0.75 + 0.25 * Math.sin(2 * Math.PI * bf * t + c)) * a * Math.exp(-t / tau) * (1 - 0.6 * Math.exp(-t / bloom)); }
        });
        const lp = svf(sr).set(700, 0.7); for (let i = 0, nm = D(0.08); i < nm; i++) { lp.tick(rnd() * 2 - 1); out[i] += lp.lp * 0.6 * (1 - i / nm); }
      }
      return out;
    }), crash ? 0.85 : 0.9).map((c) => fadeOut([c], sr, 0.3)[0]);
  }
  if (name === 'hit') { // cinematic impact
    const len = D(4.5);
    return peakNorm([0, 1].map((c) => {
      const out = new Float32Array(len); let ph = 0, ph2 = 0;
      const lp = svf(sr).set(2600, 0.7), hp = svf(sr).set(5000, 0.7);
      const metal = [[431, 0.12, 1.3], [587, 0.1, 1.1], [779, 0.08, 1], [1037, 0.06, 0.9], [1394, 0.05, 0.7], [1883, 0.04, 0.5]].map(([f, a, tau]) => [f * (1 + (c ? 0.004 : -0.004)), a, tau]);
      for (let i = 0; i < len; i++) {
        const t = i / sr, n = rnd() * 2 - 1; lp.tick(n); hp.tick(n);
        ph += (31 + 50 * Math.exp(-t / 0.35)) / sr; ph2 += (88 * (1 + 0.6 * Math.exp(-t / 0.025))) / sr;
        let y = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 1.3) * 0.9 + Math.sin(2 * Math.PI * ph2) * Math.exp(-t / 0.3) * 0.7;
        y += lp.lp * Math.exp(-t / 0.09) * 0.9 + hp.hp * Math.exp(-t / 0.012) * 0.4;
        for (const [f, a, tau] of metal) y += Math.sin(2 * Math.PI * f * t) * a * Math.exp(-t / tau);
        out[i] = sat(y * Math.min(1, t / 0.0015), 1.3);
      }
      return fadeOut([out], sr, 0.4)[0];
    }), 0.95);
  }
  if (name === 'boom') { // sub drop with a dirty low tail
    const len = D(3), out = new Float32Array(len), f = svf(sr), nl = svf(sr).set(420, 0.7); let ph = 0, p2 = 0, p3 = 0.3, p4 = 0.6;
    for (let i = 0; i < len; i++) {
      const t = i / sr; ph += (27 + 37 * Math.exp(-t / 0.55)) / sr;
      const fb = mtof(26) / sr; p2 = (p2 + fb) % 1; p3 = (p3 + fb * 0.993) % 1; p4 = (p4 + fb * 2.006) % 1;
      if ((i & 15) === 0) f.set(110 + 500 * Math.exp(-t / 0.6), 1.3);
      f.tick((2 * p2 - 1) + (2 * p3 - 1) + 0.7 * (2 * p4 - 1)); nl.tick(rnd() * 2 - 1);
      out[i] = sat((Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.95) + f.lp * 0.25 * Math.exp(-t / 0.8) + nl.lp * 0.7 * Math.exp(-t / 0.16)) * Math.min(1, t / 0.006), 1.2);
    }
    return peakNorm(fadeOut([out], sr, 0.3), 0.95);
  }
  if (name === 'gun') {
    const len = D(0.6), out = new Float32Array(len), lp = svf(sr).set(2600, 0.7), hp = svf(sr).set(4000, 0.7); let ph = 0;
    for (let i = 0; i < len; i++) { const t = i / sr, n = rnd() * 2 - 1; lp.tick(n); hp.tick(n); ph += (40 + 80 * Math.exp(-t / 0.03)) / sr; out[i] = sat(lp.lp * Math.exp(-t / 0.05) + hp.hp * 0.6 * Math.exp(-t / 0.006) + Math.sin(2 * Math.PI * ph) * 0.8 * Math.exp(-t / 0.07), 2); }
    return peakNorm(fadeOut(room(out, sr, TAPS, 1), sr, 0.1), 0.95);
  }
  if (name === 'tick' || name === 'tock') {
    const len = D(0.08), out = new Float32Array(len), f = name === 'tick' ? 2400 : 1900, bp = svf(sr).set(5000, 1);
    for (let i = 0; i < len; i++) { const t = i / sr; bp.tick(rnd() * 2 - 1); out[i] = (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 1.51 * t)) * Math.exp(-t / 0.006) + bp.bp * Math.exp(-t / 0.002); }
    return peakNorm(fadeOut(room(out, sr, TAPS, 0.6), sr, 0.02), 0.9);
  }
  if (name === 'whoosh') { // peaks 0.22 s in
    const len = D(0.6);
    return peakNorm([0, 1].map((c) => {
      const out = new Float32Array(len), f = svf(sr);
      for (let i = 0; i < len; i++) { const t = i / sr; if ((i & 15) === 0) f.set(t < 0.24 ? 300 * Math.pow(3500 / 300, t / 0.24) : 3500 * Math.pow(600 / 3500, (t - 0.24) / 0.3), 1.5); f.tick(rnd() * 2 - 1); out[i] = f.bp * (t < 0.22 ? Math.pow(t / 0.22, 2) : Math.exp(-(t - 0.22) / 0.07)) * (c ? 0.8 + 0.4 * t : 1.2 - 0.4 * t); }
      return out;
    }), 0.9);
  }
  throw new Error('unknown drum ' + name);
}

function rBraam(sr, rnd, m) {
  const len = Math.ceil(sr * 3.6);
  return peakNorm([0, 1].map((c) => {
    const out = new Float32Array(len), f = svf(sr), voices = [[m, -7], [m, 6], [m + 12, -4], [m + 12, 5], [m + 7, 0], [m + 19, c ? 3 : -3]];
    const phs = voices.map(() => rnd());
    for (let i = 0; i < len; i++) {
      const t = i / sr; let s = 0;
      voices.forEach(([vm, d], k) => { const dt = mtof(vm) * Math.pow(2, d / 1200) / sr; phs[k] += dt; if (phs[k] >= 1) phs[k] -= 1; s += (2 * phs[k] - 1 - blep(phs[k], dt)) * (k > 3 ? 0.6 : 1); });
      if ((i & 15) === 0) f.set(t < 0.12 ? 200 + 2000 * t / 0.12 : 900 + 1300 * Math.exp(-(t - 0.12) / 0.5), 1.2);
      out[i] = sat(f.tick(s * 0.3), 2.5) * Math.min(1, t / 0.03) * (0.4 + 0.6 * Math.exp(-t / 1.2));
    }
    return fadeOut([out], sr, 0.6)[0];
  }), 0.9);
}
function rRiser(sr, rnd, dur, cym) {
  const len = Math.ceil(sr * dur);
  return peakNorm([0, 1].map((c) => {
    const out = new Float32Array(len), f = svf(sr), tf = svf(sr), mt = [6230, 7510, 8890, 10400].map((x) => x * (c ? 1.003 : 1)), phs = [rnd(), rnd(), rnd()];
    for (let i = 0; i < len; i++) {
      const t = i / sr, k = t / dur, env = Math.pow(10, -2 * (1 - k)) * (len - i < sr * 0.015 ? (len - i) / (sr * 0.015) : 1);
      if (cym) { f.set(5000, 0.7); f.tick(rnd() * 2 - 1); let mm = 0; for (const fq of mt) mm += Math.sin(2 * Math.PI * fq * t) > 0 ? 0.1 : -0.1; out[i] = (f.hp + mm * 0.4) * env * env; continue; }
      if ((i & 15) === 0) { f.set(350 * Math.pow(7500 / 350, k), 3); tf.set(600 + 3000 * k, 0.8); }
      f.tick(rnd() * 2 - 1);
      let s = 0; for (let v = 0; v < 3; v++) { const dt = 110 * Math.pow(8, k) * (1 + (v - 1) * 0.006) / sr; phs[v] += dt; if (phs[v] >= 1) phs[v] -= 1; s += 2 * phs[v] - 1; }
      tf.tick(s);
      out[i] = (f.bp + tf.lp * 0.22) * env;
    }
    return out;
  }), 0.9);
}

// ---------------------------------------------------------------- shared buffer cache (AudioBuffers are not tied to a context)
const CACHE = new Map();
export const cacheStats = () => { let bytes = 0; for (const b of CACHE.values()) bytes += b.length * b.numberOfChannels * 4; return { buffers: CACHE.size, MB: +(bytes / 1048576).toFixed(1) }; };
function getBuf(ctx, key, render) {
  const k = ctx.sampleRate + '|' + key;
  let b = CACHE.get(k);
  if (!b) {
    const chs = render(ctx.sampleRate, mulberry(hashStr(key)));
    b = ctx.createBuffer(chs.length, chs[0].length, ctx.sampleRate);
    chs.forEach((c, i) => b.copyToChannel ? b.copyToChannel(c, i) : b.getChannelData(i).set(c));
    CACHE.set(k, b);
  }
  return b;
}
const q = (x, s) => Math.round(x / s) * s;

// ---------------------------------------------------------------- the kit: schedule notes onto mixer strips
export function createKit(ctx) {
  const kit = { dry: false };
  function play(strip, buf, t, vel, o = {}) {
    if (kit.dry) return null;
    const s = ctx.createBufferSource(); s.buffer = buf; if (o.rate) s.playbackRate.value = o.rate;
    const g = ctx.createGain(); g.gain.value = vel;
    s.connect(g);
    let n = g;
    if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; g.connect(p); n = p; }
    n.connect(strip.in);
    s.start(t, o.offset || 0);
    if (o.dur != null) { const r = o.rel ?? 0.06; g.gain.setValueAtTime(vel, t + o.dur); g.gain.linearRampToValueAtTime(0, t + o.dur + r); s.stop(t + o.dur + r + 0.02); }
    strip.track(s);
    return s;
  }
  kit.zheng = (st, m, t, vel, o = {}) => play(st, getBuf(ctx, `zh${m}|${o.bend || 0}|${o.bendAt ?? ''}|${o.bendBack ?? ''}|${o.vib || 0}|${o.len || 0}`, (sr, r) => rPluck(sr, r, m, { ...o, kind: 'zheng' })), t, vel, o);
  kit.pipa = (st, m, t, vel, o = {}) => play(st, getBuf(ctx, `pp${m}|${q(o.trem || 0, 0.05)}|${o.bend || 0}`, (sr, r) => rPluck(sr, r, m, { ...o, trem: q(o.trem || 0, 0.05), kind: 'pipa' })), t, vel, o);
  kit.piano = (st, m, t, vel, o = {}) => play(st, getBuf(ctx, `pn${m}`, (sr, r) => rPiano(sr, r, m)), t, vel, o);
  kit.spic = (st, m, t, vel, o = {}) => play(st, getBuf(ctx, `sp${m}`, (sr, r) => rSpic(sr, r, m)), t, vel, o);
  kit.bass = (st, m, t, dur, vel, cut = 700) => { cut = q(cut, 50); return play(st, getBuf(ctx, `bs${m}|${cut}`, (sr, r) => rBass(sr, r, m, cut)), t, vel, { dur: Math.min(dur, 0.72), rel: 0.03 }); };
  kit.drum = (st, name, t, vel, o = {}) => play(st, getBuf(ctx, 'dr' + name, (sr, r) => rDrum(sr, r, name)), t, vel, o);
  kit.braam = (st, m, t, vel, o = {}) => play(st, getBuf(ctx, `br${m}`, (sr, r) => rBraam(sr, r, m)), t, vel, o);
  // riser / reverse cymbal ending exactly at t1
  kit.riser = (st, t0, t1, vel, cym = false) => { const d = Math.max(0.2, q(t1 - t0, 0.05)); return play(st, getBuf(ctx, `rs${d}|${cym}`, (sr, r) => rRiser(sr, r, d, cym)), t1 - d, vel); };
  kit.whoosh = (st, t, vel) => play(st, getBuf(ctx, 'drwhoosh', (sr, r) => rDrum(sr, r, 'whoosh')), t - 0.22, vel);
  // a bowed or blown phrase, notes relative to t: [[midi, start s, dur s, flags, vel]]
  kit.phrase = (st, kind, notes, t, vel, o = {}) => {
    const n = notes.map(([m, s, d, f = '', v = 1]) => [m, +s.toFixed(3), +d.toFixed(3), f, v]);
    return play(st, getBuf(ctx, kind + JSON.stringify(n), (sr, r) => rPhrase(sr, r, kind, n)), t, vel, o);
  };
  kit.erhu = (st, notes, t, vel, o) => kit.phrase(st, 'erhu', notes, t, vel, o);
  kit.dizi = (st, notes, t, vel, o) => kit.phrase(st, 'dizi', notes, t, vel, o);
  // guzheng glissando (刮奏) through the given notes
  kit.gliss = (st, notes, t, step, vel) => notes.forEach((m, i) => kit.zheng(st, m, t + i * step, vel * (0.55 + 0.45 * i / Math.max(1, notes.length - 1))));
  // sustained chord of looped ensemble notes through one lowpass + envelope:
  // o.attack, o.release, o.cutoff, o.sweep = [[dt, freq], ...] (exponential ramps), o.q, o.curve = [[dt, gain], ...]
  kit.pad = (st, kind, notes, t, dur, vel, o = {}) => {
    const bufs = notes.map((m) => getBuf(ctx, `su${kind}${m}`, (sr, r) => rSustain(sr, r, kind, m)));
    if (kit.dry) return;
    const a = o.attack ?? 0.8, r = o.release ?? 1, end = t + dur + r;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.q ?? 0.6; f.frequency.setValueAtTime(o.cutoff ?? 2400, t);
    if (o.sweep) for (const [dt, fr] of o.sweep) f.frequency.exponentialRampToValueAtTime(fr, t + dt);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    if (a < 0.05) g.gain.linearRampToValueAtTime(vel, t + Math.max(a, 0.005)); else g.gain.setTargetAtTime(vel, t, a / 3);
    if (o.curve) for (const [dt, v] of o.curve) g.gain.linearRampToValueAtTime(v * vel, t + dt);
    g.gain.setValueAtTime(o.curve ? o.curve[o.curve.length - 1][1] * vel : vel, t + dur); g.gain.setTargetAtTime(0, t + dur, r / 4);
    f.connect(g); g.connect(st.in);
    const nv = 1 / Math.sqrt(notes.length);
    bufs.forEach((b) => {
      const s = ctx.createBufferSource(); s.buffer = b; s.loop = true;
      const ng = ctx.createGain(); ng.gain.value = nv; s.connect(ng); ng.connect(f);
      s.start(t, Math.random() * LOOP * 0.9); s.stop(end + 0.1); st.track(s);
    });
  };
  return kit;
}

// ---------------------------------------------------------------- mixer, reverbs and groups
const IRS = new Map();
function makeIR(ctx, sec, decay, bright) {
  const k = `${ctx.sampleRate}|${sec}|${decay}|${bright}`; if (IRS.has(k)) return IRS.get(k);
  const sr = ctx.sampleRate, n = Math.floor(sr * sec), pre = Math.floor(sr * 0.018), rnd = mulberry(99), b = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let lp = 0;
    for (let i = pre; i < n; i++) { const x = (i - pre) / (n - pre), cf = bright * Math.pow(1 - x, 1.5) + 0.04; lp += cf * ((rnd() * 2 - 1) - lp); d[i] = lp * Math.pow(1 - x, decay) * (1 + 1 / (cf * 6)); }
  }
  IRS.set(k, b); return b;
}
function softClip() { const n = 4096, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); c[i] = Math.sign(x) * (a < 0.85 ? a : 0.85 + 0.13 * Math.tanh((a - 0.85) / 0.13)); } return c; }

const isOffline = (ctx) => typeof ctx.startRendering === 'function';
export function createMixer(ctx, out, o = {}) {
  const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const input = gain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = o.thresh ?? -16; comp.knee.value = 8; comp.ratio.value = 2.5; comp.attack.value = 0.01; comp.release.value = 0.25;
  const makeup = gain(o.gain ?? 1), lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -2.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
  const clip = ctx.createWaveShaper(); clip.curve = softClip(); clip.oversample = '2x';
  input.connect(comp); comp.connect(makeup); makeup.connect(lim); lim.connect(clip); clip.connect(out);
  const hall = ctx.createConvolver(); hall.normalize = true; hall.buffer = makeIR(ctx, o.hallSec ?? 3.4, 2.6, 0.5);
  const roomV = ctx.createConvolver(); roomV.normalize = true; roomV.buffer = makeIR(ctx, 0.9, 3.2, 0.7);
  const hallRet = gain(o.hall ?? 0.9), roomRet = gain(o.room ?? 0.8);
  hall.connect(hallRet); hallRet.connect(input); roomV.connect(roomRet); roomRet.connect(input);
  const kit = createKit(ctx), offline = isOffline(ctx);

  // o.tap(name, node) (tests only) receives every strip output
  // a group: strips (channels) with level / pan / reverb sends, its own fade, its own event queue and voices
  function group(level = 1) {
    const dry = gain(level), hs = gain(level), rs = gain(level); dry.connect(input); hs.connect(hall); rs.connect(roomV);
    const voices = new Set(), strips = {}; let events = [], timer = null, dead = false;
    const G = {
      kit,
      strip(name, { gain: v = 1, pan = 0, hall: h = 0.25, room: r = 0 } = {}) {
        if (strips[name]) return strips[name];
        const inp = gain(v); let p = inp;
        if (pan) { p = ctx.createStereoPanner(); p.pan.value = pan; inp.connect(p); }
        p.connect(dry);
        if (h) { const s = gain(h); p.connect(s); s.connect(hs); }
        if (r) { const s = gain(r); p.connect(s); s.connect(rs); }
        const tap = o.tap || globalThis.__musicTap; if (tap) tap(name, p); // tests: measure each stem
        return (strips[name] = { in: inp, track: (s) => { voices.add(s); s.onended = () => voices.delete(s); } });
      },
      at(t, fn) { if (!dead) events.push([t, fn]); },
      // schedule queued events up to `ahead` seconds before they sound; feed(horizon) may queue more (endless pieces)
      go(ahead = offline ? Infinity : 3, feed = null) {
        const pump = () => {
          if (dead) return;
          const hz = ctx.currentTime + ahead;
          if (feed) feed(hz);
          events.sort((a, b) => a[0] - b[0]);
          let i = 0; while (i < events.length && events[i][0] < hz) events[i++][1]();
          events = events.slice(i);
          if (!events.length && !feed && timer) { clearInterval(timer); timer = null; }
        };
        pump();
        if (!offline && (events.length || feed)) timer = setInterval(pump, 250);
        return G;
      },
      // automate the group level: fn(AudioParam) is applied to the dry path and both reverb sends
      auto(fn) { for (const g of [dry, hs, rs]) fn(g.gain); },
      fade(to, dur) { const now = ctx.currentTime; for (const g of [dry, hs, rs]) { g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); g.gain.linearRampToValueAtTime(to, now + dur); } },
      stop(when = ctx.currentTime) {
        dead = true; events = []; if (timer) { clearInterval(timer); timer = null; }
        for (const s of [...voices]) { try { s.stop(when); } catch (e) { /* already stopped */ } }
      },
    };
    return G;
  }
  // warm-up group: runs a piece's schedule in idle time with the kit in dry mode, so its notes are rendered before they are needed
  function warm(build) {
    const evs = [], fake = { in: null, track() {} };
    const G = { kit, strip: () => fake, at: (t, fn) => evs.push([t, fn]), go() {}, auto() {}, fade() {}, stop() {} };
    build(G);
    evs.sort((a, b) => a[0] - b[0]); for (let i = 0; i < evs.length; i++) evs[i] = evs[i][1];
    const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 12 }), 30));
    const step = (dl) => { const t = performance.now(); while (evs.length && performance.now() - t < Math.min(14, dl.timeRemaining())) { kit.dry = true; try { evs.shift()(); } finally { kit.dry = false; } } if (evs.length) idle(step); };
    idle(step);
  }
  return { ctx, input, kit, group, warm, offline };
}

// ---------------------------------------------------------------- band: the standard set of strips for a piece, with queued note helpers
// every helper takes an absolute time t and queues the note on the group (scheduled once it is within the look-ahead)
export function band(G) {
  const k = G.kit, st = (n, o) => G.strip(n, o);
  const S = {
    erhu: st('erhu', { gain: 1.05, hall: 0.32, pan: 0.05 }), dizi: st('dizi', { gain: 0.75, hall: 0.42, pan: -0.12 }),
    zheng: st('zheng', { gain: 2.4, hall: 0.4, pan: -0.28 }), pipa: st('pipa', { gain: 2.4, hall: 0.3, pan: 0.3 }),
    keys: st('keys', { gain: 0.7, hall: 0.5, pan: 0.12 }), str: st('str', { gain: 1, hall: 0.45 }), hi: st('hi', { gain: 0.8, hall: 0.55 }),
    brass: st('brass', { gain: 0.9, hall: 0.38 }), choir: st('choir', { gain: 0.9, hall: 0.65 }),
    spic: st('spic', { gain: 0.55, hall: 0.18, room: 0.25 }), bass: st('bass', { gain: 0.6, hall: 0 }),
    taiko: st('taiko', { gain: 1, hall: 0.22, room: 0.3 }), toms: st('toms', { gain: 0.8, hall: 0.2, room: 0.3, pan: 0.1 }),
    kit: st('kit', { gain: 0.5, hall: 0.05, room: 0.12 }), hat: st('hat', { gain: 0.35, hall: 0.04, pan: 0.2 }),
    fx: st('fx', { gain: 0.9, hall: 0.3 }), hit: st('hit', { gain: 0.8, hall: 0.35, room: 0.2 }),
  };
  const at = (t, fn) => G.at(t, fn);
  // melody in beats: [[midi, beat, beats, flags, vel]] -> seconds
  const sec = (notes, beat) => notes.map(([m, b, d, f, v]) => [m, b * beat, d * beat, f, v]);
  return {
    S, at,
    zheng: (m, t, v, o) => at(t, () => k.zheng(S.zheng, m, t, v, o)),
    pipa: (m, t, v, o) => at(t, () => k.pipa(S.pipa, m, t, v, o)),
    piano: (m, t, v) => at(t, () => k.piano(S.keys, m, t, v)),
    spic: (m, t, v) => at(t, () => k.spic(S.spic, m, t, v)),
    bass: (m, t, dur, v, cut) => at(t, () => k.bass(S.bass, m, t, dur, v, cut)),
    erhu: (notes, t, beat, v) => at(t, () => k.erhu(S.erhu, sec(notes, beat), t, v)),
    dizi: (notes, t, beat, v) => at(t, () => k.dizi(S.dizi, sec(notes, beat), t, v)),
    gliss: (notes, t, step, v) => at(t, () => k.gliss(S.zheng, notes, t, step, v)),
    strings: (notes, t, dur, v, o) => at(t, () => k.pad(S.str, 'str', notes, t, dur, v, o)),
    high: (notes, t, dur, v, o) => at(t, () => k.pad(S.hi, 'str', notes, t, dur, v, o)),
    brass: (notes, t, dur, v, o) => at(t, () => k.pad(S.brass, 'brass', notes, t, dur, v, o)),
    choir: (notes, t, dur, v, o) => at(t, () => k.pad(S.choir, 'choir', notes, t, dur, v, o)),
    taiko: (size, t, v) => at(t, () => k.drum(S.taiko, 'taiko' + size, t, v)),
    tom: (f, t, v) => at(t, () => k.drum(S.toms, 'tom_' + f, t, v)),
    drum: (name, t, v) => at(t, () => k.drum(name === 'hat' || name === 'ohat' ? S.hat : S.kit, name, t, v)),
    hit: (t, v) => at(t, () => k.drum(S.hit, 'hit', t, v)),
    boom: (t, v) => at(t, () => k.drum(S.hit, 'boom', t, v)),
    gong: (t, v) => at(t, () => k.drum(S.hit, 'gong', t, v)),
    crash: (t, v) => at(t, () => k.drum(S.hat, 'crash', t, v)),
    braam: (m, t, v) => at(t, () => k.braam(S.fx, m, t, v)),
    riser: (t0, t1, v) => at(t0, () => k.riser(S.fx, t0, t1, v)),
    revCym: (t0, t1, v) => at(t0, () => k.riser(S.fx, t0, t1, v, true)),
    whoosh: (t, v) => at(t - 0.25, () => k.whoosh(S.fx, t, v)),
  };
}
