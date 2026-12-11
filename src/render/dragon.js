// The great dragon: built, rigged and animated in Blender (tools/blender/dragon.py), posed from
// its clips (dragon-pose.js) and lit as scaled hide, horn and sails the sun shines through.
//
// A solid for renderer.solids. It draws view.dragon (the state dragon-pose.js describes), or the
// state set on it with dragon.state = {...}; with neither it draws nothing.
//   const dragon = await Dragon.load(gl); renderer.solids.push(dragon);
//   dragon.mouth(state) -> { pos, dir } in the world, for fire; dragon.hurtboxes(state) -> capsules.
//
// For whoever builds the fight (nothing in the game calls this yet):
//   state    { pos, quat, clip, time, from, mix, aimAt | aim, aimWeight, fire, hurt, scale }; the
//            head of dragon-pose.js says what each is. The game moves pos and quat; clips stay put.
//   clips    glide, flap, hover, dive, stand (loops); fire, bite, tailswipe, hit, death, land
//            (once). Seconds and events are in dragon.body.rig.clips[name]: { seconds, loop, events }.
//            fire { windup 0, active 1.0, recover 2.8 }; bite { windup, active 0.63, hit 0.73,
//            recover 0.9 }; tailswipe { windup, active, hit, recover }; death { limp 1.8 };
//            land { touch 1.6 }. Read them from the file, not from this comment.
//   fire     leaves from the bone `mouth` (a socket between the front teeth with no skin):
//            dragon.mouth(state) gives its place and the way it points. aimAt brings it onto a
//            world point (to about a tenth of a degree, within 72 degrees of where the clip looks).
//            Left out, state.fire follows the fire clip's own curve and lights the throat.
//   hurt     dragon.hurtboxes(state) -> [{ bone, a, b, ra, rb }]: capsules in the world along
//            head, neck2/4/6, chest, waist, hips, tail2/4/6/8, humerus and radius (.L/.R),
//            thigh (.L/.R), arm (.L/.R). state.hurt flashes the whole body.
//   ground   dragon.body.rig.ground is how far below pos its soles stand (about -9.1 m).
// The same answers without GL (for rules and tests): makeDragon(header), poseDragon,
// dragonMouth, dragonHurtboxes in dragon-pose.js. tools/dragon-check.mjs judges the file.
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
uniform float uAlong;         // metres the sixteen bits of "along the body" span
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out float vAo;
out vec2 vUV;                 // the two free bytes: on a sail, out from the palm and across the panel
out vec3 vRest;
out vec3 vRestN;
out mat3 vTurn;               // rest axes to the world's, as this vertex is carried
out float vMask;              // hide: how much this is a belly plate; horn: root to tip; sail: how far it bellies
out float vAlong;             // hide: metres along the body from the tail's tip
flat out int vKind;
void main() {
  int kind = int(aExtra.x * 255.0 + 0.5);
  vec3 p = aPos;
  if (kind == 1) {
    // A sail bellies between its fingers; the second byte is how far this point may go.
    float air = uAir[aPos.x > 0.0 ? 0 : 1];
    p += aNormal * (air * aExtra.y * 1.9);
  }
  mat4 skin = skinMatrix();
  mat3 turn = uBody * mat3(skin);
  vRel = uOffset + uBody * (skin * vec4(p, 1.0)).xyz;
  vTurn = turn;
  vNormal = turn * aNormal;
  vColor = aColor.rgb * aColor.rgb;           // the file holds square roots
  vAo = aColor.a;
  vUV = aExtra.zw;
  vRest = aPos;
  vRestN = aNormal;
  vMask = aExtra.y;
  vAlong = (aExtra.z * 65280.0 + aExtra.w * 255.0) / 65535.0 * uAlong;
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
uniform float uFire;          // the furnace: 0 cold, rising through the wind-up, 1 while it breathes
uniform float uHurt;          // a blow just landed
uniform vec2 uThroat;         // metres along the body where the throat begins and where the skull does
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in float vAo;
in vec2 vUV;
in vec3 vRest;
in vec3 vRestN;
in mat3 vTurn;
in float vMask;
in float vAlong;
flat in int vKind;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

vec3 cellPoint(ivec3 c) {
  uvec3 q = uvec3(c + 4096) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = (q.x ^ q.y ^ q.z) * 1597334673u;
  return vec3(uvec3(n, n * 16807u, n * 48271u) >> 8) / 16777216.0;
}

// Scales as jittered cells of the rest pose: xyz from the nearest cell's middle to here (in
// cells), w how near its wall this is (0 on the wall). tone is the cell's own.
vec4 pebbles(vec3 p, out float tone) {
  ivec3 base = ivec3(floor(p));
  vec3 f = p - vec3(base);
  float d1 = 9.0, d2 = 9.0;
  vec3 to = vec3(0.0);
  ivec3 best = base;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 o = ivec3(i, j, k);
    vec3 r = vec3(o) + 0.15 + 0.7 * cellPoint(base + o) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; to = r; best = base + o; }
    else if (d < d2) d2 = d;
  }
  tone = cellPoint(best + 77).x;
  return vec4(-to, sqrt(d2) - sqrt(d1));
}

