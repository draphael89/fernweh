// The traveller: a great pale seabird, built in Blender (tools/blender/bird.py), posed live
// from the flight state (bird-pose.js) and lit as layered feathers.
import { program } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL, WORLD_GLSL, LIT_AT } from '../shaders/world.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { HeroMesh, SKIN_GLSL, fetchHero } from './hero-mesh.js';
import { makeRig, poseBird, wingTip, wrapAngle } from './bird-pose.js';
import { V, Q, clamp, damp } from '../core/math.js';
import { STEP } from '../core/loop.js';

const URL_HERO = new URL('../../assets/bird.hero', import.meta.url).href;

// Another bird of the same build wears a coat of its own: its feathers are tinted before they are
// lit, and the long ones turn toward a second colour at their tips. Bill, eye, skin and foot stay.
const COAT_GLSL = `
uniform vec3 uCoat;
uniform vec3 uCoatTip;
vec3 coat(vec3 c, int kind, float u) {
  if (kind >= 3 && kind <= 6) return c;
  bool lengthy = kind == 1 || kind == 7 || kind == 8 || kind == 9;
  return c * mix(uCoat, uCoatTip, lengthy ? smoothstep(0.45, 1.0, u) : 0.0);
}`;

const VS = (coated) => `
${PROJECT_GLSL}
${SKIN_GLSL}
${coated ? COAT_GLSL : ''}
uniform vec3 uOffset;         // the bird relative to the camera
uniform float uTime;
uniform vec2 uBendPrimary;    // right, left: how far the flight feathers curve under load
uniform vec2 uBendSecondary;
uniform float uBendTail;
uniform float uFlutter;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out float vAo;
out vec2 vFeather;            // along the shaft, across the vanes
out vec3 vRest;
out float vLength;
flat out int vKind;
void main() {
  int kind = int(aExtra.x * 255.0 + 0.5);
  float u = aExtra.z;
  vec3 p = aPos;
  int side = aPos.x > 0.0 ? 0 : 1;
  float len = aExtra.y * 2.5;                        // on flight feathers the roughness byte is their length
  bool flight = kind == 1 || kind == 8 || kind == 9;
  if (kind == 1) p.y += uBendPrimary[side] * len * u * u * 0.6;
  else if (kind == 8) p.y += uBendSecondary[side] * len * u * u * 0.6;
  else if (kind == 9) p.y += uBendTail * len * u * u * 0.6;
  // The loose ends of feathers tremble in the air going by.
  if (flight || kind == 2 || kind == 10) {
    float h = dot(floor(aPos * 9.0), vec3(1.7, 4.3, 2.9));
    p.y += uFlutter * u * u * u * (flight ? 0.0050 : 0.0035) * sin(uTime * (27.0 + fract(h) * 9.0) + h);
  } else if (kind == 7) {
    p.y += u * 0.014 * sin(uTime * 17.0 - u * 38.0 + aPos.x * 9.0);
  }
  mat4 skin = skinMatrix();
  vRel = uOffset + (skin * vec4(p, 1.0)).xyz;
  vNormal = mat3(skin) * aNormal;
  vColor = ${coated ? 'coat(aColor.rgb, kind, u)' : 'aColor.rgb'};
  vAo = aColor.a;
  vFeather = vec2(u, aExtra.w);
  vRest = aPos;
  vLength = flight ? len : kind == 7 ? 4.55 : 0.32;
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
uniform float uFlow;
uniform float uOath;
uniform float uFrame;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in float vAo;
in vec2 vFeather;
in vec3 vRest;
in float vLength;
flat in int vKind;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

// Small rounded feathers overlapping tailward over the skin, in cells of q (across, along):
// x darkens their edges, y varies their tone.
vec2 plumage(vec2 q) {
  float column = floor(q.x);
  q.y += fract(column * 0.5) + hash12(ivec2(int(column), 3), 5u) * 0.35;
  vec2 f = vec2(fract(q.x) * 2.0 - 1.0, fract(q.y));
  float edge = f.y - (1.0 - 0.42 * f.x * f.x);
  float w = max(fwidth(q.y), 0.02);
  float line = smoothstep(-0.30, -0.02, edge) * (1.0 - smoothstep(0.0, 0.06 + w, edge));
  float fade = 1.0 - smoothstep(0.22, 0.65, w);
  float tone = hash12(ivec2(int(column), int(floor(q.y))), 9u) - 0.5;
  return vec2(line, tone) * fade;
}

void main() {
  vec3 view = normalize(vRel);
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 albedo = vColor;
  float ao = vAo;
  bool vane = vKind == 1 || vKind == 2 || vKind == 7 || vKind == 8 || vKind == 9 || vKind == 10;
  // The occlusion was traced from above a flight feather; its underside is more open than that.
  if (vKind == 1 || vKind == 8 || vKind == 9) ao = gl_FrontFacing ? ao : mix(ao, 1.0, 0.65);
  float luma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  float dark = 1.0 - smoothstep(0.06, 0.30, luma);
  vec3 along = vec3(0.0);
  if (vane) {
    // The directions along and across this feather, from how its coordinates run over the screen.
    vec3 dp1 = dFdx(vRel), dp2 = dFdy(vRel);
    vec2 du1 = dFdx(vFeather), du2 = dFdy(vFeather);
    float det = du1.x * du2.y - du2.x * du1.y;
    vec3 across = vec3(0.0);
    if (abs(det) > 1e-12) {
      along = normalize((dp1 * du2.y - dp2 * du1.y) * sign(det) + 1e-9);
      across = normalize((dp2 * du1.x - dp1 * du2.x) * sign(det) + 1e-9);
    }
    float u = vFeather.x;
    float d = abs(vFeather.y - 0.5) * 2.0;
    float fw = fwidth(vFeather.y) * 2.0 + 1e-4;
    // The two long streamers take the colour of the Keeper's coat. From
    // behind, the lines on individual vanes meet to make a second chevron.
    if (uOath > .5 && (vKind == 1 || vKind == 7 || vKind == 8 || vKind == 9)) {
      vec3 silk = vec3(.39,.018,.029), brass = vec3(.64,.33,.083);
      vec3 stone = uOath > 1.5 ? vec3(.59,.057,.015) : vec3(.019,.21,.31);
      float band = u - .05 * d;
      float w = clamp(fwidth(band),.006,.13);
      if (vKind == 7) {
        albedo = mix(silk, stone, smoothstep(.57,.85,band));
        albedo = mix(albedo, brass, 1.-smoothstep(.025,.035+w,abs(band-.72)));
      } else {
        albedo = mix(albedo, vec3(.01,.021,.063), smoothstep(.57-w,.63+w,band)*.96);
        albedo = mix(albedo, silk, 1.-smoothstep(.041,.056+w,abs(band-.7)));
        albedo = mix(albedo, brass, 1.-smoothstep(.006,.015+w,abs(band-.8)));
        albedo = mix(albedo, stone, smoothstep(.83,.96,band)*.34);
      }
    }
    // The shaft.
    float wide = mix(0.100, 0.040, u) * (vKind == 7 ? 1.4 : 1.0);
    float shaft = (1.0 - smoothstep(wide * 0.5, wide * 0.5 + fw, d)) * clamp(wide / fw, 0.0, 1.0) * (1.0 - smoothstep(0.74, 0.97, u));
    vec3 quill = mix(albedo * vec3(0.74, 0.68, 0.57), albedo * 1.9 + vec3(0.052, 0.042, 0.032), dark);
    albedo = mix(albedo, quill, shaft * (vKind == 2 || vKind == 10 ? 0.55 : 0.9));
    // Barbs running out from it toward the tip.
    float phase = (u * vLength - d * 0.050) * 190.0;
    float barb = (1.0 - smoothstep(0.7, 2.0, fwidth(phase))) * (1.0 - shaft);
    albedo *= 1.0 + 0.055 * sin(phase) * barb;
    // A soft lip along each edge, which keeps the layers apart far off.
    float lip = smoothstep(1.0 - clamp(fw * 1.8, 0.16, 0.55), 1.0, d);
    float tip = smoothstep(1.0 - clamp(fwidth(u) * 2.0, 0.025, 0.09), 1.0, u);
    float k = vKind == 7 ? 0.4 : 1.0;
    albedo = mix(albedo * (1.0 - k * (0.17 * lip + 0.10 * tip)), albedo * 1.30 + 0.006, dark * max(lip * 0.5, tip * 0.4));
    // Each vane is slightly rounded, so the light turns across it.
    n = normalize(n + across * (vFeather.y - 0.5) * 0.30 - along * (d * 0.04));
  } else if (vKind == 0) {
    float head = smoothstep(-1.25, -1.55, vRest.z);
    bool wing = abs(vRest.x) > 0.42;
    // The same small feathers run out along the front of the arm.
    float size = mix(0.105, 0.052, head);
    vec2 s = plumage(wing ? vRest.xz / vec2(0.040, 0.062)
      : vec2(atan(vRest.x, vRest.y - 0.06) * 0.30, vRest.z) / vec2(size * 0.62, size));
    albedo *= 1.0 - (wing ? 0.15 : 0.085) * s.x + (wing ? 0.11 : 0.07) * s.y;
  } else if (vKind == 3) {
    albedo *= 1.0 + 0.05 * sin(vRest.z * 140.0) * (1.0 - smoothstep(0.6, 1.8, fwidth(vRest.z * 140.0)));
  }

  vec3 wp = uCamPos + vRel;
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  vec4 land = terrainAt(wp.xz, finestLod(wp.xz));
  // Soft rotated CSM shadow + wet plumage response in rain.
  float near = mix(0.22, 1.0, keyShadow(wp, n, 0.055, ign(gl_FragCoord.xy, uFrame) * TAU));
  float shadow = horizonLight(wp.y, max(land.x, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp) * near;
  albedo *= mix(1.0, 0.78, uWet);
  float day = step(-0.04, uSunDir.y);
  vec3 sun = sunLight(wp.y) * mix(1.0, shadow, day) * day;
  ${LIT_AT('wp')}vec3 col = litPBR(albedo * mix(1.0, ao, 0.30), n, view, wp.y, shadow, ao, mix(0.76, 0.34, uWet), 0.0);
  // Pale undersides over open country pick up the whole sky round the horizon, not only the ground.
  col += albedo * skyLight(vec3(0.0, 1.0, 0.0)) * (0.30 * max(-n.y, 0.0) / PI) * ao;
  float ndl = dot(n, uSunDir);
  float toSun = max(dot(view, uSunDir), 0.0);
  vec3 H = normalize(uSunDir - view);

  if (vane || vKind == 0) {
    // Down and barbs scatter the light a little past the turn of the surface.
    float wrapped = pow(clamp((ndl + 0.45) / 1.45, 0.0, 1.0), 2.0) - max(ndl, 0.0) * 0.48;
    col += albedo * sun * max(wrapped, 0.0) * 0.060 * ao;
  }
  if (vane) {
    // Sunlight coming through the feathers, warm.
    float thin = vKind == 7 ? 1.5 : vKind == 2 ? 0.55 : vKind == 10 ? 0.0 : 1.0;
    float behind = max(-ndl, 0.0) * (0.35 + 0.65 * shadow);
    vec3 through = sunLight(wp.y) * day * cloudShadow(wp);
    // White vanes glow nearly white from behind; looking into a low sun they burn gold.
    vec3 warm = mix(vec3(0.97, 0.97, 0.95), vec3(1.22, 0.76, 0.38), toSun * toSun);
    col += thin * albedo * warm * through * behind * (0.095 + 0.28 * pow(toSun, 4.0)) * (0.45 + 0.55 * smoothstep(0.1, 0.9, vFeather.x));
    // A satin sheen lying across the shafts.
    float th = dot(along, H);
    float sheen = pow(max(1.0 - th * th, 0.0), 24.0) * pow(max(dot(n, H), 0.0), 6.0) * smoothstep(-0.05, 0.3, ndl);
    col += sun * sheen * mix(vec3(0.020), vec3(0.010, 0.014, 0.024), dark);
  }
  if (vKind == 3 || vKind == 4 || vKind == 5 || vKind == 6) {
    float power = vKind == 4 ? 600.0 : vKind == 3 ? 70.0 : 24.0;
    float fres = 0.04 + 0.96 * pow(1.0 - max(-dot(view, n), 0.0), 5.0);
    col += sun * pow(max(dot(n, H), 0.0), power) * (power + 2.0) * 0.040 * max(ndl, 0.0) * (vKind == 4 ? 1.0 : 0.55);
    vec3 r = reflect(view, n);
    col += skyLight(r) / PI * fres * (vKind == 4 ? 0.9 : 0.25) * ao;
    if (vKind == 4) col += skyLight(vec3(0.0, 1.0, 0.0)) * pow(max(dot(r, normalize(vec3(0.25, 0.85, 0.30))), 0.0), 120.0) * 1.6;
  }
  float rim = pow(1.0 - max(-dot(view, n), 0.0), 3.0);
  col += rim * (sun * pow(toSun, 2.0) * 0.062 + skyLight(vec3(0.0, 1.0, 0.0)) * 0.036) * (0.10 + albedo * 1.18) * ao;
  // High flight flow / empowered riposte ignites a soft golden-pearl sheen along the primary tips.
  if (uFlow > 0.01 && vane) {
    float tipGlow = smoothstep(0.45, 1.0, vFeather.x) * (0.35 + 0.65 * rim);
    col += vec3(1.0, 0.88, 0.54) * tipGlow * uFlow * 0.42;
  }
  col += vColor * vec3(0.020, 0.036, 0.064) * uNight * (1.0 + rim * 5.0);
  oColor = vec4(col, 1.0);
  oDist = -length(vRel);
}`;

