// Non-musical one-shots: wingbeats, gate chime and rush, splash, soft
// terrain brush, barrel roll, sky whale song, camera shutter.
// Every voice registers its nodes with the voice tracker and has a cap.

import { clamp, clamp01, lerp, mtof, smoothstep } from './util.js';
import { REEF_BREATH_SECONDS } from '../sim/unblinking-choir.js';

// Little notes are asked for in bursts: a wisp chase, a ring of singing stones, links of the
// tailwind landing together. They are set on one slow pulse, so that a chase comes out as a
// tune and not a rattle. A note waits its turn; when the tune is already `ahead` seconds long
// it is let go instead, and the passing murmurs are let go first (a smaller `patience`).
export function createPulse({ beat = 0.23, ahead = 1.2 } = {}) {
  let next = -1e9;
  return {
    // When a note asked for at `now` should sound, or null.
    at(now, patience = 1) {
      // The clock of a new sound card starts again from nothing.
      const t = next - now > ahead + beat ? now : Math.max(now, next);
      if (t - now > ahead * patience) return null;
      next = t + beat;
      return t;
    },
  };
}

// The step of a rising scale, turning back at the top so that it never leaps to the bottom.
export function scaleStep(step, top = 9) {
  const k = step % (top * 2);
  return k <= top ? k : top * 2 - k;
}

// Short reflections of the same broadband call. A wall has a hard early return,
// the ribs scatter it over time, and the soft bottom absorbs the upper frequencies.
const hardWall = { taps: [0, .026], high: 2080, low: 620, tail: .025 };
const softBed = { taps: [0], high: 880, low: 270, tail: .058 };
const reflections = {
  glassGarden: { taps: [0, .083, .21], high: 1270, low: 1190, tail: .29 },
  rockFace: hardWall, seabed: softBed, floor: softBed,
  reefArch: { taps: [0, .086], high: 1730, low: 470, tail: .042 },
  choirPillars: { taps: [0, .037, .079, .13], high: 2240, low: 570, tail: .028 },
  fossilReef: { taps: [0, .028, .058, .091, .129, .173], high: 1570, low: 430, tail: .028 },
  ventField: { taps: [0, .041, .104], high: 1230, low: 305, tail: .045 },
  blueHole: { taps: [0, .146], high: 1060, low: 315, tail: .057 },
  abyssalEye: { taps: [0,.131,.324], high: 790, low: 168, tail: .083 },
  veiledEye: { taps: [0], high: 354, low: 211, tail: .20 },
  lanternfish: { high: 2180, low: 780, tail: .019 },
  oarfish: { taps: [0, .018, .044], high: 2660, low: 1120, tail: .021 },
};
const usualReturn = { taps: [0, .039, .095], high: 1430, low: 450, tail: .042 };
const outgoingClick = { taps: [0, .052, .096, .132, .161], high: 3100, low: 870, tail: .017 };

