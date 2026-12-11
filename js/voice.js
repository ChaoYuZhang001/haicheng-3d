// Voiced dialogue: every subtitle line is read aloud with the device's own speech voices (Web Speech API, nothing shipped).
// hud.js hands each subtitle to take(): story lines queue (the subtitle shows when its line starts and stays while it plays),
// a story line cuts off passer-by chatter, and passers-by speak only now and then, quietly, when nothing else is playing.
// Characters get a zh voice by gender/age plus pitch and rate offsets, so they differ even when the device has one voice.
// Speech stops on pause, page hide, a skipped cutscene and a failed mission. Settings (配音 on/off, volume) live in the pause menu.
import { G } from './state.js';
import { audioVolumes, duckMusic } from './audio.js';

const SS = () => (typeof window !== 'undefined' ? window.speechSynthesis : null);
const set = { on: true, vol: 1 };
let voices = { f: [], m: [] }, hasZh = false, cur = null, queue = [], ambCool = 0, unlocked = false, ducked = false, prevCut = null;

// ------------------------------------------------------------ characters: sex, pitch, rate, voice slot (lower slots = first pick)
const CAST = {
  hero: ['m', 0.95, 1.02, 0], 周老板: ['m', 0.82, 0.96, 1], 王师傅: ['m', 0.7, 0.88, 2], 林静: ['f', 1.15, 1.05, 0], 李阿婆: ['f', 0.78, 0.84, 1],
  广播: ['f', 1.04, 0.95, 2], 导游: ['f', 1.1, 1.0, 1], 警察: ['m', 0.9, 1.08, 3], 交警: ['m', 0.9, 1.05, 3], 特警: ['m', 0.8, 1.1, 3],
  赵董: ['m', 0.78, 0.9, 1], 虎哥: ['m', 0.72, 1.06, 2], 疯狗: ['m', 0.82, 1.15, 3], 证人: ['m', 1.08, 1.15, 4], 押运员: ['m', 0.92, 1.08, 4],
};
const OLD = new Set(['王师傅', '李阿婆', '赵董']); // elderly: prefer voices named like grandparents, others avoid them
const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
function profile(who) {
  const base = String(who).replace(/[(（][^)）]*[)）]/g, '').trim(), hero = G.heroName || '陈龙';
  const c = base === hero || base === '陈龙' ? CAST.hero : CAST[base];
  if (c) return { sex: c[0], pitch: c[1], rate: c[2], slot: c[3], old: OLD.has(base), phone: /电话|对讲机|无线电|耳机/.test(who) };
  const h = hash(base); // shopkeepers, passengers and anyone else: a stable voice from the name
  return { sex: h & 1 ? 'f' : 'm', pitch: 0.85 + (h % 7) * 0.05, rate: 0.95 + ((h >> 3) % 5) * 0.04, slot: (h >> 6) % 5, phone: false };
}

