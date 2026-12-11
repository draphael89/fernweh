// The dragon's own voice (docs/unbound/beasts.md): a throat of saws driven until they tear, a
// rattle that shakes it, air through the teeth and a weight under it. It is made from
// oscillators and noise and not played from a recording, the way src/unbound/fx/sound.js makes
// the mode's other voices, and goes into the game's mix through the same door
// (src/audio/audio.js voice()).
//
// Like those, it is a function of (k, t, how): k is where it goes (the game's sound, or an
// OfflineAudioContext's when tools/unbound/beasts/voice.mjs writes it out to be measured), t is
// when in that context's time. Sound is slow: from far off it is quieter, duller, more of it in
// the hall, and late by the distance over 343 m/s.
import { clamp, lerp, smoothstep } from '../../core/math.js';

const SOUND_SPEED = 343, LATE_MOST = 5, MOST = 3;

const curves = new WeakMap();
function tearOf(ctx) {
  let c = curves.get(ctx);
  if (!c) {
    c = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(x * 2.6) / Math.tanh(2.6); }
    curves.set(ctx, c);
  }
  return c;
}

/** What it says, and how each is asked for. `seconds` may be given over these. */
export const CRIES = {
  roar: { size: 1, pitch: 1, seconds: 1.7 },                  // its challenge
  fire: { size: 1, pitch: 1, seconds: 1.1, intake: true },    // the cry before its fire: the air drawn in rises through it
  growl: { size: 0.55, pitch: 0.82, seconds: 0.8 },           // in its throat, before the jaws or the tail
  pain: { size: 0.8, pitch: 1.55, seconds: 0.95 },            // struck down, and dying
};

/**
 * One cry. how: { distance, pan, size (0.3 a growl, 1 a roar, 1.5 its rage), pitch, seconds, intake }
 * @param {any} k @param {number} t @param {{ distance?: number, pan?: number, size?: number, pitch?: number, seconds?: number, intake?: boolean }} [how]
 */
