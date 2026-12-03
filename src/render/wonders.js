// Draws the wonders: their stone and leaves, their falling water, faint shafts of light over the far ones
// that mark the ones not yet found, and the flocks that keep them company.
import { program, mesh } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { Q, V, boxVisible, clamp } from '../core/math.js';
import { gustAt, BREEZE } from '../world/gust.js';
import { createRng } from '../core/rng.js';
import { BUILDERS, buildRing, buildWhale } from './landmark-meshes.js';

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
uniform float uNight;
`;

const MOTION = `
uniform float uTime;
uniform float uWhale;
vec3 move(vec3 p, float material, float group) {
  if (uWhale > 0.5) {
    p.y += sin(p.z * 0.055 - uTime * 1.05) * smoothstep(-14.0, 56.0, p.z) * 6.5;
    if (group > 0.5 && abs(p.z) < 30.0) p.y += sin(uTime * 1.05 + 1.4) * abs(p.x) * 0.17;
  } else if (group > 1.5) {
    p.y += sin(uTime * 0.23 + group * 1.93) * 3.4;
  } else if (group > 0.5) {
    p.x += sin(uTime * 0.74 + p.x * 0.031 + p.y * 0.047) * 0.85;
    p.z += cos(uTime * 0.61 + p.z * 0.029 + p.y * 0.041) * 0.65;
  }
  return p;
}`;

const PROP_VS = `
${PROJECT_GLSL}
${MOTION}
uniform vec3 uOffset;
uniform mat3 uBasis;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec2 aInfo;
out vec3 vRel, vNormal, vColor, vLocal;
out float vMaterial;
void main() {
  vec3 p = move(aPos, aInfo.x, aInfo.y);
  vLocal = aPos;
  vRel = uOffset + uBasis * p;
  vNormal = uBasis * aNormal;
  vColor = aColor;
  vMaterial = aInfo.x;
  gl_Position = project(vRel);
}`;

const PROP_FS = `
${SHARED}
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;
uniform sampler2DArray uDetail;
uniform mat3 uBasis;
uniform float uTime, uGlow, uFrame, uWhale;
in vec3 vRel, vNormal, vColor, vLocal;
in float vMaterial;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
// The land's own broken rock, laid onto a shape from three sides: slope, height, tint.
vec4 stoneFaces(vec3 q, vec3 w, vec3 dx, vec3 dy, float size, out vec3 tilt) {
  float k = 1.0 / size;
  vec4 a = textureGrad(uDetail, vec3(q.zy * k, 0.0), dx.zy * k, dy.zy * k);
  vec4 b = textureGrad(uDetail, vec3(q.xy * k + 0.31, 0.0), dx.xy * k, dy.xy * k);
  vec4 c = textureGrad(uDetail, vec3(q.xz * k + 0.63, 0.0), dx.xz * k, dy.xz * k);
  tilt = vec3(0.0, (a.g - 0.5), (a.r - 0.5)) * w.x + vec3((b.r - 0.5), (b.g - 0.5), 0.0) * w.z + vec3((c.r - 0.5), 0.0, (c.g - 0.5)) * w.y;
  tilt *= 2.0;
  return a * w.x + b * w.z + c * w.y;
}
void main() {
  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 wp = uCamPos + vRel;
  vec3 n = normalize(vNormal);
  vec3 plain = n;
  vec3 dx = dFdx(vLocal), dy = dFdy(vLocal);
  int m = int(vMaterial + 0.5);
  vec3 albedo = vColor;
  if (m == 2) {
    float pulse = 0.82 + 0.18 * sin(uTime * 1.7 + vLocal.x * 0.3 + vLocal.z * 0.2);
    oColor = vec4(albedo * pulse * (1.7 + 7.0 * uNight) * uGlow + albedo * 0.2, 1.0);
    oDist = dist;
    return;
  }
  float ao = 1.0, leafy = 0.0;
  if (m == 1) {
    vec3 leaf = texture(uCloudDetail, vLocal / 21.0).rgb;
    vec3 fine = texture(uCloudDetail, vLocal / 6.3 + 0.37).rgb;
    float speck = leaf.g * 0.55 + fine.r * 0.45;
    if (dot(n, view) > 0.2) n = -n;
    float facing = abs(dot(n, view));
    if (dist < 2400.0 && facing < 0.6 && speck < 0.62 - facing * 0.62) discard;
    albedo *= 0.38 + speck * speck * 1.9;
    n = normalize(n + (fine - 0.42) * 1.25);
    leafy = 1.0;
    ao = 0.55 + 0.45 * smoothstep(0.2, 0.62, speck);
  } else {
    vec4 broad = texture(uCloudBody, vLocal / 133.0);
    vec3 grain = texture(uCloudDetail, vLocal / 19.0).rgb;
    float tooth = broad.g * 0.5 + grain.r * 0.5;
    albedo *= 0.55 + tooth * 0.98;
    n = normalize(n + (grain - 0.42) * (m == 4 ? 0.12 : 0.75) + (texture(uCloudDetail, vLocal / 4.7).rgb - 0.42) * (1.0 - smoothstep(120.0, 500.0, dist)) * 0.4);
    ao = 0.62 + 0.38 * smoothstep(0.15, 0.55, grain.g);
    if (m == 5) {
      float course = smoothstep(0.0, 0.09, abs(fract(vLocal.y / 2.7) - 0.5) - 0.41);
      albedo *= 1.0 - 0.32 * course * (1.0 - smoothstep(300.0, 1100.0, dist));
    } else if ((m == 0 || m == 3) && uWhale < 0.5) {
      // Rock for the stones; for the great tree the same broken faces drawn out into furrows.
      float bark = m == 3 ? 1.0 : 0.0;
      vec3 squeeze = vec3(1.0, 1.0 - 0.72 * bark, 1.0);
      vec3 own = transpose(uBasis) * plain;
      vec3 w = pow(abs(own), vec3(4.0));
      w /= w.x + w.y + w.z;
      vec3 q = vLocal * squeeze, qx = dx * squeeze, qy = dy * squeeze;
      vec3 tilt, small;
      vec4 big = stoneFaces(q, w, qx, qy, 37.0 - 18.0 * bark, tilt);
      vec4 fine = stoneFaces(q.yzx, w.yzx, qx.yzx, qy.yzx, 8.3 - 3.5 * bark, small);
      fine = mix(fine, vec4(0.5, 0.5, 0.48, 0.5), smoothstep(250.0, 700.0, dist));
      albedo *= 0.3 + 0.95 * big.z + 0.5 * fine.z;
      albedo *= mix(vec3(1.0), mix(vec3(0.88, 0.95, 1.07), vec3(1.2, 1.04, 0.82), smoothstep(0.3, 0.72, big.w)), 1.0 - 0.7 * bark);
      vec3 bumpW = uBasis * (tilt * 1.9 + small.zxy * 1.1 * (1.0 - smoothstep(250.0, 700.0, dist)));
      n = normalize(n - (bumpW - plain * dot(bumpW, plain)));
      // Turf and moss wherever a ledge will hold them.
      float held = smoothstep(0.55, 0.85, n.y + (fine.w - 0.5) * 0.5) * smoothstep(1.5, 7.0, wp.y);
      albedo = mix(albedo, mix(vec3(0.045, 0.095, 0.018), vec3(0.13, 0.19, 0.035), fine.w) * (0.6 + 0.8 * fine.z), held * (0.85 - 0.35 * bark));
      ao *= 0.6 + 0.8 * min(big.z, 0.6);
    }
  }
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp)
    * (uSunReach.w > 0.001 ? keyShadow(wp, plain * sign(dot(plain, uSunDir) + 0.2), 0.45, ign(gl_FragCoord.xy, uFrame) * TAU) : birdMark(wp));
  // Wet and dark where the sea washes it.
  albedo *= mix(1.0, 0.55, (1.0 - smoothstep(0.4, 4.5, wp.y)) * step(float(m == 1), 0.5));
  vec3 col = litSurface(albedo, n, wp.y, shadow, ao);
  col += albedo * vec3(0.7, 0.66, 0.45) * sunLight(wp.y) * max(uSunDir.y, 0.0) * (0.035 - 0.015 * n.y) * ao;
  vec3 sun = sunLight(wp.y) * shadow;
  col += leafy * albedo * vec3(1.6, 1.25, 0.45) * sun * pow(max(dot(view, uSunDir), 0.0), 3.0) * 0.2 * ao;
  if (m == 4) {
    vec3 r = reflect(view, n);
    col += albedo * (sun * pow(max(dot(r, uSunDir), 0.0), 22.0) * 1.6 + skyRadiance(normalize(vec3(r.x, max(r.y, 0.02), r.z))) * uSunE * 0.35 + vec3(0.22, 0.14, 0.05) * (0.3 + uNight) * uGlow);
  }
  col += albedo * vec3(0.012, 0.022, 0.044) * uNight;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

