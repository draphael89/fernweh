// The unearthly. A low presence that grows with `dread`, the faint ring of
// a world gone silent under `hush`, and the staged events of the mystery:
// omens, the arrival, the gaze, being caught, waking, the wanderer's song
// and the vast thing that answers it.
// Loud moments stay dark (low-passed, slow attacks) so they frighten
// without hurting.

import { Ctl, clamp, mtof, smoothstep } from './util.js';

export function createMystery(ctx, buses, noise, rng, voices, key) {
  // buses: { near, far, deep }  key: { midi(i), tonic() }
  const now0 = ctx.currentTime;
  const persistent = [];
  const keep = (n) => (persistent.push(n), n);
  const posc = (type, f) => { const o = keep(ctx.createOscillator()); o.type = type; o.frequency.value = f; o.start(now0); return o; };
  const pgain = (v = 0) => { const g = keep(ctx.createGain()); g.gain.value = v; return g; };
  const pfilt = (type, f, q) => { const b = keep(ctx.createBiquadFilter()); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };

  // ---------------------------------------------------------- dread bed
  const droneG = pgain(0);
  droneG.connect(buses.deep);
  const beatG = pgain(0.35);
  posc('sine', 36.7).connect(beatG);
  posc('sine', 38.9).connect(beatG);
  beatG.connect(droneG);
  const saw = posc('sawtooth', 55);
  const wob = posc('sine', 0.07);
  const wobG = pgain(1.6);
  wob.connect(wobG).connect(saw.frequency);
  const sawLp = pfilt('lowpass', 150, 0.8);
  const sawG = pgain(0.18);
  saw.connect(sawLp).connect(sawG).connect(droneG);
  const breath = keep(ctx.createBufferSource());
  breath.buffer = noise.pink;
  breath.loop = true;
  breath.playbackRate.value = 0.6;
  breath.start(now0, rng() * 5);
  const brBp = pfilt('bandpass', 170, 2.5);
  const brAm = pgain(0.3);
  const brLfo = posc('sine', 0.11);
  const brLfoG = pgain(0.3);
  brLfo.connect(brLfoG).connect(brAm.gain);
  breath.connect(brBp).connect(brAm).connect(droneG);
  const whisper = pgain(0);
  posc('sine', 1661).connect(whisper);
  posc('sine', 2349).connect(whisper);
  const whLfo = posc('sine', 0.05);
  const whLfoG = pgain(0.01);
  whLfo.connect(whLfoG).connect(whisper.gain);
  whisper.connect(droneG);

  // hush: the faint ring of your own ears
  const ringG = pgain(0);
  posc('sine', 7600).connect(ringG);
  ringG.connect(buses.near);

  const c = { drone: new Ctl(droneG.gain, 0), ring: new Ctl(ringG.gain, 0) };

  // ------------------------------------------------------------- tools
  function osc(type, f) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; }
  function gain(v = 0) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function filt(type, f, q) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  function nsrc(buffer, rate = 1) { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; return s; }

  // A deep, inharmonic bell toll.
  function toll(t, f, lvl, dest, nodes) {
    const out = gain(lvl);
    out.connect(dest);
    nodes.push(out);
    for (const [r, a, dec] of [[1, 1, 2.2], [2.0, 0.5, 1.6], [2.76, 0.45, 1.2], [4.07, 0.25, 0.8], [5.4, 0.15, 0.5]]) {
      const o = osc('sine', f * r);
      const g = gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a * 0.3, t + 0.01);
      g.gain.setTargetAtTime(0, t + 0.01, dec);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + dec * 7);
      nodes.push(o, g);
    }
    return t + 2.2 * 7;
  }

  // A cluster of slow, detuned voices behind one opening filter.
  function cluster(t, midis, lvl, attack, hold, release, f0, f1, dest, nodes, type = 'sawtooth') {
    const lp = filt('lowpass', f0, 0.7);
    const g = gain(0);
    lp.frequency.setValueAtTime(f0, t);
    lp.frequency.exponentialRampToValueAtTime(f1, t + attack + hold * 0.5);
    lp.frequency.exponentialRampToValueAtTime(Math.max(80, f0), t + attack + hold + release);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(lvl, t + attack);
    g.gain.setValueAtTime(lvl, t + attack + hold);
    g.gain.linearRampToValueAtTime(0, t + attack + hold + release);
    lp.connect(g).connect(dest);
    nodes.push(lp, g);
    const end = t + attack + hold + release;
    for (const m of midis) {
      const o = osc(type, mtof(m));
      o.detune.value = (rng() * 2 - 1) * 12;
      o.connect(lp);
      o.start(t); o.stop(end + 0.05);
      nodes.push(o);
    }
    return end;
  }

  function rise(t, dur, peak, f0, f1, dest, nodes) {
    const n = nsrc(noise.pink);
    n.loop = true;
    const b = filt('bandpass', f0, 0.9);
    b.frequency.setValueAtTime(f0, t);
    b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.4);
    n.connect(b).connect(g).connect(dest);
    n.start(t, rng() * 4); n.stop(t + dur + 0.5);
    nodes.push(n, b, g);
    return t + dur + 0.5;
  }

  function sub(t, f0, f1, lvl, attack, dur, dest, nodes) {
    const o = osc('sine', f0);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(lvl, t + attack);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
    nodes.push(o, g);
    return t + dur;
  }

  const room = (cat, cap) => voices.count(cat) < cap;

  // -------------------------------------------------------------- events
  // Omens escalate: one far toll; two and a low swell; three, a swell and
  // a wrong chord; four, a chord, a rush and the floor dropping away.
  function omen(stage, now) {
    if (!room('omen', 2)) return;
    const s = clamp(Math.round(stage), 0, 3);
    const t = now + 0.05;
    const nodes = [];
    let end = t;
    for (let k = 0; k <= s; k++) end = Math.max(end, toll(t + k * 2.4, 49 * (k % 2 ? 1.06 : 1), 0.35 + 0.1 * s, buses.far, nodes));
    if (s >= 1) end = Math.max(end, cluster(t + 0.5, [31, 38], 0.07 + 0.03 * s, 3, 2 + s, 4, 90, 260, buses.deep, nodes));
    if (s >= 2) {
      const r = key.tonic();
      end = Math.max(end, cluster(t + 2, [r - 12, r - 11, r - 6, r + 1], 0.025 * s, 2.5, 2 + s, 4, 300, 1400, buses.far, nodes));
    }
    if (s >= 3) {
      end = Math.max(end, rise(t + 4, 2.2, 0.12, 200, 3000, buses.far, nodes));
      end = Math.max(end, sub(t + 6.2, 48, 24, 0.35, 0.05, 5, buses.deep, nodes));
    }
    voices.add('omen', end + 0.1, nodes);
  }

  // The arrival: vast. A sub that you feel, then a wall of voices across
  // four octaves opening over fifteen seconds, then a single deep bloom.
  function arrival(now) {
    if (!room('arrival', 1)) return;
    const t = now + 0.1;
    const nodes = [];
    const r = key.tonic();
    let end = sub(t, 27.5, 27.5, 0.25, 6, 18, buses.deep, nodes);
    end = Math.max(end, sub(t + 1, 41.2, 41.2, 0.15, 6, 16, buses.deep, nodes));
    end = Math.max(end, rise(t + 2, 6, 0.1, 120, 2400, buses.far, nodes));
    end = Math.max(end, cluster(t + 3, [r - 24, r - 17, r - 12, r - 11, r - 5, r, r + 6, r + 7, r + 13], 0.03, 7, 4, 7, 120, 2200, buses.far, nodes));
    end = Math.max(end, toll(t + 10, 36.7, 0.35, buses.far, nodes));
    end = Math.max(end, cluster(t + 10, [r - 24, r - 12, r - 5, r + 4], 0.05, 1.5, 5, 8, 200, 900, buses.far, nodes, 'triangle'));
    voices.add('arrival', end + 0.1, nodes);
    return t + 10;
  }

  // The gaze: a searching, resonant sweep that passes across you, swells
  // as it finds you, and moves on.
  function gaze(now) {
    if (!room('gaze', 1)) return;
    const t = now + 0.05;
    const dur = 5.5;
    const nodes = [];
    const dir = rng() < 0.5 ? -1 : 1;
    const n = nsrc(noise.pink);
    n.loop = true;
    const b = filt('bandpass', 300, 6);
    b.frequency.setValueAtTime(260, t);
    b.frequency.exponentialRampToValueAtTime(1100, t + dur * 0.5);
    b.frequency.exponentialRampToValueAtTime(240, t + dur);
    const g = gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.06, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.3, t + dur * 0.5);
    g.gain.linearRampToValueAtTime(0.04, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(-dir, t);
    p.pan.linearRampToValueAtTime(dir, t + dur);
    n.connect(b).connect(g).connect(p).connect(buses.far);
    n.start(t, rng() * 4); n.stop(t + dur + 0.05);
    nodes.push(n, b, g, p);
    // a thin searching tone, gliding
    const o = osc('sine', 880);
    o.frequency.setValueAtTime(700, t);
    o.frequency.exponentialRampToValueAtTime(990, t + dur * 0.5);
    o.frequency.exponentialRampToValueAtTime(660, t + dur);
    const og = gain(0);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime(0.025, t + dur * 0.5);
    og.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(og).connect(p);
    o.start(t); o.stop(t + dur + 0.05);
    nodes.push(o, og);
    voices.add('gaze', t + dur + 0.1, nodes);
  }

  // Caught: the world drops away (the caller ducks it), a dark rising
  // cluster, and a soft but heavy impact. Nothing sharp.
  function caught(now) {
    if (!room('caught', 1)) return;
    const t = now + 0.03;
    const nodes = [];
    const r = key.tonic();
    let end = cluster(t, [r - 13, r - 12, r - 7, r - 6, r - 1, r], 0.04, 1.3, 0.2, 2.2, 200, 2600, buses.far, nodes);
    end = Math.max(end, rise(t, 1.3, 0.12, 150, 2200, buses.far, nodes));
    end = Math.max(end, sub(t + 1.35, 52, 24, 0.3, 0.03, 3, buses.deep, nodes));
    const n = nsrc(noise.brown);
    const lp = filt('lowpass', 260, 0.7);
    const g = gain(0);
    g.gain.setValueAtTime(0, t + 1.35);
    g.gain.linearRampToValueAtTime(0.3, t + 1.38);
    g.gain.setTargetAtTime(0, t + 1.38, 0.4);
    n.connect(lp).connect(g).connect(buses.deep);
    n.start(t + 1.35, rng() * 3); n.stop(t + 4.5);
    nodes.push(n, lp, g);
    voices.add('caught', Math.max(end, t + 4.5) + 0.1, nodes);
  }

  // Waking: shimmering tones that begin out of tune and slide together.
  function wake(now) {
    if (!room('wake', 1)) return;
    const t = now + 0.1;
    const nodes = [];
    const ms = [key.midi(7), key.midi(9), key.midi(11), key.midi(14)];
    const out = gain(0);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.05, t + 1.5);
    out.gain.setValueAtTime(0.05, t + 4);
    out.gain.linearRampToValueAtTime(0, t + 8);
    out.connect(buses.far);
    nodes.push(out);
    for (const m of ms) {
      const o = osc('sine', mtof(m));
      const f = mtof(m);
      o.frequency.setValueAtTime(f * (1 + (rng() * 2 - 1) * 0.06), t);
      o.frequency.setTargetAtTime(f, t + 0.3, 1.2);
      o.connect(out);
      o.start(t); o.stop(t + 8.1);
      nodes.push(o);
    }
    voices.add('wake', t + 8.2, nodes);
  }

  // ---------------------------------------------------------------- song
  // A wordless human voice: two sawtooths through three vowel formants,
  // with vibrato that blooms on long notes. Built on first use.
  const VOWELS = [[730, 1090, 2440], [530, 1840, 2480], [300, 870, 2240], [570, 840, 2410], [660, 1700, 2400]];
  let voice = null;
  let singing = false;
  let nextNote = 0;
  let phraseLeft = 0;
  let idx = 2;

  function buildVoice() {
    const o1 = posc('sawtooth', 300);
    const o2 = posc('sawtooth', 300);
    o2.detune.value = 7;
    const vib = posc('sine', 5.3);
    const vibG = pgain(0);
    vib.connect(vibG);
    vibG.connect(o1.frequency);
    vibG.connect(o2.frequency);
    const pre = pgain(0.5);
    o1.connect(pre);
    o2.connect(pre);
    const forms = [];
    const g = pgain(0);
    [1, 0.5, 0.22].forEach((a, i) => {
      const b = pfilt('bandpass', VOWELS[0][i], i === 0 ? 8 : 10);
      const fg = pgain(a);
      pre.connect(b).connect(fg).connect(g);
      forms.push(b);
    });
    g.connect(buses.voice);
    voice = { o1, o2, vibG, forms, g };
  }

  function singNote(t) {
    const steps = [-2, -1, -1, 1, 1, 2, 3, -3];
    if (phraseLeft <= 0) {
      // breathe between phrases
      voice.g.gain.setTargetAtTime(0, t, 0.15);
      phraseLeft = 3 + Math.floor(rng() * 4);
      idx = rng() < 0.5 ? 0 : 4;
      nextNote = t + 1.2 + rng() * 1.2;
      return;
    }
    idx = clamp(idx + steps[Math.floor(rng() * steps.length)], -2, 9);
    if (phraseLeft === 1) idx = rng() < 0.6 ? 0 : 2; // settle home
    const f = mtof(key.midi(idx));
    const len = phraseLeft === 1 ? 2.2 + rng() : 0.6 + rng() * 1.1;
    voice.o1.frequency.setTargetAtTime(f, t, 0.06);
    voice.o2.frequency.setTargetAtTime(f, t, 0.06);
    voice.vibG.gain.setTargetAtTime(0, t, 0.04);
    voice.vibG.gain.setTargetAtTime(f * 0.014, t + 0.35, 0.3);
    const v = VOWELS[Math.floor(rng() * VOWELS.length)];
    voice.forms.forEach((b, i) => b.frequency.setTargetAtTime(v[i], t, 0.12));
    voice.g.gain.setTargetAtTime(0.32, t, 0.08);
    phraseLeft--;
    nextNote = t + len;
  }

  function cancelVoice(now) {
    if (!voice) return;
    voice.g.gain.cancelScheduledValues(now);
    voice.o1.frequency.cancelScheduledValues(now);
    voice.o2.frequency.cancelScheduledValues(now);
    voice.vibG.gain.cancelScheduledValues(now);
    for (const b of voice.forms) b.frequency.cancelScheduledValues(now);
  }

  function song(on, now) {
    singing = !!on;
    if (singing) {
      if (!voice) buildVoice();
      cancelVoice(now);
      phraseLeft = 4;
      idx = 0;
      nextNote = now + 0.1;
    } else if (voice) {
      cancelVoice(now);
      voice.vibG.gain.setTargetAtTime(0, now, 0.08);
      voice.g.gain.setTargetAtTime(0, now, 0.22);
    }
  }

  // Answer: something unimaginably large replies, far below the voice.
  function answer(now) {
    if (!room('answer', 1)) return;
    const t = now + 0.6;
    const nodes = [];
    const base = key.midi(0) - 36;
    const dur = 9;
    const out = gain(0);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.4, t + 2.5);
    out.gain.setValueAtTime(0.4, t + dur - 3);
    out.gain.linearRampToValueAtTime(0, t + dur);
    out.connect(buses.deep);
    nodes.push(out);
    const forms = [[260, 4, 1], [620, 6, 0.5], [1100, 8, 0.15]].map(([f, q, a]) => {
      const b = filt('bandpass', f, q);
      const g = gain(a);
      b.connect(g).connect(out);
      nodes.push(b, g);
      b.frequency.setValueAtTime(f * 0.8, t);
      b.frequency.linearRampToValueAtTime(f * 1.3, t + dur * 0.5);
      b.frequency.linearRampToValueAtTime(f * 0.9, t + dur);
      return b;
    });
    // the motif of the song, an octave and more below, gliding
    const path = [0, 4, 2, 0];
    for (const [k, mult] of [[0, 1], [12, 0.6]]) {
      const o = osc('sawtooth', mtof(base + k));
      path.forEach((s, i) => o.frequency.setTargetAtTime(mtof(key.midi(s) - 36 + k), t + i * (dur / path.length), 0.5));
      const og = gain(mult);
      o.connect(og);
      for (const b of forms) og.connect(b);
      o.start(t); o.stop(t + dur + 0.05);
      nodes.push(o, og);
    }
    sub(t, mtof(base), mtof(base), 0.35, 2.5, dur, buses.deep, nodes);
    rise(t + 0.5, 3, 0.05, 80, 400, buses.far, nodes);
    voices.add('answer', t + dur + 0.6, nodes);
  }

  // Act II: The Deep Eye under the abyssal trench ('wake' | 'calm').
  function deepEye(stage, now) {
    if (!room('deepEye', 1)) return;
    const t = now + 0.05;
    const nodes = [];
    const r = key.tonic();
    if (stage === 'calm') {
      // Dread dissolving into a vast tranquil abyssal fifth + ninth chord.
      let end = sub(t, mtof(r - 24), mtof(r - 24), 0.22, 1.8, 8.5, buses.deep, nodes);
      end = Math.max(end, cluster(t + 0.3, [r - 24, r - 17, r - 12, r - 5, r + 2], 0.042, 2.2, 3.2, 5.2, 160, 1250, buses.far, nodes, 'triangle'));
      // High crystalline calm release harmonics
      for (const [m, delay] of [[r + 12, 1.1], [r + 19, 1.9], [r + 26, 2.8]]) {
        const o = osc('sine', mtof(m));
        const g = gain(0);
        g.gain.setValueAtTime(0, t + delay);
        g.gain.linearRampToValueAtTime(0.036, t + delay + 0.9);
        g.gain.setTargetAtTime(0, t + delay + 1.4, 1.8);
        o.connect(g).connect(buses.far);
        o.start(t + delay); o.stop(t + delay + 7.5);
        nodes.push(o, g);
        end = Math.max(end, t + delay + 7.5);
      }
      voices.add('deepEye', end + 0.1, nodes);
      return;
    }
    // 'wake': abyssal pressure heave, low metallic toll, dark opening cluster
    let end = sub(t, 36, 25, 0.34, 1.6, 8.2, buses.deep, nodes);
    end = Math.max(end, toll(t + 0.4, 41.2, 0.32, buses.far, nodes));
    end = Math.max(end, rise(t + 0.6, 3.2, 0.08, 90, 880, buses.deep, nodes));
    end = Math.max(end, cluster(t + 1.0, [r - 24, r - 18, r - 12, r - 11, r - 5], 0.038, 2.6, 2.8, 4.6, 110, 920, buses.far, nodes));
    voices.add('deepEye', end + 0.1, nodes);
  }

  // Act III: The Convergence — deep grounding sub-toll and breath foundation for the 14s resolution.
  function convergence(now) {
    if (!room('convergence', 1)) return;
    const t = now + 0.05;
    const nodes = [];
    const r = key.tonic();
    let end = toll(t, mtof(r - 24), 0.38, buses.far, nodes);
    end = Math.max(end, sub(t + 0.4, mtof(r - 24), mtof(r - 24), 0.26, 3.0, 13.5, buses.deep, nodes));
    end = Math.max(end, rise(t + 0.8, 4.2, 0.085, 160, 2800, buses.far, nodes));
    end = Math.max(end, cluster(t + 2.4, [r - 24, r - 17, r - 12, r - 5, r, r + 4, r + 7, r + 14], 0.032, 3.6, 4.2, 5.4, 180, 2600, buses.far, nodes, 'triangle'));
    voices.add('convergence', end + 0.1, nodes);
  }

  // ---------------------------------------------------------------- tick
  function update(S, dt, now, paused) {
    const d = S.dread;
    c.drone.set(0.22 * Math.pow(d, 1.3), now, 0.6);
    c.ring.set(0.0035 * smoothstep(0.3, 1, S.hush), now, 1.0);
    if (singing && voice && !paused) {
      if (nextNote < now - 0.5) nextNote = now + 0.05;
      if (nextNote < now + 0.25) singNote(Math.max(nextNote, now + 0.01));
    }
  }

  return {
    update, omen, arrival, gaze, caught, wake, song, answer, deepEye, convergence,
    get singing() { return singing; },
    nodes: persistent,
  };
}

