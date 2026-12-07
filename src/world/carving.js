import { TAU } from '../core/math.js';
import { HERD_GLYPH_GLSL } from '../shaders/marks.js';

// The one carving you can walk in. The coil of "the turning herd" on the western bank of the
// home world (seed 42) has one turn cut properly into the ground: a trench of weathered stone
// half a metre deep that a horse steps down into. Riding along it turns the eyes, with the
// curve, back to the notch across the water that you flew in through.
// The 2 m height map is too coarse for a crisp edge, so the shape is worked out wherever it
// is needed, here and in the shaders; keep the two in step.
export const CUT = {
  x: 196.5149, z: 5700.8677,    // centre of the figure (as the land's survey places it)
  turn: 2.635156,               // its rotation
  R: 90.1539,                   // its radius
  half: 1.9,                    // half the width of the trench, lip to lip, metres
  depth: 0.55,
  notch: 1.26,                  // bearing from the coil to the gorge mouth across the water
};
const radiusAt = (a) => (1.5 + a / TAU) / 5.2;       // the turn, in units of R, at angle a
const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const co = Math.cos(CUT.turn), si = Math.sin(CUT.turn);

export function strokePoint(a) {
  const r = radiusAt(a), qx = r * Math.cos(a), qy = r * Math.sin(a);
  return [CUT.x + CUT.R * (co * qx - si * qy), CUT.z + CUT.R * (si * qx + co * qy)];
}

// Where (x, z) lies against the trench: metres across it (positive outward), the angle
// along it, and how much of the trench is there (0 past its ends).
export function strokeAt(x, z) {
  const dx = x - CUT.x, dz = z - CUT.z;
  const qx = (co * dx + si * dz) / CUT.R, qy = (-si * dx + co * dz) / CUT.R;
  const a = Math.atan2(qy, qx);
  return { across: (Math.hypot(qx, qy) - radiusAt(a)) * CUT.R, a, here: 1 - smooth(2.75, 3.05, Math.abs(a)) };
}

// How far an edge wanders in from where it was first cut, metres: it swells and breaks.
export function wander(a, side) {
  return 0.17 * Math.sin(a * 31 + side * 2.1) + 0.1 * Math.sin(a * 79 + side * 0.7)
    + 0.17 * Math.sin(a * 12.7 + side * 4.2) + 0.05 * Math.sin(a * 197 + side);
}

// The cross section: a flat floor and broken walls.
function shape(across, a) {
  const d = Math.abs(across) + wander(a, across > 0 ? 1 : -1);
  return 1 - smooth(CUT.half - 0.42, CUT.half + 0.12, d);
}

// How far below the old hillside the ground lies here, metres.
export function cutDrop(x, z) {
  if ((x - CUT.x) ** 2 + (z - CUT.z) ** 2 > 1700) return 0;
  const k = strokeAt(x, z);
  return k.here * CUT.depth * (0.92 + 0.08 * Math.sin(k.a * 47)) * shape(k.across, k.a);
}

// Whether a square of ground touches the ring the trench lies in (it is meshed finer).
export function nearCut(x, z, size) {
  const ax = Math.max(x - CUT.x, 0, CUT.x - x - size), az = Math.max(z - CUT.z, 0, CUT.z - z - size);
  const bx = Math.max(Math.abs(x - CUT.x), Math.abs(x + size - CUT.x)), bz = Math.max(Math.abs(z - CUT.z), Math.abs(z + size - CUT.z));
  return Math.hypot(ax, az) <= 0.385 * CUT.R + 4 && Math.hypot(bx, bz) >= 0.19 * CUT.R - 4;
}

// The heading (0 = toward -Z, positive right) of a point some metres further along.
export function strokeAhead(x, z, heading, metres = 7) {
  const k = strokeAt(x, z);
  const step = metres / (radiusAt(k.a) * CUT.R);
  const to = (dir) => {
    const p = strokePoint(Math.max(-2.9, Math.min(2.9, k.a + dir * step)));
    return Math.atan2(p[0] - x, -(p[1] - z));
  };
  const off = (h) => Math.abs(Math.atan2(Math.sin(h - heading), Math.cos(h - heading)));
  const f = to(1), b = to(-1);
  return off(f) <= off(b) ? f : b;
}

export const CUT_GLSL = `
${HERD_GLYPH_GLSL}
const vec2 CUT_CENTRE = vec2(${CUT.x}, ${CUT.z});
const float CUT_HALF = ${CUT.half.toFixed(3)};
const float CUT_DEPTH = ${CUT.depth.toFixed(3)};
const float CUT_R = ${CUT.R.toFixed(4)};
// x: metres across the trench (positive outward); y: how much trench is here; z: angle along.
vec3 cutStroke(vec2 p) {
  vec2 d = p - CUT_CENTRE;
  if (uSeed != 42u || dot(d, d) > 1700.0) return vec3(1000.0, 0.0, 0.0);
  const float co = ${Math.cos(CUT.turn).toFixed(7)}, si = ${Math.sin(CUT.turn).toFixed(7)};
  vec2 q = vec2(co * d.x + si * d.y, -si * d.x + co * d.y) / ${CUT.R.toFixed(4)};
  float a = atan(q.y, q.x);
  return vec3((length(q) - (1.5 + a / 6.2831853) / 5.2) * ${CUT.R.toFixed(4)}, 1.0 - smoothstep(2.75, 3.05, abs(a)), a);
}
// Metres across, counting how the edge wanders.
float cutReach(float across, float a) {
  float side = across > 0.0 ? 1.0 : -1.0;
  return abs(across) + 0.17 * sin(a * 31.0 + side * 2.1) + 0.1 * sin(a * 79.0 + side * 0.7)
    + 0.17 * sin(a * 12.7 + side * 4.2) + 0.05 * sin(a * 197.0 + side);
}
float cutSection(float across, float a) {
  return CUT_DEPTH * (0.92 + 0.08 * sin(a * 47.0)) * (1.0 - smoothstep(CUT_HALF - 0.42, CUT_HALF + 0.12, cutReach(across, a)));
}
float cutDrop(vec2 p) {
  vec3 k = cutStroke(p);
  return k.y > 0.0 ? k.y * cutSection(k.x, k.z) : 0.0;
}
// The herd kept clear of grass beside the cut: 0 inside its lines, 1 everywhere else.
// The planting pass already holds the stroke it found, so it asks for this part alone.
float cutHerd(vec2 p) {
  vec2 d = p - CUT_CENTRE;
  if (uSeed != 42u || dot(d, d) > CUT_R * CUT_R) return 1.0;
  // Looking across the lip, see the neighbouring turn and the beasts that face it.
  const float co = ${Math.cos(CUT.turn).toFixed(7)}, si = ${Math.sin(CUT.turn).toFixed(7)};
  vec2 q = vec2(co * d.x + si * d.y, -si * d.x + co * d.y) / CUT_R;
  q += vec2(gnoise(p / 23.0), gnoise(p / 23.0 + 7.0)) * 0.011;
  return smoothstep(0.020, 0.041, carvedHerd(q));
}
// How much grass grows: none on the stone, thin and short at the lip, none in the herd.
float cutGrass(vec2 p) {
  vec3 k = cutStroke(p);
  float grass = k.y > 0.0 ? mix(1.0, smoothstep(CUT_HALF + 0.45, CUT_HALF + 2.2, cutReach(k.x, k.z)), k.y) : 1.0;
  return min(grass, cutHerd(p));
}
`;