// What the shapes look like to the sun: leafy crowns keep their gaps, lamps throw nothing.
const PROP_DEPTH_FS = `
uniform sampler3D uCloudDetail;
in vec3 vLocal;
in float vMaterial;
void main() {
  int m = int(vMaterial + 0.5);
  if (m == 2) discard;
  if (m == 1) {
    vec3 leaf = texture(uCloudDetail, vLocal / 21.0).rgb;
    vec3 fine = texture(uCloudDetail, vLocal / 6.3 + 0.37).rgb;
    if (leaf.g * 0.55 + fine.r * 0.45 < 0.33) discard;
  }
}`;

const FALL_VS = `
${PROJECT_GLSL}
uniform vec3 uOffset;
uniform mat3 uBasis;
uniform float uTime;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aInfo;    // along, across, drop, group
out vec3 vRel;
out vec3 vInfo;
void main() {
  vec3 p = aPos;
  p.y += sin(uTime * 0.23 + aInfo.w * 1.93) * 3.4;
  p.x += sin(uTime * 0.9 + aInfo.x * 11.0) * aInfo.x * aInfo.x * 7.0;
  vRel = uOffset + uBasis * p;
  vInfo = aInfo.xyz;
  gl_Position = project(vRel);
}`;
const FALL_FS = `
${SHARED}
uniform sampler3D uCloudDetail;
uniform sampler2D uSceneDist;
uniform float uTime;
in vec3 vRel;
in vec3 vInfo;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r)) discard;
  float u = vInfo.x, v = vInfo.y;
  float run = u * vInfo.z / 130.0 - uTime * 0.55;
  float a = texture(uCloudDetail, vec3(v * 1.7, run, 0.31)).r;
  float b = texture(uCloudDetail, vec3(v * 4.3 + 0.4, run * 2.3, 0.77)).g;
  float body = smoothstep(0.18, 0.74, a * 0.65 + b * 0.5);
  float alpha = (0.34 + 0.66 * body) * (1.0 - pow(abs(v * 2.0 - 1.0), 2.2)) * (1.0 - smoothstep(0.42, 1.0, u)) * smoothstep(0.0, 0.025, u);
  vec3 view = normalize(vRel);
  vec3 col = vec3(0.86, 0.93, 1.0) * (sunLight(uCamPos.y + vRel.y) * (0.45 + 1.2 * pow(max(dot(view, uSunDir), 0.0), 5.0)) + skyLight(vec3(0.0, 1.0, 0.0)) * 1.15 + uMoonLight) / PI;
  col += vec3(0.05, 0.28, 0.36) * uNight * body;
  oColor = vec4(col * alpha, alpha);
}`;