// How fast a flight is rolling and pitching, from its own last tick.
const turningOf = (bird) => {
  const was = bird.prev;
  return {
    roll: was ? clamp(wrapAngle(bird.roll + (bird.spin || 0) - was.roll) / STEP, -16, 16) : 0,
    pitch: was ? clamp((bird.pitch - was.pitch) / STEP, -4, 4) : 0,
  };
};

export class Bird {
  static async load(gl) {
    return new Bird(gl, await fetchHero(URL_HERO));
  }

  constructor(gl, hero, coated = false) {
    this.gl = gl;
    const name = coated ? 'bird-coated' : 'bird';
    this.program = program(gl, name, VS(coated), FS);
    this.depth = program(gl, `${name}-shadow`, VS(coated), SHADOW_FS);
    this.hero = new HeroMesh(gl, hero);
    this.rig = makeRig(hero.header);
    this.matrices = new Float32Array(this.rig.count * 16);
    this.snap();
  }

  // Forgets how fast things were turning, as after being set down somewhere else.
  snap() {
    this.last = null;
    this.rates = { roll: 0, pitch: 0 };
    this.slow = { time: 0, trim: 0, pitch: 0, speed: 43, agl: 100 };
    this.posed = null;
    this.posedFor = null;
    this.tipsFor = null;
  }

