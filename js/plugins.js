// Feature modules plug into the game here instead of editing main.js. Each module listed in PLUGINS
// exports `plugin = { name, build?(scene), init?(), update?(dt), key?(code, e) -> handled, wheel?(e) -> handled,
//                     save?() -> data, load?(data), menu?() }` (all optional):
//   preCity(scene) before the city generator runs (register world.js BLOCK_OVERRIDE entries here)
//   build(scene)  while the city is generated, before initEnv collects the glowing materials (no rand() calls here)
//   init()        once the player and the population exist
//   update(dt)    every simulation frame, after missions
//   key(code, e)  keydown while playing; return true to swallow it
//   save()/load() its own slice of the save file, stored under its name
export const PLUGINS = [];
// one module per feature; a missing file is skipped with a console error
const MODULES = ['./peds2.js', './transit.js', './gfx2.js', './weather2.js', './ux.js', './garage2.js', './realcity.js', './bund2.js', './skyline2.js', './elevated2.js', './streets2.js', './trailer.js', './cheats.js', './voice.js'];
export async function loadPlugins() {
  for (const m of MODULES) {
    try { const mod = await import(m); if (mod.plugin) PLUGINS.push(mod.plugin); }
    catch (e) { if (!/Failed to fetch|404|not found/i.test(String(e))) console.error('plugin failed to load:', m, e); }
  }
}
export function callPlugins(hook, ...a) {
  let r = false;
  for (const p of PLUGINS) {
    if (!p[hook]) continue;
    try { r = p[hook](...a) || r; } catch (e) { console.error(`plugin ${p.name}.${hook}:`, e); }
  }
  return r;
}
export function savePlugins() { const o = {}; for (const p of PLUGINS) if (p.save) { try { o[p.name] = p.save(); } catch (e) { console.error(e); } } return o; }
export function loadPluginSaves(o) { if (o) for (const p of PLUGINS) if (p.load && o[p.name] !== undefined) { try { p.load(o[p.name]); } catch (e) { console.error(e); } } }
