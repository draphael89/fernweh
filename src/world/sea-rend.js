// Sea rending (parting the sea down to the seabed with Ritter shallow-water dam-break closing
// and radiating wave trains) plus persistent coastal breaches (advancing foaming bore) and dry
// inland pits below y = 0.
//
// One field, many readers: seaRendEval() runs identically in script (flight clearance, swimming,
// surfaceAt, judges) and in the marked ?sandbox composite shader (SEA_REND_GLSL). Temporary sea
// rends are never saved and never count against EDITS_MAX.
import { clamp, smoothstep } from '../core/math.js';
import { EDITS_ON, edits, moved } from './edits.js';

export const SEA_REND = {
  max: 8,             // concurrent temporary sea rends
  maxBreach: 8,       // persistent coastal breaches / dry inland pits synced from edits
  maxSplash: 8,       // boulder-into-sea splash rings
  gravity: 9.81,      // m/s^2 for shallow-water wave speed c = sqrt(g * h)
  openTime: 0.42,     // seconds for the blade to tear the trench open to the bed
  holdBase: 1.85,     // base hold time at full width before dam-break collapse (scaled by force), s
  crackSpeed: 3200,   // speed the parting zips along the cut line, m/s
  life: 52.0,         // seconds until radiating swell fully dies away
  boreMult: 2.1,      // coastal breach bore speed multiplier over sqrt(g * depth)
  minLength: 40,      // minimum sea stroke length, m
  maxLength: 3200,    // maximum sea stroke length, m
};

// Distance and along-coordinate to segment (ax, az) -> (bx, bz).
function segCoords(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az, len = Math.max(Math.hypot(abx, abz), 1e-3);
  const ux = abx / len, uz = abz / len;
  const qx = px - ax, qz = pz - az;
  const s = qx * ux + qz * uz;
  const d = Math.abs(-qx * uz + qz * ux);
  const past = Math.max(-s, s - len, 0);
  return { s, d, past, r: Math.hypot(past, d), len };
}

// Evaluate one temporary sea rend at (x, z, t) over seabed depth `bedDepth` (> 0).
// Matches SEA_REND_GLSL bit-for-bit in structure and constants.
export function evalOneSeaRend(x, z, t, bedDepth, sr) {
  const sc = segCoords(x, z, sr.a[0], sr.a[1], sr.b[0], sr.b[1]);
  const sClamped = clamp(sc.s, 0, sc.len);
  const age = t - sr.t0 - sClamped / SEA_REND.crackSpeed;
  if (age <= 0 || age > SEA_REND.life) return { y: 0, dry: 0, foam: 0, active: 0 };

  const H = clamp(sr.depth > 0.5 ? sr.depth : bedDepth, 2.0, 55.0);
  const c = Math.sqrt(SEA_REND.gravity * H);
  const W0 = sr.half;
  const force = sr.force;
  const openFrac = smoothstep(0, SEA_REND.openTime, age);
  const tHold = SEA_REND.openTime + SEA_REND.holdBase * (0.65 + 0.55 * force);
  const cIn = Math.max(c * 1.18, 12.5);
  const tClose = Math.max(0, age - tHold);
  const wGap = Math.max(0, W0 * openFrac - tClose * cIn);
  const tCollide = tHold + W0 / cIn;

  // 1. Inside the parted trench: water swept completely down to the seabed!
  const wallBase = clamp((5.5 + 0.36 * H) * (0.76 + 0.32 * force), 5.5, 22.0);
  const wallFade = Math.exp(-Math.max(0, age - tCollide) / 3.0);
  const wallH = wallBase * openFrac * wallFade;
  const wallW = 42.0 + 0.72 * W0;

  let y = 0, dry = 0, foam = 0;
  const r = sc.r;
  if (wGap > 0.5 && r < wGap) {
    // Smooth ultra-steep concave toe in the last 7 m before the wall rim.
    const toe = smoothstep(Math.max(0, wGap - 8.0), wGap, r);
    const bedY = -Math.max(bedDepth, 0.5) - 1.5;
    y = bedY + (wallH * 0.82 - bedY) * (toe * toe * toe);
    dry = 1.0 - smoothstep(Math.max(0, wGap - 6.0), wGap - 1.0, r);
    foam = toe * 0.85;
  } else {
    // 2. Towering foaming water wall on either side of the gap.
    if (wallH > 0.05) {
      const dr = Math.max(0, r - wGap);
      const u = dr / wallW;
      if (u < 2.4) {
        const crest = Math.exp(-(((dr - 9.0) / (13.0 + 0.22 * W0)) ** 2));
        const shoulder = Math.exp(-u * u * 1.5) * 0.52;
        const hWall = wallH * (crest * 0.88 + shoulder * 0.35);
        y += hWall;
        // Concentrate foam sharply on the breaking curl lip, leaving deep translucent turquoise wall faces.
        const lip = Math.exp(-(((dr - 5.0) / 8.5) ** 2));
        foam = Math.max(foam, clamp(lip * (0.55 + 0.35 * openFrac) * wallFade, 0, 0.9));
      }
    }
    // 3. Centerline collision spray ridge when the two collapsing walls slam together.
    if (age >= tCollide - 0.15 && age < tCollide + 5.5) {
      const dtC = age - tCollide;
      const envT = Math.exp(-(((dtC - 0.45) / 1.05) ** 2));
      const envR = Math.exp(-((r / (20.0 + 0.25 * W0)) ** 2));
      const plume = wallBase * 1.15 * envT * envR;
      y += plume;
      foam = Math.max(foam, clamp(envT * envR * 1.15, 0, 1));
    }
  }

  // 4. Outward-radiating shallow-water wave train climbing toward the shore.
  if (age > SEA_REND.openTime * 0.4) {
    const cOut = Math.max(c * 1.38, 16.0);
    const waveR = W0 + (age - SEA_REND.openTime * 0.4) * cOut;
    const dw = r - waveR;
    const packW = 54.0 + 16.0 * Math.sqrt(age);
    if (Math.abs(dw) < packW * 2.6) {
      const shoal = 1.0 + 0.35 * (1.0 - smoothstep(0.0, 5.0, bedDepth));
      const amp = clamp(3.6 + 0.14 * H, 3.0, 12.5) * (0.76 + 0.34 * force) * shoal / (1.0 + waveR / 440.0) * Math.exp(-age / 22.0);
      const env = Math.exp(-(((dw / packW) ** 2)));
      const osc = Math.cos(dw * 0.085);
      const wVal = amp * osc * env;
      if (dry < 0.5) {
        y += wVal;
        foam = Math.max(foam, clamp(Math.max(0, osc) * env * clamp(amp / 4.2, 0, 1) * 0.72, 0, 0.9));
      }
    }
  }

  return { y, dry, foam, active: 1 };
}

