// The recorded pieces: one belongs to each kind of land. When you have been there a while
// it comes in out of the wind, plays through once, and leaves a long stretch of wind,
// wildlife and the generated score before it is heard again. It never loops.
//
// Each piece is up to three layers that breathe with you: the bed is always there, the
// lead comes forward as you climb or settle, and the pulse arrives when you run.
// Layers are cut into 30 s files (tools/music.mjs), so only what is being heard and what
// comes next is ever decoded.

import { Ctl, clamp01, lerp, smoothstep } from './util.js';

// What each piece is tuned to, measured from its stems. While it plays, the notes the game
// makes over it (rings, discoveries, the song you sing) take this key.
export const PIECES = {
  fjord: { title: 'First Light Horizon', tonic: 62, mode: 'ionian' },
  steppe: { title: 'Wide Steppe Gallop', tonic: 60, mode: 'mixolydian' },
  green: { title: 'Green Patient', tonic: 65, mode: 'ionian' },
  sand: { title: 'Heat Leaving the Sand', tonic: 55, mode: 'aeolian' },
  aurora: { title: 'Aurora Below', tonic: 60, mode: 'aeolian' },
};

export const LAND_PIECE = {
  verdant: 'fjord', blossom: 'fjord', steppe: 'steppe', karst: 'green', lagoon: 'green', desert: 'sand', frost: 'aurora',
};

export const TIMING = {
  first: 7,           // wind alone before the first piece
  settle: 8,          // a new land must hold this long before the music follows
  least: 45,          // and the piece being heard gets at least this long
  tail: 30,           // with less than this left, let it finish
  leave: 10,          // fading out on the way to another land
  breath: 4,          // air between the two
  rest: [70, 130],    // after a piece ends (longer by night)
  after: 14,          // quiet before the generated score takes up again
  recall: 300,        // come back within this and it takes up where it was
  whaleNear: 1800,    // the old singer this close calls for its own piece
  whaleAgain: 480,
  retry: 120,         // after a part fails to load
  tries: 3,           // failures in a row before giving up on the recordings
  hushed: 0.3,        // no piece begins while the world holds the music down this far
};

const LEVEL = 0.53;   // about 3 LU over the wind and the generated score, by offline measurement
const AHEAD = 15;     // decode a part this long before it is needed
const DEFAULT_BASE = new URL('../../assets/music/', import.meta.url).href;