// ------------------------------------------------------------ device voices (they load asynchronously)
const MALE = /yun(?!a)|kangkang|zhiwei|wan-?lung|li-?mu|(?<!fe)male|男|eddy|reed|rocko|grandpa/i;
function loadVoices() {
  let all = []; try { all = SS()?.getVoices?.() || []; } catch (e) { all = []; }
  const zh = all.filter((v) => /^(zh|cmn|yue)/i.test(v.lang || ''));
  const rank = (v) => (/zh[-_]CN|cmn/i.test(v.lang) ? 0 : /zh[-_]TW/i.test(v.lang) ? 1 : /zh[-_]HK|yue/i.test(v.lang) ? 3 : 2) + (v.localService === false ? 0.5 : 0);
  let pool = zh.slice().sort((a, b) => rank(a) - rank(b));
  if (pool.some((v) => rank(v) < 3)) pool = pool.filter((v) => rank(v) < 3); // Cantonese reads Mandarin lines oddly: only as a last resort
  voices = { f: pool.filter((v) => !MALE.test(v.name)), m: pool.filter((v) => MALE.test(v.name)) };
  hasZh = pool.length > 0;
  const h = document.getElementById('voiceHint'); if (h) h.textContent = SS() && !hasZh ? '本设备没有中文语音' : '';
}
const ELDER = /grandma|grandpa|老/i;
function pickVoice(p) {
  const all = voices[p.sex], aged = all.filter((v) => ELDER.test(v.name)), young = all.filter((v) => !ELDER.test(v.name));
  const own = p.old ? (aged.length ? aged : all) : (young.length ? young : all), other = voices[p.sex === 'm' ? 'f' : 'm'];
  if (own.length) return { v: own[p.slot % own.length], cross: false };
  return other.length ? { v: other[p.slot % other.length], cross: true } : { v: null, cross: false };
}
// ------------------------------------------------------------ text cleanup: markup, control hints, emoji, quote marks
// Hints arrive in two forms: desktop (按 <kbd>F</kbd>, Shift, 鼠标左键 ...) and, on body.touch, hud tk() rewrites
// (点「上车」键, 摇杆推到底 ...). Any clause that carries a hint is dropped whole, so neither form is ever read aloud.
const KEYTOK = '(?:[A-Z](?:\\s*\\/\\s*[A-Z])*(?![A-Za-z])|Shift|Ctrl|Alt|Tab|Esc|Space|Enter|Back|L3|R3|RT|LT|RB|LB|空格|回车|退格|左键|右键|鼠标|滚轮|数字键|方向键)';
const TOUCHBTN = '「(?:上车|重试任务|武器|换弹|蹲下|活动|地图|跳|Ⅱ|瞄准|射击)」';
const HINT = new RegExp([
  '\u0001', // a <kbd> key cap
  '(?:长按|按住|按下|点按|点击|按|点)\\s*(?:' + KEYTOK + '|' + TOUCHBTN + '|摇杆)',
  TOUCHBTN, '摇杆', '推到底', '鼠标', '滚轮', '左键', '右键', '空格键?', '方向键', '数字键',
  '(?<![A-Za-z])(?:Shift|Ctrl|Esc|WASD|[WASDQE]\\s*\\/\\s*[WASDQE])(?![A-Za-z])', '(?<![A-Za-z])[A-Z]\\s*键',
].join('|'));
const KEYCAP = /<(kbd|b)>\s*([^<]{1,8}?)\s*<\/\1>/g, KEYB = new RegExp('^(?:' + KEYTOK + '|左摇杆|右摇杆|推到底)$');
const SEP = /([，,。！!？?；;：:、·…—|｜]+|\s+·\s+)/; // clause boundaries ('/' and '.' stay inside a clause: W/S, 1.5)
const PUN = '，,。！!？?；;：:、·…—~～|｜\\-\\s';
export function clean(t) {
  let s = String(t ?? '')
    .replace(KEYCAP, (m, tag, k) => (tag === 'kbd' || KEYB.test(k) ? '\u0001' : k))
    .replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, '')
    .replace(/[\p{Extended_Pictographic}️‍]/gu, '');
  const parts = s.split(SEP); // [clause, sep, clause, sep, ...]
  s = parts.map((p, i) => (i % 2 === 0 && HINT.test(p) ? '' : p)).join('');
  s = s.replace(/[「」『』《》【】]/g, '').replace(/\s+/g, ' ')
    .replace(new RegExp('\\s*[' + PUN + ']*[' + PUN.replace('\\s', '') + '][' + PUN + ']*', 'g'), (r) => { // collapse a punctuation run to one mark
      const m = r.replace(/\s/g, ''); if (/^(……|——|[？?][！!]|[！!][？?])$/.test(m)) return m; // real Chinese marks, not duplicates
      return /[？?]/.test(m) ? '？' : /[！!]/.test(m) ? '！' : /。/.test(m) ? '。' : /…/.test(m) ? '……' : /—/.test(m) ? '——' : m[0] === ',' ? '，' : m[0];
    })
    .replace(new RegExp('^[' + PUN + ']+', 'g'), '').replace(/[，,、；;：:·|｜~～\-\s—]+$/, '').trim(); // keep a closing 。！？…… for intonation
  return /[\p{L}\p{N}]/u.test(s) ? s : ''; // nothing meaningful left: speak nothing
}
const AMBIENT = (who) => who === '路人';

