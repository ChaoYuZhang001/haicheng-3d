// Dialogue timing. Every subtitle is drawn by hud.js; this module answers one question for it: how long a line stays up.
// Story lines get a reading time from their length (a short "快走！" flashes past, a long sentence holds), a new line
// queued behind another waits its turn instead of overwriting it, passers-by chatter never covers a story line and is
// dropped while anything else is on screen. No speech synthesis: the device voices read Chinese like a robot, so the
// game is subtitled only. Everything here is driven by G.time, so a paused game holds its line and a skipped cutscene
// drops the lines that went with it.
import { G } from './state.js';

let cur = null, queue = [], ambCool = 0, prevCut = null, bubbleText = [], seq = 0;
const set = { on: true }; // the pause menu's 字幕 switch
const AMBIENT = (who) => who === '路人';
// reading time for a Chinese line: ~4.6 characters a second plus a beat, never shorter than the caller's minimum
const readTime = (s, t) => Math.max(t || 0, Math.min(9.5, String(s).replace(/<[^>]*>/g, '').length / 4.6 + 2.2));
const plain = (t) => String(t ?? '').replace(/<[^>]*>/g, '').trim();

function start(it) {
  cur = it; G.speaking = true; it.show?.();
  it.until = (G.time || 0) + readTime(it.text, it.t);
}
function next() {
  cur = null; G.speaking = false;
  const it = queue.shift();
  if (it) start(it);
}
// called by hud.js for every subtitle; returns true when this module has taken the line over
export function take(who, text, t, show) {
  if (!plain(text)) return false;
  if (!set.on) return false; // 字幕 off: hud.js draws nothing
  const it = { who, text, t, show, id: ++seq, story: !AMBIENT(who), cut: G.cutscene || null };
  if (it.story) { it.at = G.time || 0; }
  if (AMBIENT(who)) {
    if (cur?.story) return true; // chatter never covers a story line
    if (cur || queue.length || ambCool > 0) return true; // nor pushes a line that is already playing
    ambCool = 9; start(it); return true;
  }
  if (cur && !cur.story) { cur = null; G.speaking = false; } // a story line cuts off chatter
  if (!cur) { start(it); return true; }
  // a line that would arrive far too late (the script outran the reading time) replaces the oldest waiting one
  while (queue.length && (G.time || 0) - queue[0].at > queue[0].t + 12) queue.shift();
  queue.push(it);
  return true;
}
export function stop(flush = false) {
  const last = queue[queue.length - 1];
  queue = []; cur = null; G.speaking = false;
  if (flush && last) last.show?.();
}
export const _voice = { queue: () => queue, cur: () => cur, readTime };

export const plugin = {
  name: 'voice',
  init() {
    G.voice = take; G.voiceStop = stop;
    const fail = G.failMission; // a failed chapter ends its dialogue
    if (fail && !fail.voiced) { G.failMission = (why) => { stop(); return fail(why); }; G.failMission.voiced = true; }
    // the pause menu's 字幕 switch; hud.js draws no subtitle while it is off
    const on = document.getElementById('voiceOn');
    if (on) { on.value = set.on ? '1' : '0'; on.onchange = () => { set.on = on.value === '1'; if (!set.on) { stop(); document.getElementById('subtitle').style.opacity = 0; } G.save?.(); }; }
  },
  pause(p) { if (p) stop(true); },
  update(dt) {
    if (ambCool > 0) ambCool -= dt;
    // a skipped cutscene (advanced away before its last frame) takes its waiting lines with it
    const c = G.cutscene;
    if (prevCut && c !== prevCut && prevCut.t < prevCut.total - 0.2) {
      const pc = prevCut; queue = queue.filter((q) => q.cut !== pc);
      if (cur?.cut === pc) next();
    }
    prevCut = c;
    if (cur) {
      if ((G.time || 0) >= cur.until) next(); // its reading time is up
      // never fall far behind the script: a line kept waiting past its own reading time cuts the current one short
      else if (queue.length && cur.story && (G.time || 0) - queue[0].at > queue[0].t + 3) next();
    }
    if ((plugin.bt = (plugin.bt || 0) - dt) > 0) return; plugin.bt = 0.5;
    // passers-by: peds2's floating bubbles, shown as a subtitle now and then when nothing else is playing
    const ui = document.getElementById('pedBubbles'); if (!ui) return;
    for (let i = 0; i < ui.children.length; i++) {
      const e = ui.children[i], t = e.style.opacity === '1' ? e.textContent : '';
      if (t && t !== bubbleText[i] && !G.cutscene && !cur && !queue.length && ambCool <= 0) { ambCool = 9; start({ who: '路人', text: t, t: 2, story: false }); }
      bubbleText[i] = t;
    }
  },
  save() { return { on: set.on }; },
  load(d) { if (d) { set.on = d.on !== false; const on = document.getElementById('voiceOn'); if (on) on.value = set.on ? '1' : '0'; } },
};