const BEAM_VS = `
${PROJECT_GLSL}
uniform vec3 uBase;       // relative to the camera
uniform float uRise, uWidth;
out vec3 vRel;
out vec2 vUv;
void main() {
  const vec2 c[6] = vec2[6](vec2(-1.0, 0.0), vec2(1.0, 0.0), vec2(-1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0));
  vec2 q = c[gl_VertexID];
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), uBase));
  vRel = uBase + vec3(0.0, q.y * uRise, 0.0) + side * q.x * uWidth * (1.0 + q.y * 1.4);
  vUv = q;
  gl_Position = project(vRel);
}`;
const BEAM_FS = `
${COMMON}
uniform sampler2D uSceneDist;
uniform vec3 uColor;
uniform float uStrength, uTime;
in vec3 vRel;
in vec2 vUv;
out vec4 oColor;
void main() {
  if (length(vRel) > abs(texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r) + 60.0) discard;
  float across = exp(-vUv.x * vUv.x * 7.0) + exp(-vUv.x * vUv.x * 70.0) * 0.8;
  float up = pow(1.0 - vUv.y, 1.7) * smoothstep(0.0, 0.05, vUv.y);
  float shimmer = 0.78 + 0.22 * gnoise(vec2(vUv.x * 2.0, vUv.y * 9.0 - uTime * 0.45));
  oColor = vec4(uColor * across * up * shimmer * uStrength, 0.0);
}`;

