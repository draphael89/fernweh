// The great masses of the sky that the living world raises: a storm's tower of cloud with its
// rain hung under it, a mountain's column of ash, the pall over a burning forest
// (docs/unbound/living.md).
//
// Each is a volume standing at a place in the world, marched through with the same noise and lit
// by the same sun, sky and haze as the game's own clouds (src/shaders/clouds.js), so that it sits
// in the picture as weather and not as an effect. It is a veil: drawn over the finished scene and
// then filtered with it. Nothing is drawn, and nothing is paid, when no mass is in the picture.
//
// A mass: { kind, seed, x, y, z, r, tall, density, lean: [x, z], glow, dark, crown, rain, boil, flash: [x, y, z, power] }
//   kind 0  a storm cell: (x, y, z) the middle of its flat underside, r the reach of its body
//           (the anvil spreads wider), tall from the underside to the top. Rain hangs under it.
//   kind 1  a column: (x, y, z) its foot, r the reach of its umbrella, tall its height.
import { program, fullscreen } from '../../gl/gl.js';
import { COMMON } from '../../shaders/common.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../../shaders/atmosphere.js';
import { WEATHER_GLSL, LIGHT_GLSL } from '../../shaders/world.js';
import { FROXEL_LOOKUP_GLSL } from '../../shaders/froxels.js';

export const MASSES = 6;
// How far past its reach a storm's anvil may spread, and a column's umbrella: the bounds marched.
const BOUND = [3.25, 1.35];

