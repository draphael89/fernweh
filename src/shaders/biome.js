// Climate and biome weights. world/biomes.js mirrors biomeAt for names and sound.
export const BIOME_GLSL = `
vec2 climateAt(vec2 p) {
  vec2 q = p / 17500.0;
  vec2 w = vec2(fbm(q * 1.9 + 3.1, 3), fbm(q * 1.9 + 19.7, 3)) * 0.55;
  vec2 c = vec2(fbm(q + w + vec2(11.3, 4.7), 3), fbm(q * 1.17 - w + vec2(41.9, 23.1), 3));
  c = clamp(c * 1.55 + 0.5, 0.0, 1.0);
  // The first land you wake over is gentle and green.
  float home = 1.0 - smoothstep(4500.0, 10500.0, length(p));
  return mix(c, vec2(0.51, 0.555), home);
}

struct Biome { float frost; float desert; float lagoon; float karst; float steppe; float blossom; };

Biome biomeAt(vec2 c) {
  float t = c.x, m = c.y;
  float frost = 1.0 - smoothstep(0.25, 0.35, t);
  float hot = smoothstep(0.62, 0.71, t);
  float dry = 1.0 - smoothstep(0.36, 0.45, m);
  float wet = smoothstep(0.64, 0.73, m);
  float mild = (1.0 - frost) * (1.0 - hot);
  Biome b;
  b.frost = frost;
  b.desert = hot * (1.0 - smoothstep(0.45, 0.55, m));
  b.lagoon = hot * smoothstep(0.45, 0.55, m);
  b.karst = wet * mild;
  b.steppe = dry * mild;
  b.blossom = mild * (1.0 - dry) * (1.0 - wet) * smoothstep(0.55, 0.59, m) * (1.0 - smoothstep(0.43, 0.48, t));
  return b;
}
`;
