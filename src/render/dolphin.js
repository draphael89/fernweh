// The common dolphin built by tools/blender/dolphin.py. Each stroke travels from the
// loin down the peduncle; the flukes pitch against the stroke to push water aft.
import { program } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { PROJECT_GLSL } from '../shaders/world.js';
import { Q, V, clamp, smoothstep } from '../core/math.js';
import { HeroMesh, SKIN_GLSL, fetchHero } from './hero-mesh.js';

const URL_HERO = new URL('../../assets/dolphin.hero', import.meta.url).href;
const VS = `
${PROJECT_GLSL}
${SKIN_GLSL}
uniform vec3 uOffset;
out vec3 vRel, vNormal, vColor, vRest;
out vec2 vSurface;
flat out int vEye;
void main() {
  mat4 skin = skinMatrix();
  vRel = uOffset + (skin * vec4(aPos, 1.)).xyz;
  vNormal = mat3(skin) * aNormal;
  vColor = aColor.rgb;
  vRest = aPos;
  vSurface = vec2(aExtra.y, aColor.a);
  vEye = int(aExtra.x * 255. + .5);
  gl_Position = project(vRel);
}`;

const FS = `
${COMMON}
uniform vec3 uSunDir, uCamPos;
uniform float uTime, uNight;
in vec3 vRel, vNormal, vColor, vRest;
in vec2 vSurface;
flat in int vEye;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;

// Looking into smooth skin, the dorsal cape reflects the moving silver ceiling.
// The underside picks up a wider, warmer reflection from the illuminated sand.
vec3 reflection(vec3 ray, vec3 p, float daylight, float rough) {
  float sky = smoothstep(-0.28, 0.8, ray.y);
  vec2 q = ray.xz / (abs(ray.y) + 0.35) * 2.2 + p.xz * 0.13;
  float swell = gnoise(q + uTime * vec2(.12, -.08));
  float opening = smoothstep(.52, .83, ray.y + swell * .23);
  vec3 deep = mix(vec3(.009,.021,.046), vec3(.07,.32,.48), sky);
  vec3 shoal = mix(vec3(.26,.18,.095), vec3(.15,.56,.65), sky);
  shoal += vec3(.64,1.01,1.03) * opening * (.8 + .3 * swell);
  float stripe = exp(-abs(ray.y - .32 - .13 * swell) / (.036 + rough * .18));
  return mix(deep, shoal, daylight) + vec3(.30,.57,.64) * stripe * (.20 + .80 * daylight);
}

void main() {
  vec3 n = normalize(vNormal), eye = -normalize(vRel);
  vec3 world = uCamPos + vRel;
  float depth = max(-world.y, 0.);
  float aboveWater = smoothstep(-0.20, 0.30, world.y);
  float sunUp = smoothstep(-0.08, 0.18, uSunDir.y);
  float dayFactor = (1.0 - 0.85 * uNight) * (0.25 + 0.75 * sunUp);
  float daylight = exp(-depth * 0.012) * dayFactor;
  float abyss = exp(-max(0.0, depth - 120.0) * 0.014);
  float lowSun = smoothstep(0.45, 0.04, max(uSunDir.y, 0.0)) * smoothstep(-0.08, 0.06, uSunDir.y) * (1.0 - uNight);
  vec3 sunTint = mix(vec3(1.48, 1.38, 1.12), vec3(1.72, 1.05, 0.56), lowSun);
  vec3 refractedSun = normalize(vec3(uSunDir.x * 0.72, sqrt(max(0.18, 1.0 - dot(uSunDir.xz * 0.72, uSunDir.xz * 0.72))), uSunDir.z * 0.72));
  vec3 airSun = normalize(vec3(uSunDir.x, max(0.08, uSunDir.y), uSunDir.z));
  vec3 key = normalize(mix(refractedSun, airSun, aboveWater));
  float keyDot = dot(n, key), up = .5 + .5 * n.y;
  float facing = clamp(dot(n,eye), 0., 1.);
  float rough = clamp(vSurface.x, .1, .56);
  vec3 base = vColor;

  // Local pigment and skin grain stay attached through the stroke. Fade the finest
  // frequencies when their wavelength gets smaller than a pixel.
  vec2 skin = vec2(vRest.z, vRest.y * .90 + abs(vRest.x) * .28);
  float broad = gnoise(skin * vec2(12.,31.));
  float grain = gnoise(skin * vec2(92.,145.));
  float detail = 1. - smoothstep(.003,.020,max(fwidth(skin.x),fwidth(skin.y)));
  base *= 1. + .035 * broad + .065 * grain * detail;
  float ambFloor = mix(0.22, 1.0, abyss);
  vec3 diffuse = mix(vec3(.11,.15,.21), vec3(.27,.39,.47), up) * ambFloor
    + mix(vec3(.22,.45,.72) * ambFloor, sunTint, daylight) * (.17 * ambFloor + .96 * max(keyDot,0.));
  // In sunlit open air during a breach, warm sky and direct sun brighten the wet cape.
  diffuse += aboveWater * dayFactor * (vec3(0.28, 0.38, 0.50) * up + sunTint * 0.45 * max(keyDot, 0.0));
  vec3 col = base * diffuse * vSurface.y;
  vec3 ray = reflect(-eye,n);
  // Wet skin in air has a much stronger Fresnel sheen than submerged skin.
  float fresnel = mix(.011 + .42 * pow(1. - facing, 4.4), .045 + .72 * pow(1. - facing, 3.6), aboveWater);
  vec3 env = reflection(ray, world, daylight, rough) * mix(ambFloor, 1.0, daylight);
  vec3 airSky = mix(vec3(0.18, 0.30, 0.42), vec3(0.68, 0.84, 0.96), smoothstep(-0.1, 0.85, ray.y)) * dayFactor;
  env = mix(env, airSky, aboveWater * 0.72);
  col = col * (1. - fresnel * .45) + env * fresnel;
  // Scattered blue skylight reaches the upper-facing wet skin after the
  // focused caustics fade. It grows dimmer again farther down the water column.
  float skylight = smoothstep(32.,120.,depth) * exp(-depth*.0052) * (1.-.79*uNight) * (1.0 - aboveWater);
  float window = smoothstep(-.4,.72,ray.y + .58*rough) * smoothstep(-.46,.65,n.y);
  float sheen = .035 + .36*pow(1.-facing,2.15);
  col += vec3(.14,.47,.68) * skylight * window * sheen;
  // Let light turn into the tissue across the shadow terminator, especially on
  // the pale, thinner chin and chest. The cape scatters much less through pigment.
  float pale = smoothstep(.15,.61,dot(base,vec3(.25,.56,.19)));
  float wrap = smoothstep(-.53,.34,keyDot) * (1. - smoothstep(.0,.49,keyDot));
  col += base * vec3(.175,.122,.10) * (.23 + .77*pale) * wrap * daylight;
  // Roughness governs the breadth and energy of the epidermis highlight. A fine
  // wet glint over it stays narrow; it should never flatten the dorsal pigment.
  vec3 halfVector = normalize(eye + key);
  float highlight = max(dot(n,halfVector),0.);
  float rough2 = rough*rough;
  float spec = .134*pow(highlight, 10.0 + (1.0-rough)*13.)
             + .295*pow(highlight, 2./(rough2*rough2+.005));
  col += mix(vec3(.18,.48,.76) * ambFloor, mix(vec3(1.30,1.49,1.43), vec3(1.75,1.25,0.75), lowSun), daylight) * spec * (1.0 + 0.55 * aboveWater);
  vec2 lightPos = (mod(uCamPos.xz,4096.) + vRel.xz) * 1.68 + world.y * key.xz * .49;
  vec2 waves = sin(lightPos + .62 * sin(lightPos.yx * 1.31) + uTime * vec2(.66,-.51));
  float caustic = pow(max(0.,1.-abs(waves.x+.83*waves.y)*2.7), 2.3) * (1.0 - aboveWater);
  col += (base + .09) * mix(vec3(.89,1.01,.70), vec3(1.25,0.85,0.45), lowSun) * caustic * max(0.,keyDot) * daylight;

  // Thin lobes pass a little warm light at the edge of a backlit fin.
  float fin = max(smoothstep(.36,.86,abs(vRest.x)),smoothstep(.48,.75,vRest.y));
  col += vec3(.52,.32,.19) * fin * (1.-facing) * max(-keyDot,0.) * daylight;
  float thin = fin * (.24+.76*(1.-facing)) * (.30+.70*max(-keyDot,0.));
  col += skylight * thin * vec3(.052,.185,.24);
  if (vEye == 1) {
    // The amber iris sits below the cornea. Its dark center remains visible
    // through a narrow reflection of the sky window and the tiny refracted sun.
    float skyWindow = smoothstep(.33,.78,ray.y);
    float glint = pow(max(dot(ray,key),0.),96.) * (0.25 + 0.75 * daylight);
    float tear = .036 + .57*pow(1.-facing,4.);
    col = base * (.45+.58*up) * ambFloor + env*tear;
    col += vec3(.18,.28,.30)*pow(skyWindow,3.)*(.32+.68*daylight)*ambFloor;
    col += vec3(1.7,2.,1.94)*glint;
  }
  oColor = vec4(col,1.);
  oDist = -length(vRel);
}`;