  state(pose, slow, rates) {
    const roll = pose.roll;
    const agility = 0.5 + 21 / Math.max(slow.speed, 32);
    return {
      time: slow.time, phase: pose.flapPhase, amp: pose.flapAmp, tuck: pose.tuck, sprint: pose.sprint || 0,
      brake: pose.brake || 0,
      roll, trim: slow.trim, pitch: pose.pitch, speed: slow.speed, agl: slow.agl,
      rollRate: rates.roll, pitchRate: rates.pitch, yawRate: slow.trim * agility * 0.96,
      down: Q.rotate([-pose.quat[0], -pose.quat[1], -pose.quat[2], pose.quat[3]], [0, -1, 0]),
    };
  }

  // Poses the skeleton once for this view, whichever of the shadow or colour passes asks first.
  prepare(view) {
    if (this.posedFor === view) return;
    const { pose, bird } = view;
    const last = this.last;
    const dt = last ? view.time - last.time : 0;
    const jumped = !last || dt < 0 || dt > 0.25 || V.dist(pose.pos, last.pos) > Math.max(bird.speed, 40) * dt * 3 + 6;
    // How fast it is turning, from the flight's own last tick, eased so a pressed key does not snap the body.
    const turning = turningOf(bird);
    if (jumped) this.rates = turning;
    else if (dt > 0) this.rates = { roll: damp(this.rates.roll, turning.roll, 14, dt), pitch: damp(this.rates.pitch, turning.pitch, 8, dt) };
    if (jumped || dt > 0) this.last = { time: view.time, pos: [...pose.pos] };
    this.slow = { time: view.time, trim: bird.roll || 0, speed: bird.speed, agl: bird.agl ?? 100 };
    this.posed = poseBird(this.rig, this.state(pose, this.slow, this.rates));

    // From the body's axes to the world's.
    const x = Q.rotate(pose.quat, [1, 0, 0]), y = Q.rotate(pose.quat, [0, 1, 0]), z = Q.rotate(pose.quat, [0, 0, 1]);
    const m = this.matrices;
    this.posed.bones.forEach((b, i) => {
      for (let c = 0; c < 4; c++) {
        const a = c < 3 ? [b[c], b[3 + c], b[6 + c]] : [b[9], b[10], b[11]];
        for (let r = 0; r < 3; r++) m[i * 16 + c * 4 + r] = x[r] * a[0] + y[r] * a[1] + z[r] * a[2];
        m[i * 16 + c * 4 + 3] = c === 3 ? 1 : 0;
      }
    });
    this.hero.setBones(m);
    this.posedFor = view;
  }

