// Shared helpers for the Fernweh audio engine: maths, seeded randomness,
// generated buffers (noise, reverb impulse, insects), smoothed parameter
// control and a voice tracker that keeps the node graph bounded.

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export function num(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

// mulberry32: small, fast, seedable.
export function makeRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

export function weighted(rng, entries) {
  // entries: [[value, weight], ...]
  let total = 0;
  for (const e of entries) total += e[1];
  let r = rng() * total;
  for (const e of entries) {
    r -= e[1];
    if (r <= 0) return e[0];
  }
  return entries[entries.length - 1][0];
}

// ---------------------------------------------------------------- buffers

function fillNoise(out, rng, color) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < out.length; i++) {
    const w = rng() * 2 - 1;
    if (color === 'white') {
      out[i] = w;
    } else if (color === 'pink') {
      // Paul Kellet's refined pink filter
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
      b6 = w * 0.115926;
    } else {
      // brown: leaky integrator
      last = (last + 0.02 * w) / 1.02;
      out[i] = last;
    }
  }
}

function normaliseRms(data, target) {
  let sum = 0, mean = 0;
  for (let i = 0; i < data.length; i++) mean += data[i];
  mean /= data.length;
  for (let i = 0; i < data.length; i++) {
    data[i] -= mean;
    sum += data[i] * data[i];
  }
  const rms = Math.sqrt(sum / data.length) || 1;
  const k = target / rms;
  for (let i = 0; i < data.length; i++) data[i] *= k;
}

// Stereo, decorrelated, seamlessly looping noise (RMS 0.25 per channel).
export function makeNoiseBuffer(ctx, rng, seconds, color) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const fade = Math.floor(sr * 0.25);
  const buf = ctx.createBuffer(2, n, sr);
  const tmp = new Float32Array(n + fade);
  for (let ch = 0; ch < 2; ch++) {
    fillNoise(tmp, rng, color);
    const data = buf.getChannelData(ch);
    // Crossfade the overrun into the head so end -> start is continuous.
    for (let i = 0; i < n; i++) {
      if (i < fade) {
        const w = i / fade;
        data[i] = tmp[i] * Math.sqrt(w) + tmp[n + i] * Math.sqrt(1 - w);
      } else data[i] = tmp[i];
    }
    normaliseRms(data, 0.25);
  }
  return buf;
}

// Sparse crackle for spray and droplets, sample-rate invariant and loop-seamless.
export function makeCrackleBuffer(ctx, rng, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const fade = Math.min(Math.floor(sr * 0.15), Math.floor(n / 4));
  const rateScale = 48000 / sr;
  const prob = 0.0016 * rateScale;
  const decay = Math.pow(0.985, rateScale);
  const buf = ctx.createBuffer(2, n, sr);
  const tmp = new Float32Array(n + fade);
  for (let ch = 0; ch < 2; ch++) {
    let env = 0;
    for (let i = 0; i < tmp.length; i++) {
      if (rng() < prob) env = 0.4 + rng() * 0.6;
      env *= decay;
      tmp[i] = (rng() * 2 - 1) * env;
    }
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      if (i < fade) {
        const w = i / fade;
        d[i] = tmp[i] * Math.sqrt(w) + tmp[n + i] * Math.sqrt(1 - w);
      } else {
        d[i] = tmp[i];
      }
    }
    normaliseRms(d, 0.2);
  }
  return buf;
}

// A reef shrimp's snap is a damped pressure impulse. Each channel carries
// independent clusters so their positions wander across the reef.
export function makeReefBuffer(ctx, seed = 0x6a98c21, seconds = 6.9) {
  const sr = ctx.sampleRate;
  const n = Math.round(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  const reefRandom = makeRng(seed);
  const impLen = Math.floor(0.023 * sr);
  for (let ch = 0; ch < 2; ch++) {
    const samples = buf.getChannelData(ch);
    for (let cluster = 0; cluster < 11; cluster++) {
      const at = reefRandom() * Math.max(0.1, buf.duration - 0.25);
      const count = 1 + Math.floor(reefRandom() * 4);
      for (let m = 0; m < count; m++) {
        const start = Math.floor((at + 0.118 * reefRandom()) * sr);
        const pitch = 1450 + reefRandom() * 1400;
        const decay = 310 + reefRandom() * 300;
        const amplitude = 0.29 + reefRandom() * 0.6;
        for (let k = 0; k < impLen && start + k < n; k++) {
          const t = k / sr;
          const impulse = 0.71 * Math.sin(t * pitch * 2 * Math.PI) + 0.29 * (reefRandom() * 2 - 1);
          samples[start + k] += amplitude * Math.exp(-t * decay) * impulse;
        }
      }
    }
  }
  return buf;
}

// Long, dark, frequency-dependent hall: highs die faster than lows.
export function makeImpulse(ctx, rng, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  const decay = 6.9 / seconds; // -60 dB at the end
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const fc = lerp(7500, 900, Math.min(1, t / (seconds * 0.7)));
      const c = Math.exp((-2 * Math.PI * fc) / sr);
      y = (1 - c) * (rng() * 2 - 1) + c * y;
      const onset = t < 0.03 ? t / 0.03 : 1;
      d[i] = y * Math.exp(-t * decay) * onset;
    }
    // a few soft early reflections
    for (let k = 0; k < 6; k++) {
      const at = Math.floor(sr * (0.011 + rng() * 0.07));
      d[at] += (rng() < 0.5 ? -1 : 1) * (0.25 - k * 0.03);
    }
  }
  return buf;
}

