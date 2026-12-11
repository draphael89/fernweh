// The lines a splice hangs on (docs/unbound.md has the list), judged without a browser.
//   node tools/splice-check.mjs [--hash]
//
// The sandbox and Unbound add to the game's own shaders by exact text, so that without their
// flag every shader is the one it always was. Each addition hangs on a line of a file that
// someone else may own, and throws when the page loads if that line has moved: the mode then
// does not open at all, while the calm game and its checks stay green. This builds every such
// shader the way the game builds it, under ?sandbox and under ?unbound=1, in a second, so that
// whoever moved a line is told by `npm run lint` and not by a page that will not boot.
//
// It also sees that the places a shader says where it is lit (LIT_AT, LIT_ADD: src/shaders/
// world-lights.js) are still in the files of the tracks that own those shaders. Those do not
// throw when they go: the surface is just no longer lit.
//
// Each flag is read when a module is first loaded, so each is judged in a process of its own.
// --hash prints a hash of every built shader, to show that a change to a splice changed no text.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
export const FLAGS = ['?sandbox', '?unbound=1'];
const DOC = 'docs/unbound.md, "Lines a splice hangs on"';

// Edits to a shader's source that a judge may ask for, to see this check pass or fail:
// [the source, the text taken out, the text put in].
export const TRIALS = {
  // An owner retunes a line a splice is put after: the splice must still find it.
  'the terrain\'s albedo, retuned': ['TERRAIN_FS', 'vec3 albedo = mix(rock, meadow, soil);', 'vec3 albedo = mix(rock, meadow * vec3(0.92, 1.06, 0.90), soil);'],
  'the sea\'s foam, retuned': ['COMPOSITE_FS', 'whitecap * 0.78 + wake * 1.35', 'whitecap * 0.7 + wake * 1.5'],
  // A line a splice cannot do without is renamed: it must be said, with the file it was in.
  'the terrain\'s ridge, renamed': ['TERRAIN_FS', '\n  float ridge = t.y;\n', '\n  float crest = t.y;\n'],
};

/**
 * One flag, in this process: every spliced shader built as the game builds it.
 * @param {string} flag @param {{ trial?: string | null }} [opts]
 * @returns {Promise<{ what: string, where: string, ok: boolean, saw: string, hash?: string }[]>}
 */
