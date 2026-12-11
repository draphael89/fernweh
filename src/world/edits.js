// What has been done to the land since it was made: a list of edits that land() applies last,
// so every store of the land (the drawn levels, the collision probes, the animals' map) gets
// them from the one definition. The list is that world's save, and the sandbox's undo stack.
//
// Behind `?edits`, `?sandbox` or `?unbound=1` in the address. Without any of them nothing here is
// compiled, and with an empty list the land's shader is the one it always was.
import { readJson, writeJson } from '../core/storage.js';

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
// Unbound (docs/unbound.md): the mode that holds the god powers and the fighting. It is one
// traveller's own, so an invitation to a companion's world (?room=) turns it off whole.
export const UNBOUND = !!params && params.get('unbound') === '1' && !params.has('room');
export const SANDBOX = !!params?.has('sandbox') || UNBOUND;
export const EDITS_ON = SANDBOX || !!params?.has('edits');
// How many edits one world may hold. A mountain split can use up to four (part, cleft, two fans).
export const EDITS_MAX = 128;
const ROWS = 3;
// Where a world's list is kept. The sandbox keeps its own, apart from anything the adventure
// saves, and Unbound its own apart from the sandbox's; a stepped run (?paused=1) keeps nothing,
// as nothing else in it does. `?edits=keep` is for judging a reload.
export function storageKey(seed) {
  if (!EDITS_ON) return null;
  if (params.get('edits') === 'keep') return `fernweh:edits-kept:${seed}`;
  if (!SANDBOX || params.get('paused') === '1') return null;
  return UNBOUND ? `fernweh:unbound:${seed}:edits` : `fernweh:sandbox:${seed}:edits`;
}

// Every kind of edit there is, by the number the land's third row keeps for it. An edit of a
// kind not written here is refused where it is cast, and the land's shader does nothing for a
// number it does not know: a new kind can never be taken for a cleft or a part.
// 5 to 9 are kept for kinds still to come (docs/unbound.md says whose).
export const KIND = Object.freeze({ cleft: 0, heap: 1, furrow: 2, part: 3, crater: 4 });
const codeOf = (e) => {
  const code = KIND[e?.kind];
  if (code === undefined) throw new Error(`edits: there is no kind of edit called ${JSON.stringify(e?.kind)}`);
  return code;
};

// A cleft: a level floor between two points, `half` metres to each side of the line between
// them, at `fa` metres high at `a` and `fb` at `b`. Its walls lean back, rising `wall` metres
// for each metre out, until they meet the ground as it was. Past either end the floor rises
// at the same rate, so a cut that stops inside a hill is closed by a wall.
//
// A furrow: a cleft that keeps to the ground it is cut in, `deep` metres under it from end to
// end, so it lies over a hill and down a valley as a line drawn on them does. Its floor is as
// wide and its walls lean as a cleft's do.
//
// A heap: rock laid on the ground about a point, `long` metres each way along `dir` and `wide`
// across it, `high` in the middle, falling away to nothing with no edge to it.
//
// A crater: a bowl about a point, `r` metres from its middle to its lip and `deep` in the middle,
// with the ground thrown up `rim` metres high in a ring about the lip. It ends CRATER_REACH
// times `r` from its middle.
//
// Each sample of the land stands for a whole texel, and the far levels' texels are wider than
// a cut. So an edit gives its average over the texel, which for both shapes has a closed form:
// far away a cleft becomes a shallower, wider dip of the same cross-section, and never a hole
// that comes and goes with where the samples fall.
//
// Ground an edit has laid bare says so in the land's second number, the one that is its gullies
// and crests and never leaves -1 to 1: at FRESH nothing of the old ground is left, and between
// is the worn edge of it. Whatever draws the ground or plants it reads that back with these two.
export const FRESH_GLSL = `
const float FRESH = 8.0;
float freshOf(float y) { return clamp((y - 1.0) / (FRESH - 1.0), 0.0, 1.0); }
float ridgeOf(float y) { return clamp(y, -1.0, 1.0) * (1.0 - freshOf(y)); }
`;

