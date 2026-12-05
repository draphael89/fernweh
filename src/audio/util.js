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

// Coarse pointer or touch-primary small viewport: used to trim mobile audio RAM/CPU
// while leaving desktop and headless OfflineAudioContext renders completely untouched.
export function isMobileAudio() {
  if (typeof window === 'undefined') return false;
  try {
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const narrow = Math.min(window.innerWidth || 9999, window.innerHeight || 9999) <= 500;
    const touch = (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || 'ontouchstart' in window;
    return !!(coarse || (touch && narrow));
  } catch {
    return false;
  }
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
  const n = data.length;
  let sum = 0, sq = 0;
  for (let i = 0; i < n; i++) {
    const v = data[i];
    sum += v;
    sq += v * v;
  }
  const mean = sum / n;
  const variance = Math.max(0, sq / n - mean * mean);
  const k = target / (Math.sqrt(variance) || 1);
  for (let i = 0; i < n; i++) data[i] = (data[i] - mean) * k;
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
    for (let i = 0; i < fade; i++) {
      const w = i / fade;
      data[i] = tmp[i] * Math.sqrt(w) + tmp[n + i] * Math.sqrt(1 - w);
    }
    data.set(tmp.subarray(fade, n), fade);
    normaliseRms(data, 0.25);
  }
  return buf;
}

// Sparse crackle for spray and droplets.
export function makeCrackleBuffer(ctx, rng, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let env = 0;
    for (let i = 0; i < n; i++) {
      if (rng() < 0.0016) env = 0.4 + rng() * 0.6;
      env *= 0.985;
      d[i] = (rng() * 2 - 1) * env;
    }
    normaliseRms(d, 0.2);
  }
  return buf;
}

// Long, dark, frequency-dependent hall: highs die faster than lows.
export function makeImpulse(ctx, rng, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  const decay = 6.9 / seconds; // -60 dB at the end
  const envStep = Math.exp(-decay / sr);
  const cutT = seconds * 0.7;
  const cutN = Math.min(n, Math.floor(cutT * sr));
  const c0 = Math.exp((-2 * Math.PI * 7500) / sr);
  const cEnd = Math.exp((-2 * Math.PI * 900) / sr);
  const cStep = cutT > 0 ? Math.exp((-2 * Math.PI * (900 - 7500)) / (sr * sr * cutT)) : 1;
  const onsetN = Math.floor(0.03 * sr);
  const invOnset = onsetN > 0 ? 1 / (0.03 * sr) : 1;
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0, env = 1, c = c0;
    for (let i = 0; i < n; i++) {
      y = (1 - c) * (rng() * 2 - 1) + c * y;
      const onset = i < onsetN ? i * invOnset : 1;
      d[i] = y * env * onset;
      env *= envStep;
      c = i + 1 < cutN ? c * cStep : cEnd;
    }
    // a few soft early reflections
    for (let k = 0; k < 6; k++) {
      const at = Math.floor(sr * (0.011 + rng() * 0.07));
      if (at < n) d[at] += (rng() < 0.5 ? -1 : 1) * (0.25 - k * 0.03);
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

// Click-free subgraph gate: disconnects a silent branch from its destination after its
// exponential fade settles, and reconnects before waking, saving audio-thread CPU on mobile.
export class Gate {
  constructor(node, dest, enabled = false, hold = 2.0) {
    this.node = node;
    this.dest = dest;
    this.enabled = !!enabled;
    this.hold = hold;
    this.connected = !this.enabled;
    this.silentSince = -1;
    if (!this.enabled) node.connect(dest);
  }
  update(active, now) {
    if (!this.enabled) return;
    if (active) {
      this.silentSince = -1;
      if (!this.connected) {
        this.node.connect(this.dest);
        this.connected = true;
      }
    } else if (this.connected) {
      if (this.silentSince < 0) this.silentSince = now;
      else if (now - this.silentSince >= this.hold) {
        try { this.node.disconnect(this.dest); } catch { /* ignore */ }
        this.connected = false;
      }
    }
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
