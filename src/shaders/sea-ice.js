// A floe occupies the same world-space cell on both sides of the waterline.
// x is ice coverage, y is the distance into the floe from its nearest lead.
export const SEA_ICE_GLSL = `
float iceDraft(vec2 p) { return 1.14 + 0.25 * gnoise(p * 0.086); }
vec2 seaIce(vec2 p, float bedDepth, float frost, float distanceToEye) {
  if (frost <= 0.02) return vec2(0.0);
  float cold = smoothstep(0.35, 0.8, frost);
  float field = smoothstep(0.02, 0.42, gnoise(p / 640.0) + (frost - 0.55) * 0.9 +
                           0.25 * (1.0 - smoothstep(0.0, 30.0, bedDepth)));
  if (distanceToEye > 5500.0) return vec2(field * 0.75 * cold, 0.5);
  vec2 g = p / 46.0 + vec2(gnoise(p / 80.0), gnoise(p / 80.0 + 9.0)) * 0.8;
  ivec2 cell = ivec2(floor(g)), owner = cell;
  float best = 9.0, second = 9.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 q = cell + ivec2(i, j);
      float d = length(vec2(q) + hash22(q, 71u) - g);
      if (d < best) {
        second = best;
        best = d;
        owner = q;
      } else {
        second = min(second, d);
      }
    }
  }
  float solid = step(hash12(owner, 83u), field * cold * 1.15);
  float edge = second - best + gnoise(p / 7.0) * 0.035;
  float cover = smoothstep(0.07, 0.12, edge) * solid;
  cover = mix(cover, field * 0.75 * cold, smoothstep(1800.0, 5500.0, distanceToEye));
  return vec2(cover, edge);
}`;