  render(shader, frame, view, extra) {
    shader.use(frame, {
      uBones: this.hero.bones,
      uOath: !view.crossing?.oath ? 0 : view.crossing.oath === 'thorn' ? 2 : 1,
      uOffset: V.sub(view.pose.pos, view.camera.pos),
      uBendPrimary: this.posed.bendPrimary, uBendSecondary: this.posed.bendSecondary,
      uBendTail: this.posed.bendTail, uFlutter: this.posed.flutter,
    }, extra);
    this.hero.draw();
  }

  draw(frame, view) {
    if (!view.pose || view.camera.mode === 'eyes' || view.hideBird) return;
    this.prepare(view);
    // The soft mark under a high bird is for the ground; on its own back only the maps count.
    this.render(this.program, frame, view, { uBirdShade: 0, uFlow: view.flowGlow || 0 });
  }

  drawShadow(frame, view) {
    if (!view.pose || view.hideBird) return;
    this.prepare(view);
    this.render(this.depth, frame, view, {});
  }

  // Where a wingtip is in the world, posed as the bird is drawn; the wind ribbons start here.
  tip(pose, side) {
    if (this.tipsFor !== pose) {
      this.tips = poseBird(this.rig, this.state(pose, this.slow, this.rates), true);
      this.tipsFor = pose;
    }
    return V.add(pose.pos, Q.rotate(pose.quat, wingTip(this.rig, this.tips, side)));
  }

