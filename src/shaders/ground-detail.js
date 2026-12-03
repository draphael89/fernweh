// The ground at your feet: earth between the tufts, pebbles, moss, leaf litter, sand ripples
// and wind-crusted snow, faded out by about 34 m. Needs COMMON and BIOME_GLSL.
export const GROUND_DETAIL_GLSL = `
// The feature point of this cell only, kept clear of the cell's edges so nothing it draws
// crosses into a neighbour: distance, cell hash, offset to the feature. One hash per call.
vec4 groundCells(vec2 p, uint salt) {
  vec2 i = floor(p);
  ivec2 c = ivec2(i);
  vec2 o = i + 0.38 + 0.24 * hash22(c, salt) - p;
  return vec4(length(o), hash12(c, salt + 9u), o);
}

// conifer: how much of the forest overhead is needles rather than leaves.
void groundDetail(inout vec3 albedo, inout vec2 bump, inout float gloss, vec2 p, float dist, Biome b,
                  float soil, float forest, float beach, float snow, float steep, float conifer) {
  float k = 1.0 - smoothstep(14.0, 34.0, dist);
  if (k <= 0.0) return;
  float n1 = gnoise(p / 1.7 + 31.0), n2 = gnoise(p / 0.55 + 7.0);
  float grassy = soil * (1.0 - beach) * (1.0 - snow) * (1.0 - b.desert * 0.8);

  // Earth showing between the tufts, darker where it is damp.
  vec3 earth = mix(vec3(0.115, 0.082, 0.052), vec3(0.055, 0.04, 0.026), smoothstep(-0.4, 0.5, n2));
  earth = mix(earth, vec3(0.30, 0.18, 0.09), b.steppe * 0.5 + b.desert * 0.6);
  float bare = smoothstep(0.25, 0.8, n1 + n2 * 0.45 - 0.3 + forest * 0.12 + b.steppe * 0.25);
  albedo = mix(albedo, earth, bare * grassy * k * 0.5);
  albedo *= 1.0 - 0.18 * grassy * k * (1.0 - bare);   // the shade among standing blades

  // Moss in the forest and the wet lands.
  float mossy = (forest * 0.8 + b.karst * 0.5 + b.lagoon * 0.2) * (1.0 - snow) * (1.0 - beach);
  float moss = smoothstep(0.0, 0.45, gnoise(p / 2.6 + 5.0) + n2 * 0.35) * mossy;
  vec3 mossCol = mix(vec3(0.045, 0.10, 0.018), vec3(0.12, 0.20, 0.03), smoothstep(-0.5, 0.5, gnoise(p / 0.3)));
  albedo = mix(albedo, mossCol, moss * k * 0.85);

  // Leaf litter under the trees: little scattered leaves, or a mat of needles.
  float litter = forest * (1.0 - snow) * (1.0 - moss * 0.7) * k;
  if (litter > 0.02) {
    vec4 c = groundCells(p * 6.0, 51u);
    float ang = c.y * TAU;
    vec2 o = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * c.zw;
    float leaf = 1.0 - smoothstep(0.8, 1.0, length(o * vec2(2.6, 1.2)) / 0.38);
    vec3 lc = mix(vec3(0.17, 0.095, 0.04), vec3(0.30, 0.19, 0.065), fract(c.y * 7.0));
    lc = mix(lc, vec3(0.55, 0.16, 0.03), b.steppe * step(0.4, fract(c.y * 3.0)));
    lc = mix(lc, vec3(0.62, 0.36, 0.40), b.blossom * step(0.5, fract(c.y * 5.0)));
    float needles = abs(gnoise(vec2(p.x * 9.0 + p.y * 3.0, p.y * 9.0 - p.x * 2.0)));
    vec3 needleCol = mix(vec3(0.19, 0.10, 0.05), vec3(0.32, 0.19, 0.09), needles);
    vec3 under = mix(lc, needleCol, conifer);
    float cover = mix(leaf * step(c.y, 0.7) * 0.85, 0.6, conifer);
    albedo = mix(albedo, under, cover * litter);
    bump += c.zw * leaf * 0.3 * litter * (1.0 - conifer);
  }

  // Stones: a scatter of pebbles, thicker on slopes, shores and dry ground, and a few larger.
  float stony = 0.015 + smoothstep(0.08, 0.3, steep) * 0.2 + beach * 0.06 + b.desert * 0.04 + b.frost * 0.12 + b.steppe * 0.08;
  stony *= (1.0 - snow) * (1.0 - smoothstep(0.3, 0.45, steep)) * (1.0 - b.karst * 0.7) * (1.0 - smoothstep(0.0, 0.6, forest) * 0.5);
  vec4 s = groundCells(p * 3.6, 61u);
  float r = mix(0.12, 0.3, fract(s.y * 13.0));
  float sa = s.y * 40.0;
  vec2 so = mat2(cos(sa), sin(sa), -sin(sa), cos(sa)) * s.zw * vec2(1.0, 1.0 + fract(s.y * 3.7) * 0.8);
  s.x = length(so);
  float small = (1.0 - smoothstep(r * 0.75, r, s.x)) * step(s.y, stony);
  vec4 s2 = groundCells(p * 1.3, 67u);
  float r2 = mix(0.12, 0.28, fract(s2.y * 11.0));
  float big = (1.0 - smoothstep(r2 * 0.85, r2, s2.x)) * step(s2.y, stony * 0.3);
  vec3 rockC = mix(vec3(0.11, 0.105, 0.098), vec3(0.26, 0.245, 0.22), fract(s.y * 29.0)) * (0.85 + 0.3 * gnoise(p * 9.0));
  rockC = mix(rockC, vec3(0.50, 0.28, 0.15), b.desert);
  rockC = mix(rockC, vec3(0.42, 0.38, 0.33), max(beach * max(b.lagoon, b.karst), b.karst * 0.4));
  rockC = mix(rockC, vec3(0.15, 0.16, 0.18), b.frost * 0.6);
  float st = max(small, big);
  albedo = mix(albedo, small > big ? rockC : mix(rockC, vec3(0.20, 0.19, 0.17), 0.4), st * k * 0.85);
  vec2 dome = small > big ? s.zw / r : s2.zw / r2;
  bump += dome * st * 0.3 * k;
  // Each stone sits in a little shadow of its own.
  albedo *= 1.0 - 0.18 * k * (1.0 - smoothstep(r, r * 1.5, s.x)) * (1.0 - small) * step(s.y, stony);
  gloss = max(gloss, st);

  // Sand: wind ripples, darker in the troughs, a fleck of shell here and there.
  float sandy = max(beach, b.desert * (1.0 - soil * 0.3)) * (1.0 - snow);
  if (sandy > 0.01) {
    float w = (p.x * 0.8 + p.y * 0.6) * 5.5 + gnoise(p / 3.0) * 3.0 + gnoise(p * 0.9) * 0.8;
    albedo *= 1.0 + sin(w) * 0.07 * sandy * k;
    bump += vec2(0.8, 0.6) * cos(w) * 0.24 * sandy * k;
  }
  // Snow: a wind crust.
  if (snow > 0.01) {
    vec3 sn = noised(p * 1.3 + 3.0);
    bump += sn.yz * 0.07 * snow * k;
    albedo *= 1.0 + sn.x * 0.035 * snow * k;
  }
}
`;