// ------------------------------------------------------------ the speak queue
// item: { who, text, t, show, story, at (game time queued), u (utterance), started, t0 }
const live = () => set.on && !!SS() && hasZh && (audioVolumes().master ?? 1) * set.vol > 0.01 && typeof SpeechSynthesisUtterance !== 'undefined';
function speak(it) {
  cur = it; G.speaking = !!it.show; it.show?.(); it.t0 = performance.now(); it.started = false;
  const p = profile(it.who), { v, cross } = pickVoice(p), u = new SpeechSynthesisUtterance(it.say);
  u.lang = 'zh-CN'; if (v) try { u.voice = v; u.lang = v.lang; } catch (e) { /* stale voice object */ }
  u.pitch = Math.min(2, Math.max(0.1, p.pitch * (cross ? (p.sex === 'm' ? 0.75 : 1.25) : 1)));
  u.rate = Math.min(1.6, Math.max(0.6, p.rate * (it.story ? 1 : 1.08)));
  u.volume = Math.min(1, (audioVolumes().master ?? 1) * set.vol * (it.story ? (p.phone ? 0.8 : 1) : 0.3));
  it.est = it.say.length / (4.6 * u.rate) + 2.5; // seconds: a watchdog for engines that never send onend
  u.onstart = () => { it.started = true; };
  u.onend = u.onerror = () => { if (cur === it) next(); };
  it.u = u;
  if (it.story) duck(true);
  try { SS().speak(u); } catch (e) { next(); }
}
function next() {
  cur = null; G.speaking = false;
  const it = queue.shift();
  if (it) speak(it); else duck(false);
}
function duck(on) { if (on !== ducked) { ducked = on; try { duckMusic(on ? 0.55 : 1); } catch (e) { /* no audio */ } } }
function cancelSpeech() { const s = SS(); if (s) try { s.cancel(); } catch (e) { /* nothing */ } }
// stop everything; `flush` shows the newest waiting line as plain text so a pause does not swallow it
export function stop(flush = false) {
  const last = queue[queue.length - 1]; queue = []; const c = cur; cur = null; G.speaking = false;
  if (c || last) cancelSpeech();
  duck(false);
  if (flush && last) last.show?.();
}
// called by hud.js for every subtitle; returns true when the voice module takes over showing it
export function take(who, text, t, show) {
  const ambient = AMBIENT(who);
  if (ambient && cur?.story) return true; // passer-by chatter never covers a story line
  if (!live()) return false;
  const say = clean(text); if (!say) return false;
  if (ambient) {
    if (cur || queue.length || ambCool > 0 || Math.random() > 0.3) return false; // only now and then, text-only otherwise
    ambCool = 9; speak({ who, say, t, show, story: false }); return true;
  }
  const it = { who, say, t, show, story: true, at: G.time || 0, cut: G.cutscene };
  if (cur && !cur.story) { cur = null; G.speaking = false; cancelSpeech(); } // a story line cuts off chatter
  if (!cur) { speak(it); return true; }
  queue.push(it);
  return true;
}
function ambientBubble(text) { // peds2 floating bubbles: same rules as G.bubble, without a subtitle
  if (!live() || cur || queue.length || ambCool > 0 || Math.random() > 0.2) return;
  const say = clean(text); if (say) { ambCool = 9; speak({ who: '路人' + (hash(say) % 9), say, t: 2, story: false }); }
}
// ------------------------------------------------------------ settings (pause menu), iOS unlock, lifecycle
function applyUi() {
  const on = document.getElementById('voiceOn'), vol = document.getElementById('voiceVol');
  if (on) on.value = set.on ? '1' : '0';
  if (vol) vol.value = String(set.vol);
}
function bindUi() {
  const on = document.getElementById('voiceOn'), vol = document.getElementById('voiceVol');
  if (on) on.onchange = () => { set.on = on.value === '1'; if (!set.on) stop(); G.save?.(); };
  if (vol) { vol.oninput = () => { set.vol = +vol.value; }; vol.onchange = () => { set.vol = +vol.value; G.save?.(); }; }
  applyUi(); loadVoices();
}
// iOS / Safari only speak after an utterance started inside a user gesture: say nothing on the first tap, click or key
function unlock() {
  if (unlocked) return; const s = SS(); if (!s || typeof SpeechSynthesisUtterance === 'undefined') return;
  unlocked = true;
  try { const u = new SpeechSynthesisUtterance(''); u.volume = 0; s.speak(u); } catch (e) { /* no speech */ }
  for (const ev of ['touchend', 'click', 'keydown']) removeEventListener(ev, unlock, true);
}
if (typeof window !== 'undefined') {
  for (const ev of ['touchend', 'click', 'keydown']) addEventListener(ev, unlock, true);
  try { SS()?.addEventListener?.('voiceschanged', loadVoices); } catch (e) { /* old engines */ }
  if (SS() && 'onvoiceschanged' in SS() && !SS().addEventListener) SS().onvoiceschanged = loadVoices;
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(true); });
  addEventListener('pagehide', () => stop());
  loadVoices();
}
const bubbleText = [];
export const plugin = {
  name: 'voice',
  init() {
    G.voice = take; G.voiceStop = stop;
    const fail = G.failMission; // a failed chapter ends its dialogue
    if (fail && !fail.voiced) { G.failMission = (why) => { stop(); return fail(why); }; G.failMission.voiced = true; }
    bindUi();
  },
  pause(p) { if (p) stop(true); },
  update(dt) {
    if (ambCool > 0) ambCool -= dt;
    // a skipped cutscene (ended before its last frame) takes its spoken line with it
    const c = G.cutscene;
    if (prevCut && c !== prevCut && prevCut.t < prevCut.total - 0.2) { // lines said after the skip (onEnd) survive
      const pc = prevCut; queue = queue.filter((q) => q.cut !== pc);
      if (cur?.cut === pc) { cur = null; cancelSpeech(); next(); }
    }
    prevCut = c;
    if (cur) {
      if (!set.on) stop();
      else if ((performance.now() - cur.t0) / 1000 > cur.est * 1.6 + 2) next(); // the engine lost the end event: move on
      // never fall far behind the script: a line kept waiting past its own reading time cuts the current one short
      else if (queue.length && cur.story && (G.time || 0) - queue[0].at > queue[0].t + 3) { cur = null; cancelSpeech(); next(); }
    }
    // passers-by: peds2's floating bubbles, read now and then (2 checks a second, 5 elements)
    if ((plugin.bt = (plugin.bt || 0) - dt) > 0) return; plugin.bt = 0.5;
    const ui = document.getElementById('pedBubbles'); if (!ui) return;
    for (let i = 0; i < ui.children.length; i++) {
      const e = ui.children[i], t = e.style.opacity === '1' ? e.textContent : '';
      if (t && t !== bubbleText[i] && !G.cutscene) ambientBubble(t);
      bubbleText[i] = t;
    }
  },
  save() { return { on: set.on, vol: set.vol }; },
  load(d) { if (d) { set.on = d.on !== false; set.vol = Math.min(1, Math.max(0, +d.vol || 0)); if (d.vol == null) set.vol = 1; applyUi(); } },
};
// tests
export const _voice = { set, queue: () => queue, cur: () => cur, loadVoices, profile, pickVoice, clean, voices: () => voices, hasZh: () => hasZh };
