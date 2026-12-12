// The great dragon: built, rigged and animated in Blender (tools/blender/dragon.py), posed from
// its clips (dragon-pose.js) and drawn in the world's own matte language: crimson hide in lapped
// rows of scales with a wine saddle and gold belly plates, bone horns, and sails the sun shines
// through. Its breath is dragon-fire.js.
//
// A solid for renderer.solids, with an overlay for its fire. It draws view.dragon (the state
// dragon-pose.js describes), or the state set on it with dragon.state = {...}; with neither it
// draws nothing.
//   const dragon = await Dragon.load(gl);
//   renderer.solids.push(dragon); renderer.overlays.push(dragon.fire);
//   dragon.mouth(state) -> { pos, dir } in the world; dragon.hurtboxes(state) -> capsules.
//
// For whoever builds the fight (nothing in the game calls this yet):
//   state    { pos, quat, clip, time, from, mix, aimAt | aim, aimWeight, fire, breath,
//            breathSince, breathEnded, vel, clock, hurt, scale }; the head of dragon-pose.js says
//            what each is. The game moves pos and quat; clips stay put.
//   clips    glide, flap, hover, dive, fall, stand (loops); stoop, fire, bite, tailswipe, hit,
//            death, crash, land (once). Seconds and events are in dragon.body.rig.clips[name]:
//            { seconds, loop, events }. stoop { windup 0, active 0.62 } ends as dive begins;
//            fire { windup 0, active 1.0, recover 2.8 }; bite { windup, active 0.62, hit 0.74,
//            recover 0.9 }; tailswipe { windup, active 0.8, hit 1.3, recover 1.75 } (the whole
//            body turns once; the tail crosses in front at hit); death { limp 0.9 } ends as
//            fall begins; crash { touch 0, still 1.5 } wants pos.y at standing height over the
//            ground; land { touch 1.6 } ends as stand begins. Read them from the file, not here.
//   fire     leaves from the bone `mouth` (a socket between the front teeth with no skin):
//            dragon.mouth(state) gives its place and the way it points. aimAt brings it onto a
//            world point (to about a tenth of a degree, within 72 degrees of where the clip looks).
//            Left out, state.fire (the furnace in the throat) and state.breath (fire leaving the
//            mouth) follow the fire clip's own curves. The flame, its smoke and its light on the
//            world are dragon.fire; what it burns is dragonBreath(dragon.body, state).cone.
//   hurt     dragon.hurtboxes(state) -> [{ bone, a, b, ra, rb }]: capsules in the world along
//            head, neck2/4/6, chest, waist, hips, tail2/4/6/8, humerus and radius (.L/.R),
//            thigh (.L/.R), arm (.L/.R). state.hurt flashes the whole body.
//   ground   dragon.body.rig.ground is how far below pos its soles stand (about -9.2 m).
// The same answers without GL (for rules and tests): makeDragon(header), poseDragon,
// dragonMouth, dragonHurtboxes, dragonBreath in dragon-pose.js. tools/dragon-check.mjs judges the file.
import { program } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL, LIT_AT } from '../shaders/world.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { HeroMesh, SKIN_GLSL, fetchHero } from './hero-mesh.js';
import { makeDragon, poseDragon, dragonMouth, dragonHurtboxes, dragonBreath, BREATH } from './dragon-pose.js';
import { DragonFire } from './dragon-fire.js';
import { V, clamp } from '../core/math.js';

const URL_HERO = new URL('../../assets/dragon.hero', import.meta.url).href;
const NO_FLAME = [0, 0, 0, 0], STILL = [0, 0, 0];

