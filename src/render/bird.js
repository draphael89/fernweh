// The traveller: a great pale bird built from lofted shapes and separate flight feathers.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL } from '../shaders/world.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { V, Q, lerp, smoothstep, clamp } from '../core/math.js';

const ROOT = 0.2;      // wing root, metres from the spine
const WRIST = 1.55;    // along the wing from the root
const SPAN = 2.75;

const IVORY = [0.80, 0.76, 0.69];
const CREAM = [0.86, 0.72, 0.50];
const SLATE = [0.055, 0.075, 0.13];
const GOLD = [0.85, 0.46, 0.08];
const MANTLE = [0.40, 0.44, 0.55];
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function builder() {
  const pos = [], nor = [], col = [], part = [];
  const vert = (p, n, c, a) => {
    pos.push(...p);
    nor.push(...n);
    col.push(...c);
    part.push(...a);
  };
  // A grid surface from f(u, v) -> {p, c, a}; normals are taken from the grid itself.
  const surface = (nu, nv, f) => {
    const g = [];
    for (let i = 0; i <= nu; i++) {
      g.push([]);
      for (let j = 0; j <= nv; j++) g[i].push(f(i / nu, j / nv));
    }
    const normal = (i, j) => {
      const a = g[Math.min(i + 1, nu)][j].p, b = g[Math.max(i - 1, 0)][j].p;
      const c = g[i][Math.min(j + 1, nv)].p, d = g[i][Math.max(j - 1, 0)].p;
      const n = V.cross(V.sub(c, d), V.sub(a, b));
      return V.len(n) < 1e-9 ? [0, 1, 0] : V.norm(n);
    };
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        for (const [x, y] of [[i, j], [i + 1, j], [i, j + 1], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) {
          vert(g[x][y].p, normal(x, y), g[x][y].c, g[x][y].a);
        }
      }
    }
  };
  return { pos, nor, col, part, surface };
}