  // The same for a bird of this build that is somebody else's (the other wizard's), asked from the
  // simulation tick: posed from that bird's own flight and clock, not from how this one was last
  // drawn, and leaving what tip() remembers alone. The light it leaves starts here (Effects.thread).
  tipOf(pose, bird, time, side) {
    if (this.othersFor !== pose) {
      this.others = poseBird(this.rig, this.state(pose, { time, trim: bird.roll || 0, speed: bird.speed, agl: bird.agl ?? 100 }, turningOf(bird)), true);
      this.othersFor = pose;
    }
    return V.add(pose.pos, Q.rotate(pose.quat, wingTip(this.rig, this.others, side)));
  }
}

// The same bird as somebody else: drawn where the picture puts them and in the coat that names,
// whatever the traveller is doing or hiding. `who` is where in the picture to look: view.rival for
// the other wizard (src/hunt/duel.js), view.friend for a companion (src/net/coop.js).
export class OtherBird extends Bird {
  constructor(source, who = 'rival') {
    // Share the immutable vertex array with the player, never the pose.
    super(source.gl, source.hero, true);
    this.who = who;
  }

  render(shader, frame, view, extra) {
    super.render(shader, frame, view, { ...extra, uCoat: view.coat.body, uCoatTip: view.coat.tip });
  }

  draw(frame, view) {
    const other = view[this.who];
    if (!other) return;
    this.prepare(other);
    this.render(this.program, frame, other, { uBirdShade: 0, uFlow: other.fury || 0 });
  }

  drawShadow(frame, view) {
    const other = view[this.who];
    if (!other) return;
    this.prepare(other);
    this.render(this.depth, frame, other, {});
  }
}
