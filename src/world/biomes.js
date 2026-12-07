// @ts-check
// Shared climate/biome thresholds and snow-line curve spliced into GLSL shaders
// (src/shaders/biome.js and src/shaders/world.js) and used by JS names, sound, and surfaces.
import { lerp, smoothstep } from '../core/math.js';

export const BIOME_THRESHOLDS = /** @type {const} */ ({
  frost: [0.25, 0.35],
  hot: [0.62, 0.71],
  dry: [0.36, 0.45],
  wet: [0.64, 0.73],
  lagoon: [0.45, 0.55],
  blossomMoist: [0.55, 0.59],
  blossomTemp: [0.43, 0.48],
});

export const SNOW_LINE = /** @type {const} */ ({
  low: -90,
  high: 1510,
  tempLow: 0.21,
  tempHigh: 0.62,
});

/**
 * Formats a number as a GLSL float literal (guaranteed decimal point).
 * @param {number} n
 */
export const glslFloat = (n) => (Number.isInteger(n) ? `${n}.0` : String(n));

/**
 * Base snow-line elevation in metres for a given climate temperature `temp` in [0, 1].
 * @param {number} temp
 */
export function snowLineAt(temp) {
  return lerp(SNOW_LINE.low, SNOW_LINE.high, smoothstep(SNOW_LINE.tempLow, SNOW_LINE.tempHigh, temp));
}

/**
 * @typedef {'verdant' | 'frost' | 'desert' | 'lagoon' | 'karst' | 'steppe' | 'blossom'} BiomeName
 * @typedef {{ frost: number, desert: number, lagoon: number, karst: number, steppe: number, blossom: number }} BiomeWeights
 */

/**
 * @param {number} temp
 * @param {number} moist
 * @returns {BiomeWeights}
 */
export function biomeWeights(temp, moist) {
  const B = BIOME_THRESHOLDS;
  const frost = 1 - smoothstep(B.frost[0], B.frost[1], temp);
  const hot = smoothstep(B.hot[0], B.hot[1], temp);
  const dry = 1 - smoothstep(B.dry[0], B.dry[1], moist);
  const wet = smoothstep(B.wet[0], B.wet[1], moist);
  const mild = (1 - frost) * (1 - hot);
  const lagoonMix = smoothstep(B.lagoon[0], B.lagoon[1], moist);
  return {
    frost,
    desert: hot * (1 - lagoonMix),
    lagoon: hot * lagoonMix,
    karst: wet * mild,
    steppe: dry * mild,
    blossom:
      mild * (1 - dry) * (1 - wet) *
      smoothstep(B.blossomMoist[0], B.blossomMoist[1], moist) *
      (1 - smoothstep(B.blossomTemp[0], B.blossomTemp[1], temp)),
  };
}

/**
 * @param {number} temp
 * @param {number} moist
 * @returns {BiomeName}
 */
export function dominantBiome(temp, moist) {
  /** @type {BiomeName} */
  let best = 'verdant';
  let score = 0.45;
  const weights = biomeWeights(temp, moist);
  for (const name of /** @type {const} */ (['frost', 'desert', 'lagoon', 'karst', 'steppe', 'blossom'])) {
    const w = weights[name];
    if (w > score) {
      best = name;
      score = w;
    }
  }
  return best;
}
