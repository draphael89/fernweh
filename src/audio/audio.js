// Fernweh audio engine: public entry point.
//
//   const audio = createAudio();          // or createAudio({ context, seed })
//   await audio.start();                  // from a user gesture
//   audio.update(state, dt);              // every frame
//   audio.event('discover', { kind: 'arch', name: 'The Old Gate' });
//
// Sound is synthesized with WebAudio, apart from the recorded pieces (songs.js), which
// are fetched as they are needed. Without them everything else still plays.
// createAudio({ music: 'off' }) never fetches them; music: 'fjord' (or another piece)
// plays that one wherever you are. The graph is built on start();
// update() and event() are no-ops before that. All timing runs off
// AudioContext.currentTime, so an OfflineAudioContext can drive it too.

import {
  Ctl, Voices, clamp, clamp01, num, makeRng,
  makeNoiseBuffer, makeCrackleBuffer, makeImpulse, makeCricketBuffer, softClipCurve,
} from './util.js';
import { createWind, createSurface } from './wind.js';
import { createAmbience } from './ambience.js';
import { createScore, BIOMES } from './score.js';
import { createSongs, TIMING } from './songs.js';
import { createSfx, createPulse, scaleStep } from './sfx.js';
import { createCreatures } from './creatures.js';
import { createWeather, createFoot } from './ground.js';
import { createMystery } from './mystery.js';
import { giantSound } from './giant.js';