// Persistent coastal breach / dry inland pit check at (x, z, landH).
export function evalBreach(x, z, landH, br) {
  const sc = segCoords(x, z, br.a[0], br.a[1], br.b[0], br.b[1]);
  const padEnd = Math.min(br.half + 24, 90);
  if (sc.s < -padEnd || sc.s > sc.len + padEnd) return { suppress: 0, boreY: 0, foam: 0 };
  const wallW = br.half + Math.max(0, -landH) * 0.45 + 14.0;
  if (sc.d > wallW) return { suppress: 0, boreY: 0, foam: 0 };

  // Dry inland pit (mouth === -2): always dry below y = 0 inside its cut footprint.
  if (br.mouth < -1.5) {
    return { suppress: landH < 0.1 ? 1 : 0, boreY: 0, foam: 0 };
  }
  // Coastal breach: floods from mouth (-1: end a, +1: end b, +2: both ends) up to br.reached.
  const fromMouth = br.mouth > 1.5
    ? Math.min(Math.max(sc.s, 0), Math.max(sc.len - sc.s, 0))
    : br.mouth < 0 ? Math.max(sc.s, 0) : Math.max(sc.len - sc.s, 0);
  const reached = br.reached;
  if (reached >= sc.len - 2.0) return { suppress: 0, boreY: 0, foam: 0 };
  if (fromMouth > reached + 10.0) return { suppress: 1, boreY: 0, foam: 0 };
  const nearFront = Math.exp(-(((fromMouth - reached) / 14.0) ** 2));
  const boreH = clamp(2.8 + br.depth * 0.14, 2.8, 9.0) * nearFront;
  const suppress = smoothstep(reached - 2.0, reached + 10.0, fromMouth);
  return { suppress, boreY: boreH, foam: clamp(nearFront * 1.1, 0, 1) };
}

const srA = new Float32Array(SEA_REND.max * 4);
const srB = new Float32Array(SEA_REND.max * 4);
const brA = new Float32Array(SEA_REND.maxBreach * 4);
const brB = new Float32Array(SEA_REND.maxBreach * 4);
const spA = new Float32Array(SEA_REND.maxSplash * 4);

