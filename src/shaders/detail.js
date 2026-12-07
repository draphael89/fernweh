// Close-up material, baked once at start into three 1024x1024 paired tiling pictures: broken rock,
// earth strewn with leaves and grit, and the grain of a grass sward.
// oColor: (slopeX, slopeY, height, tint). oExtra: (microAO, roughness, cleanLeafMask, microGrain).
import { COMMON } from './common.js';

export const DETAIL_BAKE_FS = `
${COMMON}
uniform int uLayer;
uniform float uSize;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oExtra;

// Everything repeats every 'per' cells along each axis, so the pictures tile.
uint cellOf(ivec2 c, ivec2 per, uint salt) {
  ivec2 w = (c % per + per) % per;
  return pcg(uint(w.x) * 0x8da6b343u ^ pcg(uint(w.y) * 0xd8163841u ^ salt ^ uSeed));
}
vec4 rand4(ivec2 c, ivec2 per, uint salt) {
  uint a = cellOf(c, per, salt), b = pcg(a), d = pcg(b), e = pcg(d);
  return vec4(float(a), float(b), float(d), float(e)) / 4294967295.0;
}
float pnoise(vec2 p, ivec2 per, uint salt) {
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float v[4];
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    float a = rand4(ivec2(i) + o, per, salt).x * TAU;
    v[k] = dot(vec2(cos(a), sin(a)), f - vec2(o));
  }
  return mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y) * 1.41;
}
float pfbm(vec2 uv, int per, int octaves, uint salt) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < octaves; i++) {
    s += a * pnoise(uv * float(per), ivec2(per), salt + uint(i) * 7u);
    per *= 2;
    a *= 0.55;
  }
  return s;
}
// Nearest and second nearest cell centres, and the nearest's own random numbers.
vec2 cells(vec2 p, ivec2 per, uint salt, out vec4 own, out vec2 to) {
  ivec2 c = ivec2(floor(p));
  float a = 9.0, b = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 n = c + ivec2(i, j);
    vec4 r = rand4(n, per, salt);
    vec2 d = vec2(n) + 0.15 + 0.7 * r.xy - p;
    float l = length(d);
    if (l < a) { b = a; a = l; own = r; to = -d; } else if (l < b) b = l;
  }
  return vec2(a, b);
}

// Weathered rock: ribs running down it, ledges along the bedding, blocks parted by joints.
vec2 rockAt(vec2 uv, out vec4 extra) {
  vec2 warp = vec2(pfbm(uv, 3, 5, 3u), pfbm(uv + 0.37, 3, 5, 11u)) * 0.15;
  vec2 q = uv + warp;
  float rib = 1.0 - abs(pnoise(q * vec2(7.0, 3.0), ivec2(7, 3), 15u));
  float rib2 = 1.0 - abs(pnoise(q * vec2(17.0, 8.0), ivec2(17, 8), 19u));
  vec4 r; vec2 to;
  vec2 f = cells(q * vec2(6.0, 10.0), ivec2(6, 10), 23u, r, to);
  float joint = smoothstep(0.0, 0.16, f.y - f.x);
  float block = r.z * 0.55 + dot(to, vec2(r.w - 0.5, 0.6)) * 0.4;
  vec4 r2; vec2 to2;
  vec2 f2 = cells((q + warp * 0.8) * vec2(19.0, 23.0), ivec2(19, 23), 31u, r2, to2);
  float chip = smoothstep(0.0, 0.12, f2.y - f2.x);
  float bedding = pnoise(vec2(uv.x * 3.0, q.y * 17.0), ivec2(3, 17), 5u);
  float ledge = smoothstep(-0.15, 0.35, bedding) * 0.6 + pnoise(vec2(uv.x * 7.0, q.y * 37.0), ivec2(7, 37), 9u) * 0.2;
  float fineNoise = pfbm(uv, 16, 5, 41u);
  float h = 0.06 + rib * rib * 0.34 + rib2 * rib2 * 0.14 + block * 0.24 + ledge * 0.2 + (r2.z - 0.5) * 0.07 + fineNoise * 0.24;
  h *= mix(0.68, 1.0, joint) * mix(0.9, 1.0, chip);
  h = clamp(h, 0.0, 1.0);
  float tint = clamp(r.w * 0.4 + pfbm(uv + 0.5, 5, 4, 51u) * 1.2 + 0.3, 0.0, 1.0);
  float microAo = clamp(mix(0.30, 1.0, joint) * mix(0.76, 1.0, chip) * (0.62 + 0.48 * h), 0.16, 1.0);
  float rough = clamp(0.68 + (1.0 - h) * 0.22 - rib * 0.08 + (1.0 - joint) * 0.12, 0.44, 0.96);
  extra = vec4(microAo, rough, 0.0, clamp(0.5 + fineNoise, 0.0, 1.0));
  return vec2(h, tint);
}
// Earth underfoot: crumbs and pebbles, and fallen leaves lying every which way.
vec2 earthAt(vec2 uv, out vec4 extra) {
  float grit = pfbm(uv, 64, 2, 63u);
  float h = 0.24 + pfbm(uv, 8, 5, 61u) * 0.2 + grit * 0.08;
  float tint = 0.12 + 0.1 * pnoise(uv * 11.0, ivec2(11), 65u);
  float microAo = clamp(0.52 + 0.72 * h, 0.24, 1.0);
  float rough = clamp(0.84 + (0.35 - h) * 0.24, 0.68, 0.96);
  float leafMask = 0.0;
  vec4 r; vec2 to;
  vec2 f = cells(uv * 21.0, ivec2(21), 71u, r, to);
  if (r.z < 0.3) {
    float size = 0.2 + 0.22 * r.w;
    float dome = sqrt(max(1.0 - pow(f.x / size, 2.0), 0.0));
    if (dome > 0.0) {
      float ph = 0.3 + dome * size * 0.9;
      if (ph > h) { h = ph; tint = 0.2 + 0.18 * r.w; rough = 0.56; microAo = mix(0.65, 1.0, dome); }
    }
  }
  // Leaves: two layers of pointed blades, the upper one lying over the lower.
  for (int layer = 0; layer < 2; layer++) {
    int per = layer == 0 ? 15 : 12;
    vec2 p = uv * float(per);
    ivec2 c = ivec2(floor(p));
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec2 n = c + ivec2(i, j);
      vec4 k = rand4(n, ivec2(per), 81u + uint(layer));
      if (k.w < (layer == 0 ? 0.2 : 0.55)) continue;
      float a = k.z * TAU;
      vec2 d = p - (vec2(n) + k.xy);
      d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
      float len = 0.38 + 0.24 * fract(k.w * 7.0);
      float x = d.x / len;
      if (abs(x) >= 1.0) continue;
      float half_ = len * 0.5 * (1.0 - x * x) * (1.0 - 0.18 * abs(sin(x * 11.0)));
      float y = abs(d.y) / max(half_, 1e-3);
      if (y >= 1.0) continue;
      float lh = 0.42 + float(layer) * 0.14 + 0.1 * (1.0 - y * y) + d.x * (k.x - 0.5) * 0.25 - 0.045 * step(abs(d.y), 0.012);
      if (lh > h) {
        h = lh;
        tint = 0.42 + 0.56 * fract(k.w * 13.0 + k.z * 3.0);
        leafMask = 1.0;
        rough = 0.54;
        microAo = 0.66 + 0.34 * (1.0 - y * y) + float(layer) * 0.06;
      }
    }
  }
  extra = vec4(clamp(microAo, 0.2, 1.0), rough, leafMask, clamp(0.5 + grit, 0.0, 1.0));
  return vec2(clamp(h, 0.0, 1.0), clamp(tint, 0.0, 1.0));
}
// A sward seen from above: tufts of fine blades, some taller, some gone to straw.
vec2 swardAt(vec2 uv, out vec4 extra) {
  float clump = pfbm(uv, 5, 3, 91u);
  float grain = pfbm(uv, 40, 2, 93u);
  float h = 0.14 + clump * 0.16 + grain * 0.07;
  float tint = clamp(0.4 + pfbm(uv + 0.21, 4, 3, 95u) * 0.9, 0.0, 1.0);
  const int per = 26;
  vec2 p = uv * float(per);
  ivec2 c = ivec2(floor(p));
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 n = c + ivec2(i, j);
    vec4 k = rand4(n, ivec2(per), 101u);
    vec2 root = vec2(n) + k.xy;
    float tall = 0.35 + 0.65 * k.z * (0.7 + clump);
    for (int b = 0; b < 5; b++) {
      vec4 s = rand4(n, ivec2(per), 111u + uint(b));
      float a = s.x * TAU;
      vec2 axis = vec2(cos(a), sin(a)) * (0.3 + 0.55 * s.y);
      vec2 d = p - root;
      float t = clamp(dot(d, axis) / dot(axis, axis), 0.0, 1.0);
      float dist = length(d - axis * t);
      float w = 0.085 * (1.0 - t * 0.85);
      if (dist < w) {
        float bh = (0.28 + 0.62 * t * tall) * (1.0 - 0.35 * dist / w);
        if (bh > h) { h = bh; tint = clamp(s.z * 0.55 + k.w * 0.55 + (t - 0.5) * 0.2, 0.0, 1.0); }
      }
    }
  }
  h = clamp(h, 0.0, 1.0);
  extra = vec4(clamp(0.42 + 0.72 * h, 0.22, 1.0), clamp(0.78 - h * 0.16, 0.54, 0.90), 0.0, clamp(0.5 + grain, 0.0, 1.0));
  return vec2(h, tint);
}

vec2 at(vec2 uv, out vec4 extra) { return uLayer == 0 ? rockAt(uv, extra) : uLayer == 1 ? earthAt(uv, extra) : swardAt(uv, extra); }

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float e = 1.0 / uSize;
  vec4 extra, dummy;
  vec2 c = at(uv, extra);
  float hx = at(uv + vec2(e, 0.0), dummy).x;
  float hy = at(uv + vec2(0.0, e), dummy).x;
  vec2 slope = vec2(hx - c.x, hy - c.x) / e;
  oColor = vec4(clamp(0.5 + slope / 80.0, 0.0, 1.0), c.x, c.y);
  oExtra = extra;
}`;