// How far a crater reaches, in its own radii: past this it changes nothing.
export const CRATER_REACH = 1.5;

// What one cleft takes from a point of ground and what one heap lays on it, each from the two
// rows of numbers the land keeps for it. The land sums these (EDITS_GLSL); the mark of a cut
// not yet cast asks them the same question (src/render/blade-view.js).
export const SHAPES_GLSL = `
// The cross-section's area from the middle out to x: full depth over the floor, falling to
// nothing up the wall.
float cleftArea(float x, float depth, float hw, float rise) {
  float a = min(abs(x), hw + depth / rise);
  float wall = max(a - hw, 0.0);
  return sign(x) * (depth * a - 0.5 * rise * wall * wall);
}

// A: a.xz, b.xz. B: the floor's height at a, at b; half its width; the walls' rise.
// sag: how far the floor bows downward under the middle of the cut (0 at both mouths, deepest at t = 0.5).
float cleftTake(vec2 p, float texel, float h, vec4 A, vec4 B, float sag) {
  vec2 ab = A.zw - A.xy;
  float len = max(length(ab), 1e-3);
  vec2 along = ab / len;
  vec2 q = p - A.xy;
  float s = dot(q, along);
  float d = dot(q, vec2(-along.y, along.x));
  float past = max(max(-s, s - len), 0.0);
  float t = clamp(s / len, 0.0, 1.0);
  float floorH = mix(B.x, B.y, t) - sag * 4.0 * t * (1.0 - t);
  float depth = h - (floorH + past * B.w);
  if (depth <= 0.0) return 0.0;
  float reach = 0.5 * texel;
  if (abs(d) - reach >= B.z + depth / B.w) return 0.0;
  return (cleftArea(d + reach, depth, B.z, B.w) - cleftArea(d - reach, depth, B.z, B.w)) / texel;
}
float cleftTake(vec2 p, float texel, float h, vec4 A, vec4 B) {
  return cleftTake(p, texel, h, A, B, 0.0);
}

// A mountain parted asunder: moves ground on each side of the line outward by gap metres,
// fading smoothly to zero over fade metres beyond the rim, and buckling the compressed rims
// upward in proportion to the lateral squeeze. A: a.xz, b.xz. B: gap, fade, baseH, heave.
vec2 partShift(vec2 p, float texel, vec4 A, vec4 B, float endFade, out float lift, out float rim) {
  lift = 0.0;
  rim = 0.0;
  vec2 ab = A.zw - A.xy;
  float len = max(length(ab), 1e-3);
  vec2 along = ab / len;
  vec2 perp = vec2(-along.y, along.x);
  vec2 q = p - A.xy;
  float s = dot(q, along);
  float d = dot(q, perp);
  float ef = max(endFade, 1.0);
  float alongW = smoothstep(-ef, ef * 0.4, s) * (1.0 - smoothstep(len - ef * 0.4, len + ef, s));
  if (alongW <= 0.001) return vec2(0.0);
  float gap = B.x, fade = max(B.y, 1.0);
  float ad = abs(d);
  if (ad >= gap + fade) return vec2(0.0);
  float sgn = clamp(d / max(0.5 * texel, 2.0), -1.0, 1.0);
  float u = clamp((ad - gap) / fade, 0.0, 1.0);
  float om = 1.0 - u;
  float w = om * om * om * (1.0 + 3.0 * u);
  float dw = 12.0 * u * om * om;
  lift = (gap / fade) * dw * alongW * B.w;
  rim = alongW * (1.0 - smoothstep(gap, gap + fade * 0.22, ad));
  return perp * (sgn * gap * w * alongW);
}

// A: a.xz, b.xz. B: how far under the ground its floor lies; nothing; half its width; the walls' rise.
float furrowTake(vec2 p, float texel, vec4 A, vec4 B) {
  vec2 ab = A.zw - A.xy;
  float len = max(length(ab), 1e-3);
  vec2 along = ab / len;
  vec2 q = p - A.xy;
  float s = dot(q, along);
  float d = dot(q, vec2(-along.y, along.x));
  float depth = B.x - max(max(-s, s - len), 0.0) * B.w;
  if (depth <= 0.0) return 0.0;
  float reach = 0.5 * texel;
  if (abs(d) - reach >= B.z + depth / B.w) return 0.0;
  return (cleftArea(d + reach, depth, B.z, B.w) - cleftArea(d - reach, depth, B.z, B.w)) / texel;
}

// A heap's profile each way is (1 - t*t) squared. This is that, summed from the middle out to t.
float heapRun(float t) {
  t = clamp(t, -1.0, 1.0);
  float t2 = t * t;
  return t * (1.0 - t2 * 0.6666667 + t2 * t2 * 0.2);
}
float heapMean(float x, float reach, float span) {
  return (heapRun((x + reach) / span) - heapRun((x - reach) / span)) * span / (2.0 * reach);
}

// A: its middle, the way it lies (a unit vector). B: half its length, half its width, its height.
float heapGive(vec2 p, float texel, vec4 A, vec4 B) {
  vec2 q = p - A.xy;
  float u = dot(q, A.zw), v = dot(q, vec2(-A.w, A.z));
  float reach = 0.5 * texel;
  if (abs(u) - reach >= B.x || abs(v) - reach >= B.y) return 0.0;
  return B.z * heapMean(u, reach, B.x) * heapMean(v, reach, B.y);
}

// What a crater does to the ground's height at a point: down in the bowl, up on the rim.
// A: its middle, r, deep. B: the rim's height. A far level's texel is wider than a small
// crater, so there it is spread as wide as the texel and made as much shallower: the same
// hollow, and never one that comes and goes with where the samples fall.
float craterShift(vec2 p, float texel, vec4 A, vec4 B) {
  float r = max(A.z, 1e-3);
  float wide2 = r * r + 0.25 * texel * texel;
  float q = length(p - A.xy) / sqrt(wide2);
  if (q >= ${CRATER_REACH.toFixed(1)}) return 0.0;
  float bowl = max(1.0 - q * q, 0.0);
  float u = (q - 1.05) / 0.45;
  float lip = max(1.0 - u * u, 0.0);
  return (B.x * lip * lip - A.w * bowl * bowl) * (r * r / wide2);
}
`;

