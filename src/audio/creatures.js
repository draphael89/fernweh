// Creature voices and thunder, placed by distance and pan.
// Every call goes through place(): distance sets level, darkness (air
// absorbs highs) and how much reaches the hall; pan sets the side.
// A shared cap keeps a crowded valley from turning to noise.

import { clamp, lerp, smoothstep } from './util.js';

const CREATURE_CAP = 8;

export function createCreatures(ctx, buses, noise, rng, voices) {
  // buses: { near, far }
  function place(distance, pan, loud = 1) {
    const d = clamp(distance, 0, 20000);
    const out = ctx.createGain();
    out.gain.value = loud / (1 + d / 220);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = lerp(14000, 900, smoothstep(30, 2500, d));
    lp.Q.value = 0.4;
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1) * lerp(1, 0.6, smoothstep(200, 2000, d));
    const wet = ctx.createGain();
    wet.gain.value = 0.15 + 0.85 * smoothstep(40, 900, d);
    const dry = ctx.createGain();
    dry.gain.value = 1 - 0.6 * smoothstep(100, 1500, d);
    out.connect(lp).connect(p);
    p.connect(dry).connect(buses.near);
    p.connect(wet).connect(buses.far);
    return { out, nodes: [out, lp, p, wet, dry] };
  }
  function osc(type, f) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    return o;
  }
  function gain(v = 0) {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  }
  function filt(type, f, q) {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
  function noiseSrc(buffer, rate = 1) {
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    return s;
  }
  function room(cat, cap = CREATURE_CAP) {
    return voices.count('creature') < CREATURE_CAP && voices.count(cat) < cap;
  }
  function finish(cat, end, nodes) {
    // one entry per creature voice for the shared cap, one for its kind
    voices.add('creature', end, []);
    voices.add(cat, end, nodes);
  }

  // ---------------------------------------------------------------- wolf
  function oneHowl(t, f0, pl, nodes, lvl) {
    const dur = 2.6 + rng() * 1.6;
    const o = osc('triangle', f0);
    const o2 = osc('sine', f0 * 2);
    const g2 = gain(0.25);
    const vib = osc('sine', 5 + rng() * 1.2);
    const vg = gain(0);
    const form = filt('bandpass', 900, 1.2);
    const g = gain(0);
    const peak = f0 * (1.55 + rng() * 0.3);
    for (const [oo, r] of [[o, 1], [o2, 2]]) {
      oo.frequency.setValueAtTime(f0 * r, t);
      oo.frequency.exponentialRampToValueAtTime(peak * r, t + 0.7);
      oo.frequency.setValueAtTime(peak * r, t + dur * 0.55);
      oo.frequency.exponentialRampToValueAtTime(f0 * 0.82 * r, t + dur);
    }
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(peak * 0.012, t + dur * 0.6);
    vib.connect(vg).connect(o.frequency);
    o.connect(form);
    o2.connect(g2).connect(form);
    form.connect(g).connect(pl.out);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.32 * lvl, t + 0.45);
    g.gain.setValueAtTime(0.32 * lvl, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
    for (const x of [o, o2, vib]) { x.start(t); x.stop(t + dur + 0.05); }
    nodes.push(o, o2, g2, vib, vg, form, g);
    return t + dur;
  }

  function howl(d, now) {
    if (!room('howl', 2)) return;
    // Respect exact pack count (1 = solo howl, 2..6 = layered pack chorus).
    const answers = typeof d.pack === 'number'
      ? clamp(Math.round(d.pack) - 1, 0, 5)
      : (typeof d.pack === 'boolean' ? (d.pack ? 2 : 0) : 1);
    const scale = 1 / Math.sqrt(1 + answers * 0.22);
    const pl = place(d.distance, d.pan, 1.2 * scale);
    const nodes = pl.nodes;
    const base = 330 + rng() * 60;
    let end = oneHowl(now + 0.05, base, pl, nodes, 1);
    // the pack answers, each voice its own pitch and side
    for (let k = 0; k < answers; k++) {
      const p2 = place(d.distance * (0.8 + rng() * 0.5), clamp(d.pan + (rng() * 2 - 1) * 0.65, -1, 1), 0.9 * scale);
      nodes.push(...p2.nodes);
      const t = now + 0.75 + k * (0.55 + rng() * 0.75);
      const ratio = 1.07 + 0.09 * (k % 3) + (k >= 3 ? -0.14 : 0) + rng() * 0.06;
      end = Math.max(end, oneHowl(t, base * ratio, p2, nodes, 0.8));
    }
    finish('howl', end + 0.1, nodes);
  }

  // ------------------------------------------------------- growl / roar
  function rough(t, f, dur, pl, lvl, formant, nodes) {
    const o = osc('sawtooth', f);
    const sub = osc('sine', f / 2);
    const sg = gain(0.5);
    const am = noiseSrc(noise.brown, 5);
    am.loop = true;
    const amg = gain(0.7);
    const g1 = gain(0.6);
    const form = filt('bandpass', formant, 1.4);
    const lp = filt('lowpass', formant * 2.4, 0.6);
    const g = gain(0);
    o.frequency.setValueAtTime(f * 1.15, t);
    o.frequency.exponentialRampToValueAtTime(f, t + dur * 0.3);
    o.frequency.exponentialRampToValueAtTime(f * 0.78, t + dur);
    am.connect(amg).connect(g1.gain);
    o.connect(g1).connect(form).connect(lp).connect(g);
    sub.connect(sg).connect(g);
    g.connect(pl.out);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(lvl, t + dur * 0.18);
    g.gain.setValueAtTime(lvl, t + dur * 0.6);
    g.gain.linearRampToValueAtTime(0, t + dur);
    for (const x of [o, sub]) { x.start(t); x.stop(t + dur + 0.05); }
    am.start(t, rng() * 4);
    am.stop(t + dur + 0.05);
    nodes.push(o, sub, sg, am, amg, g1, form, lp, g);
    return t + dur;
  }

  function growl(d, now) {
    if (!room('growl', 2)) return;
    const pl = place(d.distance, d.pan, 1.1);
    const end = rough(now + 0.03, 80 + rng() * 25, 1.1 + rng() * 0.7, pl, 0.45, 420, pl.nodes);
    finish('growl', end + 0.1, pl.nodes);
  }

  function roar(d, now) {
    if (!room('roar', 2)) return;
    const pl = place(d.distance, d.pan, 0.75);
    const t = now + 0.03;
    const end = rough(t, 105 + rng() * 20, 1.9 + rng() * 0.6, pl, 0.6, 560, pl.nodes);
    // breath through the chest
    const n = noiseSrc(noise.pink);
    n.loop = true;
    const bp = filt('bandpass', 700, 0.8);
    const g = gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.35, t + 0.25);
    g.gain.linearRampToValueAtTime(0, end);
    n.connect(bp).connect(g).connect(pl.out);
    n.start(t, rng() * 4);
    n.stop(end + 0.05);
    pl.nodes.push(n, bp, g);
    finish('roar', end + 0.1, pl.nodes);
  }

  // ------------------------------------------------------------- birds
  function harsh(t, f, dur, pl, lvl, nodes, bend = 0.75) {
    const o = osc('sawtooth', f);
    const bp = filt('bandpass', f * 1.8, 2.5);
    const am = osc('square', 55 + rng() * 25);
    const amg = gain(0.35);
    const g1 = gain(0.65);
    const g = gain(0);
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * bend, t + dur);
    am.connect(amg).connect(g1.gain);
    o.connect(g1).connect(bp).connect(g).connect(pl.out);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(lvl, t + 0.02);
    g.gain.setTargetAtTime(0, t + dur * 0.5, dur * 0.2);
    for (const x of [o, am]) { x.start(t); x.stop(t + dur + 0.1); }
    nodes.push(o, bp, am, amg, g1, g);
    return t + dur + 0.1;
  }

  function caw(d, now) {
    if (!room('bird2', 3)) return;
    const pl = place(d.distance, d.pan, 0.9);
    const n = 1 + Math.floor(rng() * 3);
    let t = now + 0.03, end = t;
    const f = 520 + rng() * 140;
    for (let k = 0; k < n; k++) {
      end = harsh(t, f * (1 - k * 0.04), 0.24 + rng() * 0.08, pl, 0.4, pl.nodes);
      t += 0.38 + rng() * 0.15;
    }
    finish('bird2', end + 0.05, pl.nodes);
  }

  function cry(d, now) {
    if (!room('bird2', 3)) return;
    const pl = place(d.distance, d.pan, 1.8);
    const t = now + 0.03;
    const notes = 2 + Math.floor(rng() * 3);
    const o = osc('sawtooth', 2200);
    const hp = filt('bandpass', 2600, 1.6);
    const vib = osc('sine', 13);
    const vg = gain(70);
    const g = gain(0);
    let tt = t;
    for (let k = 0; k < notes; k++) {
      const len = k === 0 ? 0.9 : 0.32;
      const f = (k === 0 ? 2300 : 2700) * (1 - k * 0.05);
      o.frequency.setValueAtTime(f * 0.85, tt);
      o.frequency.exponentialRampToValueAtTime(f * 1.15, tt + len * 0.3);
      o.frequency.exponentialRampToValueAtTime(f * 0.8, tt + len);
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(0.18, tt + 0.04);
      g.gain.linearRampToValueAtTime(0, tt + len);
      tt += len + 0.08;
    }
    vib.connect(vg).connect(o.frequency);
    o.connect(hp).connect(g).connect(pl.out);
    o.start(t); vib.start(t); o.stop(tt + 0.05); vib.stop(tt + 0.05);
    pl.nodes.push(o, hp, vib, vg, g);
    finish('bird2', tt + 0.1, pl.nodes);
  }

  function alarm(d, now) {
    const sp = typeof d.sp === 'string' ? d.sp : 'deer';
    if (sp === 'raven' || sp === 'crow') return caw(d, now);
    if (!room('alarm', 3)) return;
    const pl = place(d.distance, d.pan, 1.0);
    let t = now + 0.02, end = t;
    if (sp === 'flamingo') {
      // nasal honks
      for (let k = 0; k < 3; k++) {
        end = harsh(t, 430 + rng() * 60, 0.18, pl, 0.6, pl.nodes, 0.92);
        t += 0.26 + rng() * 0.1;
      }
    } else if (sp === 'aurochs') {
      // deep bovine snort-bellow: heavy low chest rumble + nasal exhale burst
      const calls = rng() < 0.45 ? 2 : 1;
      for (let k = 0; k < calls; k++) {
        const sn = noiseSrc(noise.pink, 0.85);
        const sbp = filt('bandpass', 620, 1.3);
        const sg = gain(0);
        sg.gain.setValueAtTime(0, t);
        sg.gain.linearRampToValueAtTime(0.42, t + 0.025);
        sg.gain.setTargetAtTime(0, t + 0.08, 0.09);
        sn.connect(sbp).connect(sg).connect(pl.out);
        sn.start(t, rng() * 4);
        sn.stop(t + 0.45);
        pl.nodes.push(sn, sbp, sg);
        end = Math.max(end, rough(t + 0.04, 118 + rng() * 26, 0.62 + rng() * 0.25, pl, 0.52, 330, pl.nodes));
        t += 0.78 + rng() * 0.25;
      }
    } else if (sp === 'hare') {
      // hind-foot ground thump followed by a sharp thin high squeak
      const th = osc('sine', 96);
      th.frequency.setValueAtTime(98, t);
      th.frequency.exponentialRampToValueAtTime(46, t + 0.065);
      const thg = gain(0);
      thg.gain.setValueAtTime(0, t);
      thg.gain.linearRampToValueAtTime(0.32, t + 0.005);
      thg.gain.setTargetAtTime(0, t + 0.008, 0.018);
      th.connect(thg).connect(pl.out);
      th.start(t); th.stop(t + 0.12);
      pl.nodes.push(th, thg);
      const sq = osc('sawtooth', 2100);
      const sbp = filt('bandpass', 2350, 3.2);
      const sqg = gain(0);
      const ts = t + 0.04;
      const len = 0.14 + rng() * 0.06;
      const f0 = 1950 + rng() * 350;
      sq.frequency.setValueAtTime(f0, ts);
      sq.frequency.exponentialRampToValueAtTime(f0 * 1.32, ts + len * 0.35);
      sq.frequency.exponentialRampToValueAtTime(f0 * 0.78, ts + len);
      sqg.gain.setValueAtTime(0, ts);
      sqg.gain.linearRampToValueAtTime(0.18, ts + 0.012);
      sqg.gain.linearRampToValueAtTime(0, ts + len);
      sq.connect(sbp).connect(sqg).connect(pl.out);
      sq.start(ts); sq.stop(ts + len + 0.03);
      pl.nodes.push(sq, sbp, sqg);
      end = ts + len + 0.05;
    } else {
      // deer: a sharp, startling bark, sometimes twice
      const barks = rng() < 0.5 ? 1 : 2;
      for (let k = 0; k < barks; k++) {
        const n = noiseSrc(noise.white);
        const bp = filt('bandpass', 1300, 1.2);
        const ng = gain(0);
        ng.gain.setValueAtTime(0, t);
        ng.gain.linearRampToValueAtTime(0.35, t + 0.008);
        ng.gain.setTargetAtTime(0, t + 0.008, 0.04);
        n.connect(bp).connect(ng).connect(pl.out);
        n.start(t, rng() * 4);
        n.stop(t + 0.3);
        pl.nodes.push(n, bp, ng);
        end = harsh(t, 780, 0.16, pl, 0.4, pl.nodes, 0.6);
        t += 0.55 + rng() * 0.3;
      }
    }
    finish('alarm', end + 0.05, pl.nodes);
  }

  // ------------------------------------------------------------- water
  function chitter(d, now) {
    if (!room('water', 3)) return;
    const pl = place(d.distance, d.pan, 0.8);
    const t = now + 0.02;
    // click train
    const n = noiseSrc(noise.white);
    const hp = filt('highpass', d.submerged ? 1200 : 2500, 0.7);
    const cg = gain(0);
    let tt = t;
    const clicks = 12 + Math.floor(rng() * 16);
    for (let k = 0; k < clicks; k++) {
      cg.gain.setValueAtTime(0, tt);
      cg.gain.linearRampToValueAtTime(0.3, tt + 0.002);
      cg.gain.linearRampToValueAtTime(0, tt + 0.008);
      tt += 0.018 + rng() * 0.03;
    }
    n.connect(hp).connect(cg).connect(pl.out);
    n.start(t, rng() * 4);
    n.stop(tt + 0.1);
    // whistles
    const o = osc('sine', 7000);
    const og = gain(0);
    let wt = t + 0.1;
    for (let k = 0; k < 2; k++) {
      // From inside the pod the lower contour of the call stays audible
      // through the water-column filter, even below the sunlit shelf.
      const f = (6000 + rng() * 3000) * (d.submerged ? 0.24 : 1);
      o.frequency.setValueAtTime(f, wt);
      o.frequency.exponentialRampToValueAtTime(f * 1.5, wt + 0.25);
      o.frequency.exponentialRampToValueAtTime(f * 1.1, wt + 0.45);
      og.gain.setValueAtTime(0, wt);
      og.gain.linearRampToValueAtTime(0.07, wt + 0.05);
      og.gain.linearRampToValueAtTime(0, wt + 0.45);
      wt += 0.55 + rng() * 0.3;
    }
    o.connect(og).connect(pl.out);
    o.start(t);
    o.stop(wt + 0.05);
    const end = Math.max(tt, wt) + 0.1;
    pl.nodes.push(n, hp, cg, o, og);
    finish('water', end, pl.nodes);
  }

  function podWhistle(d, now) {
    if (!room('water', 3)) return;
    const pl = place(d.distance, d.pan, 0.85);
    const voice = osc('sine', 1450);
    const level = gain(0);
    const t = now + 0.02;
    // A bent note, a little space, then the shorter answering syllable.
    for (const [delay, length, low, high] of [[0, 0.46, 1450, 2150], [0.57, 0.27, 1740, 1980]]) {
      const start = t + delay;
      voice.frequency.setValueAtTime(low, start);
      voice.frequency.exponentialRampToValueAtTime(high, start + length * 0.58);
      voice.frequency.exponentialRampToValueAtTime(low * 0.88, start + length);
      level.gain.setValueAtTime(0, start);
      level.gain.linearRampToValueAtTime(0.13, start + 0.045);
      level.gain.exponentialRampToValueAtTime(0.001, start + length);
    }
    voice.connect(level).connect(pl.out);
    voice.start(t);
    voice.stop(t + 0.86);
    pl.nodes.push(voice, level);
    finish('water', t + 0.90, pl.nodes);
  }

  function breach(d, now) {
    if (!room('water', 3)) return;
    const pl = place(d.distance, d.pan, 0.75);
    const t = now + 0.02;
    const n = noiseSrc(noise.white);
    const lp = filt('lowpass', 2500, 0.5);
    lp.frequency.setValueAtTime(3500, t);
    lp.frequency.exponentialRampToValueAtTime(700, t + 1.4);
    const g = gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.4, t + 0.03);
    g.gain.setTargetAtTime(0, t + 0.03, 0.35);
    n.connect(lp).connect(g).connect(pl.out);
    const o = osc('sine', 70);
    o.frequency.setValueAtTime(75, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.5);
    const og = gain(0);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.4, t + 0.03);
    og.gain.setTargetAtTime(0, t + 0.03, 0.15);
    o.connect(og).connect(pl.out);
    n.start(t, rng() * 4); n.stop(t + 2.2);
    o.start(t); o.stop(t + 1);
    pl.nodes.push(n, lp, g, o, og);
    finish('water', t + 2.3, pl.nodes);
  }

  // A sea serpent: too low, too slow, and with a metallic ring that does
  // not belong to any animal.
  function serpent(d, now) {
    if (!room('serpent', 1)) return;
    const pl = place(d.distance, d.pan, 1.6);
    const t = now + 0.05;
    const dur = 5.5 + rng() * 2;
    const nodes = pl.nodes;
    const g = gain(0);
    g.connect(pl.out);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5, t + dur * 0.35);
    g.gain.setValueAtTime(0.5, t + dur * 0.6);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const form = filt('bandpass', 220, 2.2);
    form.frequency.setValueAtTime(180, t);
    form.frequency.linearRampToValueAtTime(820, t + dur * 0.55);
    form.frequency.linearRampToValueAtTime(260, t + dur);
    form.connect(g);
    for (const f of [31, 32.7, 46.3]) {
      const o = osc('sawtooth', f);
      o.frequency.setValueAtTime(f * 1.04, t);
      o.frequency.linearRampToValueAtTime(f * 0.94, t + dur);
      o.connect(form);
      o.start(t); o.stop(t + dur + 0.05);
      nodes.push(o);
    }
    const sub = osc('sine', 29);
    const sg = gain(0.6);
    sub.connect(sg).connect(g);
    sub.start(t); sub.stop(t + dur + 0.05);
    // a wrong, ringing overtone pair
    const ring = gain(0);
    ring.gain.setValueAtTime(0, t + dur * 0.3);
    ring.gain.linearRampToValueAtTime(0.035, t + dur * 0.5);
    ring.gain.linearRampToValueAtTime(0, t + dur);
    for (const f of [1871, 1979]) {
      const o = osc('sine', f);
      o.connect(ring);
      o.start(t); o.stop(t + dur + 0.05);
      nodes.push(o);
    }
    ring.connect(pl.out);
    nodes.push(g, form, sub, sg, ring);
    finish('serpent', t + dur + 0.1, nodes);
  }

  // -------------------------------------------------------------- herds
  function stampede(d, now) {
    if (!room('stampede', 1)) return;
    const size = clamp(typeof d.size === 'number' ? d.size : 0.5, 0, 1);
    const pl = place(d.distance, d.pan, 0.7 + 0.7 * size);
    const t = now + 0.05;
    const dur = 3 + 5 * size;
    const n = noiseSrc(noise.brown);
    n.loop = true;
    const lp = filt('lowpass', 160 + 120 * size, 0.7);
    const g = gain(0);
    // swell in, rumble, fade away
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.7, t + dur * 0.3);
    g.gain.setValueAtTime(0.7, t + dur * 0.6);
    g.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(lp).connect(g).connect(pl.out);
    // hoof clatter: dense irregular pulses on a mid band
    const c = noiseSrc(noise.pink);
    c.loop = true;
    const bp = filt('bandpass', 500, 1.1);
    const cg = gain(0);
    let tt = t;
    while (tt < t + dur) {
      const step = 0.04 + rng() * (0.12 - 0.07 * size);
      const pulseDur = Math.min(0.05, step - 0.004);
      const atk = Math.min(0.006, pulseDur * 0.25);
      const env = Math.sin(Math.PI * (tt - t) / dur);
      cg.gain.setValueAtTime(0, tt);
      cg.gain.linearRampToValueAtTime(0.5 * env * (0.5 + rng() * 0.5), tt + atk);
      cg.gain.linearRampToValueAtTime(0, tt + pulseDur);
      tt += step;
    }
    c.connect(bp).connect(cg).connect(pl.out);
    n.start(t, rng() * 4); n.stop(t + dur + 0.05);
    c.start(t, rng() * 4); c.stop(t + dur + 0.05);
    pl.nodes.push(n, lp, g, c, bp, cg);
    finish('stampede', t + dur + 0.1, pl.nodes);
  }

  function kill(d, now) {
    if (!room('kill', 1)) return;
    const pl = place(d.distance, d.pan, 0.5);
    const t = now + 0.02;
    // a thump, a short snarl, a yelp cut off
    const o = osc('sine', 90);
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.2);
    const og = gain(0);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.5, t + 0.015);
    og.gain.setTargetAtTime(0, t + 0.015, 0.06);
    o.connect(og).connect(pl.out);
    o.start(t); o.stop(t + 0.5);
    pl.nodes.push(o, og);
    let end = rough(t + 0.05, 95, 0.6, pl, 0.35, 480, pl.nodes);
    const y = osc('sawtooth', 1100);
    const yb = filt('bandpass', 1400, 2);
    const yg = gain(0);
    const ty = t + 0.35;
    y.frequency.setValueAtTime(1300, ty);
    y.frequency.exponentialRampToValueAtTime(650, ty + 0.25);
    yg.gain.setValueAtTime(0, ty);
    yg.gain.linearRampToValueAtTime(0.18, ty + 0.02);
    yg.gain.linearRampToValueAtTime(0, ty + 0.25);
    y.connect(yb).connect(yg).connect(pl.out);
    y.start(ty); y.stop(ty + 0.3);
    pl.nodes.push(y, yb, yg);
    end = Math.max(end, ty + 0.3);
    finish('kill', end + 0.1, pl.nodes);
  }

  // ------------------------------------------------------------ thunder
  function thunder(d, now) {
    if (voices.count('thunder') >= 3) return;
    const dist = clamp(typeof d.distance === 'number' ? d.distance : 2000, 0, 20000);
    const delay = Math.min(dist / 343, 30);
    const t = now + 0.02 + delay;
    const near = 1 - smoothstep(300, 2500, dist);
    const pl = place(dist * 0.35, d.pan, 2.2);
    const nodes = pl.nodes;
    // the crack, only when close
    let end = t;
    if (near > 0.05) {
      const n = noiseSrc(noise.white);
      const hp = filt('highpass', 1200, 0.6);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.6 * near, t + 0.004);
      g.gain.setTargetAtTime(0, t + 0.004, 0.08);
      n.connect(hp).connect(g).connect(pl.out);
      n.start(t, rng() * 4); n.stop(t + 0.8);
      nodes.push(n, hp, g);
    }
    // the roll: rumbles that swell and recede, darker with distance
    const r = noiseSrc(noise.brown);
    r.loop = true;
    const lp = filt('lowpass', lerp(140, 520, near), 0.6);
    const g = gain(0);
    const dur = 4 + rng() * 4 + 3 * (1 - near);
    g.gain.setValueAtTime(0, t);
    let tt = t + 0.05;
    let amp = 1;
    const swells = 3 + Math.floor(rng() * 4);
    for (let k = 0; k < swells; k++) {
      const len = dur / swells * (0.7 + rng() * 0.6);
      g.gain.linearRampToValueAtTime(amp * (0.6 + rng() * 0.4), tt + len * 0.3);
      g.gain.linearRampToValueAtTime(amp * 0.25, tt + len);
      tt += len;
      amp *= 0.75;
    }
    g.gain.linearRampToValueAtTime(0, tt + 1);
    r.connect(lp).connect(g).connect(pl.out);
    r.start(t, rng() * 4);
    r.stop(tt + 1.1);
    nodes.push(r, lp, g);
    end = Math.max(end, tt + 1.1);
    voices.add('thunder', end + 0.1, nodes);
  }

  return { howl, growl, roar, alarm, caw, cry, stampede, kill, chitter, podWhistle, serpent, breach, thunder };
}
