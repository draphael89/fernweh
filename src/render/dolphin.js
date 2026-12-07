// The common dolphin built by tools/blender/dolphin.py. Each stroke travels from the
// loin down the peduncle; the flukes pitch against the stroke to push water aft.
import { program } from '../gl/gl.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { COMMON } from '../shaders/common.js';
import { PROJECT_GLSL } from '../shaders/world.js';
import { VENT_LIGHT } from '../shaders/undersea.js';
import { Q, V, clamp, smoothstep } from '../core/math.js';
import { HeroMesh, SKIN_GLSL, fetchHero } from './hero-mesh.js';

const URL_HERO = new URL('../../assets/dolphin.hero', import.meta.url).href;
const VS = `
${PROJECT_GLSL}
${SKIN_GLSL}
uniform vec3 uOffset;
out vec3 vRel, vNormal, vColor, vRest;
out vec4 vSurface;
out float vPaintedIris;
flat out int vEye;
void main() {
  mat4 skin = skinMatrix();
  vRel = uOffset + (skin * vec4(aPos, 1.)).xyz;
  vNormal = mat3(skin) * aNormal;
  vColor = aColor.rgb;
  vRest = aPos;
  vSurface = vec4(aExtra.y, aColor.a, aExtra.zw);
  vEye = int(aExtra.x * 255. + .5);
  vPaintedIris = smoothstep(.438,.502,aExtra.z)*clamp((aExtra.w-.60)/.35,0.,1.);
  gl_Position = project(vRel);
}`;

const FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
uniform sampler2D uAmbient;
uniform float uSunE;
uniform vec3 uMoonDir, uNightAmbient, uMoonLight;
uniform float uTime, uNight, uSeaSparkle;
uniform vec4 uWaterKey;
${VENT_LIGHT}
in vec3 vRel, vNormal, vColor, vRest;
in vec4 vSurface; // base roughness, occlusion, wet-film coverage and roughness
in float vPaintedIris;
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
  float daylight = exp(min(0.0, world.y) * 0.012) * (1.0 - 0.85 * uNight) * uWaterKey.w;
  vec3 key = uWaterKey.xyz;
  float keyDot = dot(n, key), up = .5 + .5 * n.y;
  float facing = clamp(dot(n,eye), 0., 1.);
  float rough = clamp(vSurface.x, .1, .56);
  vec3 base = vColor;
  // The curved operculum leaves two small apertures in full sun. The opening
  // grows through a U into a dark oval on descent. vColor holds the painted
  // medium-light eye for offline viewers; only iris pigment changes here.
  if (vEye == 1 && vSurface.w >= .59) {
    float dark = mix(.94,.055,smoothstep(.08,.91,daylight));
    float threshold = vSurface.z;
    float width = clamp(fwidth(threshold)*.5,.032,.12);
    float opened = smoothstep(-width,width,threshold-dark);
    float fibre = clamp((vSurface.w-.60)/.35,0.,1.);
    base = max(vec3(.002),base+vec3(.30,.158,.055)*(fibre*opened-vPaintedIris));
  }

  // Local pigment and skin grain stay attached through the stroke. Fade the finest
  // frequencies when their wavelength gets smaller than a pixel.
  vec2 skin = vec2(vRest.z, vRest.y * .90 + abs(vRest.x) * .28);
  float broad = gnoise(skin * vec2(12.,31.));
  float grain = gnoise(skin * vec2(92.,145.));
  float detail = 1. - smoothstep(.003,.020,max(fwidth(skin.x),fwidth(skin.y)));
  base *= 1. + .035 * broad + .065 * grain * detail;
  vec3 diffuse = mix(vec3(.11,.15,.21), vec3(.27,.39,.47), up)
    + mix(vec3(.32,.60,.90), vec3(1.48,1.35,1.04), daylight) * (.17 + .96 * max(keyDot,0.));
  vec3 col = base * diffuse * vSurface.y;
  vec3 ray = reflect(-eye,n);
  // A submerged dielectric has a much weaker straight-on reflection than a
  // coat of varnish in air. The brighter rim still reflects the silver surface.
  float fresnel = .011 + .42 * pow(1. - facing, 4.4);
  vec3 env = reflection(ray, world, daylight, rough);
  col = col * (1. - fresnel * .45) + env * fresnel;
  // Scattered blue skylight reaches the upper-facing wet skin after the
  // focused caustics fade. It grows dimmer again farther down the water column.
  float depth = max(-world.y, 0.);
  float skylight = smoothstep(32.,120.,depth) * exp(-depth*.0043) * (1.-.79*uNight);
  float window = smoothstep(-.4,.72,ray.y + .58*rough) * smoothstep(-.46,.65,n.y);
  float sheen = .035 + .36*pow(1.-facing,2.15);
  col += vec3(.14,.47,.68) * skylight * window * sheen;
  // The wet back catches the broad sky around the moon. This reflection
  // slides from shoulder to dorsal fin as the animal banks in open water.
  float moonlight=uNight*smoothstep(-.018,.21,uMoonDir.y)*exp(-depth*.033);
  if (moonlight>.001) {
    vec3 moon=uWaterKey.xyz;
    float bearing=max(0.,dot(ray,moon));
    float openSky=smoothstep(-.12,.64,ray.y+.20*rough);
    float film=(.09+.65*pow(1.-facing,1.8))*openSky;
    float crest=smoothstep(.12,.60,vRest.y)*(.09+.49*pow(1.-facing,1.35))
      *(.30+.70*smoothstep(-.32,.55,dot(n,moon)));
    float reflected=film*(.23+.77*bearing*bearing)+.38*pow(bearing,22.)+crest;
    col+=vec3(.47,.72,.86)*moonlight*reflected;
  }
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
  // Evaluate derivatives across the entire fragment quad, including eye edges.
  vec3 dx = dFdx(n), dy = dFdy(n);
  float normalVariance = .15 * (dot(dx,dx) + dot(dy,dy));
  float spec = .134*pow(highlight, 10.0 + (1.0-rough)*13.);
  if (vSurface.w == 0.) spec += .295*pow(highlight, 2./(rough2*rough2+.005));
  col += mix(vec3(.24,.63,.90),vec3(1.30,1.49,1.43),daylight) * spec * uWaterKey.w;
  if (vSurface.w > .0 && vEye == 0) {
    // A second lobe reflects a stripe of the rippled ceiling across the melon
    // and shoulder. Both its extent and its spread come from the Substance bake.
    float coat = vSurface.z, coatRough = vSurface.w;
    float grazing = pow(1.-facing, 2.8);
    float filmFresnel = coat * (.041 + .53*grazing);
    vec3 ceiling = reflection(ray,world,daylight,coatRough);
    col = mix(col,ceiling,filmFresnel);
    float slope = max(.025, coatRough*coatRough);
    float a2 = slope*slope + normalVariance;
    float denominator = 1.-highlight*highlight*(1.-a2);
    float glint = min(2.1,.015*a2/(denominator*denominator));
    col += vec3(1.23,1.45,1.40)*coat*glint*max(keyDot,0.)*daylight;
  }
  vec2 lightPos = (mod(uCamPos.xz,4096.) + vRel.xz) * 1.68 - world.y * key.xz / key.y * 1.68;
  vec2 waves = sin(lightPos + .62 * sin(lightPos.yx * 1.31) + uTime * vec2(.66,-.51));
  float caustic = pow(max(0.,1.-abs(waves.x+.83*waves.y)*2.7), 2.3);
  col += (base + .09) * vec3(.89,1.01,.70) * caustic * max(0.,keyDot) * daylight;

  // Thin lobes pass a little warm light at the edge of a backlit fin.
  float fin = max(smoothstep(.36,.86,abs(vRest.x)),smoothstep(.48,.75,vRest.y));
  col += vec3(.52,.32,.19) * fin * (1.-facing) * max(-keyDot,0.) * daylight;
  float thin = fin * (.24+.76*(1.-facing)) * (.30+.70*max(-keyDot,0.));
  col += skylight * thin * vec3(.052,.185,.24);
  // Nearby flashes return a streak of blue to the wet edge of the raised fluke.
  float caudal=smoothstep(1.32,2.17,vRest.z)*smoothstep(.16,.76,abs(vRest.x));
  col+=uNight*uSeaSparkle*caudal*vec3(.012,.37,.78)*(.22+.78*(1.-facing));
  if (vEye == 1) {
    // The amber iris sits below the cornea. Its dark center remains visible
    // through a narrow reflection of the sky window and the tiny refracted sun.
    float skyWindow = smoothstep(.33,.78,ray.y);
    float glint = pow(max(dot(ray,key),0.),96.);
    float tear = .036 + .57*pow(1.-facing,4.);
    col = base * (.45+.58*up) + env*tear;
    col += vec3(.18,.28,.30)*pow(skyWindow,3.)*(.32+.68*daylight);
    col += vec3(1.7,2.,1.94)*glint*uWaterKey.w;
  }
  // Downwelling light loses its warm wavelengths first. At the chimneys a
  // diffuse amber reflection returns on whichever flank faces the source.
  col *= mix(vec3(1.), vec3(.29,.47,.66), smoothstep(110.,340.,depth));
  if (uVent.w > .0) {
    vec3 toMouth = normalize(hearth()-world+vec3(.0,.01,.0));
    float diffuseHot = max(0.,dot(n,toMouth));
    float spread = vEye==1 ? 40. : mix(12.,42.,1.-vSurface.w);
    float reflectedHot = pow(max(dot(ray,toMouth),0.),spread);
    float warm = ventGlow(world);
    col += warm * vec3(1.65,.52,.16) * (base*(.12+1.85*diffuseHot)
           + reflectedHot*(.25+(vEye==1 ? 1. : vSurface.z)*.92));
  }
  // The wet coat reflects the same atmosphere as the bird and the ocean as
  // each piece of the animal clears the surface. The sheltered flanks retain
  // blue bounce from the water, and the eye keeps a dark refracted centre.
  if (world.y > -.12) {
    float outOfWater=smoothstep(-.12,.16,world.y);
    vec3 solar=uSunE*lightTransmittance(RG+.12,uSunDir.y);
    vec3 ambient=texelFetch(uAmbient,ivec2(0,0),0).rgb*uSunE+uNightAmbient;
    vec3 sky=skyRadiance(normalize(vec3(ray.x,max(.018,ray.y),ray.z)))*uSunE+uNightAmbient*.5;
    vec3 sea=vec3(.023,.074,.083)*(1.-uNight*.85)+.06*ambient;
    vec3 environment=mix(sea,sky,smoothstep(-.18,.18,ray.y));
    vec3 sunKey=uSunDir.y>-.03 ? uSunDir : uMoonDir;
    vec3 direct=solar*max(0.,dot(n,uSunDir))+uMoonLight*max(0.,dot(n,uMoonDir));
    float coat=vEye==1 ? 1. : vSurface.z;
    float filmRough=vEye==1 ? .065 : mix(rough, vSurface.w, coat);
    // Broad, rougher patches pick up the colour of the whole sky. On the
    // smooth melon the reflection resolves into a narrow highlight.
    environment=mix(environment,ambient*.45,filmRough*filmRough);
    float reflectance=(.022+.75*pow(1.-facing,4.))*(.42+.58*coat);
    vec3 air=base*(ambient*(.27+.70*up)+direct)/PI*vSurface.y;
    air=mix(air,environment,reflectance);
    float h=max(0.,dot(n,normalize(sunKey+eye)));
    vec3 keyLight=uSunDir.y>-.03 ? solar : uMoonLight;
    float gloss=clamp(2./max(.008,filmRough*filmRough)-2.,12.,220.);
    air+=keyLight*(.016*pow(h,17.)+(.07+.26*coat)*min(1.6,gloss/90.)*pow(h,gloss));
    col=mix(col,air,outOfWater);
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
    this.depthShader = program(gl, 'dolphin-depth', VS, 'void main(){}');
    this.mesh = new HeroMesh(gl, asset);
    this.bones = asset.header.bones;
    this.matrices = new Float32Array(16 * this.bones.length);
    this.posedFor = null;
  }

  pose(view) {
    if (this.posedFor === view) return;
    this.posedFor = view;
    const { pose } = view;
    const phase = pose.swimPhase ?? view.time * 4.8;
    const speed = pose.speed ?? view.bird?.speed ?? 14;
    const rush = smoothstep(17, 71, speed);
    // The impulse that carried the body forward travels down the joined spine.
    // Releasing a sprint folds the hands and feathers the tail before slowing.
    const effort = pose.effort ?? .4;
    const coast = 1 - effort;
    // As the flukes clear the water the back arches and the pectorals open
    // into the air. The waterline passes along the body over several frames.
    const emergence = pose.airborne ? smoothstep(-0.5, 3.4, pose.pos[1]) : 0;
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
      body: Q.mul(Q.axis(ACROSS, -.042 * drive * beat(-.8)), Q.axis(BACK, .016 * Math.sin(phase*.48))),
      loin: Q.mul(Q.axis(UP, .21 * turn), Q.axis(ACROSS, .205 * drive * beat(-.12) + .12 * emergence)),
      peduncle: Q.mul(Q.axis(UP, .16 * turn), Q.axis(ACROSS, .345 * drive * beat(.62) + .24 * emergence)),
      flukes: Q.axis(ACROSS, -.39 * drive * Math.cos(phase - .43) - .055 * pitch - .19 * emergence),
    };
    for (const [side, hand] of [[1, 'R'], [-1, 'L']]) {
      const inside = Math.max(0, side * turn);
      const lift = .29 * turn + side * (.060 * beat(.68) * drive + .09 * coast - .15 * pitch - .14 * tuck + .34 * emergence);
      const sweep = side * (.06 + .26 * rush + .19 * inside - .12 * coast + .61 * tuck - .32 * emergence) + .19 * exchange;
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
  }

  draw(frame, view, ventLight) {
    if (!view.pose || (view.camera.mode === 'eyes' && !frame.uOrtho)) return;
    this.pose(view);
    const { pose, camera } = view;
    const prog = frame.uOrtho ? this.depthShader : this.shader;
    prog.use(frame, ventLight, { uOffset: V.sub(pose.pos, camera.pos), uBones: this.mesh.bones });
    this.mesh.draw();
  }
}