export const EDITS_GLSL = `
uniform sampler2D uEdits;     // a column to an edit: its two rows of numbers, then its kind
uniform int uEditCount;
${FRESH_GLSL}
${SHAPES_GLSL}
vec4 land(vec2 p, float texel) {
  vec2 sp = p;
  float heaveMult = 0.0, heaveBase = 0.0, heaveW = 0.0, sheared = 0.0;
  for (int i = uEditCount - 1; i >= 0; i--) {
    vec4 C = texelFetch(uEdits, ivec2(i, 2), 0);
    if (int(C.x + 0.5) != ${KIND.part}) continue;
    vec4 A = texelFetch(uEdits, ivec2(i, 0), 0), B = texelFetch(uEdits, ivec2(i, 1), 0);
    float lift, rim;
    sp -= partShift(sp, texel, A, B, C.y, lift, rim);
    heaveMult += lift;
    heaveBase += B.z * lift;
    heaveW += lift;
    sheared = max(sheared, rim);
  }
  vec4 t = landMade(sp, texel);
  float moved = sheared * 0.55;      // the most any one edit took from this ground or laid on it, m
  if (heaveW > 0.001) {
    float baseH = heaveBase / heaveW;
    float liftAmt = max(t.x - baseH, 0.0) * heaveMult;
    t.x += liftAmt;
    moved = max(moved, liftAmt * 0.12);
  }
  for (int i = 0; i < uEditCount; i++) {
    vec4 A = texelFetch(uEdits, ivec2(i, 0), 0), B = texelFetch(uEdits, ivec2(i, 1), 0), C = texelFetch(uEdits, ivec2(i, 2), 0);
    float by = 0.0;
    int kind = int(C.x + 0.5);
    if (kind == ${KIND.cleft}) { by = cleftTake(p, texel, t.x, A, B, C.y); t.x -= by; }
    else if (kind == ${KIND.heap}) { by = heapGive(p, texel, A, B); t.x += by; }
    else if (kind == ${KIND.furrow}) { by = furrowTake(p, texel, A, B); t.x -= by; }
    else if (kind == ${KIND.crater}) { float d = craterShift(p, texel, A, B); t.x += d; by = abs(d); }
    // A part has been dealt with above, and a number that names no kind does nothing.
    moved = max(moved, by);
  }
  t.y = mix(t.y, FRESH, smoothstep(0.1, 1.0, moved));
  return t;
}
`;

