// Generative score. Slow warm pads in phrases separated by real rests,
// sparse bell / kalimba / felt-piano / glass notes, all through a long
// generated hall. Key and mode follow time of day (bright Lydian/Ionian by
// day, tender Dorian at dusk, spare Aeolian/pentatonic at night) and take
// their tonic and instrument colour from the biome. Swells with altitude,
// speed and breaking out above the clouds. Also owns the musical one-shots:
// discover (a real swell), region (a tender motif), gate chimes.
//
// While a recorded piece plays (songs.js) the pads and phrases rest, and every
// one-shot takes that piece's key.

import {
  Ctl, clamp, clamp01, lerp, mtof, smoothstep, weighted,
} from './util.js';

const MODES = {
  lydian: [0, 2, 4, 6, 7, 9, 11],
  ionian: [0, 2, 4, 5, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  majPent: [0, 2, 4, 7, 9],
  susPent: [0, 2, 5, 7, 10],
  minPent: [0, 3, 5, 7, 10],
};

// Chord roots as scale-degree indices, with weights. Longing lives in
// IV, vi and the Lydian II; the dominant is used sparingly.
const PROG = {
  lydian: [[0, 4], [1, 3], [5, 2], [2, 1], [4, 0.7]],
  ionian: [[0, 4], [3, 3], [5, 2.2], [1, 1.4], [4, 0.8]],
  mixolydian: [[0, 4], [6, 3], [3, 2], [4, 0.8]],
  dorian: [[0, 4], [3, 3], [2, 2], [6, 2], [4, 0.8]],
  aeolian: [[0, 3], [5, 3], [2, 2], [6, 2], [3, 2]],
  majPent: [[0, 4], [1, 2], [3, 2], [4, 2], [2, 1]],
  susPent: [[0, 4], [1, 2], [2, 1.5], [3, 2], [4, 2]],
  minPent: [[0, 4], [1, 2], [2, 2], [3, 1.5], [4, 2]],
};

export const BIOMES = {
  verdant: { root: 62, day: 'lydian', dawn: 'ionian', lift: 0, inst: { piano: 0.4, bell: 0.3, kalimba: 0.3 } },
  steppe: { root: 64, day: 'mixolydian', dawn: 'mixolydian', lift: 0, inst: { piano: 0.55, bell: 0.2, kalimba: 0.25 } },
  desert: { root: 57, day: 'dorian', dawn: 'dorian', lift: 2, inst: { kalimba: 0.55, bell: 0.3, piano: 0.15 } },
  karst: { root: 65, day: 'majPent', dawn: 'majPent', lift: 0, inst: { bell: 0.55, kalimba: 0.2, piano: 0.25 } },
  frost: { root: 60, day: 'lydian', dawn: 'lydian', lift: 5, inst: { glass: 0.45, bell: 0.35, piano: 0.2 } },
  lagoon: { root: 63, day: 'ionian', dawn: 'ionian', lift: 0, inst: { kalimba: 0.55, piano: 0.25, bell: 0.2 } },
  blossom: { root: 58, day: 'majPent', dawn: 'majPent', lift: 2, inst: { piano: 0.5, bell: 0.3, kalimba: 0.2 } },
};

const PHASE = {
  day: { chord: [9, 14], chords: [1, 3], rest: [10, 24], gap: [2.2, 6.5], nMax: 4, lo: 0, hiOct: 1, hiExtra: 4, far: 0.3, level: 1.0 },
  dawn: { chord: [10, 15], chords: [1, 3], rest: [12, 24], gap: [2.6, 7], nMax: 3, lo: 0, hiOct: 1, hiExtra: 3, far: 0.4, level: 0.9 },
  dusk: { chord: [11, 16], chords: [1, 3], rest: [12, 26], gap: [3, 8], nMax: 3, lo: -2, hiOct: 1, hiExtra: 2, far: 0.45, level: 0.85 },
  night: { chord: [13, 20], chords: [1, 2], rest: [16, 34], gap: [4.5, 11], nMax: 2, lo: 1, hiOct: 2, hiExtra: 2, far: 0.7, level: 0.7 },
};

// The Fernweh motif, in semitones from the tonic: up a fifth, reach a
// sixth, leap to the third above, sigh down to the ninth.
const MOTIF = [0, 7, 9, 16, 14];
const MOTIF_T = [0, 0.55, 1.1, 2.0, 3.4];

function makeWave(ctx, amps) {
  const re = new Float32Array(amps.length + 1);
  const im = new Float32Array(amps.length + 1);
  for (let i = 0; i < amps.length; i++) im[i + 1] = amps[i];
  return ctx.createPeriodicWave(re, im, { disableNormalization: false });
}

export function createScore(ctx, out, rng, voices, noise) {
  // out: { dry, wet } AudioNodes (dry -> master, wet -> reverb)
  const persistent = [];
  const keep = (n) => (persistent.push(n), n);
  const G = (v) => { const g = keep(ctx.createGain()); g.gain.value = v; return g; };

  const levelDry = G(0);
  const levelWet = G(0);
  const tone = keep(ctx.createBiquadFilter());
  tone.type = 'lowpass';
  tone.frequency.value = 18000;
  tone.Q.value = 0.5;
  const drySum = G(1);
  const wetSum = G(1);
  drySum.connect(tone).connect(levelDry).connect(out.dry);
  wetSum.connect(levelWet).connect(out.wet);

  function bus(dry, wet) {
    const b = G(1);
    b.connect(G(dry)).connect(drySum);
    b.connect(G(wet)).connect(wetSum);
    return b;
  }
  const near = bus(0.7, 0.38);
  const far = bus(0.22, 0.95);
  const padIn = G(1);
  const padLp = keep(ctx.createBiquadFilter());
  padLp.type = 'lowpass';
  padLp.frequency.value = 1200;
  padLp.Q.value = 0.35;
  const padBus = bus(0.55, 0.6);
  padIn.connect(padLp).connect(padBus);
  const shimmerIn = G(0);
  shimmerIn.connect(bus(0.2, 1.0));

  const waves = {
    warm: makeWave(ctx, [1, 0.42, 0.26, 0.13, 0.1, 0.05, 0.04, 0.02, 0.015, 0.01]),
    airy: makeWave(ctx, [1, 0.05, 0.18, 0.02, 0.06, 0, 0.02]),
    piano: makeWave(ctx, [1, 0.5, 0.24, 0.14, 0.07, 0.05, 0.025, 0.015]),
    reed: makeWave(ctx, [1, 0.2, 0.35, 0.08, 0.12, 0.03, 0.04]),
  };

  // The tailwind's own voice: an open chord held very quietly high up, only there while
  // it blows. Three pairs of slightly parted airy tones that glide with the key.
  const liftG = G(0);
  liftG.connect(bus(0.3, 0.9));
  const lifting = [-1, 1, -1].map((side, i) => {
    const o = keep(ctx.createOscillator());
    o.setPeriodicWave(waves.airy);
    o.frequency.value = mtof(74 + [0, 7, 14][i]);
    o.detune.value = side * (4 + i * 2);
    const p = keep(ctx.createStereoPanner());
    p.pan.value = side * 0.45 * (i + 1) / 3;
    const g = G([0.5, 0.36, 0.2][i]);
    o.connect(g).connect(p).connect(liftG);
    o.start();
    return o;
  });

  const c = {
    dry: new Ctl(levelDry.gain, 0),
    wet: new Ctl(levelWet.gain, 0),
    tone: new Ctl(tone.frequency, 18000),
    pad: new Ctl(padLp.frequency, 1200),
    shimmer: new Ctl(shimmerIn.gain, 0),
    lift: new Ctl(liftG.gain, 0),
    liftF: lifting.map((o) => new Ctl(o.frequency, o.frequency.value)),
  };
  let flowV = 0;

  // ------------------------------------------------------------ state
  let biome = 'verdant';
  let pendingBiome = null;
  let key = makeKey(62, 'lydian');
  let phaseName = 'day';
  let chordDeg = 0;
  let chordsLeft = 0;
  let phraseEnd = 0;
  let nextChordAt = ctx.currentTime + 1.5;
  let nextGestureAt = Infinity;
  let restNoteAt = Infinity;
  let holdNotesUntil = 0;
  let melodyIdx = 2;
  let swellV = 0.3;
  let boost = 0;
  let brightBoost = 0;
  let shimmerAmt = 0;
  let lastDense = -100;
  let lastEmerge = -100;
  let lastDiscover = -100;
  let title = false;
  let tune = null;            // the key of the recorded piece being heard
  let holding = false;        // pads and phrases rest for it
  let songHasPulse = false;   // whether the active Suno piece brings its own pulse stem
  let aquatic = false;        // true while submerged / dolphin
  let depthBand = 0;          // 0 sunlit, 1 twilight, 2 trench
  let seaZoneName = '';
  let actLevel = 1;
  let convergedAmt = 0;
  let lastHorsePhase = -1;
  let synthPhase = 0;
  let lastBeatSlot = -1;
  const activePads = [];
  // Pads play into a "group" gain. To clear the stage (a discovery, a new
  // land) the whole group fades with one setTargetAtTime and a fresh group
  // takes over: no per-voice automation surgery, no jumps.
  let padGroup = G(1);
  padGroup.connect(padIn);

  function makeKey(tonic, mode) {
    const scale = MODES[mode] || MODES.ionian;
    return { tonic, mode, scale, N: scale.length };
  }
  function midiOf(k, i) {
    const N = k.N;
    const o = Math.floor(i / N);
    const m = ((i % N) + N) % N;
    return k.tonic + 12 * o + k.scale[m];
  }
  function snap(k, semis) {
    // nearest scale pitch to tonic + semis
    let best = k.tonic, bestD = 1e9;
    const base = Math.floor(semis / 12);
    for (let o = base - 1; o <= base + 1; o++) {
      for (const s of k.scale) {
        const v = o * 12 + s;
        const d = Math.abs(v - semis);
        if (d < bestD) { bestD = d; best = k.tonic + v; }
      }
    }
    return best;
  }

  function aquaticKeyFor(depth, zone, b, conv) {
    if (zone === 'Polar Shelf' || b === 'frost') return makeKey(60, 'lydian');
    if (depth >= 185) return makeKey(50, conv > 0.5 ? 'dorian' : 'aeolian');
    if (depth >= 55) return makeKey(57, conv > 0.5 ? 'lydian' : 'dorian');
    return makeKey(62, 'lydian');
  }

  function keyFor(b, phase) {
    if (tune) return makeKey(tune.tonic, tune.mode);
    if (aquatic) return aquaticKeyFor(depthBand === 2 ? 220 : depthBand === 1 ? 100 : 15, seaZoneName, b, convergedAmt);
    const B = BIOMES[b] || BIOMES.verdant;
    const pent = B.day.endsWith('Pent');
    // Post-Convergence serene harmonic warmth lifts dusk/night softly back toward radiant modes.
    if (convergedAmt > 0.5 && (phase === 'dusk' || phase === 'night')) {
      return pent ? makeKey(B.root, 'majPent') : makeKey(B.root, 'lydian');
    }
    if (phase === 'day') return makeKey(B.root, B.day);
    if (phase === 'dawn') return makeKey(B.root, B.dawn);
    if (phase === 'dusk') return pent ? makeKey(B.root + 2, 'susPent') : makeKey(B.root + 2, 'dorian');
    return pent ? makeKey(B.root - 3, 'minPent') : makeKey(B.root - 3, 'aeolian');
  }

  function phaseOf(S) {
    const night = 1 - smoothstep(-0.2, -0.05, S.sunElevation);
    const golden = clamp01(1 - Math.abs(S.sunElevation - 0.05) / 0.16);
    if (night > 0.6) return 'night';
    if (golden > 0.45) return S.timeOfDay < 12 ? 'dawn' : 'dusk';
    return 'day';
  }

  // ---------------------------------------------------------- voices
  function track(cat, end, nodes) { voices.add(cat, end, nodes); }

  function padVoice(t, midi, level, attack, hold, release, dest, wave, det) {
    const f = mtof(midi);
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();
    o1.setPeriodicWave(wave);
    o2.setPeriodicWave(wave);
    o1.frequency.value = f;
    o2.frequency.value = f;
    o1.detune.value = -det;
    o2.detune.value = det;
    g.gain.value = 0;
    o1.connect(g);
    o2.connect(g);
    g.connect(dest === padIn ? padGroup : dest);
    const end = t + attack + hold + release;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.setValueAtTime(level, t + attack + hold);
    g.gain.linearRampToValueAtTime(0, end);
    o1.start(t);
    o2.start(t);
    o1.stop(end + 0.05);
    o2.stop(end + 0.05);
    const v = voices.add('pad', end + 0.1, [o1, o2, g]);
    if (dest === padIn) activePads.push({ end, oscs: [o1, o2], v, group: padGroup });
  }

  function fadePads(now, secs) {
    const old = padGroup;
    old.gain.setTargetAtTime(0, now, secs / 3.5);
    const gone = now + secs + 0.1;
    voices.add('padgroup', gone, [old]);
    padGroup = ctx.createGain();
    padGroup.connect(padIn);
    // free that group's oscillators once they are silent
    for (const p of activePads) {
      if (p.end <= now || p.group !== old) continue;
      for (const o of p.oscs) { try { o.stop(gone); } catch (e) { /* already stopping */ } }
      p.v.end = Math.min(p.v.end, gone + 0.05);
    }
    activePads.length = 0;
  }

  function panned(dest, pan) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    p.connect(dest);
    return p;
  }

  const INSTR = {
    bell(t, midi, vel, dest, pan) {
      const f = mtof(midi);
      const car = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const mg = ctx.createGain();
      const par = ctx.createOscillator();
      const pg = ctx.createGain();
      const g = ctx.createGain();
      const p = panned(dest, pan);
      car.frequency.value = f;
      mod.frequency.value = f * 2;
      par.frequency.value = f * 2.756;
      mg.gain.setValueAtTime(f * 1.6, t);
      mg.gain.setTargetAtTime(f * 0.12, t, 0.35);
      pg.gain.setValueAtTime(0, t);
      pg.gain.linearRampToValueAtTime(0.3, t + 0.003);
      pg.gain.setTargetAtTime(0, t + 0.003, 0.18);
      mod.connect(mg).connect(car.frequency);
      car.connect(g);
      par.connect(pg).connect(g);
      g.connect(p);
      g.gain.value = 0;
      const end = t + 0.004 + 4.8;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.11 * vel, t + 0.004);
      g.gain.setTargetAtTime(0, t + 0.004, 0.75);
      for (const o of [car, mod, par]) { o.start(t); o.stop(end); }
      track('note', end + 0.05, [car, mod, mg, par, pg, g, p]);
    },
    kalimba(t, midi, vel, dest, pan) {
      const f = mtof(midi);
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();
      const p = panned(dest, pan);
      o1.type = 'sine';
      o1.frequency.setValueAtTime(f * 1.008, t);
      o1.frequency.setTargetAtTime(f, t, 0.012);
      o2.frequency.value = f * 5.95;
      g1.gain.setValueAtTime(0, t);
      g1.gain.linearRampToValueAtTime(0.16 * vel, t + 0.002);
      g1.gain.setTargetAtTime(0, t + 0.002, 0.32);
      g2.gain.setValueAtTime(0, t);
      g2.gain.linearRampToValueAtTime(0.05 * vel, t + 0.001);
      g2.gain.setTargetAtTime(0, t + 0.001, 0.025);
      o1.connect(g1).connect(p);
      o2.connect(g2).connect(p);
      const end = t + 2.2;
      o1.start(t); o2.start(t); o1.stop(end); o2.stop(t + 0.3);
      track('note', end + 0.05, [o1, o2, g1, g2, p]);
    },
    piano(t, midi, vel, dest, pan) {
      const f = mtof(midi);
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      const p = panned(dest, pan);
      o1.setPeriodicWave(waves.piano);
      o2.setPeriodicWave(waves.piano);
      o1.frequency.value = f;
      o2.frequency.value = f;
      o2.detune.value = 4;
      lp.type = 'lowpass';
      lp.Q.value = 0.3;
      lp.frequency.setValueAtTime(Math.min(9000, f * 3 + 1800 * vel), t);
      lp.frequency.setTargetAtTime(Math.min(4000, f * 1.6 + 200), t + 0.01, 0.5);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.075 * vel, t + 0.006);
      g.gain.setTargetAtTime(0.03 * vel, t + 0.006, 0.25);
      g.gain.setTargetAtTime(0, t + 0.6, 0.85);
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g).connect(p);
      const end = t + 5.8;
      o1.start(t); o2.start(t); o1.stop(end); o2.stop(end);
      track('note', end + 0.05, [o1, o2, lp, g, p]);
    },
    glass(t, midi, vel, dest, pan) {
      const f = mtof(midi);
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      const g = ctx.createGain();
      const p = panned(dest, pan);
      o1.frequency.value = f;
      o2.frequency.value = f * 2.005;
      g2.gain.value = 0.22;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.075 * vel, t + 0.02);
      g.gain.setTargetAtTime(0, t + 0.02, 1.0);
      o1.connect(g);
      o2.connect(g2).connect(g);
      g.connect(p);
      const end = t + 6.5;
      o1.start(t); o2.start(t); o1.stop(end); o2.stop(end);
      track('note', end + 0.05, [o1, o2, g2, g, p]);
    },
    // Soft low-passed aquatic harp harmonic: warm plucked bloom for the Living Ocean.
    harp(t, midi, vel, dest, pan) {
      const f = mtof(midi);
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g2 = ctx.createGain();
      const g = ctx.createGain();
      const p = panned(dest, pan);
      o1.setPeriodicWave(waves.airy);
      o2.type = 'sine';
      o1.frequency.value = f;
      o2.frequency.value = f * 2;
      g2.gain.value = 0.18;
      lp.type = 'lowpass';
      lp.Q.value = 0.6;
      lp.frequency.setValueAtTime(Math.min(4400, f * 3.8 + 600 * vel), t);
      lp.frequency.setTargetAtTime(Math.max(240, f * 1.45), t + 0.02, 0.45);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.095 * vel, t + 0.012);
      g.gain.setTargetAtTime(0, t + 0.015, 0.85);
      o1.connect(lp);
      o2.connect(g2).connect(lp);
      lp.connect(g).connect(p);
      const end = t + 5.2;
      o1.start(t); o2.start(t); o1.stop(end); o2.stop(end);
      track('note', end + 0.05, [o1, o2, lp, g2, g, p]);
    },
  };

  // Tactile felt frame-drum + muted wooden kalimba pulse for horseback galloping & fjord momentum.
  // Always strictly tonic or fifth so it never clashes against moving Suno chord progressions.
  function playPulseHit(t, strength, accent, melodic) {
    if (voices.count('pulse') >= 8) return;
    const nodes = [];
    const s = clamp(strength, 0.05, 1);
    const p = panned(near, (rng() * 2 - 1) * 0.22);
    nodes.push(p);
    // Warm soft felt percussion thump
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    const f0 = accent ? 92 : 118;
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.56, t + 0.09);
    og.gain.setValueAtTime(0, t);
    og.gain.linearRampToValueAtTime((accent ? 0.075 : 0.042) * s, t + 0.005);
    og.gain.setTargetAtTime(0, t + 0.006, accent ? 0.042 : 0.026);
    o.connect(og).connect(p);
    o.start(t); o.stop(t + 0.24);
    nodes.push(o, og);
    // Soft muted wooden brush
    const n = ctx.createBufferSource();
    n.buffer = noise.pink;
    n.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = accent ? 540 : 880;
    bp.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime((accent ? 0.04 : 0.024) * s, t + 0.004);
    ng.gain.setTargetAtTime(0, t + 0.004, 0.024);
    n.connect(bp).connect(ng).connect(p);
    n.start(t, rng() * 3); n.stop(t + 0.16);
    nodes.push(n, bp, ng);
    // Subtle muted kalimba harmonic tap on tonic / open fifth (never clashes with Suno chords)
    if (melodic) {
      const m = key.tonic + (accent ? 0 : 7) + (key.tonic < 58 ? 12 : 0);
      const km = ctx.createOscillator();
      const klp = ctx.createBiquadFilter();
      const kg = ctx.createGain();
      km.type = 'sine';
      km.frequency.setValueAtTime(mtof(m) * 1.005, t);
      km.frequency.setTargetAtTime(mtof(m), t, 0.01);
      klp.type = 'lowpass';
      klp.frequency.value = 1350;
      kg.gain.setValueAtTime(0, t);
      kg.gain.linearRampToValueAtTime((accent ? 0.048 : 0.032) * s, t + 0.003);
      kg.gain.setTargetAtTime(0, t + 0.004, 0.11);
      km.connect(klp).connect(kg).connect(p);
      km.start(t); km.stop(t + 0.65);
      nodes.push(km, klp, kg);
    }
    voices.add('pulse', t + 0.7, nodes);
  }

  function note(inst, t, midi, vel, dest, pan) {
    if (voices.count('note') >= 28) return;
    // keep notes in a pleasant band
    while (midi > 98) midi -= 12;
    while (midi < 45) midi += 12;
    (INSTR[inst] || INSTR.bell)(t, midi, clamp(vel, 0.05, 1), dest, pan);
  }

  // ---------------------------------------------------------- harmony
  function chordMidis(k, d, sparse) {
    const N = k.N;
    const offs = N === 7 ? [4, 8, 9, 11] : [3, 6, 7, 8];
    const notes = [];
    if (!sparse) notes.push(midiOf(k, d) - 24);
    for (const o of offs) notes.push(midiOf(k, d + o) - 12);
    if (sparse) notes.splice(1, 1);
    return notes;
  }

  function playChord(t, d, len, attack) {
    for (let i = activePads.length - 1; i >= 0; i--) {
      if (activePads[i].end <= ctx.currentTime) activePads.splice(i, 1);
    }
    const sparse = phaseName === 'night' || (aquatic && depthBand === 2);
    const notes = chordMidis(key, d, sparse);
    const release = aquatic ? 7.2 : 6;
    const atk = aquatic ? Math.max(attack, 4.0) : attack;
    const hold = Math.max(0.5, len - atk + 1.5);
    const lvl = aquatic
      ? (depthBand === 2 ? 0.028 : 0.034)
      : (phaseName === 'night' ? 0.03 : 0.036);
    const wave = aquatic ? waves.airy : waves.warm;
    for (let i = 0; i < notes.length; i++) {
      if (i > 0 && rng() < (aquatic ? 0.22 : 0.15)) continue; // drop a voice now and then
      const bass = i === 0 && !sparse;
      const a = atk * (0.8 + rng() * 0.5);
      padVoice(t + rng() * 0.6, notes[i], bass ? lvl * 0.9 : lvl * (0.75 + rng() * 0.4),
        a, hold, release, padIn, wave, (aquatic ? 5 : 3) + rng() * 5);
    }
    // Act 2/3 & Convergence harmonic richness + aquatic sunlit harmonic sheen
    const shimmerOpen = shimmerAmt + (actLevel >= 3 ? 0.14 : actLevel === 2 ? 0.06 : 0) + convergedAmt * 0.22 + (aquatic && depthBand === 0 ? 0.14 : 0);
    if (shimmerOpen > 0.08 && voices.count('pad') < 30) {
      const top = [
        midiOf(key, d + key.N * 1),
        midiOf(key, d + key.N + (key.N === 7 ? 4 : 3)),
        midiOf(key, d + key.N * 2 - (key.N === 7 ? 6 : 4)),
      ];
      for (const m of top) {
        padVoice(t + 1 + rng(), m, 0.015 + 0.005 * convergedAmt, atk * 1.4, hold, release + 2, shimmerIn, waves.airy, 6);
      }
    }
  }

  function startPhrase(t, S) {
    phaseName = phaseOf(S);
    if (pendingBiome) { biome = pendingBiome; pendingBiome = null; }
    key = keyFor(biome, phaseName);
    const P = PHASE[phaseName];
    chordsLeft = Math.round(lerp(P.chords[0], P.chords[1], rng())) + (title ? 1 : 0);
    chordDeg = rng() < 0.7 ? 0 : weighted(rng, PROG[key.mode]);
    melodyIdx = 2;
    nextGestureAt = t + 1.2 + rng() * 2.5;
    restNoteAt = Infinity;
  }

  function nextChord(t, S) {
    if (t >= phraseEnd) {
      startPhrase(t, S);
    } else {
      let d = chordDeg;
      for (let i = 0; i < 6 && d === chordDeg; i++) d = weighted(rng, PROG[key.mode]);
      chordDeg = d;
    }
    const Pn = PHASE[phaseName];
    const len = lerp(Pn.chord[0], Pn.chord[1], rng()) * (title ? 0.85 : 1);
    playChord(t, chordDeg, len, 3.2);
    chordsLeft--;
    if (chordsLeft > 0) {
      phraseEnd = Infinity; // still in phrase
      nextChordAt = t + len;
    } else {
      phraseEnd = t + len;
      // the last chord rings ~7.5 s past its length; the rest begins after
      const tail = 7.5;
      const rest = lerp(Pn.rest[0], Pn.rest[1], rng()) * lerp(1.15, 0.6, swellV) * (title ? 0.45 : 1) * (1 - 0.55 * flowV);
      nextChordAt = t + len + tail + rest;
      restNoteAt = rng() < 0.35 ? t + len + tail + rest * (0.4 + rng() * 0.3) : Infinity;
    }
  }

  function instFor(S) {
    if (aquatic) {
      if (depthBand === 2) return weighted(rng, [['glass', 0.65], ['harp', 0.35]]);
      return weighted(rng, [['harp', 0.58], ['glass', 0.42]]);
    }
    if (phaseName === 'night') return weighted(rng, [['glass', 0.6], ['bell', 0.3], ['piano', 0.1]]);
    if (phaseName === 'dusk') return weighted(rng, [['piano', 0.45], ['bell', 0.25], ['kalimba', 0.2], ['glass', 0.1 * actLevel]]);
    const inst = (BIOMES[biome] || BIOMES.verdant).inst;
    return weighted(rng, Object.entries(inst));
  }

  function gesture(t, S) {
    const P = PHASE[phaseName];
    const N = key.N;
    const lift = aquatic ? (depthBand === 2 ? -5 : 0) : (BIOMES[biome] || BIOMES.verdant).lift;
    const lo = P.lo;
    const hi = N * P.hiOct + P.hiExtra;
    const inst = instFor(S);
    const n = aquatic ? 1 + Math.floor(rng() * (depthBand === 2 ? 2 : 3)) : 1 + Math.floor(rng() * P.nMax);
    const chordTones = N === 7 ? [0, 2, 4] : [0, 2, 3];
    const toChord = (i) => {
      let best = i, bd = 99;
      for (let o = -1; o <= 2; o++) {
        for (const ct of chordTones) {
          const v = chordDeg + ct + o * N;
          const dd = Math.abs(v - i);
          if (dd < bd && v >= lo && v <= hi) { bd = dd; best = v; }
        }
      }
      return best;
    };
    let i = toChord(clamp(melodyIdx, lo, hi));
    const longing = n >= 2 && rng() < 0.4;
    const dest = aquatic ? (rng() < 0.72 ? far : near) : (rng() < P.far ? far : near);
    const step = inst === 'kalimba' ? [0.2, 0.38] : inst === 'harp' ? [0.42, 0.95] : [0.38, 0.85];
    const level = P.level * (0.75 + 0.35 * swellV) * (aquatic && depthBand === 2 ? 0.82 : 1);
    let tt = t;
    for (let k = 0; k < n; k++) {
      const accent = k === 0 ? 1 : 0.8;
      const vel = level * accent * (0.45 + rng() * 0.3);
      note(inst, tt, midiOf(key, i) + lift, vel, dest, (rng() * 2 - 1) * 0.55);
      tt += lerp(step[0], step[1], rng()) * (1 + k * 0.15);
      // next pitch
      if (longing && k === 0) i += N === 7 ? (rng() < 0.6 ? 4 : 5) : 3;
      else if (longing) i -= 1;
      else {
        const r = rng();
        i += r < 0.3 ? -1 : r < 0.6 ? 1 : r < 0.75 ? -2 : r < 0.9 ? 2 : (rng() < 0.5 ? 4 : -3);
      }
      if (i > hi) i = hi - 1;
      if (i < lo) i = lo + 1;
      if (k === n - 2) i = toChord(i);
    }
    melodyIdx = i;
    const aquaticSpace = aquatic ? (depthBand === 2 ? 1.55 : depthBand === 1 ? 1.25 : 1.05) : 1;
    nextGestureAt = tt + lerp(P.gap[0], P.gap[1], rng()) * aquaticSpace * (title ? 0.8 : 1) * lerp(1.1, 0.75, swellV) * (1 - 0.35 * flowV);
  }

  // ------------------------------------------------------- one-shots
  function motif(t, k, base, inst, vel, dest, speed = 1) {
    for (let j = 0; j < MOTIF.length; j++) {
      const m = snap(k, MOTIF[j]) + base - k.tonic;
      note(inst, t + MOTIF_T[j] / speed, m, vel * (j === 3 ? 1 : 0.82), dest, (j - 2) * 0.18);
    }
  }

  function inhale(t, dur, peak) {
    const src = ctx.createBufferSource();
    src.buffer = noise.pink;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(250, t);
    bp.frequency.exponentialRampToValueAtTime(3200, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak * 0.3, t + dur * 0.5);
    g.gain.linearRampToValueAtTime(peak, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.9);
    src.connect(bp).connect(g).connect(far);
    src.start(t, rng() * 3);
    src.stop(t + dur + 1);
    track('fx', t + dur + 1.1, [src, bp, g]);
  }

  const SEA_KINDS = { reefArch: 1, ventField: 1, choirPillars: 1, fossilReef: 1, oarfish: 1, blueHole: 1, deepEye: 1 };

  function discover(kind, now, S) {
    const t = now + 0.05;
    const soon = now - lastDiscover < 10;
    lastDiscover = now;
    boost = 1;
    brightBoost = 1;
    // Resolve any pending region change first so the swell is in-key.
    if (pendingBiome) { biome = pendingBiome; pendingBiome = null; }
    phaseName = phaseOf(S);
    key = keyFor(biome, phaseName);
    const k = key;
    let base = k.tonic;
    let inst = 'bell';
    let speed = 1;
    if (kind === 'spire') { base += 12; inst = 'bell'; }
    else if (kind === 'tree') { inst = 'kalimba'; }
    else if (kind === 'isles') { inst = 'kalimba'; speed = 1.6; }
    else if (kind === 'arch') { inst = 'piano'; }
    else if (kind === 'whale') { base -= 12; inst = 'glass'; }
    else if (kind === 'reefArch') { inst = 'harp'; speed = 1.15; }
    else if (kind === 'ventField') { base -= 12; inst = 'bell'; }
    else if (kind === 'choirPillars') { inst = 'glass'; speed = 0.88; }
    else if (kind === 'fossilReef') { inst = 'harp'; speed = 0.85; }
    else if (kind === 'oarfish') { base += 12; inst = 'glass'; speed = 1.5; }
    else if (kind === 'blueHole') { base -= 12; inst = 'harp'; speed = 0.75; }
    if (phaseName === 'night' && kind !== 'whale' && !SEA_KINDS[kind]) inst = 'glass';

    // When Suno recorded stems are active, suppress 15-17s static tonic pads that clash with
    // moving Suno chords: use crisp single-note / open-interval chime & kalimba accents instead!
    if (tune) {
      inhale(t, 0.7, 0.06);
      const accentInst = kind === 'tree' || kind === 'isles' ? 'kalimba' : (kind === 'whale' || phaseName === 'night' ? 'glass' : 'bell');
      const root = base < 54 ? base + 12 : base;
      note(accentInst, t + 0.08, root, 0.78, near, -0.18);
      note('kalimba', t + 0.24, root + 7, 0.56, near, 0.22);
      note('glass', t + 0.42, root + 12, 0.48, far, 0);
      return;
    }

    if (soon) {
      motif(t, k, base, inst, 0.6, near, speed);
      return;
    }

    // Bespoke underwater discovery voices (aquatic glass/harp harmonic swells)
    if (aquatic || SEA_KINDS[kind]) {
      fadePads(now, 3.2);
      inhale(t, 1.1, 0.08);
      const t1 = t + 0.1;
      const fifth = k.N === 7 ? 4 : 3;
      const chord = kind === 'choirPillars'
        ? [midiOf(k, 0) - 12, midiOf(k, fifth) - 12, midiOf(k, k.N), midiOf(k, k.N + fifth), midiOf(k, 2 * k.N)]
        : [midiOf(k, 0) - 24, midiOf(k, 0) - 12, midiOf(k, fifth) - 12, midiOf(k, k.N)];
      chord.forEach((m, i) => padVoice(t1 + i * 0.14, m, i === 0 ? 0.036 : 0.03, 1.8, 5.5, 6.5, padIn, waves.airy, 5 + rng() * 4));
      if (kind === 'oarfish') {
        for (let j = 0; j < 6; j++) note(j % 2 ? 'glass' : 'harp', t1 + 0.4 + j * 0.22, midiOf(k, k.N + j), 0.55 - j * 0.03, far, -0.6 + j * 0.24);
      } else if (kind === 'blueHole') {
        note('bell', t1 + 0.25, k.tonic - 12, 0.72, far, 0);
        for (let j = 0; j < 4; j++) note('glass', t1 + 0.9 + j * 0.48, midiOf(k, k.N + 3 - j), 0.5, far, (j - 1.5) * 0.3);
      } else {
        motif(t1 + 0.65, k, base, inst, 0.78, near, speed);
        note('glass', t1 + 2.4, snap(k, 12) + base - k.tonic, 0.48, far, 0.4);
      }
      holdNotesUntil = t1 + 7.5;
      chordDeg = 0;
      phraseEnd = Infinity;
      chordsLeft = 2;
      nextChordAt = t1 + 11;
      nextGestureAt = t1 + 8.5;
      return;
    }

    // The bloom rises while the old pads are still fading, so the music
    // swells immediately instead of dipping first.
    fadePads(now, 4);
    inhale(t, 1.4, 0.12);
    const t1 = t + 0.1;
    const deg = 0;
    const bloom = [
      midiOf(k, deg) - 24, midiOf(k, deg) - 12, midiOf(k, deg + (k.N === 7 ? 4 : 3)) - 12,
      midiOf(k, deg + (k.N === 7 ? 8 : 6)) - 12, midiOf(k, deg + (k.N === 7 ? 9 : 7)) - 12,
      midiOf(k, deg + (k.N === 7 ? 11 : 8)) - 12, midiOf(k, deg + k.N) ,
    ];
    for (let i = 0; i < bloom.length; i++) {
      padVoice(t1 + i * 0.05, bloom[i], i === 0 ? 0.04 : 0.034, 1.2, 7.5, 7, padIn, waves.warm, 4 + rng() * 4);
    }
    for (const m of [midiOf(k, deg + k.N), midiOf(k, deg + k.N + (k.N === 7 ? 4 : 3))]) {
      padVoice(t1 + 0.8, m, 0.02, 3, 6, 7, far, waves.airy, 7);
    }
    const tm = t1 + 0.9;
    motif(tm, k, base, inst, 0.85, near, speed);
    if (kind === 'isles') motif(tm + 3, k, base + 12, 'bell', 0.45, far, speed);
    // a glassy echo of the last two motif notes, an octave up
    note('glass', tm + MOTIF_T[3] / speed + 0.3, snap(k, MOTIF[3]) + base - k.tonic + 12, 0.5, far, 0.5);
    note('glass', tm + MOTIF_T[4] / speed + 0.3, snap(k, MOTIF[4]) + base - k.tonic + 12, 0.45, far, -0.5);
    // the music continues out of the bloom
    holdNotesUntil = t1 + 9;
    chordDeg = 0;
    phraseEnd = Infinity;
    chordsLeft = 2;
    nextChordAt = t1 + 13;
    nextGestureAt = t1 + 10;
  }

  function region(b, now, S) {
    if (!BIOMES[b]) return;
    const t = now + 0.1;
    // modulate now: let the old pads go and play the motif in the new land
    if (b !== biome) {
      biome = b;
      pendingBiome = null;
      fadePads(now, 2.5);
    }
    phaseName = phaseOf(S);
    key = keyFor(biome, phaseName);
    const k = key;
    const inst = phaseName === 'night' ? 'glass' : (b === 'steppe' || b === 'blossom' ? 'piano' : 'kalimba');
    // Under active Suno stems, never layer static region pads over moving recorded chords.
    if (tune) {
      note(inst === 'piano' ? 'kalimba' : inst, t + 0.15, k.tonic, 0.52, near, -0.2);
      note('glass', t + 0.55, k.tonic + 7, 0.38, far, 0.25);
      return;
    }
    padVoice(t + 0.6, k.tonic - 12, 0.03, 1.8, 3, 5, padIn, waves.warm, 5);
    padVoice(t + 0.7, snap(k, 7) - 12, 0.026, 1.8, 3, 5, padIn, waves.warm, 5);
    const tender = [0, 7, 9, 4];
    const times = [0, 0.6, 1.2, 2.3];
    // The per-land transposition would step outside a recorded piece's key.
    const lift = tune ? 0 : BIOMES[b].lift;
    for (let j = 0; j < tender.length; j++) {
      note(inst, t + 0.8 + times[j], snap(k, tender[j]) + lift, j === 2 ? 0.6 : 0.5, near, (j - 1.5) * 0.25);
    }
    holdNotesUntil = Math.max(holdNotesUntil, t + 5);
    // next phrase starts soon in the new key
    phraseEnd = 0;
    nextChordAt = Math.max(now + 4.5, Math.min(nextChordAt, now + 6));
  }

  function gateMidi(index) {
    const k = key;
    // Over a recorded minor piece the rising chain keeps to the minor pentatonic.
    const pentIdx = k.N !== 7 ? [0, 1, 2, 3, 4] : tune && k.mode === 'aeolian' ? [0, 2, 3, 4, 6] : [0, 1, 2, 4, 5];
    const i = clamp(Math.floor(index), 0, 10);
    const deg = pentIdx[i % 5] + k.N * Math.floor(i / 5);
    return midiOf(k, deg) + (k.tonic < 55 ? 12 : 0);
  }

  function emerge(now) {
    lastEmerge = now;
    boost = 1;
    brightBoost = 0.8;
    const t = now + 0.1;
    // a rising, glittering arpeggio and the music wakes if it was resting
    for (let j = 0; j < 6; j++) {
      note('glass', t + j * 0.2, midiOf(key, key.N + j * (key.N === 7 ? 2 : 1)), 0.32 + j * 0.05, far, (j / 5) * 1.2 - 0.6);
    }
    if (phraseEnd !== Infinity && nextChordAt > now + 2.5) {
      nextChordAt = now + 1.2;
    }
  }

  // Small key-aware musical moments for the living world.
  const ORN_GAP = { glyph: 0.8, figure: 3, meteor: 2, up: 1, down: 1, wake: 4, constellation: 8, spireLight: 2, treeBless: 2, whaleDuet: 4, convergence: 10 };
  const lastOrn = Object.create(null);
  function ornament(kind, now, data) {
    // rate-limit each kind so a burst of events cannot pile up voices
    if (now - (lastOrn[kind] ?? -1e9) < (ORN_GAP[kind] || 1)) return;
    lastOrn[kind] = now;
    const t = now + 0.05;
    const k = key;
    const N = k.N;
    const third = N === 7 ? 2 : 2;
    const fifth = N === 7 ? 4 : 3;
    if (kind === 'glyph') {
      // understanding: a rising answer that climbs with each stone read
      const i = clamp(Math.floor(num0(data && data.index)), 0, 9);
      const d0 = i % N + (i >= N ? N : 0);
      note('bell', t, midiOf(k, d0), 0.55, near, -0.3);
      note('bell', t + 0.35, midiOf(k, d0 + third), 0.5, near, 0);
      note('bell', t + 0.7, midiOf(k, d0 + fifth), 0.6, near, 0.3);
      note('glass', t + 1.2, midiOf(k, d0 + N), 0.45, far, 0);
      if (!tune) padVoice(t + 0.2, midiOf(k, 0) - 12, 0.025, 1.2, 1.5, 4, padIn, waves.warm, 5);
      holdNotesUntil = Math.max(holdNotesUntil, t + 4);
    } else if (kind === 'figure') {
      // a figure understood from the air: a wide, open arpeggio
      const ds = [0, fifth, N, N + third, N + fifth, 2 * N];
      ds.forEach((d, j) => note(j < 3 ? 'piano' : 'glass', t + j * 0.28, midiOf(k, d), 0.55 + j * 0.03, j < 3 ? near : far, (j / 5) * 1.4 - 0.7));
      if (!tune) {
        for (const m of [midiOf(k, 0) - 12, midiOf(k, fifth) - 12, midiOf(k, N + third) - 12]) {
          padVoice(t + 0.3, m, 0.03, 1.5, 3, 6, padIn, waves.warm, 5);
        }
      }
      brightBoost = Math.max(brightBoost, 0.7);
      holdNotesUntil = Math.max(holdNotesUntil, t + 6);
    } else if (kind === 'constellation') {
      // Seven stars made one thing: under Suno, crisp crystalline star chimes without static pads.
      if (tune) {
        inhale(t, 0.9, 0.06);
        const stars = [0, fifth, N, N + fifth, 2 * N, N + fifth, N];
        for (let j = 0; j < 7; j++) {
          note(j % 2 ? 'glass' : 'bell', t + 0.2 + j * 0.32, midiOf(k, stars[j]), 0.52 - j * 0.02, j < 3 ? near : far, (j / 6) * 1.2 - 0.6);
        }
        brightBoost = 1;
        return;
      }
      fadePads(now, 3);
      inhale(t, 1.8, 0.09);
      const chord = [midiOf(k, 0) - 24, midiOf(k, 0) - 12, midiOf(k, fifth) - 12, midiOf(k, N + third) - 12, midiOf(k, N + 1) - 12, midiOf(k, N + fifth) - 12];
      chord.forEach((m, j) => padVoice(t + 0.3 + j * 0.18, m, j === 0 ? 0.04 : 0.032, 2.6, 6, 8, padIn, waves.warm, 4 + rng() * 4));
      for (const m of [midiOf(k, 2 * N), midiOf(k, 2 * N + third)]) padVoice(t + 1.6, m, 0.015, 3.5, 4, 7, far, waves.airy, 7);
      for (let j = 0; j < 7; j++) note(j % 2 ? 'glass' : 'bell', t + 1.2 + j * 0.46, midiOf(k, 2 * N + 4 - j * (N === 7 ? 2 : 1)), 0.58 - j * 0.025, j < 3 ? near : far, (j / 6) * 1.4 - 0.7);
      boost = 1;
      brightBoost = 1;
      holdNotesUntil = Math.max(holdNotesUntil, t + 11);
      chordDeg = 0;
      phraseEnd = Infinity;
      chordsLeft = 2;
      nextChordAt = t + 13;
    } else if (kind === 'spireLight') {
      // Warm rising hearth bloom: open tonic-fifth harmonic glow
      note('bell', t + 0.15, k.tonic, 0.62, near, -0.2);
      note('bell', t + 0.5, k.tonic + 7, 0.55, far, 0.25);
      note('glass', t + 0.9, k.tonic + 12, 0.48, far, 0);
      if (!tune) {
        padVoice(t + 0.2, k.tonic - 12, 0.03, 1.4, 2.5, 4.5, padIn, waves.warm, 5);
        padVoice(t + 0.35, k.tonic - 5, 0.025, 1.6, 2.5, 4.5, padIn, waves.warm, 5);
      }
      brightBoost = Math.max(brightBoost, 0.65);
    } else if (kind === 'treeBless') {
      // Shimmering leaf-kalimba chord cascade
      const notes = [0, third, fifth, N, N + 1, N + fifth];
      notes.forEach((d, j) => {
        note(j < 4 ? 'kalimba' : 'glass', t + j * 0.14, midiOf(k, d), 0.62 - j * 0.04, j < 3 ? near : far, (j / 5) * 1.1 - 0.55);
      });
      brightBoost = Math.max(brightBoost, 0.6);
    } else if (kind === 'whaleDuet') {
      // Luminous open fifth-and-ninth glass answer above the whale's modal reply
      note('glass', t + 0.5, k.tonic + 7, 0.52, far, -0.35);
      note('glass', t + 1.4, k.tonic + 14, 0.48, far, 0.35);
      note('harp', t + 2.2, k.tonic + 12, 0.55, far, 0);
      if (!tune) {
        padVoice(t + 0.4, k.tonic - 12, 0.032, 2.2, 4, 6, padIn, waves.airy, 6);
        padVoice(t + 0.7, k.tonic - 5, 0.026, 2.4, 4, 6, padIn, waves.airy, 6);
      }
    } else if (kind === 'convergence') {
      // 14-second transcendent Act III harmonic resolution across four octaves
      fadePads(now, 2.4);
      inhale(t, 2.2, 0.11);
      const radKey = makeKey(k.tonic, 'lydian');
      const rN = radKey.N;
      const chord = [
        midiOf(radKey, 0) - 24, midiOf(radKey, 0) - 12, midiOf(radKey, 4) - 12,
        midiOf(radKey, 7) - 12, midiOf(radKey, 9) - 12, midiOf(radKey, 11) - 12,
        midiOf(radKey, rN), midiOf(radKey, rN + 4),
      ];
      const padBase = tune ? 1.15 : 0.5;
      chord.forEach((m, j) => {
        padVoice(t + padBase + j * 0.22, m, j === 0 ? 0.042 : 0.032, 2.8, 5.2, 5.6, padIn, waves.warm, 4 + rng() * 4);
      });
      for (const m of [midiOf(radKey, 2 * rN), midiOf(radKey, 2 * rN + 2), midiOf(radKey, 2 * rN + 4)]) {
        padVoice(t + 2.2, m, 0.02, 3.4, 4.5, 5.8, shimmerIn, waves.airy, 7);
      }
      // Full Fernweh motif rising in piano & bell, echoed in shimmering glass
      motif(t + 3.0, radKey, radKey.tonic, 'piano', 0.85, near, 0.82);
      motif(t + 3.08, radKey, radKey.tonic + 12, 'bell', 0.52, far, 0.82);
      // Radiant upper resolution cadence at 8.5..12.5s
      const cadence = [[8.4, 0], [9.1, 4], [9.8, 7], [10.6, 14], [11.5, 12]];
      cadence.forEach(([dtNote, semi], j) => {
        note(j % 2 ? 'glass' : 'harp', t + dtNote, snap(radKey, semi) + 12, 0.58 - j * 0.04, far, (j - 2) * 0.28);
      });
      boost = 1;
      brightBoost = 1;
      holdNotesUntil = t + 14;
      chordDeg = 0;
      phraseEnd = Infinity;
      chordsLeft = 2;
      nextChordAt = t + 15.5;
      nextGestureAt = t + 14.5;
    } else if (kind === 'meteor') {
      inhale(t, 1.2, 0.07);
      for (let j = 0; j < 7; j++) {
        note('glass', t + 0.6 + j * 0.11, midiOf(k, 2 * N + 2 - j), 0.3 - j * 0.02, far, 0.8 - j * 0.25);
      }
    } else if (kind === 'up') {
      for (let j = 0; j < 4; j++) note('glass', t + 0.3 + j * 0.16, midiOf(k, N + j * third), 0.35, far, -0.4 + j * 0.27);
    } else if (kind === 'down') {
      for (let j = 0; j < 3; j++) note('kalimba', t + 0.2 + j * 0.22, midiOf(k, N + fifth - j * third), 0.45, near, 0.3 - j * 0.3);
    } else if (kind === 'wake') {
      // relief: a warm chord, slowly
      if (!tune) {
        for (const m of [midiOf(k, 0) - 12, midiOf(k, fifth) - 12, midiOf(k, N + third) - 12, midiOf(k, N + 1) - 12]) {
          padVoice(t + 1 + rng() * 0.8, m, 0.03, 3, 3, 7, padIn, waves.warm, 5);
        }
      }
      note('piano', t + 3.2, midiOf(k, N + third), 0.45, near, 0.1);
      note('piano', t + 4.0, midiOf(k, N + 1), 0.4, near, -0.1);
      holdNotesUntil = Math.max(holdNotesUntil, t + 9);
      phraseEnd = 0;
      nextChordAt = Math.max(nextChordAt, t + 14);
    }
  }
  function num0(v) { return typeof v === 'number' && Number.isFinite(v) ? v : 0; }

  // Told every tick what the recordings are doing.
  function setSong(t, hold, now, hasPulse = false) {
    if (hold && !holding) fadePads(now, 5);
    holding = hold;
    songHasPulse = Boolean(hasPulse);
    if (t !== tune) {
      tune = t;
      key = keyFor(biome, phaseName);
    }
  }

  // ------------------------------------------------------------ tick
  const LOOKAHEAD = 0.4;

  function update(S, dt, now, paused) {
    title = S.title;
    if (S.biome !== biome) pendingBiome = S.biome;

    // Track aquatic depth transitions & Act / Convergence harmonic color
    const nextAquatic = Boolean(S.submerged) || S.form === 'dolphin';
    const depth = nextAquatic ? Math.max(0, Number.isFinite(S.depth) ? S.depth : -S.height) : 0;
    const nextBand = depth >= 185 ? 2 : depth >= 55 ? 1 : 0;
    const nextZone = typeof S.seaZone === 'string' ? S.seaZone : '';
    const nextAct = clamp(Math.round(S.act || 1), 1, 3);
    const nextConv = clamp01(S.converged || 0);
    const aquaticChanged = nextAquatic !== aquatic;
    const bandChanged = nextAquatic && (nextBand !== depthBand || nextZone !== seaZoneName);
    const convChanged = Math.abs(nextConv - convergedAmt) > 0.25;
    aquatic = nextAquatic;
    depthBand = nextBand;
    seaZoneName = nextZone;
    actLevel = nextAct;
    convergedAmt = nextConv;
    if (aquaticChanged || bandChanged || convChanged) {
      key = keyFor(biome, phaseName);
      if (aquaticChanged) {
        fadePads(now, 3.0);
        phraseEnd = 0;
        nextChordAt = Math.min(nextChordAt, now + 1.6);
        nextGestureAt = Math.min(nextGestureAt, now + 2.4);
      }
    }

    const alt = smoothstep(150, 3000, S.height);
    const spd = smoothstep(45, 140, S.speed);
    const above = smoothstep(900, 2200, S.height) * (1 - S.cloud);
    boost = Math.max(0, boost - dt / 22);
    brightBoost = Math.max(0, brightBoost - dt / 12);
    flowV += ((title ? 0 : clamp01(S.flow || 0)) - flowV) * (1 - Math.exp(-dt / 1.8));
    const target = title ? 0.45 : aquatic
      ? clamp01(0.32 + 0.35 * (1 - smoothstep(30, 260, depth)) + 0.35 * boost + 0.35 * flowV)
      : clamp01(0.15 + 0.4 * alt + 0.25 * spd + 0.3 * above + 0.35 * boost + 0.4 * flowV + 0.06 * (actLevel - 1) + 0.12 * convergedAmt);
    // The held chord of the tailwind (and underwater slipstream): tonic, fifth and ninth of key.
    c.lift.set(0.03 * flowV * flowV * (1 - clamp01(S.musicDuck || 0)), now, 0.9);
    const root = key.tonic + (key.tonic < 58 ? 24 : 12);
    c.liftF.forEach((f, i) => f.set(mtof(root + [0, 7, 14][i]), now, 1.4));
    swellV += (target - swellV) * (1 - Math.exp(-dt / 3.5));
    const shimmerTarget = title ? 0.2 : aquatic
      ? (depthBand === 0 ? 0.22 : 0.08) + 0.2 * convergedAmt
      : clamp01(above + (actLevel === 3 ? 0.14 : actLevel === 2 ? 0.05 : 0) + 0.24 * convergedAmt);
    shimmerAmt += (shimmerTarget - shimmerAmt) * (1 - Math.exp(-dt / 4));

    if (S.cloud > 0.45) lastDense = now;
    if (!title && !aquatic && S.cloud < 0.08 && now - lastDense < 3 && S.height > 500 && now - lastEmerge > 40) emerge(now);

    const pNow = phaseOf(S);
    const P = PHASE[pNow];
    const duck = clamp01(S.musicDuck || 0);
    const lvl = (title ? 0.95 : aquatic ? 0.92 : P.level) * (0.72 + 0.4 * swellV) * (1 - duck);
    c.dry.set(lvl * (aquatic ? 0.68 : 0.75), now, 0.5);
    c.wet.set(lvl * (aquatic ? 0.92 + 0.18 * smoothstep(20, 220, depth) : 0.72 + 0.3 * S.cloud + 0.08 * convergedAmt), now, 0.5);
    // Living Ocean applies its own musical depth-reactive tone curve (bypassing harsh 650 Hz waterLp).
    const toneFreq = aquatic
      ? lerp(5200, 1650, smoothstep(10, 260, depth))
      : lerp(18000, 2600, S.cloud);
    c.tone.set(toneFreq, now, 0.45);
    const bright = (pNow === 'night' ? lerp(0.7, 0.92, convergedAmt) : pNow === 'dusk' ? lerp(0.85, 0.96, convergedAmt) : 1) * (1 + 0.08 * (actLevel - 1) + 0.14 * convergedAmt);
    const padCutoff = aquatic
      ? lerp(1650, 440, smoothstep(12, 260, depth)) + 450 * brightBoost + 400 * flowV
      : (650 + 1700 * swellV + 1500 * brightBoost + 1100 * flowV) * bright;
    c.pad.set(padCutoff, now, 0.6);
    c.shimmer.set(clamp01(shimmerAmt * 1.2 + 0.5 * boost + 0.45 * flowV), now, 0.8);

    // Tactile horseback gallop & fjord rhythmic pulse (never fires during post-song quiet rest)
    const restQuiet = holding && !tune;
    if (!paused && !title && !aquatic && !restQuiet && duck < 0.7) {
      const horse = S.form === 'human';
      const gaitFast = S.gait === 'canter' || S.gait === 'gallop';
      const horseDrive = horse ? Math.max(gaitFast ? 0.55 : 0, smoothstep(6.5, 17, S.speed)) : 0;
      // Fjord recorded piece has no 'pulse' stem: lend gentle felt-kalimba energy on gallop or flowing flight!
      const fjordAir = !horse && tune && !songHasPulse && (S.biome === 'verdant' || S.biome === 'blossom')
        ? smoothstep(0.28, 0.92, Math.max(flowV, smoothstep(72, 145, S.speed))) * 0.58
        : 0;
      const pulseDrive = Math.max(horseDrive * (songHasPulse ? 0.42 : 0.95), fjordAir);
      if (pulseDrive > 0.08) {
        let slot = -1;
        let isFast = horse && (S.gait === 'gallop' || S.speed > 13.5);
        if (horse && typeof S.horsePhase === 'number' && S.horsePhase >= 0) {
          const ph = ((S.horsePhase % 1) + 1) % 1;
          const divisions = isFast ? 4 : 2;
          const curSlot = Math.floor(ph * divisions);
          if (lastHorsePhase >= 0 && curSlot !== lastBeatSlot) slot = curSlot;
          lastHorsePhase = ph;
          lastBeatSlot = curSlot;
        } else {
          lastHorsePhase = -1;
          const hz = horse ? lerp(1.8, 2.85, smoothstep(7, 22, S.speed)) : 1.65;
          const divisions = isFast ? 4 : 2;
          synthPhase = (synthPhase + dt * hz) % 1;
          const curSlot = Math.floor(synthPhase * divisions);
          if (curSlot !== lastBeatSlot) {
            slot = curSlot;
            lastBeatSlot = curSlot;
          }
        }
        if (slot >= 0) {
          const accent = slot === 0;
          const melodic = accent || slot === 2 || (!isFast && slot === 1);
          playPulseHit(now + 0.015, pulseDrive * (1 - duck), accent, melodic);
        }
      } else {
        lastHorsePhase = -1;
        lastBeatSlot = -1;
      }
    } else {
      lastHorsePhase = -1;
      lastBeatSlot = -1;
    }

    if (paused || holding) {
      // keep time anchors fresh so nothing bursts out on resume
      if (nextChordAt < now + 1) nextChordAt = now + 1;
      if (nextGestureAt < now + 1) nextGestureAt = now + 1;
      // after a recorded piece, begin a new phrase rather than finish an old one
      if (holding) { phraseEnd = 0; restNoteAt = Infinity; }
      return;
    }
    // catch-up guard (tab was hidden or frames were dropped)
    if (nextChordAt < now - 0.5) nextChordAt = now + 0.2;
    if (nextGestureAt < now - 0.5) nextGestureAt = now + 0.3;

    let guard = 0;
    while (nextChordAt < now + LOOKAHEAD && guard++ < 3) nextChord(Math.max(nextChordAt, now + 0.02), S);
    const inPhrase = phraseEnd === Infinity || now < phraseEnd - 1.5;
    if (inPhrase && nextGestureAt < now + LOOKAHEAD && now >= holdNotesUntil) {
      gesture(Math.max(nextGestureAt, now + 0.02), S);
    } else if (!inPhrase && nextGestureAt < now + LOOKAHEAD) {
      nextGestureAt = nextChordAt + 2;
    }
    if (restNoteAt < now + LOOKAHEAD) {
      // one lone distant note in the rest: space, not silence-as-absence
      const m = midiOf(key, (key.N === 7 ? 4 : 3) + key.N * (phaseName === 'night' ? 1 : 0));
      note(phaseName === 'night' ? 'glass' : 'bell', Math.max(restNoteAt, now + 0.02), m, 0.35, far, rng() * 1.2 - 0.6);
      restNoteAt = Infinity;
    }
  }

  return {
    update, discover, region, gateMidi, emerge, ornament, setSong,
    keyMidi: (i) => midiOf(key, Math.round(i)),
    tonic: () => key.tonic,
    nodes: persistent,
    get biome() { return biome; },
    get phase() { return phaseName; },
    get swell() { return swellV; },
  };
}

