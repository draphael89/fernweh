// Climate and biome weights. Thresholds come from world/biomes.js so JS and GLSL stay locked.
import { BIOME_THRESHOLDS as B, glslFloat as f } from '../world/biomes.js';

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
  float frost = 1.0 - smoothstep(${f(B.frost[0])}, ${f(B.frost[1])}, t);
  float hot = smoothstep(${f(B.hot[0])}, ${f(B.hot[1])}, t);
  float dry = 1.0 - smoothstep(${f(B.dry[0])}, ${f(B.dry[1])}, m);
  float wet = smoothstep(${f(B.wet[0])}, ${f(B.wet[1])}, m);
  float mild = (1.0 - frost) * (1.0 - hot);
  Biome b;
  b.frost = frost;
  b.desert = hot * (1.0 - smoothstep(${f(B.lagoon[0])}, ${f(B.lagoon[1])}, m));
  b.lagoon = hot * smoothstep(${f(B.lagoon[0])}, ${f(B.lagoon[1])}, m);
  b.karst = wet * mild;
  b.steppe = dry * mild;
  b.blossom = mild * (1.0 - dry) * (1.0 - wet) * smoothstep(${f(B.blossomMoist[0])}, ${f(B.blossomMoist[1])}, m) * (1.0 - smoothstep(${f(B.blossomTemp[0])}, ${f(B.blossomTemp[1])}, t));
  return b;
}
`;
