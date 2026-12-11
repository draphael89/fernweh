// The great dragon: built, rigged and animated in Blender (tools/blender/dragon.py), posed from
// its clips (dragon-pose.js) and lit as scaled hide, horn and sails the sun shines through.
//
// A solid for renderer.solids. It draws view.dragon (the state dragon-pose.js describes), or the
// state set on it with dragon.state = {...}; with neither it draws nothing.
//   const dragon = await Dragon.load(gl); renderer.solids.push(dragon);
//   dragon.mouth(state) -> { pos, dir } in the world, for fire; dragon.hurtboxes(state) -> capsules.
import { program } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL } from '../shaders/world.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { HeroMesh, SKIN_GLSL, fetchHero } from './hero-mesh.js';
import { makeDragon, poseDragon, dragonMouth, dragonHurtboxes } from './dragon-pose.js';
import { V, clamp } from '../core/math.js';

const URL_HERO = new URL('../../assets/dragon.hero', import.meta.url).href;

const VS = `
${PROJECT_GLSL}
${SKIN_GLSL}
uniform vec3 uOffset;         // the dragon relative to the camera
uniform mat3 uBody;           // its own axes (and size) in the world's
uniform vec2 uAir;            // right, left: how hard the air fills each sail (below zero: from above)
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out float vAo;
out vec2 vUV;                 // the two free bytes: on a sail, out from the palm and across the panel
out vec3 vRest;
out vec3 vRestN;
out float vRough;
flat out int vKind;
void main() {
  int kind = int(aExtra.x * 255.0 + 0.5);
  vec3 p = aPos;
  vec3 nrm = aNormal;
  if (kind == 1) {
    // A sail bellies between its fingers; the roughness byte is how far this point may go.
    float air = uAir[aPos.x > 0.0 ? 0 : 1];
    p += aNormal * (air * aExtra.y * 1.9);
  }
  mat4 skin = skinMatrix();
  vRel = uOffset + uBody * (skin * vec4(p, 1.0)).xyz;
  vNormal = uBody * (mat3(skin) * nrm);
  vColor = aColor.rgb;
  vAo = aColor.a;
  vUV = aExtra.zw;
  vRest = aPos;
  vRestN = aNormal;
  vRough = aExtra.y;
  vKind = kind;
  gl_Position = project(vRel);
}`;

const SHADOW_FS = `void main() {}`;

const FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${BIOME_GLSL}
${WORLD_GLSL}
uniform float uNight;
uniform float uFrame;
uniform float uFire;          // the furnace: throat and mouth lit from inside
uniform float uHurt;          // a blow just landed
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in float vAo;
in vec2 vUV;
in vec3 vRest;
in vec3 vRestN;
in float vRough;
flat in int vKind;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

// Scales overlapping tailward in cells of q (across, along): x darkens their free edges, y varies
// their tone, z is how far toward the free edge this point lies (for tilting the light).
vec3 scales(vec2 q) {
  float column = floor(q.x);
  q.y += fract(column * 0.5);
  vec2 f = vec2(fract(q.x) * 2.0 - 1.0, fract(q.y));
  float edge = f.y - (1.0 - 0.55 * f.x * f.x);
  float w = max(fwidth(q.y), 0.02);
  float line = smoothstep(-0.34, -0.02, edge) * (1.0 - smoothstep(0.0, 0.05 + w, edge));
  float fade = 1.0 - smoothstep(0.20, 0.60, w);
  float tone = hash12(ivec2(int(column), int(floor(q.y))), 11u) - 0.5;
  return vec3(line, tone, clamp(edge + 1.0, 0.0, 1.0)) * fade;
}