async function build(flag, { trial = null } = {}) {
  globalThis.location = /** @type {any} */ ({ search: flag });
  const load = (/** @type {string} */ p) => import(pathToFileURL(join(ROOT, p)).href);
  const rows = [];
  const row = (what, where, fn) => {
    try {
      const text = fn();
      rows.push({ what, where, ok: true, saw: `${text.length} characters`, hash: createHash('sha1').update(text).digest('hex').slice(0, 12) });
    } catch (e) {
      rows.push({ what, where, ok: false, saw: String(/** @type {any} */ (e)?.message ?? e) });
    }
  };
  const has = (what, where, ok, saw) => rows.push({ what, where, ok: !!ok, saw });

  const E = await load('src/world/edits.js');
  const { markedGust } = await load('src/world/shock.js');
  const { markedSkyRend, markedCloudSteady } = await load('src/world/sky-rend.js');
  const { markedSeaRend } = await load('src/world/sea-rend.js');
  const src = {
    ...(await load('src/shaders/terrain.js')), ...(await load('src/shaders/plants.js')),
    ...(await load('src/shaders/terrain-gen.js')), ...(await load('src/shaders/composite.js')),
    ...(await load('src/shaders/clouds.js')), ...(await load('src/shaders/impostors.js')),
  };
  if (trial) {
    const [name, from, to] = TRIALS[trial];
    if (src[name].split(from).length !== 2) throw new Error(`splice-check: the trial "${trial}" no longer finds its own text in ${name}`);
    src[name] = src[name].replace(from, () => to);
  }

  // The same calls, in the same order, as the files named make them.
  row('the ground, marked', 'src/render/ground.js', () => markedSkyRend(markedGust(E.markedTerrain(src.TERRAIN_FS))));
  row('the planting, marked', 'src/render/vegetation.js', () => E.markedPlanting(src.PLANT_PASS_FS));
  row('trees in a shock', 'src/render/vegetation.js', () => markedSkyRend(markedGust(src.TREE_VS)));
  row('grass in a shock', 'src/render/vegetation.js', () => markedSkyRend(markedGust(src.GRASS_VS)));
  row('the air, marked', 'src/render/renderer.js', () => markedSkyRend(markedGust(src.COMPOSITE_FS)));
  row('the air and the sea, marked', 'src/render/renderer.js', () => markedSkyRend(markedSeaRend(markedGust(src.COMPOSITE_FS))));
  row('the clouds marched, marked', 'src/render/clouds.js', () => markedSkyRend(src.CLOUD_MARCH_FS));
  row('the clouds steadied, marked', 'src/render/clouds.js', () => markedCloudSteady(src.CLOUD_STEADY_FS));
  row('the clouds probed, marked', 'src/render/clouds.js', () => markedSkyRend(src.CLOUD_PROBE_FS));
  row('the land, edited', 'src/world/terrain-map.js', () => {
    // The land's maker is told to use the edited land by its own text: if it no longer holds that
    // text whole, nothing is replaced and nothing says so.
    if (src.TERRAIN_GEN_FS.split(src.LAND_GLSL).length !== 2) throw new Error(`edits: the land's maker no longer holds LAND_GLSL whole (src/shaders/terrain-gen.js; ${DOC})`);
    return src.TERRAIN_GEN_FS.replace(src.LAND_GLSL, () => E.editedLand(src.LAND_GLSL));
  });

  if (E.UNBOUND) {
    // The last pass is spliced as its module loads.
    try {
      const post = await load('src/shaders/post.js');
      row('the last pass, with rings and the impact frame', 'src/shaders/post.js', () => post.FINAL_FS);
      has('the last pass has the rings in it', 'src/shaders/post.js', post.FINAL_FS.includes('uShockRing') && post.FINAL_FS.includes('uImpact'), 'uShockRing, uImpact');
    } catch (e) {
      has('the last pass, with rings and the impact frame', 'src/shaders/post.js', false, String(/** @type {any} */ (e)?.message ?? e));
    }
    // World lights: the two sums they are added to, and each shader that says where it is.
    const W = await load('src/shaders/world.js'), L = await load('src/shaders/world-lights.js');
    has('litSurface() adds the world\'s lights', 'src/shaders/world.js', W.LIGHT_GLSL.includes(`skyLight(n) * ao${L.LIT_SURFACE}) / PI;`), 'LIT_SURFACE in its sum');
    has('litPBR() adds the world\'s lights', 'src/shaders/world.js', W.LIGHT_GLSL.includes(`${L.LIT_PBR}  vec3 kS = `), 'LIT_PBR before its reflections');
    has('the ground says where it is lit', 'src/shaders/terrain.js', src.TERRAIN_FS.includes('gLit = true; gLitAt = '), 'LIT_AT');
    has('trees and grass add the world\'s lights', 'src/shaders/plants.js', src.plantFs(true, true).includes('worldLightsAt(') && src.GRASS_COARSE_FS.includes('worldLightsAt('), 'LIT_ADD, twice');
    has('far trees add the world\'s lights', 'src/shaders/impostors.js', src.IMPOSTOR_FS.includes('worldLightsAt('), 'LIT_ADD');
  }
  // The map the animals think with is made in a file that needs a page (src/world/habitat.js): its
  // text is read instead. It holds the land's source whole and by name, which is what its own
  // splice replaces, and the one call its forest is thinned at (that one throws if it goes).
  {
    const text = readFileSync(join(ROOT, 'src/world/habitat.js'), 'utf8');
    has('the living map holds the land whole', 'src/world/habitat.js', text.split('\n${LAND_GLSL}\n').length === 2 && text.includes('FS.replace(LAND_GLSL, () => editedLand(LAND_GLSL))'), 'LAND_GLSL, once, by name');
    has('the living map\'s forest is where it is thinned', 'src/world/habitat.js', text.split('forestDensity(p, t.x, steep, t.zw)').length === 3, 'forestDensity(p, t.x, steep, t.zw): in its shader and in its splice');
  }
  // The bodies' shaders are made beside the code that draws them, which needs a page: their
  // files are read instead.
  for (const file of ['src/render/bird.js', 'src/render/horse.js', 'src/render/creature-wanderer.js', 'src/render/creature-shaders.js']) {
    const text = readFileSync(join(ROOT, file), 'utf8');
    has(`${file.split('/').pop()} says where it is lit`, file, /\$\{LIT_AT\('[^']+'\)\}/.test(text), 'LIT_AT');
  }
  return rows;
}

/**
 * Every flag, each in a process of its own.
 * @param {{ trial?: string | null, flags?: string[] }} [opts]
 * @returns {{ flag: string, what: string, where: string, ok: boolean, saw: string, hash?: string }[]}
 */
export function splices({ trial = null, flags = FLAGS } = {}) {
  const out = [];
  for (const flag of flags) {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--as', flag, ...(trial ? ['--trial', trial] : [])], { encoding: 'utf8', cwd: ROOT });
    let rows = null;
    try { rows = JSON.parse(run.stdout); } catch { /* said below */ }
    if (!rows) out.push({ flag, what: 'the shaders could be built at all', where: 'tools/splice-check.mjs', ok: false, saw: (run.stderr || run.stdout || 'no answer').trim().split('\n').slice(0, 3).join(' | ') });
    else out.push(...rows.map((r) => ({ flag, ...r })));
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  if (arg('--as')) {
    console.log(JSON.stringify(await build(/** @type {string} */ (arg('--as')), { trial: arg('--trial') })));
  } else {
    const rows = splices({ trial: arg('--trial') }), bad = rows.filter((r) => !r.ok);
    if (process.argv.includes('--hash')) for (const r of rows) console.log(`${r.flag.padEnd(11)} ${r.hash ?? '-'.repeat(12)}  ${r.what}`);
    for (const r of bad) console.log(`  FAIL  ${r.flag}  ${r.what} (built in ${r.where})\n        ${r.saw}`);
    if (bad.length) {
      console.log(`\nsplice-check: ${bad.length} of ${rows.length} do not hold. A line that a splice hangs on has moved, or a place a shader says\n` +
        `where it is lit has gone. ${DOC} says which lines they are, whose each is, and what its owner may change.`);
      process.exit(1);
    }
    console.log(`splice-check OK (${rows.length} splices and lit places under ${FLAGS.join(' and ')})`);
  }
}