export function createSongs(ctx, out, rng, options = {}) {
  const only = PIECES[options.only] ? options.only : null;
  const base = options.base || DEFAULT_BASE;
  const nodes = [];
  const keep = (n) => (nodes.push(n), n);
  const G = (v) => { const g = keep(ctx.createGain()); g.gain.value = v; return g; };

  // bus -> bow (stands aside for discoveries) -> low trim -> tone -> dry / reverb
  const bus = G(1);
  const bow = G(1);
  const rumble = keep(ctx.createBiquadFilter());
  rumble.type = 'highpass';
  rumble.frequency.value = 38;
  rumble.Q.value = 0.6;
  const shelf = keep(ctx.createBiquadFilter());
  shelf.type = 'lowshelf';
  shelf.frequency.value = 140;
  shelf.gain.value = -2.5;       // leave the bottom to the wind
  const tone = keep(ctx.createBiquadFilter());
  tone.type = 'lowpass';
  tone.frequency.value = 18000;
  tone.Q.value = 0.4;
  const dry = G(LEVEL);
  const wet = G(0.08);
  bus.connect(bow).connect(rumble).connect(shelf).connect(tone);
  tone.connect(dry).connect(out.dry);
  tone.connect(wet).connect(out.wet);

  const c = {
    bow: new Ctl(bow.gain, 1),
    dry: new Ctl(dry.gain, LEVEL),
    wet: new Ctl(wet.gain, 0.08),
    tone: new Ctl(tone.frequency, 18000),
  };

  let manifest = null;
  let off = typeof fetch !== 'function';
  let cur = null;
  let restUntil = null;
  let quietUntil = 0;
  let failures = 0;
  let wanted = null;
  let wantedSince = 0;
  let whaleUntil = 0;
  let whaleHeard = -1e9;
  let bowUntil = 0;
  let aquaticMode = false;
  const resume = Object.create(null);
  const pending = new Set();
  const live = new Set();

  function wait(promise) {
    pending.add(promise);
    promise.finally(() => pending.delete(promise));
  }

  if (!off) {
    wait(fetch(`${base}manifest.json`)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((m) => { manifest = m; })
      .catch(() => { off = true; }));   // no recordings: the generated score carries on alone
  }

  function load(inst, i) {
    wait(Promise.all(inst.layers.map((layer) => fetch(`${base}${inst.id}/${layer}-${i}.ogg`)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
      .then((data) => ctx.decodeAudioData(data))))
      .then((buffers) => { inst.ready.set(i, buffers); failures = 0; })
      .catch(() => { inst.failed = true; }));
  }

  function begin(id, now) {
    const meta = manifest.pieces[id];
    if (!meta) return;
    const back = resume[id];
    let from = 0;
    if (!only && back && now - back.at < TIMING.recall) {
      const i = Math.floor(back.position / manifest.chunk);
      if (meta.seconds - i * manifest.chunk > TIMING.tail * 1.5) from = i;
    }
    delete resume[id];
    const fade = ctx.createGain();
    fade.gain.value = 0;
    fade.connect(bus);
    const layerGain = {};
    const layerCtl = {};
    for (const layer of meta.layers) {
      layerGain[layer] = ctx.createGain();
      layerCtl[layer] = new Ctl(layerGain[layer].gain, layer === 'pulse' ? 0.35 : 0.9);
      layerGain[layer].connect(fade);
    }
    cur = {
      id, meta, layers: meta.layers, from, nextLoad: from, nextPlay: from, ready: new Map(), failed: false,
      startAt: null, began: 0, leaving: false, goneAt: Infinity, fade, layerGain, layerCtl, sources: new Set(),
    };
  }

  function drop(inst) {
    for (const s of inst.sources) {
      try { s.stop(); } catch { /* never started */ }
      s.disconnect();
      live.delete(s);
    }
    inst.sources.clear();
    inst.fade.disconnect();
    for (const g of Object.values(inst.layerGain)) g.disconnect();
    inst.ready.clear();
    if (cur === inst) cur = null;
  }

  function leave(now, seconds, remember = true) {
    if (!cur) return;
    if (cur.startAt === null) { drop(cur); return; }
    if (cur.leaving) {
      if (now + seconds < cur.goneAt) {
        cur.goneAt = now + seconds;
        cur.fade.gain.setTargetAtTime(0, now, seconds / 4.5);
      }
      return;
    }
    cur.leaving = true;
    cur.goneAt = now + seconds;
    cur.fade.gain.setTargetAtTime(0, now, seconds / 4.5);
    if (remember) resume[cur.id] = { position: now - cur.startAt, at: now };
  }

  // Schedule one 30 s part on every layer at once, crossfading into its neighbours.
  function play(inst, i, now) {
    const { chunk, overlap } = manifest;
    const t = inst.startAt + i * chunk;
    const at = Math.max(t, now + 0.02);
    const buffers = inst.ready.get(i);
    inst.layers.forEach((layer, k) => {
      const buffer = buffers[k];
      const offset = at - t;
      if (offset >= buffer.duration) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const g = ctx.createGain();
      // Two straight ramps over identical sound add back to exactly one. A part that is
      // late (the frame loop stood still) is eased in rather than snapped on.
      let full = at;
      if (i > inst.from) {
        full = offset > overlap ? at + 3 : Math.max(t + overlap, at + 0.02);
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(1, full);
      }
      if (i < inst.meta.chunks - 1) {
        const out = Math.max(t + chunk, full + 0.01);
        g.gain.setValueAtTime(1, out);
        g.gain.linearRampToValueAtTime(0, Math.max(t + chunk + overlap, out + 0.02));
      }
      source.connect(g).connect(inst.layerGain[layer]);
      source.onended = () => { source.disconnect(); g.disconnect(); inst.sources.delete(source); live.delete(source); };
      source.start(at, offset);
      inst.sources.add(source);
      live.add(source);
    });
    inst.ready.delete(i);
  }

  function pump(inst, now) {
    const { chunk } = manifest;
    if (inst.failed) {
      drop(inst);
      restUntil = now + TIMING.retry;
      // a browser that cannot decode these, or files that are gone, will not improve
      if (++failures >= TIMING.tries) off = true;
      return;
    }
    while (inst.nextLoad < inst.meta.chunks
      && (inst.startAt === null ? inst.nextLoad === inst.from : inst.startAt + inst.nextLoad * chunk < now + AHEAD)) {
      load(inst, inst.nextLoad++);
    }
    if (inst.startAt === null) {
      if (!inst.ready.has(inst.from)) return;
      inst.startAt = now + 0.15 - inst.from * chunk;
      inst.began = now;
      // From the top a piece has its own opening; taken up midway it has to be eased in.
      inst.fade.gain.setValueAtTime(0, now);
      inst.fade.gain.linearRampToValueAtTime(1, now + (inst.from ? 7 : 2.5));
    }
    while (inst.nextPlay < inst.meta.chunks && inst.ready.has(inst.nextPlay) && inst.startAt + inst.nextPlay * chunk < now + 8) {
      play(inst, inst.nextPlay++, now);
    }
  }

  function choose(S, now) {
    if (only) return only;
    if (now < whaleUntil) return 'aurora';
    return LAND_PIECE[S.biome] || 'fjord';
  }

  // How the layers sit, given how you are moving and where.
  function breathe(S, now) {
    const night = 1 - smoothstep(-0.2, -0.05, S.sunElevation);
    const horse = S.form === 'human';
    const flow = clamp01(S.flow || 0);
    const alt = smoothstep(150, 2200, S.height);
    const conv = clamp01(S.converged || 0);
    const act = Math.max(1, Math.min(3, S.act || 1));
    const drive = horse ? smoothstep(2, 16, S.speed) : Math.max(smoothstep(50, 130, S.speed), flow);
    const mix = {
      bed: 1,
      lead: (horse ? 0.95 : 0.82 + 0.25 * Math.max(flow, alt) + 0.04 * (act - 1)) * (1 - 0.15 * night * (1 - 0.5 * conv)),
      pulse: (horse ? 0.08 + 1.02 * drive : 0.35 + 0.65 * drive) * (1 - 0.35 * night * (1 - 0.4 * conv)),
    };
    // Percussion gathers quickly and falls away slowly.
    for (const [layer, ctl] of Object.entries(cur.layerCtl)) ctl.set(mix[layer], now, mix[layer] > ctl.v ? 0.9 : 2.6);
    const open = lerp(18000, lerp(8500, 13500, conv), night);
    const baseTone = lerp(lerp(open, 2400, S.cloud), 4200, clamp01(S.storm || 0) * 0.7);
    c.tone.set(aquaticMode ? Math.min(baseTone, 1400) : baseTone, now, 0.6);
    // The hall is hushed along with the piece, or it would go on being heard through it.
    c.wet.set((0.08 + 0.3 * S.cloud + 0.1 * alt + 0.06 * conv) * (1 - clamp01(S.musicDuck || 0)), now, 0.5);
  }

  function update(S, now, paused) {
    if (off || !manifest) return;
    if (restUntil === null) {
      restUntil = now + (only ? 0.2 : TIMING.first);
      // Only wind and wildlife until the first piece: no generated pad to cut across it.
      quietUntil = restUntil + 1;
    }

    const aquatic = !only && (Boolean(S.submerged) || S.form === 'dolphin');
    aquaticMode = aquatic;

    c.dry.set(LEVEL * (1 - clamp01(S.musicDuck || 0)), now, 0.5);
    const bowed = aquatic ? 0.35 : (now < bowUntil ? 0.55 : 1);
    c.bow.set(bowed, now, aquatic || now < bowUntil ? 0.35 : 1.8);

    // Living Ocean: fade terrestrial Suno out briskly (1.2 s) and hold score pads until Suno drops.
    if (aquatic) {
      if (cur) {
        if (!cur.leaving || cur.goneAt > now + 1.2) {
          leave(now, 1.2, true);
          restUntil = Math.max(restUntil, now + 6);
        }
        if (cur && cur.leaving && now >= cur.goneAt) { drop(cur); return; }
        if (cur) pump(cur, now);
        if (cur) breathe(S, now);
      }
      return;
    }

    const next = choose(S, now);
    if (next !== wanted) { wanted = next; wantedSince = now; }

    if (!cur) {
      if (!paused && !S.title && now >= restUntil && (S.musicDuck || 0) < TIMING.hushed) begin(wanted, now);
      if (!cur) return;
    }

    if (cur.leaving && now >= cur.goneAt) { drop(cur); return; }
    const elapsed = cur.startAt === null ? 0 : now - cur.startAt;
    if (cur.startAt !== null && elapsed >= cur.meta.seconds) {
      const night = 1 - smoothstep(-0.2, -0.05, S.sunElevation);
      drop(cur);
      restUntil = now + (only ? 6 : lerp(TIMING.rest[0], TIMING.rest[1], rng()) * (1 + 0.3 * night));
      quietUntil = now + TIMING.after;
      return;
    }
    if (!cur.leaving && cur.id !== wanted) {
      if (cur.startAt === null) { drop(cur); return; }
      const called = now < whaleUntil && wanted === 'aurora';
      if (called || (now - wantedSince >= TIMING.settle && now - cur.began >= TIMING.least && cur.meta.seconds - elapsed > TIMING.tail)) {
        leave(now, TIMING.leave);
        restUntil = now + TIMING.leave + TIMING.breath;
        quietUntil = restUntil + 2;
      }
    }
    if (cur.leaving) { pump(cur, now); return; }
    pump(cur, now);
    if (cur) breathe(S, now);
  }

  return {
    update,
    // The key to play in, or null when the generated score is free to choose its own.
    tune() {
      if (!cur || cur.startAt === null) return null;
      return PIECES[cur.id];
    },
    // True while the generated pads and phrases should hold their tongue.
    // Remains true until a fading recorded piece finishes dropping, preventing bi-tonal overlap.
    holding(now) {
      if (cur !== null && cur.startAt !== null) return true;
      if (aquaticMode) return false;
      return now < quietUntil;
    },
    // Whether the active recorded piece carries its own rhythmic pulse stem (fjord has none).
    hasPulse() {
      return Boolean(!aquaticMode && cur && cur.startAt !== null && !cur.leaving && cur.layers.includes('pulse'));
    },
    bow(now, seconds) { bowUntil = Math.max(bowUntil, now + seconds); },
    // Brisk fade-out (e.g. Convergence) so static resolution pads never clash bi-tonally with Suno.
    fadeOut(now, seconds = 1.2, rest = 18) {
      leave(now, seconds, true);
      restUntil = Math.max(restUntil ?? now, now + rest);
      bowUntil = Math.max(bowUntil, now + seconds);
    },
    whale(distance, now) {
      if (distance > TIMING.whaleNear) return;
      if (now >= whaleUntil && now - whaleHeard < TIMING.whaleAgain) return;
      if (now >= whaleUntil) {
        whaleHeard = now;
        restUntil = Math.min(restUntil ?? now, now + 2);
      }
      whaleUntil = now + 60;
    },
    // Taken and set down somewhere else: nothing carries over.
    wake(now) {
      for (const id of Object.keys(resume)) delete resume[id];
      leave(now, 2, false);
      whaleUntil = 0;
      restUntil = now + 12;
      quietUntil = Math.max(quietUntil, now + 3);
    },
    // Resolves when nothing is still being fetched or decoded (for offline rendering).
    settled: () => Promise.all([...pending]),
    debug(now) {
      return {
        off,
        piece: cur && cur.id,
        position: cur && cur.startAt !== null ? now - cur.startAt : null,
        leaving: !!cur?.leaving,
        layers: cur ? Object.fromEntries(Object.entries(cur.layerCtl).map(([k, v]) => [k, +v.v.toFixed(3)])) : null,
        sources: live.size,
      };
    },
    dispose() {
      if (cur) drop(cur);
      off = true;
    },
    nodes,
  };
}