// A few crickets at different rates, placed in the stereo field.
export function makeCricketBuffer(ctx, rng, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const insects = 4;
  for (let k = 0; k < insects; k++) {
    const f = 3900 + rng() * 1400;
    const pan = rng() * 2 - 1;
    const gl = Math.cos((pan + 1) * Math.PI / 4);
    const gr = Math.sin((pan + 1) * Math.PI / 4);
    const amp = 0.25 + rng() * 0.35;
    const period = 0.45 + rng() * 0.5;
    const pulses = 2 + Math.floor(rng() * 3);
    const pulseLen = 0.018 + rng() * 0.012;
    const pulseGap = 0.012 + rng() * 0.01;
    let t = rng() * period;
    while (t + pulses * (pulseLen + pulseGap) < seconds - 0.02) {
      const a = amp * (0.7 + rng() * 0.3);
      for (let p = 0; p < pulses; p++) {
        const s0 = Math.floor((t + p * (pulseLen + pulseGap)) * sr);
        const len = Math.floor(pulseLen * sr);
        for (let j = 0; j < len && s0 + j < n; j++) {
          const w = Math.sin((Math.PI * j) / len);
          const v = Math.sin((2 * Math.PI * f * j) / sr) * w * w * a;
          L[s0 + j] += v * gl;
          R[s0 + j] += v * gr;
        }
      }
      t += period * (0.85 + rng() * 0.3);
    }
  }
  return buf;
}

// Linear up to 0.8, then tanh into ~0.94: peaks can never reach 1.0.
export function softClipCurve(size = 4096) {
  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18);
    c[i] = x < 0 ? -y : y;
  }
  return c;
}

export function saturationCurve(drive, size = 1024) {
  const c = new Float32Array(size);
  const k = Math.tanh(drive);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    c[i] = Math.tanh(x * drive) / k;
  }
  return c;
}

// ------------------------------------------------------------ parameters

// Smoothed AudioParam control: only pushes automation when the value moved.
export class Ctl {
  constructor(param, value) {
    this.p = param;
    this.v = value;
    param.value = value;
  }
  set(v, now, tau = 0.08) {
    if (!Number.isFinite(v)) return;
    if (Math.abs(v - this.v) <= Math.abs(this.v) * 0.003 + 1e-5) return;
    this.v = v;
    this.p.setTargetAtTime(v, now, tau);
  }
  // Pause/mute fades: a new target from now, reaching ~95% in `seconds`.
  // No cancel and no read of param.value, so it is safe mid-transition.
  fade(v, now, seconds) {
    this.v = v;
    this.p.setTargetAtTime(v, now, seconds / 3);
  }
}

// ---------------------------------------------------------------- voices

// Every transient sound registers its nodes with an end time; update()
// prunes and disconnects them so the graph cannot grow without bound.
export class Voices {
  constructor() {
    this.list = [];
    this.cats = Object.create(null);
    this.nodes = 0;
  }
  count(cat) {
    return this.cats[cat] || 0;
  }
  add(cat, end, nodes) {
    const v = { cat, end, nodes };
    this.list.push(v);
    this.cats[cat] = (this.cats[cat] || 0) + 1;
    this.nodes += nodes.length;
    return v;
  }
  prune(now) {
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const v = list[i];
      if (v.end > now) continue;
      for (const node of v.nodes) {
        try { node.disconnect(); } catch (e) { /* already gone */ }
      }
      this.cats[v.cat]--;
      this.nodes -= v.nodes.length;
      list[i] = list[list.length - 1];
      list.pop();
    }
  }
  clear() {
    for (const v of this.list) {
      for (const node of v.nodes) {
        try { if (node.stop) node.stop(); } catch (e) { /* not started */ }
        try { node.disconnect(); } catch (e) { /* ignore */ }
      }
    }
    this.list.length = 0;
    this.cats = Object.create(null);
    this.nodes = 0;
  }
}

// Envelope helper: silence -> peak (linear) -> exponential decay to near 0.
export function pluck(param, t, attack, peak, decay) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setTargetAtTime(0, t + attack, decay / 6.5);
  return t + attack + decay;
}

// Swell helper: 0 -> peak -> hold -> 0, smooth both ways.
export function swell(param, t, attack, peak, hold, release) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setValueAtTime(peak, t + attack + hold);
  param.linearRampToValueAtTime(0, t + attack + hold + release);
  return t + attack + hold + release;
}