export function createSfx(ctx, buses, noise, rng, voices) {
  // buses: { near, far, whale, ui }
  function src(buffer, rate = 1) {
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.playbackRate.value = rate;
    return s;
  }
  function filt(type, f, q) {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
  function pan(v) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(v, -1, 1);
    return p;
  }

  function flap(strength, now) {
    if (voices.count('flap') >= 5) return;
    const s = clamp(strength, 0.05, 1);
    const t = now + 0.005;
    const n = src(noise.pink, 0.9 + rng() * 0.2);
    const bp = filt('bandpass', 420, 1.1);
    bp.frequency.setValueAtTime(320 + 150 * s, t);
    bp.frequency.exponentialRampToValueAtTime(900 + 500 * s, t + 0.07);
    bp.frequency.exponentialRampToValueAtTime(380, t + 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.32 * s, t + 0.055);
    g.gain.setTargetAtTime(0, t + 0.055, 0.07);
    const p = pan((rng() * 2 - 1) * 0.18);
    n.connect(bp).connect(g).connect(p).connect(buses.near);
    // soft low push of the downstroke
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.14);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.09 * s, t + 0.03);
    og.gain.setTargetAtTime(0, t + 0.03, 0.04);
    o.connect(og).connect(p);
    const end = t + 0.5;
    n.start(t, rng() * 4);
    n.stop(end);
    o.start(t);
    o.stop(end);
    voices.add('flap', end + 0.05, [n, bp, g, p, o, og]);
  }

  function rush(now, peak, dur, panFrom, panTo, fLo, fHi) {
    const t = now + 0.01;
    const n = src(noise.pink, 1);
    const bp = filt('bandpass', fLo, 1.0);
    bp.frequency.setValueAtTime(fLo, t);
    bp.frequency.exponentialRampToValueAtTime(fHi, t + dur * 0.45);
    bp.frequency.exponentialRampToValueAtTime(fLo * 1.2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.42);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const p = pan(panFrom);
    p.pan.setValueAtTime(panFrom, t);
    p.pan.linearRampToValueAtTime(panTo, t + dur);
    n.connect(bp).connect(g).connect(p).connect(buses.near);
    n.start(t, rng() * 4);
    n.stop(t + dur + 0.05);
    voices.add('rush', t + dur + 0.1, [n, bp, g, p]);
  }

  function chime(midi, now, vel) {
    const t = now + 0.01;
    const f = mtof(midi);
    const nodes = [];
    const out = ctx.createGain();
    out.gain.value = vel;
    out.connect(buses.near);
    nodes.push(out);
    // bright bell: fundamental, octave, and inharmonic shimmer partials
    const parts = [[1, 0.13, 1.6], [2, 0.06, 1.0], [3.01, 0.03, 0.5], [4.17, 0.025, 0.3], [5.43, 0.015, 0.2]];
    for (const [ratio, amp, decay] of parts) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f * ratio;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.002);
      g.gain.setTargetAtTime(0, t + 0.002, decay / 4);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 2.2);
      nodes.push(o, g);
    }
    // a soft fifth above, a moment later: the ring "answers"
    const o5 = ctx.createOscillator();
    const g5 = ctx.createGain();
    o5.frequency.value = f * 1.5;
    g5.gain.setValueAtTime(0, t + 0.09);
    g5.gain.linearRampToValueAtTime(0.045, t + 0.1);
    g5.gain.setTargetAtTime(0, t + 0.1, 0.4);
    o5.connect(g5).connect(out);
    o5.start(t + 0.09);
    o5.stop(t + 2.4);
    nodes.push(o5, g5);
    // a little of the chime goes to the hall
    const send = ctx.createGain();
    send.gain.value = 0.6;
    out.connect(send).connect(buses.far);
    nodes.push(send);
    voices.add('gate', t + 2.5, nodes);
  }

  function gate(index, midi, now) {
    if (voices.count('gate') >= 6) return;
    const i = clamp(Math.floor(index), 0, 100);
    chime(midi, now, 0.9 + 0.1 * clamp01(i / 8));
    if (voices.count('rush') < 4) {
      const side = rng() < 0.5 ? -1 : 1;
      rush(now, 0.22, 0.7, -0.7 * side, 0.7 * side, 600, 2800);
    }
  }

  function roll(now) {
    if (voices.count('rush') >= 4) return;
    const side = rng() < 0.5 ? -1 : 1;
    rush(now, 0.2, 0.95, -0.85 * side, 0.85 * side, 380, 2200);
  }

  function splash(strength, now, kind) {
    if (voices.count('splash') >= 3) return;
    const breach = kind === 'breach';
    const s = clamp(strength, 0.05, 1);
    const t = now + 0.005;
    const dur = 0.35 + 0.6 * s;
    const n = src(noise.white, 1);
    const hp = filt('highpass', 900, 0.6);
    hp.frequency.setValueAtTime(breach ? 950 : 1550, t);
    hp.frequency.exponentialRampToValueAtTime(breach ? 3600 : 450, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime((breach ? 0.19 : 0.28) * s, t + 0.012);
    g.gain.setTargetAtTime(0, t + 0.012, dur / 4);
    n.connect(hp).connect(g).connect(buses.near);
    // plunge
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.22);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime((breach ? 0.035 : 0.14) * s, t + 0.015);
    og.gain.setTargetAtTime(0, t + 0.015, 0.06);
    o.connect(og).connect(buses.near);
    // droplets: one oscillator, many tiny rising blips
    const d = ctx.createOscillator();
    const dg = ctx.createGain();
    const dp = pan((rng() * 2 - 1) * 0.4);
    dg.gain.value = 0;
    const drops = 5 + Math.floor(9 * s);
    let tt = t + (breach ? 0.18 : 0.04);
    for (let k = 0; k < drops; k++) {
      const f0 = breach ? 1400 + rng() * 1700 : 390 + 750 * k / drops + rng() * 340;
      const len = 0.025 + rng() * 0.035;
      d.frequency.setValueAtTime(f0, tt);
      d.frequency.exponentialRampToValueAtTime(f0 * 1.6, tt + len);
      dg.gain.setValueAtTime(0, tt);
      dg.gain.linearRampToValueAtTime(0.05 * s * (1 - k / drops * 0.6), tt + 0.003);
      dg.gain.linearRampToValueAtTime(0, tt + len);
      tt += 0.03 + rng() * 0.09;
    }
    d.connect(dg).connect(dp).connect(buses.far);
    const end = Math.max(t + dur + 0.3, tt + 0.1);
    n.start(t, rng() * 4);
    n.stop(end);
    o.start(t);
    o.stop(t + 0.6);
    d.start(t);
    d.stop(end);
    voices.add('splash', end + 0.05, [n, hp, g, o, og, d, dg, dp]);
  }

  // A short broadband click train, followed by a softer, lower return in stereo.
  function dolphinClick(now, returning = false, direction = 0, range = 0, kind, scatter) {
    if (voices.count('dolphin') >= 3) return;
    const panner = pan(direction);
    panner.connect(returning ? buses.near : buses.ui);
    const nodes = [panner];
    const profile = returning ? reflections[kind] ?? usualReturn : outgoingClick;
    let end = now;
    for (const offset of (kind === 'lanternfish' ? scatter ?? [0] : profile.taps)) {
      const at = now + .006 + offset;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.setValueAtTime(profile.high, at);
      osc.frequency.exponentialRampToValueAtTime(profile.low, at + .014);
      const amplitude = kind === 'lanternfish' ? .10 : kind === 'glassGarden' ? .085 : .28;
      const strength = returning ? amplitude * Math.exp(-5 * offset) / (1 + range / 130) : .14;
      gain.gain.setValueAtTime(.00001, at);
      gain.gain.exponentialRampToValueAtTime(strength, at + .0015);
      gain.gain.exponentialRampToValueAtTime(.00001, at + profile.tail);
      osc.connect(gain).connect(panner);
      osc.start(at);
      end = at + Math.max(.05, profile.tail);
      osc.stop(end);
      nodes.push(osc, gain);
    }
    voices.add('dolphin', end + .04, nodes);
  }

  // The centre sings a bowed A. A fifth arrives from one side, then the
  // other watcher adds a near-unison whose overtones beat against both.
  function choirNote(now, role, direction) {
    if (voices.count('choirNote') >= 3) return;
    const fundamental = [110, 164.8, 111.7][role];
    if (!fundamental) return;
    const output = pan(direction);
    output.connect(buses.far);
    const nodes = [output];
    const duration = role === 0 ? 4.8 : 3.4;
    for (const [i, multiple] of [1, 2, 3, 4.01].entries()) {
      const voice = ctx.createOscillator(), gain = ctx.createGain();
      const hz = fundamental * multiple, start = now + .06 * i;
      const peak = (role === 0 ? .098 : .071) / (1 + .85 * i);
      voice.frequency.setValueAtTime(hz * .987, start);
      voice.frequency.exponentialRampToValueAtTime(hz, start + .65);
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + .47);
      gain.gain.exponentialRampToValueAtTime(peak * .60, start + duration * .57);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      voice.connect(gain).connect(output);
      voice.start(start); voice.stop(start + duration);
      nodes.push(voice, gain);
    }
    voices.add('choirNote', now + duration + .21, nodes);
  }

  // The eye chord has a much lower fundamental. Only the moving reef
  // sounds it. Offset its harmonics across the basin like water in long pipes.
  function reefBreath(now, direction) {
    if (voices.count('reefBreath')) return;
    const nodes = [], end = now + REEF_BREATH_SECONDS;
    for (const [i, hz] of [27.5, 55.2, 82.1, 137.4].entries()) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      const side = pan(.52 * direction + [-.11,.19,-.48,.54][i]);
      const at = now + i * .23, peak = [.115,.085,.051,.028][i];
      osc.frequency.setValueAtTime(hz * 1.04, at);
      osc.frequency.exponentialRampToValueAtTime(hz * .967, now + 4.5);
      osc.frequency.exponentialRampToValueAtTime(hz, end);
      gain.gain.setValueAtTime(.0001, at);
      gain.gain.linearRampToValueAtTime(peak, now + 3.9 + i * .16);
      gain.gain.exponentialRampToValueAtTime(peak * .35, now + 6.8);
      gain.gain.exponentialRampToValueAtTime(.0001, end);
      osc.connect(gain).connect(side).connect(buses.far);
      osc.start(at); osc.stop(end);
      nodes.push(osc, gain, side);
    }
    const wash = src(noise.pink, .72), throat = filt('bandpass', 175, .78);
    const gust = ctx.createGain(), side = pan(direction * .3);
    wash.loop = true;
    throat.frequency.setValueAtTime(160, now);
    throat.frequency.exponentialRampToValueAtTime(480, now + 5.9);
    throat.frequency.exponentialRampToValueAtTime(115, end);
    gust.gain.setValueAtTime(.0001, now);
    gust.gain.linearRampToValueAtTime(.10, now + 3);
    gust.gain.linearRampToValueAtTime(.025, now + 4.5);
    gust.gain.linearRampToValueAtTime(.17, now + 6.2);
    gust.gain.exponentialRampToValueAtTime(.0001, end);
    wash.connect(throat).connect(gust).connect(side).connect(buses.far);
    wash.start(now); wash.stop(end);
    voices.add('reefBreath', end + .3, [...nodes, wash, throat, gust, side]);
  }

  // The far valve carries the same low A as the first breath. Its thin shell
  // brings out the upper partials as it lifts, audible even on small speakers.
  function ridgeLift(now, direction, range) {
    if (voices.count('ridgeLift')) return;
    const strength = (1-smoothstep(400,520,range))/(1+range/260);
    const output = pan(direction), nodes = [output];
    output.connect(buses.far);
    const end = now + 5.6;
    for (const [i,hz] of [55.2,137.4,220.8,222.3].entries()) {
      const voice = ctx.createOscillator(), gain = ctx.createGain();
      const start = now+.14*i, peak = [.12,.083,.051,.028][i]*strength;
      voice.frequency.setValueAtTime(hz*.987,start);
      voice.frequency.exponentialRampToValueAtTime(hz,now+2.8);
      gain.gain.setValueAtTime(.00001,start);
      gain.gain.linearRampToValueAtTime(peak,now+2.4+.12*i);
      gain.gain.exponentialRampToValueAtTime(.00001,end);
      voice.connect(gain).connect(output);
      voice.start(start); voice.stop(end);
      nodes.push(voice,gain);
    }
    voices.add('ridgeLift',end+.25,nodes);
  }

  // Water starts whispering through the teeth of the open gill. Its much
  // larger cavity picks up the same low A heard outside on the lifting ridge.
  function gillTurn(now, direction, range) {
    if (voices.count('gillTurn')) return;
    const level = 1/(1+range/95), end = now+5.8;
    const side = pan(direction*.63), wash = src(noise.pink,.78);
    const throat = filt('bandpass',710,.88), air = ctx.createGain();
    wash.loop = true;
    throat.frequency.setValueAtTime(710,now);
    throat.frequency.exponentialRampToValueAtTime(215,now+2.9);
    air.gain.setValueAtTime(.00001,now);
    air.gain.linearRampToValueAtTime(.24*level,now+.95);
    air.gain.exponentialRampToValueAtTime(.0001,end);
    wash.connect(throat).connect(air).connect(side).connect(buses.near);
    wash.start(now); wash.stop(end);
    const nodes=[wash,throat,air,side];
    for (const [i,hz] of [55.2,110.4,165.1].entries()) {
      const reed=ctx.createOscillator(), gain=ctx.createGain(), start=now+.15*i;
      reed.frequency.setValueAtTime(hz*1.035,start);
      reed.frequency.exponentialRampToValueAtTime(hz,now+1.8+.13*i);
      gain.gain.setValueAtTime(.00001,start);
      gain.gain.linearRampToValueAtTime(level*.096/(1+i*.65),now+1.45+.22*i);
      gain.gain.exponentialRampToValueAtTime(.00001,end);
      reed.connect(gain).connect(side);
      reed.start(start); reed.stop(end);
      nodes.push(reed,gain);
    }
    voices.add('gillTurn',end+.25,nodes);
  }

  // Close, slightly beating partials rise apart when the eye fixes on the
  // swimmer and collapse toward a single low note as the route folds.
  function abyssalEye(now, action, direction, choir) {
    if (voices.count('abyssalEye') >= 3) return;
    if (action === 'stir') {
      // A low breath through the crown. Long, nearly coincident upper
      // partials first sound like the glass on the ridge, then open apart.
      const output = pan(direction);
      output.connect(buses.far);
      const nodes = [output];
      for (const [i,hz] of [76,153,229,461.5,466].entries()) {
        const start = now + .055*i, duration = 2.45-.13*i;
        const voice = ctx.createOscillator(), gain = ctx.createGain();
        voice.frequency.setValueAtTime(hz*.94,start);
        voice.frequency.exponentialRampToValueAtTime(hz*(1.015+i*.007),start+duration*.72);
        gain.gain.setValueAtTime(.0001,start);
        gain.gain.exponentialRampToValueAtTime(.093/(1+i*.45),start+.36+.04*i);
        gain.gain.exponentialRampToValueAtTime(.0001,start+duration);
        voice.connect(gain).connect(output);
        voice.start(start); voice.stop(start+duration);
        nodes.push(voice,gain);
      }
      voices.add('abyssalEye',now+2.52,nodes);
      return;
    }
    const fold=action==='fold', blink=action==='break';
    const duration=blink ? .70 : fold ? 1.75 : 2.3;
    const panner=pan(direction);
    panner.connect(buses.far);
    const nodes=[panner];
    const tones=choir ? [54,81,116,167] : [49,75.3,123];
    for (const [i,hz] of tones.entries()) {
      const start=now+.013+i*(blink?.022:.064), end=start+duration;
      const oscillator=ctx.createOscillator(), gain=ctx.createGain();
      oscillator.type=i===0 ? 'sine' : 'triangle';
      oscillator.frequency.setValueAtTime(hz*(blink?1.45:1),start);
      oscillator.frequency.exponentialRampToValueAtTime(fold?38+i*2.3:blink?hz*1.82:hz*(1.12+i*.018),end);
      gain.gain.setValueAtTime(.0001,start);
      gain.gain.exponentialRampToValueAtTime((fold?.21:blink?.10:.136)/(1+i*.8),start+duration*(blink?.10:.31));
      gain.gain.exponentialRampToValueAtTime(.0001,end);
      oscillator.connect(gain).connect(panner);
      oscillator.start(start); oscillator.stop(end);
      nodes.push(oscillator,gain);
    }
    voices.add('abyssalEye',now+duration+.38,nodes);
  }

  // A thump as heavy as the blow: a brush is a soft pat, a full strike has weight under it.
  function thud(strength, now) {
    if (voices.count('thud') >= 2) return;
    const s = clamp(strength, 0.05, 1);
    const heft = s * (0.45 + 0.75 * s);
    const t = now + 0.005;
    const n = src(noise.brown, 1);
    const lp = filt('lowpass', 220 + 340 * s, 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.26 * heft, t + 0.02);
    g.gain.setTargetAtTime(0, t + 0.02, 0.07 + 0.07 * s);
    n.connect(lp).connect(g).connect(buses.near);
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.setValueAtTime(90 - 18 * s, t);
    o.frequency.exponentialRampToValueAtTime(44 - 10 * s, t + 0.24);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.17 * heft, t + 0.018);
    og.gain.setTargetAtTime(0, t + 0.018, 0.06 + 0.07 * s);
    o.connect(og).connect(buses.near);
    const end = t + 0.9;
    n.start(t, rng() * 4);
    n.stop(end);
    o.start(t);
    o.stop(end);
    voices.add('thud', end + 0.05, [n, lp, g, o, og]);
  }

  // A struck tone built from a few sine partials: [ratio, level, seconds to die].
  // `air` is how much of it goes off into the hall. Returns nothing; the voice is tracked.
  function tone(cat, midi, t, parts, { vel = 1, attack = 0.004, air = 0.6, where = 0 } = {}) {
    const f = mtof(midi);
    const nodes = [];
    const out = ctx.createGain();
    out.gain.value = vel;
    const p = pan(where);
    out.connect(p).connect(buses.near);
    const send = ctx.createGain();
    send.gain.value = air;
    p.connect(send).connect(buses.far);
    nodes.push(out, p, send);
    let end = t;
    for (const [ratio, level, decay] of parts) {
      if (f * ratio > 9000) continue;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f * ratio;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + attack);
      g.gain.setTargetAtTime(0, t + attack, decay / 5);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + attack + decay);
      end = Math.max(end, t + attack + decay);
      nodes.push(o, g);
    }
    voices.add(cat, end + 0.05, nodes);
  }

  // One link of a chain: a small wooden-and-glass note, a step higher than the last.
  const LINK = [[1, 0.085, 1.1], [2.001, 0.026, 0.7], [3.98, 0.012, 0.16]];
  function link(midi, now, vel = 1) {
    if (voices.count('chain') >= 7) return;
    tone('chain', midi, now + 0.01, LINK, { vel, attack: 0.008, air: 0.9, where: (rng() - 0.5) * 0.5 });
  }

  // The wisp's rising scale: brighter and longer, like struck glass.
  const WISP = [[1, 0.09, 2.2], [2, 0.034, 1.5], [3.01, 0.02, 0.9], [5.4, 0.008, 0.35]];
  function wisp(midi, now) {
    if (voices.count('wisp') >= 11) return;
    tone('wisp', midi, now + 0.01, WISP, { attack: 0.006, air: 1.1, where: (rng() - 0.5) * 0.8 });
  }

  // A warm bell for a place first reached: a low strike, its hum, and a fifth that answers.
  const BELL = [[0.5, 0.055, 5], [1, 0.1, 4.2], [1.19, 0.022, 2.4], [2, 0.05, 2.8], [2.74, 0.026, 1.6], [4.07, 0.01, 0.7]];
  function bell(midi, now, vel = 1) {
    if (voices.count('bell') >= 4) return;
    tone('bell', midi, now + 0.03, BELL, { vel, attack: 0.012, air: 1 });
    tone('bell', midi + 7, now + 0.55, BELL, { vel: vel * 0.45, attack: 0.03, air: 1.3, where: 0.25 });
  }

  // Two or three soft notes: the thread light setting off, or the wind letting go.
  const SOFT = [[1, 0.05, 1.6], [2.003, 0.012, 1.0]];
  function phrase(midis, now, gap, vel) {
    if (voices.count('phrase') >= 6) return;
    midis.forEach((m, i) => tone('phrase', m, now + 0.05 + i * gap, SOFT, { vel, attack: 0.06, air: 1.2, where: (i - 1) * 0.3 }));
  }

  // Passing close to something: air torn past one ear.
  function whoosh(side, strength, now) {
    if (voices.count('rush') >= 4) return;
    const s = clamp(strength, 0.1, 1);
    const to = side || (rng() < 0.5 ? -1 : 1);
    rush(now, 0.09 + 0.13 * s, 0.42 + 0.16 * (1 - s), to * 0.1, to * 0.9, 420, 1700 + 1500 * s);
  }

  // Thrown upward: a long rising rush with a push underneath.
  function launch(strength, now) {
    if (voices.count('rush') >= 4) return;
    const s = clamp(strength, 0.1, 1);
    rush(now, 0.24 * s, 1.5, -0.2, 0.2, 240, 3000);
    tone('push', 33, now + 0.02, [[1, 0.2, 0.9], [2, 0.07, 0.6]], { vel: s, attack: 0.09, air: 0.4 });
  }

  // pan and behind say where the singer really is, so that it can be found by ear.
  function whale(distance, now, bearing = 0, behind = 0) {
    if (voices.count('whale') >= 2) return;
    const dist = clamp(distance, 0, 20000);
    const atten = 1 / (1 + dist / 700);
    const lpF = lerp(2600, 500, smoothstep(150, 4000, dist)) * (1 - 0.55 * behind);
    const out = ctx.createGain();
    out.gain.value = clamp(0.9 * atten, 0.08, 0.9);
    const lp = filt('lowpass', lpF, 0.5);
    const p = pan(clamp(bearing, -1, 1) * 0.85);
    out.connect(lp).connect(p).connect(buses.whale);
    const nodes = [out, lp, p];
    let t = now + 0.1;
    const phrases = 2 + Math.floor(rng() * 2);
    const f0 = 95 + rng() * 70;
    for (let k = 0; k < phrases; k++) {
      const dur = 2.6 + rng() * 2.2;
      const type = rng();
      const o = ctx.createOscillator();
      o.type = 'triangle';
      const sub = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const mg = ctx.createGain();
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      const form = filt('bandpass', 650, 1.6);
      const g = ctx.createGain();
      const sg = ctx.createGain();
      // pitch contour: moan, upsweep, or descending cry
      let a, b, cEnd;
      if (type < 0.4) { a = f0; b = f0 * 1.45; cEnd = f0 * 0.82; }
      else if (type < 0.75) { a = f0 * 1.6; b = f0 * 3.2; cEnd = f0 * 2.6; }
      else { a = f0 * 2.4; b = f0 * 2.0; cEnd = f0 * 1.1; }
      for (const osc of [o, sub]) {
        const r = osc === sub ? 0.5 : 1;
        osc.frequency.setValueAtTime(a * r, t);
        osc.frequency.exponentialRampToValueAtTime(b * r, t + dur * 0.45);
        osc.frequency.exponentialRampToValueAtTime(cEnd * r, t + dur);
      }
      mod.frequency.setValueAtTime(a * 0.5, t);
      mod.frequency.exponentialRampToValueAtTime(b * 0.5, t + dur * 0.45);
      mod.frequency.exponentialRampToValueAtTime(cEnd * 0.5, t + dur);
      mg.gain.setValueAtTime(a * 0.3, t);
      mg.gain.linearRampToValueAtTime(a * 0.9, t + dur * 0.5);
      mg.gain.linearRampToValueAtTime(a * 0.2, t + dur);
      lfo.frequency.value = 4.2 + rng() * 1.5;
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(a * 0.025, t + dur);
      form.frequency.setValueAtTime(500, t);
      form.frequency.linearRampToValueAtTime(900 + rng() * 500, t + dur * 0.5);
      form.frequency.linearRampToValueAtTime(450, t + dur);
      mod.connect(mg).connect(o.frequency);
      lfo.connect(lg).connect(o.frequency);
      lg.connect(sub.frequency);
      o.connect(form).connect(g).connect(out);
      sub.connect(sg).connect(out);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.22, t + dur * 0.3);
      g.gain.setValueAtTime(0.22, t + dur * 0.65);
      g.gain.linearRampToValueAtTime(0, t + dur);
      sg.gain.setValueAtTime(0, t);
      sg.gain.linearRampToValueAtTime(0.1, t + dur * 0.35);
      sg.gain.linearRampToValueAtTime(0, t + dur);
      for (const osc of [o, sub, mod, lfo]) { osc.start(t); osc.stop(t + dur + 0.05); }
      nodes.push(o, sub, mod, mg, lfo, lg, form, g, sg);
      t += dur + 0.8 + rng() * 1.4;
    }
    voices.add('whale', t + 0.2, nodes);
  }

  function shutter(now) {
    if (voices.count('ui') >= 3) return;
    const t = now + 0.005;
    const n = src(noise.white, 1);
    const hp = filt('highpass', 2200, 0.7);
    const g = ctx.createGain();
    g.gain.value = 0;
    for (const [at, amp] of [[0, 0.22], [0.075, 0.16]]) {
      g.gain.setValueAtTime(0, t + at);
      g.gain.linearRampToValueAtTime(amp, t + at + 0.0015);
      g.gain.setTargetAtTime(0, t + at + 0.0015, 0.006);
    }
    n.connect(hp).connect(g).connect(buses.ui);
    // little mechanical body resonance
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.value = 1900;
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.03, t + 0.002);
    og.gain.setTargetAtTime(0, t + 0.002, 0.012);
    o.connect(og).connect(buses.ui);
    const end = t + 0.25;
    n.start(t, rng() * 4);
    n.stop(end);
    o.start(t);
    o.stop(end);
    voices.add('ui', end + 0.05, [n, hp, g, o, og]);
  }

  // A luminous starfire lance cast from the wings (brighter & richer when Riposte-empowered).
  function skybolt(empowered, now) {
    if (voices.count('spell') >= 5) return;
    const t = now + 0.004;
    const nodes = [];
    const o = ctx.createOscillator(), o2 = ctx.createOscillator();
    o.type = 'triangle';
    o2.type = 'sine';
    const base = empowered ? 1120 : 880;
    o.frequency.setValueAtTime(base * 0.65, t);
    o.frequency.exponentialRampToValueAtTime(base * 2.1, t + 0.09);
    o.frequency.exponentialRampToValueAtTime(base * 0.55, t + 0.42);
    o2.frequency.setValueAtTime(base * 1.5, t);
    o2.frequency.exponentialRampToValueAtTime(base * 3.0, t + 0.11);
    o2.frequency.exponentialRampToValueAtTime(base * 1.1, t + 0.45);
    const g = ctx.createGain(), g2 = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(empowered ? 0.16 : 0.12, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.46);
    g2.gain.setValueAtTime(0, t);
    g2.gain.linearRampToValueAtTime(empowered ? 0.11 : 0.075, t + 0.015);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    const lp = filt('lowpass', empowered ? 6200 : 4400, 1.2);
    o.connect(g).connect(lp);
    o2.connect(g2).connect(lp);
    lp.connect(buses.near);
    lp.connect(buses.far);
    const n = src(noise.white, 1), bp = filt('bandpass', 2400, 1.4), ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.11, t + 0.014);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    n.connect(bp).connect(ng).connect(buses.near);
    o.start(t); o.stop(t + 0.48);
    o2.start(t); o2.stop(t + 0.52);
    n.start(t, rng() * 3); n.stop(t + 0.28);
    nodes.push(o, o2, g, g2, lp, n, bp, ng);
    voices.add('spell', t + 0.58, nodes);
  }

  // The rival's crimson Cinderbolt: ominous rising whistle while charging, fire-crack when loosed.
  function cinderbolt(charge, now) {
    if (voices.count('spell') >= 5) return;
    const t = now + 0.004;
    const o = ctx.createOscillator(), g = ctx.createGain();
    if (charge) {
      o.type = 'sawtooth';
      const bp = filt('bandpass', 420, 3.2);
      o.frequency.setValueAtTime(210, t);
      o.frequency.exponentialRampToValueAtTime(620, t + 0.85);
      bp.frequency.setValueAtTime(360, t);
      bp.frequency.exponentialRampToValueAtTime(1450, t + 0.85);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.65);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.92);
      o.connect(bp).connect(g).connect(buses.far);
      o.start(t); o.stop(t + 0.94);
      voices.add('spell', t + 0.98, [o, bp, g]);
    } else {
      o.type = 'sawtooth';
      const lp = filt('lowpass', 1900, 1.4);
      o.frequency.setValueAtTime(520, t);
      o.frequency.exponentialRampToValueAtTime(130, t + 0.34);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      o.connect(lp).connect(g).connect(buses.near);
      const n = src(noise.pink, 1), nf = filt('bandpass', 1200, 0.9), ng = ctx.createGain();
      ng.gain.setValueAtTime(0, t);
      ng.gain.linearRampToValueAtTime(0.13, t + 0.018);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      n.connect(nf).connect(ng).connect(buses.near);
      o.start(t); o.stop(t + 0.4);
      n.start(t, rng() * 3); n.stop(t + 0.35);
      voices.add('spell', t + 0.45, [o, lp, g, n, nf, ng]);
    }
  }

  // Gale Ward or Perfect Evade crystalline shimmer.
  function parry(perfect, now) {
    if (voices.count('parry') >= 4) return;
    rush(now, 0.14, 0.36, -0.35, 0.35, 700, 3200);
    const base = perfect ? 76 : 71;
    tone('parry', base, now + 0.005, [[1, 0.11, 0.9], [2.005, 0.06, 0.7], [3.01, 0.032, 0.45]], { attack: 0.004, air: 1.0 });
    if (perfect) tone('parry', base + 7, now + 0.055, [[1, 0.10, 1.1], [2, 0.045, 0.8]], { attack: 0.004, air: 1.2, where: 0.25 });
  }

  // Deflecting a rival spell straight back: resonant metallic bell-clash + sub-punch.
  function clash(strength, now) {
    const s = clamp(strength, 0.2, 1);
    thud(s * 0.9, now);
    if (voices.count('clash') >= 3) return;
    tone('clash', 74, now + 0.004, [[1, 0.14, 1.4], [1.498, 0.09, 1.1], [2.38, 0.065, 0.75], [3.76, 0.04, 0.45]], { vel: s, attack: 0.003, air: 1.2 });
    tone('clash', 86, now + 0.035, [[1, 0.09, 1.2], [2, 0.04, 0.8]], { vel: s, attack: 0.003, air: 1.3, where: -0.2 });
  }

  // Sweeping arcane wind-slash on foot.
  function groundSlash(heavy, now) {
    if (voices.count('slash') >= 4) return;
    rush(now, heavy ? 0.20 : 0.14, heavy ? 0.36 : 0.28, -0.55, 0.55, 480, heavy ? 3100 : 2300);
    tone('slash', heavy ? 69 : 64, now + 0.01, [[1, 0.08, 0.42], [2.02, 0.04, 0.28], [3.5, 0.018, 0.16]], { attack: 0.005, air: 0.7 });
  }

  // Triumphant harmonic fanfare when vanquishing a rival wizard or shadow stalker.
  function victory(rootMidi, now) {
    const root = rootMidi < 55 ? rootMidi + 12 : rootMidi;
    const chord = [root, root + 7, root + 12, root + 14, root + 19];
    chord.forEach((m, i) => {
      tone('bell', m, now + 0.04 + i * 0.16, BELL, { vel: 0.72 - i * 0.07, attack: 0.014, air: 1.35, where: (i - 2) * 0.22 });
    });
  }

  // Mother and calf sing the same fifth in opposite directions. The Hollow
  // gets the interval wrong by a semitone. Both voices follow the local score.
  function crossing(rootMidi, part, now) {
    if (voices.count('crossing') >= 8) return;
    const root = rootMidi > 54 ? rootMidi - 12 : rootMidi;
    // A beaten bell has a hum an octave down and a minor-third partial.
    // Its little false fifth beats against the low voice as the wave passes.
    if (part === 'toll' || part === 'belfry') {
      const hard = part === 'toll';
      tone('crossing', root - 5, now + .003,
        [[.5,.125,3.9],[1,.123,3.3],[1.193,.072,1.77],[1.507,.058,2.45],[2.002,.038,1.61],[2.75,.028,.86],[4.13,.017,.36]],
        { vel: hard ? 1 : .64, attack: hard ? .004 : .27, air: 1.5 });
      if (hard) rush(now, .31, .42, -.18, .18, 94, 440);
      return;
    }
    if (part === 'inhale') {
      rush(now, 2.3, .23, -.65, .38, 156, 2240);
      tone('crossing', root + 11, now, [[1,.084,2.2],[1.016,.058,2.32],[2.31,.028,1.57]], { attack: 1.13, air: 1.2 });
      return;
    }
    const low = [[1, 0.118, 3.4], [1.005, 0.048, 3.6], [1.999, 0.026, 2.4], [3.01, 0.014, 1.7]];
    const high = [[1, 0.087, 2.2], [2.002, 0.024, 1.8], [3.992, 0.008, 0.93]];
    const sing = (offset, when, calf, where) => tone('crossing', root + offset, now + when,
      calf ? high : low, { attack: calf ? 0.075 : 0.22, vel: 0.92, air: 1.18, where });
    if (part === 'singer' || part === 'stone' || part === 'home') {
      sing(0, 0.02, false, -0.34);
      sing(7, 0.88, false, -0.12);
    }
    if (part === 'hollow') {
      sing(6, 0.03, false, 0.25);
      sing(0, 0.75, false, -0.31);
    }
    if (part === 'unseal') {
      sing(12, .01, true, -.41);
      sing(19, .22, true, .38);
      sing(24, .41, true, 0);
    }
    if (part === 'calf' || part === 'home') {
      const delay = part === 'home' ? 1.9 : 0.01;
      sing(19, delay, true, 0.45);
      sing(12, delay + 0.56, true, 0.24);
      if (part === 'home') {
        sing(7, 3.63, false, -0.1);
        sing(19, 3.64, true, 0.11);
      }
    }
  }

  // Diegetic World Calling ripple + distant panned harmonic answer from the nearest unfound landmark.
  function worldEcho(rootMidi, panDir, resonance, now) {
    if (voices.count('echo') >= 4) return;
    const root = rootMidi < 54 ? rootMidi + 12 : rootMidi;
    tone('echo', root, now + 0.01, [[1, 0.075, 1.9], [2.002, 0.028, 1.3]], { vel: 0.8, attack: 0.025, air: 1.1 });
    if (resonance > 0.15) {
      const delay = 0.38 + (1 - resonance) * 0.55;
      tone('echo', root + 7, now + delay, [[1, 0.068, 2.8], [2, 0.024, 1.9], [3.005, 0.012, 1.1]], {
        vel: 0.45 + 0.45 * resonance, attack: 0.045, air: 1.5, where: clamp(panDir, -0.9, 0.9),
      });
    }
  }

  return { flap, gate, roll, splash, dolphinClick, abyssalEye, choirNote, reefBreath, ridgeLift, gillTurn, thud, whale, shutter, rush, link, wisp, bell, phrase, whoosh, launch, skybolt, cinderbolt, parry, clash, groundSlash, victory, worldEcho, crossing };
}