export const seaRend = {
  list: [],          // temporary sea rends: { a, b, t0, force, half }
  breaches: [],      // persistent breaches & dry pits synced from edits.list: { edit, a, b, half, mouth, reached, depth, speed }
  splashes: [],      // boulder-into-sea splashes: { x, z, t0, strength }
  lastEditVersion: -1,
  uniforms: {
    uSeaRendA: srA, uSeaRendB: srB, uSeaRendCount: 0,
    uBreachA: brA, uBreachB: brB, uBreachCount: 0,
    uSplashA: spA, uSplashCount: 0,
  },
  get active() { return EDITS_ON && (this.list.length > 0 || this.breaches.length > 0 || this.splashes.length > 0); },

  pack() {
    srA.fill(0); srB.fill(0);
    const n = Math.min(this.list.length, SEA_REND.max);
    for (let i = 0; i < n; i++) {
      const r = this.list[i];
      srA.set([r.a[0], r.a[1], r.b[0], r.b[1]], i * 4);
      srB.set([r.t0, r.force, r.half, r.depth || 0], i * 4);
    }
    this.uniforms.uSeaRendCount = n;

    brA.fill(0); brB.fill(0);
    const nb = Math.min(this.breaches.length, SEA_REND.maxBreach);
    for (let i = 0; i < nb; i++) {
      const b = this.breaches[i];
      brA.set([b.a[0], b.a[1], b.b[0], b.b[1]], i * 4);
      brB.set([b.half, b.mouth, b.reached, b.depth], i * 4);
    }
    this.uniforms.uBreachCount = nb;

    spA.fill(0);
    const ns = Math.min(this.splashes.length, SEA_REND.maxSplash);
    for (let i = 0; i < ns; i++) {
      const s = this.splashes[i];
      spA.set([s.x, s.z, s.t0, s.strength], i * 4);
    }
    this.uniforms.uSplashCount = ns;
  },

  add(a, b, t0, force = 1, depth = 18) {
    const half = clamp(44 + 28 * force, 46, 94);
    if (this.list.length >= SEA_REND.max) this.list.shift();
    const rec = { a: [a[0], a[1]], b: [b[0], b[1]], t0, force, half, depth: clamp(depth, 2, 55) };
    this.list.push(rec);
    this.pack();
    return rec;
  },

  addSplash(x, z, t0, strength = 1) {
    if (this.splashes.length >= SEA_REND.maxSplash) this.splashes.shift();
    this.splashes.push({ x, z, t0, strength: clamp(strength, 0.3, 3.0) });
    this.pack();
  },

  // Sync persistent breaches & dry pits from edits.list (preserves live bore progress for existing edits).
  syncEdits() {
    if (this.lastEditVersion === edits.version) return;
    this.lastEditVersion = edits.version;
    const prevByEdit = new Map(this.breaches.map((b) => [b.edit, b]));
    const next = [];
    for (const e of edits.list) {
      if (!e.breach && !e.dryPit) continue;
      if (next.length >= SEA_REND.maxBreach) break;
      const old = prevByEdit.get(e);
      const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
      if (e.dryPit) {
        next.push({ edit: e, a: e.a, b: e.b, half: e.half, mouth: -2, reached: 0, depth: 10, len, speed: 0 });
      } else {
        const depth = Math.max(e.breach.depth || 6, 4);
        const speed = Math.max(18, Math.sqrt(SEA_REND.gravity * depth) * SEA_REND.boreMult);
        const reached = old ? old.reached : (e.breach.reached ?? 0);
        next.push({ edit: e, a: e.a, b: e.b, half: e.half, mouth: e.breach.mouth, reached, depth, len, speed });
      }
    }
    this.breaches = next;
    this.pack();
  },

  // Advance coastal breach bore fronts and prune expired temporary sea rends & splashes.
  step(t, dt = 1 / 120) {
    this.syncEdits();
    let dirty = false;
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (t - this.list[i].t0 > SEA_REND.life || t < this.list[i].t0 - 2) {
        this.list.splice(i, 1);
        dirty = true;
      }
    }
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      if (t - this.splashes[i].t0 > 12 || t < this.splashes[i].t0 - 2) {
        this.splashes.splice(i, 1);
        dirty = true;
      }
    }
    for (let i = 0; i < this.breaches.length; i++) {
      const b = this.breaches[i];
      if (b.mouth < -1.5 || b.reached >= b.len) continue;
      b.reached = Math.min(b.len, b.reached + b.speed * dt);
      if (b.edit.breach) b.edit.breach.reached = b.reached;
      dirty = true;
    }
    if (dirty) this.pack();
  },

  clear() {
    this.list.length = 0;
    this.splashes.length = 0;
    this.syncEdits();
    this.pack();
  },
};

