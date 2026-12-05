// GLSL shared by every pass: constants, hashing, noise.
export const COMMON = `
#define PI 3.14159265359
#define TAU 6.28318530718

uniform uint uSeed;

float saturate1(float x) { return clamp(x, 0.0, 1.0); }

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
uint cellHash(ivec2 c, uint salt) {
  return pcg(uint(c.x) * 0x8da6b343u ^ pcg(uint(c.y) * 0xd8163841u ^ salt ^ uSeed));
}
float hash12(ivec2 c, uint salt) { return float(cellHash(c, salt)) * (1.0 / 4294967295.0); }
vec2 hash22(ivec2 c, uint salt) {
  uint a = cellHash(c, salt);
  uint b = pcg(a);
  return vec2(float(a), float(b)) * (1.0 / 4294967295.0);
}
vec4 hash42(ivec2 c, uint salt) {
  uint a = cellHash(c, salt);
  uint b = pcg(a);
  uint d = pcg(b);
  uint e = pcg(d);
  return vec4(float(a), float(b), float(d), float(e)) * (1.0 / 4294967295.0);
}

vec2 gradDir(ivec2 c) {
  float a = hash12(c, 7u) * TAU;
  return vec2(cos(a), sin(a));
}

// Gradient noise in about [-1, 1] with analytic derivative: (value, d/dx, d/dy).
vec3 noised(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  ivec2 c = ivec2(i);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = gradDir(c), gb = gradDir(c + ivec2(1, 0));
  vec2 gc = gradDir(c + ivec2(0, 1)), gd = gradDir(c + ivec2(1, 1));
  float va = dot(ga, f), vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0)), vd = dot(gd, f - vec2(1.0, 1.0));
  float k = va - vb - vc + vd;
  float value = va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k;
  vec2 deriv = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd)
             + du * (u.yx * k + vec2(vb, vc) - va);
  return vec3(value, deriv) * 1.41;
}
float gnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  ivec2 c = ivec2(i);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float va = dot(gradDir(c), f);
  float vb = dot(gradDir(c + ivec2(1, 0)), f - vec2(1.0, 0.0));
  float vc = dot(gradDir(c + ivec2(0, 1)), f - vec2(0.0, 1.0));
  float vd = dot(gradDir(c + ivec2(1, 1)), f - vec2(1.0, 1.0));
  float k = va - vb - vc + vd;
  return (va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k) * 1.41;
}

const mat2 OCT = mat2(1.6, 1.2, -1.2, 1.6);

float fbm(vec2 p, int octaves) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < octaves; i++) {
    s += a * gnoise(p);
    p = OCT * p + vec2(3.17, 1.73);
    a *= 0.5;
  }
  return s;
}

float ign(vec2 px, float frame) {
  px += 5.588238 * mod(frame, 64.0);
  return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
}
`;