// A line of someone else's shader that a splice hangs on has moved. Said as the page loads, by
// name, with the file the line was in and where the list of such lines is kept.
export const moved = (who, what, file) => new Error(`${who}: ${what} is not where it was (${file}; docs/unbound.md, "Lines a splice hangs on")`);

// The land's own source with the edits laid over it. The land as it was made keeps its
// body and gives up its name.
export function editedLand(landGlsl) {
  const made = 'vec4 land(vec2 p, float texel) {';
  if (landGlsl.split(made).length !== 2) throw moved('edits', 'land()', 'src/shaders/terrain-gen.js');
  return landGlsl.replace(made, 'vec4 landMade(vec2 p, float texel) {') + EDITS_GLSL;
}

// Every edit also says how high the land stands about it (`over`): no higher than that anywhere
// within ABOUT metres of its bounds, itself included. A shadow is as long as what casts it is
// high, and the far levels blend an edit's texels with the ground beside them, so it is this
// height, and not the edit's own, that says how far downsun the shadows must be made again.
export const ABOUT = 400;

// The shaders that draw the ground and plant it, taught to read the mark. They are the game's
// own, changed here line by line, so that without an edit in the list the game runs the very
// shaders it always did; a line that has moved is said at once.
//
// Those shaders are other hands' to change (docs/unbound.md, "Lines a splice hangs on"), so each
// line is held by as little as will find it: a declaration by its name, whatever it is set to,
// and a line that must be rewritten by its shape, with what its owner wrote carried over. Only
// where the text itself is the meaning is it held whole.
const TERRAIN = 'src/shaders/terrain.js';
// A piece of text that must be there once, replaced whole.
function swap(src, from, to, what, file) {
  if (src.split(from).length !== 2) throw moved('edits', what, file);
  return src.replace(from, () => to);
}
// One line found by its shape (it must be there once), and what is made of it.
function reline(src, line, make, what, file) {
  const found = [...src.matchAll(new RegExp(line.source, 'g'))];
  if (found.length !== 1) throw moved('edits', what, file);
  return src.replace(found[0][0], () => make(found[0]));
}
// The same, with lines added after it.
const after = (src, line, add, what, file) => reline(src, line, (m) => m[0] + add, what, file);
// No tree stands on ground laid bare, in the forest drawn far off as in the trees planted.
const markedWorld = (src) => swap(src, `float treeStands(vec2 p, vec4 land, float steep, Biome b) {
  return woodland(p, land.x, steep, land.zw, b, land.y, true);
}`, `${FRESH_GLSL}float treeStands(vec2 p, vec4 land, float steep, Biome b) {
  return woodland(p, land.x, steep, land.zw, b, ridgeOf(land.y), true) * (1.0 - freshOf(land.y));
}`, 'treeStands()', 'src/shaders/world.js');

