// The rock a cleft takes, standing in its gap and then leaving it: one solid piece to each slab
// of a cast, drawn where the rule of its motion puts it (src/world/cleave.js). The pieces are
// made once, from the ground as the planner found it before the cast, and nothing here
// remembers anything from one frame to the next.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { GROUND_GLSL } from '../shaders/terrain.js';
import { cleftGround, slabAt } from '../world/cleave.js';
import { RockView } from './rock-view.js';

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
`;

const VS = `
${SHARED}
${PROJECT_GLSL}
layout(location = 0) in vec3 aPos;      // metres from the slab's foot, in the world's own directions
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aKind;    // 0: the old ground on top. 1: rock where it was cut
uniform vec3 uFoot;        // where the slab's foot stood
uniform vec3 uMove;        // how far it has gone since
uniform float uWhole;      // 1 while it stands; toward 0 as it comes down
uniform vec3 uAxis;        // the way the cut runs: a thrown piece rolls about this, through its foot
uniform float uTurn;       // how far over it has rolled, radians
out vec3 vRel;
out vec3 vNormal;
out vec3 vHome;            // where this piece of rock stood before the cast
out float vKind;
out float vGround;
out vec2 vClim;
vec3 rolled(vec3 v) {
  float c = cos(uTurn), n = sin(uTurn);
  return v * c + cross(uAxis, v) * n + uAxis * dot(uAxis, v) * (1.0 - c);
}
void main() {
  vec3 at = rolled(aPos);
  vec3 world = uFoot + uMove + vec3(at.x, at.y * uWhole, at.z);
  vRel = world - uCamPos;
  vNormal = rolled(aNormal);
  vHome = uFoot + aPos;
  vKind = aKind;
  vGround = terrainAt(world.xz, finestLod(world.xz)).x;
  vClim = terrainAt(vHome.xz, finestLod(vHome.xz)).zw;
  gl_Position = project(vRel);
}`;

// The rock is the land's own (src/shaders/terrain.js), painted where it stood so that it
// travels with the slab: a slab that has not yet moved is the mountain it was cut from.
const FS = `
${SHARED}
${GROUND_GLSL}
uniform sampler2DArray uDetail;   // layer 0 is rock: slope, height, tint
in vec3 vRel;
in vec3 vNormal;
in vec3 vHome;
in float vKind;
in float vGround;
in vec2 vClim;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

vec4 rockOn(vec2 uv, vec2 dx, vec2 dy) {
  vec4 s = textureGrad(uDetail, vec3(uv, 0.0), dx, dy);
  return vec4((s.rg - 0.5) * 2.0, s.b, s.a);
}
// Rock laid onto the faces whichever way they turn, one tile every 'size' metres.
vec4 rockFaces(vec3 q, vec3 w, vec3 dx, vec3 dy, float size, out vec3 tilt) {
  float k = 1.0 / size;
  vec4 sum = vec4(0.0);
  tilt = vec3(0.0);
  if (w.x > 0.03) { vec4 s = rockOn(q.zy * k, dx.zy * k, dy.zy * k); sum += s * w.x; tilt += vec3(0.0, s.y, s.x) * w.x; }
  if (w.z > 0.03) { vec4 s = rockOn(q.xy * k + 0.31, dx.xy * k, dy.xy * k); sum += s * w.z; tilt += vec3(s.x, s.y, 0.0) * w.z; }
  if (w.y > 0.03) { vec4 s = rockOn(q.xz * k + 0.63, dx.xz * k, dy.xz * k); sum += s * w.y; tilt += vec3(s.x, 0.0, s.y) * w.y; }
  return sum;
}

