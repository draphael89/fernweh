// Everything above the horizon: sky, sun, moon, stars, the milky way and the aurora.
export const SKY_GLSL = `
uniform float uNight;     // 0 in daylight, 1 deep night
uniform float uAurora;
uniform float uTime;
uniform mat3 uStarRot;

vec3 starField(vec3 d) {
  vec3 a = abs(d);
  vec2 uv; int face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 0 : 1; }
  else if (a.y >= a.z) { uv = d.xz / a.y; face = d.y > 0.0 ? 2 : 3; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 4 : 5; }
  vec3 sum = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    vec2 g = uv * (layer == 0 ? 95.0 : 260.0);
    ivec2 c = ivec2(floor(g)) + ivec2(face * 700 + layer * 5000, 0);
    vec4 r = hash42(c, 123u);
    vec2 f = fract(g) - 0.25 - 0.5 * r.xy;
    float bright = layer == 0 ? pow(r.z, 22.0) * 9.0 : pow(r.z, 9.0) * 0.7;
    float twinkle = 0.78 + 0.22 * sin(uTime * (1.0 + r.w * 3.0) + r.w * 40.0);
    vec3 tint = mix(vec3(0.66, 0.78, 1.0), vec3(1.0, 0.82, 0.62), r.w);
    sum += tint * bright * twinkle * exp(-dot(f, f) * 70.0);
  }
  return sum;
}

vec3 milkyWay(vec3 d) {
  vec3 axis = normalize(vec3(0.48, 0.36, 0.80));
  float lat = dot(d, axis);
  vec3 t = normalize(cross(axis, vec3(0.0, 1.0, 0.0)));
  vec3 b = cross(axis, t);
  float lon = atan(dot(d, b), dot(d, t));
  vec2 p = vec2(lon * 3.4, lat * 9.0);
  float clouds = fbm(p * 1.35 + 4.0, 5) * 0.9 + 0.55;
  float dust = smoothstep(0.02, 0.42, fbm(p * 2.2 + 17.0, 4)) * exp(-lat * lat * 130.0);
  float band = exp(-lat * lat * 24.0);
  vec3 col = mix(vec3(0.30, 0.40, 0.72), vec3(0.95, 0.74, 0.58), exp(-lat * lat * 90.0) * (0.5 + 0.5 * cos(lon)));
  return col * band * max(clouds, 0.0) * (1.0 - 0.85 * dust);
}

vec3 auroraLight(vec3 d) {
  if (uAurora < 0.01 || d.y < 0.02) return vec3(0.0);
  vec3 sum = vec3(0.0);
  float jitter = fract(sin(dot(d.xz, vec2(127.1, 311.7))) * 43758.5) * 0.03;
  for (int i = 0; i < 28; i++) {
    float k = (float(i) / 27.0);
    float h = 1.0 + k * 0.95 + jitter;
    vec2 p = d.xz * h / (d.y * 0.9 + 0.17);
    float t = uTime * 0.045;
    float sway = gnoise(vec2(p.x * 0.34 + t * 0.6, 3.1)) * 1.7 + gnoise(vec2(p.x * 1.15 - t, 8.0)) * 0.42;
    float sway2 = gnoise(vec2(p.y * 0.3 - t * 0.4, 11.7)) * 1.9 + gnoise(vec2(p.y * 0.95 + t * 0.8, 4.0)) * 0.5;
    float a = p.y + 2.1 - sway, c = p.x - 1.4 - sway2;
    float curtain = exp(-a * a * 24.0) + 0.75 * exp(-c * c * 28.0) * smoothstep(-0.3, 0.3, gnoise(p * 0.21 + 5.0));
    curtain += 0.5 * exp(-pow(p.y - 3.9 - sway * 1.3, 2.0) * 16.0);
    float rays = 0.55 + 0.45 * gnoise(vec2((p.x + sway) * 9.0, uTime * 0.16)) + 0.3 * gnoise(vec2((p.y + sway2) * 11.0, uTime * 0.13 + 4.0));
    float pulse = 0.65 + 0.35 * gnoise(p * 0.38 + vec2(t * 1.6, 0.0));
    vec3 col = mix(vec3(0.08, 1.0, 0.45), vec3(0.45, 0.14, 0.92), smoothstep(0.12, 0.8, k));
    sum += col * curtain * max(rays, 0.0) * pulse * exp(-k * 2.3);
  }
  return sum * uAurora * smoothstep(0.02, 0.16, d.y) * (1.0 - smoothstep(0.75, 0.98, d.y)) * 0.027;
}

vec3 moonDisc(vec3 d) {
  float cosA = dot(d, uMoonDir);
  vec3 glow = vec3(0.30, 0.42, 0.66) * (pow(max(cosA, 0.0), 900.0) * 0.045 + pow(max(cosA, 0.0), 40.0) * 0.006);
  const float R = 0.017;
  if (cosA < cos(R * 1.05)) return glow;
  vec3 t = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
  vec3 b = cross(t, uMoonDir);
  vec2 q = vec2(dot(d, t), dot(d, b)) / R;
  float rr = dot(q, q);
  if (rr > 1.0) return glow;
  vec3 n = vec3(q, sqrt(1.0 - rr));
  float lit = clamp(dot(n, normalize(vec3(-0.62, 0.28, 0.73))) * 1.5, 0.03, 1.0);
  float maria = 0.74 + 0.26 * smoothstep(-0.25, 0.3, fbm(q * 2.3 + 3.0, 4)) + 0.09 * gnoise(q * 9.0);
  return glow + vec3(0.86, 0.9, 1.0) * lit * maria * 0.95 * smoothstep(1.0, 0.9, rr);
}

// Full sky radiance along a direction. discs: include the sun and moon bodies.
vec3 skyColor(vec3 d, bool discs) {
  vec3 col = skyRadiance(d) * uSunE;
  float up = max(d.y, 0.0);
  if (uNight > 0.001) {
    vec3 base = mix(vec3(0.0105, 0.0165, 0.032), vec3(0.0016, 0.0032, 0.0105), pow(up, 0.45));
    vec3 s = uStarRot * d;
    float clear = smoothstep(-0.01, 0.2, d.y);
    col += (base + (starField(s) * 0.075 + milkyWay(s) * 0.019) * clear) * uNight;
    col += auroraLight(d) * uNight;
    if (discs) col += moonDisc(d) * uNight;
  }
  if (discs) {
    float cosS = dot(d, uSunDir);
    const float R = 0.0105;
    float disc = smoothstep(cos(R * 1.12), cos(R * 0.92), cosS);
    if (disc > 0.0) {
      float r = camRadius();
      float edge = sqrt(max(1.0 - clamp((1.0 - cosS) / (1.0 - cos(R)), 0.0, 1.0), 0.0));
      col += disc * uSunE * lightTransmittance(r, d.y) * (24.0 + 40.0 * edge) * step(0.0, d.y + 0.004);
    }
  }
  return col;
}
`;
