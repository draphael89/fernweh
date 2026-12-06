// What has been done to the land since it was made: a list of edits that land() applies last,
// so every store of the land (the drawn levels, the collision probes, the animals' map, point
// queries) gets them from the one definition.
//
// A spike (5 December 2026): one shape, the cleft, behind `?edits` in the address. Without
// that word nothing here is compiled and the land's shader is the one it was.

export const EDITS_MAX = 16;
export const EDITS_ON = typeof location !== 'undefined' && new URLSearchParams(location.search).has('edits');

// A cleft: a level floor between two points, `half` metres to each side of the line between
// them, at `fa` metres high at `a` and `fb` at `b`. Its walls lean back, rising `wall` metres
// for each metre out, until they meet the ground as it was. Past either end the floor rises
// at the same rate, so a cut that stops inside a hill is closed by a wall.
//
// Each sample of the land stands for a whole texel, and the far levels' texels are wider than
// the cut. So the rock taken is the average over the texel across the cut, which has a closed
// form: far away the cleft becomes a shallower, wider dip of the same cross-section, and
// never a hole that comes and goes with where the samples fall.
export const EDITS_GLSL = `
uniform int uEditCount;
uniform vec4 uEditA[${EDITS_MAX}];   // a.xz, b.xz
uniform vec4 uEditB[${EDITS_MAX}];   // floor height at a, at b; half the floor's width; the walls' rise

// The cross-section's area from the middle out to x: full depth over the floor, falling to
// nothing up the wall.
float cleftArea(float x, float depth, float hw, float rise) {
  float a = min(abs(x), hw + depth / rise);
  float wall = max(a - hw, 0.0);
  return sign(x) * (depth * a - 0.5 * rise * wall * wall);
}

float cleftTake(vec2 p, float texel, float h, vec4 A, vec4 B) {
  vec2 ab = A.zw - A.xy;
  float len = max(length(ab), 1e-3);
  vec2 along = ab / len;
  vec2 q = p - A.xy;
  float s = dot(q, along);
  float d = dot(q, vec2(-along.y, along.x));
  float past = max(max(-s, s - len), 0.0);
  float depth = h - (mix(B.x, B.y, clamp(s / len, 0.0, 1.0)) + past * B.w);
  if (depth <= 0.0) return 0.0;
  float reach = 0.5 * texel;
  if (abs(d) - reach >= B.z + depth / B.w) return 0.0;
  return (cleftArea(d + reach, depth, B.z, B.w) - cleftArea(d - reach, depth, B.z, B.w)) / texel;
}

vec4 land(vec2 p, float texel) {
  vec4 t = landMade(p, texel);
  for (int i = 0; i < uEditCount; i++) t.x -= cleftTake(p, texel, t.x, uEditA[i], uEditB[i]);
  return t;
}
`;

// The land's own source with the edits laid over it. The land as it was made keeps its
// body and gives up its name.
export function editedLand(landGlsl) {
  const made = 'vec4 land(vec2 p, float texel) {';
  if (landGlsl.split(made).length !== 2) throw new Error('edits: land() is not where it was');
  return landGlsl.replace(made, 'vec4 landMade(vec2 p, float texel) {') + EDITS_GLSL;
}

// The one list, and its uniforms. An empty list means today's shader runs, not this one.
export const edits = {
  list: [],
  uniforms: { uEditCount: 0, uEditA: new Float32Array(EDITS_MAX * 4), uEditB: new Float32Array(EDITS_MAX * 4) },
  get count() { return EDITS_ON ? this.list.length : 0; },
  // [{ a: [x, z], b: [x, z], fa, fb, half, wall }]
  set(list) {
    if (list.length > EDITS_MAX) throw new Error(`edits: at most ${EDITS_MAX}`);
    this.list = list.map((e) => ({ ...e }));
    const { uEditA, uEditB } = this.uniforms;
    uEditA.fill(0);
    uEditB.fill(0);
    this.list.forEach((e, i) => {
      uEditA.set([e.a[0], e.a[1], e.b[0], e.b[1]], i * 4);
      uEditB.set([e.fa, e.fb, e.half, e.wall], i * 4);
    });
    this.uniforms.uEditCount = this.list.length;
  },
};

// The rectangle [x0, z0, x1, z1] outside which a cleft changes nothing, given the highest
// the ground it meets stands. The walls reach out by their height over their rise.
export function cleftBounds(e, top) {
  const out = e.half + Math.max(top - Math.min(e.fa, e.fb), 0) / e.wall;
  return [Math.min(e.a[0], e.b[0]) - out, Math.min(e.a[1], e.b[1]) - out, Math.max(e.a[0], e.b[0]) + out, Math.max(e.a[1], e.b[1]) + out];
}