void main() {
  vec3 view = normalize(vRel);
  float facing = gl_FrontFacing ? 1.0 : -1.0;
  vec3 n = normalize(vNormal) * facing;
  // A folded sail crumples between its fingers, and the normal its bones carry can end up behind
  // the face the eye sees (lit from inside, it goes pale). Where they part, the face itself wins.
  vec3 face = normalize(cross(dFdx(vRel), dFdy(vRel)));
  if (dot(face, view) > 0.0) face = -face;
  if (vKind == 1) {
    if (dot(n, face) < 0.0) n = -n;
    n = normalize(mix(face, n, smoothstep(0.0, 0.6, dot(n, face))));
  }
  vec3 albedo = vColor;
  float ao = vAo;
  float rough = 0.5;
  vec3 glow = vec3(0.0);
  // How far the furnace has climbed the throat: 0 at the breast, 1 at the skull.
  float up = (vAlong - uThroat.x) / (uThroat.y - uThroat.x);
  float lit = smoothstep(up - 0.30, up, min(uFire * 1.5, 1.0) * 1.3 - 0.05) * smoothstep(-0.35, 0.05, up) * uFire;
  if (vKind == 0) {
    mat3 turn = vTurn / length(vTurn[0]);
    vec3 restN = normalize(vRestN);
    // Finer scales on the face and down the legs; two lattices, crossed where they meet.
    float fine = max(smoothstep(-15.6, -17.2, vRest.z), smoothstep(-3.4, -5.0, vRest.y));
    float plate = smoothstep(0.35, 0.65, vMask);
    float seamGlow = 0.0;
    vec3 tilt = vec3(0.0);
    float groove = 0.0, tone = 0.5;
    for (int pass = 0; pass < 2; pass++) {
      float share = pass == 0 ? 1.0 - fine : fine;
      if (share < 0.01) continue;
      float size = pass == 0 ? 0.46 : 0.21;
      float px = length(fwidth(vRest)) / size;
      float fade = (1.0 - smoothstep(0.30, 0.85, px)) * share * (1.0 - plate);
      if (fade < 0.01) continue;
      float t;
      vec4 c = pebbles(vRest / size, t);
      float wall = 1.0 - smoothstep(0.03, 0.15 + px, c.w);
      groove += wall * fade;
      tone += (t - 0.5) * fade;
      tilt += (c.xyz - restN * dot(c.xyz, restN)) * 0.70 * fade;
    }
    if (plate > 0.01) {
      // Broad plates under the neck, belly and tail, each lapping the next.
      float row = vAlong / 0.78;
      float pw = fwidth(row);
      float fr = fract(row);
      float fade = (1.0 - smoothstep(0.25, 0.7, pw)) * plate;
      float seam = (1.0 - smoothstep(0.0, 0.09 + pw, min(fr, 1.0 - fr))) * fade;
      groove += seam;
      seamGlow = seam;
      tilt += vec3(0.0, 0.0, (fr - 0.5) * 0.55) * fade;
      tone += (cellPoint(ivec3(int(floor(row)), 3, 9)).x - 0.5) * 0.6 * fade;
    }
    n = normalize(n + turn * tilt * facing);
    albedo *= mix(1.0, 0.30, groove) * (0.78 + 0.44 * tone);
    rough = mix(mix(0.30, 0.44, tone), 0.85, groove);
    rough = mix(rough, 0.52, plate * (1.0 - groove));
    ao *= 1.0 - 0.45 * groove;
    // The furnace shows between the plates of the throat, and faintly between the scales beside them.
    glow += vec3(1.0, 0.30, 0.045) * lit * (seamGlow * 5.0 + groove * 0.35 * smoothstep(0.15, -0.5, restN.y) + 0.10 * plate);
  } else if (vKind == 2) {
    rough = mix(0.46, 0.26, vMask);
  } else if (vKind == 5) {
    rough = 0.24;
  } else if (vKind == 4) {
    rough = 0.30;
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
  float rim = pow(1.0 - max(-dot(view, n), 0.0), 3.0);
  vec3 col;
  if (vKind == 1) {
    // A sail: thin skin, lit from the front and glowing where the sun stands behind it.
    // Thin skin: thicker and darker by its bones, ribbed along its fingers, blotched.
    float thin = pow(clamp(vMask, 0.0, 1.0), 1.4);
    float lines = vUV.y * 16.0 + 0.35 * sin(vUV.x * 9.0);
    float rib = abs(fract(lines) - 0.5) * 2.0;
    float veins = smoothstep(0.22, 0.0, rib) * smoothstep(0.03, 0.30, vUV.x) * (1.0 - smoothstep(0.5, 1.6, fwidth(lines))) * 0.6;
    float blotch = 0.5 + 0.25 * sin(vRest.x * 0.83 + 1.7 * sin(vRest.z * 0.61)) + 0.25 * sin(vRest.z * 1.9 + vRest.x * 1.3);
    albedo *= (0.72 + 0.56 * blotch) * (1.0 - 0.4 * veins) * mix(0.42, 0.90, thin);
    col = litPBR(albedo, n, view, wp.y, shadow, ao, 0.92, 0.0);       // dull as leather: no sheen off a sail
    float behind = max(-ndl, 0.0);
    vec3 through = sunLight(wp.y) * day * cloudShadow(wp) * (0.30 + 0.70 * shadow);
    // What comes through is kept under the brightness where the display turns red to white.
    float most = max(through.r, max(through.g, through.b));
    vec3 tint = through / max(most, 1e-3) * smoothstep(0.0, 3.0, most);
    vec3 ember = mix(vec3(0.42, 0.016, 0.006), vec3(1.0, 0.20, 0.03), thin * (0.5 + 0.5 * toSun * toSun)) * (0.7 + 0.6 * blotch);
    col += tint * ember * behind * (0.10 + 0.90 * thin) * (0.45 + 0.55 * pow(toSun, 3.0)) * (1.0 - 0.8 * veins) * 0.85;
  } else if (vKind == 3) {
    // The eye: a slit in a burning iris.
    vec2 e = vUV - 0.5;
    float r = length(e);
    float slit = smoothstep(0.014, -0.014, abs(e.x) - 0.115 * sqrt(max(1.0 - e.y * e.y / 0.17, 0.0)));
    float iris = 1.0 - smoothstep(0.34, 0.47, r);
    vec3 fire = mix(vec3(1.0, 0.62, 0.10), vec3(0.85, 0.16, 0.012), smoothstep(0.08, 0.40, r));
    col = litPBR(vec3(0.02), n, view, wp.y, shadow, ao, 0.06, 0.0);
    glow += fire * (0.08 + 1.7 * iris) * (1.0 - slit) * mix(1.0, 1.8, uNight);
  } else {
    col = litPBR(albedo * mix(1.0, ao, 0.30), n, view, wp.y, shadow, ao, rough, 0.0);
    if (vKind == 0) {
      // Black scales with oil on them: a cold sheen where the light skims.
      col += skyLight(reflect(view, n)) / PI * pow(1.0 - max(-dot(view, n), 0.0), 4.0) * vec3(0.20, 0.32, 0.42) * 0.22 * ao;
    }
  }
  col += rim * sun * pow(toSun, 2.0) * 0.05 * (0.08 + albedo) * ao;
  if (vKind == 4) glow += vec3(1.0, 0.34, 0.05) * (0.03 + 3.2 * uFire * uFire);
  col += glow;
  col += vec3(1.0, 0.22, 0.10) * uHurt * (0.22 + rim);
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
    const hide = hero.header.performance.hide;
    this.along = hide.along;
    this.throat = hide.throat;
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
      uAlong: this.along, uThroat: this.throat,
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