export function markedTerrain(fs) {
  fs = markedWorld(fs);
  fs = swap(fs, '\n  float ridge = t.y;\n', '\n  float fresh = freshOf(t.y);\n  float ridge = ridgeOf(t.y);\n', "the terrain's ridge", TERRAIN);
  // Bare ground is rock to everything that asks how steep the ground is before it grows turf.
  fs = after(fs, /\n  float slant = [^\n]*;\n/, '  slant = max(slant, 0.45 * fresh);\n', "the terrain's slant", TERRAIN);
  fs = after(fs, /\n  float soil = [^\n]*;\n/, '  soil *= 1.0 - fresh;\n', "the terrain's soil", TERRAIN);
  fs = after(fs, /\n  float ledges = [^\n]*;\n/, '  ledges *= 1.0 - fresh;\n', "the terrain's ledges", TERRAIN);
  fs = after(fs, /\n  vec3 albedo = [^\n]*;\n/, `  if (fresh > 0.0) {
    // Laid bare by an edit: unweathered rock, paler and its beds showing; broken stone where it lies level.
    vec3 bare = rock * (1.2 + 0.28 * strata + 0.16 * seam) * vec3(1.04, 1.0, 0.95);
    bare = mix(bare, bare * (0.46 + 0.96 * fine.z), (1.0 - smoothstep(0.16, 0.42, steep)) * rockKeep);
    albedo = mix(albedo, bare, fresh);
  }
`, "the terrain's albedo", TERRAIN);
  // No hanging forest on a karst wall laid bare: the line that mixes it in, with less of it.
  fs = reline(fs, /\n  albedo = mix\(albedo, ([^\n]*), ledge \* ([^\n]*)\);\n/, (m) => `\n  albedo = mix(albedo, ${m[1]}, ledge * ${m[2]} * (1.0 - fresh));\n`, "the terrain's karst ledges", TERRAIN);
  fs = after(fs, /\n  snow \*= [^\n]*;\n/, '  snow *= 1.0 - fresh;\n', "the terrain's snow", TERRAIN);
  return fs;
}

export function markedPlanting(fs) {
  fs = markedWorld(fs);
  return after(fs, /\n  float cutFrom = [^\n]*;\n/,
    '  // Nothing has grown yet where an edit laid the ground bare.\n  if (freshOf(t.y) > 0.3) return;\n', 'the planting', 'src/shaders/plants.js');
}

// The GPU builds a shader at its first draw into each kind of target, and for one the size of the
// land's that has been seen to take over a second. So each shader that only edited land needs is
// drawn once as the game opens, where nothing can come of it: `draw` runs here with all but one
// texel cut away, and its caller sees that the texel is never read. The first cast then waits
// for nothing.
export function firstDraw(gl, draw) {
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(0, 0, 1, 1);
  draw();
  gl.disable(gl.SCISSOR_TEST);
}

// The rectangle [x0, z0, x1, z1] outside which an edit changes nothing. A cleft's walls reach
// out by their height over their rise, so it must say how high the ground it meets stands (`top`).
export function boundsOf(e) {
  codeOf(e);
  if (e.kind === 'crater') {
    const out = e.r * CRATER_REACH;
    return [e.at[0] - out, e.at[1] - out, e.at[0] + out, e.at[1] + out];
  }
  if (e.kind === 'heap') {
    const [ux, uz] = e.dir;
    const x = Math.abs(ux) * e.long + Math.abs(uz) * e.wide, z = Math.abs(uz) * e.long + Math.abs(ux) * e.wide;
    return [e.at[0] - x, e.at[1] - z, e.at[0] + x, e.at[1] + z];
  }
  if (e.kind === 'part') {
    const out = Math.max(e.gap + e.fade, e.endFade || 220);
    return [Math.min(e.a[0], e.b[0]) - out, Math.min(e.a[1], e.b[1]) - out, Math.max(e.a[0], e.b[0]) + out, Math.max(e.a[1], e.b[1]) + out];
  }
  const lowFloor = e.kind === 'furrow' ? 0 : Math.min(e.fa, e.fb) - (e.sag || 0);
  const out = e.half + (e.kind === 'furrow' ? e.deep : Math.max(e.top - lowFloor, 0)) / e.wall;
  return [Math.min(e.a[0], e.b[0]) - out, Math.min(e.a[1], e.b[1]) - out, Math.max(e.a[0], e.b[0]) + out, Math.max(e.a[1], e.b[1]) + out];
}
export const union = (rects) => rects.reduce((u, r) => (u ? [Math.min(u[0], r[0]), Math.min(u[1], r[1]), Math.max(u[2], r[2]), Math.max(u[3], r[3])] : [...r]), null);
export const touches = (a, b) => !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);

