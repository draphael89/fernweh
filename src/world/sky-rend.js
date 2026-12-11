// Sky rending: tearing wide rifts clean through the volumetric cloud deck, with curled sunlit
// rims that drift with the wind (uWind) and heal over ~3 minutes. Temporary: never saved and
// never counted against EDITS_MAX.
//
// One field, many readers: markedSkyRend() modifies coverageAt(vec2 p) in WEATHER_GLSL under
// ?sandbox, so the volumetric cloud march, cloud probe, ground cloudShadow(), tree/grass shadows,
// and sea cloud reflections all read the exact same drifting rift. markedCloudSteady() adds
// reactive history rejection in CLOUD_STEADY_FS so torn clouds never ghost or smear.
import { clamp, smoothstep } from '../core/math.js';
import { EDITS_ON, moved } from './edits.js';

export const SKY_REND = {
  max: 8,             // concurrent temporary cloud rifts
  openTime: 0.45,     // seconds to tear a rift fully open behind the crack front
  holdTime: 26.0,     // seconds a rift holds full width before slowly closing
  life: 185.0,        // seconds (~3 min) to drift and heal back to normal sky
  crackSpeed: 6500,   // speed the tear zips across the cloud deck, m/s
  minHalf: 740,       // narrowest rift half-width at cloud altitude, m
  maxHalf: 1480,      // widest rift half-width for a hard swipe, m
  reactTime: 3.5,     // seconds of full reactive history rejection after a break
};

// Script mirror of skyRendMod() in SKY_REND_GLSL: modifies cloud coverage (0..1) at world xz.
export function skyRendMod(x, z, t, wind, baseCov) {
  let cov = baseCov;
  const qx = x + wind[0], qz = z + wind[1];
  for (let i = 0; i < skyRend.list.length; i++) {
    const r = skyRend.list[i];
    const abx = r.bMat[0] - r.aMat[0], abz = r.bMat[1] - r.aMat[1];
    const len = Math.max(Math.hypot(abx, abz), 1e-3);
    const ux = abx / len, uz = abz / len;
    const vx = qx - r.aMat[0], vz = qz - r.aMat[1];
    const s = vx * ux + vz * uz;
    const d = Math.abs(-vx * uz + vz * ux);
    const past = Math.max(-s, s - len, 0);
    const age = t - r.t0 - clamp(s, 0, len) / SKY_REND.crackSpeed;
    if (age <= 0 || age > SKY_REND.life) continue;

    // Organic wispy vapor edge wobble along the rift walls.
    const wob = Math.sin(s * 0.0020 + r.t0) * 130.0 + Math.sin(s * 0.0058 - r.t0 * 1.7) * 58.0;
    const dist = Math.max(0, Math.hypot(past, d) + wob * smoothstep(0, r.half * 0.4, d));
    const open = smoothstep(0, SKY_REND.openTime, age);
    const heal = 1.0 - smoothstep(SKY_REND.holdTime, SKY_REND.life, age);
    const strength = open * heal;
    const W = r.half * open * (0.22 + 0.78 * heal);

    // Core cleared clean to blue sky (< 0.02); displaced vapor piles into thick bright rims.
    const clear = smoothstep(W * 0.62, W * 1.15, dist);
    cov *= 1.0 - (1.0 - clear) * strength;
    const rim = Math.exp(-(((dist - W * 1.38) / Math.max(W * 0.44, 1.0)) ** 2)) * strength;
    cov = clamp(cov + rim * 0.36 * smoothstep(0.03, 0.22, baseCov), 0, 1);
  }
  return cov;
}

const srA = new Float32Array(SKY_REND.max * 4);
const srB = new Float32Array(SKY_REND.max * 4);

export const skyRend = {
  list: [],
  reactUntil: -999,
  flashFrames: 0,
  uniforms: {
    uSkyRendA: srA,
    uSkyRendB: srB,
    uSkyRendCount: 0,
    uSkyTime: 0,
    uSkyReact: 0,
    uSkyFlash: 0,
  },
  get active() { return EDITS_ON && this.list.length > 0; },

  pack() {
    srA.fill(0); srB.fill(0);
    const n = Math.min(this.list.length, SKY_REND.max);
    for (let i = 0; i < n; i++) {
      const r = this.list[i];
      srA.set([r.aMat[0], r.aMat[1], r.bMat[0], r.bMat[1]], i * 4);
      srB.set([r.t0, r.force, r.half, 0], i * 4);
    }
    this.uniforms.uSkyRendCount = n;
  },

  // Add a cloud rift anchored in cloud-drifting coordinates (p + wind0) so it drifts with uWind.
  add(a, b, t0, force = 1, wind0 = [0, 0]) {
    const half = clamp(720 + 480 * force, SKY_REND.minHalf, SKY_REND.maxHalf);
    if (this.list.length >= SKY_REND.max) this.list.shift();
    const rec = {
      a: [a[0], a[1]], b: [b[0], b[1]],
      aMat: [a[0] + wind0[0], a[1] + wind0[1]],
      bMat: [b[0] + wind0[0], b[1] + wind0[1]],
      wind0: [wind0[0], wind0[1]],
      t0, force, half,
    };
    this.list.push(rec);
    this.reactUntil = Math.max(this.reactUntil, t0 + SKY_REND.reactTime);
    this.flashFrames = 2;
    this.uniforms.uSkyTime = t0;
    this.uniforms.uSkyReact = 1.0;
    this.uniforms.uSkyFlash = 1.0;
    this.pack();
    return rec;
  },

  step(t) {
    this.uniforms.uSkyTime = t;
    let dirty = false;
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (t - this.list[i].t0 > SKY_REND.life || t < this.list[i].t0 - 2) {
        this.list.splice(i, 1);
        dirty = true;
      }
    }
    if (dirty) this.pack();
    if (!this.list.length) {
      this.uniforms.uSkyReact = 0;
      this.uniforms.uSkyFlash = 0;
      return;
    }
    const rem = this.reactUntil - t;
    this.uniforms.uSkyReact = rem > 0 ? 1.0 : 0.35;
    if (this.flashFrames > 0) {
      this.uniforms.uSkyFlash = 1.0;
    } else {
      this.uniforms.uSkyFlash = 0.0;
    }
  },

  // Called once per rendered frame by Clouds.render() so flashFrames counts rendered frames.
  onFrame() {
    if (this.flashFrames > 0) {
      this.flashFrames--;
      this.uniforms.uSkyFlash = this.flashFrames > 0 ? 1.0 : 0.0;
    }
  },

  clear() {
    this.list.length = 0;
    this.reactUntil = -999;
    this.flashFrames = 0;
    this.uniforms.uSkyReact = 0;
    this.uniforms.uSkyFlash = 0;
    this.pack();
  },
};

