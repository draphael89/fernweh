// The Sleeper's voice (docs/sleeper.md): breathing, the very deep call, footfalls you feel and
// the sigh. Synthesised like the rest of src/audio.
//
//   giantSound(graph, name, data) -> null, or { level, seconds } the engine should duck to
//
// name: 'breath' | 'circle' | 'stir' | 'wake' | 'step' | 'settle' | 'asleep'.
// graph: { ctx, buses: { near, far, deep }, noise: { pink, brown }, voices }. Whatever is missing
// is made good, but without the buses the sound goes straight out, past mute and pause.
// data: { distance (m), pan (-1..1), strength (0..1), quarter, deep, wet }. The caller works out
// distance, pan and wet (a footfall in water) from the event's x, y, z.
//
// Every voice keeps its weight between 60 and 300 Hz as well as below: the deepest part alone
// would be silent on a small speaker.
import { clamp, clamp01, lerp, smoothstep, num, makeRng, makeNoiseBuffer, saturationCurve, Voices } from './util.js';

const own = new WeakMap();      // what each context needs, made once

function kit(graph) {
  const ctx = graph.ctx || graph.comp?.context;
  if (!ctx) return null;
  let k = own.get(ctx);
  if (!k) {
    const rng = makeRng(0x51ee9);
    k = { rng, voices: new Voices(), noise: null, curve: saturationCurve(1.7) };
    own.set(ctx, k);
  }
  if (!k.noise) k.noise = graph.noise || { pink: makeNoiseBuffer(ctx, k.rng, 7, 'pink'), brown: makeNoiseBuffer(ctx, k.rng, 6.5, 'brown') };
  const voices = graph.voices || k.voices;
  if (!graph.voices) voices.prune(ctx.currentTime);
  const out = graph.comp || ctx.destination;
  const buses = { near: out, far: out, deep: out, ...graph.buses };
  return { ctx, rng: k.rng, noise: k.noise, voices, buses, curve: k.curve };
}

// Where it comes from: distance takes the level and the brightness and gives it to the hall.
function placed(k, data, { loud = 1, reach = 1600, bright = 2400, floor = 0.1, hall = 0 } = {}) {
  const { ctx, buses } = k;
  const d = clamp(num(data.distance, 800), 0, 20000);
  const input = ctx.createGain();
  input.gain.value = loud * Math.max(floor, 1 / (1 + d / reach));
  const lp = ctx.createBiquadFilter();
  // The stereo breath can start and stop partway through a mono note.
  // Avoid switching the running filter between mono and stereo.
  lp.channelCount = 2;
  lp.channelCountMode = 'explicit';
  lp.type = 'lowpass';
  lp.frequency.value = lerp(bright, bright * 0.22, smoothstep(300, 5000, d));
  lp.Q.value = 0.4;
  const pan = ctx.createStereoPanner();
  pan.pan.value = clamp(num(data.pan, 0), -1, 1) * lerp(0.85, 0.45, smoothstep(200, 3000, d));
  const dry = ctx.createGain(), wet = ctx.createGain();
  const away = smoothstep(150, 3500, d);
  dry.gain.value = 1 - 0.45 * away;
  wet.gain.value = clamp01(0.15 + 0.6 * away + hall);
  input.connect(lp).connect(pan);
  pan.connect(dry).connect(buses.deep);
  pan.connect(wet).connect(buses.far);
  // Sound is slow, and it is a long way off: it comes a little after what is seen.
  return { input, nodes: [input, lp, pan, dry, wet], delay: Math.min(d / 1400, 1.4) };
}

