// Non-musical one-shots: wingbeats, gate chime and rush, splash, soft
// terrain brush, barrel roll, sky whale song, camera shutter.
// Every voice registers its nodes with the voice tracker and has a cap.

import { clamp, clamp01, lerp, mtof, smoothstep } from './util.js';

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
  rockFace: hardWall, seabed: softBed, floor: softBed,
  reefArch: { taps: [0, .086], high: 1730, low: 470, tail: .042 },
  choirPillars: { taps: [0, .037, .079, .13], high: 2240, low: 570, tail: .028 },
  fossilReef: { taps: [0, .028, .058, .091, .129, .173], high: 1570, low: 430, tail: .028 },
  ventField: { taps: [0, .041, .104], high: 1230, low: 305, tail: .045 },
  blueHole: { taps: [0, .146], high: 1060, low: 315, tail: .057 },
  oarfish: { taps: [0, .018, .044], high: 2660, low: 1120, tail: .021 },
  deepEye: { taps: [0, .068, .155, .26], high: 1840, low: 240, tail: .095 },
  abyss: { taps: [0, .19], high: 740, low: 210, tail: .11 },
  pod: { taps: [0, .022, .052], high: 2480, low: 1240, tail: .024 },
  dolphin: { taps: [0, .022, .052], high: 2480, low: 1240, tail: .024 },
  serpent: { taps: [0, .048, .112], high: 1620, low: 340, tail: .065 },
};
const usualReturn = { taps: [0, .039, .095], high: 1430, low: 450, tail: .042 };
const outgoingClick = { taps: [0, .052, .096, .132, .161], high: 3100, low: 870, tail: .017 };