void main() {
  float dist = length(vRel);
  vec3 wp = uCamPos + vRel;
  vec3 face = normalize(vNormal);
  vec2 p = vHome.xz;
  float h = vHome.y;
  vec3 hdx = dFdx(vHome), hdy = dFdy(vHome);
  Biome b = biomeAt(vClim);
  float n1 = gnoise(p / 290.0), n2 = gnoise(p / 53.0 + 3.0);
  float steep = 1.0 - face.y;

  float rockKeep = 1.0 - smoothstep(1600.0, 4600.0, dist);
  vec3 w = pow(abs(face), vec3(5.0));
  w /= w.x + w.y + w.z;
  vec3 bent = vHome + vec3(gnoise(vec2(p.y / 53.0, h / 37.0)), gnoise(p / 61.0 + 9.0), gnoise(vec2(p.x / 47.0 + 3.0, h / 43.0))) * 7.0;
  vec3 broadTilt, fineTilt = vec3(0.0);
  vec4 broad = rockFaces(bent, w, hdx, hdy, 47.0, broadTilt);
  vec4 fine = dist < 650.0 ? rockFaces(bent, w, hdx, hdy, 7.3, fineTilt) : vec4(0.0, 0.0, broad.z, broad.w);
  float crag = fine.z * 0.45 + broad.z * 0.55;

  float strata = gnoise(vec2((h + n2 * 11.0 + n1 * 30.0) / 19.0, n1 * 1.7));
  float massif = gnoise(p / 2300.0 + 12.0);
  float mottle = gnoise(p / 131.0 + vec2(h / 90.0, 2.0)) + n2 * 0.55;
  vec3 rock = mix(vec3(0.128, 0.114, 0.100), vec3(0.315, 0.274, 0.222), smoothstep(-0.8, 0.85, mottle + strata * 0.24));
  rock = mix(rock, rock * vec3(1.40, 1.10, 0.80), smoothstep(0.02, 0.42, massif + strata * 0.12));
  rock = mix(rock, rock * vec3(0.76, 0.82, 0.92), smoothstep(0.1, 0.45, -massif));
  rock = mix(rock, mix(vec3(0.33, 0.135, 0.065), vec3(0.50, 0.26, 0.12), smoothstep(-0.5, 0.6, strata)), b.desert);
  rock = mix(rock, vec3(0.062, 0.070, 0.084), b.frost * 0.8);
  float far_ = smoothstep(260.0, 1500.0, dist);
  rock *= mix(1.0, 0.42 + 1.22 * crag, rockKeep * (1.0 - 0.45 * far_));
  rock = mix(rock, rock * mix(vec3(0.84, 0.93, 1.08), vec3(1.24, 1.05, 0.82), smoothstep(0.28, 0.72, broad.w)), rockKeep);
  vec3 bump = (broadTilt * 1.9 + fineTilt * 1.25 * (1.0 - smoothstep(180.0, 650.0, dist))) * rockKeep;
  bump -= face * dot(bump, face);

  // Where it was cut the rock is fresh: a little paler, its beds showing.
  float beds = gnoise(vec2((h + n2 * 6.0) / 6.5, n1 * 2.3 + 7.0));
  vec3 fresh = rock * (1.2 + 0.28 * strata + 0.16 * beds) * vec3(1.04, 1.0, 0.95);
  // On top, the ground as it was: turf wherever it lay level enough to hold it.
  float soil = 1.0 - smoothstep(0.27, 0.355, steep + n2 * 0.065 + (crag - 0.52) * 0.2 * rockKeep);
  float bare = mix(1.0 - soil, 1.0, vKind);
  vec3 albedo = mix(mix(rock, meadowColor(b, n1, n2), soil), fresh, vKind);
  vec3 n = normalize(face - bump * bare);
  float ao = mix(0.8, 0.64, vKind) * mix(1.0, 0.62 + 0.76 * min(crag, 0.6), rockKeep * bare);

  // The mountains' own shadow, as the land keeps it. The near shadow maps are for things the
  // size of trees; rock this size would press flat against them and darken everything under it.
  float shadow = horizonLight(wp.y, max(vGround, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp);
  vec3 col = litSurface(albedo, n, wp.y, shadow, ao);
  col += albedo * vec3(0.74, 0.66, 0.42) * sunLight(wp.y) * max(uSunDir.y, 0.0) * (0.018 + 0.03 * (1.0 - n.y)) * ao * (1.0 - 0.6 * shadow);
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// The slab's under side stands this far clear of the floor and the walls it was cut from, so
// the two are never one surface drawn twice.
const CLEAR = 0.4;

// One slab of a plan as triangles: its top is the ground as it stood, its under side the cut.
function build(gl, plan, k) {
  const { cleft, ground: G, slabs, length } = plan;
  const ux = (cleft.b[0] - cleft.a[0]) / length, uz = (cleft.b[1] - cleft.a[1]) / length;
  const { s0, s1 } = slabs[k];
  const world = (s, d) => [cleft.a[0] + ux * s - uz * d, cleft.a[1] + uz * s + ux * d];
  const at = (i, j) => G.h[Math.min(Math.max(i, 0), G.ns - 1) * G.nd + Math.min(Math.max(j, 0), G.nd - 1)];
  const stood = (s, d) => {
    const fi = Math.min(Math.max((s - G.s0) / G.cell, 0), G.ns - 1.001), fj = Math.min(Math.max((d - G.d0) / G.cell, 0), G.nd - 1.001);
    const i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };

  // Rows along the cut, and lines across it: the planner's own, and one where each wall meets the floor.
  const rows = Math.max(2, Math.ceil((s1 - s0) / G.cell));
  const ss = Array.from({ length: rows + 1 }, (_, i) => s0 + (s1 - s0) * i / rows);
  const ds = [...Array.from({ length: G.nd }, (_, j) => G.d0 + j * G.cell), -cleft.half, cleft.half].sort((a, b) => a - b);
  const middle = (s0 + s1) / 2, [fx, fz] = world(middle, 0);
  const tMid = Math.min(Math.max(middle / length, 0), 1);
  const floorMid = cleft.kind === 'furrow' ? stood(middle, 0) - cleft.deep : cleft.fa + (cleft.fb - cleft.fa) * tMid - (cleft.sag || 0) * 4 * tMid * (1 - tMid);
  const foot = [fx, floorMid, fz];
  // Which way the old ground faced, from the grid: the top is one smooth hillside, not facets.
  const facing = (s, d) => {
    const c = G.cell, hs = (stood(s + c, d) - stood(s - c, d)) / (2 * c), hd = (stood(s, d + c) - stood(s, d - c)) / (2 * c);
    const gx = hs * ux - hd * uz, gz = hs * uz + hd * ux, l = Math.hypot(gx, 1, gz);
    return [-gx / l, 1 / l, -gz / l];
  };
  const points = ss.map((s) => ds.map((d) => {
    const [x, z] = world(s, d), top = stood(s, d), under = Math.min(top, cleftGround(cleft, x, z, top) + CLEAR);
    return { x: x - foot[0], z: z - foot[2], top: top - foot[1], under: under - foot[1], thick: top - under, n: facing(s, d) };
  }));

  const pos = [], nor = [], kind = [];
  const corner = (p, y) => [p.x, y, p.z];
  const cross = (a, b, c) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    return n.map((c) => c / l);
  };
  // A flat face, turned to look the way `toward` says.
  const face = (a, b, c, toward, what) => {
    let n = cross(a, b, c);
    if (n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0) n = n.map((c) => -c);
    pos.push(...a, ...b, ...c);
    nor.push(...n, ...n, ...n);
    kind.push(what, what, what);
  };
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j + 1 < ds.length; j++) {
      const q = [points[i][j], points[i + 1][j], points[i + 1][j + 1], points[i][j + 1]];
      if (Math.max(...q.map((p) => p.thick)) < 0.05) continue;
      const top = q.map((p) => corner(p, p.top)), under = q.map((p) => corner(p, p.under));
      for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
        pos.push(...top[a], ...top[b], ...top[c]);
        nor.push(...q[a].n, ...q[b].n, ...q[c].n);
        kind.push(0, 0, 0);
      }
      face(under[0], under[1], under[2], [0, -1, 0], 1);
      face(under[0], under[2], under[3], [0, -1, 0], 1);
    }
  }
  // The two ends, where one slab parted from the next.
  for (const [i, way] of [[0, -1], [rows, 1]]) {
    for (let j = 0; j + 1 < ds.length; j++) {
      const a = points[i][j], b = points[i][j + 1];
      if (Math.max(a.thick, b.thick) < 0.05) continue;
      face(corner(a, a.under), corner(b, b.under), corner(b, b.top), [ux * way, 0, uz * way], 1);
      face(corner(a, a.under), corner(b, b.top), corner(a, a.top), [ux * way, 0, uz * way], 1);
    }
  }
  const m = mesh(gl, [
    { loc: 0, data: new Float32Array(pos), size: 3 },
    { loc: 1, data: new Float32Array(nor), size: 3 },
    { loc: 2, data: new Float32Array(kind), size: 1 },
  ]);
  const tall = Math.max(...points.flat().map((p) => p.top));
  return { mesh: m, foot, tall, triangles: pos.length / 9 };
}