function maker(k, nodes) {
  const { ctx } = k;
  const add = (n) => (nodes.push(n), n);
  const gain = (v = 0) => { const g = add(ctx.createGain()); g.gain.value = v; return g; };
  const filter = (type, f, q = 0.7) => { const b = add(ctx.createBiquadFilter()); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const osc = (type, f, from, to) => { const o = add(ctx.createOscillator()); o.type = type; o.frequency.value = f; o.start(from); o.stop(to); return o; };
  const noise = (buffer, rate, from, to) => {
    const s = add(ctx.createBufferSource());
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(from, k.rng() * 4);
    s.stop(to);
    return s;
  };
  const shaper = () => { const w = add(ctx.createWaveShaper()); w.curve = k.curve; return w; };
  // [[seconds after t, value], ...] joined by straight lines.
  const line = (param, t, points) => {
    param.setValueAtTime(points[0][1], t + points[0][0]);
    for (let i = 1; i < points.length; i++) param.linearRampToValueAtTime(points[i][1], t + points[i][0]);
  };
  return { gain, filter, osc, noise, shaper, line };
}

// Air through a very large body: in, a turn, and out.
function breath(k, data, now) {
  if (k.voices.count('giant-breath') >= 2) return;
  const s = clamp01(num(data.strength, 0.35));
  const deep = data.deep ? 1 : 0;
  const inT = lerp(4.2, 2.0, s) + deep, outT = lerp(5.4, 2.8, s) + deep * 1.5;
  const p = placed(k, data, { loud: 0.55 + 0.35 * s + 0.2 * deep, reach: 700, bright: 1800, floor: 0.015 });
  const t = now + 0.05 + p.delay;
  const end = t + inT + 0.35 + outT + 0.6;
  const m = maker(k, p.nodes);
  const turn = inT + 0.35;
  // The wind of it, with a throat's two resonances.
  const air = m.noise(k.noise.pink, 0.7, t, end);
  for (const [f, q, level] of [[230, 2.2, 0.9], [540, 3.0, 0.32], [105, 1.6, 0.8]]) {
    const band = m.filter('bandpass', f, q);
    m.line(band.frequency, t, [[0, f * 0.7], [inT, f * 1.3], [turn, f * 1.05], [turn + outT, f * 0.62]]);
    const g = m.gain();
    m.line(g.gain, t, [[0, 0], [inT * 0.75, level * 0.55], [inT, level * 0.2], [turn, level * 0.12], [turn + outT * 0.22, level], [turn + outT * 0.7, level * 0.45], [turn + outT, 0]]);
    air.connect(band).connect(g).connect(p.input);
  }
  // Under the out-breath, a murmur in the chest.
  const murmur = m.gain();
  m.line(murmur.gain, t, [[0, 0], [turn, 0], [turn + outT * 0.35, 0.11 + 0.06 * deep], [turn + outT, 0]]);
  const soft = m.filter('lowpass', 210, 0.9);
  for (const [f, type] of [[49, 'sawtooth'], [49.6, 'sawtooth'], [98, 'sine']]) {
    const o = m.osc(type, f, t, end);
    m.line(o.frequency, t, [[turn, f], [turn + outT, f * 0.88]]);
    o.connect(soft);
  }
  soft.connect(murmur).connect(p.input);
  k.voices.add('giant-breath', end + 0.1, p.nodes);
}

// One great voiced note through an opening mouth. pitch: [[seconds, Hz], ...]
function voice(k, p, t, dur, pitch, level, { open = [160, 900, 220], rough = 0.5, attack = 1.4, release = 2.6 } = {}) {
  const m = maker(k, p.nodes);
  const end = t + dur + 0.1;
  const body = m.gain();
  m.line(body.gain, t, [[0, 0], [attack * 0.4, level * 0.35], [attack, level], [dur - release, level * 0.82], [dur, 0]]);
  const mouth = m.filter('lowpass', open[0], 1.1);
  m.line(mouth.frequency, t, [[0, open[0]], [attack * 1.5, open[1]], [dur - release, open[1] * 0.7], [dur, open[2]]]);
  const drive = m.gain(0.55);
  const grit = m.shaper();
  drive.connect(grit);
  // Two cords a hair apart beat slowly against each other; a third an octave down.
  const cords = [[1, 'sawtooth', 0.42], [1.007, 'sawtooth', 0.34], [0.5, 'triangle', 0.18]];
  const vib = m.osc('sine', 4.3, t, end);
  for (const [ratio, type, amount] of cords) {
    const o = m.osc(type, pitch[0][1] * ratio, t, end);
    m.line(o.frequency, t, pitch.map(([at, f]) => [at, f * ratio]));
    const depth = m.gain();
    m.line(depth.gain, t, [[0, 0], [dur * 0.4, 0], [dur * 0.7, pitch[0][1] * ratio * 0.018], [dur, pitch[0][1] * ratio * 0.03]]);
    vib.connect(depth).connect(o.frequency);
    const g = m.gain(amount);
    o.connect(g).connect(drive);
  }
  // A slow flutter, as of something wet and vast.
  const flutter = m.gain(1);
  const wob = m.osc('sine', 11.5, t, end);
  const wobDepth = m.gain(rough * 0.22);
  wob.connect(wobDepth).connect(flutter.gain);
  grit.connect(flutter);
  // Throat resonances carry it on speakers that cannot move enough air for the fundamental.
  for (const [f, q, amount] of [[124, 3, 2.1], [208, 4, 1.9], [345, 5, 1.0]]) {
    const band = m.filter('bandpass', f, q);
    m.line(band.frequency, t, [[0, f * 0.82], [attack * 1.6, f * 1.12], [dur, f * 0.8]]);
    const g = m.gain(amount);
    flutter.connect(band).connect(g).connect(mouth);
  }
  const chest = m.gain(0.14);
  flutter.connect(chest).connect(mouth);
  mouth.connect(body).connect(p.input);
  // The floor of it.
  const sub = m.osc('sine', pitch[0][1] * 0.5 + 12, t, end);
  const subG = m.gain();
  m.line(subG.gain, t, [[0, 0], [attack, level * 0.24], [dur - release, level * 0.18], [dur, 0]]);
  sub.connect(subG).connect(p.input);
  // Breath riding on the note.
  const hiss = m.noise(k.noise.pink, 0.8, t, end);
  const hb = m.filter('bandpass', 620, 0.8);
  const hg = m.gain();
  m.line(hg.gain, t, [[0, 0], [attack, level * 0.16], [dur, 0]]);
  hiss.connect(hb).connect(hg).connect(p.input);
}

// The call: it heaves up and answers. Heard across the whole country.
function call(k, data, now) {
  if (k.voices.count('giant-call') >= 1) return;
  const p = placed(k, data, { loud: 0.95, reach: 5200, bright: 2600, floor: 0.45, hall: 0.45 });
  const t = now + 0.2 + p.delay;
  voice(k, p, t, 6.4, [[0, 52], [1.6, 66], [3.4, 63], [6.4, 44]], 0.5, { attack: 1.5, release: 2.4 });
  // And again, higher and longer, falling away.
  voice(k, p, t + 5.1, 8.4, [[0, 72], [1.2, 98], [3.6, 87], [8.4, 49]], 0.4, { open: [200, 1150, 180], attack: 1.1, release: 4.2, rough: 0.8 });
  k.voices.add('giant-call', t + 14.2, p.nodes);
}

// A footfall: the blow in the ground, the earth thrown, the long shudder after.
function step(k, data, now) {
  if (k.voices.count('giant-step') >= 5) return;
  const s = clamp01(num(data.strength, 0.8));
  const p = placed(k, data, { loud: 0.45 + 0.55 * s, reach: 1500, bright: data.wet ? 5200 : 2200, floor: 0.07 });
  const t = now + 0.01 + p.delay;
  const end = t + 3.2;
  const m = maker(k, p.nodes);
  const thump = (f0, f1, level, decay, type = 'sine') => {
    const o = m.osc(type, f0, t, end);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + decay);
    const g = m.gain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.018);
    g.gain.setTargetAtTime(0, t + 0.03, decay / 3);
    o.connect(g).connect(p.input);
  };
  thump(66, 27, 0.62, 1.0);
  thump(148, 62, 0.52, 0.55);
  thump(250, 112, 0.28, 0.3, 'triangle');
  // Earth and stone.
  const grit = m.noise(k.noise.pink, 0.8, t, end);
  const lp = m.filter('lowpass', 460, 0.7);
  lp.frequency.setValueAtTime(1500, t);
  lp.frequency.exponentialRampToValueAtTime(160, t + 0.8);
  const gg = m.gain();
  gg.gain.setValueAtTime(0, t);
  gg.gain.linearRampToValueAtTime(1.3, t + 0.012);
  gg.gain.setTargetAtTime(0, t + 0.02, 0.2);
  grit.connect(lp).connect(gg).connect(p.input);
  // The ground goes on shaking.
  const roll = m.noise(k.noise.brown, 0.5, t, end);
  const low = m.filter('lowpass', 105, 0.9);
  const rg = m.gain();
  m.line(rg.gain, t, [[0, 0], [0.12, 0.9 * s], [0.7, 0.4 * s], [3.0, 0]]);
  roll.connect(low).connect(rg).connect(p.input);
  if (data.wet) {
    // A wall of water going up and coming down.
    for (const [at, f, level, len] of [[0.04, 1500, 0.3, 0.9], [0.55, 2600, 0.2, 1.9]]) {
      const w = m.noise(k.noise.pink, 1.2, t, end);
      const bp = m.filter('bandpass', f, 0.6);
      const g = m.gain();
      m.line(g.gain, t, [[0, 0], [at, 0], [at + 0.12, level], [at + len, 0]]);
      w.connect(bp).connect(g).connect(p.input);
    }
  } else {
    // Old wood taking the weight.
    const o = m.osc('sawtooth', 21 + k.rng() * 8, t, end);
    const form = m.filter('bandpass', 380 + k.rng() * 260, 9);
    const g = m.gain();
    m.line(g.gain, t, [[0, 0], [0.18, 0], [0.34, 0.2], [1.1, 0]]);
    m.line(o.frequency, t, [[0, 18], [1.1, 36]]);
    o.connect(form).connect(g).connect(p.input);
  }
  k.voices.add('giant-step', end + 0.1, p.nodes);
}