const ACROSS = [1, 0, 0];
const UP = [0, 1, 0];
const BACK = [0, 0, 1];

export class Dolphin {
  static async load(gl) {
    return new Dolphin(gl, await fetchHero(URL_HERO));
  }

  constructor(gl, asset) {
    this.shader = program(gl, 'dolphin', VS, FS);
    this.mesh = new HeroMesh(gl, asset);
    this.bones = asset.header.bones;
    this.matrices = new Float32Array(16 * this.bones.length);
  }

  draw(frame, view) {
    if (!view.pose || (view.camera.mode === 'eyes' && !frame.uOrtho)) return;
    const { pose, camera } = view;
    const phase = pose.swimPhase ?? view.time * 4.8;
    const speed = pose.speed ?? view.bird?.speed ?? 11;
    const rush = smoothstep(12, 36, speed);
    const airArch = pose.breaching ? 0.14 * Math.cos(clamp(pose.pitch || 0, -1.2, 1.2)) : 0;
    // The impulse that carried the body forward travels down the joined spine.
    // Releasing a sprint folds the hands and feathers the tail before slowing.
    const effort = pose.effort ?? .4;
    const coast = 1 - effort;
    const drive = .13 + .93 * effort;
    const bank = pose.bank ?? pose.roll ?? 0;
    const turn = clamp(bank, -.9, .9);
    const pitch = clamp(pose.pitch || 0, -.9, .9);
    // The bank steers the swimmer. Its additional axial rotation sweeps one
    // pectoral first, draws both aft through inversion, then opens the other
    // first to catch the water. Both terms meet smoothly at a full revolution.
    const axialRoll = (pose.roll ?? bank) - bank;
    const tuck = .5 * (1 - Math.cos(axialRoll)), exchange = Math.sin(axialRoll);
    const beat = (lag) => Math.sin(phase - lag) + .09 * Math.sin(2 * (phase - lag) - .5);
    const joints = {
      body: Q.mul(Q.axis(ACROSS, -.042 * drive * beat(-.8) - airArch * 0.45), Q.axis(BACK, .016 * Math.sin(phase*.48))),
      loin: Q.mul(Q.axis(UP, .21 * turn), Q.axis(ACROSS, .205 * drive * beat(-.12) - airArch)),
      peduncle: Q.mul(Q.axis(UP, .16 * turn), Q.axis(ACROSS, .345 * drive * beat(.62) - airArch * 0.9)),
      flukes: Q.axis(ACROSS, -.39 * drive * Math.cos(phase - .43) - .055 * pitch),
    };
    for (const [side, hand] of [[1, 'R'], [-1, 'L']]) {
      const inside = Math.max(0, side * turn);
      const lift = .29 * turn + side * (.060 * beat(.68) * drive + .09 * coast - .15 * pitch - .14 * tuck);
      const sweep = side * (.06 + .26 * rush + .19 * inside - .12 * coast + .61 * tuck) + .19 * exchange;
      joints['flipper.' + hand] = Q.mul(Q.axis(BACK, lift), Q.axis(UP, -sweep));
      joints['hand.' + hand] = Q.mul(Q.axis(ACROSS, .14 * pitch - .10 * inside + .19 * tuck + side * .12 * exchange),
        Q.axis(BACK, side * (.08 * coast - .09 * rush) + turn * .09));
      // The lobe roots follow the peduncle. Their distal edges trail and cup
      // independently under pressure. A turn loads the outside lobe first.
      const load = drive * Math.cos(phase - .89 - side * turn * .12);
      joints['fluke.' + hand] = Q.axis(BACK, side * (.12 * load - .021) + .032 * turn);
      joints['tip.' + hand] = Q.mul(Q.axis(BACK, side * (.20 * load - .024)),
        Q.axis(ACROSS, -.12 * drive * beat(1.06)));
    }

    const rotations = [], offsets = [];
    this.bones.forEach(({ name, parent, head }, i) => {
      const base = parent < 0 ? pose.quat : rotations[parent];
      const origin = parent < 0 ? [0, 0, 0] : offsets[parent];
      const rotation = Q.mul(base, joints[name]);
      // Anchor this rotation to the head after its parent has posed it.
      const offset = V.add(origin, V.sub(Q.rotate(base, head), Q.rotate(rotation, head)));
      rotations[i] = rotation;
      offsets[i] = offset;
      const m = this.matrices;
      const k = i * 16;
      m.set(Q.rotate(rotation, ACROSS), k);
      m.set(Q.rotate(rotation, UP), k + 4);
      m.set(Q.rotate(rotation, BACK), k + 8);
      m.set(offset, k + 12);
      m[k + 15] = 1;
    });
    this.mesh.setBones(this.matrices);
    this.shader.use(frame, { uOffset: V.sub(pose.pos, camera.pos), uBones: this.mesh.bones });
    this.mesh.draw();
  }
}
