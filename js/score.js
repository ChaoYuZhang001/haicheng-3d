// Cinematic intro score, synthesized live with WebAudio (no audio files).
// 80 BPM in 4/4: one bar = 3 s. Six bars (18 s) plus a finale hit, matched to the three flyover shots.
// Progression D minor: Dm | Bb || Dm | C || Bb | C || Dm (the "epic" i-VI-VII loop),
// with an erhu-style lead and guzheng glissandi on the pentatonic scale for a Chinese colour.
const BEAT = 0.75, BAR = 3;
export const SCORE_LENGTH = 6 * BAR;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function makeIR(ctx, seconds = 3.4, decay = 2.8) {
  const n = Math.floor(ctx.sampleRate * seconds), ir = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
  }
  return ir;
}
function makeNoise(ctx) {
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

export function createScore(ctx, out) {
  const noise = makeNoise(ctx), ir = makeIR(ctx);
  // every source joins the set of the cue being scheduled, and leaves it when it ends, so a cue can be stopped on its own
  let sink = new Set();
  const track = (n) => { const set = sink; set.add(n); n.onended = () => set.delete(n); return n; };
  // master chain: glue compressor -> safety limiter -> out
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12; comp.knee.value = 10; comp.ratio.value = 2.5; comp.attack.value = 0.004; comp.release.value = 0.25;
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.1;
  const makeup = ctx.createGain(); makeup.gain.value = 1.1;
  comp.connect(makeup); makeup.connect(lim); lim.connect(out);

  // a bus = fade-able output with its own reverb, so a skip can fade everything already scheduled
  function bus() {
    const o = ctx.createGain(); o.connect(comp);
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    verb.connect(wet); wet.connect(o);
    return { out: o, verb };
  }
  function route(node, b, send) {
    node.connect(b.out);
    const s = ctx.createGain(); s.gain.value = send; node.connect(s); s.connect(b.verb);
  }
  function osc(type, freq, t, end, detune = 0) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune;
    o.start(t); o.stop(end); return track(o);
  }
  function noiseSrc(t, end) {
    const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true;
    s.start(t, Math.random() * 1.5); s.stop(end); return track(s);
  }
  function filt(type, f, q = 0.7, gain = 0) { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.gain.value = gain; return n; }
  function env(g, t, a, peak, hold, r) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + Math.max(0, hold));
    g.gain.linearRampToValueAtTime(0, t + a + Math.max(0, hold) + r);
  }

  // ---------------------------------------------------------------- instruments
  function strings(b, notes, t, dur, vol, o = {}) {
    const a = o.attack ?? 1, r = o.release ?? 1.2, end = t + dur + r + 0.1;
    const f = filt('lowpass', o.cutoff ?? 1800, 0.5), g = ctx.createGain(), mix = ctx.createGain();
    mix.gain.value = 0.5 / Math.sqrt(notes.length * 3);
    for (const m of notes) for (const d of [-9, 0, 9]) osc('sawtooth', mtof(m), t, end, d + (Math.random() - 0.5) * 4).connect(mix);
    mix.connect(f); f.connect(g); env(g, t, a, vol, dur - a, r);
    route(g, b, o.send ?? 0.6);
  }
  function brass(b, notes, t, dur, vol, o = {}) {
    const a = o.attack ?? 0.3, r = o.release ?? 0.7, end = t + dur + r + 0.1;
    const f = filt('lowpass', 250, 1.1), g = ctx.createGain(), mix = ctx.createGain();
    mix.gain.value = 0.55 / Math.sqrt(notes.length * 2);
    for (const m of notes) for (const d of [-5, 5]) osc('sawtooth', mtof(m), t, end, d).connect(mix);
    f.frequency.setValueAtTime(250, t);
    f.frequency.exponentialRampToValueAtTime(o.bright ?? 2400, t + a);
    f.frequency.setTargetAtTime(1100, t + a, 0.6);
    mix.connect(f); f.connect(g); env(g, t, a, vol, dur - a, r);
    route(g, b, o.send ?? 0.45);
  }
  function cello(b, m, t, dur, vol) {
    const f = filt('lowpass', 750, 1), g = ctx.createGain();
    osc('sawtooth', mtof(m), t, t + dur + 0.2).connect(f); f.connect(g);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(vol * 0.3, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.08);
    route(g, b, 0.3);
  }
  function taiko(b, t, vol, pitch = 1) {
    const g = ctx.createGain(), o = osc('sine', 125 * pitch, t, t + 1.2);
    o.frequency.setValueAtTime(125 * pitch, t); o.frequency.exponentialRampToValueAtTime(46 * pitch, t + 0.28);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    o.connect(g); route(g, b, 0.5);
    const n = noiseSrc(t, t + 0.25), nf = filt('lowpass', 900, 0.8), ng = ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.55, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    n.connect(nf); nf.connect(ng); route(ng, b, 0.45);
  }
  function gong(b, t, vol) {
    const parts = [[130.8, 1], [180.5, 0.6], [251, 0.5], [358, 0.35], [481, 0.25], [640, 0.18], [903, 0.1]];
    parts.forEach(([f, a], i) => {
      const g = ctx.createGain(), o = osc('sine', f, t, t + 6.5);
      o.frequency.setValueAtTime(f * 0.985, t); o.frequency.linearRampToValueAtTime(f, t + 1.4);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * a * 0.5, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 6 * (1 - i * 0.08));
      o.connect(g); route(g, b, 0.7);
    });
    const n = noiseSrc(t, t + 0.6), nf = filt('bandpass', 2200, 1.2), ng = ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.35, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    n.connect(nf); nf.connect(ng); route(ng, b, 0.8);
  }
  function boom(b, t, vol) { // cinematic low hit ("braam")
    const g = ctx.createGain(), o = osc('sine', 62, t, t + 3.2);
    o.frequency.setValueAtTime(62, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.8);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 3);
    o.connect(g); route(g, b, 0.3);
    const bf = filt('lowpass', 240, 1.5), bg = ctx.createGain();
    for (const d of [-12, 0, 12]) osc('sawtooth', mtof(26), t, t + 2.6, d).connect(bf);
    bf.frequency.setValueAtTime(500, t); bf.frequency.exponentialRampToValueAtTime(120, t + 2);
    bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(vol * 0.35, t + 0.02); bg.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
    bf.connect(bg); route(bg, b, 0.4);
    const n = noiseSrc(t, t + 0.8), nf = filt('lowpass', 380, 0.7), ng = ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.5, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    n.connect(nf); nf.connect(ng); route(ng, b, 0.5);
  }
  function riser(b, t0, t1, vol) {
    const n = noiseSrc(t0, t1 + 0.05), f = filt('bandpass', 400, 3.5), g = ctx.createGain();
    f.frequency.setValueAtTime(400, t0); f.frequency.exponentialRampToValueAtTime(7000, t1);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t1 - 0.02); g.gain.linearRampToValueAtTime(0, t1);
    n.connect(f); f.connect(g); route(g, b, 0.5);
    const s = osc('sine', 180, t0, t1 + 0.05), sg = ctx.createGain();
    s.frequency.setValueAtTime(180, t0); s.frequency.exponentialRampToValueAtTime(1400, t1);
    sg.gain.setValueAtTime(0.0001, t0); sg.gain.exponentialRampToValueAtTime(vol * 0.12, t1 - 0.02); sg.gain.linearRampToValueAtTime(0, t1);
    s.connect(sg); route(sg, b, 0.6);
  }
  function revCymbal(b, t0, t1, vol) {
    const n = noiseSrc(t0, t1 + 0.05), f = filt('highpass', 4500, 0.7), g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t1 - 0.01); g.gain.linearRampToValueAtTime(0, t1);
    n.connect(f); f.connect(g); route(g, b, 0.3);
  }
  function pluck(b, m, t, vol, bend = false) { // guzheng-like
    const f = filt('lowpass', 5000, 1.2), g = ctx.createGain(), end = t + 2;
    const o1 = osc('triangle', mtof(m), t, end), o2 = osc('sawtooth', mtof(m), t, end, 4), m2 = ctx.createGain(); m2.gain.value = 0.3;
    o1.connect(f); o2.connect(m2); m2.connect(f);
    if (bend) for (const o of [o1, o2]) { o.frequency.setValueAtTime(mtof(m), t + 0.3); o.frequency.linearRampToValueAtTime(mtof(m + 2), t + 0.5); o.frequency.linearRampToValueAtTime(mtof(m), t + 0.9); }
    f.frequency.setValueAtTime(5000, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.4);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    f.connect(g); route(g, b, 0.55);
  }
  function gliss(b, t, notes, vol) { notes.forEach((m, i) => pluck(b, m, t + i * 0.055, vol * (0.6 + 0.4 * i / notes.length))); }
  // bowed lead (erhu) or flute (dizi): one continuous voice with portamento and delayed vibrato
  function lead(b, notes, vol, kind = 'erhu') {
    const t0 = notes[0][1], last = notes[notes.length - 1], tEnd = last[1] + last[2];
    const g = ctx.createGain(), lfo = osc('sine', kind === 'erhu' ? 5.6 : 5, t0, tEnd + 1.5), depth = ctx.createGain();
    depth.gain.value = 0; lfo.connect(depth);
    const oscs = kind === 'erhu' ? [osc('sawtooth', mtof(notes[0][0]), t0, tEnd + 1.5), osc('sawtooth', mtof(notes[0][0]), t0, tEnd + 1.5, 7)]
      : [osc('sine', mtof(notes[0][0]), t0, tEnd + 1.5), osc('triangle', mtof(notes[0][0]), t0, tEnd + 1.5)];
    let chain;
    if (kind === 'erhu') {
      const hp = filt('highpass', 280, 0.7), p1 = filt('peaking', 1150, 1.6, 9), p2 = filt('peaking', 2600, 2, 4), lp = filt('lowpass', 5200, 0.7);
      hp.connect(p1); p1.connect(p2); p2.connect(lp); lp.connect(g); chain = hp;
    } else {
      const lp = filt('lowpass', 3200, 0.7); lp.connect(g); chain = lp;
      const n = noiseSrc(t0, tEnd + 1.5), nf = filt('bandpass', mtof(notes[0][0]) * 2, 6), ng = ctx.createGain(); ng.gain.value = 0.25;
      n.connect(nf); nf.connect(ng); ng.connect(g);
    }
    const mixGain = ctx.createGain(); mixGain.gain.value = kind === 'erhu' ? 0.5 : 0.6; mixGain.connect(chain);
    oscs.forEach((o, i) => { depth.connect(o.detune); if (i === 1 && kind !== 'erhu') { const h = ctx.createGain(); h.gain.value = 0.25; o.connect(h); h.connect(mixGain); } else o.connect(mixGain); });
    g.gain.setValueAtTime(0, t0);
    notes.forEach(([m, t, d], i) => {
      for (const o of oscs) { if (i === 0) o.frequency.setValueAtTime(mtof(m), t); else o.frequency.setTargetAtTime(mtof(m), t, 0.045); }
      depth.gain.setTargetAtTime(0, t, 0.03); depth.gain.setTargetAtTime(kind === 'erhu' ? 32 : 18, t + 0.28, 0.25);
      g.gain.setTargetAtTime(vol * 0.7, t, 0.02); g.gain.setTargetAtTime(vol, t + 0.06, 0.15);
    });
    g.gain.setTargetAtTime(0, tEnd, 0.35);
    route(g, b, kind === 'erhu' ? 0.5 : 0.7);
  }
  function choir(b, notes, t, dur, vol, o = {}) {
    const a = o.attack ?? 1, r = o.release ?? 1.5, end = t + dur + r + 0.1;
    const mix = ctx.createGain(), g = ctx.createGain(), lfo = osc('sine', 5, t, end), dep = ctx.createGain();
    dep.gain.value = 12; lfo.connect(dep); mix.gain.value = 0.6 / Math.sqrt(notes.length * 2);
    for (const m of notes) for (const d of [-6, 6]) { const s = osc('sawtooth', mtof(m), t, end, d); dep.connect(s.detune); s.connect(mix); }
    for (const [f, q, gg] of [[800, 6, 1], [1150, 6, 0.5], [2900, 8, 0.2]]) { const bp = filt('bandpass', f, q), fg = ctx.createGain(); fg.gain.value = gg * 3; mix.connect(bp); bp.connect(fg); fg.connect(g); }
    env(g, t, a, vol, dur - a, r);
    route(g, b, 0.8);
  }
  function shimmer(b, notes, t, dur, vol) {
    const g = ctx.createGain();
    for (const m of notes) osc('sine', mtof(m), t, t + dur + 2).connect(g);
    env(g, t, 2.5, vol / notes.length, dur - 2.5, 2);
    route(g, b, 0.9);
  }

  // ---------------------------------------------------------------- arrangement
  const PENTA = [62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86];
  function finale(b, t, scale = 1) {
    boom(b, t, 1.25 * scale); gong(b, t + 0.01, 0.6 * scale);
    taiko(b, t, 1.0 * scale, 0.7); taiko(b, t + 0.012, 0.7 * scale, 1.1);
    brass(b, [38, 45, 50, 57, 62, 65], t, 3.2, 0.42 * scale, { attack: 0.06, release: 2.2, bright: 3200 });
    strings(b, [50, 57, 62, 65, 69, 74], t, 3.5, 0.34 * scale, { attack: 0.05, release: 3, cutoff: 3200 });
    choir(b, [62, 65, 69], t, 3.5, 0.2 * scale, { attack: 0.08, release: 2.5 });
    gliss(b, t + 0.05, PENTA.slice(3), 0.12 * scale);
  }

  function schedule(t0, b) {
    const T = (bar, beat = 0) => t0 + bar * BAR + beat * BEAT;
    // --- A: 黄浦江 · 陆家嘴 (bars 0-1): drone, slow swell, flute
    boom(b, T(0), 0.45); gong(b, T(0) + 0.02, 0.22);
    gliss(b, T(0) + 0.15, [62, 65, 67, 69, 72, 74], 0.13); pluck(b, 74, T(0) + 0.7, 0.16, true);
    strings(b, [38, 50], T(0), 6, 0.3, { attack: 2.5, cutoff: 900 });
    strings(b, [62, 65, 69], T(0) + 0.4, 2.6, 0.2, { attack: 2, release: 0.9, cutoff: 1400 });
    strings(b, [58, 62, 65], T(1), 2.9, 0.22, { attack: 0.8, release: 0.6, cutoff: 1600 });
    shimmer(b, [86, 93], T(0), 6, 0.05);
    lead(b, [[69, T(1, 0), 1.5], [72, T(1, 2), 0.75], [74, T(1, 3), 0.8]], 0.12, 'dizi');
    riser(b, T(1, 1), T(2), 0.22);
    // --- B: 老城厢 · 豫园 (bars 2-3): drums, ostinato, erhu theme
    boom(b, T(2), 0.7); taiko(b, T(2), 1, 0.8);
    gliss(b, T(2) + 0.1, [69, 72, 74, 77, 79, 81], 0.1);
    const taikoA = [[0, 1], [3, 0.5], [4, 0.8], [6, 0.6], [7, 0.4]];
    const taikoB = [[0, 1], [2, 0.5], [3, 0.6], [4, 0.9], [5, 0.4], [6, 0.7], [7, 0.55]];
    const osti = [0, 0, 12, 0, 0, 7, 12, 0];
    [[2, 38], [3, 36]].forEach(([bar, root]) => {
      for (const [e, v] of taikoA) if (!(bar === 2 && e === 0)) taiko(b, T(bar, e / 2), 0.55 * v, e % 4 === 0 ? 0.85 : 1.15);
      osti.forEach((iv, e) => cello(b, root + iv, T(bar, e / 2), 0.34, 0.2));
    });
    strings(b, [50, 57, 62, 65], T(2), 2.9, 0.22, { attack: 0.4, release: 0.5, cutoff: 2000 });
    strings(b, [48, 55, 60, 64], T(3), 2.9, 0.22, { attack: 0.4, release: 0.6, cutoff: 2000 });
    lead(b, [[74, T(2, 0), 1.5], [72, T(2, 2), 0.75], [69, T(2, 3), 0.75], [67, T(3, 0), 1.5], [69, T(3, 2), 1.4]], 0.2, 'erhu');
    revCymbal(b, T(3, 2), T(4), 0.16); riser(b, T(3, 1), T(4), 0.18);
    // --- C: 南京路 (bars 4-5): full ensemble, brass, choir, erhu climbs
    boom(b, T(4), 0.8); gong(b, T(4), 0.3); taiko(b, T(4), 1, 0.75);
    gliss(b, T(4) + 0.1, [74, 77, 79, 81, 84, 86], 0.1);
    [[4, 34], [5, 36]].forEach(([bar, root]) => {
      for (const [e, v] of taikoB) if (!(bar === 4 && e === 0) && !(bar === 5 && e >= 6)) taiko(b, T(bar, e / 2), 0.6 * v, e % 4 === 0 ? 0.8 : 1.15);
      osti.forEach((iv, e) => { if (!(bar === 5 && e >= 6)) cello(b, root + iv, T(bar, e / 2), 0.32, 0.24); });
    });
    for (let k = 0; k < 5; k++) taiko(b, T(5, 2.5) + k * BEAT / 5, 0.16 + k * 0.05, 1.25); // short roll, then a breath before the hit
    strings(b, [46, 58, 62, 65, 70], T(4), 2.9, 0.26, { attack: 0.3, release: 0.4, cutoff: 2800 });
    strings(b, [48, 60, 64, 67, 72], T(5), 2.4, 0.28, { attack: 0.3, release: 0.15, cutoff: 3000 });
    brass(b, [46, 53, 58, 62], T(4), 2.8, 0.28, { attack: 0.5, release: 0.3 });
    brass(b, [48, 55, 60, 64], T(5), 2.4, 0.32, { attack: 0.4, release: 0.12, bright: 2800 });
    choir(b, [62, 65, 70], T(4), 2.8, 0.13, { attack: 0.8, release: 0.3 });
    choir(b, [64, 67, 72], T(5), 2.4, 0.15, { attack: 0.5, release: 0.15 });
    lead(b, [[77, T(4, 0), 1.5], [79, T(4, 2), 0.75], [81, T(4, 3), 0.75], [84, T(5, 0), 1.5], [81, T(5, 2), 0.7]], 0.22, 'erhu');
    lead(b, [[86, T(6), 2.8]], 0.2, 'erhu');
    riser(b, T(5, 0), T(6) - 0.1, 0.14); revCymbal(b, T(5, 2), T(6) - 0.05, 0.12);
    // --- finale on the cut to gameplay
    finale(b, T(6));
  }

  function stopAll(set, when) {
    for (const s of [...set]) { try { s.stop(when); } catch (e) { /* already stopped */ } }
  }

  // ---------------------------------------------------------------- main-menu theme
  // A calm loop built from the intro's motifs: string pad, guzheng arpeggios, a heartbeat drum,
  // and dizi / erhu phrases. 75 BPM, 8 bars = 25.6 s per pass; bars are scheduled ~3 s ahead so it loops seamlessly.
  const MB = 0.8, MBAR = 4 * MB, MLOOP = 8 * MBAR;
  const MCHORDS = [ // [bass, pad voicing, arpeggio tones]
    [38, [57, 62, 65, 69], [62, 65, 69, 74]], // Dm
    [34, [58, 62, 65, 70], [58, 62, 65, 70]], // Bb
    [41, [57, 60, 65, 69], [60, 65, 69, 72]], // F
    [36, [55, 60, 64, 67], [60, 64, 67, 72]], // C
    [38, [57, 62, 65, 69], [62, 65, 69, 74]], // Dm
    [34, [58, 62, 65, 70], [58, 62, 65, 70]], // Bb
    [43, [55, 58, 62, 67], [55, 62, 67, 70]], // Gm
    [33, [57, 61, 64, 69], [57, 61, 64, 69]], // A (leads back to Dm)
  ];
  const ARP = [[0, -1, 1, 2, -1, 3, 2, 1], [0, 2, -1, 1, 3, -1, 2, -1]];
  // [midi, start beat, length in beats] over bars 0-3 (dizi) and bars 4-7 (erhu)
  const DIZI = [[62, 0, 1], [65, 1, 1], [69, 2, 2], [67, 4, 2], [65, 6, 1], [62, 7, 1], [65, 8, 1], [69, 9, 1], [72, 10, 2], [74, 12, 3], [72, 15, 1]];
  const ERHU = [[69, 16, 2], [72, 18, 1], [74, 19, 1], [77, 20, 2], [74, 22, 1], [72, 23, 1], [70, 24, 1.5], [69, 25.5, 0.5], [67, 26, 2], [73, 28, 1], [69, 29, 2.6]];
  function sub(b, m, t, dur, vol) { // soft bass: sine plus a filtered octave so small speakers still carry it
    const g = ctx.createGain(), f = filt('lowpass', 420, 0.7);
    osc('sine', mtof(m), t, t + dur + 1.2).connect(g);
    const o2 = osc('triangle', mtof(m + 12), t, t + dur + 1.2), g2 = ctx.createGain(); g2.gain.value = 0.35; o2.connect(g2); g2.connect(f); f.connect(g);
    env(g, t, 0.25, vol, dur - 0.25, 1);
    route(g, b, 0.25);
  }
  // one bar of pass n; scheduling bar by bar keeps few not-yet-started nodes in the graph
  function menuBar(b, tb, n, bar) {
    const [bass, pad, arp] = MCHORDS[bar];
    const phrase = (notes, t0, kind, vol) => lead(b, notes.map(([m, s, d]) => [m, t0 + s * MB, d * MB]), vol, kind);
    if (bar === 0) {
      if (n === 0) { boom(b, tb, 0.3); gong(b, tb + 0.02, 0.14); } else gong(b, tb, 0.08);
      shimmer(b, [81, 86], tb, MLOOP - 2, 0.035);
      if (n > 0 && n % 3 !== 2) phrase(DIZI, tb, 'dizi', 0.1);
    }
    if (bar === 4) phrase(ERHU, tb - 16 * MB, 'erhu', 0.13); // ERHU beats count from the start of the pass
    strings(b, pad, tb, MBAR, 0.12, { attack: 1.1, release: 1.6, cutoff: 1100, send: 0.8 });
    sub(b, bass, tb, MBAR - 0.2, 0.16);
    ARP[(bar + n) % 2].forEach((k, e) => { if (k >= 0) pluck(b, arp[k] + (e > 3 && bar % 4 === 3 ? 12 : 0), tb + e * MB / 2, 0.055 + (e === 0 ? 0.02 : 0)); });
    if (n > 0 || bar >= 4) { taiko(b, tb, 0.2, 0.7); taiko(b, tb + 0.27, 0.11, 0.78); } // heartbeat
    if (bar === 7) gliss(b, tb + 3 * MB, [69, 72, 74, 77, 79, 81], 0.06); // lead-in to the next pass
  }

  return {
    // looping menu theme: fades in, returns { stop(fade) }. `ahead` = seconds scheduled in advance (offline tests pass a large value)
    menu(ahead = 3) {
      const b = bus(), set = new Set(), g = b.out.gain, t = ctx.currentTime + 0.1;
      g.setValueAtTime(0, t); g.linearRampToValueAtTime(0.55, t + 2.5);
      let n = 0, bar = 0, next = t;
      const pump = () => {
        while (next < ctx.currentTime + ahead) { sink = set; menuBar(b, next, n, bar); next += MBAR; if (++bar === 8) { bar = 0; n++; } }
      };
      pump();
      const timer = setInterval(pump, 500);
      return {
        stop(fade = 1) {
          clearInterval(timer);
          const now = ctx.currentTime;
          g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + fade);
          stopAll(set, now + fade + 0.05);
        },
      };
    },
    play(t0) {
      const main = bus(), set = new Set();
      sink = set;
      // section dynamics: quiet opening, build through the drums, full ensemble, loudest on the finale hit
      const g = main.out.gain;
      g.setValueAtTime(0.32, t0);
      g.linearRampToValueAtTime(0.42, t0 + 2 * BAR - 0.05); g.linearRampToValueAtTime(0.6, t0 + 2 * BAR);
      g.linearRampToValueAtTime(0.66, t0 + 4 * BAR - 0.05); g.linearRampToValueAtTime(0.8, t0 + 4 * BAR);
      g.linearRampToValueAtTime(0.86, t0 + 6 * BAR - BEAT * 1.4); g.linearRampToValueAtTime(0.4, t0 + 6 * BAR - 0.08); g.linearRampToValueAtTime(1.2, t0 + 6 * BAR);
      schedule(t0, main);
      return {
        t0,
        now: () => ctx.currentTime - t0,
        // skip: fade what was scheduled, and land a short finale hit right away
        skip() {
          const now = ctx.currentTime;
          if (now > t0 + SCORE_LENGTH - 0.3) return; // finale already playing
          main.out.gain.cancelScheduledValues(now); main.out.gain.setValueAtTime(main.out.gain.value, now); main.out.gain.linearRampToValueAtTime(0, now + 0.35);
          stopAll(set, now + 0.4); // stop everything still queued once the fade is done
          sink = new Set(); finale(bus(), now + 0.05, 0.7);
        },
      };
    },
  };
}
