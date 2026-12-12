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
export const SANDBOX = (!!params?.has('sandbox') && !params.has('room')) || UNBOUND;
export const EDITS_ON = SANDBOX || (!!params?.has('edits') && !params.has('room'));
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
// 5 to 9 are the cataclysms' (src/unbound/spells/): what a star, a sundering, a maw, a pyre and
// a tempest each leave in the land, one edit to a cast however much it is made of.
export const KIND = Object.freeze({ cleft: 0, heap: 1, furrow: 2, part: 3, crater: 4, impact: 5, sunder: 6, maw: 7, cone: 8, scour: 9 });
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
// Past FRESH the same number says the bare ground is burnt as well: at BURNT it is cinder and
// glass. Whoever reads only freshOf() sees burnt ground as bare, which it is.
export const FRESH_GLSL = `
const float FRESH = 8.0;
const float BURNT = 12.0;
float freshOf(float y) { return clamp((y - 1.0) / (FRESH - 1.0), 0.0, 1.0); }
float ridgeOf(float y) { return clamp(y, -1.0, 1.0) * (1.0 - freshOf(y)); }
float burntOf(float y) { return clamp((y - FRESH) / (BURNT - FRESH), 0.0, 1.0); }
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

// ------------------------------------------------------------------------------------------
// The cataclysms (src/unbound/spells/): five shapes, each a whole event in one edit. Each gives
// three numbers for a point of ground: how much higher it stands (lower is less than nothing),
// how much of it is laid bare (in metres moved, as the other kinds count it), and how much of
// that is burnt (0 to 1). Nothing in them is drawn by lot: every arm, ray and lesser crater is
// placed by a turn (an angle the cast gives) through sines of small numbers, so that the script's
// copy below (SHIFT) and the shader's agree to the millimetre.
export const IMPACT_REACH = 2.2, MAW_REACH = 2.0;
export const scourReach = (half, amp) => half * 2.9 + amp * 1.45;
export const CATACLYSM_GLSL = `
const float TURN = 6.2831853;
// What is left of a shape w metres wide once it is spread over a texel: all of it near, less far off.
float fineOf(float w, float texel) { return w * w / (w * w + 0.25 * texel * texel); }
float wrapTurn(float a) { return a - TURN * floor(a / TURN + 0.5); }
// A small plain crater about the origin: craterShift() again, with its mark.
vec3 pitShift(vec2 v, float texel, float r, float deep, float rim) {
  float wide2 = r * r + 0.25 * texel * texel;
  float q = length(v) / sqrt(wide2);
  if (q >= 1.5) return vec3(0.0);
  float bowl = max(1.0 - q * q, 0.0);
  float u = (q - 1.05) / 0.45;
  float lip = max(1.0 - u * u, 0.0);
  float k = r * r / wide2;
  return vec3((rim * lip * lip - deep * bowl * bowl) * k, (rim * lip * lip + deep * bowl) * k, bowl * k);
}

// Where a star fell: a wide flat floor under terraced walls, a peak thrown back up in its middle,
// a scalloped rim, rays of thrown rock running out from it over burnt ground, and the lesser
// craters of what fell before it.
// A: its middle, r, deep. B: the rim's height, its turn, the peak as a share of deep, how many
// lesser craters have fallen (each as deep for its width as the great one, so that a cast the
// sea shallows is shallowed everywhere). C.y: how much of the great one is there.
vec3 impactShift(vec2 p, float texel, vec4 A, vec4 B, vec4 C) {
  vec2 v = p - A.xy;
  float r = max(A.z, 1e-3), d = length(v);
  if (d >= r * ${IMPACT_REACH.toFixed(1)}) return vec3(0.0);
  float turn = B.y;
  vec3 s = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    if (fi >= B.w - 0.5) break;
    float a = turn + fi * 2.39996;
    float away = r * (1.36 + 0.3 * sin(fi * 1.7 + turn * 2.0));
    float rs = r * (0.16 + 0.05 * sin(fi * 2.3 + turn));
    vec3 one = pitShift(v - vec2(cos(a), sin(a)) * away, texel, rs, rs * A.w / r, rs * 0.15);
    s.x += one.x;
    s.yz = max(s.yz, one.yz);
  }
  if (C.y > 0.001) {
    float th = atan(v.y, v.x);
    float wob = 1.0 + 0.05 * sin(3.0 * th + turn) + 0.03 * sin(7.0 * th + 2.3 * turn) + 0.018 * sin(13.0 * th - 1.7 * turn);
    float wide2 = r * r + 0.25 * texel * texel, k = r * r / wide2 * C.y;
    float q = d / (sqrt(wide2) * wob);
    float w = clamp((1.0 - q) / 0.46, 0.0, 1.0);
    w = clamp(w + 0.04 * sin(w * 18.85) * fineOf(r * 0.07, texel), 0.0, 1.0);
    float wall = w * w * (3.0 - 2.0 * w);
    float pk = max(1.0 - q * q / 0.04, 0.0);
    pk *= pk;
    float rim = B.x * (1.0 + 0.3 * sin(5.0 * th + 1.3 * turn));
    float lip = q < 1.0 ? smoothstep(0.74, 1.0, q) : exp(-(q - 1.0) * 3.0) * (1.0 - smoothstep(1.45, 1.95, q));
    float ray = 0.5 + 0.5 * sin(11.0 * th + 3.0 * turn + 1.5 * sin(4.0 * th - turn));
    ray = ray * ray * ray;
    float thrown = q > 1.0 ? exp(-(q - 1.0) * 1.6) * (1.0 - smoothstep(1.45, 1.95, q)) * smoothstep(1.0, 1.12, q) : 0.0;
    float rays = (ray - 0.3) * thrown * fineOf(d * 0.12, texel);
    s.x += (A.w * (B.z * pk - wall) + rim * lip + B.x * 0.5 * rays) * k;
    s.y = max(s.y, (A.w * wall + rim * lip + B.x * 2.0 * max(rays, 0.0)) * k);
    s.z = max(s.z, max(wall * (1.0 - 0.6 * pk), (1.0 - ray) * thrown * 0.8) * k);
  }
  return s;
}