// A long sigh: stirring, lying down, going back to sleep.
function sigh(k, data, now, { dur = 4.6, level = 0.34, from = 94, to = 52, loud = 0.9 } = {}) {
  if (k.voices.count('giant-sigh') >= 2) return;
  const p = placed(k, data, { loud, reach: 2200, bright: 2000, floor: 0.12, hall: 0.2 });
  const t = now + 0.08 + p.delay;
  voice(k, p, t, dur, [[0, from], [dur * 0.25, from * 1.06], [dur, to]], level, { open: [180, 620, 130], rough: 0.25, attack: dur * 0.2, release: dur * 0.55 });
  const m = maker(k, p.nodes);
  const end = t + dur + 0.5;
  const air = m.noise(k.noise.pink, 0.75, t, end);
  const band = m.filter('bandpass', 480, 1.3);
  m.line(band.frequency, t, [[0, 620], [dur, 150]]);
  const g = m.gain();
  m.line(g.gain, t, [[0, 0], [dur * 0.18, 0.75], [dur * 0.6, 0.3], [dur, 0]]);
  air.connect(band).connect(g).connect(p.input);
  k.voices.add('giant-sigh', end + 0.1, p.nodes);
}

// Each quarter flown round it: a slow double beat and a note, one step higher every time.
function count(k, data, now) {
  if (k.voices.count('giant-count') >= 3) return;
  const q = clamp(Math.round(num(data.quarter, 1)), 1, 4);
  const p = placed(k, data, { loud: 0.85, reach: 2400, bright: 1800, floor: 0.25, hall: 0.3 });
  const t = now + 0.05;
  const end = t + 3.4;
  const m = maker(k, p.nodes);
  const f = 55 * Math.pow(2, [0, 2, 3, 5][q - 1] / 12);
  for (const [at, level] of [[0, 0.5], [0.34, 0.36]]) {
    for (const [ratio, a] of [[1, 1], [2, 0.5], [3.01, 0.18]]) {
      const o = m.osc('sine', f * ratio, t, end);
      const g = m.gain();
      g.gain.setValueAtTime(0, t + at);
      g.gain.linearRampToValueAtTime(level * a, t + at + 0.03);
      g.gain.setTargetAtTime(0, t + at + 0.04, 0.22);
      o.connect(g).connect(p.input);
    }
  }
  voice(k, p, t + 0.4, 2.6, [[0, f * 1.5], [2.6, f * 1.49]], 0.11 + 0.025 * q, { open: [160, 420 + 90 * q, 150], rough: 0.2, attack: 0.9, release: 1.4 });
  k.voices.add('giant-count', end + 0.4, p.nodes);
}

export function giantSound(graph, name, data) {
  if (!graph) return null;
  const k = kit(graph);
  if (!k) return null;
  const d = data && typeof data === 'object' ? data : {};
  const now = k.ctx.currentTime;
  switch (name) {
    case 'breath': breath(k, d, now); return null;
    case 'circle': count(k, d, now); return null;
    case 'step': step(k, d, now); return null;
    case 'stir': sigh(k, d, now); return { level: 0.65, seconds: 5 };
    case 'wake': call(k, d, now); return { level: 0.35, seconds: 13 };
    case 'settle': sigh(k, d, now, { dur: 7.5, level: 0.3, from: 74, to: 41 }); return { level: 0.7, seconds: 6 };
    case 'asleep': sigh(k, d, now, { dur: 5.5, level: 0.18, from: 62, to: 44, loud: 0.7 }); return null;
    default: return null;
  }
}

export default giantSound;