void main() {
  vec3 view = normalize(vRel);
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 albedo = vColor;
  float ao = vAo;
  float rough = vRough;
  vec3 glow = vec3(0.0);
  if (vKind == 0) {
    // Three flat views of the same lattice, joined by which way the skin faces at rest.
    vec3 an = abs(normalize(vRestN));
    an = an * an * an;
    an /= an.x + an.y + an.z;
    float size = mix(0.50, 0.22, smoothstep(-13.0, -19.0, vRest.z));
    vec3 s = scales(vRest.xz / vec2(size * 0.72, size)) * an.y
           + scales(vRest.yz / vec2(size * 0.72, size)) * an.x
           + scales(vRest.xy / vec2(size * 0.72, size)) * an.z;
    albedo *= 1.0 - 0.42 * s.x + 0.30 * s.y;
    rough = clamp(rough + 0.10 * s.x - 0.06 * s.z, 0.12, 0.95);
    ao *= 1.0 - 0.25 * s.x;
  } else if (vKind == 2 || vKind == 5) {
    rough = vRough;
  }

  vec3 wp = uCamPos + vRel;
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float near = mix(0.22, 1.0, keyShadow(wp, n, 0.35, ign(gl_FragCoord.xy, uFrame) * TAU));
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp) * near;
  albedo *= mix(1.0, 0.82, uWet);
  float day = step(-0.04, uSunDir.y);
  vec3 sun = sunLight(wp.y) * mix(1.0, shadow, day) * day;
  float ndl = dot(n, uSunDir);
  float toSun = max(dot(view, uSunDir), 0.0);
  vec3 col;
  if (vKind == 1) {
    // A sail: thin skin, lit from the front and glowing where the sun stands behind it.
    float belly = vRough;
    col = litPBR(albedo, n, view, wp.y, shadow, ao, 0.62, 0.0);
    float vein = abs(fract(vUV.y * 7.0 + 0.35 * sin(vUV.x * 9.0)) - 0.5) * 2.0;
    float veins = smoothstep(0.10, 0.0, vein) * smoothstep(0.05, 0.4, vUV.x) * (1.0 - smoothstep(0.7, 2.0, fwidth(vUV.y * 7.0)));
    float behind = max(-ndl, 0.0);
    vec3 through = sunLight(wp.y) * day * cloudShadow(wp) * (0.35 + 0.65 * shadow);
    vec3 ember = mix(vec3(1.00, 0.20, 0.045), vec3(1.25, 0.52, 0.12), toSun * toSun);
    float thin = 0.35 + 0.65 * belly;
    col += through * ember * behind * thin * (0.070 + 0.34 * pow(toSun, 3.0)) * (1.0 - 0.6 * veins);
    col *= 1.0 - 0.18 * veins;
  } else {
    col = litPBR(albedo * mix(1.0, ao, 0.30), n, view, wp.y, shadow, ao, rough, 0.0);
    if (vKind == 0) {
      // Black scales with oil on them: a cold sheen where the light skims.
      float fres = pow(1.0 - max(-dot(view, n), 0.0), 4.0);
      col += skyLight(reflect(view, n)) / PI * fres * vec3(0.20, 0.34, 0.42) * 0.55 * ao;
    }
  }
  float rim = pow(1.0 - max(-dot(view, n), 0.0), 3.0);
  col += rim * sun * pow(toSun, 2.0) * 0.05 * (0.08 + albedo) * ao;
  // The furnace: the mouth and the seams of the throat, lit from inside.
  if (vKind == 4) glow += vec3(1.0, 0.36, 0.06) * (0.05 + 2.6 * uFire);
  if (vKind == 3) glow += vColor * 2.4;
  col += glow;
  col += vec3(1.0, 0.25, 0.12) * uHurt * (0.25 + rim);
  col += vColor * vec3(0.020, 0.030, 0.050) * uNight * (1.0 + rim * 4.0);
  oColor = vec4(col, 1.0);
  oDist = -length(vRel);
}`;

export class Dragon {
  static async load(gl) {
    return new Dragon(gl, await fetchHero(URL_HERO));
  }

  constructor(gl, hero) {
    this.gl = gl;
    this.program = program(gl, 'dragon', VS, FS);
    this.depth = program(gl, 'dragon-shadow', VS, SHADOW_FS);
    this.hero = new HeroMesh(gl, hero);
    this.body = makeDragon(hero.header);
    this.state = null;
    this.posedFor = null;
    this.basis = new Float32Array(9);
  }

  stateOf(view) {
    return view.dragon ?? this.state;
  }

  // Poses the skeleton once for this picture, whichever of the shadow or colour passes asks first.
  prepare(view, state) {
    if (this.posedFor === view) return;
    const solved = poseDragon(this.body, state);
    this.hero.setBones(solved.matrices);
    const [x, y, z, w] = state.quat ?? [0, 0, 0, 1], s = state.scale ?? 1;
    const b = this.basis;
    b[0] = (1 - 2 * (y * y + z * z)) * s; b[1] = 2 * (x * y + w * z) * s; b[2] = 2 * (x * z - w * y) * s;
    b[3] = 2 * (x * y - w * z) * s; b[4] = (1 - 2 * (x * x + z * z)) * s; b[5] = 2 * (y * z + w * x) * s;
    b[6] = 2 * (x * z + w * y) * s; b[7] = 2 * (y * z - w * x) * s; b[8] = (1 - 2 * (x * x + y * y)) * s;
    const air = clamp(this.body.curves.air ?? 0, -1, 1);
    this.air = [air, air];
    this.posedFor = view;
  }

  render(shader, frame, view, state) {
    this.prepare(view, state);
    shader.use(frame, {
      uBones: this.hero.bones, uOffset: V.sub(state.pos, view.camera.pos), uBody: this.basis, uAir: this.air,
      uFire: clamp(state.fire ?? this.body.curves.fire ?? 0), uHurt: clamp(state.hurt ?? 0),
    });
    this.hero.draw();
  }

  draw(frame, view) {
    const state = this.stateOf(view);
    if (state) this.render(this.program, frame, view, state);
  }

  drawShadow(frame, view) {
    const state = this.stateOf(view);
    if (state) this.render(this.depth, frame, view, state);
  }

  // Where fire leaves and the way it goes, in the world.
  mouth(state) {
    poseDragon(this.body, state);
    return dragonMouth(this.body, state);
  }

  // The capsules a blow can land on, in the world.
  hurtboxes(state) {
    poseDragon(this.body, state);
    return dragonHurtboxes(this.body, state);
  }
}