export function cry(k, t, how = {}) {
  if ((k.voices?.count('ub-dragon') ?? 0) >= MOST) return null;
  const { ctx, buses } = k, size = clamp(how.size ?? 1, 0.3, 1.5), pitch = clamp(how.pitch ?? 1, 0.5, 2.2);
  const secs = clamp(how.seconds ?? 1.6, 0.35, 4), d = clamp(how.distance ?? 60, 0, 30000), late = Math.min(d / SOUND_SPEED, LATE_MOST);
  /** @type {AudioNode[]} */
  const nodes = [];
  const add = (/** @type {any} */ n) => (nodes.push(n), n);
  const at = t + late, end = at + secs + 0.3, away = smoothstep(120, 3000, d);

  // Where it comes from: distance takes the level and the top end, and gives it to the hall.
  const input = add(ctx.createGain()), far = add(ctx.createBiquadFilter()), pan = add(ctx.createStereoPanner()), dry = add(ctx.createGain()), wet = add(ctx.createGain());
  input.gain.value = (0.34 + 0.3 * size) * Math.max(0.03, 1 / (1 + d / (240 + 260 * size)));
  far.type = 'lowpass';
  far.frequency.value = lerp(9000, 420, smoothstep(150, 5000, d));
  far.Q.value = 0.5;
  pan.pan.value = clamp(how.pan ?? 0, -1, 1) * lerp(0.8, 0.4, smoothstep(200, 3000, d));
  dry.gain.value = 1 - 0.4 * away;
  wet.gain.value = clamp(0.16 + 0.55 * away);
  input.connect(far).connect(pan);
  pan.connect(dry).connect(buses.near);
  pan.connect(wet).connect(buses.far);

  // The whole of it: up at once, held, and let fall.
  const env = add(ctx.createGain());
  env.gain.setValueAtTime(0.0001, at);
  env.gain.linearRampToValueAtTime(1, at + 0.04 + 0.07 * secs);
  env.gain.setValueAtTime(1, at + 0.6 * secs);
  env.gain.exponentialRampToValueAtTime(0.002, at + secs);
  env.gain.linearRampToValueAtTime(0, at + secs + 0.06);
  env.connect(input);

  // The throat: saws a little apart and a fifth over them, bent up into the cry and down out of
  // it, driven until they tear, and the mouth opening and closing over them.
  const f0 = 80 * pitch / size ** 0.25, throat = add(ctx.createGain()), tear = add(ctx.createWaveShaper()), mouth = add(ctx.createBiquadFilter()), level = add(ctx.createGain());
  tear.curve = tearOf(ctx);
  mouth.type = 'lowpass';
  mouth.Q.value = 1.6;
  mouth.frequency.setValueAtTime(380 * pitch, at);
  mouth.frequency.linearRampToValueAtTime((1100 + 700 * size) * pitch, at + 0.3 * secs);
  mouth.frequency.linearRampToValueAtTime(360 * pitch, at + secs);
  for (const [mul, gain] of [[1, 0.6], [1.013, 0.45], [1.498, 0.3], [2.02, 0.2]]) {
    const o = add(ctx.createOscillator()), g = add(ctx.createGain());
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * mul * 0.78, at);
    o.frequency.linearRampToValueAtTime(f0 * mul * 1.28, at + 0.28 * secs);
    o.frequency.linearRampToValueAtTime(f0 * mul * 0.6, at + secs);
    g.gain.value = gain;
    o.connect(g).connect(throat);
    o.start(at);
    o.stop(end);
  }
  // The rattle in it: the throat shaken some twenty times a second, faster at the top of the cry.
  const rattle = add(ctx.createOscillator()), depth = add(ctx.createGain());
  rattle.type = 'triangle';
  rattle.frequency.setValueAtTime(17 * pitch, at);
  rattle.frequency.linearRampToValueAtTime(29 * pitch, at + 0.3 * secs);
  rattle.frequency.linearRampToValueAtTime(13 * pitch, at + secs);
  throat.gain.value = 0.55;
  depth.gain.value = 0.4;
  rattle.connect(depth).connect(throat.gain);
  rattle.start(at);
  rattle.stop(end);
  level.gain.value = 0.5;
  throat.connect(tear).connect(mouth).connect(level).connect(env);
  // What makes it a voice and not a horn: the hollows of the head it sounds in, opening with the cry.
  for (const [f, q, gain] of [[560, 3, 0.95], [1050, 4, 0.7], [2300, 5, 0.3]]) {
    const hollow = add(ctx.createBiquadFilter()), g = add(ctx.createGain());
    hollow.type = 'bandpass';
    hollow.Q.value = q;
    hollow.frequency.setValueAtTime(f * pitch * 0.8, at);
    hollow.frequency.linearRampToValueAtTime(f * pitch * 1.15, at + 0.3 * secs);
    hollow.frequency.linearRampToValueAtTime(f * pitch * 0.75, at + secs);
    g.gain.value = gain * (0.7 + 0.3 * size);
    tear.connect(hollow).connect(g).connect(env);
  }

  // The air through its teeth; before its fire, the breath drawn in rises through the cry.
  const air = add(ctx.createBufferSource()), band = add(ctx.createBiquadFilter()), ag = add(ctx.createGain());
  air.buffer = k.noise.pink;
  air.loop = true;
  air.playbackRate.value = 1.1;
  band.type = 'bandpass';
  band.Q.value = 0.9;
  band.frequency.setValueAtTime(650 * pitch, at);
  band.frequency.linearRampToValueAtTime(how.intake ? 3200 : 1250 * pitch, at + secs);
  ag.gain.setValueAtTime(0.0001, at);
  if (how.intake) {
    // It is not let fall with the cry: it goes on rising to the moment the fire comes.
    ag.gain.linearRampToValueAtTime(0.22, at + 0.25 * secs);
    ag.gain.linearRampToValueAtTime(1.1, at + 0.97 * secs);
    ag.gain.linearRampToValueAtTime(0, at + secs + 0.06);
    air.connect(band).connect(ag).connect(input);
  } else {
    ag.gain.linearRampToValueAtTime(0.5, at + 0.2 * secs);
    ag.gain.linearRampToValueAtTime(0.25, at + 0.9 * secs);
    air.connect(band).connect(ag).connect(env);
  }
  air.start(at, (k.chance?.() ?? 0.37) * 4);
  air.stop(end);

  // The weight under it, felt more than heard, and its octave so that a small speaker has some of it.
  for (const [mul, gain] of [[0.5, 0.2], [1, 0.22]]) {
    const o = add(ctx.createOscillator()), g = add(ctx.createGain());
    o.type = 'sine';
    o.frequency.setValueAtTime(f0 * mul * 1.5, at);
    o.frequency.linearRampToValueAtTime(f0 * mul, at + secs);
    g.gain.value = gain;
    o.connect(g).connect(env);
    o.start(at);
    o.stop(end);
  }

  k.voices?.add('ub-dragon', end, nodes);
  return { end, late, seconds: secs };
}