const VS = `
${PROJECT_GLSL}
${SKIN_GLSL}
layout(location = 6) in vec2 aLoom;   // hide: metres along the body and round it; sail and eye: a place on it
uniform vec3 uOffset;         // the dragon relative to the camera
uniform mat3 uBody;           // its own axes (and size) in the world's
uniform vec2 uAir;            // right, left: how hard the air fills each sail (below zero: from above)
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out float vAo;
out vec2 vLoom;
out vec3 vRest;
out vec3 vRestN;
out float vMask;              // hide: scales laid (to a half) or belly plate (above); horn: root to tip; sail: how far it bellies
out vec2 vTrunk;              // hide: round the trunk (0 the back, 1 the belly), and how big its scales are
flat out int vKind;
void main() {
  int kind = int(aExtra.x * 255.0 + 0.5);
  vec3 p = aPos;
  if (kind == 1) {
    // A sail bellies between its fingers; the second byte is how far this point may go. It has
    // two faces a hand apart, and the under one (the third byte) looks the other way: it goes
    // where the upper one goes.
    float air = uAir[aPos.x > 0.0 ? 0 : 1];
    p += aNormal * (air * aExtra.y * 1.9 * (aExtra.z > 0.5 ? -1.0 : 1.0));
  }
  mat4 skin = skinMatrix();
  vRel = uOffset + uBody * (skin * vec4(p, 1.0)).xyz;
  vNormal = uBody * mat3(skin) * aNormal;
  vColor = aColor.rgb * aColor.rgb;           // the file holds square roots
  vAo = aColor.a;
  vLoom = aLoom;
  vRest = aPos;
  vRestN = aNormal;
  vMask = aExtra.y;
  vTrunk = aExtra.zw;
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
uniform float uAsh;           // the red star, released when the bond breaks
uniform vec2 uThroat;         // metres along the body where the throat begins and where the skull does
uniform vec4 uFlameA;         // its own breath lights it: the flame's root relative to the camera, and how bright
uniform vec4 uFlameB;         // the flame's far end, and how far its light carries (metres)
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in float vAo;
in vec2 vLoom;
in vec3 vRest;
in vec3 vRestN;
in float vMask;
in vec2 vTrunk;
flat in int vKind;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

// Scales lapped in rows like roof tiles, each row half a scale off the last: q.x across the body
// in scale widths, q.y along it in scale lengths, free edges toward +y. Returns the shadow under
// each lip, the scale's own tone (about zero), and where in the scale this is (across -1..1, along 0..1).
vec4 scute(vec2 q, out float fade) {
  float column = floor(q.x);
  q.y += fract(column * 0.5) + (hash12(ivec2(int(column), 7), 5u) - 0.5) * 0.30;
  vec2 f = vec2(fract(q.x) * 2.0 - 1.0, fract(q.y));
  float edge = f.y - (1.0 - 0.45 * f.x * f.x);
  float w = max(fwidth(q.y), 0.02);
  float line = smoothstep(-0.36, -0.03, edge) * (1.0 - smoothstep(0.0, 0.07 + w, edge));
  fade = 1.0 - smoothstep(0.20, 0.62, max(w, fwidth(q.x)));
  float tone = hash12(ivec2(int(column), int(floor(q.y))), 9u) - 0.5;
  return vec4(line * fade, tone * fade, f);
}

void main() {
  vec3 view = normalize(vRel);
  float facing = gl_FrontFacing ? 1.0 : -1.0;
  vec3 n = normalize(vNormal) * facing;
  vec3 albedo = vColor;
  float ao = vAo;
  float rough = 0.72;
  vec3 glow = vec3(0.0);
  float thin = 0.0, veins = 0.0;
  bool top = false;
  if (vKind == 0) {
    float lay = clamp(vMask * 2.0, 0.0, 1.0);
    float plate = clamp(vMask * 2.0 - 1.0, 0.0, 1.0);
    float s = vLoom.x;
    bool trunk = s < 500.0;                   // a limb's run starts far past the body's
    // Which way along the body and round it lie here, from how the map runs over the screen.
    vec3 dp1 = dFdx(vRel), dp2 = dFdy(vRel);
    vec2 du1 = dFdx(vLoom), du2 = dFdy(vLoom);
    float det = du1.x * du2.y - du2.x * du1.y;
    vec3 along = vec3(0.0), round = vec3(0.0);
    if (abs(det) > 1e-12) {
      along = normalize((dp1 * du2.y - dp2 * du1.y) * sign(det) + 1e-9);
      round = normalize((dp2 * du1.x - dp1 * du2.x) * sign(det) + 1e-9);
    }
    // The saddle: wine-dark down the back with a scalloped hem, breaking into rings toward the tail's tip.
    if (trunk) {
      float hem = 0.215 + 0.115 * pow(abs(sin(s * (PI / 3.6))), 0.75);
      float soft = fwidth(vTrunk.x) * 1.5 + 0.004;
      float saddle = 1.0 - smoothstep(-soft, soft, vTrunk.x - hem);
      float ringed = 1.0 - smoothstep(9.0, 18.0, s);
      float rs = s / 2.6, rw = fwidth(rs) + 0.01;
      float ring = smoothstep(0.50 - rw, 0.50 + rw, abs(fract(rs) - 0.5) * 2.0) * (1.0 - smoothstep(0.5, 1.2, rw));
      saddle = max(saddle, ring * ringed) * lay * (1.0 - plate);
      albedo = mix(albedo, albedo * vec3(0.20, 0.30, 0.52) + vec3(0.004, 0.002, 0.004), saddle);
    }
    // Scales in three sizes: fine on the face and feet, broad on the flanks, great down the back.
    float w0 = 1.0 - smoothstep(0.12, 0.38, vTrunk.y), w2 = smoothstep(0.62, 0.88, vTrunk.y);
    float line = 0.0, tone = 0.0;
    vec3 tilt = vec3(0.0);
    for (int k = 0; k < 3; k++) {
      float share = (k == 0 ? w0 : k == 1 ? 1.0 - w0 - w2 : w2) * lay * (1.0 - plate);
      if (share < 0.02) continue;
      vec2 cell = k == 0 ? vec2(0.27, 0.36) : k == 1 ? vec2(0.60, 0.80) : vec2(1.20, 1.50);
      float fade;
      vec4 sc = scute(vec2(vLoom.y / cell.x, -s / cell.y), fade);
      line += sc.x * share;
      tone += sc.y * share;
      // each scale lifts toward its free edge and rounds across
      tilt += (along * (sc.w - 0.5) * 0.22 + round * sc.z * 0.14) * (share * fade);
    }
    float seam = 0.0;
    if (plate > 0.01) {
      // Broad plates under the throat, belly and tail, each lapping the one behind.
      float row = s / 0.95;
      float pw = fwidth(row);
      float fr = fract(row);
      float fade = (1.0 - smoothstep(0.25, 0.7, pw)) * plate;
      seam = (1.0 - smoothstep(0.0, 0.10 + pw, fr)) * fade;
      line += seam;
      tone += (hash12(ivec2(int(floor(row)), 3), 9u) - 0.5) * 0.5 * fade;
      tilt += along * (0.5 - fr) * 0.30 * fade;
    }
    n = normalize(n + tilt * facing);
    albedo *= (1.0 - 0.36 * line) * (1.0 + 0.24 * tone);
    ao *= 1.0 - 0.25 * line;
    rough = mix(0.74, 0.60, plate);
    // The furnace climbs the throat: its plates warm through like horn held to a lamp, the
    // seams between them brightest. 0 at the breast, 1 at the skull.
    float up = (s - uThroat.x) / (uThroat.y - uThroat.x);
    float lit = trunk ? smoothstep(up - 0.30, up, min(uFire * 1.5, 1.0) * 1.3 - 0.05) * smoothstep(-0.30, 0.12, up) * uFire : 0.0;
    glow += vec3(1.0, 0.30, 0.045) * lit * (plate * (0.50 + 2.4 * seam) + 0.10 * line * (1.0 - plate));
    if (uAsh > 0.) {
      // The same scale relief carries a second, hot surface below the
      // cooled plates. Heat travels along the undersides toward the jaw.
      vec3 glass = albedo * vec3(.15, .23, .53) + vec3(.003, .006, .016) * (1. + tone);
      albedo = mix(albedo, glass * (1. - .56 * line), uAsh);
      rough = mix(rough, .37 + .15 * plate, uAsh);
      float hot = trunk ? smoothstep(-.28, .7, up) : .21;
      glow += uAsh * vec3(1., .165, .026) * (line * (.025 + .07 * hot)
          + hot * (seam * .55 + .011) + uHurt * .16 * line);
    }
  } else if (vKind == 1) {
    // A sail. vLoom: x from the bones out to the free edge, y across the panel from one finger
    // to the next (behind the arm: from the flank to the last finger).
    thin = pow(clamp(vMask, 0.0, 1.0), 1.1);
    top = vRestN.y * facing > 0.0;
    // Skin, not boards. It is thick and dark where it is rooted on a bone and thins to a paler
    // middle that the light comes through; and its veins do not run the length of the panel:
    // each leaves a finger at a third of a right angle and keeps that slant as the panel widens
    // (in this map, log x less a share of the way in from the finger is constant along it), a
    // few great ones with fine ones between, thinner and fainter the farther from the bone.
    float side = min(vLoom.y, 1.0 - vLoom.y);           // 0 on a finger, 0.5 in the middle of the panel
    float rooted = max(1.0 - smoothstep(0.0, 0.17, side), 1.0 - smoothstep(0.0, 0.10, vLoom.x));
    float middle = smoothstep(0.10, 0.46, side) * smoothstep(0.10, 0.55, vLoom.x);
    float fan = (log(max(vLoom.x, 0.02)) - 0.70 * side) * 4.6 + 0.45 * sin(vRest.x * 0.37 + vRest.z * 0.23);
    float lw = fwidth(fan);
    float d1 = abs(fract(fan) - 0.5), d2 = abs(fract(fan * 3.0 + 0.37) - 0.5) / 3.0;
    float v1 = (1.0 - smoothstep(0.0, mix(0.034, 0.008, smoothstep(0.0, 0.34, side)) + lw, d1)) * (1.0 - smoothstep(0.08, 0.42, side));
    float v2 = (1.0 - smoothstep(0.0, 0.006 + lw, d2)) * (1.0 - smoothstep(0.02, 0.20, side)) * 0.5;
    veins = max(v1, v2) * smoothstep(0.06, 0.20, vLoom.x) * (1.0 - smoothstep(0.90, 0.98, vLoom.x)) * (1.0 - smoothstep(0.25, 0.8, lw));
    float blotch = 0.5 + 0.25 * sin(vRest.x * 0.83 + 1.7 * sin(vRest.z * 0.61)) + 0.25 * sin(vRest.z * 1.9 + vRest.x * 1.3);
    albedo *= (0.94 + 0.12 * blotch) * (1.0 - 0.15 * veins) * mix(1.0, 0.66, rooted) * (1.0 + 0.20 * middle);
    thin = clamp(thin * (1.0 - 0.40 * rooted) + 0.20 * middle, 0.0, 1.0);
    if (top) albedo *= vec3(0.62, 0.50, 0.56);         // the upper side is the darker
    if (uAsh > 0.) {
      albedo *= mix(vec3(1.), mix(vec3(.10,.10,.40), vec3(.46,.23,.51), blotch * thin), uAsh);
      thin *= 1. - uAsh * .35;
      // A few points of hot ash suspended in the membranes. Sample in
      // rest space so each spark follows the folding skin of the wing.
      vec2 atlas = vRest.xz * 1.87;
      float seed = hash12(ivec2(floor(atlas)), 31u);
      float star = (1. - smoothstep(.01, .105 + fwidth(atlas.x) * .26, length(fract(atlas) - .5))) * step(.83, seed);
      float dust = star * (1. - smoothstep(.11, .72, fwidth(atlas.x))) * middle;
      glow += vec3(1., .28, .054) * uAsh * (dust * 1.34 + veins * .09 + blotch * blotch * thin * .036);
    }
    rough = 0.90;
    ao = 1.0;
  } else if (vKind == 2) {
    rough = mix(0.66, 0.50, vMask);
  } else if (vKind == 5) {
    rough = 0.42;
  } else if (vKind == 4) {
    rough = 0.55;
  }

  vec3 wp = uCamPos + vRel;
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  float near = mix(0.22, 1.0, keyShadow(wp, n, 0.35, ign(gl_FragCoord.xy, uFrame) * TAU));
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp) * near;
  albedo *= mix(1.0, 0.80, uWet);
  rough = mix(rough, 0.36, uWet);
  float day = step(-0.04, uSunDir.y);
  vec3 sun = sunLight(wp.y) * mix(1.0, shadow, day) * day;
  float ndl = dot(n, uSunDir);
  float toSun = max(dot(view, uSunDir), 0.0);
  float rim = pow(1.0 - max(-dot(view, n), 0.0), 3.0);
  vec3 skyUp = skyLight(vec3(0.0, 1.0, 0.0));
  ${LIT_AT('wp')}vec3 col;
  if (vKind == 3) {
    // The eye: a slit in a burning iris.
    vec2 e = vLoom - 0.5;
    float r = length(e);
    float slit = smoothstep(0.014, -0.014, abs(e.x) - 0.115 * sqrt(max(1.0 - e.y * e.y / 0.17, 0.0)));
    float iris = 1.0 - smoothstep(0.34, 0.47, r);
    vec3 fire = mix(vec3(1.0, 0.62, 0.10), vec3(0.85, 0.16, 0.012), smoothstep(0.08, 0.40, r));
    col = litPBR(vec3(0.02), n, view, wp.y, shadow, ao, 0.10, 0.0);
    glow += fire * (0.10 + 2.0 * iris) * (1.0 - slit) * mix(1.0, 1.8, uNight);
  } else {
    // Matte, as the bird and the land are: the light turns softly and the sky fills the shade.
    col = litPBR(albedo * mix(1.0, ao, 0.30), n, view, wp.y, shadow, ao, rough, 0.0);
    col += albedo * skyUp * (0.30 * max(-n.y, 0.0) / PI) * ao;
    float wrapped = pow(clamp((ndl + 0.45) / 1.45, 0.0, 1.0), 2.0) - max(ndl, 0.0) * 0.48;
    col += albedo * sun * max(wrapped, 0.0) * 0.060 * ao;
    col += rim * (sun * pow(toSun, 2.0) * 0.062 + skyUp * 0.040) * (0.10 + albedo * 1.18) * ao;
  }
  if (vKind == 1) {
    // The sun through the skin: thick and blood-dark by the bones, thin and golden between them,
    // the veins standing dark in it.
    float behind = max(-ndl, 0.0);
    vec3 through = sunLight(wp.y) * day * cloudShadow(wp) * (0.25 + 0.75 * shadow);
    // What comes through is kept under the brightness where the display turns red to white.
    float most = max(through.r, max(through.g, through.b));
    vec3 tint = through / max(most, 1e-3) * smoothstep(0.0, 3.0, most);
    vec3 skin = mix(vec3(0.30, 0.012, 0.006), vec3(1.0, 0.30, 0.045), thin * (0.55 + 0.45 * toSun));
    col += tint * skin * pow(behind, 0.7) * (0.06 + 0.94 * thin) * (1.0 - 0.45 * veins) * (top ? 0.45 : 0.80);
  }
  // Its own breath lights it from the mouth outward.
  if (uFlameA.w > 0.0) {
    vec3 ab = uFlameB.xyz - uFlameA.xyz;
    float h = clamp(dot(vRel - uFlameA.xyz, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    vec3 toFlame = uFlameA.xyz + ab * h - vRel;
    float d = length(toFlame);
    float reach = uFlameB.w;
    float fall = pow(clamp(1.0 - d / reach, 0.0, 1.0), 2.0) / (1.0 + d * d / (reach * reach * 0.02));
    float lambert = clamp(dot(n, toFlame / max(d, 1e-3)) * 0.75 + 0.25, 0.0, 1.0);
    col += (albedo + 0.02) * vec3(1.0, 0.42, 0.10) * (uFlameA.w * fall * lambert * 14.0);
  }
  if (vKind == 4) glow += vec3(1.0, 0.34, 0.05) * (0.02 + 3.2 * uFire * uFire);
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
    this.header = hero.header;                 // for whoever poses it apart from the picture: makeDragon(dragon.header)
    this.body = makeDragon(hero.header);
    this.state = null;
    this.posedFor = null;
    this.basis = new Float32Array(9);
    this.throat = hero.header.performance.hide.throat;
    this.jet = null;
    this.fire = new DragonFire(gl, this);      // an overlay: the breath itself and its light
  }

  stateOf(view) {
    return view.dragon ?? this.state;
  }

  // Poses the skeleton once for this picture, whichever of the shadow or colour passes asks first.
  prepare(view, state) {
    if (this.posedFor === view && this.posedState === state) return;
    const solved = poseDragon(this.body, state);
    this.hero.setBones(solved.matrices);
    const [x, y, z, w] = state.quat ?? [0, 0, 0, 1], s = state.scale ?? 1;
    const b = this.basis;
    b[0] = (1 - 2 * (y * y + z * z)) * s; b[1] = 2 * (x * y + w * z) * s; b[2] = 2 * (x * z - w * y) * s;
    b[3] = 2 * (x * y - w * z) * s; b[4] = (1 - 2 * (x * x + z * z)) * s; b[5] = 2 * (y * z + w * x) * s;
    b[6] = 2 * (x * z + w * y) * s; b[7] = 2 * (y * z - w * x) * s; b[8] = (1 - 2 * (x * x + y * y)) * s;
    const air = clamp(this.body.curves.air ?? 0, -1, 1);
    this.air = [air, air];
    this.jet = this.jetOf(state, view.camera.pos);
    this.posedFor = view;
    this.posedState = state;
  }

  // The breath as the fire overlay and this shader's own firelight want it, or null.
  jetOf(state, cam) {
    const b = dragonBreath(this.body, state);
    if (!b) return null;
    const scale = state.scale ?? 1;
    // The last of a breath thins as it hangs; its light goes with it.
    const strength = b.ended < 0 ? b.power : clamp(1 - b.ended / BREATH.linger);
    const glow = strength * clamp(b.since / 0.35);
    const root = V.sub(b.pos, cam), lit = Math.max(b.front * 0.8, 1);
    return {
      pos: b.pos, dir: b.dir, reach: b.reach, clock: state.clock ?? state.time ?? 0, since: b.since, ended: b.ended,
      strength, glow, lit, carry: b.reach * 1.5, vel: state.vel ?? STILL, body: state.pos, size: 52 * scale, scale,
      flameA: [...root, glow], flameB: [...V.add(root, V.scale(b.dir, lit)), b.reach * 1.5],
    };
  }

  // The breath posed for this picture (the fire overlay asks), or null.
  jetFor(view) {
    return this.posedFor === view && this.stateOf(view) ? this.jet : null;
  }

  render(shader, frame, view, state) {
    this.prepare(view, state);
    shader.use(frame, {
      uBones: this.hero.bones, uOffset: V.sub(state.pos, view.camera.pos), uBody: this.basis, uAir: this.air,
      uThroat: this.throat, uFlameA: this.jet?.flameA ?? NO_FLAME, uFlameB: this.jet?.flameB ?? NO_FLAME,
      uFire: clamp(state.fire ?? this.body.curves.fire ?? 0), uHurt: clamp(state.hurt ?? 0),
      uAsh: clamp(state.ash ?? 0),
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
