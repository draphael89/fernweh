// Fernweh audio engine: public entry point.
//
//   const audio = createAudio();          // or createAudio({ context, seed })
//   await audio.start();                  // from a user gesture
//   audio.update(state, dt);              // every frame
//   audio.event('discover', { kind: 'arch', name: 'The Old Gate' });
//
// Everything is synthesized with WebAudio. The graph is built on start();
// update() and event() are no-ops before that. All timing runs off
// AudioContext.currentTime, so an OfflineAudioContext can drive it too.

import {
  Ctl, Voices, clamp, clamp01, num, makeRng,
  makeNoiseBuffer, makeCrackleBuffer, makeImpulse, makeCricketBuffer, softClipCurve,
} from './util.js';
import { createWind, createSurface } from './wind.js';
import { createAmbience } from './ambience.js';
import { createScore, BIOMES } from './score.js';
import { createSfx } from './sfx.js';

const TICK = 1 / 33; // control-rate updates, seconds

export function createAudio(options = {}) {
  const injected = options && options.context ? options.context : null;
  const seed = options && Number.isFinite(options.seed) ? options.seed : (Math.random() * 2 ** 32) >>> 0;
  const rng = makeRng(seed);

  let ctx = null;
  let own = false;
  let graph = null;
  let startPromise = null;
  let disposed = false;
  let muted = false;
  let paused = false;
  let hiddenPause = false;
  let suspendTimer = null;
  let lastTick = -1;

  // Sanitised copy of the latest state (no per-frame allocation).
  const S = {
    speed: 30, dive: 0, flapping: 0, agl: 200, height: 400, overWater: false,
    skim: 0, cloud: 0, rain: 0, bank: 0, timeOfDay: 9, sunElevation: 0.5,
    biome: 'verdant', title: false,
  };

  function readState(s) {
    if (!s || typeof s !== 'object') return;
    S.speed = clamp(num(s.speed, S.speed), 0, 400);
    S.dive = clamp01(num(s.dive, S.dive));
    S.flapping = clamp01(num(s.flapping, S.flapping));
    S.agl = clamp(num(s.agl, S.agl), 0, 20000);
    S.height = clamp(num(s.height, S.height), -100, 20000);
    S.overWater = !!s.overWater;
    S.skim = clamp01(num(s.skim, S.skim));
    S.cloud = clamp01(num(s.cloud, S.cloud));
    S.rain = clamp01(num(s.rain, S.rain));
    S.bank = clamp(num(s.bank, S.bank), -3.2, 3.2);
    const tod = num(s.timeOfDay, S.timeOfDay);
    S.timeOfDay = ((tod % 24) + 24) % 24;
    S.sunElevation = clamp(num(s.sunElevation, S.sunElevation), -1.6, 1.6);
    if (typeof s.biome === 'string' && BIOMES[s.biome]) S.biome = s.biome;
    S.title = !!s.title;
  }

  function build() {
    const persistent = [];
    const keep = (n) => (persistent.push(n), n);
    const G = (v) => { const g = keep(ctx.createGain()); g.gain.value = v; return g; };

    const noise = {
      white: makeNoiseBuffer(ctx, rng, 6, 'white'),
      pink: makeNoiseBuffer(ctx, rng, 7, 'pink'),
      brown: makeNoiseBuffer(ctx, rng, 6.5, 'brown'),
      crackle: makeCrackleBuffer(ctx, rng, 3.3),
      crickets: makeCricketBuffer(ctx, rng, 5.3),
    };

    // ---- master chain: pre -> pause -> mute -> fade -> comp -> trim -> softclip
    const pre = G(1);
    const pauseLp = keep(ctx.createBiquadFilter());
    pauseLp.type = 'lowpass';
    pauseLp.frequency.value = 20000;
    pauseLp.Q.value = 0.5;
    const pauseG = G(1);
    const mix = G(1);
    const ui = G(0.8);
    const muteG = G(muted ? 0 : 1);
    const fadeG = G(0);
    const comp = keep(ctx.createDynamicsCompressor());
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 2.5;
    comp.attack.value = 0.008;
    comp.release.value = 0.3;
    const trim = G(0.7);
    const clip = keep(ctx.createWaveShaper());
    clip.curve = softClipCurve();
    clip.oversample = 'none';
    pre.connect(pauseLp).connect(pauseG).connect(mix);
    ui.connect(mix);
    mix.connect(muteG).connect(fadeG).connect(comp).connect(trim).connect(clip).connect(ctx.destination);

    // ---- reverb
    const reverbIn = G(1);
    const preDelay = keep(ctx.createDelay(0.2));
    preDelay.delayTime.value = 0.035;
    const conv = keep(ctx.createConvolver());
    conv.buffer = makeImpulse(ctx, rng, 4.6);
    const revOut = G(0.9);
    reverbIn.connect(preDelay).connect(conv).connect(revOut).connect(pre);

    function send(dry, wet) {
      const b = G(1);
      b.connect(G(dry)).connect(pre);
      b.connect(G(wet)).connect(reverbIn);
      return b;
    }
    const world = send(1, 0.1);
    const worldFar = send(0.45, 0.6);
    const sfxNear = send(1, 0.16);
    const sfxFar = send(0.3, 0.8);
    const whaleBus = send(0.14, 1.1);
    const musicDry = G(1);
    const musicWet = G(1);
    musicDry.connect(pre);
    musicWet.connect(reverbIn);

    // Test-only stem solo: { solo: 'env' | 'music' | 'sfx' }.
    const solo = options && options.solo;
    if (solo) {
      const groups = { env: [world, worldFar], music: [musicDry, musicWet], sfx: [sfxNear, sfxFar, whaleBus, ui] };
      for (const [name, nodes] of Object.entries(groups)) {
        if (name !== solo) for (const n of nodes) n.gain.value = 0;
      }
    }

    const voices = new Voices();
    const wind = createWind(ctx, world, noise, rng);
    const surface = createSurface(ctx, world, noise, rng);
    const ambience = createAmbience(ctx, worldFar, noise, rng, voices);
    const score = createScore(ctx, { dry: musicDry, wet: musicWet }, rng, voices, noise);
    const sfx = createSfx(ctx, { near: sfxNear, far: sfxFar, whale: whaleBus, ui }, noise, rng, voices);

    const now = ctx.currentTime;
    fadeG.gain.setValueAtTime(0, now);
    fadeG.gain.linearRampToValueAtTime(1, now + 2.5);

    graph = {
      persistent: persistent.concat(wind.nodes, surface.nodes, ambience.nodes, score.nodes),
      voices, wind, surface, ambience, score, sfx,
      mute: new Ctl(muteG.gain, muted ? 0 : 1),
      pause: new Ctl(pauseG.gain, 1),
      pauseLp: new Ctl(pauseLp.frequency, 20000),
      comp,
    };
    lastTick = now;
  }

  function start() {
    if (disposed) return Promise.resolve();
    if (!startPromise) {
      try {
        if (injected) {
          ctx = injected;
        } else {
          const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
          if (!AC) return (startPromise = Promise.resolve());
          ctx = new AC({ latencyHint: 'interactive' });
          own = true;
        }
        build();
      } catch (err) {
        console.warn('[audio] could not start', err);
        graph = null;
        return (startPromise = Promise.resolve());
      }
      startPromise = (own && ctx.state !== 'running' && !paused)
        ? ctx.resume().catch(() => {})
        : Promise.resolve();
      return startPromise;
    }
    // second call: just make sure our own context is running
    if (own && ctx && ctx.state === 'suspended' && !hiddenPause) {
      return startPromise.then(() => ctx.resume()).catch(() => {});
    }
    return startPromise;
  }

  function update(state, dt) {
    readState(state);
    if (!graph || disposed) return;
    const now = ctx.currentTime;
    if (now < lastTick) lastTick = now;
    const step = now - lastTick;
    if (step < TICK) return;
    const tdt = clamp(step, 0, 0.1);
    void dt; // audio time is the clock; dt is accepted for the interface
    lastTick = now;
    try {
      graph.voices.prune(now);
      graph.wind.update(S, tdt, now);
      graph.surface.update(S, tdt, now);
      graph.ambience.update(S, tdt, now, paused);
      graph.score.update(S, tdt, now, paused);
    } catch (err) {
      // never let audio take the frame loop down
      if (!update.warned) { console.warn('[audio] update failed', err); update.warned = true; }
    }
  }

  function event(name, data) {
    if (!graph || disposed) return;
    const d = data && typeof data === 'object' ? data : {};
    const now = ctx.currentTime;
    if (paused && name !== 'shutter') return;
    try {
      switch (name) {
        case 'flap':
          graph.sfx.flap(clamp01(num(d.strength, 0.6)), now);
          break;
        case 'discover':
          graph.wind.duckFor(now, 0.6, 7);
          graph.score.discover(typeof d.kind === 'string' ? d.kind : 'arch', now, S);
          break;
        case 'region':
          if (typeof d.biome === 'string' && BIOMES[d.biome]) S.biome = d.biome;
          graph.score.region(S.biome, now, S);
          break;
        case 'gate': {
          const index = clamp(num(d.index, 0), 0, 1000);
          graph.sfx.gate(index, graph.score.gateMidi(index), now);
          break;
        }
        case 'splash':
          graph.sfx.splash(clamp01(num(d.strength, 0.6)), now);
          break;
        case 'thud':
          graph.sfx.thud(clamp01(num(d.strength, 0.5)), now);
          break;
        case 'roll':
          graph.sfx.roll(now);
          break;
        case 'whale':
          graph.sfx.whale(Math.max(0, num(d.distance, 1500)), now);
          break;
        case 'shutter':
          graph.sfx.shutter(now);
          break;
        default:
          break;
      }
    } catch (err) {
      if (!event.warned) { console.warn('[audio] event failed', name, err); event.warned = true; }
    }
  }

  function setMuted(m) {
    muted = !!m;
    if (!graph) return;
    graph.mute.fade(muted ? 0 : 1, ctx.currentTime, 0.06);
  }

  function setPaused(p) {
    p = !!p;
    if (p === paused) return;
    paused = p;
    if (!graph) return;
    const now = ctx.currentTime;
    if (suspendTimer) { clearTimeout(suspendTimer); suspendTimer = null; }
    if (paused) {
      const hidden = typeof document !== 'undefined' && document.hidden;
      hiddenPause = !!hidden;
      if (hidden) {
        graph.pause.fade(0, now, 0.2);
        if (own) {
          suspendTimer = setTimeout(() => {
            suspendTimer = null;
            if (paused && ctx.state === 'running') ctx.suspend().catch(() => {});
          }, 350);
        }
      } else {
        // photo mode: the world holds its breath, softly
        graph.pause.fade(0.3, now, 0.45);
        graph.pauseLp.fade(1100, now, 0.45);
      }
    } else {
      hiddenPause = false;
      const resume = () => {
        const t = ctx.currentTime;
        graph.pause.fade(1, t, 0.6);
        graph.pauseLp.fade(20000, t, 0.6);
      };
      if (own && ctx.state === 'suspended') ctx.resume().then(resume, resume);
      else resume();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (suspendTimer) { clearTimeout(suspendTimer); suspendTimer = null; }
    if (graph) {
      graph.voices.clear();
      for (const n of graph.persistent) {
        try { if (n.stop) n.stop(); } catch (e) { /* ignore */ }
        try { n.disconnect(); } catch (e) { /* ignore */ }
      }
      graph = null;
    }
    if (own && ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
    ctx = null;
  }

  return {
    start,
    update,
    event,
    setMuted,
    isMuted: () => muted,
    setPaused,
    dispose,
    // Debug / test read-out (not part of the game interface).
    _debug() {
      if (!graph) return { started: false };
      return {
        started: true,
        time: ctx.currentTime,
        contextState: ctx.state,
        voices: graph.voices.list.length,
        transientNodes: graph.voices.nodes,
        persistentNodes: graph.persistent.length,
        categories: { ...graph.voices.cats },
        phase: graph.score.phase,
        biome: graph.score.biome,
        swell: graph.score.swell,
        compReduction: graph.comp.reduction,
        seed,
      };
    },
  };
}

export default createAudio;
