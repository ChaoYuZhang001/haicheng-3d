// Cinematic intro score and main-menu theme, played on the sampled-in-code instruments of instruments.js.
// Intro: 80 BPM in 4/4, one bar = 3 s. Six bars (18 s) plus a finale hit, matched to the three flyover shots
// (cuts on the downbeats at 6 s and 12 s, the title on the hit at 18 s).
// Harmony D minor: Dm | Bb || Dm | C || Bb | C || Dm, melody on the D yu pentatonic (D F G A C) with E / Bb as passing tones.
// The same main theme (海城主题) runs through the intro, the menu and the trailer.
import { createMixer, band } from './instruments.js';

const BEAT = 0.75, BAR = 3;
export const SCORE_LENGTH = 6 * BAR;

// main theme, in beats: [midi, start, length, flags, velocity] (flags: a accent, g grace note, v deep vibrato, s slide in)
export const THEME_A = [[74, 0, 1.5], [77, 1.5, 0.5], [79, 2, 1], [81, 3, 1], [84, 4, 1.5, 'a'], [81, 5.5, 0.5], [79, 6, 1, 'g'], [77, 7, 1]];
export const THEME_B = [[79, 8, 1.5], [81, 9.5, 0.5], [77, 10, 1], [74, 11, 1], [72, 12, 1, 'g'], [74, 13, 3, 'v']];
export const THEME_B2 = [[79, 8, 1.5], [81, 9.5, 0.5], [84, 10, 1], [86, 11, 1, 'a'], [84, 12, 0.5], [81, 12.5, 0.5], [79, 13, 0.5], [81, 13.5, 0.5], [86, 14, 2, 'sv']];
export const shift = (notes, beats = 0, semis = 0, vel = 1) => notes.map(([m, b, d, f = '', v = 1]) => [m + semis, b + beats, d, f, v * vel]);

const DM = [50, 57, 62, 65, 69], BB = [50, 58, 62, 65], C = [48, 55, 60, 64, 67];

