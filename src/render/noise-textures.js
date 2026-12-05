// Tiling noise baked once at start: the weather map and the two volumes clouds are carved from.
import { program, texture, target, destroyTarget, bindTarget, fullscreen, generateMips } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';

const FS = `
${COMMON}
uniform int uKind;      // 0 weather map, 1 cloud body, 2 cloud detail
uniform float uSlice;
uniform float uSize;
out vec4 oColor;

uint hash3(ivec3 c, uint salt) { return pcg(uint(c.x) ^ pcg(uint(c.y) ^ pcg(uint(c.z) + salt + uSeed))); }
vec3 rand3(ivec3 c, uint salt) {
  uint a = hash3(c, salt), b = pcg(a), d = pcg(b);
  return vec3(float(a), float(b), float(d)) / 4294967295.0;
}
ivec3 wrap(ivec3 c, int period) { return (c % period + period) % period; }

float perlin(vec3 p, int period, uint salt) {
  vec3 i = floor(p), f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n[8];
  for (int k = 0; k < 8; k++) {
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    vec3 g = normalize(rand3(wrap(ivec3(i) + o, period), salt) * 2.0 - 1.0);
    n[k] = dot(g, f - vec3(o));
  }
  return mix(mix(mix(n[0], n[1], u.x), mix(n[2], n[3], u.x), u.y), mix(mix(n[4], n[5], u.x), mix(n[6], n[7], u.x), u.y), u.z) * 1.55;
}
float perlinFbm(vec3 p, int period, int octaves, uint salt) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < octaves; i++) {
    s += a * perlin(p, period, salt + uint(i) * 13u);
    p *= 2.0; period *= 2; a *= 0.55;
  }
  return s;
}
float worley(vec3 p, int period, uint salt) {
  vec3 i = floor(p), f = p - i;
  float best = 1.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 o = ivec3(x, y, z);
    vec3 d = vec3(o) + rand3(wrap(ivec3(i) + o, period), salt) - f;
    best = min(best, dot(d, d));
  }
  return 1.0 - clamp(sqrt(best), 0.0, 1.0);
}
float billow(vec3 p, int period, uint salt) {
  return worley(p, period, salt) * 0.625 + worley(p * 2.0, period * 2, salt + 1u) * 0.25 + worley(p * 4.0, period * 4, salt + 2u) * 0.125;
}
float remap(float v, float a, float b, float c, float d) { return c + (v - a) / (b - a) * (d - c); }

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  if (uKind == 0) {
    vec3 p = vec3(uv, 0.37);
    float broad = perlinFbm(p * 5.0, 5, 6, 3u) * 0.95 + 0.5;
    float clumps = perlinFbm(p * 8.0 + 2.0, 8, 5, 41u) * 0.7 + 0.5;
    float cells = billow(vec3(uv * 9.0, 0.5), 9, 77u);
    float kind = perlinFbm(p * 3.0, 3, 4, 119u) + 0.5;
    oColor = vec4(broad, clamp(clumps * 0.62 + cells * 0.55 - 0.08, 0.0, 1.0), kind, cells);
  } else if (uKind == 1) {
    vec3 p = vec3(uv, uSlice);
    float pf = clamp(perlinFbm(p * 4.0, 4, 5, 5u) * 0.9 + 0.5, 0.0, 1.0);
    float w = billow(p * 4.0, 4, 23u);
    float body = clamp(remap(pf, 0.0, 1.0, w, 1.0), 0.0, 1.0);
    oColor = vec4(body, billow(p * 6.0, 6, 51u), billow(p * 12.0, 12, 61u), billow(p * 22.0, 22, 71u));
  } else {
    vec3 p = vec3(uv, uSlice);
    oColor = vec4(billow(p * 3.0, 3, 83u), billow(p * 6.0, 6, 91u), billow(p * 11.0, 11, 97u), 1.0);
  }
}`;

export function bakeNoise(gl, seed) {
  const prog = program(gl, 'noise-bake', null, FS);
  const draw = (tex, kind, size, layer = null, depth = 1) => {
    const t = target(gl, [layer === null ? tex : [tex, layer]]);
    bindTarget(gl, t);
    prog.use({ uSeed: seed >>> 0, uKind: kind, uSize: size, uSlice: layer === null ? 0 : (layer + 0.5) / depth });
    fullscreen(gl);
    destroyTarget(gl, t);
  };
  const weather = texture(gl, { w: 512, h: 512, wrap: 'repeat', mips: true });
  draw(weather, 0, 512);
  generateMips(gl, weather);
  const volume = (size, kind) => {
    const tex = texture(gl, { w: size, h: size, d: size, wrap: 'repeat', mips: true });
    for (let z = 0; z < size; z++) draw(tex, kind, size, z, size);
    generateMips(gl, tex);
    return tex;
  };
  const out = { weather, body: volume(96, 1), detail: volume(32, 2) };
  prog.destroy();
  return out;
}