// The earth sundered: cracks racing out from one point, each wandering as it goes and forking
// once, a pit where they meet, and between them the ground broken into plates, each heaved and
// tilted its own way.
// A: its middle, how far the cracks run, how deep. B: how many arms, its turn, how far the
// plates are heaved, half a crack's width at the middle.
vec3 sunderShift(vec2 p, float texel, vec4 A, vec4 B) {
  vec2 v = p - A.xy;
  float r = max(A.z, 1e-3), d = length(v);
  if (d >= r) return vec3(0.0);
  float n = clamp(B.x, 3.0, 12.0), turn = B.y, u = d / r, th = atan(v.y, v.x);
  float crack = 0.0, below = 7.0, above = 7.0, whose = 0.0;
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    if (fi >= n - 0.5) break;
    float a = turn + fi * TURN / n + 0.2 * sin(fi * 2.1 + turn * 3.0) + (0.15 * sin(d * 0.011 + fi * 1.3) + 0.05 * sin(d * 0.043 + fi * 2.9)) * smoothstep(0.0, 0.3, u);
    float off = wrapTurn(th - a);
    if (off >= 0.0) { if (off < below) { below = off; whose = fi; } } else if (-off < above) above = -off;
    float along = u / (0.62 + 0.38 * (0.5 + 0.5 * sin(fi * 4.3 + turn)));
    if (along >= 1.0) continue;
    float w = B.w * (0.3 + 0.7 * (1.0 - along)), deep = A.w * (1.0 - along * along);
    float lat = abs(off) < 1.5 ? d * abs(sin(off)) : d;
    crack = max(crack, deep * (1.0 - smoothstep(0.3 * w, w, lat)) * fineOf(w, texel));
    if (along > 0.45) {
      float offB = wrapTurn(off - 0.36 * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0) * (along - 0.45) / 0.55);
      float latB = abs(offB) < 1.5 ? d * abs(sin(offB)) : d;
      crack = max(crack, deep * 0.6 * (1.0 - smoothstep(0.18 * w, 0.6 * w, latB)) * fineOf(0.6 * w, texel));
    }
  }
  float pit = max(1.0 - u * u / 0.0256, 0.0);
  pit = A.w * 0.8 * pit * pit;
  float across = below / max(below + above, 1e-3);
  float tilt = sin(whose * 2.7 + turn * 5.0), lift = 0.5 + 0.5 * sin(whose * 1.9 + turn * 2.0);
  float env = smoothstep(0.03, 0.22, u) * (1.0 - smoothstep(0.34, 0.6, u));
  float plate = B.z * env * (0.25 * lift + tilt * (across - 0.5)) * fineOf(d * (below + above) * 0.5 + 1.0, texel);
  float took = max(crack, pit);
  return vec3(plate - took, took + 2.0 * max(abs(plate) - 0.35 * B.z, 0.0), 0.85 * smoothstep(0.35, 0.9, took / max(A.w, 1e-3)));
}

