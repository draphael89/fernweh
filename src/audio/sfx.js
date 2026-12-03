// Non-musical one-shots: wingbeats, gate chime and rush, splash, soft
// terrain brush, barrel roll, sky whale song, camera shutter.
// Every voice registers its nodes with the voice tracker and has a cap.

import { clamp, clamp01, lerp, mtof, smoothstep } from './util.js';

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
      const f0 = 900 + rng() * 2200;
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

  function thud(strength, now) {
    if (voices.count('thud') >= 2) return;
    const s = clamp(strength, 0.05, 1);
    const t = now + 0.005;
    const n = src(noise.brown, 1);
    const lp = filt('lowpass', 260 + 200 * s, 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22 * s, t + 0.02);
    g.gain.setTargetAtTime(0, t + 0.02, 0.09);
    n.connect(lp).connect(g).connect(buses.near);
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.setValueAtTime(78, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.2);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.13 * s, t + 0.018);
    og.gain.setTargetAtTime(0, t + 0.018, 0.07);
    o.connect(og).connect(buses.near);
    const end = t + 0.7;
    n.start(t, rng() * 4);
    n.stop(end);
    o.start(t);
    o.stop(end);
    voices.add('thud', end + 0.05, [n, lp, g, o, og]);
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

  return { flap, gate, roll, splash, thud, whale, shutter, rush };
}