export const SKY_REND_GLSL = `
uniform vec4 uSkyRendA[${SKY_REND.max}];
uniform vec4 uSkyRendB[${SKY_REND.max}];
uniform int uSkyRendCount;
uniform float uSkyTime;

float skyRendMod(vec2 p, float baseCov) {
  if (uSkyRendCount <= 0) return baseCov;
  float cov = baseCov;
  vec2 q = p + uWind;
  for (int i = 0; i < ${SKY_REND.max}; i++) {
    if (i >= uSkyRendCount) break;
    vec4 A = uSkyRendA[i], B = uSkyRendB[i];
    vec2 ab = A.zw - A.xy;
    float len = max(length(ab), 1e-3);
    vec2 u = ab / len, v = q - A.xy;
    float s = dot(v, u), d = abs(-v.x * u.y + v.y * u.x);
    float past = max(max(-s, s - len), 0.0);
    float age = uSkyTime - B.x - clamp(s, 0.0, len) / ${SKY_REND.crackSpeed.toFixed(1)};
    if (age <= 0.0 || age > ${SKY_REND.life.toFixed(1)}) continue;
    float halfW = B.z;
    float wob = sin(s * 0.0020 + B.x) * 130.0 + sin(s * 0.0058 - B.x * 1.7) * 58.0;
    float dist = max(0.0, length(vec2(past, d)) + wob * smoothstep(0.0, halfW * 0.4, d));
    float open = smoothstep(0.0, ${SKY_REND.openTime.toFixed(2)}, age);
    float heal = 1.0 - smoothstep(${SKY_REND.holdTime.toFixed(1)}, ${SKY_REND.life.toFixed(1)}, age);
    float strength = open * heal;
    float W = halfW * open * (0.22 + 0.78 * heal);
    float clear = smoothstep(W * 0.62, W * 1.15, dist);
    cov *= 1.0 - (1.0 - clear) * strength;
    float rDist = (dist - W * 1.38) / max(W * 0.44, 1.0);
    float rim = exp(-rDist * rDist) * strength;
    cov = clamp(cov + rim * 0.36 * smoothstep(0.03, 0.22, baseCov), 0.0, 1.0);
  }
  return cov;
}
`;

// Inject skyRendMod() into coverageAt() in any shader that includes WEATHER_GLSL (marked ?sandbox only).
// coverageAt() and the clouds' steadying pass are src/shaders/'s, other hands' to change
// (docs/unbound.md, "Lines a splice hangs on"). coverageAt() is found by its name and its last
// line, `return <the cover>;`, whatever that returns, and the rift is laid over what it returns.
export function markedSkyRend(src) {
  const whole = /\nfloat coverageAt\(vec2 p\) \{\n((?:[^\n]*\n)*?)  return ([^\n]*);\n\}/g;
  const found = [...src.matchAll(whole)];
  if (found.length !== 1) throw moved('sky-rend', 'coverageAt()', 'src/shaders/world.js');
  const [all, body, cover] = found[0];
  return src.replace(all, () => `\n${SKY_REND_GLSL}float coverageAt(vec2 p) {\n${body}  return skyRendMod(p, ${cover});\n}`);
}

// Reactive history rejection for CLOUD_STEADY_FS so freshly torn cloud rifts clear in <= 6 frames
// with zero temporal ghosting (marked ?sandbox only). The pass's last line is found by its shape,
// `oColor = mix(past, cur, <how much of the new>);`, and what its owner wrote there is kept as
// the weight when nothing has been torn.
export function markedCloudSteady(src) {
  const head = 'uniform float uReset;';
  const tail = [...src.matchAll(/\n  oColor = mix\(past, cur, ([^\n]*)\);\n/g)];
  if (src.split(head).length !== 2 || tail.length !== 1) throw moved('sky-rend', 'CLOUD_STEADY_FS', 'src/shaders/clouds.js');
  src = src.replace(head, `${head}\nuniform float uSkyReact, uSkyFlash;`);
  src = src.replace(tail[0][0], () => `
  float baseW = ${tail[0][1]};
  float delta = abs(past.a - cur.a) + length(past.rgb - cur.rgb) * 0.5;
  float reject = max(uSkyFlash, smoothstep(0.025, 0.11, delta) * uSkyReact);
  oColor = mix(past, cur, mix(baseW, 0.96, reject));
`);
  return src;
}
