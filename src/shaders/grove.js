// The journey's grove on the headland between the bay and the gorge (seed 42 only): where the
// wood stands, where the path comes up from the ford, the opening round the stone and the gap
// to the north-west that frames the arch. The same picture is read by the planting pass and the
// ground; the authored trees are placed from the list below. Render only: the land, the forest
// density and the ecology are untouched.

export const GROVE_STONE = [1548, 5352];
const ARCH = [929, 4896];
const gx = ARCH[0] - GROVE_STONE[0], gz = ARCH[1] - GROVE_STONE[1], gl = Math.hypot(gx, gz);
export const GROVE_GAP = [gx / gl, gz / gl];

// The way up: from the ford shore in the south-east to the stone.
export const GROVE_PATH = [[1548.6, 5352.4], [1562, 5353.4], [1580, 5356.2], [1595, 5358.6], [1610, 5360.4], [1634, 5369], [1660, 5380], [1672, 5392]];

export function pathDistance(x, z) {
  let d = 1e9;
  for (let i = 0; i + 1 < GROVE_PATH.length; i++) {
    const [ax, az] = GROVE_PATH[i], [bx, bz] = GROVE_PATH[i + 1];
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    d = Math.min(d, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
  }
  return d;
}

// How far outside the view gap a point lies: negative inside it.
export function gapMiss(x, z) {
  const sx = x - GROVE_STONE[0], sz = z - GROVE_STONE[1];
  const along = sx * GROVE_GAP[0] + sz * GROVE_GAP[1];
  const across = Math.abs(GROVE_GAP[0] * sz - GROVE_GAP[1] * sx);
  if (along < 0 || along > 150) return 99;
  return across - 3.5 - along * 0.27;
}

// Authored trees, metres east and south of the stone: [east, south, species, scale, hue].
// Species as in plant-meshes.js: 0 conifer, 1 broadleaf, 3 shrub.
export const GROVE_TREES = [
  // the great ones round the opening
  [8.6, -9.2, 1, 2.15, 0.3], [6.8, 10.6, 1, 1.95, 0.62], [-9.8, 9.8, 1, 1.85, 0.18], [-1.6, 16.0, 1, 1.7, 0.78], [3.8, -16.0, 1, 1.75, 0.42],
  // the way in from the east, boughs meeting over it
  [18.5, -6.2, 1, 1.9, 0.52], [16.0, 10.0, 1, 1.9, 0.3], [30.5, -5.2, 1, 2.0, 0.66], [28.0, 13.0, 1, 1.65, 0.4],
  [43.0, -4.8, 1, 1.65, 0.24], [41.0, 15.6, 1, 1.95, 0.56], [55.0, -3.2, 1, 1.45, 0.7], [53.5, 17.5, 1, 1.5, 0.36],
  // dark behind: conifers and younger trees
  [23.0, -16.5, 0, 1.75, 0.3], [37.0, -15.0, 1, 1.45, 0.82], [12.0, -23.0, 0, 1.9, 0.5], [-7.0, 22.0, 0, 1.85, 0.62],
  [9.0, 25.0, 1, 1.65, 0.5], [24.5, 27.0, 0, 1.6, 0.22], [40.5, 29.0, 0, 1.45, 0.4], [-19.0, 17.0, 1, 1.5, 0.5],
  [-25.0, 7.5, 0, 1.7, 0.72], [6.5, -31.0, 0, 1.55, 0.36], [25.0, -29.0, 1, 1.45, 0.6], [50.0, -14.5, 0, 1.4, 0.5],
  [49.0, 29.5, 1, 1.35, 0.3], [-6.0, 34.0, 1, 1.4, 0.46], [15.0, 37.5, 0, 1.6, 0.56], [-21.0, 29.0, 0, 1.35, 0.66],
  [35.0, -25.0, 0, 1.3, 0.4], [-31.0, 19.0, 1, 1.3, 0.2], [30.0, 40.0, 1, 1.25, 0.64], [-13.0, 27.0, 0, 1.1, 0.3],
  // young growth under them
  [13.0, -12.5, 3, 0.9, 0.4], [-14.5, 13.0, 3, 1.1, 0.6], [22.0, 17.0, 3, 0.95, 0.3], [36.0, -9.0, 3, 0.8, 0.7],
  [47.0, 22.0, 3, 1.1, 0.5], [2.0, 21.5, 3, 0.9, 0.2], [17.0, -19.0, 0, 0.55, 0.4], [-3.0, 27.0, 0, 0.5, 0.6],
];

const v2 = (p) => `vec2(${p[0].toFixed(2)}, ${p[1].toFixed(2)})`;

// groveAt(p): x how deep in the wood (0 outside), y metres from the path, z the open glade
// round the stone, w the view gap. Needs COMMON.
export const GROVE_GLSL = `
const vec2 GROVE_STONE = ${v2(GROVE_STONE)};
const vec2 GROVE_GAP = vec2(${GROVE_GAP[0].toFixed(5)}, ${GROVE_GAP[1].toFixed(5)});
const vec2 GROVE_PATH[${GROVE_PATH.length}] = vec2[${GROVE_PATH.length}](${GROVE_PATH.map(v2).join(', ')});
vec4 groveAt(vec2 p) {
  vec4 none = vec4(0.0, 99.0, 0.0, 0.0);
  if (uSeed != 42u) return none;
  vec2 c = p - vec2(1560.0, 5355.0);
  if (dot(c, c) > 28900.0) return none;
  vec2 q = p + vec2(gnoise(p / 6.3), gnoise(p / 6.3 + 5.0)) * 0.7;
  float path = 99.0;
  for (int i = 0; i < ${GROVE_PATH.length - 1}; i++) {
    vec2 a = GROVE_PATH[i], ab = GROVE_PATH[i + 1] - a;
    path = min(path, length(q - a - ab * clamp(dot(q - a, ab) / dot(ab, ab), 0.0, 1.0)));
  }
  float wob = gnoise(p / 11.0) * 6.0 + gnoise(p / 4.1) * 2.0;
  float body = length((p - vec2(1567.0, 5358.0)) * vec2(0.80, 0.96)) + wob;
  float inside = 1.0 - smoothstep(33.0, 47.0, body);
  vec2 s = p - GROVE_STONE;
  float glade = 1.0 - smoothstep(4.5, 9.5, length(s * vec2(0.92, 1.08)) + wob * 0.28);
  float along = dot(s, GROVE_GAP), across = abs(GROVE_GAP.x * s.y - GROVE_GAP.y * s.x);
  float gap = smoothstep(-1.0, 3.0, along) * (1.0 - smoothstep(0.0, 3.0, across - 3.5 - along * 0.27)) * (1.0 - smoothstep(130.0, 165.0, along));
  return vec4(inside, path, glade, gap);
}
`;