const FS = `
${COMMON}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
${FROXEL_LOOKUP_GLSL}
uniform sampler3D uCloudBody;
uniform sampler3D uCloudDetail;
uniform sampler2D uSceneDist;
uniform vec2 uUvScale;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uFrame, uTime, uNight;
uniform int uMassCount;
uniform vec4 uMassA[${MASSES}];   // the middle of its foot (x, y, z), and how far it reaches
uniform vec4 uMassB[${MASSES}];   // how tall, which kind, how thick, a number of its own
uniform vec4 uMassC[${MASSES}];   // how far its top is carried downwind (x, z), its darkness, the glow at its foot
uniform vec4 uMassD[${MASSES}];   // how far its crown has spread (0 to 1), how much rain hangs under it, how fast it boils
uniform vec4 uMassF[${MASSES}];   // a fire inside it: where, and how bright
in vec2 vUv;
out vec4 oColor;

float hgPhase(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}

// How much of a mass stands at a point before the noise breaks it up: 0 outside it. q is the
// point from the middle of the foot, h its height through the mass. rainy: it is the rain under
// a storm, not the cloud.
float gEnv = 0.0;
float bodyOf(int i, vec3 q, out float h, out float rainy) {
  float R = uMassA[i].w, H = uMassB[i].x;
  vec2 lean = uMassC[i].xy;
  h = q.y / H;
  rainy = 0.0;
  if (uMassB[i].y < 0.5) {
    if (h > 1.0) return 0.0;
    if (h < 0.0) {
      rainy = 1.0;
      float r = length(q.xz);
      return (1.0 - smoothstep(R * 0.35, R * 1.05, r)) * smoothstep(0.0, 0.02, -h) * uMassD[i].y;
    }
    // A broad dark foot, a tower drawn in a little at the waist, and a crown that spreads into
    // an anvil which the wind carries on ahead of it.
    float crown = uMassD[i].x;
    vec2 c = lean * smoothstep(0.5, 1.0, h) * crown;
    vec2 o = q.xz - c;
    // The anvil is longer downwind than it is wide.
    vec2 w = normalize(lean + vec2(1e-4, 0.0));
    float along = dot(o, w), across = dot(o, vec2(-w.y, w.x));
    float spread = smoothstep(0.62, 0.9, h) * crown;
    float r = length(vec2(along / mix(1.0, 1.25, spread), across));
    float waist = mix(1.42, 1.08, smoothstep(0.0, 0.4, h)) + 0.08 * smoothstep(0.4, 0.62, h);
    float rad = R * mix(waist, 2.05, spread * spread);
    // The top: a dome over the updraft, falling away to the anvil's thin edge.
    float top = mix(1.0 - 0.35 * smoothstep(0.0, 1.0, r / R), 0.95 - 0.1 * smoothstep(0.4, 1.9, r / R), crown);
    return (1.0 - smoothstep(rad * 0.35, rad * 1.2, r)) * (1.0 - smoothstep(top - 0.14, top, h)) * smoothstep(-0.004, 0.02, h);
  }
  if (h < 0.0 || h > 1.0) return 0.0;
  // A stem that widens as it climbs and is bent downwind, under an umbrella where it stalls.
  vec2 c = lean * h * h;
  float r = length(q.xz - c);
  float cap = smoothstep(0.5, 0.86, h) * uMassD[i].x;
  float rad = R * mix(0.14 + 0.26 * h, 1.0, cap * cap);
  return (1.0 - smoothstep(rad * 0.3, rad * 1.2, r)) * (1.0 - smoothstep(0.84, 1.0, h)) * smoothstep(0.0, 0.03, h);
}

float densityAt(int i, vec3 p, float lod, bool fine, out float h, out float rainy) {
  vec4 A = uMassA[i], B = uMassB[i];
  bool storm = B.y < 0.5;
  float env = bodyOf(i, p - A.xyz, h, rainy);
  gEnv = env;
  if (env <= 0.002) return 0.0;
  if (rainy > 0.5) {
    // Slanting streaks, thin enough to see the land through.
    vec3 s = vec3(p.x + p.y * 0.3, p.y * 0.05 + uTime * 9.0, p.z + p.y * 0.2) / 1700.0;
    float streak = textureLod(uCloudBody, s + B.w, lod).r;
    // It falls in curtains, not as one grey block.
    float curtain = textureLod(uCloudBody, vec3(p.x + p.y * 0.3, 0.0, p.z + p.y * 0.2) / 3900.0 + B.w * 1.9, 1.0).g;
    return env * smoothstep(0.5, 0.92, streak) * smoothstep(0.45, 0.8, curtain) * 0.075 * B.z;
  }
  float scale = storm ? 5600.0 : max(A.w * 1.7, 380.0);
  float boil = uMassD[i].z;
  // A storm's body turns over slowly; a column boils upward.
  vec3 drift = storm ? vec3(uTime * 4.0, -uTime * 9.0, uTime * 2.5) : vec3(0.0, -uTime * boil, 0.0);
  vec4 n = textureLod(uCloudBody, (p + drift) / scale + B.w * 0.371, lod);
  vec4 m = textureLod(uCloudBody, (p + drift * 1.3) / (scale * 0.43) + B.w * 0.77, lod);
  // Heaps upon heaps: the outline is pushed in and out by a good part of its own width.
  float puff = (n.r * 0.55 + n.g * 0.45) * 0.6 + (m.r * 0.5 + m.g * 0.5) * 0.4;
  float field = env + (puff - 0.66) * (storm ? 1.9 : 1.5) - 0.5;
  if (field <= -0.2) return 0.0;
  if (fine) {
    // Cauliflower on every heap: small hard lumps all over the face of it.
    vec3 f = textureLod(uCloudDetail, (p + drift * 1.6) / (scale * 0.2) + n.gbr * 0.2, max(lod - 0.3, 0.0)).rgb;
    field += ((f.r * 0.6 + f.g * 0.28 + f.b * 0.12) - 0.55) * (storm ? 0.42 : 0.34);
  }
  // The crown of a storm frays into ice; the rest of it is hard-edged.
  float d = field / (storm ? mix(0.13, 0.3, smoothstep(0.66, 0.95, h)) : 0.14);
  return clamp(d, 0.0, 1.0) * B.z;
}

// The stretch of a ray that lies within a mass's bounds.
bool spanOf(int i, vec3 ro, vec3 rd, out float t0, out float t1) {
  vec4 A = uMassA[i], B = uMassB[i];
  bool storm = B.y < 0.5;
  vec2 lean = uMassC[i].xy;
  float rb = A.w * (storm ? ${BOUND[0].toFixed(2)} : ${BOUND[1].toFixed(2)}) + length(lean) * 0.5;
  float y0 = storm ? min(A.y, 0.0) : A.y, y1 = A.y + B.x;
  vec2 o = ro.xz - (A.xz + lean * 0.5);
  float a = dot(rd.xz, rd.xz), b = dot(o, rd.xz), c = dot(o, o) - rb * rb;
  t0 = 0.0; t1 = 1e9;
  if (a > 1e-8) {
    float disc = b * b - a * c;
    if (disc <= 0.0) return false;
    float s = sqrt(disc);
    t0 = (-b - s) / a; t1 = (-b + s) / a;
  } else if (c > 0.0) return false;
  if (abs(rd.y) > 1e-6) {
    float ta = (y0 - ro.y) / rd.y, tb = (y1 - ro.y) / rd.y;
    t0 = max(t0, min(ta, tb)); t1 = min(t1, max(ta, tb));
  } else if (ro.y < y0 || ro.y > y1) return false;
  t0 = max(t0, 0.0);
  return t1 > t0;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 ro = uCamPos;
  float scene = abs(texture(uSceneDist, vUv * uUvScale).r);
  float jitter = ign(gl_FragCoord.xy, mod(uFrame, 8.0));

  bool dayKey = uSunDir.y > -0.06;
  vec3 key = dayKey ? uSunDir : uMoonDir;
  float nu = dot(rd, key);
  float phase = mix(hgPhase(nu, 0.62), hgPhase(nu, -0.2), 0.32) + hgPhase(nu, 0.86) * 0.1;
  vec3 skyUp = skyLight(vec3(0.0, 1.0, 0.0)) / PI;
  vec3 skyDown = skyLight(vec3(0.0, -1.0, 0.0)) / PI;

  vec3 total = vec3(0.0);
  float clear = 1.0;
  bool any = false;
  // Farthest first: each is laid over what is behind it.
  for (int i = 0; i < ${MASSES}; i++) {
    if (i >= uMassCount) break;
    float t0, t1;
    if (!spanOf(i, ro, rd, t0, t1)) continue;
    t1 = min(t1, scene);
    if (t1 <= t0) continue;
    vec4 A = uMassA[i], B = uMassB[i], C = uMassC[i], F = uMassF[i];
    bool storm = B.y < 0.5;
    float sigma = storm ? 0.02 : 0.05 * clamp(420.0 / A.w, 0.25, 1.6);
    // Long strides through the empty air about it, short ones inside it.
    float stride = clamp((t1 - t0) / 14.0, 60.0, 520.0);
    // The first stride is begun at a different place in each pixel and each frame: a thin edge of
    // the mass that a long stride would step over in one row of the picture and catch in the next
    // is then caught in a share of the frames, and the filter makes a soft edge of it, not dashes.
    float t = t0 + stride * jitter, tEmpty = t0;
    vec3 light = vec3(0.0);
    float through = 1.0, weighted = 0.0;
    vec3 keyLow = dayKey ? sunLight(A.y) : uMoonLight * 1.4;
    vec3 keyHigh = dayKey ? sunLight(A.y + B.x) : uMoonLight * 1.65;
    bool inside = false;
    for (int s = 0; s < 84; s++) {
      if (t >= t1 || through < 0.02) break;
      float fine = storm ? clamp(t * 0.0095, 36.0, 210.0) : clamp(max(t * 0.0095, A.w * 0.03), 6.0, 200.0);
      float lod = clamp(log2(max(t, 1.0) / 2600.0), 0.0, 4.0);
      bool detail = t < 17000.0;
      vec3 p = ro + rd * t;
      float h, rainy;
      float d = densityAt(i, p, lod, detail, h, rainy);
      if (d <= 0.0005) {
        inside = false;
        tEmpty = t;
        t += gEnv > 0.002 ? fine : max(stride, fine);
        continue;
      }
      if (!inside) {
        inside = true;
        if (rainy < 0.5 && t > tEmpty) {
          // Come in from the empty air: find the face of it, so that it stands where it stands
          // whichever frame looks, and take the first sample just behind it.
          float lo = tEmpty, hi = t;
          for (int k = 0; k < 4; k++) {
            float mid = 0.5 * (lo + hi), hh, rr;
            if (densityAt(i, ro + rd * mid, lod, detail, hh, rr) > 0.0005) hi = mid; else lo = mid;
          }
          t = hi + fine * 0.5 * jitter;
          p = ro + rd * t;
          d = densityAt(i, p, lod, detail, h, rainy);
        }
      }
      float dt = rainy > 0.5 ? fine * 2.4 : fine;
      d *= smoothstep(0.0, 240.0, t);
      if (d > 0.0005) {
        float tau = 0.0, reach = storm ? 110.0 : max(A.w * 0.12, 14.0), at = 0.0;
        for (int k = 0; k < 4; k++) {
          at += reach;
          float hh, rr;
          tau += densityAt(i, p + key * (at - reach * 0.5), lod + 0.5 + float(k) * 0.5, false, hh, rr) * reach;
          reach *= 2.1;
        }
        tau *= sigma * 0.8;
        float hc = clamp(h, 0.0, 1.0);
        float sun = exp(-tau) * phase + exp(-tau * 0.27) * mix(phase, 1.0 / (4.0 * PI), 0.62) * 0.46 + exp(-tau * 0.07) * 0.028;
        float powder = 1.0 - 0.52 * exp(-tau * 2.1) * clamp(0.65 - nu, 0.0, 1.0);
        vec3 amb = mix(skyDown * 0.85 + skyUp * 0.18, skyUp * 1.18, pow(hc, 0.75)) * (1.0 - d * 0.35);
        vec3 lit = mix(keyLow, keyHigh, hc) * sun * powder * 2.35 + amb * 0.9;
        // A storm is dark underneath and bright at its crown; ash is dark all through.
        vec3 tint = storm ? mix(vec3(0.3, 0.3, 0.33), vec3(1.0, 0.99, 0.97), smoothstep(0.0, 0.5, hc)) * mix(1.0, 0.62, C.z * (1.0 - smoothstep(0.0, 0.3, hc)))
                          : mix(vec3(0.17, 0.145, 0.13), vec3(0.4, 0.37, 0.345), smoothstep(0.15, 0.95, hc)) * (1.0 - 0.5 * C.z);
        if (rainy > 0.5) tint = vec3(0.3, 0.34, 0.42);
        lit *= tint;
        // The fire inside it.
        vec3 toFire = F.xyz - p;
        lit += vec3(0.62, 0.74, 1.0) * F.w * 52.0 / (1.0 + dot(toFire, toFire) / (A.w * A.w * 0.045));
        // And what burns at its foot.
        lit += vec3(1.0, 0.3, 0.06) * C.w * 30.0 * exp(-hc * 8.0);
        float step_ = exp(-d * sigma * dt);
        light += through * lit * (1.0 - step_);
        weighted += through * (1.0 - step_) * t;
        through *= step_;
      }
      t += dt;
    }
    float cover = 1.0 - through;
    if (cover < 0.004) continue;
    // The air between here and there, as it lies on everything else at that distance.
    vec3 inScatter, trans;
    sampleFroxelAerial(vUv, weighted / cover, inScatter, trans);
    light = light * trans + inScatter * cover;
    total = light + total * through;
    clear *= through;
    any = true;
  }
  if (!any) discard;
  oColor = vec4(total, 1.0 - clear);
}`;