// Shared query for JS readers (flight surfaceAt, swimming, judges): returns { y, dry, foam, active }.
export function seaRendAt(x, z, t, landH) {
  const bedDepth = Math.max(-landH, 0);
  let y = 0, dry = 0, foam = 0, active = 0;

  // Check persistent dry pits and coastal breaches first.
  for (let i = 0; i < seaRend.breaches.length; i++) {
    const r = evalBreach(x, z, landH, seaRend.breaches[i]);
    if (r.suppress > dry) dry = r.suppress;
    if (r.boreY > y) y = r.boreY;
    if (r.foam > foam) foam = r.foam;
    if (r.suppress > 0.01 || r.boreY > 0.01) active = 1;
  }

  // Check temporary sea rends.
  if (landH < 4.0 && seaRend.list.length) {
    let minDryY = 0, sumY = 0, anyDry = 0;
    for (let i = 0; i < seaRend.list.length; i++) {
      const r = evalOneSeaRend(x, z, t, bedDepth, seaRend.list[i]);
      if (!r.active) continue;
      active = 1;
      if (r.dry > 0.5) {
        anyDry = 1;
        minDryY = Math.min(minDryY, r.y);
      } else {
        sumY += r.y;
      }
      dry = Math.max(dry, r.dry);
      foam = Math.max(foam, r.foam);
    }
    y = anyDry ? minDryY : y + sumY;
  }

  // Add rock-into-sea splash rings.
  if (landH < 1.0 && seaRend.splashes.length) {
    for (let i = 0; i < seaRend.splashes.length; i++) {
      const sp = seaRend.splashes[i], age = t - sp.t0;
      if (age <= 0 || age > 11) continue;
      const d = Math.hypot(x - sp.x, z - sp.z);
      const R = age * 26.0;
      const plume = sp.strength * 7.5 * Math.exp(-(((age - 0.35) / 0.55) ** 2)) * Math.exp(-(((d / 14.0) ** 2)));
      const ring = sp.strength * 2.4 * Math.cos((d - R) * 0.22) * Math.exp(-(((d - R) / (16.0 + age * 4.0)) ** 2)) * Math.exp(-age * 0.32);
      if (dry < 0.5) {
        y += plume + ring;
        foam = Math.max(foam, clamp((plume * 0.16 + Math.max(0, ring) * 0.32), 0, 1));
        active = 1;
      }
    }
  }

  return { y, dry, foam, active };
}

// Effective water/land surface height for flight/body clearance (returns landH when sea is parted or dry pit).
export function seaRendSurfaceAt(x, z, t, landH) {
  if (!seaRend.active) return Math.max(landH, 0);
  const r = seaRendAt(x, z, t, landH);
  if (r.dry > 0.5) return landH;
  return Math.max(landH, r.y);
}

// ---------------------------------------------------------------- GLSL copy (exact parity with JS)

