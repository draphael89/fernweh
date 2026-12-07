// Instanced jagged-boulder and velocity-aligned dust-streak renderer for simulated rockfall
// (src/world/rockfall.js). Draws all falling boulders across active casts in one instanced draw
// call with crisp flat-faceted faces, Fernweh's native litSurface() rock shading, dark undersides,
// and tapered motion trails behind airborne rocks so rising vs falling is unmistakable in stills.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';

const MAX_ROCKS = 512;

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
`;

// Build a deterministically jagged faceted polyhedron (subdivided icosahedron, flat-shaded).
function buildBoulderMesh() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawV = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map((v) => { const l = Math.hypot(...v); return v.map((c) => c / l); });
  let faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const midCache = new Map();
  const mid = (a, b) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (midCache.has(key)) return midCache.get(key);
    const p = rawV[a], q = rawV[b];
    const v = [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
    const l = Math.hypot(...v) || 1;
    const idx = rawV.length;
    rawV.push([v[0] / l, v[1] / l, v[2] / l]);
    midCache.set(key, idx);
    return idx;
  };
  const next = [];
  for (const [a, b, c] of faces) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  faces = next;

  const verts = rawV.map(([x, y, z]) => {
    const j = 0.80 + 0.30 * Math.abs(Math.sin(x * 7.3 + y * 13.1 + z * 5.7)) + 0.14 * Math.cos(x * 19.3 - z * 11.7);
    return [x * j, y * j, z * j];
  });

  // Unindex so every triangle carries a crisp outward-facing flat rock normal.
  const pos = new Float32Array(faces.length * 9);
  const nrm = new Float32Array(faces.length * 9);
  for (let f = 0; f < faces.length; f++) {
    const [ia, ib, ic] = faces[f];
    const a = verts[ia];
    let b = verts[ib], c = verts[ic];
    let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    let vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * (a[0] + b[0] + c[0]) + ny * (a[1] + b[1] + c[1]) + nz * (a[2] + b[2] + c[2]) < 0) {
      [b, c] = [c, b];
      nx = -nx; ny = -ny; nz = -nz;
    }
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const base = f * 3;
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c;
      pos.set(p, (base + k) * 3);
      nrm.set([nx, ny, nz], (base + k) * 3);
    }
  }
  return { pos, nrm };
}

const ROCK_VS = `
${SHARED}
${PROJECT_GLSL}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec4 aPosScale;   // world x, y, z, fade
layout(location = 3) in vec4 aRot;        // unit quaternion
layout(location = 4) in vec4 aAspect;     // rx, ry, rz, shade
out vec3 vRel, vNorm, vLocal;
out float vShade, vFade, vGround;