// Where a maw drank the ground: half a sphere taken out of it, sheer at the lip, its floor
// grooved in a spiral, and the land about it wound up into the same spiral as it was dragged in.
// A: its middle, r, deep. B: how high the wound ground stands, its turn, how tightly it winds,
// how many arms.
vec3 mawShift(vec2 p, float texel, vec4 A, vec4 B) {
  vec2 v = p - A.xy;
  float r = max(A.z, 1e-3), wide2 = r * r + 0.25 * texel * texel, d = length(v), q = d / sqrt(wide2);
  if (q >= ${MAW_REACH.toFixed(1)}) return vec3(0.0);
  float k = r * r / wide2;
  float groove = 0.5 + 0.5 * sin(B.w * atan(v.y, v.x) + B.z * log(max(q, 0.04)) + B.y);
  float fine = fineOf(d * 0.5 + 1.0, texel);
  float bowl = sqrt(max(1.0 - q * q, 0.0));
  float inner = A.w * bowl * (1.0 - 0.16 * groove * smoothstep(0.0, 0.3, q) * fine);
  float wound = q > 1.0 ? exp(-(q - 1.0) * 2.4) * (1.0 - smoothstep(1.55, 2.0, q)) * smoothstep(1.0, 1.1, q) : 0.0;
  float outer = B.x * (groove * groove - 0.22) * wound * fine;
  return vec3((outer - inner) * k, (inner + 2.0 * abs(outer)) * k, max(smoothstep(0.0, 0.12, bowl), (1.0 - groove) * wound * 0.75) * k);
}

// A mountain of fire raised out of the ground: flanks that steepen to the top, gullies down
// them, a throat in the summit, and one side of its lip standing lower, where the fire runs out.
// A: its middle, how far out its foot is, how high it stands. B: its throat as a share of that
// reach, its turn, how many gullies, how deep the throat is as a share of the height.
vec3 coneShift(vec2 p, float texel, vec4 A, vec4 B) {
  vec2 v = p - A.xy;
  float r = max(A.z, 1e-3), d = length(v), q = d / r;
  if (q >= 1.0) return vec3(0.0);
  float th = atan(v.y, v.x);
  float flank = pow(1.0 - q, 1.75);
  float g = sin(B.z * th + B.y + 0.9 * sin(q * 7.0 + B.y * 2.0));
  float h = A.w * flank * (1.0 + 0.3 * g * smoothstep(0.0, 0.5, q) * fineOf(d * 3.0 / max(B.z, 1.0) + 1.0, texel));
  float low = max(cos(th - B.y), 0.0);
  h *= 1.0 - 0.3 * low * low * low * (1.0 - smoothstep(B.x, B.x * 2.4, q));
  float s = q / max(B.x, 1e-3);
  h = min(h, A.w * (pow(1.0 - B.x, 1.75) - B.w * (1.0 - s * s)));
  return vec3(h, h, 0.8 * smoothstep(0.0, 0.05, flank));
}