export const SEA_REND_GLSL = `
uniform vec4 uSeaRendA[${SEA_REND.max}];
uniform vec4 uSeaRendB[${SEA_REND.max}];
uniform int uSeaRendCount;
uniform vec4 uBreachA[${SEA_REND.maxBreach}];
uniform vec4 uBreachB[${SEA_REND.maxBreach}];
uniform int uBreachCount;
uniform vec4 uSplashA[${SEA_REND.maxSplash}];
uniform int uSplashCount;

// Returns vec4(waterY, dry, foam, active) — exact mirror of seaRendAt() in src/world/sea-rend.js.
vec4 seaRendAt(vec2 p, float t, float landH) {
  float bedDepth = max(-landH, 0.0);
  float y = 0.0, dry = 0.0, foam = 0.0, on = 0.0;

  for (int i = 0; i < ${SEA_REND.maxBreach}; i++) {
    if (i >= uBreachCount) break;
    vec4 A = uBreachA[i], B = uBreachB[i];
    vec2 ab = A.zw - A.xy;
    float len = max(length(ab), 1e-3);
    vec2 u = ab / len, q = p - A.xy;
    float s = dot(q, u), d = abs(-q.x * u.y + q.y * u.x);
    float padEnd = min(B.x + 24.0, 90.0);
    if (s < -padEnd || s > len + padEnd) continue;
    float wallW = B.x + max(0.0, -landH) * 0.45 + 14.0;
    if (d > wallW) continue;
    if (B.y < -1.5) {
      if (landH < 0.1) { dry = 1.0; on = 1.0; }
      continue;
    }
    float reached = B.z;
    if (reached >= len - 2.0) continue;
    float fromMouth = B.y > 1.5 ? min(max(s, 0.0), max(len - s, 0.0)) : (B.y < 0.0 ? max(s, 0.0) : max(len - s, 0.0));
    if (fromMouth > reached + 10.0) { dry = 1.0; on = 1.0; continue; }
    float fz = (fromMouth - reached) / 14.0;
    float nearFront = exp(-fz * fz);
    float boreH = clamp(2.8 + B.w * 0.14, 2.8, 9.0) * nearFront;
    float sup = smoothstep(reached - 2.0, reached + 10.0, fromMouth);
    dry = max(dry, sup);
    y = max(y, boreH);
    foam = max(foam, clamp(nearFront * 1.1, 0.0, 1.0));
    on = 1.0;
  }

  if (landH < 4.0 && uSeaRendCount > 0) {
    float minDryY = 0.0, sumY = 0.0, anyDry = 0.0;
    for (int i = 0; i < ${SEA_REND.max}; i++) {
      if (i >= uSeaRendCount) break;
      vec4 A = uSeaRendA[i], B = uSeaRendB[i];
      float H = clamp(B.w > 0.5 ? B.w : bedDepth, 2.0, 55.0);
      float c = sqrt(${SEA_REND.gravity.toFixed(2)} * H);
      float cIn = max(c * 1.18, 12.5);
      float cOut = max(c * 1.38, 16.0);
      vec2 ab = A.zw - A.xy;
      float len = max(length(ab), 1e-3);
      vec2 u = ab / len, q = p - A.xy;
      float s = dot(q, u), d = abs(-q.x * u.y + q.y * u.x);
      float past = max(max(-s, s - len), 0.0);
      float r = length(vec2(past, d));
      float age = t - B.x - clamp(s, 0.0, len) / ${SEA_REND.crackSpeed.toFixed(1)};
      if (age <= 0.0 || age > ${SEA_REND.life.toFixed(1)}) continue;
      on = 1.0;
      float force = B.y, W0 = B.z;
      float openFrac = smoothstep(0.0, ${SEA_REND.openTime.toFixed(2)}, age);
      float tHold = ${SEA_REND.openTime.toFixed(2)} + ${SEA_REND.holdBase.toFixed(2)} * (0.65 + 0.55 * force);
      float tClose = max(0.0, age - tHold);
      float wGap = max(0.0, W0 * openFrac - tClose * cIn);
      float tCollide = tHold + W0 / cIn;
      float wallBase = clamp((5.5 + 0.36 * H) * (0.76 + 0.32 * force), 5.5, 22.0);
      float wallFade = exp(-max(0.0, age - tCollide) / 3.0);
      float wallH = wallBase * openFrac * wallFade;
      float wallW = 42.0 + 0.72 * W0;

      float yi = 0.0, di = 0.0, fi = 0.0;
      if (wGap > 0.5 && r < wGap) {
        float toe = smoothstep(max(0.0, wGap - 8.0), wGap, r);
        float bedY = -max(bedDepth, 0.5) - 1.5;
        yi = bedY + (wallH * 0.82 - bedY) * (toe * toe * toe);
        di = 1.0 - smoothstep(max(0.0, wGap - 6.0), wGap - 1.0, r);
        fi = toe * 0.85;
      } else {
        if (wallH > 0.05) {
          float dr = max(0.0, r - wGap);
          float uu = dr / wallW;
          if (uu < 2.4) {
            float cr = (dr - 9.0) / (13.0 + 0.22 * W0);
            float crest = exp(-cr * cr);
            float shoulder = exp(-uu * uu * 1.5) * 0.52;
            yi += wallH * (crest * 0.88 + shoulder * 0.35);
            float lp = (dr - 5.0) / 8.5;
            float lip = exp(-lp * lp);
            fi = max(fi, clamp(lip * (0.55 + 0.35 * openFrac) * wallFade, 0.0, 0.9));
          }
        }
        if (age >= tCollide - 0.15 && age < tCollide + 5.5) {
          float dtC = age - tCollide;
          float et = (dtC - 0.45) / 1.05;
          float er = r / (20.0 + 0.25 * W0);
          float envT = exp(-et * et);
          float envR = exp(-er * er);
          yi += wallBase * 1.15 * envT * envR;
          fi = max(fi, clamp(envT * envR * 1.15, 0.0, 1.0));
        }
      }
      if (age > ${(SEA_REND.openTime * 0.4).toFixed(3)}) {
        float waveR = W0 + (age - ${(SEA_REND.openTime * 0.4).toFixed(3)}) * cOut;
        float dw = r - waveR;
        float packW = 54.0 + 16.0 * sqrt(age);
        if (abs(dw) < packW * 2.6) {
          float shoal = 1.0 + 0.35 * (1.0 - smoothstep(0.0, 5.0, bedDepth));
          float amp = clamp(3.6 + 0.14 * H, 3.0, 12.5) * (0.76 + 0.34 * force) * shoal / (1.0 + waveR / 440.0) * exp(-age / 22.0);
          float ew = dw / packW;
          float env = exp(-ew * ew);
          float osc = cos(dw * 0.085);
          if (di < 0.5) {
            yi += amp * osc * env;
            fi = max(fi, clamp(max(0.0, osc) * env * clamp(amp / 4.2, 0.0, 1.0) * 0.72, 0.0, 0.9));
          }
        }
      }
      if (di > 0.5) { anyDry = 1.0; minDryY = min(minDryY, yi); }
      else sumY += yi;
      dry = max(dry, di);
      foam = max(foam, fi);
    }
    y = anyDry > 0.5 ? minDryY : y + sumY;
  }

  if (landH < 1.0 && uSplashCount > 0) {
    for (int i = 0; i < ${SEA_REND.maxSplash}; i++) {
      if (i >= uSplashCount) break;
      vec4 sp = uSplashA[i];
      float age = t - sp.z;
      if (age <= 0.0 || age > 11.0) continue;
      float d = length(p - sp.xy);
      float R = age * 26.0;
      float pa = (age - 0.35) / 0.55, pd = d / 14.0, rr = (d - R) / (16.0 + age * 4.0);
      float plume = sp.w * 7.5 * exp(-pa * pa) * exp(-pd * pd);
      float ring = sp.w * 2.4 * cos((d - R) * 0.22) * exp(-rr * rr) * exp(-age * 0.32);
      if (dry < 0.5) {
        y += plume + ring;
        foam = max(foam, clamp(plume * 0.16 + max(0.0, ring) * 0.32, 0.0, 1.0));
        on = 1.0;
      }
    }
  }
  return vec4(y, dry, foam, on);
}

// Fast local ray-heightfield intersection for parted water walls, closing spray plumes, and bores.
// Sets outHit = vec4(waterY, dry, foam, sloped) and returns the new water hit distance (1e9 if dry!).
float seaRendRay(vec3 ro, vec3 rd, float twPlane, float tScene, out vec4 outHit) {
  outHit = vec4(0.0);
  if (uSeaRendCount == 0 && uBreachCount == 0 && uSplashCount == 0) return twPlane;
  if (rd.y >= -0.0002 && ro.y > 28.0) return twPlane;

  // Compute tight ray interval crossing the vertical slab y in [-42, +28] m.
  float tLo, tHi;
  if (abs(rd.y) < 1e-4) {
    if (ro.y > 28.0 || ro.y < -42.0) return twPlane;
    tLo = 0.0; tHi = min(tScene, 14000.0);
  } else {
    float tTop = (28.0 - ro.y) / rd.y;
    float tBot = (-42.0 - ro.y) / rd.y;
    tLo = max(0.0, min(tTop, tBot));
    tHi = min(min(tScene, 18000.0), max(tTop, tBot));
  }
  if (tHi <= tLo) return twPlane;

  // Quick proximity check at the y=0 plane intersection (or slab midpoint) to skip marching far from all features.
  vec2 checkP = twPlane < 18000.0 ? (ro + rd * twPlane).xz : (ro + rd * (0.5 * (tLo + tHi))).xz;
  bool nearAny = false;
  for (int i = 0; i < ${SEA_REND.max}; i++) {
    if (i >= uSeaRendCount) break;
    vec4 A = uSeaRendA[i];
    vec2 ab = A.zw - A.xy;
    float l2 = max(dot(ab, ab), 1.0);
    float s = clamp(dot(checkP - A.xy, ab) / l2, 0.0, 1.0);
    if (length(checkP - A.xy - ab * s) < 1600.0) { nearAny = true; break; }
  }
  if (!nearAny) {
    for (int i = 0; i < ${SEA_REND.maxBreach}; i++) {
      if (i >= uBreachCount) break;
      vec4 A = uBreachA[i];
      vec2 ab = A.zw - A.xy;
      float l2 = max(dot(ab, ab), 1.0);
      float s = clamp(dot(checkP - A.xy, ab) / l2, 0.0, 1.0);
      if (length(checkP - A.xy - ab * s) < uBreachB[i].x + 260.0) { nearAny = true; break; }
    }
  }
  if (!nearAny) {
    for (int i = 0; i < ${SEA_REND.maxSplash}; i++) {
      if (i >= uSplashCount) break;
      if (length(checkP - uSplashA[i].xy) < 420.0) { nearAny = true; break; }
    }
  }
  if (!nearAny) return twPlane;

  // March through the local slab to find the first intersection with y = waterY(p.xz).
  const int STEPS = 44;
  float span = tHi - tLo;
  float prevT = tLo;
  vec3 p0 = ro + rd * tLo;
  float lh0 = terrainAt(p0.xz, finestLod(p0.xz)).x;
  vec4 h0 = seaRendAt(p0.xz, uTime, lh0);
  float prevClear = p0.y - (h0.y > 0.5 ? -999.0 : h0.x);

  for (int i = 1; i <= STEPS; i++) {
    float frac = float(i) / float(STEPS);
    float t = tLo + span * frac;
    vec3 p = ro + rd * t;
    float lh = terrainAt(p.xz, finestLod(p.xz)).x;
    vec4 h = seaRendAt(p.xz, uTime, lh);
    float surfY = h.y > 0.5 ? -999.0 : h.x;
    float clear = p.y - surfY;
    if (clear <= 0.0) {
      // Refine hit with 5 bisection iterations.
      float lo = prevT, hi = t;
      vec4 hit = h;
      for (int j = 0; j < 5; j++) {
        float mid = 0.5 * (lo + hi);
        vec3 pm = ro + rd * mid;
        float lhm = terrainAt(pm.xz, finestLod(pm.xz)).x;
        vec4 hm = seaRendAt(pm.xz, uTime, lhm);
        float sm = hm.y > 0.5 ? -999.0 : hm.x;
        if (pm.y - sm <= 0.0) { hi = mid; hit = hm; } else { lo = mid; }
      }
      if (hit.y > 0.5 || hi >= tScene) {
        outHit = vec4(0.0, 1.0, 0.0, 0.0);
        return 1e9;
      }
      outHit = vec4(hit.x, hit.y, hit.z, hit.w);
      return hi;
    }
    prevT = t;
    prevClear = clear;
  }

  // Reached tHi (seabed or bottom of slab) without hitting water -> exposed dry seabed or dry pit!
  vec3 pEnd = ro + rd * min(tHi, tScene);
  float lhEnd = terrainAt(pEnd.xz, finestLod(pEnd.xz)).x;
  vec4 hEnd = seaRendAt(pEnd.xz, uTime, lhEnd);
  if (hEnd.y > 0.5) {
    outHit = vec4(0.0, 1.0, 0.0, 0.0);
    return 1e9;
  }
  return twPlane;
}
`;

