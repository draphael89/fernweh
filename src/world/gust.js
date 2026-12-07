import { pcg } from '../core/rng.js';

// One wind for the whole world: a steady breeze toward (0.83, 0.56), broken by gust fronts
// that travel with it, and stilled in the lee of high ground. The same function runs in
// script (flight, flocks, sound) and in the shaders (grass, trees, water), so what you see
// coming across the grass is what lifts your wings a moment later.
export const BREEZE = [0.8291, 0.5592];
const SPACING = 140;     // metres between places a front may be, along the wind
const SPEED = 15;        // metres a second the fronts travel
export const UPWIND = [35, 90, 190];

let calm = false;
let extraGust = null;
// For judging: a world with no wind at all.
export function stillAir(on) { calm = on; }
// Optional hook registered only when ?sandbox loads (src/world/shock.js).
export function setGustExtra(fn) { extraGust = fn; }

const unit = (v) => v / 4294967295;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 0..1: how hard the passing gust blows at (x, z) at time t.
export function gustAt(x, z, t) {
  if (calm) return 0;
  const across = -x * BREEZE[1] + z * BREEZE[0];
  const s = x * BREEZE[0] + z * BREEZE[1] - t * SPEED + Math.sin(across / 97 + 1.3) * 17 + Math.sin(across / 41) * 6;
  const k = Math.floor(s / SPACING);
  let most = 0;
  for (let i = -1; i <= 1; i++) {
    const cell = k + i;
    const a = pcg((Math.imul(cell, 0x8da6b343) ^ pcg(0x9e3779b9)) >>> 0), b = pcg(a), c = pcg(b);
    if (unit(a) < 0.4) continue;
    const d = s - (cell + 0.2 + 0.6 * unit(b)) * SPACING;
    // It arrives sharply and trails away.
    const shape = Math.exp(-((d / (d > 0 ? 9 : 38)) ** 2));
    const breadth = 0.75 + 0.25 * Math.sin(across / 133 + unit(c) * 6.2831853);
    most = Math.max(most, shape * (0.5 + 0.5 * unit(c)) * breadth);
  }
  return extraGust ? Math.max(most, extraGust(x, z, t)) : most;
}

// 0..1: how well high ground upwind shelters a point at height y. height(x, z) is the land.
export function shelterAt(x, y, z, height) {
  let rise = 0;
  for (const d of UPWIND) rise = Math.max(rise, (height(x - BREEZE[0] * d, z - BREEZE[1] * d) - y) / d);
  return smooth(0.12, 0.45, rise);
}

export function windAt(x, y, z, t, height) {
  const gust = gustAt(x, z, t);
  const shelter = calm ? 0 : shelterAt(x, y, z, height);
  return { gust: gust * (1 - shelter), shelter, strength: calm ? 0 : (0.35 + 1.1 * gust) * (1 - 0.85 * shelter) };
}

// Rising air on the windward face and just upstream of a steep wall, in metres/second.
// The bird and the things that reveal the current use this same field.
export function ridgeLiftAt(x, y, z, height, air) {
  if (!air.strength) return 0;
  const here = height(x, z), agl = y - here;
  const along = (d) => height(x + BREEZE[0] * d, z + BREEZE[1] * d);
  const slope = (along(55) - along(-55)) / 110;
  const onSlope = 15 * smooth(0.1, 0.85, slope) * smooth(380, 30, agl);
  let wall = 0;
  for (const d of [80, 160]) {
    const top = along(d);
    wall = Math.max(wall, smooth(0.15, 0.8, (top - here) / d) * smooth(top + 170, top - 20, y));
  }
  return air.strength * Math.max(onSlope, 20 * wall * smooth(12, 40, agl));
}

// For shaders that already have COMMON and WORLD_GLSL. Pass the frame's uTime.
export const GUST_GLSL = `
const vec2 BREEZE = vec2(${BREEZE[0]}, ${BREEZE[1]});
float gustAt(vec2 p, float t) {
  float across = -p.x * BREEZE.y + p.y * BREEZE.x;
  float s = p.x * BREEZE.x + p.y * BREEZE.y - t * ${SPEED.toFixed(1)} + sin(across / 97.0 + 1.3) * 17.0 + sin(across / 41.0) * 6.0;
  int k = int(floor(s / ${SPACING.toFixed(1)}));
  float most = 0.0;
  for (int i = -1; i <= 1; i++) {
    int cell = k + i;
    uint a = pcg(uint(cell) * 0x8da6b343u ^ pcg(0x9e3779b9u)), b = pcg(a), c = pcg(b);
    const float U = 1.0 / 4294967295.0;
    if (float(a) * U < 0.4) continue;
    float d = s - (float(cell) + 0.2 + 0.6 * float(b) * U) * ${SPACING.toFixed(1)};
    float shape = exp(-pow(abs(d) / (d > 0.0 ? 9.0 : 38.0), 2.0));
    float breadth = 0.75 + 0.25 * sin(across / 133.0 + float(c) * U * 6.2831853);
    most = max(most, shape * (0.5 + 0.5 * float(c) * U) * breadth);
  }
  return most;
}
float shelterAt(vec3 p) {
  float rise = 0.0;
  for (int i = 0; i < 3; i++) {
    float d = i == 0 ? ${UPWIND[0].toFixed(1)} : i == 1 ? ${UPWIND[1].toFixed(1)} : ${UPWIND[2].toFixed(1)};
    vec2 q = p.xz - BREEZE * d;
    rise = max(rise, (terrainAt(q, finestLod(q)).x - p.y) / d);
  }
  return smoothstep(0.12, 0.45, rise);
}
`;