export class SlabView {
  constructor(gl) {
    this.gl = gl;
    this.program = program(gl, 'slabs', VS, FS);
    this.rocks = new RockView(gl);
    this.casts = [];
    this.tick = 0;        // the game's tick now; whoever steps the game says
  }

  // A cast's rock, made from its plan. When a simulated rockfall (`sim`) is supplied, renders its
  // instanced rigid-body boulders and dust trails; otherwise builds legacy slab meshes.
  add(plan, tick = this.tick, sim = null) {
    const cast = sim
      ? { plan, tick, sim, slabs: [] }
      : { plan, tick, sim: null, slabs: plan.slabs.map((_, k) => build(this.gl, plan, k)) };
    this.casts.push(cast);
    return cast;
  }

  remove(cast) {
    const i = this.casts.indexOf(cast);
    if (i < 0) return;
    for (const s of cast.slabs) s.mesh.destroy();
    this.casts.splice(i, 1);
  }

  clear() {
    for (const cast of [...this.casts]) this.remove(cast);
  }

  draw(frame) {
    const sims = [];
    for (const cast of this.casts) {
      if (cast.sim) { sims.push(cast.sim); continue; }
      const [ox, oz] = cast.plan.out, { a, b } = cast.plan.cleft, length = cast.plan.length;
      const along = [(b[0] - a[0]) / length, 0, (b[1] - a[1]) / length];
      const axis = cast.plan.thrown?.alongOut ? [-oz, 0, ox] : along;
      cast.slabs.forEach((slab, k) => {
        const at = slabAt(cast.plan, k, this.tick - cast.tick);
        if (at.gone) return;
        this.program.use(frame, { uFoot: slab.foot, uMove: [ox * at.moved, at.drop, oz * at.moved], uWhole: at.whole, uAxis: axis, uTurn: at.turn || 0 });
        slab.mesh.draw();
      });
    }
    if (sims.length) this.rocks.draw(sims, frame);
  }

  drawGlow(frame) {
    this.rocks.drawGlow(frame);
  }
}