function buildBird() {
  const b = builder();
  // Body, neck and head as one loft along the spine: [z, half width, half height, centre height].
  const spine = [
    [-2.02, 0.012, 0.012, 0.25], [-1.82, 0.045, 0.05, 0.27], [-1.66, 0.115, 0.125, 0.29], [-1.48, 0.15, 0.16, 0.29],
    [-1.28, 0.105, 0.115, 0.23], [-1.02, 0.115, 0.125, 0.14], [-0.74, 0.22, 0.23, 0.06], [-0.35, 0.33, 0.33, 0.0],
    [0.1, 0.34, 0.32, -0.01], [0.55, 0.27, 0.25, 0.0], [0.95, 0.16, 0.14, 0.02], [1.22, 0.075, 0.065, 0.03], [1.36, 0.01, 0.01, 0.03],
  ];
  b.surface(spine.length - 1, 14, (u, v) => {
    const s = spine[Math.round(u * (spine.length - 1))];
    const a = v * Math.PI * 2;
    const beak = s[0] < -1.7;
    const top = Math.sin(a);
    let c = mix3(CREAM, IVORY, smoothstep(-0.6, 0.5, top));
    // A soft grey mantle down the back.
    c = mix3(c, MANTLE, smoothstep(0.55, 0.98, top) * smoothstep(-0.9, -0.3, s[0]));
    if (s[0] > 0.9) c = mix3(c, MANTLE, smoothstep(0.9, 1.3, s[0]));
    if (s[0] < -1.35 && s[0] > -1.62 && top > 0.55) c = GOLD;
    if (beak) c = GOLD;
    return { p: [Math.cos(a) * s[1], s[3] + Math.sin(a) * s[2], s[0]], c, a: [0, 0, 0, 0] };
  });

  for (const side of [-1, 1]) {
    // The membrane of the wing: coverts and secondaries, with a scalloped trailing edge.
    const lead = (s) => (s < 0.62 ? lerp(-0.42, -0.74, smoothstep(0, 0.62, s)) : lerp(-0.74, -0.36, (s - 0.62) / 0.38));
    const chord = (s) => lerp(1.12, 0.66, smoothstep(0.25, 1, s)) + 0.07 * Math.sin(s * 3.14);
    b.surface(26, 6, (u, v) => {
      const x = u * (WRIST + 0.42);
      const s = x / (WRIST + 0.42);
      const scallop = 1 - 0.085 * v ** 5 * Math.abs(Math.sin(s * 34));
      const z = lead(s) + chord(s) * v * scallop;
      const camber = 0.11 * Math.sin(Math.min(v * 1.25, 1) * Math.PI) * (1 - s * 0.55) - v * v * 0.03;
      let c = mix3(IVORY, CREAM, smoothstep(0.35, 0.8, v));
      c = mix3(c, MANTLE, (1 - smoothstep(0.05, 0.42, s)) * smoothstep(0.1, 0.6, v) * 0.8);
      c = mix3(c, SLATE, smoothstep(0.76, 0.99, v) * (0.35 + s * 0.65));
      c = mix3(c, c.map((k) => k * 0.8), Math.abs(Math.sin(s * 34)) ** 8 * smoothstep(0.4, 0.8, v));
      return { p: [side * (ROOT + x), camber + 0.05, z], c, a: [side, x, 0, 1] };
    });
    // Primaries: long separate fingers fanning from the hand.
    const count = 8;
    for (let k = 0; k < count; k++) {
      const t = k / (count - 1);
      const baseX = WRIST + lerp(0.34, -0.05, t);
      const baseZ = lerp(-0.62, 0.02, t);
      const angle = lerp(0.1, 1.12, t ** 0.9);            // swept from straight out toward the tail
      const len = lerp(1.55, 0.9, t) + (k === 1 || k === 2 ? 0.16 : 0);
      b.surface(10, 2, (u, v) => {
        const w = (0.14 + 0.05 * t) * Math.sin(Math.min(u * 0.9 + 0.12, 1) * Math.PI) ** 0.6 * (1 - u ** 6);
        const across = (v - 0.5) * 2 * w;
        const bend = angle + u * u * 0.2;
        const x = baseX + Math.cos(bend) * u * len - Math.sin(bend) * across;
        const z = baseZ + Math.sin(bend) * u * len + Math.cos(bend) * across;
        const y = 0.045 + u * u * 0.09 - k * 0.006 + (v === 0.5 ? 0.012 : 0);
        let c = mix3(IVORY, SLATE, smoothstep(0.16, 0.52, u + t * 0.12));
        if (v === 0.5) c = mix3(c, CREAM, 0.35 * (1 - u));
        return { p: [side * (ROOT + x), y, z], c, a: [side, x, u * u, 1] };
      });
    }
  }
  // Tail fan, with two long streamers.
  for (let k = -4; k <= 4; k++) {
    const t = k / 4;
    const len = 1.02 - Math.abs(t) * 0.18;
    b.surface(7, 2, (u, v) => {
      const w = 0.09 * Math.sin(Math.min(u * 0.85 + 0.16, 1) * Math.PI) ** 0.5 * (1 - u ** 8);
      const a = t * 0.34;
      const across = (v - 0.5) * 2 * w;
      let c = mix3(IVORY, CREAM, u);
      c = mix3(c, SLATE, smoothstep(0.7, 0.95, u));
      return { p: [Math.sin(a) * (u * len) + Math.cos(a) * across + t * 0.07, 0.035 - Math.abs(t) * 0.02 - u * 0.02, 0.98 + Math.cos(a) * u * len - Math.sin(a) * across], c, a: [t, u, 0, 2] };
    });
  }
  for (const side of [-1, 1]) {
    b.surface(30, 1, (u, v) => {
      const w = 0.034 * Math.sin(Math.min(u * 0.8 + 0.2, 1) * Math.PI) ** 0.6 * (1 - u ** 5);
      return { p: [side * (0.1 + u * 0.34) + (v - 0.5) * 2 * w, 0.04, 1.5 + u * 3.3], c: mix3(IVORY, CREAM, smoothstep(0.1, 0.9, u)), a: [side, u, 0, 3] };
    });
  }
  return b;
}

const POSE_GLSL = `
uniform float uFlapPhase, uFlapAmp, uTuck, uLoad, uSpread;

vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

void pose(inout vec3 p, inout vec3 n, vec4 a) {
  int kind = int(a.w + 0.5);
  float beat = sin(uFlapPhase);
  if (kind == 1) {
    float side = a.x;
    vec3 q = vec3(abs(p.x) - ${ROOT}, p.y, p.z);
    vec3 m = vec3(n.x * side, n.y, n.z);
    float hand = smoothstep(${WRIST - 0.5}, ${WRIST + 0.35}, q.x);
    // Hand: folds back when diving, trails the arm through each beat, bends up under load.
    float bend = uFlapAmp * 0.62 * sin(uFlapPhase - 1.15) + uLoad * 0.12 + a.z * (0.09 + uLoad * 0.2) - uTuck * 0.05;
    vec3 w = vec3(${WRIST - 0.15}, 0.0, -0.3);
    vec3 h = q - w;
    float sweep = (uTuck * 1.22 + 0.05) * hand;
    h.xz = rot2(h.xz, sweep); m.xz = rot2(m.xz, sweep);
    h.xy = rot2(h.xy, bend * hand); m.xy = rot2(m.xy, bend * hand);
    h.y += sin(uTime * 11.0 + q.x * 5.0 + q.z * 3.0) * 0.012 * a.z * (0.3 + uTuck + uLoad);
    q = w + h;
    // Arm.
    float lift = 0.11 + uFlapAmp * (0.7 * beat + 0.06) + uLoad * 0.07 - uTuck * 0.16;
    float fold = uTuck * 0.52 - uFlapAmp * 0.12 * cos(uFlapPhase);
    q.xz = rot2(q.xz, fold); m.xz = rot2(m.xz, fold);
    q.x *= 1.0 - uTuck * 0.12;
    q.xy = rot2(q.xy, lift); m.xy = rot2(m.xy, lift);
    p = vec3(side * (q.x + ${ROOT}), q.y, q.z);
    n = vec3(m.x * side, m.y, m.z);
  } else if (kind == 2) {
    float u = a.y;
    p.x += a.x * u * (uSpread * 0.34 - uTuck * 0.2);
    p.y += u * u * (uFlapAmp * 0.12 * sin(uFlapPhase - 2.0));
  } else if (kind == 3) {
    float u = a.y;
    p.y += sin(uTime * 5.2 - u * 7.0 + a.x * 1.4) * 0.2 * u * u + u * u * uFlapAmp * 0.2 * sin(uFlapPhase - 2.6);
    p.x += sin(uTime * 3.7 - u * 5.0 + a.x * 2.0) * 0.13 * u * u;
  }
  p.y -= uFlapAmp * 0.13 * beat;
}
`;

const VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform vec3 uOffset;      // bird position relative to the camera
uniform mat3 uBasis;
uniform float uScale;
uniform float uTime;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec4 aPart;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out float vThin;
${POSE_GLSL}
void main() {
  vec3 p = aPos, n = aNormal;
  pose(p, n, aPart);
  vRel = uOffset + uBasis * p * uScale;
  vNormal = uBasis * n;
  vColor = aColor;
  vThin = step(0.5, aPart.w);
  gl_Position = project(vRel);
}`;

const FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${BIOME_GLSL}
${WORLD_GLSL}
uniform float uNight;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in float vThin;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  vec3 view = normalize(vRel);
  vec3 n = normalize(vNormal);
  if (dot(n, view) > 0.0) n = -n;
  vec3 wp = uCamPos + vRel;
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp);
  vec3 col = litSurface(vColor, n, wp.y, shadow, 1.0);
  vec3 sun = sunLight(wp.y) * shadow;
  // Light coming through the feathers.
  float behind = max(-dot(n, uSunDir), 0.0);
  col += vThin * vColor * vec3(1.1, 0.66, 0.36) * sun * behind * (0.07 + 0.16 * pow(max(dot(view, uSunDir), 0.0), 3.0));
  float rim = pow(1.0 - max(-dot(view, n), 0.0), 3.0);
  col += rim * (sun * pow(max(dot(view, uSunDir), 0.0), 2.0) * 0.05 + skyLight(vec3(0.0, 1.0, 0.0)) * 0.045) * (0.4 + vColor);
  col += vColor * vec3(0.020, 0.036, 0.064) * uNight * (1.0 + rim * 5.0);
  oColor = vec4(col, 1.0);
  oDist = -length(vRel);
}`;

export class Bird {
  constructor(gl) {
    this.program = program(gl, 'bird', VS, FS);
    const b = buildBird();
    this.mesh = mesh(gl, [
      { loc: 0, data: new Float32Array(b.pos), size: 3 },
      { loc: 1, data: new Float32Array(b.nor), size: 3 },
      { loc: 2, data: new Float32Array(b.col), size: 3 },
      { loc: 3, data: new Float32Array(b.part), size: 4 },
    ]);
    this.scale = 1.28;
  }

  draw(frame, view) {
    const { pose, bird, camera } = view;
    if (!pose || camera.mode === 'eyes' || view.hideBird) return;
    const q = pose.quat;
    const basis = [...Q.rotate(q, [1, 0, 0]), ...Q.rotate(q, [0, 1, 0]), ...Q.rotate(q, [0, 0, 1])];
    this.program.use(frame, {
      uOffset: V.sub(pose.pos, camera.pos), uBasis: basis, uScale: this.scale,
      uFlapPhase: pose.flapPhase, uFlapAmp: pose.flapAmp, uTuck: pose.tuck,
      uLoad: clamp(Math.abs(bird.roll) * 0.4 + Math.max(bird.pitch, 0) * 0.5),
      uSpread: clamp(0.25 + Math.abs(bird.roll) * 0.6 + smoothstep(55, 25, bird.speed)),
    });
    this.mesh.draw();
  }

  // Where a wingtip is in the world, following the same motion as the shader (near enough for trails).
  tip(pose, side) {
    const beat = Math.sin(pose.flapPhase);
    const lift = 0.11 + pose.flapAmp * (0.7 * beat + 0.06) - pose.tuck * 0.16;
    const sweep = pose.tuck * 1.5;
    const reach = ROOT + (WRIST - 0.15) * Math.cos(pose.tuck * 0.5) + (SPAN - WRIST + 0.3) * Math.cos(sweep);
    const local = [side * reach * Math.cos(lift), reach * Math.sin(lift) - pose.flapAmp * 0.13 * beat, -0.3 + (SPAN - WRIST) * Math.sin(sweep) + 0.25];
    return V.add(pose.pos, Q.rotate(pose.quat, V.scale(local, this.scale)));
  }
}