export class SkyMass {
  /** @param {WebGL2RenderingContext} gl @param {any} renderer the game's renderer (for its haze) */
  constructor(gl, renderer) {
    this.gl = gl;
    this.renderer = renderer;
    this.program = program(gl, 'living-skymass', null, FS);
    /** @type {any[]} */
    this.masses = [];
    this.A = new Float32Array(MASSES * 4);
    this.B = new Float32Array(MASSES * 4);
    this.C = new Float32Array(MASSES * 4);
    this.D = new Float32Array(MASSES * 4);
    this.F = new Float32Array(MASSES * 4);
    this.drawn = 0;       // how many masses the last frame drew
    this.off = false;     // for measuring: draw nothing
  }

  /** The masses standing in the world this frame. @param {any[]} masses */
  set(masses) { this.masses = masses; }

  draw(frame, view, dist) {
    const { gl } = this;
    this.drawn = 0;
    if (this.off || view.submerged || !this.masses.length) return;
    const cam = view.camera, eye = cam.pos;
    const shown = [];
    for (const m of this.masses) {
      if (!(m.density > 0.01) || !(m.r > 1) || !(m.tall > 1)) continue;
      // Left out when the whole of it is behind the eye.
      const lean = Math.hypot(m.lean?.[0] ?? 0, m.lean?.[1] ?? 0);
      const cx = m.x + (m.lean?.[0] ?? 0) * 0.5, cz = m.z + (m.lean?.[1] ?? 0) * 0.5, cy = m.y + m.tall * 0.5;
      const reach = Math.hypot(m.r * BOUND[m.kind === 0 ? 0 : 1] + lean * 0.5, m.tall * 0.5 + (m.kind === 0 ? m.y : 0));
      const to = [cx - eye[0], cy - eye[1], cz - eye[2]];
      const ahead = to[0] * cam.forward[0] + to[1] * cam.forward[1] + to[2] * cam.forward[2];
      if (ahead < -reach) continue;
      shown.push({ m, far: Math.hypot(to[0], to[1], to[2]) });
    }
    if (!shown.length) return;
    shown.sort((a, b) => b.far - a.far);
    const list = shown.slice(-MASSES);
    this.A.fill(0); this.B.fill(0); this.C.fill(0); this.D.fill(0); this.F.fill(0);
    list.forEach(({ m }, i) => {
      this.A.set([m.x, m.y, m.z, m.r], i * 4);
      this.B.set([m.tall, m.kind, m.density, ((m.seed ?? 0) % 997) / 997], i * 4);
      this.C.set([m.lean?.[0] ?? 0, m.lean?.[1] ?? 0, m.dark ?? (m.kind === 0 ? 1 : 0), m.glow ?? 0], i * 4);
      this.D.set([m.crown ?? 1, m.rain ?? (m.kind === 0 ? 1 : 0), m.boil ?? Math.max(m.r * 0.09, 14), 0], i * 4);
      if (m.flash) this.F.set(m.flash, i * 4);
    });
    this.drawn = list.length;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.program.use(frame, this.renderer.froxels.uniforms, {
      uSceneDist: dist, uMassCount: list.length, uMassA: this.A, uMassB: this.B, uMassC: this.C, uMassD: this.D, uMassF: this.F,
    });
    fullscreen(gl);
    gl.disable(gl.BLEND);
  }
}
