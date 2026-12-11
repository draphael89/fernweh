// Deterministic architectural boundary & fitness guard for Fernweh.
// Zero runtime dependencies. Run via `node tools/arch-check.mjs` (or `npm run lint`).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src');

function walk(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else if (ent.name.endsWith('.js') || ent.name.endsWith('.mjs')) out.push(p);
  }
  return out.sort();
}

function stripStringsAndComments(code) {
  let out = '';
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
    } else if (c === "'" || c === '"') {
      const q = c;
      i++;
      while (i < n && code[i] !== q) {
        if (code[i] === '\\') i++;
        i++;
      }
      i++;
      out += ' ';
    } else if (c === '`') {
      i++;
      while (i < n && code[i] !== '`') {
        if (code[i] === '\\') { i += 2; continue; }
        if (code[i] === '$' && code[i + 1] === '{') {
          i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            if (code[i] === '{') depth++;
            else if (code[i] === '}') depth--;
            if (depth > 0) out += code[i];
            i++;
          }
          out += ' ';
          continue;
        }
        i++;
      }
      i++;
      out += ' ';
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function stripComments(code) {
  let out = '';
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const q = c;
      out += c;
      i++;
      while (i < n && code[i] !== q) {
        if (code[i] === '\\') { out += code[i] + (code[i + 1] || ''); i += 2; continue; }
        out += code[i++];
      }
      if (i < n) out += code[i++];
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const IMPORT_RE = /(?:import\s+(?:[^'"]*from\s+)?|export\s+[^'"]*from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g;

// Legitimate WebGL/browser bridge modules in otherwise pure layers.
const GL_BRIDGES = new Set([
  'src/world/terrain-map.js',
  'src/world/habitat.js',
  'src/world/ice-map.js',
  'src/life/living.js',
  'src/mystery/stones-view.js',
]);
const BROWSER_CORE = new Set([
  'src/core/input.js',
  'src/core/probe.js',
  'src/core/storage.js',
]);

// Allowed cross-layer targets per source layer (same-layer imports are always allowed).
const ALLOWED_LAYER_DEPS = {
  core: new Set([]),
  gl: new Set([]),
  shaders: new Set(['world']),
  sim: new Set(['core', 'world']),
  life: new Set(['core', 'world']),
  world: new Set(['core', 'shaders', 'mystery']),
  mystery: new Set(['core', 'shaders']),
  audio: new Set(['core', 'sim']),
  view: new Set(['core']),
  ui: new Set(['core', 'world']),
  net: new Set(['core', 'life']),
  render: new Set(['core', 'gl', 'shaders', 'world', 'life', 'sim', 'root']),
  hunt: new Set(['core', 'life', 'sim', 'render']),
  spell: new Set(['core', 'world', 'render']),
  app: new Set(['core', 'gl', 'shaders', 'world', 'life', 'sim', 'render', 'audio', 'ui', 'view', 'mystery', 'hunt', 'net', 'spell']),
  // Unbound (docs/unbound.md) is a mode laid over the game, as the hunt and the sandbox are: it
  // reads the layers below it and is handed the live game by src/main.js. Nothing but the root
  // may import it, so that without ?unbound=1 none of it is fetched.
  unbound: new Set(['core', 'gl', 'shaders', 'world', 'life', 'sim', 'render', 'view', 'hunt', 'spell']),
  root: new Set(['core', 'gl', 'shaders', 'world', 'life', 'sim', 'render', 'audio', 'ui', 'view', 'mystery', 'hunt', 'net', 'spell', 'app', 'unbound']),
};

function layerOf(rel) {
  const parts = rel.split('/');
  return parts.length === 2 ? 'root' : parts[1];
}

const files = walk(SRC);
const graph = new Map();
const sources = new Map();
const cleaned = new Map();
const violations = [];

function fail(rule, file, detail, fix) {
  violations.push({ rule, file, detail, fix });
}

for (const file of files) {
  const rel = path.relative(ROOT, file);
  const raw = fs.readFileSync(file, 'utf8');
  const clean = stripStringsAndComments(raw);
  sources.set(rel, raw);
  cleaned.set(rel, clean);

  const imports = [];
  const noComments = stripComments(raw);
  IMPORT_RE.lastIndex = 0;
  let m;
  while ((m = IMPORT_RE.exec(noComments)) !== null) {
    const spec = m[1];
    if (spec.startsWith('.')) {
      const resolved = path.relative(ROOT, path.resolve(path.dirname(file), spec));
      imports.push(resolved);
    }
  }
  graph.set(rel, imports);
}

// 1. Cycle check across src/
{
  const visited = new Set();
  const stack = new Set();
  function dfs(node, trail) {
    visited.add(node);
    stack.add(node);
    for (const nxt of graph.get(node) || []) {
      if (stack.has(nxt)) {
        const cycle = [...trail.slice(trail.indexOf(nxt)), nxt].join(' -> ');
        fail('no-cycle', node, `Circular import: ${cycle}`, 'Extract shared types/constants into a lower layer (e.g., src/core/ or src/world/) so dependencies stay acyclic.');
      } else if (!visited.has(nxt) && graph.has(nxt)) {
        dfs(nxt, [...trail, nxt]);
      }
    }
    stack.delete(node);
  }
  for (const node of graph.keys()) {
    if (!visited.has(node)) dfs(node, [node]);
  }
}

// 2. Layering & pure-Node quarantine
const DOM_RE = /(?<![.\w])(?:(?:window|document)(?=\s*(?:\.|\[))|HTMLElement|CanvasRenderingContext2D|WebGL2RenderingContext|AudioContext|MediaRecorder)\b/;
for (const [rel, deps] of graph.entries()) {
  const fromLayer = layerOf(rel);
  const allowed = ALLOWED_LAYER_DEPS[fromLayer];
  const isHuntRule = rel.startsWith('src/hunt/rules/');

  for (const dep of deps) {
    if (dep === 'src/main.js') {
      fail('layer-boundary', rel, `Imports composition root ${dep}`, 'Pass callbacks/dependencies in instead of importing src/main.js.');
      continue;
    }
    const toLayer = layerOf(dep);
    if (toLayer === fromLayer) continue;

    if (isHuntRule && (toLayer === 'render' || toLayer === 'gl' || toLayer === 'ui' || toLayer === 'audio')) {
      fail('pure-node', rel, `Headless hunt rule imports browser layer ${dep}`, 'Keep src/hunt/rules/* pure JS so tools/hunt-model/ can run headless in Node.');
      continue;
    }

    if (toLayer === 'gl' && GL_BRIDGES.has(rel)) continue;
    if (allowed && !allowed.has(toLayer)) {
      fail(
        'layer-boundary',
        rel,
        `Forbidden cross-layer import ${fromLayer} -> ${toLayer} (${dep})`,
        fromLayer === 'view' && toLayer === 'render'
          ? 'Inject an onCue callback into createJuice(...) from src/main.js instead of importing src/render/effects.js.'
          : `Move shared pure logic to a lower layer allowed for ${fromLayer} (${[...allowed].join(', ') || 'none'}).`,
      );
    }
  }

  const pureLayer =
    (fromLayer === 'core' && !BROWSER_CORE.has(rel)) ||
    fromLayer === 'sim' ||
    (fromLayer === 'life' && !GL_BRIDGES.has(rel)) ||
    (fromLayer === 'world' && !GL_BRIDGES.has(rel)) ||
    fromLayer === 'shaders' ||
    isHuntRule;

  if (pureLayer) {
    const clean = cleaned.get(rel);
    const domHit = clean.match(DOM_RE);
    if (domHit) {
      fail('pure-node', rel, `References browser/DOM global '${domHit[0]}' in headless-pure layer`, 'Keep simulation, world, life, shader, and core modules free of browser globals.');
    }
  }
}

// 3. No local redefinitions of shared core math helpers
const DUP_MATH_RE = /\b(?:const|let)\s+(TAU)\s*=|\b(?:const|let)\s+(clamp|lerp|wrap)\s*=\s*\(|\bfunction\s+(clamp|lerp|wrap)\s*\(|\b(?:const|let)\s+(bearing)\s*=\s*\([^)]*,|\bfunction\s+(bearing)\s*\([^)]*,/g;
for (const [rel, clean] of cleaned.entries()) {
  if (rel === 'src/core/math.js') continue;
  DUP_MATH_RE.lastIndex = 0;
  let m;
  while ((m = DUP_MATH_RE.exec(clean)) !== null) {
    const name = m[1] || m[2] || m[3] || m[4] || m[5];
    fail('single-math', rel, `Redefines math helper '${name}' locally`, `Import { ${name} } from '../core/math.js' (or './math.js') instead of redeclaring it.`);
  }
}

// 4. No raw localStorage / sessionStorage outside src/core/storage.js
const STORAGE_RE = /\b(localStorage|sessionStorage)\b/g;
for (const [rel, clean] of cleaned.entries()) {
  if (rel === 'src/core/storage.js') continue;
  STORAGE_RE.lastIndex = 0;
  const hit = STORAGE_RE.exec(clean);
  if (hit) {
    fail('single-storage', rel, `Direct ${hit[1]} access outside src/core/storage.js`, 'Use readJson / writeJson / readText / writeText from src/core/storage.js.');
  }
}

// 5. No cross-module method monkey-patching on live runtime objects (traveller / life)
const PATCH_RE = /\b(traveller|life)\.(body|update|pose|figure|aim|seize|wake|dive|reset|setPlayer|eagle|wolf|bear)\s*=\s*(?:function|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g;
for (const [rel, clean] of cleaned.entries()) {
  PATCH_RE.lastIndex = 0;
  let m;
  while ((m = PATCH_RE.exec(clean)) !== null) {
    fail(
      'no-monkey-patch',
      rel,
      `Overwrites method ${m[1]}.${m[2]} at runtime`,
      m[1] === 'traveller'
        ? 'Register behavior via traveller.setExtension(...) instead of overwriting methods.'
        : 'Register behavior via life.hooks instead of overwriting Life prototype/instance methods.',
    );
  }
}

// 6. Single-source-of-truth JS <-> GLSL guards
{
  const worldGlsl = sources.get('src/shaders/world.js') || '';
  if (!/float\s+snowLine\s*\(/.test(worldGlsl)) {
    fail('ssot-glsl', 'src/shaders/world.js', 'Missing shared GLSL helper snowLine(float temp)', 'Define float snowLine(float temp) in src/shaders/world.js next to treeLine(float temp).');
  }
  if (!/float\s+coniferShare\s*\(/.test(worldGlsl)) {
    fail('ssot-glsl', 'src/shaders/world.js', 'Missing shared GLSL helper coniferShare(...)', 'Define float coniferShare(...) in src/shaders/world.js next to treeStands(...).');
  }
  const SNOW_FORMULA_RE = /mix\s*\(\s*-90\.0\s*,\s*1510\.0\s*,\s*smoothstep\s*\(\s*0\.21\s*,\s*0\.62/;
  for (const rel of ['src/shaders/terrain.js', 'src/shaders/composite.js', 'src/shaders/plants.js']) {
    if (SNOW_FORMULA_RE.test(sources.get(rel) || '')) {
      fail('ssot-glsl', rel, 'Duplicates snowLine formula instead of calling snowLine(clim.x)', 'Call snowLine(clim.x) from src/shaders/world.js.');
    }
  }
  const CONIFER_FORMULA_RE = /smoothstep\s*\(\s*0\.64\s*,\s*0\.38\s*,\s*clim\.x\s*\)/;
  for (const rel of ['src/shaders/terrain.js', 'src/shaders/plants.js']) {
    if (CONIFER_FORMULA_RE.test(sources.get(rel) || '')) {
      fail('ssot-glsl', rel, 'Duplicates coniferShare formula instead of calling coniferShare(...)', 'Call coniferShare(p, h, clim, b) from src/shaders/world.js.');
    }
  }
  const rendererSrc = sources.get('src/render/renderer.js') || '';
  if (/uTreeFade\s*:\s*2300\b/.test(rendererSrc)) {
    fail('ssot-constants', 'src/render/renderer.js', 'Hardcodes uTreeFade: 2300 instead of importing TREE_FADE from vegetation.js', 'Export TREE_FADE from src/render/vegetation.js and import it in src/render/renderer.js.');
  }
  const biomeGlsl = sources.get('src/shaders/biome.js') || '';
  if (!/from\s+['"]\.\.\/world\/biomes\.js['"]/.test(biomeGlsl)) {
    fail('ssot-glsl', 'src/shaders/biome.js', 'Does not import shared biome thresholds from src/world/biomes.js', 'Export BIOME_THRESHOLDS from src/world/biomes.js and splice them into src/shaders/biome.js.');
  }
}

// 7. No raw retryAt/retryAfter lazy-loader duplication outside src/render/lazy-asset.js
const RETRY_RE = /\bretryAt\b|\bretryAfter\b/;
for (const [rel, clean] of cleaned.entries()) {
  if (rel === 'src/render/lazy-asset.js') continue;
  if (RETRY_RE.test(clean)) {
    fail('single-lazy-loader', rel, 'Hand-rolls retryAt/retryAfter lazy asset loader', 'Use createLazyAsset(...) from src/render/lazy-asset.js.');
  }
}

// Report summary
const byRule = new Map();
for (const v of violations) byRule.set(v.rule, (byRule.get(v.rule) || 0) + 1);

if (violations.length === 0) {
  console.log(`arch-check: OK (${files.length} files, 0 cycles, 0 boundary violations)`);
  process.exit(0);
}

console.error(`arch-check: ${violations.length} violation(s) across ${files.length} files:\n`);
for (const v of violations) {
  console.error(`  [${v.rule}] ${v.file}: ${v.detail}`);
  console.error(`    fix: ${v.fix}`);
}
console.error('\nSummary by rule:');
for (const [rule, count] of [...byRule.entries()].sort()) {
  console.error(`  ${rule.padEnd(20)} ${count}`);
}
process.exit(1);