export function createScore(ctx, out) {
  const mx = createMixer(ctx, out, { gain: 1.05, thresh: -15 });

  // ---------------------------------------------------------------- intro
  function finale(B, t, s = 1) {
    B.hit(t, 0.95 * s); B.boom(t, 0.7 * s); B.gong(t + 0.01, 0.45 * s); B.crash(t, 0.35 * s);
    B.taiko(0, t, 0.9 * s); B.taiko(1, t + 0.012, 0.6 * s);
    B.brass([38, 45, 50, 57, 62, 65], t, 2.6, 0.62 * s, { attack: 0.03, release: 2.4, cutoff: 3600, sweep: [[2.5, 1100]] });
    B.strings([50, 57, 62, 65, 69, 74], t, 2.8, 0.55 * s, { attack: 0.03, release: 3, cutoff: 5500, sweep: [[3, 2000]] });
    B.high([81, 86, 93], t + 0.1, 2.6, 0.22 * s, { attack: 0.6, release: 2.5, cutoff: 7000 });
    B.choir([62, 65, 69, 74], t, 2.6, 0.32 * s, { attack: 0.1, release: 2.6 });
    B.gliss([62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86], t + 0.06, 0.045, 0.5 * s);
    B.erhu([[86, 0, 3.2, 'v']], t + 0.05, 1, 0.55 * s);
  }
  function intro(B, t0) {
    const T = (bar, beat = 0) => t0 + bar * BAR + beat * BEAT;
    // --- A: 黄浦江 · 陆家嘴 (bars 0-1): low strings swell out of a soft hit, guzheng sweep, the dizi states the head of the theme
    B.boom(T(0), 0.45); B.gong(T(0) + 0.02, 0.2);
    B.gliss([62, 65, 67, 69, 72, 74, 77, 79], T(0) + 0.12, 0.07, 0.42);
    B.zheng(79, T(0, 2.5), 0.5, { bend: 2, bendAt: 0.35 }); B.zheng(74, T(0, 3.5), 0.34);
    B.strings([38, 50], T(0), 5.7, 0.5, { attack: 2.4, release: 1, cutoff: 600, sweep: [[5.5, 1400]] });
    B.strings([57, 62, 65, 69], T(0) + 0.3, 2.7, 0.3, { attack: 1.8, release: 1, cutoff: 1400 });
    B.strings([58, 62, 65, 70], T(1), 2.9, 0.34, { attack: 0.8, release: 0.8, cutoff: 1700 });
    B.high([81, 86], T(0), 5.6, 0.12, { attack: 2.5, release: 1.2, cutoff: 6000 });
    B.piano(38, T(0), 0.5); B.piano(50, T(0), 0.32); B.piano(34, T(1), 0.45); B.piano(46, T(1), 0.3);
    B.dizi([[69, 0, 1.5], [72, 1.5, 0.5], [74, 2, 1.8, 'v']], T(1), BEAT, 0.42);
    B.riser(T(1, 1), T(2) - 0.03, 0.22);
    // --- B: 老城厢 · 豫园 (bars 2-3): taiko and spiccato strings drive, the erhu takes the theme
    B.hit(T(2), 0.45); B.taiko(0, T(2), 0.85);
    B.gliss([69, 72, 74, 77, 79, 81], T(2) + 0.08, 0.05, 0.32);
    const taikoA = [[0, 1], [3, 0.5], [4, 0.8], [6, 0.6], [7, 0.4]], taikoB = [[0, 1], [2, 0.5], [3, 0.6], [4, 0.9], [5, 0.4], [6, 0.7], [7, 0.55]];
    const osti = [0, 12, 7, 12, 0, 7, 12, 7];
    [[2, 50, DM], [3, 48, C]].forEach(([bar, root, ch]) => {
      for (const [e, v] of taikoA) if (!(bar === 2 && e === 0)) B.taiko(e % 4 === 0 ? 1 : 2, T(bar, e / 2), 0.62 * v);
      osti.forEach((iv, e) => B.spic(root + iv, T(bar, e / 2), e % 4 === 0 ? 0.55 : 0.38));
      B.strings(ch, T(bar), 2.9, 0.34, { attack: 0.35, release: 0.6, cutoff: 2200 });
      B.strings([root - 12], T(bar), 2.9, 0.3, { attack: 0.2, release: 0.5, cutoff: 900 });
    });
    B.erhu(THEME_A, T(2), BEAT, 0.6);
    B.revCym(T(3, 2), T(4) - 0.02, 0.2); B.riser(T(3, 1), T(4) - 0.03, 0.18);
    // --- C: 南京路 (bars 4-5): full ensemble, horns and choir, the erhu climbs an octave; a roll, a breath, the hit
    B.hit(T(4), 0.6); B.gong(T(4), 0.25); B.taiko(0, T(4), 0.9); B.crash(T(4), 0.25);
    B.gliss([74, 77, 79, 81, 84, 86], T(4) + 0.08, 0.05, 0.32);
    [[4, 46, [46, 58, 62, 65, 70]], [5, 48, [48, 60, 64, 67, 72]]].forEach(([bar, root, ch]) => {
      for (const [e, v] of taikoB) if (!(bar === 4 && e === 0) && !(bar === 5 && e >= 6)) B.taiko(e % 4 === 0 ? 1 : 2, T(bar, e / 2), 0.68 * v);
      osti.forEach((iv, e) => { if (!(bar === 5 && e >= 6)) B.spic(root + iv, T(bar, e / 2), e % 4 === 0 ? 0.6 : 0.42); });
      const last = bar === 5;
      B.strings(ch, T(bar), last ? 2.4 : 2.9, 0.4, { attack: 0.25, release: last ? 0.15 : 0.5, cutoff: 3200 });
      B.brass(ch.slice(0, 4), T(bar), last ? 2.4 : 2.8, 0.42, { attack: 0.45, release: last ? 0.12 : 0.4, cutoff: 1400, sweep: [[0.6, 2600]] });
      B.choir(ch.slice(2).map((m) => m + 12), T(bar), last ? 2.4 : 2.8, 0.2, { attack: 0.7, release: last ? 0.15 : 0.4 });
      B.strings([root - 12, root], T(bar), last ? 2.4 : 2.9, 0.34, { attack: 0.1, release: last ? 0.12 : 0.4, cutoff: 1100 });
    });
    for (let k = 0; k < 6; k++) B.taiko(2, T(5, 2.4) + k * 0.1, 0.25 + k * 0.07); // short roll, then a breath before the hit
    B.high([86, 89], T(4), 5.3, 0.14, { attack: 1.2, release: 0.15, cutoff: 7000 });
    B.erhu([[77, 0, 1], [79, 1, 0.5], [81, 1.5, 0.5], [84, 2, 2, 'a'], [86, 4, 1.5, 'v'], [84, 5.5, 0.5], [81, 6, 0.5], [84, 6.5, 0.5], [86, 7, 0.55]], T(4), BEAT, 0.66);
    B.riser(T(5, 0), T(6) - 0.12, 0.18); B.revCym(T(5, 2), T(6) - 0.06, 0.2);
    finale(B, T(6));
  }

  // ---------------------------------------------------------------- main-menu theme
  // 75 BPM, 16 bars = 51.2 s per pass, scheduled a few seconds ahead so it loops seamlessly:
  //   A (bars 0-3) guzheng arpeggios and string pad, the dizi enters with the second half of the theme
  //   B (4-7)  erhu plays the theme over a heartbeat drum      C (8-11) development: dizi and pipa tremolo over Bb C Am Dm
  //   D (12-15) erhu theme up high with horns and taiko, the second ending, a guzheng sweep back to the top
  const MB = 0.8, MBAR = 4 * MB, MBARS = 16;
  const CH = { // [low string root, pad voicing, guzheng tones]
    Dm: [38, [50, 57, 62, 65, 69], [62, 65, 69, 74, 77]], Bb: [34, [50, 58, 62, 65], [58, 62, 65, 70, 74]],
    F: [41, [53, 57, 60, 65], [60, 65, 69, 72, 77]], C: [36, [48, 55, 60, 62, 67], [60, 64, 67, 72, 74]],
    Am: [45, [52, 57, 60, 64], [57, 60, 64, 69, 72]],
  };
  const PROG = ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'F', 'C', 'Bb', 'C', 'Am', 'Dm', 'Dm', 'Bb', 'F', 'C'];
  const ARP = [[0, 2, 4, 3, 1, 3, 2, 4], [0, 1, 2, 4, -1, 3, 2, 1], [0, -1, 2, 3, 4, -1, 3, 2]];
  const DEV = [[77, 0, 2], [74, 2, 1], [72, 3, 1], [76, 4, 1.5], [74, 5.5, 0.5], [72, 6, 2], [72, 8, 1], [76, 9, 1], [79, 10, 2, 'v'], [77, 12, 1], [76, 13, 0.5], [74, 13.5, 2.5, 'v']];
  function menuBar(B, tb, n, bar) {
    const [low, pad, arp] = CH[PROG[bar]], sec = bar >> 2, last = bar === MBARS - 1;
    const beat = (b) => tb + b * MB;
    // bed: string pad, low strings, piano roots on the downbeat
    B.strings(pad, tb, MBAR, sec === 3 ? 0.3 : 0.22, { attack: 1, release: 1.4, cutoff: sec === 3 ? 2200 : 1300 });
    B.strings([low, low + 12], tb, MBAR, 0.24, { attack: 0.4, release: 1.2, cutoff: 700 });
    if (sec !== 1 || bar % 2 === 0) B.piano(low + 12, tb, 0.3);
    // guzheng arpeggio (8ths), thinner under the erhu
    const pat = ARP[(bar + n) % 3];
    pat.forEach((k, e) => { if (k >= 0 && !(sec === 1 && e % 2)) B.zheng(arp[k] + (e > 4 && bar % 4 === 3 ? 12 : 0), beat(e / 2), (e === 0 ? 0.36 : 0.26) * (sec === 1 ? 0.8 : 1)); });
    if (bar % 4 === 1 && sec !== 1) B.zheng(79, beat(3), 0.32, { bend: 2, bendAt: 0.3, bendBack: 0.9 });
    // melodies (phrases are scheduled from their first bar)
    if (bar === 0) {
      if (n === 0) { B.boom(tb, 0.25); B.gong(tb + 0.02, 0.14); } else B.gong(tb, 0.1);
      B.high([81, 86], tb, 4 * MBAR - 1, 0.07, { attack: 3, release: 2, cutoff: 5500 });
      if (n > 0) B.dizi(shift(THEME_A, 0, -12), tb, MB, 0.32);
    }
    if (bar === 2) B.dizi(shift(THEME_B, -8, n % 2 ? 0 : -12), tb, MB, 0.32);
    if (bar === 4) B.erhu(THEME_A.concat(THEME_B), tb, MB, 0.46);
    if (bar === 8) {
      B.dizi(DEV, tb, MB, 0.36);
      B.choir([62, 65, 69], tb, 4 * MBAR - 0.4, 0.1, { attack: 3, release: 1.5 });
    }
    if (bar === 10) { B.pipa(69, beat(0), 0.3, { trem: 1.55 }); B.pipa(64, beat(2), 0.26, { trem: 1.55 }); }
    if (bar === 11) B.pipa(65, beat(0), 0.3, { trem: 2.3 });
    if (bar === 12) {
      B.erhu(shift(THEME_A.concat(THEME_B2), 0, 0), tb, MB, 0.5);
      B.high([69, 74], tb, 4 * MBAR - 0.5, 0.12, { attack: 2, release: 1.5, cutoff: 4000 });
    }
    if (sec === 3) B.brass(pad.slice(0, 3), tb, MBAR, 0.2, { attack: 1.2, release: 1.2, cutoff: 1000 });
    // drums: heartbeat in B and C, a fuller taiko figure in D
    if (sec === 1 || sec === 2) { B.taiko(1, tb, 0.3); B.taiko(1, tb + 0.27, 0.17); if (bar % 2) B.taiko(2, beat(3.5), 0.14); }
    if (sec === 3) {
      B.taiko(0, tb, 0.4); B.taiko(2, beat(1.5), 0.2); B.taiko(1, beat(2), 0.3); B.taiko(2, beat(3), 0.18); B.taiko(2, beat(3.5), 0.24);
      if (last) for (let k = 0; k < 4; k++) B.tom(98 - k * 9, beat(2 + k * 0.5), 0.18 + k * 0.04);
    }
    if (bar === 7 || bar === 11) B.revCym(beat(2), tb + MBAR - 0.02, 0.08);
    if (last) B.gliss([69, 72, 74, 77, 79, 81, 84], beat(3), 0.08, 0.26); // lead-in to the next pass
  }

  // fill the menu's idle time with rendering the notes the intro (first: a new game can start any moment) and the menu's next pass will need
  if (!mx.offline) mx.warm((G) => { const B = band(G); intro(B, -100); for (let bar = 0; bar < MBARS; bar++) menuBar(B, bar * MBAR, 1, bar); });

  return {
    // looping menu theme: fades in, returns { stop(fade) }. `ahead` = seconds scheduled in advance (offline tests pass a large value)
    menu(ahead = 3) {
      const G = mx.group(0), B = band(G), t = ctx.currentTime + 0.1;
      G.auto((p) => { p.setValueAtTime(0, t); p.linearRampToValueAtTime(0.35, t + 2.5); }); // about the old theme's loudness
      let n = 0, bar = 0, next = t;
      G.go(ahead, (horizon) => {
        while (next < horizon) { menuBar(B, next, n, bar); next += MBAR; if (++bar === MBARS) { bar = 0; n++; } }
      });
      return {
        stop(fade = 1) { G.fade(0, fade); G.stop(ctx.currentTime + fade + 0.05); },
      };
    },
    play(t0) {
      const G = mx.group(0.6), B = band(G);
      // section dynamics: quiet opening, build through the drums, full ensemble, loudest on the finale hit
      G.auto((g) => {
        g.setValueAtTime(0.3, t0);
        g.linearRampToValueAtTime(0.38, t0 + 2 * BAR - 0.05); g.linearRampToValueAtTime(0.5, t0 + 2 * BAR);
        g.linearRampToValueAtTime(0.56, t0 + 4 * BAR - 0.05); g.linearRampToValueAtTime(0.66, t0 + 4 * BAR);
        g.linearRampToValueAtTime(0.72, t0 + 6 * BAR - BEAT * 1.4); g.linearRampToValueAtTime(0.45, t0 + 6 * BAR - 0.08); g.linearRampToValueAtTime(0.9, t0 + 6 * BAR);
      });
      intro(B, t0);
      G.go();
      return {
        t0,
        now: () => ctx.currentTime - t0,
        // skip: fade what was scheduled, and land a short finale hit right away
        skip() {
          const now = ctx.currentTime;
          if (now > t0 + SCORE_LENGTH - 0.3) return; // finale already playing
          G.fade(0, 0.35); G.stop(now + 0.4);
          const F = mx.group(0.8); finale(band(F), now + 0.05, 0.7); F.go();
        },
      };
    },
  };
}
