// The ground at your feet: earth between the tufts, pebbles, moss, leaf litter, sand ripples
// and wind-crusted snow, faded out by about 45 m. Needs COMMON and BIOME_GLSL.
export const GROUND_DETAIL_GLSL = `
uniform sampler2DArray uDetail;    // 0 rock, 1 earth and leaves, 2 sward: slope, height, tint
uniform sampler2DArray uDetailNrm; // paired: microAO, roughness, cleanLeafMask, microGrain
// xy: slope of the height field, z: height, w: tint. dx, dy: how uv changes across the screen.
vec4 detailAt(vec2 uv, float layer, vec2 dx, vec2 dy) {
  vec4 s = textureGrad(uDetail, vec3(uv, layer), dx, dy);
  return vec4((s.rg - 0.5) * 2.0, s.b, s.a);
}
vec4 detailExtraAt(vec2 uv, float layer, vec2 dx, vec2 dy) {
  return textureGrad(uDetailNrm, vec3(uv, layer), dx, dy);
}
// Two-tap stochastic rotated-scale lookup with preserved screen derivatives (eliminates macro tiling).
vec4 detailHex(vec2 uv, float layer, vec2 dx, vec2 dy) {
  const mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  const mat2 rotT = mat2(0.8, -0.6, 0.6, 0.8);
  const float sc = 1.29;
  float w = smoothstep(-0.38, 0.38, gnoise(uv * 0.73 + 5.1));
  vec4 s1 = textureGrad(uDetail, vec3(uv, layer), dx, dy);
  vec2 uv2 = rot * uv * sc + vec2(0.37, 0.71);
  vec4 s2 = textureGrad(uDetail, vec3(uv2, layer), rot * dx * sc, rot * dy * sc);
  vec2 sl1 = (s1.rg - 0.5) * 2.0;
  vec2 sl2 = rotT * ((s2.rg - 0.5) * 2.0);
  return vec4(mix(sl1, sl2, w), mix(s1.b, s2.b, w), mix(s1.a, s2.a, w));
}
// The feature point of this cell only, kept clear of the cell's edges so nothing it draws
// crosses into a neighbour: distance, cell hash, offset to the feature. One hash per call.
vec4 groundCells(vec2 p, uint salt) {
  vec2 i = floor(p);
  ivec2 c = ivec2(i);
  vec2 o = i + 0.38 + 0.24 * hash22(c, salt) - p;
  return vec4(length(o), hash12(c, salt + 9u), o);
}

// conifer: how much of the forest overhead is needles rather than leaves.
void groundDetail(inout vec3 albedo, inout vec2 bump, inout float gloss, vec2 p, float dist, vec2 dx, vec2 dy,
                  Biome b, float soil, float forest, float beach, float snow, float steep, float conifer) {
  float k = 1.0 - smoothstep(18.0, 46.0, dist);
  if (k <= 0.0) return;
  float n1 = gnoise(p / 1.7 + 31.0), n2 = gnoise(p / 0.55 + 7.0);
  float grassy = soil * (1.0 - beach) * (1.0 - snow) * (1.0 - b.desert * 0.8);

  // Earth showing between the tufts, darker where it is damp.
  vec4 e = detailAt(p / 2.15, 1.0, dx / 2.15, dy / 2.15);
  vec3 earth = mix(vec3(0.115, 0.082, 0.052), vec3(0.052, 0.038, 0.024), smoothstep(-0.4, 0.5, n2));
  earth = mix(earth, vec3(0.30, 0.18, 0.09), b.steppe * 0.5 + b.desert * 0.6);
  earth *= 0.55 + 1.15 * e.z;
  float bare = smoothstep(0.25, 0.8, n1 + n2 * 0.45 - 0.3 + forest * 0.12 + b.steppe * 0.25);
  albedo = mix(albedo, earth, bare * grassy * k * 0.62);
  bump += e.xy * 0.55 * bare * grassy * k;
  albedo *= 1.0 - 0.16 * grassy * k * (1.0 - bare);   // the shade among standing blades
  // Right at your feet the turf itself: tufts and blades lying flat, earth showing through
  // where a slope has slipped.
  float underfoot = (1.0 - smoothstep(7.0, 22.0, dist)) * grassy;
  if (underfoot > 0.01) {
    vec4 turf = detailAt(mat2(0.8, -0.6, 0.6, 0.8) * p / 0.97, 2.0, mat2(0.8, -0.6, 0.6, 0.8) * dx / 0.97, mat2(0.8, -0.6, 0.6, 0.8) * dy / 0.97);
    albedo *= 1.0 + (turf.z - 0.34) * (turf.z < 0.34 ? 0.5 : 0.85) * underfoot;
    albedo = mix(albedo, albedo * vec3(1.5, 1.24, 0.62), smoothstep(0.62, 0.85, turf.w) * 0.6 * underfoot);
    bump += turf.xy * 0.32 * underfoot;
    float slipped = smoothstep(0.13, 0.3, steep) * smoothstep(0.02, 0.42, gnoise(p / 1.15 + 19.0) + gnoise(p / 0.36) * 0.35 + (e.z - 0.4) * 0.6) * underfoot;
    albedo = mix(albedo, mix(vec3(0.085, 0.058, 0.034), vec3(0.23, 0.17, 0.10), e.z * 1.3) * (0.85 + 0.3 * n2), slipped * 0.88);
    bump = mix(bump, e.xy * 0.8, slipped);
  }

  // Moss in the forest and the wet lands.
  float mossy = (forest * 0.8 + b.karst * 0.5 + b.lagoon * 0.2) * (1.0 - snow) * (1.0 - beach);
  float moss = smoothstep(0.0, 0.45, gnoise(p / 2.6 + 5.0) + n2 * 0.35) * mossy;
  vec3 mossCol = mix(vec3(0.040, 0.094, 0.012), vec3(0.13, 0.21, 0.028), smoothstep(-0.5, 0.5, gnoise(p / 0.3)));
  albedo = mix(albedo, mossCol * (0.75 + 0.6 * e.z), moss * k * 0.85);

  // Leaves lying where they fell under the trees, or a mat of needles.
  float litter = forest * (1.0 - snow) * (1.0 - moss * 0.75) * k;
  if (litter > 0.02) {
    float leaf = detailExtraAt(p / 2.15, 1.0, dx / 2.15, dy / 2.15).b;
    vec3 lc = mix(vec3(0.095, 0.055, 0.020), vec3(0.235, 0.148, 0.045), fract(e.w * 3.7));
    lc = mix(lc, vec3(0.07, 0.095, 0.022), step(0.6, fract(e.w * 9.1)));
    lc = mix(lc, vec3(0.55, 0.16, 0.03), b.steppe * step(0.4, fract(e.w * 7.0)));
    lc = mix(lc, vec3(0.62, 0.36, 0.40), b.blossom * step(0.5, fract(e.w * 11.0)));
    float needles = abs(gnoise(vec2(p.x * 11.0 + p.y * 4.0, p.y * 11.0 - p.x * 2.5)));
    vec3 needleCol = mix(vec3(0.13, 0.068, 0.032), vec3(0.28, 0.165, 0.07), needles) * (0.7 + 0.7 * e.z);
    vec3 under = mix(lc * (0.6 + 0.8 * e.z), needleCol, conifer);
    float drifted = smoothstep(-0.3, 0.35, gnoise(p / 1.15 + 13.0) + gnoise(p / 3.9) * 0.5);
    float cover = mix(leaf * 0.8, 0.6, conifer) * drifted;
    albedo = mix(albedo, under, cover * litter);
    bump += e.xy * 0.5 * litter * drifted;
  }

  // Stones: a scatter of pebbles, thicker on slopes, shores and dry ground, and a few larger.
  float stony = 0.015 + smoothstep(0.08, 0.3, steep) * 0.2 + beach * 0.025 + b.desert * 0.04 + b.frost * 0.12 + b.steppe * 0.08;
  stony *= (1.0 - snow) * (1.0 - smoothstep(0.3, 0.45, steep)) * (1.0 - b.karst * 0.7) * (1.0 - smoothstep(0.0, 0.6, forest) * 0.5);
  vec4 s = groundCells(p * 3.6, 61u);
  float r = mix(0.12, 0.3, fract(s.y * 13.0));
  float sa = s.y * 40.0;
  vec2 so = mat2(cos(sa), sin(sa), -sin(sa), cos(sa)) * s.zw * vec2(1.0, 1.0 + fract(s.y * 3.7) * 0.8);
  s.x = length(so + vec2(gnoise(p * 13.0), gnoise(p * 13.0 + 5.0)) * 0.05);
  float small = (1.0 - smoothstep(r * 0.75, r, s.x)) * step(s.y, stony);
  vec4 s2 = groundCells(p * 1.3, 67u);
  float r2 = mix(0.12, 0.28, fract(s2.y * 11.0));
  float big = (1.0 - smoothstep(r2 * 0.85, r2, s2.x + gnoise(p * 7.0) * 0.045)) * step(s2.y, stony * 0.3);
  vec3 rockC = mix(vec3(0.10, 0.095, 0.088), vec3(0.28, 0.255, 0.22), fract(s.y * 29.0)) * (0.78 + 0.45 * gnoise(p * 9.0));
  rockC = mix(rockC, vec3(0.50, 0.28, 0.15), b.desert);
  rockC = mix(rockC, vec3(0.42, 0.38, 0.33), max(beach * max(b.lagoon, b.karst), b.karst * 0.4));
  rockC = mix(rockC, vec3(0.15, 0.16, 0.18), b.frost * 0.6);
  float st = max(small, big);
  albedo = mix(albedo, small > big ? rockC : mix(rockC, vec3(0.20, 0.19, 0.17), 0.4), st * k * 0.85);
  vec2 dome = small > big ? s.zw / r : s2.zw / r2;
  bump += dome * st * 0.3 * k;
  // Each stone sits in a little shadow of its own.
  albedo *= 1.0 - 0.13 * k * (1.0 - smoothstep(r, r * 1.5, s.x)) * (1.0 - small) * step(s.y, stony);
  gloss = max(gloss, st);

  // Sand: low swells, small broken wind ripples on the dry stretches, grit and shell.
  float sandy = max(beach, b.desert * (1.0 - soil * 0.3)) * (1.0 - snow);
  if (sandy > 0.01) {
    vec2 q = p + vec2(gnoise(p / 2.3), gnoise(p / 2.3 + 7.0)) * 0.6;
    vec3 swell = noised(q / 1.1 + 4.0);
    bump += swell.yz * 0.016 * sandy * k;
    albedo *= 1.0 + swell.x * 0.05 * sandy * k;
    float fineKeep = (1.0 - smoothstep(7.0, 19.0, dist)) * smoothstep(-0.2, 0.45, gnoise(p / 3.9 + 11.0));
    if (fineKeep > 0.0) {
      float w = (q.x * 0.8 + q.y * 0.6) * 21.0 + gnoise(q * 1.3) * 3.4;
      albedo *= 1.0 + sin(w) * 0.035 * sandy * fineKeep;
      bump += vec2(0.8, 0.6) * cos(w) * 0.075 * sandy * fineKeep;
    }
    float grain = gnoise(p * 17.0) * 0.6 + gnoise(p * 5.3 + 3.0) * 0.5;
    albedo *= 1.0 + grain * 0.085 * sandy * k;
    // Shell and grit, thinning to nothing a few strides off so they never read as confetti.
    float grit = sandy * (1.0 - smoothstep(6.0, 24.0, dist));
    albedo = mix(albedo, vec3(0.74, 0.66, 0.54), smoothstep(0.54, 0.68, gnoise(p * 9.0 + 21.0) + gnoise(p * 2.1) * 0.2 - 0.05) * grit * 0.34);
    albedo = mix(albedo, vec3(0.11, 0.08, 0.048), smoothstep(0.56, 0.7, gnoise(p * 6.5 + 41.0) + gnoise(p / 2.9 + 9.0) * 0.35) * grit * 0.4);
  }
  // Snow: a wind crust.
  if (snow > 0.01) {
    vec3 sn = noised(p * 1.3 + 3.0);
    bump += sn.yz * 0.07 * snow * k;
    albedo *= 1.0 + sn.x * 0.035 * snow * k;
  }
}
`;