// Inject sea-rend raymarching, sloped foaming water walls, exposed wet seabed sheen, coastal bore,
// and dry inland pit suppression into COMPOSITE_FS (used ONLY for marked ?sandbox program).
//
// COMPOSITE_FS is src/shaders/composite.js's, another hand's to change (docs/unbound.md, "Lines a
// splice hangs on"), so each line is held by as little as will find it: a line that is added
// after by how it begins, and the foam's line by its shape, with what its owner wrote there
// carried over. Only where the text itself is the meaning is it held whole.
export function markedSeaRend(src) {
  const FILE = 'src/shaders/composite.js';
  const swap = (s, from, to, what) => {
    if (s.split(from).length !== 2) throw moved('sea-rend', what, FILE);
    return s.replace(from, () => to);
  };
  // One line found by its shape (it must be there once), and what is made of it.
  const reline = (s, line, make, what) => {
    const found = [...s.matchAll(new RegExp(line.source, 'g'))];
    if (found.length !== 1) throw moved('sea-rend', what, FILE);
    return s.replace(found[0][0], () => make(found[0]));
  };
  const after = (s, line, add, what) => reline(s, line, (m) => m[0] + add, what);
  // 1. Declare SEA_REND_GLSL right before water().
  src = swap(src, 'vec3 water(vec3 rd, float tw, float tScene, float jitter) {', `${SEA_REND_GLSL}
vec3 water(vec3 rd, float tw, float tScene, float jitter) {`, 'water() header');

  // 2. Patch water() to accept optional seaRend wall height, slope normal, sunlit wall translucency, and crest foam.
  src = swap(src, `  vec3 p = uCamPos + rd * tw;
  p.y = 0.0;`, `  vec3 p = uCamPos + rd * tw;
  vec4 srLand0 = terrainAt(p.xz, finestLod(p.xz));
  vec4 srHere = seaRendAt(p.xz, uTime, srLand0.x);
  p.y = srHere.w > 0.5 && srHere.y < 0.5 ? srHere.x : 0.0;`, 'water() p.y');

  src = after(src, /\n  vec3 n = waveNormal\([^\n]*\);\n/, `  if (srHere.w > 0.5 && srHere.y < 0.5 && tw < 16000.0) {
    float eps = max(2.2, footprint * 1.4);
    float lhX = terrainAt(p.xz + vec2(eps, 0.0), finestLod(p.xz)).x;
    float lhZ = terrainAt(p.xz + vec2(0.0, eps), finestLod(p.xz)).x;
    vec4 srX = seaRendAt(p.xz + vec2(eps, 0.0), uTime, lhX);
    vec4 srZ = seaRendAt(p.xz + vec2(0.0, eps), uTime, lhZ);
    float y0 = srHere.x;
    float yx = srX.y > 0.5 ? -max(-lhX, 0.5) : srX.x;
    float yz = srZ.y > 0.5 ? -max(-lhZ, 0.5) : srZ.x;
    vec3 slopeN = normalize(vec3((y0 - yx) / eps, 1.0, (y0 - yz) / eps));
    n = normalize(mix(n, slopeN, clamp(length(slopeN.xz) * 1.65, 0.0, 0.92)));
    roughness = clamp(roughness + srHere.z * 0.25, 0.04, 0.65);
  }
`, 'water() slope normal');

  // After the line that adds the sun coming through the backs of the waves to `body`.
  src = after(src, /\n  body \+= [^\n]* \* through \* [^\n]*;\n/, `  if (srHere.w > 0.5 && p.y > 0.3) {
    // Rich translucent sunlit aquamarine/turquoise through towering parted sea walls & wave crests.
    float wallHFrac = smoothstep(0.3, 12.0, p.y);
    float wallGlow = wallHFrac * (0.42 + 0.58 * through);
    vec3 aquaWall = vec3(0.018, 0.165, 0.195) * (0.7 + 0.5 * wallHFrac);
    body = mix(body, aquaWall * lightIn * 1.15, wallHFrac * 0.62);
    body += vec3(0.025, 0.24, 0.26) * sunLight(p.y) * wallGlow * 0.42 * shadow;
  }
`, 'water() wall glow');

  // The line that sums the foam, with the rend's lace added to whatever its owner sums there.
  src = reline(src, /\n  foam = clamp\(foam \+ ([^\n]*), 0\.0, 1\.0\);\n/, (m) => `
  float srLace = srHere.z > 0.01 ? smoothstep(-0.28, 0.48, gnoise(p.xz * 0.12 + vec2(uTime * 1.1, -uTime * 0.7)) * 0.65 + gnoise(p.xz * 0.38 - vec2(uTime * 1.8, uTime * 1.3)) * 0.45 + srHere.z * 0.55) : 0.0;
  foam = clamp(foam + ${m[1]} + srHere.z * srLace * 0.85, 0.0, 1.0);
`, 'water() foam');

  // 3. Call seaRendRay() in main() right after crossingHit(), and give newly exposed wet seabed a subtle dark sheen.
  src = after(src, /\n  tw = crossingHit\([^\n]*\);\n/, `  vec4 srHit;
  tw = seaRendRay(uCamPos, rd, tw, tScene, srHit);
`, 'main() seaRendRay');
  src = swap(src, `  } else if (tScene < 150000.0) {
    col = texture(uColor, suv).rgb;`, `  } else if (tScene < 150000.0) {
    col = texture(uColor, suv).rgb;
    if (srHit.y > 0.5) {
      // Newly exposed seabed in a parted trench: darkened wet sand/rock sheen with faint glistening rim.
      vec3 wetP = uCamPos + rd * tScene;
      if (wetP.y < 0.2) col *= mix(vec3(0.68, 0.72, 0.75), vec3(1.0), smoothstep(-3.0, 0.2, wetP.y));
    }`, 'main() wet seabed');

  return src;
}