// The path a tempest scoured: a trench that wanders as the funnel did, deeper here and
// shallower there, its spoil thrown up to both sides, and the pits its lightning left beside it.
// A: where it began and where it ended. B: half its width, how deep, its turn, how far it
// wanders to each side. C.y: how many pits.
float scourWander(float s, float turn, float amp) {
  return amp * (sin(s * 0.0105 + turn) + 0.4 * sin(s * 0.027 + 2.0 * turn)) * smoothstep(0.0, 140.0, s);
}
vec3 scourShift(vec2 p, float texel, vec4 A, vec4 B, vec4 C) {
  vec2 ab = A.zw - A.xy;
  float len = max(length(ab), 1e-3);
  vec2 along = ab / len, across = vec2(-along.y, along.x), v = p - A.xy;
  float s = dot(v, along), d = dot(v, across), reach = B.x * 2.9 + B.w * 1.45;
  if (s < -reach || s > len + reach || abs(d) > reach) return vec3(0.0);
  float sc = clamp(s, 0.0, len);
  float x = abs(d - scourWander(sc, B.z, B.w)) / max(B.x, 1e-3);
  float trench = max(1.0 - x * x, 0.0);
  trench *= trench;
  float lv = (x - 1.3) / 0.6, levee = max(1.0 - lv * lv, 0.0);
  levee *= levee;
  float taper = smoothstep(0.0, 2.0 * B.x, sc) * (1.0 - smoothstep(len - 2.0 * B.x, len, sc));
  float deep = B.y * (0.65 + 0.35 * sin(sc * 0.021 + B.z * 3.0)) * taper * fineOf(B.x, texel);
  vec3 r = vec3(deep * (0.22 * levee - trench), deep * (trench + 0.4 * levee), 0.3 * trench * taper);
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    if (fi >= C.y - 0.5) break;
    float sp = 150.0 + fi * 135.0;       // a pit keeps its place as the path grows longer
    if (sp > len - 2.0 * B.x) break;
    float side = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
    vec2 c = along * sp + across * (scourWander(sp, B.z, B.w) + side * B.x * (1.7 + 0.4 * sin(fi * 2.1 + B.z)));
    float rs = B.x * 0.42;
    vec3 one = pitShift(v - c, texel, rs, rs * 0.5, rs * 0.16);
    r.x += one.x;
    r.yz = max(r.yz, one.yz);
  }
  return r;
}
`;

// The script's copy of each of those, from the same rows of numbers the shader is given
// (rowsOf, metaOf): [metres higher, bare, burnt]. The planner weighs a cast with these, and
// tools/unbound/spells.mjs holds them to the land the GPU makes.
const TURN = Math.PI * 2;
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fineOf = (w, texel) => w * w / (w * w + 0.25 * texel * texel);
const wrapTurn = (a) => a - TURN * Math.floor(a / TURN + 0.5);
const gmod = (a, b) => a - b * Math.floor(a / b);
function pitShift(vx, vz, texel, r, deep, rim) {
  const wide2 = r * r + 0.25 * texel * texel, q = Math.hypot(vx, vz) / Math.sqrt(wide2);
  if (q >= 1.5) return [0, 0, 0];
  const bowl = Math.max(1 - q * q, 0), u = (q - 1.05) / 0.45, lip = Math.max(1 - u * u, 0), k = r * r / wide2;
  return [(rim * lip * lip - deep * bowl * bowl) * k, (rim * lip * lip + deep * bowl) * k, bowl * k];
}
const scourWander = (s, turn, amp) => amp * (Math.sin(s * 0.0105 + turn) + 0.4 * Math.sin(s * 0.027 + 2 * turn)) * sstep(0, 140, s);
export const SHIFT = {
  impact(x, z, texel, A, B, C) {
    const vx = x - A[0], vz = z - A[1], r = Math.max(A[2], 1e-3), d = Math.hypot(vx, vz);
    if (d >= r * IMPACT_REACH) return [0, 0, 0];
    const turn = B[1], s = [0, 0, 0];
    for (let i = 0; i < 8 && i < B[3] - 0.5; i++) {
      const a = turn + i * 2.39996, out = r * (1.36 + 0.3 * Math.sin(i * 1.7 + turn * 2)), rs = r * (0.16 + 0.05 * Math.sin(i * 2.3 + turn));
      const one = pitShift(vx - Math.cos(a) * out, vz - Math.sin(a) * out, texel, rs, rs * A[3] / r, rs * 0.15);
      s[0] += one[0];
      s[1] = Math.max(s[1], one[1]);
      s[2] = Math.max(s[2], one[2]);
    }
    if (C[1] > 0.001) {
      const th = Math.atan2(vz, vx);
      const wob = 1 + 0.05 * Math.sin(3 * th + turn) + 0.03 * Math.sin(7 * th + 2.3 * turn) + 0.018 * Math.sin(13 * th - 1.7 * turn);
      const wide2 = r * r + 0.25 * texel * texel, k = r * r / wide2 * C[1], q = d / (Math.sqrt(wide2) * wob);
      let w = clamp01((1 - q) / 0.46);
      w = clamp01(w + 0.04 * Math.sin(w * 18.85) * fineOf(r * 0.07, texel));
      const wall = w * w * (3 - 2 * w), pk = Math.max(1 - q * q / 0.04, 0) ** 2;
      const rim = B[0] * (1 + 0.3 * Math.sin(5 * th + 1.3 * turn));
      const lip = q < 1 ? sstep(0.74, 1, q) : Math.exp(-(q - 1) * 3) * (1 - sstep(1.45, 1.95, q));
      const ray = (0.5 + 0.5 * Math.sin(11 * th + 3 * turn + 1.5 * Math.sin(4 * th - turn))) ** 3;
      const thrown = q > 1 ? Math.exp(-(q - 1) * 1.6) * (1 - sstep(1.45, 1.95, q)) * sstep(1, 1.12, q) : 0;
      const rays = (ray - 0.3) * thrown * fineOf(d * 0.12, texel);
      s[0] += (A[3] * (B[2] * pk - wall) + rim * lip + B[0] * 0.5 * rays) * k;
      s[1] = Math.max(s[1], (A[3] * wall + rim * lip + B[0] * 2 * Math.max(rays, 0)) * k);
      s[2] = Math.max(s[2], Math.max(wall * (1 - 0.6 * pk), (1 - ray) * thrown * 0.8) * k);
    }
    return s;
  },
  sunder(x, z, texel, A, B) {
    const vx = x - A[0], vz = z - A[1], r = Math.max(A[2], 1e-3), d = Math.hypot(vx, vz);
    if (d >= r) return [0, 0, 0];
    const n = Math.min(Math.max(B[0], 3), 12), turn = B[1], u = d / r, th = Math.atan2(vz, vx);
    let crack = 0, below = 7, above = 7, whose = 0;
    for (let i = 0; i < 12 && i < n - 0.5; i++) {
      const a = turn + i * TURN / n + 0.2 * Math.sin(i * 2.1 + turn * 3) + (0.15 * Math.sin(d * 0.011 + i * 1.3) + 0.05 * Math.sin(d * 0.043 + i * 2.9)) * sstep(0, 0.3, u);
      const off = wrapTurn(th - a);
      if (off >= 0) { if (off < below) { below = off; whose = i; } } else if (-off < above) above = -off;
      const along = u / (0.62 + 0.38 * (0.5 + 0.5 * Math.sin(i * 4.3 + turn)));
      if (along >= 1) continue;
      const w = B[3] * (0.3 + 0.7 * (1 - along)), deep = A[3] * (1 - along * along);
      const lat = Math.abs(off) < 1.5 ? d * Math.abs(Math.sin(off)) : d;
      crack = Math.max(crack, deep * (1 - sstep(0.3 * w, w, lat)) * fineOf(w, texel));
      if (along > 0.45) {
        const offB = wrapTurn(off - 0.36 * (gmod(i, 2) < 0.5 ? 1 : -1) * (along - 0.45) / 0.55);
        const latB = Math.abs(offB) < 1.5 ? d * Math.abs(Math.sin(offB)) : d;
        crack = Math.max(crack, deep * 0.6 * (1 - sstep(0.18 * w, 0.6 * w, latB)) * fineOf(0.6 * w, texel));
      }
    }
    const pit = A[3] * 0.8 * Math.max(1 - u * u / 0.0256, 0) ** 2;
    const across = below / Math.max(below + above, 1e-3);
    const tilt = Math.sin(whose * 2.7 + turn * 5), lift = 0.5 + 0.5 * Math.sin(whose * 1.9 + turn * 2);
    const env = sstep(0.03, 0.22, u) * (1 - sstep(0.34, 0.6, u));
    const plate = B[2] * env * (0.25 * lift + tilt * (across - 0.5)) * fineOf(d * (below + above) * 0.5 + 1, texel);
    const took = Math.max(crack, pit);
    return [plate - took, took + 2 * Math.max(Math.abs(plate) - 0.35 * B[2], 0), 0.85 * sstep(0.35, 0.9, took / Math.max(A[3], 1e-3))];
  },
  maw(x, z, texel, A, B) {
    const vx = x - A[0], vz = z - A[1], r = Math.max(A[2], 1e-3), wide2 = r * r + 0.25 * texel * texel, d = Math.hypot(vx, vz), q = d / Math.sqrt(wide2);
    if (q >= MAW_REACH) return [0, 0, 0];
    const k = r * r / wide2;
    const groove = 0.5 + 0.5 * Math.sin(B[3] * Math.atan2(vz, vx) + B[2] * Math.log(Math.max(q, 0.04)) + B[1]);
    const fine = fineOf(d * 0.5 + 1, texel), bowl = Math.sqrt(Math.max(1 - q * q, 0));
    const inner = A[3] * bowl * (1 - 0.16 * groove * sstep(0, 0.3, q) * fine);
    const wound = q > 1 ? Math.exp(-(q - 1) * 2.4) * (1 - sstep(1.55, 2, q)) * sstep(1, 1.1, q) : 0;
    const outer = B[0] * (groove * groove - 0.22) * wound * fine;
    return [(outer - inner) * k, (inner + 2 * Math.abs(outer)) * k, Math.max(sstep(0, 0.12, bowl), (1 - groove) * wound * 0.75) * k];
  },
  cone(x, z, texel, A, B) {
    const vx = x - A[0], vz = z - A[1], r = Math.max(A[2], 1e-3), d = Math.hypot(vx, vz), q = d / r;
    if (q >= 1) return [0, 0, 0];
    const th = Math.atan2(vz, vx), flank = (1 - q) ** 1.75;
    const g = Math.sin(B[2] * th + B[1] + 0.9 * Math.sin(q * 7 + B[1] * 2));
    let h = A[3] * flank * (1 + 0.3 * g * sstep(0, 0.5, q) * fineOf(d * 3 / Math.max(B[2], 1) + 1, texel));
    const low = Math.max(Math.cos(th - B[1]), 0);
    h *= 1 - 0.3 * low * low * low * (1 - sstep(B[0], B[0] * 2.4, q));
    const s = q / Math.max(B[0], 1e-3);
    h = Math.min(h, A[3] * ((1 - B[0]) ** 1.75 - B[3] * (1 - s * s)));
    return [h, h, 0.8 * sstep(0, 0.05, flank)];
  },
  scour(x, z, texel, A, B, C) {
    const abx = A[2] - A[0], abz = A[3] - A[1], len = Math.max(Math.hypot(abx, abz), 1e-3);
    const ux = abx / len, uz = abz / len, px = -uz, pz = ux, vx = x - A[0], vz = z - A[1];
    const s = vx * ux + vz * uz, d = vx * px + vz * pz, reach = B[0] * 2.9 + B[3] * 1.45;
    if (s < -reach || s > len + reach || Math.abs(d) > reach) return [0, 0, 0];
    const sc = Math.min(Math.max(s, 0), len);
    const xx = Math.abs(d - scourWander(sc, B[2], B[3])) / Math.max(B[0], 1e-3);
    const trench = Math.max(1 - xx * xx, 0) ** 2, lv = (xx - 1.3) / 0.6, levee = Math.max(1 - lv * lv, 0) ** 2;
    const taper = sstep(0, 2 * B[0], sc) * (1 - sstep(len - 2 * B[0], len, sc));
    const deep = B[1] * (0.65 + 0.35 * Math.sin(sc * 0.021 + B[2] * 3)) * taper * fineOf(B[0], texel);
    const out = [deep * (0.22 * levee - trench), deep * (trench + 0.4 * levee), 0.3 * trench * taper];
    for (let i = 0; i < 8 && i < C[1] - 0.5; i++) {
      const sp = 150 + i * 135, side = gmod(i, 2) < 0.5 ? 1 : -1;
      if (sp > len - 2 * B[0]) break;
      const off = scourWander(sp, B[2], B[3]) + side * B[0] * (1.7 + 0.4 * Math.sin(i * 2.1 + B[2])), rs = B[0] * 0.42;
      const one = pitShift(vx - ux * sp - px * off, vz - uz * sp - pz * off, texel, rs, rs * 0.5, rs * 0.16);
      out[0] += one[0];
      out[1] = Math.max(out[1], one[1]);
      out[2] = Math.max(out[2], one[2]);
    }
    return out;
  },
};

export const EDITS_GLSL = `
uniform sampler2D uEdits;     // a column to an edit: its two rows of numbers, then its kind
uniform int uEditCount;
${FRESH_GLSL}
${SHAPES_GLSL}
${CATACLYSM_GLSL}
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
  float burnt = 0.0;                 // and how much of what is bare is burnt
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
    else if (kind >= ${KIND.impact}) {
      vec3 s = vec3(0.0);
      if (kind == ${KIND.impact}) s = impactShift(p, texel, A, B, C);
      else if (kind == ${KIND.sunder}) s = sunderShift(p, texel, A, B);
      else if (kind == ${KIND.maw}) s = mawShift(p, texel, A, B);
      else if (kind == ${KIND.cone}) s = coneShift(p, texel, A, B);
      else if (kind == ${KIND.scour}) s = scourShift(p, texel, A, B, C);
      t.x += s.x;
      by = s.y;
      burnt = max(burnt, s.z);
    }
    // A part has been dealt with above, and a number that names no kind does nothing.
    moved = max(moved, by);
  }
  t.y = mix(t.y, FRESH, smoothstep(0.1, 1.0, moved));
  t.y = mix(t.y, BURNT, clamp(burnt, 0.0, 1.0));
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
  fs = swap(fs, '\n  float ridge = t.y;\n', '\n  float fresh = freshOf(t.y);\n  float burnt = burntOf(t.y);\n  float ridge = ridgeOf(t.y);\n', "the terrain's ridge", TERRAIN);
  // Bare ground is rock to everything that asks how steep the ground is before it grows turf.
  fs = after(fs, /\n  float slant = [^\n]*;\n/, '  slant = max(slant, 0.45 * fresh);\n', "the terrain's slant", TERRAIN);
  fs = after(fs, /\n  float soil = [^\n]*;\n/, '  soil *= 1.0 - fresh;\n', "the terrain's soil", TERRAIN);
  fs = after(fs, /\n  float ledges = [^\n]*;\n/, '  ledges *= 1.0 - fresh;\n', "the terrain's ledges", TERRAIN);
  fs = after(fs, /\n  vec3 albedo = [^\n]*;\n/, `  if (fresh > 0.0) {
    // Laid bare by an edit: unweathered rock, paler and its beds showing; broken stone where it lies level.
    vec3 bare = rock * (1.2 + 0.28 * strata + 0.16 * seam) * vec3(1.04, 1.0, 0.95);
    bare = mix(bare, bare * (0.46 + 0.96 * fine.z), (1.0 - smoothstep(0.16, 0.42, steep)) * rockKeep);
    albedo = mix(albedo, bare, fresh);
    // Burnt as well: cinder and black glass, its beds only just showing.
    albedo = mix(albedo, vec3(0.052, 0.046, 0.044) * (0.55 + 0.75 * fine.z + 0.3 * strata), burnt * 0.94);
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
  if (ROUND[e.kind]) {
    const out = e.r * ROUND[e.kind];
    return [e.at[0] - out, e.at[1] - out, e.at[0] + out, e.at[1] + out];
  }
  if (e.kind === 'scour') {
    const out = scourReach(e.half, e.amp);
    return [Math.min(e.a[0], e.b[0]) - out, Math.min(e.a[1], e.b[1]) - out, Math.max(e.a[0], e.b[0]) + out, Math.max(e.a[1], e.b[1]) + out];
  }
  const lowFloor = e.kind === 'furrow' ? 0 : Math.min(e.fa, e.fb) - (e.sag || 0);
  const out = e.half + (e.kind === 'furrow' ? e.deep : Math.max(e.top - lowFloor, 0)) / e.wall;
  return [Math.min(e.a[0], e.b[0]) - out, Math.min(e.a[1], e.b[1]) - out, Math.max(e.a[0], e.b[0]) + out, Math.max(e.a[1], e.b[1]) + out];
}
// How far the round cataclysms reach, in their own radii. A cone that is still rising is asked
// about as far out as it will stand when it has risen.
const ROUND = { impact: IMPACT_REACH, sunder: 1, maw: MAW_REACH, cone: 1 };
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
  // `shown` of its `n` lesser craters have fallen, and `main` of the great one is there (0 or 1).
  impact: (e) => ({ kind: 'impact', at: [...e.at], r: e.r, deep: e.deep, rim: e.rim ?? 0, peak: e.peak ?? 0.2, turn: e.turn ?? 0, n: Math.min(e.n ?? 0, 8), shown: Math.min(e.shown ?? e.n ?? 0, 8), main: e.main ?? 1, top: e.top, over: e.over ?? e.top }),
  sunder: (e) => ({ kind: 'sunder', at: [...e.at], r: e.r, deep: e.deep, arms: e.arms ?? 7, turn: e.turn ?? 0, heave: e.heave ?? 0, half: e.half ?? 10, grow: e.grow ?? 1, top: e.top, over: e.over ?? e.top }),
  maw: (e) => ({ kind: 'maw', at: [...e.at], r: e.r, deep: e.deep, rim: e.rim ?? 0, turn: e.turn ?? 0, twist: e.twist ?? 5, arms: e.arms ?? 5, grow: e.grow ?? 1, top: e.top, over: e.over ?? e.top }),
  // `grow` of it has risen, 0 to 1: it is cast low and raised in a few steps.
  cone: (e) => ({ kind: 'cone', at: [...e.at], r: e.r, high: e.high, throat: e.throat ?? 0.14, turn: e.turn ?? 0, gullies: e.gullies ?? 9, pit: e.pit ?? 0.2, grow: e.grow ?? 1, top: e.top, over: e.over ?? e.top }),
  scour: (e) => ({ kind: 'scour', a: [...e.a], b: [...e.b], half: e.half, deep: e.deep, turn: e.turn ?? 0, amp: e.amp ?? 0, pits: Math.min(e.pits ?? 0, 8), top: e.top, over: e.over ?? e.top }),
};
// A cast the page went away in the middle of is found finished, as rock in the air is found landed.
const FINISH = {
  impact: (e) => { e.shown = e.n; e.main = 1; },
  sunder: (e) => { e.grow = 1; },
  maw: (e) => { e.grow = 1; },
  cone: (e) => { e.grow = 1; },
};
const NUMBERS = {
  heap: (e) => [...e.at, ...e.dir, e.long, e.wide, e.high],
  furrow: (e) => [...e.a, ...e.b, e.deep, e.half, e.wall],
  part: (e) => [...e.a, ...e.b, e.gap, e.fade, e.baseH, e.heave, e.endFade ?? 220],
  cleft: (e) => [...e.a, ...e.b, e.fa, e.fb, e.half, e.wall, e.sag ?? 0],
  crater: (e) => [...e.at, e.r, e.deep, e.rim ?? 0],
  impact: (e) => [...e.at, e.r, e.deep, e.rim, e.peak, e.turn, e.n, e.shown, e.main],
  sunder: (e) => [...e.at, e.r, e.deep, e.arms, e.turn, e.heave, e.half, e.grow ?? 1],
  maw: (e) => [...e.at, e.r, e.deep, e.rim, e.turn, e.twist, e.arms, e.grow ?? 1],
  cone: (e) => [...e.at, e.r, e.high, e.throat, e.turn, e.gullies, e.pit, e.grow],
  scour: (e) => [...e.a, ...e.b, e.half, e.deep, e.turn, e.amp, e.pits],
};
const ROWS_OF = {
  heap: (e) => [[e.at[0], e.at[1], e.dir[0], e.dir[1]], [e.long, e.wide, e.high, 0]],
  furrow: (e) => [[e.a[0], e.a[1], e.b[0], e.b[1]], [e.deep, 0, e.half, e.wall]],
  part: (e) => [[e.a[0], e.a[1], e.b[0], e.b[1]], [e.gap, e.fade, e.baseH, e.heave]],
  cleft: (e) => [[e.a[0], e.a[1], e.b[0], e.b[1]], [e.fa, e.fb, e.half, e.wall]],
  crater: (e) => [[e.at[0], e.at[1], e.r, e.deep], [e.rim ?? 0, 0, 0, 0]],
  impact: (e) => [[e.at[0], e.at[1], e.r, e.deep], [e.rim ?? 0, e.turn ?? 0, e.peak ?? 0.2, e.shown ?? e.n ?? 0]],
  // A sundering and a maw come on by `grow`, 0 to 1 (as a cone does): the cracks run farther and
  // deeper, the mouth wider and deeper, and the shape is the same shape at every size.
  sunder: (e) => { const g = e.grow ?? 1; return [[e.at[0], e.at[1], e.r * (0.1 + 0.9 * g), e.deep * (0.4 + 0.6 * g)], [e.arms ?? 7, e.turn ?? 0, (e.heave ?? 0) * g, (e.half ?? 10) * (0.5 + 0.5 * g)]]; },
  maw: (e) => { const g = e.grow ?? 1; return [[e.at[0], e.at[1], e.r * (0.45 + 0.55 * g), e.deep * g], [(e.rim ?? 0) * g, e.turn ?? 0, e.twist ?? 5, e.arms ?? 5]]; },
  cone: (e) => { const g = e.grow ?? 1; return [[e.at[0], e.at[1], e.r * (0.4 + 0.6 * g), e.high * g], [e.throat ?? 0.14, e.turn ?? 0, e.gullies ?? 9, e.pit ?? 0.2]]; },
  scour: (e) => [[e.a[0], e.a[1], e.b[0], e.b[1]], [e.half, e.deep, e.turn ?? 0, e.amp ?? 0]],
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
  e.kind === 'part' ? (e.endFade ?? 220) : e.kind === 'cleft' ? (e.sag ?? 0) : e.kind === 'impact' ? (e.main ?? 1) : e.kind === 'scour' ? (e.pits ?? 0) : 0,
  e.dryPit ? -1 : (e.breach ? e.breach.mouth : 0),
  e.breach ? e.breach.reached : 0,
];

// Where an impact's lesser craters lie and how wide and deep each is: the same turns the shape
// itself is made of (impactShift), for whoever must drop a star on each.
export function impactPits(e) {
  const out = [], turn = e.turn ?? 0;
  for (let i = 0; i < Math.min(e.n ?? 0, 8); i++) {
    const a = turn + i * 2.39996, away = e.r * (1.36 + 0.3 * Math.sin(i * 1.7 + turn * 2)), rs = e.r * (0.16 + 0.05 * Math.sin(i * 2.3 + turn));
    out.push({ at: [e.at[0] + Math.cos(a) * away, e.at[1] + Math.sin(a) * away], r: rs, deep: rs * e.deep / e.r });
  }
  return out;
}

// The way each crack of a sundering sets out and how far it runs, as a share of the whole: the
// same turns the shape is made of (sunderShift), without its wandering.
export function sunderArms(e) {
  const n = Math.min(Math.max(e.arms ?? 7, 3), 12), turn = e.turn ?? 0, out = [];
  for (let i = 0; i < n; i++) {
    const a = turn + i * Math.PI * 2 / n + 0.2 * Math.sin(i * 2.1 + turn * 3);
    out.push({ dir: [Math.cos(a), Math.sin(a)], long: 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(i * 4.3 + turn)) });
  }
  return out;
}

// What a cataclysm does to a point of ground, by the script's copy of its shape: [metres
// higher, bare, burnt]. Nothing for the older kinds, which have their own (cleave.js).
export function shiftOf(e, x, z, texel = 0) {
  const fn = SHIFT[e.kind];
  if (!fn) return [0, 0, 0];
  const [A, B] = rowsOf(e);
  return fn(x, z, texel, A, B, metaOf(e));
}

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

  // A cast that is still happening changes shape (a mountain rising, the next star fallen):
  // its edits are put in place of what it had, in the same slots. `touched`, if given, is what
  // of the land that changes (edits whose bounds say where); the whole of old and new if not.
  reshape(id, now, touched = null) {
    const cast = this.casts.find((c) => c.id === id);
    if (!cast || now.length !== cast.edits.length) return false;
    const was = cast.edits;
    cast.edits = now.map(tidy);
    this.pack();
    this.changed(touched ?? [...was, ...cast.edits]);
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
        FINISH[t.kind]?.(t);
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