// One kind, one way to keep it, to count it and to write it for the shader. Nothing here falls
// through to another kind: codeOf() has already refused whatever is not in KIND.
const withSea = (e) => ({ ...(e.dryPit ? { dryPit: true } : {}), ...(e.breach ? { breach: { ...e.breach } } : {}) });
const TIDY = {
  heap: (e) => ({ kind: 'heap', at: [...e.at], dir: [...e.dir], long: e.long, wide: e.wide, high: e.high, top: e.top, over: e.over ?? e.top }),
  furrow: (e) => ({ kind: 'furrow', a: [...e.a], b: [...e.b], deep: e.deep, half: e.half, wall: e.wall, top: e.top, over: e.over ?? e.top, ...withSea(e) }),
  part: (e) => ({ kind: 'part', a: [...e.a], b: [...e.b], gap: e.gap, fade: e.fade, baseH: e.baseH, heave: e.heave, endFade: e.endFade ?? 220, top: e.top, over: e.over ?? e.top }),
  cleft: (e) => ({ kind: 'cleft', a: [...e.a], b: [...e.b], fa: e.fa, fb: e.fb, half: e.half, wall: e.wall, ...(e.sag ? { sag: e.sag } : {}), top: e.top, over: e.over ?? e.top, ...withSea(e) }),
  crater: (e) => ({ kind: 'crater', at: [...e.at], r: e.r, deep: e.deep, rim: e.rim ?? 0, top: e.top, over: e.over ?? e.top }),
};
const NUMBERS = {
  heap: (e) => [...e.at, ...e.dir, e.long, e.wide, e.high],
  furrow: (e) => [...e.a, ...e.b, e.deep, e.half, e.wall],
  part: (e) => [...e.a, ...e.b, e.gap, e.fade, e.baseH, e.heave, e.endFade ?? 220],
  cleft: (e) => [...e.a, ...e.b, e.fa, e.fb, e.half, e.wall, e.sag ?? 0],
  crater: (e) => [...e.at, e.r, e.deep, e.rim ?? 0],
};
const ROWS_OF = {
  heap: (e) => [[e.at[0], e.at[1], e.dir[0], e.dir[1]], [e.long, e.wide, e.high, 0]],
  furrow: (e) => [[e.a[0], e.a[1], e.b[0], e.b[1]], [e.deep, 0, e.half, e.wall]],
  part: (e) => [[e.a[0], e.a[1], e.b[0], e.b[1]], [e.gap, e.fade, e.baseH, e.heave]],
  cleft: (e) => [[e.a[0], e.a[1], e.b[0], e.b[1]], [e.fa, e.fb, e.half, e.wall]],
  crater: (e) => [[e.at[0], e.at[1], e.r, e.deep], [e.rim ?? 0, 0, 0, 0]],
};
const tidy = (e) => { codeOf(e); return TIDY[e.kind](e); };
const numbers = (e) => { codeOf(e); return NUMBERS[e.kind](e); };
// Whether a kept edit can be read at all: of a kind there is, and every number of it a number.
// A list kept by a build that knew more kinds than this one loses those casts, and no others.
const sound = (e) => {
  if (!e || KIND[e.kind] === undefined) return false;
  try { return [...numbers(e), e.top, e.over ?? e.top].every(Number.isFinite); } catch { return false; }
};

// An edit's two rows of numbers, as SHAPES_GLSL reads them.
export const rowsOf = (e) => { codeOf(e); return ROWS_OF[e.kind](e); };
// And its kind + per-edit metadata, as the land's third row keeps it.
export const kindOf = (e) => codeOf(e);
export const metaOf = (e) => [
  codeOf(e),
  e.kind === 'part' ? (e.endFade ?? 220) : e.kind === 'cleft' ? (e.sag ?? 0) : 0,
  e.dryPit ? -1 : (e.breach ? e.breach.mouth : 0),
  e.breach ? e.breach.reached : 0,
];

