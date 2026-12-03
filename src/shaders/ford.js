// The ford of the journey (seed 42): the shallow sill across the gorge, the water running over
// it, and the stones that stand in it. The sill itself is in terrain-gen.js; this is only what
// the water does there. Stones are drawn, not solid.

const A = [1606, 5890], AB = [180, -17];
const L = Math.hypot(...AB);
const NORTH = [AB[1] / L, -AB[0] / L];     // across the sill, toward the bay
export const FORD_FLOW = NORTH;
export const FORD_CENTRE = [A[0] + AB[0] / 2, A[1] + AB[1] / 2];

// [along the sill 0..1, metres toward the bay, size]. The middle lane is left to be galloped.
export const FORD_STONES = [
  [0.12, 18, 1.5], [0.2, -22, 2.0], [0.27, 27, 1.05], [0.33, 14, 0.8], [0.39, -16, 1.35], [0.46, 31, 2.2],
  [0.52, -28, 0.95], [0.6, 19, 1.25], [0.66, -18, 2.1], [0.71, 25, 0.75], [0.78, -26, 1.45], [0.85, 15, 1.8],
  [0.9, -14, 0.9], [0.15, -34, 1.15], [0.57, -37, 1.6], [0.42, 41, 1.1], [0.74, 38, 1.7], [0.245, -12.5, 0.65], [0.635, 11.5, 0.6],
  [0.36, 24, 0.55], [0.555, -13, 0.5], [0.81, 29, 0.9],
  // out toward the edges of the wider sill
  [0.22, 58, 1.35], [0.63, 62, 1.0], [0.31, -55, 1.55], [0.79, -60, 1.1], [0.48, 52, 0.7], [0.12, -52, 0.8],
].map(([s, n, size]) => ({ x: A[0] + AB[0] * s + NORTH[0] * n, z: A[1] + AB[1] * s + NORTH[1] * n, size }));

const n2 = (v) => v.toFixed(3);
export const FORD_GLSL = `
const vec2 FORD_FLOW = vec2(${n2(FORD_FLOW[0])}, ${n2(FORD_FLOW[1])});
const vec3 FORD_STONES[${FORD_STONES.length}] = vec3[${FORD_STONES.length}](${FORD_STONES.map((s) => `vec3(${n2(s.x)}, ${n2(s.z)}, ${n2(s.size)})`).join(', ')});
// How much this water belongs to the ford, 0..1.
float fordAt(vec2 p) {
  if (uSeed != 42u) return 0.0;
  vec2 a = vec2(${A[0]}.0, ${A[1]}.0), ab = vec2(${AB[0]}.0, ${AB[1]}.0);
  float s = clamp(dot(p - a, ab) / dot(ab, ab), -0.2, 1.2);
  return 1.0 - smoothstep(62.0, 108.0, length(p - a - ab * s));
}
// Slope of the little waves running over the sill.
vec2 fordRipple(vec2 p, float t, float keep) {
  vec2 side = vec2(-FORD_FLOW.y, FORD_FLOW.x);
  vec2 q = vec2(dot(p, side), dot(p, FORD_FLOW));
  vec3 a = noised(vec2(q.x * 0.8, q.y * 1.7 - t * 1.9));
  // The finer waves only where they are big enough on the screen to be seen.
  vec3 b = keep > 0.02 ? noised(vec2(q.x * 2.1 + 5.0, q.y * 3.9 - t * 5.2)) : vec3(0.0);
  vec3 c = keep > 0.12 ? noised(vec2(q.x * 4.6 + 11.0, q.y * 6.8 - t * 6.1)) : vec3(0.0);
  vec2 g = vec2(a.y * 0.8, a.z * 1.7) * 0.022 + vec2(b.y * 2.1, b.z * 3.9) * 0.009 * keep + vec2(c.y * 4.6, c.z * 6.8) * 0.0034 * keep * keep;
  return side * g.x + FORD_FLOW * g.y;
}
// White water round the stones and trailing downstream of them.
float fordFoam(vec2 p, float t) {
  vec2 side = vec2(-FORD_FLOW.y, FORD_FLOW.x);
  float most = 0.0;
  for (int i = 0; i < ${FORD_STONES.length}; i++) {
    vec3 s = FORD_STONES[i];
    vec2 d = p - s.xy;
    float r = s.z * 0.95;
    if (dot(d, d) > r * r * 90.0) continue;
    float along = dot(d, FORD_FLOW), across = dot(d, side);
    float wob = gnoise(d * 3.3 - FORD_FLOW * t * 2.4 + s.xy);
    float ring = 1.0 - smoothstep(0.08, 0.4 + r * 0.12, abs(length(d) - r * (1.02 + 0.12 * wob)));
    ring *= mix(1.0, 0.45, smoothstep(-r * 0.2, r, along));
    float spread = r * 0.72 + max(along, 0.0) * 0.2;
    float arms = 1.0 - smoothstep(0.0, 0.22 + max(along, 0.0) * 0.12, abs(abs(across + wob * 0.18) - spread));
    float tail = max(arms, (1.0 - smoothstep(r * 0.25, r * 0.75, abs(across))) * 0.55) * smoothstep(r * 0.35, r * 1.1, along) * exp(-max(along - r, 0.0) / (r * 2.7));
    most = max(most, max(ring, tail * 1.15) * smoothstep(-0.55, 0.45, wob + gnoise(d * 8.0 - FORD_FLOW * t * 4.5) * 0.7));
  }
  return most;
}
`;
