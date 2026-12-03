// Figures carved into the land, too large to read from the ground: pale cuts a couple of
// strides wide, drawn across a few hundred metres of hillside. The mystery chooses where.
export const MARKS_GLSL = `
uniform vec4 uMarks[4];       // x, z, turn, shape + 1 (0: nothing carved there)
uniform vec4 uMarkSize[4];    // radius, understood

float cutLine(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
// A lens w wide and h tall (half sizes), signed.
float cutLens(vec2 p, float w, float h) {
  float r = (w * w + h * h) / (2.0 * h), o = r - h;
  return max(length(p - vec2(0.0, o)) - r, length(p + vec2(0.0, o)) - r);
}
float carvedEye(vec2 q) {
  float d = abs(cutLens(q, 0.62, 0.31));
  d = min(d, abs(length(q) - 0.2));
  d = min(d, max(length(q) - 0.055, 0.0));
  for (int i = 0; i < 9; i++) {
    float a = -2.62 + float(i) * 0.262;
    vec2 dir = vec2(cos(a), sin(a));
    float lid = 1.0 / sqrt(dir.x * dir.x / 0.384 + dir.y * dir.y / 0.096);
    d = min(d, cutLine(q, dir * (lid + 0.085), dir * (lid + 0.39)));
  }
  return min(d, cutLine(q, vec2(0.0, 0.46), vec2(0.0, 0.93)));
}
float carvedOne(vec2 q) {
  float d = abs(length(q) - 0.93);
  d = min(d, abs(length(q - vec2(0.0, -0.05)) - 0.085));
  d = min(d, cutLine(q, vec2(0.0, 0.04), vec2(0.0, 0.4)));
  d = min(d, cutLine(q, vec2(0.0, 0.12), vec2(-0.17, 0.34)));
  d = min(d, cutLine(q, vec2(0.0, 0.12), vec2(0.17, 0.34)));
  d = min(d, cutLine(q, vec2(0.0, 0.4), vec2(-0.13, 0.7)));
  d = min(d, cutLine(q, vec2(0.0, 0.4), vec2(0.13, 0.7)));
  vec2 e = q - vec2(0.0, -0.5);
  d = min(d, abs(cutLens(e, 0.34, 0.15)));
  return min(d, max(length(e) - 0.05, 0.0));
}
float carvedHerd(vec2 q) {
  float r = length(q), a = atan(q.y, q.x);
  // The coil thins to nothing at its outer end rather than being sliced off.
  float d = r < 0.41 && r > 0.04 ? abs(fract(r * 5.2 - a / 6.2831853) - 0.5) / 5.2 + smoothstep(0.372, 0.405, r) * 0.1 : 1.0;
  float sector = floor((a + 3.1415927) / 0.7853982);
  float mid = (sector + 0.5) * 0.7853982 - 3.1415927;
  vec2 out_ = vec2(cos(mid), sin(mid));
  vec2 l = vec2(dot(q, out_) - 0.7, dot(q, vec2(-out_.y, out_.x)));
  // One beast: spine, four legs, a neck reaching for the centre, horns.
  d = min(d, cutLine(l, vec2(-0.08, 0.0), vec2(0.12, 0.0)));
  d = min(d, cutLine(l, vec2(-0.06, 0.0), vec2(-0.09, 0.11)));
  d = min(d, cutLine(l, vec2(-0.02, 0.0), vec2(-0.015, 0.11)));
  d = min(d, cutLine(l, vec2(0.08, 0.0), vec2(0.075, 0.11)));
  d = min(d, cutLine(l, vec2(0.12, 0.0), vec2(0.15, 0.1)));
  d = min(d, cutLine(l, vec2(-0.08, 0.0), vec2(-0.16, -0.07)));
  d = min(d, cutLine(l, vec2(-0.16, -0.07), vec2(-0.22, -0.045)));
  return min(d, cutLine(l, vec2(-0.16, -0.07), vec2(-0.2, -0.15)));
}
float carvedTall(vec2 q) {
  vec2 b = q - vec2(-0.05, -0.45);
  float d = abs(length(b * vec2(1.0, 2.3)) - 0.3) / 1.7;
  d = min(d, cutLine(q, vec2(-0.28, -0.42), vec2(-0.43, 0.0)));
  d = min(d, cutLine(q, vec2(-0.43, 0.0), vec2(-0.37, 0.5)));
  d = min(d, cutLine(q, vec2(-0.13, -0.33), vec2(-0.22, 0.08)));
  d = min(d, cutLine(q, vec2(-0.22, 0.08), vec2(-0.1, 0.52)));
  d = min(d, cutLine(q, vec2(0.05, -0.33), vec2(0.17, 0.05)));
  d = min(d, cutLine(q, vec2(0.17, 0.05), vec2(0.13, 0.54)));
  d = min(d, cutLine(q, vec2(0.19, -0.42), vec2(0.39, -0.02)));
  d = min(d, cutLine(q, vec2(0.39, -0.02), vec2(0.43, 0.5)));
  d = min(d, cutLine(q, vec2(0.2, -0.5), vec2(0.42, -0.75)));
  d = min(d, cutLine(q, vec2(0.42, -0.75), vec2(0.54, -0.76)));
  d = min(d, abs(length(q - vec2(0.6, -0.76)) - 0.055));
  d = min(d, cutLine(q, vec2(-0.82, 0.84), vec2(-0.55, 0.64)));
  d = min(d, cutLine(q, vec2(-0.55, 0.64), vec2(-0.3, 0.8)));
  d = min(d, cutLine(q, vec2(-0.3, 0.8), vec2(-0.04, 0.66)));
  d = min(d, cutLine(q, vec2(-0.04, 0.66), vec2(0.22, 0.84)));
  d = min(d, cutLine(q, vec2(0.22, 0.84), vec2(0.5, 0.62)));
  return min(d, cutLine(q, vec2(0.5, 0.62), vec2(0.8, 0.84)));
}

vec3 applyGroundMarks(vec3 albedo, vec2 p, float dist) {
  for (int i = 0; i < 4; i++) {
    vec4 m = uMarks[i];
    if (m.w < 0.5) continue;
    float R = uMarkSize[i].x;
    vec2 q = p - m.xy;
    if (dot(q, q) > R * R * 1.35) continue;
    float c = cos(m.z), s = sin(m.z);
    q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y) / R;
    q += vec2(gnoise(p / 23.0), gnoise(p / 23.0 + 7.0)) * 0.011;
    int shape = int(m.w + 0.5) - 1;
    float d = shape == 0 ? carvedEye(q) : shape == 1 ? carvedOne(q) : shape == 2 ? carvedHerd(q) : carvedTall(q);
    float w = 0.0215, soft = 0.0022 + dist * 0.0011 / R;
    float line = 1.0 - smoothstep(w - soft, w + soft, d);
    float bank = (1.0 - smoothstep(w * 2.0 - soft, w * 2.0 + soft, d)) - line;
    vec3 chalk = vec3(0.68, 0.63, 0.5) * (0.8 + 0.32 * gnoise(p / 2.9) + 0.14 * gnoise(p / 0.8));
    albedo *= 1.0 - 0.34 * max(bank, 0.0);
    albedo = mix(albedo, chalk, line * 0.9);
  }
  return albedo;
}
`;