// Script copy of craterShift (identical to SHAPES_GLSL): how much higher the ground stands at a
// point for a crater, in metres; lower is less than nothing.
export function craterEval(e, x, z, texel = 0) {
  const r = Math.max(e.r, 1e-3), wide2 = r * r + 0.25 * texel * texel;
  const q = Math.hypot(x - e.at[0], z - e.at[1]) / Math.sqrt(wide2);
  if (q >= CRATER_REACH) return 0;
  const bowl = Math.max(1 - q * q, 0), u = (q - 1.05) / 0.45, lip = Math.max(1 - u * u, 0);
  return ((e.rim ?? 0) * lip * lip - e.deep * bowl * bowl) * (r * r / wide2);
}

// Script copy of partShift (identical to SHAPES_GLSL) so the planner weighs the exact shift.
export function partEval(e, x, z, texel = 4) {
  const abx = e.b[0] - e.a[0], abz = e.b[1] - e.a[1], len = Math.max(Math.hypot(abx, abz), 1e-3);
  const ux = abx / len, uz = abz / len, px = -uz, pz = ux;
  const qx = x - e.a[0], qz = z - e.a[1];
  const s = qx * ux + qz * uz, d = qx * px + qz * pz;
  const ef = Math.max(e.endFade ?? 220, 1);
  const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const alongW = ss(-ef, ef * 0.4, s) * (1 - ss(len - ef * 0.4, len + ef, s));
  if (alongW <= 0.001) return { sx: x, sz: z, lift: 0, rim: 0, moved: false };
  const gap = e.gap, fade = Math.max(e.fade, 1), ad = Math.abs(d);
  if (ad >= gap + fade) return { sx: x, sz: z, lift: 0, rim: 0, moved: false };
  const sgn = Math.min(1, Math.max(-1, d / Math.max(0.5 * texel, 2)));
  const u = Math.min(1, Math.max(0, (ad - gap) / fade)), om = 1 - u;
  const w = om * om * om * (1 + 3 * u), dw = 12 * u * om * om;
  const shift = gap * w * alongW;
  return {
    sx: x - px * (sgn * shift),
    sz: z - pz * (sgn * shift),
    lift: (gap / fade) * dw * alongW * e.heave,
    rim: alongW * (1 - ss(gap, gap + fade * 0.22, ad)),
    moved: true,
  };
}