const FORMS = { bird: 1, human: 1, dolphin: 1 };
const SURFACES = { grass: 1, rock: 1, sand: 1, water: 1, snow: 1, forest: 1 };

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
    form: 'bird', storm: 0, fire: 0, dread: 0, hush: 0, surface: 'grass',
    gust: -1, ventDistance: 1000, ventPan: 0,
    flow: 0,
    musicDuck: 0, // internal
  };
  // The tailwind's strength: from the state if it says, otherwise from what flow last told.
  let flowTold = 0;
  let flowInState = false;
  let discoveredAt = -99;
  const pulse = createPulse();

  function readState(s) {
    if (!s || typeof s !== 'object') return;
    S.speed = clamp(num(s.speed, S.speed), 0, 400);
    S.dive = clamp01(num(s.dive, S.dive));
    S.flapping = clamp01(num(s.flapping, S.flapping));
    S.agl = clamp(num(s.agl, S.agl), 0, 20000);
    S.height = clamp(num(s.height, S.height), -20000, 20000);
    S.overWater = !!s.overWater;
    S.skim = clamp01(num(s.skim, S.skim));
    S.cloud = clamp01(num(s.cloud, S.cloud));
    S.rain = clamp01(num(s.rain, S.rain));
    S.bank = clamp(num(s.bank, S.bank), -3.2, 3.2);
    S.ventDistance = clamp(num(s.ventDistance, 1000), 0, 1000);
    S.ventPan = clamp(num(s.ventPan, 0), -1, 1);
    const tod = num(s.timeOfDay, S.timeOfDay);
    S.timeOfDay = ((tod % 24) + 24) % 24;
    S.sunElevation = clamp(num(s.sunElevation, S.sunElevation), -1.6, 1.6);
    if (typeof s.biome === 'string' && BIOMES[s.biome]) S.biome = s.biome;
    S.title = !!s.title;
    S.gust = s.gust === undefined ? -1 : clamp01(num(s.gust, 0));
    flowInState = typeof s.flow === 'number';
    if (flowInState) S.flow = clamp01(num(s.flow, 0));
    if (typeof s.form === 'string' && FORMS[s.form]) S.form = s.form;
    S.submerged = s.submerged ?? (S.form === 'dolphin');
    S.storm = clamp01(num(s.storm, S.storm));
    S.fire = clamp01(num(s.fire, S.fire));
    S.dread = clamp01(num(s.dread, S.dread));
    S.hush = clamp01(num(s.hush, S.hush));
    if (typeof s.surface === 'string' && SURFACES[s.surface]) S.surface = s.surface;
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
    // The water rolls high frequencies off the world as the listener descends.
    const waterLp = keep(ctx.createBiquadFilter());
    waterLp.type = 'lowpass';
    waterLp.Q.value = 0.45;
    pre.connect(waterLp).connect(pauseLp).connect(pauseG).connect(mix);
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

    // The world (everything but the unearthly) passes a duck stage that
    // 'caught', 'arrival' and 'answer' pull down.
    const duckDry = G(1);
    const duckWet = G(1);
    duckDry.connect(pre);
    duckWet.connect(reverbIn);
    function send(dry, wet, ducked = true) {
      const b = G(1);
      b.connect(G(dry)).connect(ducked ? duckDry : pre);
      b.connect(G(wet)).connect(ducked ? duckWet : reverbIn);
      return b;
    }
    const world = send(1, 0.1);
    const worldFar = send(0.45, 0.6);
    const sfxNear = send(1, 0.16);
    const sfxFar = send(0.3, 0.8);
    const whaleBus = send(0.14, 1.1);
    const musicDry = G(1);
    const musicWet = G(1);
    musicDry.connect(duckDry);
    musicWet.connect(duckWet);
    const lifeNear = send(1, 0.2);
    const lifeFar = send(0.35, 0.9);
    const mysNear = send(1, 0.1, false);
    const mysFar = send(0.3, 1.0, false);
    const mysDeep = send(0.8, 0.5, false);
    const mysVoice = send(0.7, 0.6, false);

    // Test-only stem solo: { solo: 'env' | 'music' | 'sfx' }.
    const solo = options && options.solo;
    if (solo) {
      const groups = {
        env: [world, worldFar], music: [musicDry, musicWet], sfx: [sfxNear, sfxFar, whaleBus, ui],
        life: [lifeNear, lifeFar], mystery: [mysNear, mysFar, mysDeep, mysVoice],
      };
      for (const [name, nodes] of Object.entries(groups)) {
        if (name !== solo) for (const n of nodes) n.gain.value = 0;
      }
    }

    const voices = new Voices();
    const wind = createWind(ctx, world, noise, rng);
    const surface = createSurface(ctx, world, noise, rng);
    const ambience = createAmbience(ctx, worldFar, noise, rng, voices);
    const score = createScore(ctx, { dry: musicDry, wet: musicWet }, rng, voices, noise);
    const songs = options.music === 'off' ? null
      : createSongs(ctx, { dry: musicDry, wet: musicWet }, rng, { only: options.music, base: options.musicBase });
    const sfx = createSfx(ctx, { near: sfxNear, far: sfxFar, whale: whaleBus, ui }, noise, rng, voices);
    const creatures = createCreatures(ctx, { near: lifeNear, far: lifeFar }, noise, rng, voices);
    const weather = createWeather(ctx, world, noise, rng);
    const foot = createFoot(ctx, { near: sfxNear, env: world }, noise, rng, voices);
    const mystery = createMystery(ctx, { near: mysNear, far: mysFar, deep: mysDeep, voice: mysVoice },
      noise, rng, voices, { midi: (i) => score.keyMidi(i), tonic: () => score.tonic() });

    const now = ctx.currentTime;
    fadeG.gain.setValueAtTime(0, now);
    fadeG.gain.linearRampToValueAtTime(1, now + 2.5);

    graph = {
      // what the giant's voice is built from (giant.js)
      ctx, noise, buses: { near: mysNear, far: mysFar, deep: mysDeep },
      // live arrays: modules may add persistent nodes later (the song voice)
      persistentLists: [persistent, wind.nodes, surface.nodes, ambience.nodes, score.nodes,
        weather.nodes, foot.nodes, mystery.nodes, songs ? songs.nodes : []],
      voices, wind, surface, ambience, score, songs, sfx, creatures, weather, foot, mystery,
      duckDry: new Ctl(duckDry.gain, 1),
      duckWet: new Ctl(duckWet.gain, 1),
      duckLevel: 1,
      duckUntil: 0,
      mute: new Ctl(muteG.gain, muted ? 0 : 1),
      pause: new Ctl(pauseG.gain, 1),
      waterLp: new Ctl(waterLp.frequency, 20000),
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
        if (paused) applyPause();
      } catch (err) {
        console.warn('[audio] could not start', err);
        graph = null;
        return (startPromise = Promise.resolve());
      }
      startPromise = (own && ctx.state !== 'running' && !hiddenPause)
        ? ctx.resume().catch(() => {})
        : Promise.resolve();
      return startPromise;
    }
    // Retry within the new gesture. An earlier autoplay-blocked resume may still be pending.
    if (own && ctx && ctx.state === 'suspended' && !hiddenPause) {
      return ctx.resume().catch(() => {});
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
      if (!flowInState) S.flow += (flowTold - S.flow) * (1 - Math.exp(-tdt / 0.5));
      graph.voices.prune(now);
      graph.waterLp.set(S.submerged ? 650 + 2100 * Math.exp(Math.min(0, S.height) / 48) : 20000, now, 0.18);
      graph.wind.update(S, tdt, now);
      graph.surface.update(S, tdt, now);
      graph.ambience.update(S, tdt, now, paused);
      graph.weather.update(S, tdt, now);
      graph.foot.update(S, tdt, now);
      graph.mystery.update(S, tdt, now, paused);
      // What the music turns itself down for. A duck is not one of them: the music passes the
      // duck stage with the world, and turned down here as well, a duck to 0.3 left it at 0.09.
      S.musicDuck = Math.max(S.hush, graph.mystery.singing ? 0.8 : 0, 0.5 * S.dread);
      if (graph.songs) {
        // As before, no piece begins under a duck deep enough to hush one.
        const ducked = now < graph.duckUntil && 1 - graph.duckLevel >= TIMING.hushed;
        graph.songs.update(S, now, paused || ducked);
        graph.score.setSong(graph.songs.tune(), graph.songs.holding(now), now);
      }
      graph.score.update(S, tdt, now, paused);
      const dl = now < graph.duckUntil ? graph.duckLevel : 1;
      const tau = dl < graph.duckDry.v ? 0.12 : 1.2;
      graph.duckDry.set(dl, now, tau);
      graph.duckWet.set(dl, now, tau);
    } catch (err) {
      // never let audio take the frame loop down
      if (!update.warned) { console.warn('[audio] update failed', err); update.warned = true; }
    }
  }

  /**
   * Dispatches a typed audio event to SFX, score ornaments, creatures, and mystery voices.
   * @template {import('../types/events.d.ts').AudioEventName} K
   * @param {K | string} name
   * @param {import('../types/events.d.ts').AudioEventMap[K] | Record<string, any>} [data]
   */
  function event(name, data) {
    const d = data && typeof data === 'object' ? data : {};
    if (name === 'flow' || name === 'chain' || name === 'nearmiss') flowTold = clamp01(num(d.value, flowTold));
    if (name === 'break') flowTold = clamp01(num(d.value, flowTold) * 0.4);
    if (!graph || disposed) return;
    const now = ctx.currentTime;
    if (paused && name !== 'shutter') return;
    try {
      switch (name) {
        case 'flap':
          graph.sfx.flap(clamp01(num(d.strength, 0.6)), now);
          break;
        case 'discover':
          discoveredAt = now;
          graph.wind.duckFor(now, 0.6, 7);
          graph.songs?.bow(now, 7);
          graph.score.discover(typeof d.kind === 'string' ? d.kind : 'arch', now, S);
          break;
        // ---- the tailwind
        case 'chain': {
          // Up the pentatonic scale link by link, then circling near the top.
          const step = Math.max(1, Math.floor(num(d.step, 1)));
          const index = step <= 9 ? step - 1 : 5 + (step % 4);
          // Moments (a near miss, an arch, a roll) ring out; holding on is only murmured.
          const held = d.source === 'skim' || d.source === 'gallop' || d.source === 'ford' || d.source === 'air' || d.source === 'wake';
          const at = pulse.at(now, held ? 0.25 : 1);
          if (at !== null) graph.sfx.link(graph.score.gateMidi(index), at, (held ? 0.55 : 1) * (0.75 + 0.25 * clamp01(num(d.value, 0.5))));
          break;
        }
        case 'nearmiss':
          graph.sfx.whoosh(Math.sign(num(d.side, 0)), clamp01(num(d.strength, 0.6)), now);
          break;
        case 'break':
          if (num(d.value, 0) > 0.2) graph.sfx.phrase([graph.score.gateMidi(3), graph.score.gateMidi(0)], now + 0.12, 0.22, 0.55);
          break;
        // ---- places and their signs
        case 'visit': {
          graph.wind.duckFor(now, 0.7, 4);
          // A wonder found plays its own swell: then the bell is only a touch on top.
          const root = graph.score.tonic();
          graph.sfx.bell(root + (root < 58 ? 12 : 0), now, now - discoveredAt < 3 ? 0.5 : 1);
          break;
        }
        case 'constellation':
          graph.wind.duckFor(now, 0.55, 9);
          graph.songs?.bow(now, 9);
          graph.score.ornament('constellation', now);
          break;
        case 'chime': {
          const step = Math.max(0, Math.floor(num(d.step, 0)));
          const at = pulse.at(now);
          if (at !== null) graph.sfx.wisp(graph.score.gateMidi(scaleStep(step)) + 12, at);
          break;
        }
        // ---- what comes down from a whole figure
        case 'beast': {
          const note = (i) => graph.score.gateMidi(i);
          if (d.stage === 'coming') {
            graph.wind.duckFor(now, 0.55, 8);
            graph.songs?.bow(now, 8);
            const root = graph.score.tonic();
            graph.sfx.bell(root - (root > 52 ? 12 : 0), now + 0.2, 0.9);
            graph.sfx.phrase([note(0), note(2), note(4), note(7), note(9)], now + 1.4, 0.7, 1.1);
          } else graph.sfx.phrase([note(7), note(4), note(2), note(0)], now + 0.2, 0.8, 0.7);
          break;
        }
        case 'light':
          graph.sfx.phrase([graph.score.gateMidi(2) + 12, graph.score.gateMidi(4) + 12, graph.score.gateMidi(7) + 12], now + 1.1, 0.3, 0.6);
          break;
        case 'launch':
          graph.sfx.launch(clamp01(num(d.strength, 0.8)), now);
          break;
        case 'slingshot': {
          const s = clamp01(num(d.strength, 0.8));
          graph.sfx.launch(s * 0.85, now);
          graph.sfx.link(graph.score.gateMidi(4), now + 0.04, 0.85);
          break;
        }
        case 'slopeSurf': {
          const s = clamp01(num(d.strength, 0.7));
          graph.sfx.whoosh(0, s * 0.8, now);
          graph.sfx.link(graph.score.gateMidi(2), now + 0.02, 0.7);
          break;
        }
        case 'crossing':
          graph.wind.duckFor(now, 0.58, d.part === 'home' ? 6 : 2.4);
          graph.sfx.crossing(graph.score.tonic(), d.part, now);
          break;
        case 'skybolt':
          graph.sfx.skybolt(!!d.empowered, now);
          break;
        case 'cinderbolt':
          graph.sfx.cinderbolt(!!d.charge, now);
          break;
        case 'parry':
          graph.sfx.parry(!!d.perfect, now);
          break;
        case 'clash':
          graph.sfx.clash(clamp01(num(d.strength, 1)), now);
          break;
        case 'groundSlash':
          graph.sfx.groundSlash(!!d.heavy, now);
          break;
        case 'victory':
          graph.wind.duckFor(now, 0.65, 5);
          graph.sfx.victory(graph.score.tonic(), now);
          break;
        case 'worldEcho':
          graph.sfx.worldEcho(graph.score.tonic(), clamp(num(d.pan, 0), -1, 1), clamp01(num(d.resonance, 0)), now);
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
        case 'abyssalEye':
          if (d.action === 'choirNote') graph.sfx.choirNote(now, d.role, num(d.pan,0));
          else if (d.action === 'reefBreath') graph.sfx.reefBreath(now, num(d.pan,0));
          else if (d.action === 'ridgeLift') graph.sfx.ridgeLift(now, num(d.pan,0), num(d.range,0));
          else if (d.action === 'gillTurn') graph.sfx.gillTurn(now, num(d.pan,0), num(d.range,0));
          else if (d.action !== 'sighting' || !(d.ridge || d.choir)) graph.sfx.abyssalEye(now,d.action,num(d.pan,0),!!d.choir);
          if (d.action==='fold') duck(now,.47,1.8);
          break;
        case 'dolphinClick':
          graph.sfx.dolphinClick(now);
          break;
        case 'dolphinEcho':
          graph.sfx.dolphinClick(now, true, num(d.pan, 0), num(d.range, 0), d.kind, d.taps);
          break;
        case 'splash':
          graph.sfx.splash(clamp01(num(d.strength, 0.6)), now, d.kind);
          break;
        case 'thud':
          graph.sfx.thud(clamp01(num(d.strength, 0.5)), now);
          break;
        case 'roll':
          graph.sfx.roll(now);
          break;
        case 'whale':
          graph.sfx.whale(Math.max(0, num(d.distance, 1500)), now, clamp(num(d.pan, 0), -1, 1), clamp01(num(d.behind, 0)));
          graph.songs?.whale(Math.max(0, num(d.distance, 1e9)), now);
          break;
        case 'shutter':
          graph.sfx.shutter(now);
          break;
        // ---- living world
        case 'howl': case 'growl': case 'roar': case 'alarm': case 'caw': case 'cry':
        case 'stampede': case 'kill': case 'chitter': case 'podWhistle': case 'serpent': case 'breach': case 'thunder': {
          const cd = {
            distance: clamp(num(d.distance, name === 'thunder' ? 2000 : 300), 0, 20000),
            pan: clamp(num(d.pan, 0), -1, 1),
            pack: d.pack, sp: d.sp, size: clamp01(num(d.size, 0.5)), submerged: S.form === 'dolphin',
          };
          graph.creatures[name](cd, now);
          break;
        }
        case 'approach':
          graph.foot.transform('human', now, clamp(num(d.duration, 1), 0.25, 2.5));
          break;
        case 'transform': {
          if (d.to === 'dolphin') {
            graph.score.ornament('down', now);
            break;
          }
          const to = d.to === 'human' ? 'human' : 'bird';
          // A touchdown says what it came down on. A change of skin where you stand does not,
          // and has no ground to strike.
          if (to === 'human' && 'surface' in d) {
            graph.foot.land(SURFACES[d.surface] ? d.surface : S.surface, 0.65 + 0.35 * clamp01(num(d.speed, 0) / 20), now);
          } else graph.foot.transform(to, now);
          graph.score.ornament(to === 'human' ? 'down' : 'up', now);
          break;
        }
        case 'hoof':
          graph.foot.hoof(SURFACES[d.surface] ? d.surface : S.surface, num(d.speed, 4), now);
          break;
        case 'step':
          graph.foot.step(SURFACES[d.surface] ? d.surface : S.surface, num(d.speed, 2), now);
          break;
        case 'jump':
          graph.foot.jump(now);
          break;
        case 'land':
          graph.foot.land(SURFACES[d.surface] ? d.surface : S.surface, num(d.strength, 0.6), now);
          break;
        case 'glyph':
          graph.score.ornament('glyph', now, { index: num(d.index, 0) });
          break;
        case 'figure':
          graph.songs?.bow(now, 5);
          graph.score.ornament('figure', now);
          break;
        case 'meteor':
          graph.score.ornament('meteor', now);
          break;
        case 'omen':
          graph.mystery.omen(num(d.stage, 0), now);
          break;
        case 'arrival':
          graph.mystery.arrival(now);
          duck(now, 0.45, 16);
          break;
        case 'gaze':
          graph.mystery.gaze(now);
          break;
        case 'caught':
          graph.mystery.caught(now);
          duck(now + 0.4, 0.08, 9);
          break;
        case 'wake':
          graph.duckUntil = 0; // the world comes back, gently
          graph.mystery.wake(now);
          graph.songs?.wake(now);
          graph.score.ornament('wake', now);
          break;
        case 'song':
          graph.mystery.song(!!d.on, now);
          break;
        case 'answer':
          graph.mystery.answer(now);
          duck(now + 0.5, 0.55, 10);
          break;
        case 'giant': {
          const quiet = giantSound(graph, d.what, d);
          if (quiet) duck(now, quiet.level, quiet.seconds);
          break;
        }
        default:
          break;
      }
    } catch (err) {
      if (!event.warned) { console.warn('[audio] event failed', name, err); event.warned = true; }
    }
  }

  function duck(from, level, seconds) {
    graph.duckLevel = graph.duckUntil > from ? Math.min(graph.duckLevel, level) : level;
    graph.duckUntil = Math.max(graph.duckUntil, from + seconds);
  }

  function setMuted(m) {
    muted = !!m;
    if (!graph) return;
    graph.mute.fade(muted ? 0 : 1, ctx.currentTime, 0.06);
  }

  function applyPause() {
    if (!graph) return;
    const now = ctx.currentTime;
    if (suspendTimer) { clearTimeout(suspendTimer); suspendTimer = null; }
    if (hiddenPause) {
      graph.pause.fade(0, now, 0.2);
      if (own) {
        suspendTimer = setTimeout(() => {
          suspendTimer = null;
          if (ctx.state === 'running') ctx.suspend().then(() => {
            // The player may already have returned while suspension was in flight.
            if (!disposed && !hiddenPause) return ctx.resume();
          }).catch(() => {});
        }, 350);
      }
    } else {
      // Photo mode and the journal keep a quiet, muffled world underneath.
      graph.pause.fade(paused ? 0.3 : 1, now, paused ? 0.45 : 0.6);
      graph.pauseLp.fade(paused ? 1100 : 20000, now, paused ? 0.45 : 0.6);
      if (own && ctx.state === 'suspended') ctx.resume().catch(() => {});
    }
  }

  function setPaused(p) {
    const hidden = Boolean(typeof document !== 'undefined' && document.hidden);
    const next = !!p || hidden;
    if (next === paused && hidden === hiddenPause) return;
    paused = next;
    hiddenPause = hidden;
    applyPause();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (suspendTimer) { clearTimeout(suspendTimer); suspendTimer = null; }
    if (graph) {
      graph.songs?.dispose();
      graph.voices.clear();
      for (const list of graph.persistentLists) {
        for (const n of list) {
          try { if (n.stop) n.stop(); } catch (e) { /* ignore */ }
          try { n.disconnect(); } catch (e) { /* ignore */ }
        }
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
    // Resolves when no recording is still loading (offline rendering waits on it).
    settled: () => graph?.songs?.settled() ?? Promise.resolve(),
    setMuted,
    isMuted: () => muted,
    setPaused,
    dispose,
    // Voices made elsewhere join the world's mix here (Unbound's: src/unbound/fx/sound.js, which
    // this layer may not import). make({ ctx, noise, buses, voices, duck }) is called at once if
    // sound is running and what it returns is handed back; null if it is not. Nothing in the game
    // itself calls this.
    voice(make) {
      if (!graph || disposed || typeof make !== 'function') return null;
      try {
        return make({
          ctx: graph.ctx, noise: graph.noise, buses: graph.buses, voices: graph.voices,
          duck: (level, seconds) => duck(graph.ctx.currentTime, level, seconds),
        });
      } catch (err) {
        if (!event.warned) { console.warn('[audio] voice failed', err); event.warned = true; }
        return null;
      }
    },
    // Debug / test read-out (not part of the game interface).
    _debug() {
      if (!graph) return { started: false };
      return {
        started: true,
        time: ctx.currentTime,
        contextState: ctx.state,
        pauseGain: graph.pause.v,
        voices: graph.voices.list.length,
        transientNodes: graph.voices.nodes,
        persistentNodes: graph.persistentLists.reduce((a, l) => a + l.length, 0),
        singing: graph.mystery.singing,
        categories: { ...graph.voices.cats },
        phase: graph.score.phase,
        biome: graph.score.biome,
        swell: graph.score.swell,
        song: graph.songs ? graph.songs.debug(ctx.currentTime) : null,
        tonic: graph.score.tonic(),
        compReduction: graph.comp.reduction,
        seed,
      };
    },
  };
}

export default createAudio;