const FLOCK_VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uTime;
layout(location = 0) in vec3 aPos;     // x: span, y: 0, z: along
layout(location = 1) in vec4 aPlace;   // position, heading
layout(location = 2) in vec2 aBeat;    // phase, size
out vec3 vRel;
void main() {
  float beat = sin(uTime * (8.0 + aBeat.x) + aBeat.x * 7.0) * (0.55 + 0.45 * sin(uTime * 0.7 + aBeat.x * 3.0));
  vec3 p = aPos;
  p.y += abs(p.x) * beat * 0.62;
  p *= aBeat.y;
  float c = cos(aPlace.w), s = sin(aPlace.w);
  vec3 q = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  vRel = aPlace.xyz - uCamPos + q;
  gl_Position = project(vRel);
}`;
const FLOCK_FS = `
${SHARED}
in vec3 vRel;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  vec3 view = normalize(vRel);
  vec3 col = vec3(0.72, 0.70, 0.68) * (sunLight(uCamPos.y + vRel.y) * (0.35 + 0.5 * max(uSunDir.y, 0.0)) + skyLight(vec3(0.0, 1.0, 0.0)) * 0.8 + uMoonLight) / PI;
  oColor = vec4(col, 1.0);
  oDist = length(vRel);
}`;

const BEACON = { arch: [1.0, 0.8, 0.5], tree: [0.8, 1.0, 0.55], isles: [0.5, 0.9, 1.0], spire: [1.0, 0.68, 0.32] };
const FLOCKS = 5, EACH = 34;

export class WonderView {
  constructor(gl, wonders, land, seed) {
    Object.assign(this, { gl, wonders, land });
    this.programs = {
      prop: program(gl, 'prop', PROP_VS, PROP_FS),
      cast: program(gl, 'prop-shadow', PROP_VS, PROP_DEPTH_FS),
      fall: program(gl, 'falls', FALL_VS, FALL_FS),
      beam: program(gl, 'beacon', BEAM_VS, BEAM_FS),
      flock: program(gl, 'flock', FLOCK_VS, FLOCK_FS),
    };
    this.built = new Map();
    this.ring = this.upload(buildRing().geo);
    this.whale = this.upload(buildWhale(seed));
    this.empty = gl.createVertexArray();
    this.rng = createRng(seed ^ 0x2545f491);
    this.initFlocks();
  }

  upload(geo) {
    return mesh(this.gl, [
      { loc: 0, data: geo.position, size: 3 },
      { loc: 1, data: geo.normal, size: 3 },
      { loc: 2, data: geo.colour, size: 3 },
      { loc: 3, data: geo.info, size: 2 },
    ], geo.index);
  }

  fallsMesh(falls) {
    const pos = [], info = [];
    for (const f of falls) {
      const side = [-f.out[2], 0, f.out[0]];
      const N = 40;
      const at = (i, v) => {
        const u = i / N;
        const w = f.width * (0.5 + u * 1.9);
        const p = V.add(V.mad(f.from, f.out, Math.sqrt(u) * 26 + u * 12), [0, -(u * u * 0.4 + u * 0.6) * f.drop, 0]);
        return V.mad(p, side, (v - 0.5) * w);
      };
      // Two crossed sheets so the water has some body from every side.
      for (const turn of [0, 1]) {
        for (let i = 0; i < N; i++) {
          for (const [a, b] of [[i, 0], [i + 1, 0], [i, 1], [i, 1], [i + 1, 0], [i + 1, 1]]) {
            let p = at(a, b);
            if (turn) {
              const c = at(a, 0.5);
              const off = (b - 0.5) * f.width * (0.35 + (a / N) * 1.2);
              p = V.mad(c, f.out, off);
            }
            pos.push(...p);
            info.push(a / N, b, f.drop, f.group);
          }
        }
      }
    }
    return mesh(this.gl, [{ loc: 0, data: new Float32Array(pos), size: 3 }, { loc: 1, data: new Float32Array(info), size: 4 }]);
  }

  // Builds shapes as wonders come within sight, one per frame, and frees the distant ones.
  stream(cam, all = false) {
    for (const w of this.wonders.list) {
      const d = Math.hypot(cam[0] - w.pos[0], cam[2] - w.pos[2]);
      const have = this.built.get(w.id);
      if (!have && d < 17000) {
        const shape = BUILDERS[w.kind](createRng(w.seed), w.biome);
        w.solids = shape.solids;
        this.built.set(w.id, { solid: this.upload(shape.geo), falls: shape.falls.length ? this.fallsMesh(shape.falls) : null, w });
        if (!all) return;
      } else if (have && d > 25000) {
        have.solid.destroy();
        have.falls?.destroy();
        this.built.delete(w.id);
      }
    }
  }

  basis(yaw, pitch = 0) {
    const q = Q.mul(Q.axis([0, 1, 0], yaw), Q.axis([1, 0, 0], pitch));
    return [...Q.rotate(q, [1, 0, 0]), ...Q.rotate(q, [0, 1, 0]), ...Q.rotate(q, [0, 0, 1])];
  }

  makeReady(frame, view) {
    this.stream(view.camera.pos, view.immediate);
  }

  // The arch, the great tree, the isles and the old singer all throw shadows.
  drawShadow(frame, view, planes) {
    const cam = view.camera.pos;
    const p = this.programs.cast;
    for (const { solid, w } of this.built.values()) {
      const o = V.sub(w.pos, cam);
      if (Math.hypot(o[0], o[2]) > 1100 || !boxVisible(planes, o[0] - 420, o[1] - 480, o[2] - 420, o[0] + 420, o[1] + 420, o[2] + 420)) continue;
      p.use(frame, { uOffset: o, uBasis: this.basis(w.yaw), uWhale: 0 });
      solid.draw();
    }
    const wh = this.wonders.whale;
    const o = V.sub(wh.pos, cam);
    if (Math.hypot(o[0], o[2]) < 900 && boxVisible(planes, o[0] - 70, o[1] - 40, o[2] - 70, o[0] + 70, o[1] + 40, o[2] + 70)) {
      p.use(frame, { uOffset: o, uBasis: this.basis(-wh.yaw, wh.pitch), uWhale: 1 });
      this.whale.draw();
    }
  }

  // The whale's shape runs head to tail along +z, so it faces -z like the bird.
  draw(frame, view, planes) {
    const cam = view.camera.pos;
    const p = this.programs.prop;
    for (const { solid, w } of this.built.values()) {
      const o = V.sub(w.pos, cam);
      if (!boxVisible(planes, o[0] - 420, o[1] - 480, o[2] - 420, o[0] + 420, o[1] + 420, o[2] + 420)) continue;
      p.use(frame, { uOffset: o, uBasis: this.basis(w.yaw), uWhale: 0, uGlow: 1 });
      solid.draw();
    }
    for (const g of this.wonders.gates) {
      const o = V.sub(g.pos, cam);
      if (Math.hypot(...o) > 9000 || !boxVisible(planes, o[0] - 20, o[1] - 20, o[2] - 20, o[0] + 20, o[1] + 20, o[2] + 20)) continue;
      const yaw = Math.atan2(g.normal[0], g.normal[2]), pitch = -Math.asin(clamp(g.normal[1], -1, 1));
      p.use(frame, { uOffset: o, uBasis: this.basis(yaw, pitch), uWhale: 0, uGlow: 0.55 + g.flare * 4 });
      this.ring.draw();
    }
    const wh = this.wonders.whale;
    const o = V.sub(wh.pos, cam);
    if (Math.hypot(...o) < 22000 && boxVisible(planes, o[0] - 70, o[1] - 40, o[2] - 70, o[0] + 70, o[1] + 40, o[2] + 70)) {
      p.use(frame, { uOffset: o, uBasis: this.basis(-wh.yaw, wh.pitch), uWhale: 1, uGlow: 0.8 });
      this.whale.draw();
    }
    this.programs.flock.use(frame);
    this.flockMesh.update(1, this.place);
    this.flockMesh.draw(FLOCKS * EACH);
  }

  drawVeil(frame, view, distTex) {
    const { gl, programs } = this;
    const cam = view.camera.pos;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const { falls, w } of this.built.values()) {
      if (!falls) continue;
      programs.fall.use(frame, { uSceneDist: distTex, uOffset: V.sub(w.pos, cam), uBasis: this.basis(w.yaw) });
      falls.draw();
    }
    gl.bindVertexArray(this.empty);
    for (const w of this.wonders.list) {
      const o = V.sub([w.pos[0], w.pos[1] + (w.kind === 'tree' ? 250 : w.kind === 'spire' ? 160 : w.kind === 'arch' ? 130 : 60), w.pos[2]], cam);
      const d = Math.hypot(o[0], o[2]);
      // Near enough for the wheeling birds to be seen, the old shaft of light only read as a
      // scratch on the sky; it now stands only for what is too far off for them.
      if (d > 34000 || d < 5000) continue;
      const far = clamp((d - 5000) / 2500);
      const strength = far * (w.found ? 0.04 : 0.24) * (1 + view.sky.night * 0.15) / (view.sky.exposure * 0.9 + 0.1) * 0.5;
      programs.beam.use(frame, { uSceneDist: distTex, uBase: o, uRise: 1500, uWidth: Math.max(4, d * 0.0034), uColor: BEACON[w.kind], uStrength: strength });
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  initFlocks() {
    const shape = [
      // two swept wings and a sliver of body
      [0, 0, -0.35], [1.1, 0, 0.28], [0, 0, 0.12],
      [0, 0, -0.35], [0, 0, 0.12], [-1.1, 0, 0.28],
      [-0.09, 0, -0.1], [0.09, 0, -0.1], [0, 0, 0.55],
    ].flat();
    this.place = new Float32Array(FLOCKS * EACH * 4);
    const beat = new Float32Array(FLOCKS * EACH * 2);
    const { rng } = this;
    this.flocks = Array.from({ length: FLOCKS }, (_, f) => ({
      anchor: null, heading: rng() * 6.28, joined: 0, rest: 0, turn: rng.range(0.05, 0.13) * rng.sign(),
      members: Array.from({ length: EACH }, (_, i) => {
        beat.set([rng.range(0, 4), rng.range(0.75, 1.25)], (f * EACH + i) * 2);
        const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
        return { off: [side * rank * 2.3 + rng.range(-3, 3), rng.range(-3.5, 3.5), rank * 2.6 + rng.range(-3, 3)], pos: null, wobble: rng() * 100, lag: rng.range(0.8, 2.4) };
      }),
    }));
    this.flockMesh = mesh(this.gl, [
      { loc: 0, data: new Float32Array(shape), size: 3 },
      { loc: 1, data: this.place, size: 4, divisor: 1, dynamic: true },
      { loc: 2, data: beat, size: 2, divisor: 1 },
    ]);
  }

  // Flocks wheel over the water and sometimes fall in beside you.
  updateFlocks(dt, bird, time) {
    const { rng, land } = this;
    this.flocks.forEach((f, k) => {
      if (!f.anchor || Math.hypot(f.anchor[0] - bird.pos[0], f.anchor[2] - bird.pos[2]) > 2600) {
        const a = bird.yaw + rng.range(-1.1, 1.1) + (f.anchor ? 0 : k * 0.5 - 1);
        const d = f.anchor ? rng.range(900, 1700) : 220 + k * 330;
        const x = bird.pos[0] + Math.sin(a) * d, z = bird.pos[2] - Math.cos(a) * d;
        f.anchor = [x, land.surfaceAt(x, z) + rng.range(25, 130), z];
        f.members.forEach((m) => { m.pos = null; });
        f.joined = 0;
      }
      f.rest = Math.max(0, f.rest - dt);
      const gap = V.dist(f.anchor, bird.pos);
      if (!f.joined && !f.rest && gap < 150 && bird.speed < 85) f.joined = 26;
      if (f.joined) {
        f.joined = Math.max(0, f.joined - dt);
        if (bird.speed > 105 || gap > 420) f.joined = 0;
        if (!f.joined) f.rest = 45;
        const side = k % 2 ? 1 : -1;
        const fx = Math.sin(bird.yaw), fz = -Math.cos(bird.yaw);
        const want = [bird.pos[0] + fx * 26 - fz * side * 22, bird.pos[1] + 5, bird.pos[2] + fz * 26 + fx * side * 22];
        f.anchor = V.lerp(f.anchor, want, 1 - Math.exp(-dt * 1.7));
        f.anchor[0] += fx * bird.speed * dt * 0.55;
        f.anchor[2] += fz * bird.speed * dt * 0.55;
        f.heading += Math.atan2(Math.sin(bird.yaw - f.heading), Math.cos(bird.yaw - f.heading)) * (1 - Math.exp(-dt * 2));
      } else {
        f.heading += f.turn * dt;
        f.anchor[0] += Math.sin(f.heading) * 11 * dt;
        f.anchor[2] -= Math.cos(f.heading) * 11 * dt;
        const floor = land.surfaceAt(f.anchor[0], f.anchor[2]) + 28;
        if (f.anchor[1] < floor) f.anchor[1] += (floor - f.anchor[1]) * dt;
      }
      const c = Math.cos(f.heading), s = Math.sin(f.heading);
      const spread = f.joined ? 1 : 1.7;
      // How much the land under the flock throws the wind upward.
      const here = f.anchor;
      const rise = clamp((land.surfaceAt(here[0] + BREEZE[0] * 60, here[2] + BREEZE[1] * 60) - land.surfaceAt(here[0] - BREEZE[0] * 60, here[2] - BREEZE[1] * 60)) / 90);
      f.members.forEach((m, i) => {
        const w = m.wobble + time;
        const ox = (m.off[0] + Math.sin(w * 0.83) * 2.4) * spread, oz = (m.off[2] + Math.cos(w * 0.61) * 2.4) * spread;
        const x = f.anchor[0] + ox * c - oz * s, z = f.anchor[2] + ox * s + oz * c;
        // Each bird is lifted as the front reaches it, so a gust is seen crossing the flock.
        const want = [x, f.anchor[1] + m.off[1] + Math.sin(w * 1.27) * 1.6 + gustAt(x, z, time) * (5 + rise * 26), z];
        m.pos = m.pos ? V.lerp(m.pos, want, 1 - Math.exp(-dt * (f.joined ? m.lag * 3 : m.lag))) : want;
        this.place.set([m.pos[0], m.pos[1], m.pos[2], f.heading], (k * EACH + i) * 4);
      });
    });
  }

  veil() {
    return { draw: (frame, view, dist) => this.drawVeil(frame, view, dist) };
  }
}
