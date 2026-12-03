// Mirrors biomeAt in shaders/biome.js, for names, sound and what grows where.
import { smoothstep } from '../core/math.js';

export function biomeWeights(temp, moist) {
  const frost = 1 - smoothstep(0.25, 0.35, temp);
  const hot = smoothstep(0.62, 0.71, temp);
  const dry = 1 - smoothstep(0.36, 0.45, moist);
  const wet = smoothstep(0.64, 0.73, moist);
  const mild = (1 - frost) * (1 - hot);
  return {
    frost,
    desert: hot * (1 - smoothstep(0.45, 0.55, moist)),
    lagoon: hot * smoothstep(0.45, 0.55, moist),
    karst: wet * mild,
    steppe: dry * mild,
    blossom: mild * (1 - dry) * (1 - wet) * smoothstep(0.55, 0.59, moist) * (1 - smoothstep(0.43, 0.48, temp)),
  };
}

export function dominantBiome(temp, moist) {
  let best = 'verdant', score = 0.45;
  for (const [name, w] of Object.entries(biomeWeights(temp, moist))) {
    if (w > score) {
      best = name;
      score = w;
    }
  }
  return best;
}