export const edits = {
  // What has been cast on this world, oldest first: [{ id, edits: [...], pending: [...] }].
  // A cast's pending edits are saved with it and not yet in the land: rock still in the air.
  casts: [],
  // What land() applies now, in order.
  list: [],
  uniforms: { uEditCount: 0 },
  key: null,              // where this world's list is kept, if it is kept
  queue: [],              // what is left to do to bring every store of the land up to date
  budget: 400000,         // texels a frame may make again while there is a queue
  version: 0,
  nextId: 1,
  watchers: new Set(),
  get count() { return EDITS_ON ? this.list.length : 0; },

  // The list as the shader reads it, made for the first store of the land that asks.
  attach(gl, make) {
    if (this.gl === gl) return;
    this.gl = gl;
    this.data = new Float32Array(EDITS_MAX * ROWS * 4);
    this.tex = make(gl, { w: EDITS_MAX, h: ROWS, format: 'rgba32f', filter: 'nearest' });
    this.uniforms.uEdits = this.tex;
    this.pack();
  },

  pack() {
    this.list = this.casts.flatMap((c) => c.edits);
    this.uniforms.uEditCount = this.list.length;
    if (!this.gl) return;
    const { gl, data } = this;
    data.fill(0);
    this.list.forEach((e, i) => {
      const [A, B] = rowsOf(e);
      data.set(A, i * 4);
      data.set(B, (EDITS_MAX + i) * 4);
      data.set(metaOf(e), (2 * EDITS_MAX + i) * 4);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, EDITS_MAX, ROWS, gl.RGBA, gl.FLOAT, data);
  },

  room(n = 1) { return this.casts.reduce((k, c) => k + c.edits.length + c.pending.length, 0) + n <= EDITS_MAX; },

  // The whole list at once, with nothing told to the stores: for loading, and for judges that
  // refresh by hand. Each item is one cast of one edit.
  set(list) {
    if (list.length > EDITS_MAX) throw new Error(`edits: at most ${EDITS_MAX}`);
    this.casts = list.map((e) => ({ id: this.nextId++, edits: [tidy(e)], pending: [] }));
    this.pack();
  },

  // One cast: what it does to the land now, and what it will do when its rock has come down.
  // Every store of the land is told. Returns the cast, or null where the world can hold no more.
  cast(now, later = []) {
    if (!this.room(now.length + later.length)) return null;
    const cast = { id: this.nextId++, edits: now.map(tidy), pending: later.map(tidy) };
    this.casts.push(cast);
    this.pack();
    this.changed(cast.edits);
    this.save();
    return cast;
  },

  // The rock has landed: what a cast was still to do is done.
  settle(id) {
    const cast = this.casts.find((c) => c.id === id);
    if (!cast || !cast.pending.length) return false;
    const landed = cast.pending;
    cast.edits.push(...landed);
    cast.pending = [];
    this.pack();
    this.changed(landed);
    this.save();
    return true;
  },

  // The last cast taken back, whether or not its rock had landed.
  undo() {
    const cast = this.casts.pop();
    if (!cast) return null;
    this.pack();
    this.changed(cast.edits);
    this.save();
    return cast;
  },

  clear() {
    const all = this.list;
    this.casts = [];
    this.pack();
    this.changed(all);
    this.save();
  },

  // Whoever keeps a copy of the land says here what it must do when the land changes inside a
  // rectangle, about which it stands no higher than `over`: fn({ rect, over }) returns steps,
  // each { order, name, run(immediate) }. A step returns how many texels it made again, or
  // false if it must wait and be asked again.
  watch(fn) {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  },

  // The land is different inside these edits' bounds. In order: every level's heights first,
  // because one level's shadows are cast by the others, then the shadows, then the rest.
  changed(touched) {
    if (!touched.length) return;
    const change = { rect: union(touched.map(boundsOf)), over: Math.max(...touched.map((e) => e.over ?? e.top)) };
    const steps = [];
    for (const fn of this.watchers) steps.push(...(fn(change) || []));
    steps.sort((a, b) => a.order - b.order);
    this.queue.push(...steps);
    this.version++;
  },

  // Called once a frame by the land. Does what is queued, up to a frame's share of it; all of
  // it when `immediate`, waiting for the GPU.
  run(immediate = false) {
    let spent = 0;
    while (this.queue.length && (immediate || spent < this.budget)) {
      const done = this.queue[0].run(immediate);
      if (done === false) break;
      this.queue.shift();
      spent += done || 0;
    }
    return spent;
  },
  get settled() { return !this.queue.length; },

  // What no cast may cut or bury, by kind: fn(rect) returns the guards near the rectangle
  // (src/world/guarded.js). The planner asks before every cast.
  protectors: new Map(),
  protect(kind, fn) {
    this.protectors.set(kind, fn);
    return () => this.protectors.delete(kind);
  },
  guarded(rect) {
    const out = [];
    for (const fn of this.protectors.values()) out.push(...fn(rect));
    return out;
  },

  // A world's list is kept under its seed. A cast still falling when the page went away is
  // found finished: its rock is on the ground.
  load(key) {
    this.key = key;
    this.casts = [];
    if (!key) return this.pack();
    const kept = readJson(key, null);
    for (const c of kept?.casts || []) {
      const all = [...(c.edits || []), ...(c.pending || [])];
      if (!all.length || !all.every(sound) || !this.room(all.length)) continue;
      const clean = all.map((e) => {
        const t = tidy(e);
        if (t.breach) t.breach.reached = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]);
        return t;
      });
      this.casts.push({ id: this.nextId++, edits: clean, pending: [] });
    }
    this.pack();
  },

  save() {
    if (!this.key) return;
    writeJson(this.key, { v: 1, casts: this.casts.map((c) => ({ edits: c.edits, pending: c.pending })) });
  },
};