vec3 qrot(vec4 q, vec3 v) {
  vec3 t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

void main() {
  vec3 scaled = aPos * aAspect.xyz;
  vec3 wp = aPosScale.xyz + qrot(aRot, scaled);
  vec3 wn = normalize(qrot(aRot, aNorm / max(aAspect.xyz, vec3(0.1))));
  vRel = wp - uCamPos;
  vNorm = wn;
  vLocal = aPos;
  vShade = aAspect.w;
  vFade = aPosScale.w;
  vGround = terrainAt(wp.xz, finestLod(wp.xz)).x;
  gl_Position = project(vRel);
}
`;

const ROCK_FS = `
${SHARED}
in vec3 vRel, vNorm, vLocal;
in float vShade, vFade, vGround;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

void main() {
  if (vFade <= 0.02) discard;
  float dist = length(vRel);
  vec3 wp = uCamPos + vRel;
  vec3 n = normalize(vNorm);

  // Fresh fractured mountain bedrock: warm buff and slate beds with paler split ridges and deep undersides.
  float strata = sin(vLocal.y * 13.0 + vShade * 19.0) * 0.5 + 0.5;
  float edge = clamp(length(vLocal) - 0.85, 0.0, 0.45);
  vec3 stoneA = vec3(0.42, 0.33, 0.24);
  vec3 stoneB = vec3(0.25, 0.20, 0.16);
  vec3 albedo = mix(stoneA, stoneB, strata * 0.65 + vShade * 0.35);
  albedo *= 0.90 + 0.42 * edge;

  float ao = mix(0.45, 0.92, smoothstep(-0.65, 0.45, n.y));
  float shadow = horizonLight(wp.y, max(vGround, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp);
  vec3 col = litSurface(albedo, n, wp.y, shadow, ao);
  col += albedo * vec3(0.76, 0.68, 0.46) * sunLight(wp.y) * max(uSunDir.y, 0.0) * (0.02 + 0.03 * (1.0 - n.y)) * ao * (1.0 - 0.6 * shadow);
  oColor = vec4(col, 1.0);
  oDist = dist;
}
`;

// Velocity-aligned tapered dust streaks behind flying boulders so motion direction reads in stills.
const TRAIL_VS = `
${SHARED}
${PROJECT_GLSL}
layout(location = 0) in vec2 aQuad;       // x: 0 (head) .. 1 (tail), y: -1 .. 1 across width
layout(location = 1) in vec4 aHead;       // head world x, y, z, width
layout(location = 2) in vec4 aTail;       // tail world x, y, z, alpha
out vec2 vUv;
out float vAlpha, vY;

void main() {
  vec3 wp0 = mix(aHead.xyz, aTail.xyz, aQuad.x);
  vec3 dir = normalize(aTail.xyz - aHead.xyz + vec3(0.0, 1e-4, 0.0));
  vec3 toCam = normalize(uCamPos - wp0);
  vec3 side = normalize(cross(dir, toCam) + vec3(1e-4, 0.0, 0.0));
  float width = aHead.w * mix(0.65, 1.65, aQuad.x);
  vec3 wp = wp0 + side * (aQuad.y * width);
  vUv = aQuad;
  vAlpha = aTail.w;
  vY = wp.y;
  gl_Position = project(wp - uCamPos);
}
`;

const TRAIL_FS = `
${SHARED}
in vec2 vUv;
in float vAlpha, vY;
layout(location = 0) out vec4 oColor;

void main() {
  float across = 1.0 - abs(vUv.y);
  float along = smoothstep(0.0, 0.16, vUv.x) * (1.0 - smoothstep(0.22, 1.0, vUv.x));
  float puffs = 0.72 + 0.28 * sin(vUv.x * 19.0 + vUv.y * 5.0);
  float a = across * across * along * puffs * vAlpha;
  if (a <= 0.01) discard;
  vec3 dust = vec3(0.54, 0.47, 0.39);
  vec3 col = dust * (sunLight(vY) * max(uSunDir.y, 0.15) * 0.72 + vec3(0.32, 0.35, 0.40) * 0.45);
  oColor = vec4(col, a);
}
`;

export class RockView {
  constructor(gl) {
    this.gl = gl;
    this.rockProg = program(gl, 'rockfall', ROCK_VS, ROCK_FS);
    this.trailProg = program(gl, 'rockfall-trail', TRAIL_VS, TRAIL_FS);

    const geo = buildBoulderMesh();
    this.posScale = new Float32Array(MAX_ROCKS * 4);
    this.rot = new Float32Array(MAX_ROCKS * 4);
    this.aspect = new Float32Array(MAX_ROCKS * 4);
    this.rockMesh = mesh(gl, [
      { loc: 0, data: geo.pos, size: 3 },
      { loc: 1, data: geo.nrm, size: 3 },
      { loc: 2, data: this.posScale, size: 4, divisor: 1, dynamic: true },
      { loc: 3, data: this.rot, size: 4, divisor: 1, dynamic: true },
      { loc: 4, data: this.aspect, size: 4, divisor: 1, dynamic: true },
    ]);

    this.headBuf = new Float32Array(MAX_ROCKS * 4);
    this.tailBuf = new Float32Array(MAX_ROCKS * 4);
    const quad = new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]);
    this.trailMesh = mesh(gl, [
      { loc: 0, data: quad, size: 2 },
      { loc: 1, data: this.headBuf, size: 4, divisor: 1, dynamic: true },
      { loc: 2, data: this.tailBuf, size: 4, divisor: 1, dynamic: true },
    ], new Uint32Array([0, 1, 2, 0, 2, 3]));

    this.trailCount = 0;
  }

  // Gather instance buffers once per frame and draw opaque boulders into the scene MRT.
  draw(sims, frame) {
    this.trailCount = 0;
    if (!sims.length) return;
    const { gl } = this;
    let rockCount = 0, trailCount = 0;

    for (let s = 0; s < sims.length; s++) {
      const sim = sims[s];
      const bodies = sim.bodies;
      const lands = sim.plan.rockfall?.landsTick || 600;
      const tailFade = Math.min(1, Math.max(0, (lands - sim.elapsed) / 48));
      for (let i = 0; i < bodies.length && rockCount < MAX_ROCKS; i++) {
        const b = bodies[i];
        if (!b.active) continue;
        const fade = b.asleep ? tailFade : 1;
        if (fade <= 0.02) continue;
        const k = rockCount * 4;
        this.posScale[k] = b.x; this.posScale[k + 1] = b.y; this.posScale[k + 2] = b.z; this.posScale[k + 3] = fade;
        this.rot[k] = b.qx; this.rot[k + 1] = b.qy; this.rot[k + 2] = b.qz; this.rot[k + 3] = b.qw;
        this.aspect[k] = b.rx; this.aspect[k + 1] = b.ry; this.aspect[k + 2] = b.rz; this.aspect[k + 3] = b.shade;
        rockCount++;

        const spd = Math.hypot(b.vx, b.vy, b.vz);
        if (!b.asleep && spd > 14 && trailCount < MAX_ROCKS) {
          const tk = trailCount * 4;
          const trailLen = Math.min(spd * 0.55, Math.max(28, b.radius * 4.2));
          const inv = 1 / spd;
          this.headBuf[tk] = b.x; this.headBuf[tk + 1] = b.y; this.headBuf[tk + 2] = b.z;
          this.headBuf[tk + 3] = b.radius * 0.62;
          this.tailBuf[tk] = b.x - b.vx * inv * trailLen;
          this.tailBuf[tk + 1] = b.y - b.vy * inv * trailLen;
          this.tailBuf[tk + 2] = b.z - b.vz * inv * trailLen;
          this.tailBuf[tk + 3] = Math.min(0.48, (spd - 14) / 85 * 0.45) * fade;
          trailCount++;
        }
      }
    }

    this.trailCount = trailCount;
    if (!rockCount) return;
    this.rockMesh.update(2, this.posScale.subarray(0, rockCount * 4));
    this.rockMesh.update(3, this.rot.subarray(0, rockCount * 4));
    this.rockMesh.update(4, this.aspect.subarray(0, rockCount * 4));

    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    this.rockProg.use(frame);
    this.rockMesh.draw(rockCount);
  }

  // Draw blended motion-aligned dust streaks into color attachment 0 only (preserving oDist).
  drawGlow(frame) {
    if (!this.trailCount) return;
    const { gl } = this;
    this.trailMesh.update(1, this.headBuf.subarray(0, this.trailCount * 4));
    this.trailMesh.update(2, this.tailBuf.subarray(0, this.trailCount * 4));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    this.trailProg.use(frame);
    this.trailMesh.draw(this.trailCount);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  }
}