export function createSfx(ctx, buses, noise, rng, voices) {
  // buses: { near, far, whale, ui }
  function src(buffer, rate = 1) {
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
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

  function splash(strength, now) {
    if (voices.count('splash') >= 3) return;
    const s = clamp(strength, 0.05, 1);
    const t = now + 0.005;
    const dur = 0.35 + 0.6 * s;
    const n = src(noise.white, 1);
    const hp = filt('highpass', 900, 0.6);
    hp.frequency.setValueAtTime(700, t);
    hp.frequency.exponentialRampToValueAtTime(2400, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.28 * s, t + 0.012);
    g.gain.setTargetAtTime(0, t + 0.012, dur / 4);
    n.connect(hp).connect(g).connect(buses.near);
    // plunge
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.22);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.14 * s, t + 0.015);
    og.gain.setTargetAtTime(0, t + 0.015, 0.06);
    o.connect(og).connect(buses.near);
    // droplets: one oscillator, many tiny rising blips
    const d = ctx.createOscillator();
    const dg = ctx.createGain();
    const dp = pan((rng() * 2 - 1) * 0.4);
    dg.gain.value = 0;
    const drops = 5 + Math.floor(9 * s);
    let tt = t + 0.04;
    for (let k = 0; k < drops; k++) {
      const step = 0.03 + rng() * 0.09;
      const len = Math.min(0.025 + rng() * 0.035, step - 0.004);
      const atk = Math.min(0.003, len * 0.25);
      const f0 = 900 + rng() * 2200;
      d.frequency.setValueAtTime(f0, tt);
      d.frequency.exponentialRampToValueAtTime(f0 * 1.6, tt + len);
      dg.gain.setValueAtTime(0, tt);
      dg.gain.linearRampToValueAtTime(0.05 * s * (1 - k / drops * 0.6), tt + atk);
      dg.gain.linearRampToValueAtTime(0, tt + len);
      tt += step;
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
  // Returning echoes bypass the 650 Hz depth waterLp via buses.echo with gentle distance-only
  // high-frequency rolloff, keeping 1120-2660 Hz material signatures intact at 400 m depth.
  function dolphinClick(now, returning = false, direction = 0, range = 0, kind) {
    if (voices.count('dolphin') >= 5) return;
    const panner = pan(direction);
    const nodes = [panner];
    let target = panner;
    if (returning) {
      const distLp = filt('lowpass', lerp(4400, 1950, smoothstep(20, 260, Math.max(0, range))), 0.45);
      distLp.connect(panner);
      panner.connect(buses.echo || buses.ui);
      nodes.push(distLp);
      target = distLp;
    } else {
      panner.connect(buses.ui);
    }
    const profile = returning ? reflections[kind] ?? usualReturn : outgoingClick;
    let end = now;
    for (const offset of profile.taps) {
      const at = now + .006 + offset;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.setValueAtTime(profile.high, at);
      osc.frequency.exponentialRampToValueAtTime(profile.low, at + .014);
      const strength = returning ? .16 * Math.exp(-5 * offset) / (1 + Math.max(0, range) / 130) : .14;
      gain.gain.setValueAtTime(.00001, at);
      gain.gain.exponentialRampToValueAtTime(Math.max(.0001, strength), at + .0015);
      gain.gain.exponentialRampToValueAtTime(.00001, at + profile.tail);
      osc.connect(gain).connect(target);
      osc.start(at);
      end = Math.max(end, at + Math.max(.05, profile.tail));
      osc.stop(end);
      nodes.push(osc, gain);
    }
    // Pinging the Deep Eye leaves an unmistakable low abyssal resonant shimmer beneath the clicks.
    if (returning && kind === 'deepEye') {
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      const at = now + 0.02;
      sub.type = 'sine';
      sub.frequency.setValueAtTime(98, at);
      sub.frequency.exponentialRampToValueAtTime(64, at + 0.65);
      sg.gain.setValueAtTime(0, at);
      sg.gain.linearRampToValueAtTime(0.16 / (1 + Math.max(0, range) / 180), at + 0.04);
      sg.gain.setTargetAtTime(0, at + 0.08, 0.18);
      sub.connect(sg).connect(panner);
      sub.start(at);
      sub.stop(at + 0.9);
      end = Math.max(end, at + 0.9);
      nodes.push(sub, sg);
    }
    voices.add('dolphin', end + .04, nodes);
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

  // ---- Air-Fight Duel SFX (replacing recycled mammal kill/growl/caw)
  // Sharp wind-blade whistle telegraphing a rival stoop or strike.
  function duelTell(bearing, distance, strength, now) {
    if (voices.count('duel') >= 4) return;
    const s = clamp(strength, 0.2, 1);
    const atten = 1 / (1 + Math.max(0, distance) / 140);
    const lvl = clamp(s * atten, 0.18, 1);
    const t = now + 0.005;
    const dur = 0.36;
    const p = pan(bearing);
    p.pan.setValueAtTime(clamp(bearing * 0.65, -0.9, 0.9), t);
    p.pan.linearRampToValueAtTime(clamp(bearing * 0.95, -0.95, 0.95), t + dur);
    p.connect(buses.near);
    const nodes = [p];
    // High-Q wind blade slice
    const n = src(noise.white, 1.1);
    const bp = filt('bandpass', 1400, 5.5);
    bp.frequency.setValueAtTime(1150, t);
    bp.frequency.exponentialRampToValueAtTime(3400, t + dur * 0.42);
    bp.frequency.exponentialRampToValueAtTime(1500, t + dur);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.24 * lvl, t + 0.045);
    ng.gain.setTargetAtTime(0, t + dur * 0.45, 0.07);
    n.connect(bp).connect(ng).connect(p);
    n.start(t, rng() * 3); n.stop(t + dur + 0.12);
    // Razor air-whistle harmonic
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1480, t);
    o.frequency.exponentialRampToValueAtTime(2460, t + dur * 0.45);
    o.frequency.exponentialRampToValueAtTime(1260, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.09 * lvl, t + 0.035);
    og.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(og).connect(p);
    o.start(t); o.stop(t + dur + 0.04);
    nodes.push(n, bp, ng, o, og);
    voices.add('duel', t + dur + 0.15, nodes);
  }

  // Resonant wing-strike clash when combatants collide.
  function duelClash(bearing, strength, now) {
    if (voices.count('duel') >= 5) return;
    const s = clamp(strength, 0.25, 1);
    const t = now + 0.004;
    const p = pan(bearing);
    p.connect(buses.near);
    const farSend = ctx.createGain();
    farSend.gain.value = 0.45;
    p.connect(farSend).connect(buses.far);
    const nodes = [p, farSend];
    // Crisp feathered air crack
    const n = src(noise.pink, 1.35);
    const bp = filt('bandpass', 1100, 1.3);
    bp.frequency.setValueAtTime(1850, t);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.22);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.36 * s, t + 0.006);
    ng.gain.setTargetAtTime(0, t + 0.01, 0.055);
    n.connect(bp).connect(ng).connect(p);
    n.start(t, rng() * 3); n.stop(t + 0.42);
    nodes.push(n, bp, ng);
    // Resonant wing-strike impact body + subtle metallic ring
    for (const [f0, f1, amp, dec] of [[390, 165, 0.22, 0.075], [960, 880, 0.065, 0.14], [1480, 1390, 0.04, 0.11]]) {
      const o = ctx.createOscillator();
      o.type = f0 < 500 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dec * 2.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp * s, t + 0.004);
      g.gain.setTargetAtTime(0, t + 0.006, dec);
      o.connect(g).connect(p);
      o.start(t); o.stop(t + dec * 6);
      nodes.push(o, g);
    }
    voices.add('duel', t + 0.9, nodes);
  }

  // Crystalline golden parry chime + counter-surge wing rush for Perfect Deflect.
  function duelDeflect(midi, bearing, strength, now) {
    if (voices.count('duel') >= 5) return;
    const s = clamp(strength, 0.4, 1);
    const t = now + 0.004;
    const root = midi < 60 ? midi + 12 : midi;
    // Sparkling golden chime + fifth answer
    const PARRY = [[1, 0.14, 1.5], [1.5, 0.08, 1.2], [2, 0.075, 1.0], [3.01, 0.045, 0.65], [4.5, 0.025, 0.35]];
    tone('duel', root, t, PARRY, { vel: 1.05 * s, attack: 0.002, air: 1.0, where: bearing * 0.5 });
    tone('duel', root + 7, t + 0.055, [[1, 0.08, 1.3], [2, 0.04, 0.85]], { vel: 0.8 * s, attack: 0.004, air: 1.2, where: -bearing * 0.4 });
    // Explosive counter-surge air rush
    rush(now, 0.26 * s, 0.52, clamp(-bearing * 0.5, -0.7, 0.7), clamp(bearing * 0.7, -0.8, 0.8), 520, 3400);
  }

  // Deep kinetic thump + clipped feather burst when an aerial blow lands.
  function duelHit(bearing, strength, self, now) {
    if (voices.count('duel') >= 5) return;
    const s = clamp(strength, 0.25, 1);
    const t = now + 0.004;
    const p = pan(self ? bearing * 0.3 : bearing);
    p.connect(buses.near);
    const nodes = [p];
    // Weighty low kinetic thump
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(self ? 115 : 138, t);
    o.frequency.exponentialRampToValueAtTime(self ? 36 : 48, t + 0.24);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime((self ? 0.34 : 0.26) * s, t + 0.008);
    og.gain.setTargetAtTime(0, t + 0.012, self ? 0.09 : 0.065);
    o.connect(og).connect(p);
    o.start(t); o.stop(t + 0.65);
    // Compressed body punch
    const n = src(noise.brown, 1.1);
    const lp = filt('lowpass', self ? 360 : 520, 0.8);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.32 * s, t + 0.01);
    ng.gain.setTargetAtTime(0, t + 0.014, 0.075);
    n.connect(lp).connect(ng).connect(p);
    n.start(t, rng() * 3); n.stop(t + 0.55);
    // Clipped feather burst
    const f = src(noise.pink, 1.25);
    const fbp = filt('bandpass', 1600, 1.1);
    const fg = ctx.createGain();
    fg.gain.setValueAtTime(0, t);
    fg.gain.linearRampToValueAtTime(0.18 * s, t + 0.006);
    fg.gain.setTargetAtTime(0, t + 0.01, 0.045);
    f.connect(fbp).connect(fg).connect(p);
    f.start(t, rng() * 3); f.stop(t + 0.35);
    nodes.push(o, og, n, lp, ng, f, fbp, fg);
    voices.add('duel', t + 0.7, nodes);
  }

  // ---- Ecology & Ritual SFX
  // Crisp rider whistle/call (tap R), sharply distinct from sustained deep song.
  function call(midi, bearing, now) {
    if (voices.count('call') >= 2) return;
    const t = now + 0.006;
    const base = mtof(clamp(midi + 12, 69, 86));
    const p = pan(bearing);
    p.connect(buses.near);
    const send = ctx.createGain();
    send.gain.value = 0.85;
    p.connect(send).connect(buses.far);
    const nodes = [p, send];
    // Agile two-syllable curved whistle (fifth leap + crisp drop)
    const o = ctx.createOscillator();
    o.type = 'sine';
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    const g2 = ctx.createGain();
    g2.gain.value = 0.14;
    const g = ctx.createGain();
    // Syllable 1: quick lift
    o.frequency.setValueAtTime(base * 0.94, t);
    o.frequency.exponentialRampToValueAtTime(base * 1.12, t + 0.12);
    // Syllable 2: crisp high peak falling cleanly
    o.frequency.setValueAtTime(base * 1.32, t + 0.16);
    o.frequency.exponentialRampToValueAtTime(base * 1.5, t + 0.28);
    o.frequency.exponentialRampToValueAtTime(base * 1.18, t + 0.46);
    o2.frequency.setValueAtTime(base * 1.88, t);
    o2.frequency.exponentialRampToValueAtTime(base * 3.0, t + 0.28);
    o2.frequency.exponentialRampToValueAtTime(base * 2.36, t + 0.46);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.02);
    g.gain.linearRampToValueAtTime(0.02, t + 0.14);
    g.gain.linearRampToValueAtTime(0.16, t + 0.185);
    g.gain.setTargetAtTime(0, t + 0.34, 0.06);
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(p);
    // Soft airy breath chiff
    const n = src(noise.white, 1);
    const bp = filt('bandpass', base * 1.6, 3.5);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.055, t + 0.02);
    ng.gain.linearRampToValueAtTime(0.01, t + 0.14);
    ng.gain.linearRampToValueAtTime(0.06, t + 0.185);
    ng.gain.linearRampToValueAtTime(0, t + 0.46);
    n.connect(bp).connect(ng).connect(p);
    o.start(t); o2.start(t); n.start(t, rng() * 3);
    o.stop(t + 0.65); o2.stop(t + 0.65); n.stop(t + 0.55);
    nodes.push(o, o2, g2, g, n, bp, ng);
    voices.add('call', t + 0.72, nodes);
  }

  // Stereo hydrodynamic water whoosh for dolphin Q/E barrel rolls.
  function swimRoll(side, strength, now) {
    if (voices.count('swimRoll') >= 3) return;
    const s = clamp(strength, 0.25, 1);
    const dir = side ? Math.sign(side) : (rng() < 0.5 ? -1 : 1);
    const t = now + 0.006;
    const dur = 0.62;
    const p = pan(-0.75 * dir);
    p.pan.setValueAtTime(-0.75 * dir, t);
    p.pan.linearRampToValueAtTime(0.75 * dir, t + dur);
    p.connect(buses.echo || buses.near);
    const nodes = [p];
    // Bubbly hydrodynamic swirl
    const n = src(noise.pink, 0.95);
    const bp = filt('bandpass', 240, 1.35);
    bp.frequency.setValueAtTime(220, t);
    bp.frequency.exponentialRampToValueAtTime(1180, t + dur * 0.44);
    bp.frequency.exponentialRampToValueAtTime(280, t + dur);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.24 * s, t + dur * 0.34);
    ng.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(bp).connect(ng).connect(p);
    // Low aquatic displacement pulse
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(115, t);
    o.frequency.exponentialRampToValueAtTime(62, t + dur * 0.8);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.11 * s, t + 0.14);
    og.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(og).connect(p);
    n.start(t, rng() * 3); n.stop(t + dur + 0.05);
    o.start(t); o.stop(t + dur + 0.05);
    nodes.push(n, bp, ng, o, og);
    voices.add('swimRoll', t + dur + 0.1, nodes);
  }

  // Warm bronze bell + rising hearth flame bloom when igniting a Beacon Spire.
  function spireLight(midi, bearing, now) {
    if (voices.count('ritual') >= 3) return;
    const t = now + 0.01;
    const root = midi > 62 ? midi - 12 : midi;
    // Deep bronze temple bell strike
    const BRONZE = [[0.5, 0.075, 5.4], [1, 0.12, 4.6], [1.183, 0.032, 2.8], [2, 0.055, 3.0], [2.756, 0.03, 1.8], [4.07, 0.012, 0.9]];
    tone('ritual', root, t, BRONZE, { vel: 1.0, attack: 0.01, air: 1.1, where: bearing * 0.4 });
    // Rising hearth flame whoosh + ember sparkle
    const n = src(noise.pink, 0.95);
    const bp = filt('bandpass', 260, 0.9);
    bp.frequency.setValueAtTime(220, t);
    bp.frequency.exponentialRampToValueAtTime(2100, t + 1.15);
    bp.frequency.exponentialRampToValueAtTime(680, t + 2.4);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.22, t + 0.45);
    ng.gain.setTargetAtTime(0, t + 0.85, 0.48);
    const p = pan(bearing * 0.5);
    n.connect(bp).connect(ng).connect(p).connect(buses.near);
    n.start(t, rng() * 3); n.stop(t + 3.0);
    const nodes = [n, bp, ng, p];
    if (noise.crackle) {
      const cr = src(noise.crackle, 1.05);
      const hp = filt('highpass', 1800, 0.7);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0, t + 0.1);
      cg.gain.linearRampToValueAtTime(0.2, t + 0.55);
      cg.gain.setTargetAtTime(0, t + 0.9, 0.55);
      cr.connect(hp).connect(cg).connect(p);
      cr.start(t + 0.1, rng() * 2); cr.stop(t + 3.2);
      nodes.push(cr, hp, cg);
    }
    voices.add('ritual', t + 3.3, nodes);
  }

  // Shimmering sunlit leaf-rustle breath accompanying treeBless kalimba chord.
  function treeBless(now) {
    if (voices.count('ritual') >= 3) return;
    const t = now + 0.01;
    const n = src(noise.white, 1);
    const bp = filt('bandpass', 2400, 1.1);
    bp.frequency.setValueAtTime(1600, t);
    bp.frequency.exponentialRampToValueAtTime(4800, t + 1.1);
    bp.frequency.exponentialRampToValueAtTime(2200, t + 2.2);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(0.085, t + 0.45);
    ng.gain.setTargetAtTime(0, t + 0.8, 0.42);
    const p = pan(0);
    p.pan.setValueAtTime(-0.45, t);
    p.pan.linearRampToValueAtTime(0.45, t + 2.0);
    n.connect(bp).connect(ng).connect(p).connect(buses.far);
    n.start(t, rng() * 3); n.stop(t + 2.6);
    voices.add('ritual', t + 2.7, [n, bp, ng, p]);
  }

  // Deep modal harmonic Sky Whale duet reply tuned cleanly to the current key tonic.
  function whaleDuet(tonicMidi, distance, now, bearing = 0, behind = 0) {
    if (voices.count('whale') >= 2) return;
    const dist = clamp(distance, 0, 20000);
    const atten = 1 / (1 + dist / 900);
    const lpF = lerp(2800, 620, smoothstep(150, 4000, dist)) * (1 - 0.45 * behind);
    const out = ctx.createGain();
    out.gain.value = clamp(0.88 * atten, 0.14, 0.88);
    const lp = filt('lowpass', lpF, 0.5);
    const p = pan(clamp(bearing, -1, 1) * 0.8);
    out.connect(lp).connect(p).connect(buses.whale);
    const nodes = [out, lp, p];
    const fBase = mtof(clamp(tonicMidi - 12, 40, 56));
    // Two answering modal phrases: rising fifth -> glowing ninth -> warm tonic sigh
    const contours = [
      [0.2, 3.4, fBase, fBase * 1.5, fBase * 1.335],
      [4.0, 4.2, fBase * 1.5, fBase * 2.25, fBase * 2.0],
    ];
    let end = now;
    for (const [delay, dur, a, b, cEnd] of contours) {
      const t = now + delay;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      const harm = ctx.createOscillator();
      harm.type = 'sine';
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      const vib = ctx.createOscillator();
      const vg = ctx.createGain();
      const form = filt('bandpass', 620, 1.3);
      const g = ctx.createGain();
      const hg = ctx.createGain();
      const sg = ctx.createGain();
      for (const [osc, mult] of [[o, 1], [harm, 1.5], [sub, 0.5]]) {
        osc.frequency.setValueAtTime(a * mult, t);
        osc.frequency.exponentialRampToValueAtTime(b * mult, t + dur * 0.45);
        osc.frequency.exponentialRampToValueAtTime(cEnd * mult, t + dur);
      }
      vib.frequency.value = 4.4;
      vg.gain.setValueAtTime(0, t);
      vg.gain.linearRampToValueAtTime(a * 0.018, t + dur * 0.7);
      form.frequency.setValueAtTime(480, t);
      form.frequency.linearRampToValueAtTime(1050, t + dur * 0.5);
      form.frequency.linearRampToValueAtTime(520, t + dur);
      vib.connect(vg).connect(o.frequency);
      vg.connect(harm.frequency);
      o.connect(form).connect(g).connect(out);
      harm.connect(hg).connect(out);
      sub.connect(sg).connect(out);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.24, t + dur * 0.28);
      g.gain.setValueAtTime(0.24, t + dur * 0.65);
      g.gain.linearRampToValueAtTime(0, t + dur);
      hg.gain.setValueAtTime(0, t);
      hg.gain.linearRampToValueAtTime(0.085, t + dur * 0.35);
      hg.gain.linearRampToValueAtTime(0, t + dur);
      sg.gain.setValueAtTime(0, t);
      sg.gain.linearRampToValueAtTime(0.11, t + dur * 0.32);
      sg.gain.linearRampToValueAtTime(0, t + dur);
      for (const osc of [o, harm, sub, vib]) { osc.start(t); osc.stop(t + dur + 0.08); }
      nodes.push(o, harm, sub, vib, vg, form, g, hg, sg);
      end = Math.max(end, t + dur + 0.15);
    }
    voices.add('whale', end + 0.2, nodes);
  }

  // Gathering wing-rustle breath for standing horseback F-takeoff windup.
  function windup(now) {
    if (voices.count('rush') >= 4) return;
    rush(now, 0.14, 0.85, -0.35, 0.35, 320, 1450);
  }

  // Exuberant aquatic re-entry plunge after a dolphin breach.
  function breachDive(strength, now) {
    const s = clamp(strength, 0.3, 1);
    splash(s, now);
    swimRoll(0, s * 0.9, now + 0.08);
  }

  return {
    flap, gate, roll, splash, dolphinClick, thud, whale, shutter, rush, link, wisp, bell, phrase, whoosh, launch,
    duelTell, duelClash, duelDeflect, duelHit, call, swimRoll, spireLight, treeBless, whaleDuet, windup, breachDive,
  };
}
