import { createContext, warmPrograms } from './gl/gl.js';
import { Renderer } from './render/renderer.js';
import { Bird, OtherBird } from './render/bird.js';
import { HorseView } from './render/horse.js';
import { Dolphin } from './render/dolphin.js';
import { DolphinWake } from './render/dolphin-wake.js';
import { nearbySeaSites } from './world/sea-sites.js';
import { Effects } from './render/effects.js';
import { Vegetation } from './render/vegetation.js';
import { WonderView } from './render/wonders.js';
import { CreatureView } from './render/creatures.js';
import { Elements } from './render/elements.js';
import { createLiving } from './life/living.js';
import { createEcholocation } from './sim/echolocation.js';
import { createTraveller } from './sim/traveller.js';
import { createMystery } from './mystery/mystery.js';
import { windAt } from './world/gust.js';
import { StonesView } from './mystery/stones-view.js';
import { makeZoo } from './life/zoo.js';
import { createClock } from './world/clock.js';
import { findSpawn } from './world/spawn.js';
import { dominantBiome } from './world/biomes.js';
import { Wonders, landName } from './world/wonders.js';
import { createFlight } from './sim/flight.js';
import { createCamera } from './sim/camera.js';
import { createInput } from './core/input.js';
import { createLoop, STEP } from './core/loop.js';
import { createPerfMonitor } from './core/perf.js';
import { detectDevice, isLikelyMobile, computeCanvasSize } from './core/device.js';
import { createUi } from './ui/ui.js';
import { createTouch } from './ui/touch.js';
import { createAudio } from './audio/audio.js';
import { createCalls } from './world/calls.js';
import { createSleeper } from './world/sleeper.js';
import { SleeperView } from './render/sleeper.js';
import { Signs } from './render/signs.js';
import { createFlow } from './sim/flow.js';
import { createJuice } from './view/juice.js';
import { clamp, smoothstep, V } from './core/math.js';
import { createRng, hashInts } from './core/rng.js';

// What the journal calls the things that can take you.
const TAKERS = { wolf: 'The wolves', bear: 'A bear', eagle: 'An eagle', serpent: 'The thing in the deep', eye: 'The eye', fire: 'The fire', aurochs: 'The thundering herd', deer: 'The running herd', wizard: 'The other wizard' };
const THREATS = { wolf: 'Wolves have your scent', bear: 'The bear has seen you', eagle: 'An eagle is falling toward you', serpent: 'Something is rising beneath you' };
// Under the sea the weather above is not heard.
const STILL_WEATHER = Object.freeze({ rain: 0, storm: 0, fire: 0 });

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('world');
const ui = createUi();
const breathe = () => new Promise((r) => setTimeout(r, 30));

async function boot() {
  const perfOn = params.get('perf') === '1';
  const perf = createPerfMonitor({ enabled: perfOn, overlay: perfOn });
  perf.mark('start');

  const seed = Number(params.get('seed') ?? 42) >>> 0;
  const stepped = params.get('paused') === '1';

  // Register context-loss/recovery handlers before context creation and heavy boot work.
  let activeLoop = null, activeAudio = null, contextLost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    activeLoop?.stop();
    activeAudio?.setPaused(true);
    ui.toast('Graphics paused — restoring…');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (!contextLost) return;
    contextLost = false;
    if (!stepped) location.reload();
  });

  // For finding one's way by the land alone: ?compass=0, or the N key.
  let needle = params.get('compass') !== '0';
  ui.compass(needle);
  ui.loading('Raising the mountains');
  await breathe();
  const gl = createContext(canvas, { isMobile: isLikelyMobile(params) });
  const device = detectDevice(gl, params);
  gl._defines = device.isMobile ? '#define MOBILE_TIER 1\n' : '';
  perf.attachGL(gl);
  perf.mark('context');
  const renderer = new Renderer(gl, seed, device);
  perf.mark('renderer');
  const land = renderer.land;
  const clock = createClock(Number(params.get('time') ?? 17.9));

  ui.loading('Finding a place to wake');
  await breathe();
  const first = clock.state();
  // findSpawn uses land.query() directly and does not read clipmaps, so update clipmaps once at spawn.
  let spawn = findSpawn(land, first.sun);
  if (params.get('at')) {
    const [x, y, z, yaw = 0] = params.get('at').split(',').map(Number);
    spawn = { x, y, z, yaw };
  }
  land.update(spawn.x, spawn.z, first.key, { all: true, immediate: true });
  perf.mark('spawn');

  ui.loading('Scattering wonders');
  await breathe();
  const flight = createFlight(land);
  flight.place(spawn);
  const camera = createCamera(land);
  const input = createInput(canvas);
  const audio = createAudio({ seed, music: params.get('music') });
  activeAudio = audio;
  const [bird, horse, dolphin] = await Promise.all([Bird.load(gl), HorseView.load(gl), Dolphin.load(gl)]);
  renderer.dolphin = dolphin;
  renderer.dolphinWake = new DolphinWake(gl, seed);
  perf.mark('assets');
  const effects = new Effects(gl, bird, land, seed);
  const plants = new Vegetation(gl, land, device);
  const wonders = new Wonders(land, seed, spawn, { persist: !stepped });
  // Survey the lands around the waking place now, so nothing stalls the first flight.
  for (let i = 0; i < 25; i++) wonders.explore(spawn.x, spawn.z);
  const wonderView = new WonderView(gl, wonders, land, seed);
  const creatureView = new CreatureView(gl);
  renderer.solids.push(plants, wonderView, creatureView, bird, horse);
  const zoo = params.has('zoo') ? makeZoo(spawn, (x, z) => land.surfaceAt(x, z)) : null;
  renderer.veils.push(wonderView.veil());
  renderer.overlays.push(effects, new Elements(gl));
  wonderView.stream([spawn.x, spawn.y, spawn.z], true);
  perf.mark('world');

  ui.loading('Waking the creatures');
  await breathe();
  const traveller = createTraveller({ land, flight, camera, effects, seed });
  const living = createLiving({
    gl, seed, spawn, audio,
    onStory: (s) => witness(s),
    onCaught: (by) => traveller.seize(by),
    onDanger: (by) => danger(by),
    onMoment: (text) => { if (mode === 'fly' && !sheet && traveller.form !== 'dolphin') ui.toast(text); },
  });
  const talesKey = `fernweh:${seed}:tales`;
  if (!stepped) {
    try {
      living.stories.push(...JSON.parse(localStorage.getItem(talesKey) || '[]'));
      for (const k of JSON.parse(localStorage.getItem(`${talesKey}:burns`) || '[]')) living.fire.scars.add(k);
    } catch { /* a fresh page */ }
  }
  const mystery = createMystery({ land: living.habitat, life: living.life, weather: living.weather, seed, spawn, persist: !stepped });
  for (let i = 0; i < 30; i++) mystery.sites.update(spawn.x, spawn.z, 1);
  // The tall one, asleep as a hill (docs/sleeper.md). It keeps clear of what is already there.
  const sleeper = createSleeper({
    land, seed, spawn, persist: !stepped, habitat: living.habitat,
    avoid: [
      ...mystery.sites.figures.map((f) => ({ x: f.x, z: f.z, r: f.r })),
      ...mystery.sites.stones.map((s) => ({ x: s.x, z: s.z, r: 20 })),
      ...wonders.list.map((w) => ({ x: w.pos[0], z: w.pos[2], r: w.kind === 'isles' ? 380 : 180 })),
    ],
  });
  mystery.attach(sleeper);
  const giantView = new SleeperView(gl, land, seed, device);
  renderer.solids.push(giantView);
  renderer.veils.unshift(giantView.veil());
  renderer.solids.push(new StonesView(gl));
  // Calm: no camera shake or kicks, by the address or the system's reduced-motion setting.
  const calm = params.get('calm') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  camera.calm = calm;
  const juice = createJuice({ calm });
  const flow = createFlow();
  const soundings = createEcholocation();
  const calls = createCalls({ land, seed, wonders, sites: mystery.sites, mystery, persist: !stepped, clues: sleeper.clues });
  const signs = new Signs(gl, land, seed);
  perf.mark('living');
  // The hunt (docs/wear-what-you-eat.md): a mode, loaded only when asked for. There is one way in, used
  // at boot by ?hunt (or ?hunt=a; ?hunt=b is the runner-up box) and after it by the title's Hunt button.
  // Without either, nothing below changes.
  let hunt = null, starting = null;
  const startHunt = (variant) => {
    // ?duel=1 brings the other wizard (docs/wizards.md) with it, and is fetched for nothing else.
    // Its body is your bird's over again in another coat, and is made only then.
    const duel = params.get('duel') === '1';
    starting ??= Promise.all([import('./hunt/index.js'), duel ? import('./hunt/duel.js') : {}, duel ? OtherBird.load(gl) : null]).then(([{ createHunt }, { createDuel }, other]) => {
      if (other) renderer.solids.push(other);
      hunt = createHunt(variant === 'b' ? 'b' : 'a', { seed, land, living, traveller, flight, camera, mystery, effects, juice, audio, ui, calm, createDuel });
      input.enableHunt();
    }).catch((e) => { starting = null; throw e; });
    return starting;
  };
  if (params.has('hunt')) await startHunt(params.get('hunt'));
  renderer.veils.push(signs);
  renderer.overlays.unshift(signs.overlay());   // crisper moving leaves, birds and motes
  flight.lifts = (x, y, z) => calls.lift(x, y, z) + sleeper.lift(x, y, z);
  // What the bird and the tailwind cannot pass through: the wonders, and the giant.
  const standing = (p) => wonders.obstacles(p).concat(sleeper.obstacles(p));
  let happened = [];              // what the sim did this tick, for the tailwind
  const chance = createRng(hashInts(seed, 0xa4a));
  let dangerAt = -99;
  let changedAt = -99;
  let changes = 0;

  let mode = params.get('mode') || (stepped ? 'fly' : 'title');
  let sheet = null;               // 'journal' | 'help'
  let simTime = 0;
  let fade = stepped ? 1 : 0;
  let flash = 0;
  let quality = Number(params.get('quality') ?? 1);
  let autoQuality = !params.has('quality');
  let drifting = false;
  const frameTimes = [];
  const pace = { steady: 0, ceiling: 1, since: 0, climbed: false, resizes: 0, cooldown: 0, probe30: false, lpm30: false };
  const trail = [];
  const wake = new Float32Array(24 * 4);
  let wakeTimer = 0;
  let wakeDirty = false;
  let flockTime = 0;
  const marksCache = [];
  let marksAt = -1;
  const surfaceAtFn = (x, z) => land.surfaceAt(x, z);
  const heightAtFn = (x, z) => land.heightAt(x, z);
  const audioState = {
    speed: 0, dive: 0, flapping: 0, agl: 0, height: 0, overWater: false, skim: 0, cloud: 0,
    bank: 0, timeOfDay: 0, sunElevation: 0, biome: 'verdant', title: false, form: 'bird',
    surface: 'grass', flow: 0, gust: 0, rain: 0, storm: 0, fire: 0, dread: 0, hush: 0,
  };

  // What the journal remembers about this flight.
  const log = { flown: 0, walked: 0, swum: 0, deepest: 0, track: [], lands: [], trackTimer: 0 };
  const region = { biome: null, name: '', candidate: null, held: 0, timer: 0 };
  let seaSites = [], soundingAt = -Infinity, seaZone = '';
  const gates = { count: 0, since: 99 };

  let touch = null;
  function resize() {
    const [nw, nh] = computeCanvasSize(device, innerWidth, innerHeight, devicePixelRatio || 1, quality);
    if (nw === canvas.width && nh === canvas.height && renderer.width === nw && renderer.height === nh) return;
    canvas.width = nw;
    canvas.height = nh;
    renderer.resize(canvas.width, canvas.height);
  }

  function watchRegion(dt, climate) {
    region.timer -= dt;
    if (region.timer > 0) return;
    region.timer = 0.5;
    const biome = dominantBiome(climate.temp, climate.moist);
    if (biome === region.biome) {
      region.candidate = null;
      return;
    }
    if (biome !== region.candidate) {
      region.candidate = biome;
      region.held = 0;
    }
    region.held += 0.5;
    if (region.held < (region.biome ? 4 : 6.5)) return;
    const p = traveller.body().pos;
    region.biome = biome;
    region.name = landName(biome, p[0], p[2], seed);
    if (!log.lands.includes(region.name)) log.lands.push(region.name);
    ui.region(region.name);
    audio.event('region', { biome, name: region.name });
  }

  function hearSounding(name, data) {
    audio.event(name === 'click' ? 'dolphinClick' : 'dolphinEcho', data);
    if (data.text && !sheet) ui.toast(data.text);
  }

  function exploreSea(me) {
    log.deepest = Math.max(log.deepest, me.depth);
    if (simTime - soundingAt > 0.5) {
      seaSites = nearbySeaSites(seed, me.x, me.z, land);
      soundingAt = simTime;
    }
    for (const site of seaSites) {
      if (wonders.found[site.id] || Math.hypot(me.x - site.x, me.y - site.y, me.z - site.z) > 18) continue;
      wonders.discover({ ...site, pos: [site.x, site.y, site.z], depth: Math.round(-site.y) });
    }
    // A little overlap at the boundaries keeps a level swim from renaming the water repeatedly.
    const depth = me.depth;
    const zone = depth > (seaZone === 'Midnight Trench' ? 184 : 190) ? 'Midnight Trench'
      : depth > (seaZone === 'Twilight Waters' ? 51 : 55) ? 'Twilight Waters' : 'Sunlit Reef';
    if (zone !== seaZone) {
      seaZone = zone;
      if (!sheet) ui.region(zone);
    }
  }

  // What the places and their signs did.
  function called(name, data = {}) {
    juice.event(name, data);
    happened.push([name, data]);
    if (mode === 'fly' && !sheet) ui.call?.(name, data);
    audio.event(name, data);
  }

  function handle(name, data = {}) {
    juice.event(name, data);
    happened.push([name, data]);
    if (name === 'whale') {
      // The old singer is where it sounds: left, right, or muffled behind.
      const cam = camera.sample(1), p = traveller.body().pos;
      const dx = data.x - p[0], dz = data.z - p[2], d = Math.hypot(dx, dz) || 1;
      data = { ...data, pan: (dx * cam.right[0] + dz * cam.right[2]) / d, behind: clamp(-(dx * cam.forward[0] + dz * cam.forward[2]) / d) };
    }
    if (name === 'gate') {
      flight.surge();
      gates.count = gates.since < 14 ? gates.count + 1 : 1;
      gates.since = 0;
      flash = Math.max(flash, 0.12);
      ui.gate(gates.count);
      touch?.haptic(14);
      audio.event('gate', { index: gates.count - 1 });
      return;
    }
    if (name === 'discover') {
      flash = Math.max(flash, 0.2);
      if (mode !== 'title') ui.discover(data);
    }
    audio.event(name, data);
  }

  function keepTales() {
    if (stepped) return;
    try {
      localStorage.setItem(talesKey, JSON.stringify(living.stories.slice(0, 40)));
      localStorage.setItem(`${talesKey}:burns`, JSON.stringify([...living.fire.scars]));
    } catch { /* private window */ }
  }

  // Something that happened on its own, close enough to have been seen.
  function witness(s) {
    keepTales();
    if (mode === 'fly' && !sheet && !traveller.caught) ui.witness(s, s.involvesPlayer ? 'Because of you' : s.saw ? 'You witnessed' : 'You heard something');
  }

  function danger(by) {
    if (mode !== 'fly' || traveller.caught) return;
    dangerAt = simTime;
    ui.warn(THREATS[by] || 'Something is hunting you');
  }

  // Taken. You wake on the wing a long way off, and the hours have moved.
  function wakeElsewhere(by) {
    const from = traveller.body().pos;
    const where = region.name || 'the open country';
    const a = chance() * Math.PI * 2, d = 2900 + chance() * 1700;
    const x = from[0] + Math.cos(a) * d, z = from[2] + Math.sin(a) * d;
    clock.hours = (clock.hours + 1.5 + chance() * 2) % 24;
    const sky = clock.state();
    land.update(x, z, sky.key, { all: true, immediate: true });
    traveller.wake({ x, y: land.surfaceAt(x, z) + 380, z, yaw: Math.atan2(sky.sun[0], -sky.sun[2]), pitch: -0.05, speed: 43 });
    effects.clear();
    trail.length = 0;
    wake.fill(0);
    wakeDirty = false;
    marksAt = -1;
    wonderView.stream(flight.state.pos, true);
    living.relocate(x, z);
    renderer.resetHistory();
    audio.event('wake', {});
    ui.wake('You wake on the wing, somewhere else.');
    living.stories.unshift({ title: 'Taken', text: `${TAKERS[by] || 'Something'} had you, near ${where}. You woke on the wing, far from there.`, x: Math.round(from[0]), z: Math.round(from[2]), saw: true });
    keepTales();
  }

  // What the traveller did this tick, for the ears and the words.
  function travel(name, data = {}) {
    juice.event(name, data);
    happened.push([name, data]);
    if (name === 'refuse') return ui.toast(data.why);
    if (name === 'relocate') return wakeElsewhere(data.by);
    if (name === 'transform') {
      changedAt = simTime;
      changes++;
      flash = Math.max(flash, 0.22);
      touch?.haptic(12);
      if (data.to === 'dolphin') effects.clear();
      else if (seaZone) {
        effects.clear();
        seaZone = '';
        seaSites = [];
        soundingAt = -Infinity;
      }
    }
    if (name === 'splash') return audio.event('splash', { strength: data.strength ?? 0.5 });
    if (name === 'hoof') return hoof(data);
    if (name === 'impact') return struck(data);
    if (name === 'surge') {
      // Each doubling rings a step higher; the fourth is the speed of sound.
      audio.event('chime', { step: data.step });
      if (data.step >= 2) audio.event('gate', { index: data.step });
      if (data.step === 4) ui.toast('Faster than sound');
      return;
    }
    if (name === 'read') return mystery.reading(traveller.body());
    if (name === 'caught') mystery.dismiss();
    audio.event(name, data);
  }

  // What the other thing did.
  function mysterious(name, data) {
    const seen = mode === 'fly' && !sheet;
    if (name === 'taken') return traveller.seize('eye');
    if (name === 'note') return seen ? ui.toast(data.text) : null;
    if (name === 'wake') return ui.wake(data.text);
    if (name === 'sign') return seen ? ui.witness(data, data.label) : null;
    if (name === 'gaze') ui.warn('It is looking for you');
    if (name === 'glyph') {
      traveller.walker.hold('read', 2.4);
      ui.witness(data, data.label);
    }
    if (name === 'figure') {
      flash = Math.max(flash, 0.18);
      ui.witness(data, data.label);
    }
    audio.event(name, data);
  }

  // What the giant did: told, felt in the ground and heard.
  function giant(name, data = {}) {
    const seen = mode === 'fly' && !sheet;
    // Heard from where it is: how far, to which side, and whether the foot fell in water.
    const here = traveller.body().pos, eye = camera.sample(1);
    const dx = (data.x ?? here[0]) - here[0], dz = (data.z ?? here[2]) - here[2], flat = Math.hypot(dx, dz) || 1;
    audio.event('giant', {
      ...data, what: name, distance: Math.hypot(flat, (data.y ?? here[1]) - here[1]),
      pan: (dx * eye.right[0] + dz * eye.right[2]) / flat,
      wet: name === 'step' && land.heightAt(data.x, data.z) < 0,
    });
    if (name === 'clue' || name === 'wake') {
      flash = Math.max(flash, 0.18);
      if (seen) ui.witness(data, data.label);
    }
    if (name === 'stir' && seen) ui.toast('Something stirs');
    if (name === 'step') {
      // A footfall shakes you less the further off you are; past 1.8 km not at all.
      const me = traveller.body(), near = 1 - smoothstep(250, 1800, Math.hypot(data.x - me.x, data.z - me.z));
      if (near > 0.02) juice.event('thud', { strength: (data.strength ?? 1) * near * 0.7 });
    }
  }

  // A hoof strikes: heard, and answered by the ground it struck.
  function hoof({ leg, speed, surface, gait }) {
    audio.event('hoof', { speed, surface, gait });
    const w = traveller.walker.state;
    const fore = leg.endsWith('F') ? 0.68 : -0.62, side = leg.startsWith('L') ? -0.24 : 0.24;
    const fx = Math.sin(w.heading), fz = -Math.cos(w.heading);
    const at = [w.x + fx * fore - fz * side, Math.max(w.y, surface === 'water' ? 0 : -9) + 0.05, w.z + fz * fore + fx * side];
    const wet = surface === 'water';
    if (!wet && speed < 5) return;
    if (juice.enabled && effects.juicy && speed > 12) return;   // juice throws its own at a gallop
    const dust = { sand: [0.62, 0.5, 0.33], snow: [0.9, 0.93, 0.97], rock: [0.36, 0.33, 0.3], forest: [0.14, 0.1, 0.05], grass: [0.2, 0.25, 0.07] }[surface] || [0.8, 0.86, 0.92];
    const many = wet ? 5 + Math.min(14, speed * 0.9) : Math.min(7, speed * 0.4);
    for (let i = 0; i < many; i++) {
      const a = chance() * Math.PI * 2, out = 0.4 + chance() * (wet ? 2.2 : 1.4);
      const v = [Math.cos(a) * out + fx * speed * 0.16, 1 + chance() * (wet ? 3.8 : 2.4), Math.sin(a) * out + fz * speed * 0.16];
      effects.emit([...at], v, wet ? [0.86, 0.92, 0.98] : dust, wet ? 0.03 + chance() * 0.09 : 0.02 + chance() * 0.05, 0.35 + chance() * 0.6, wet ? 1.4 : 0);
    }
  }

  // What stands in the way of feet: as far out as a tick can carry them, and as far ahead
  // as a horse still minds its own way.
  function solidsAround(me) {
    const reach = 4 + Math.min(me.speed, 45) * 0.34 + me.speed * STEP * 2;
    const list = plants.trunksNear(me.x, me.z, reach);
    for (const o of wonders.obstacles(me.pos)) list.push({ x: o.c[0], z: o.c[2], r: o.r, y: o.c[1], ry: o.ry });
    list.push(...mystery.blockers(me.x, me.z));
    for (const o of sleeper.obstacles(me.pos)) list.push({ x: o.c[0], z: o.c[2], r: o.r, y: o.c[1], ry: o.ry });
    living.life.near(me.x, me.z, reach + 3, (c) => {
      if (c.alive && c.S.realm === 'land' && c.S.length > 1) list.push({ x: c.x, z: c.z, r: c.S.length * 0.28 * c.size, what: 'beast', of: c });
    });
    return list;
  }

  // The horse ran into something. A tree that gave way is down; the rest is felt and heard.
  function struck(data) {
    if (data.through && data.what === 'tree') plants.fell(data.x, data.z);
    audio.event('thud', { strength: 0.35 + 0.65 * data.strength });
    if (data.what === 'tree') audio.event('land', { surface: 'forest', strength: 0.5 + 0.5 * data.strength });
    flash = Math.max(flash, data.through ? 0 : 0.1 * data.strength);
  }

  function prompts(me) {
    if (mode !== 'fly' || sheet || traveller.caught) return ui.prompt(null);
    const onTouch = !!touch?.active;
    if (me.form === 'dolphin') {
      if (me.surfacing) return ui.prompt('Rising to the surface');
      const swimHint = onTouch ? 'Beat rises · Fold sprints · Set down surfaces' : 'S dive  ·  W rise  ·  Shift sprint  ·  R echolocate  ·  F surface';
      return ui.prompt(simTime - changedAt < 12 ? swimHint : null);
    }
    if (traveller.swoop) return ui.prompt(onTouch ? 'Tap Pull out to abort swoop' : 'F — pull out');
    const hunted = simTime - dangerAt < 10;
    const strange = mystery.prompt(me, onTouch);
    if (strange) return ui.prompt(strange);
    if (traveller.form === 'human') {
      if (hunted) return ui.prompt(onTouch ? 'Tap Take wing' : 'F — take wing');
      if (onTouch) return ui.prompt(simTime - changedAt < 8 && changes < 4 ? 'Steer left · Drag right to look · Spur · Leap' : null);
      return ui.prompt(simTime - changedAt < 10 && changes < 4 ? 'F take wing  ·  W run, ever faster  ·  Shift spur  ·  S pull up  ·  Space leap  ·  C creep  ·  R call' : null);
    }
    if (traveller.form === 'bird' && changes < 2 && !drifting && me.agl < 100 && land.heightAt(me.x, me.z) < -4) {
      return ui.prompt(onTouch ? 'Tap Set down to plunge into the sea' : 'F — plunge into the sea');
    }
    const low = traveller.form === 'bird' && changes < 2 && !drifting && me.agl < 40 && me.speed < 80 && land.heightAt(me.x, me.z) > 0.4;
    ui.prompt(low ? (onTouch ? 'Tap Set down to run' : 'F — set down and run  (hold W to keep your speed, S to halt)') : null);
  }

  function update(dt) {
    if (mode === 'photo') return;
    if (hunt?.frozen(dt)) return;
    simTime += dt;
    fade = Math.min(1, fade + dt / 2.6);
    const walking = traveller.form === 'human';
    let cmd = input.sample(dt, { freeLook: walking });
    let look = walking ? input.takeLook() : [0, 0];
    if (mode !== 'fly' || sheet) {
      cmd = { ...cmd, x: 0, y: 0, flap: false, dive: false, jump: false, run: false, transform: false, rollRight: false, sing: false, lookX: 0, lookY: 0 };
      look = [0, 0];
    }
    const drift = !walking && traveller.form === 'bird' && (mode === 'title' || sheet !== null || (!stepped && input.idle > 45));
    if (drift && !drifting && mode === 'fly' && !sheet) ui.toast('The wind takes you');
    drifting = drift;
    if (drift) cmd = { ...flight.autopilot(simTime), hurry: cmd.hurry, transform: cmd.transform };
    if (hunt && mode === 'fly' && !sheet && traveller.form !== 'dolphin') cmd = hunt.input(cmd, dt);

    const was = traveller.body();
    const previous = [...was.pos];
    // When stepping, the collision texels are refreshed every tick so runs repeat exactly.
    if (loop.paused) {
      land.fine.update(previous[0], previous[2], true);
      land.wide.update(previous[0], previous[2], true);
    }
    traveller.update(dt, cmd, {
      look, simTime,
      locked: document.pointerLockElement === canvas,
      blockers: walking ? solidsAround(was) : [],
      obstacles: was.form === 'bird' ? standing(previous) : [],
    });
    const me = traveller.body();
    const human = traveller.form === 'human';
    const swimming = traveller.form === 'dolphin';
    if (swimming) renderer.dolphinWake.update(dt, traveller.pose(1), simTime);
    else if (was.form === 'dolphin') renderer.dolphinWake.clear();
    const climate = land.infoAt(me.pos[0], me.pos[2]);
    clock.advance(dt, { hurry: cmd.hurry, climate });
    const sky = clock.state();
    const moved = V.dist(previous, me.pos);
    if (mode !== 'title') {
      if (swimming) {
        exploreSea(me);
        wonders.moveWhale(dt);
      } else {
        wonders.update(dt, me, previous);
        watchRegion(dt, climate);
      }
      if (moved < 20) log[swimming ? 'swum' : human ? 'walked' : 'flown'] += moved;
      log.trackTimer -= dt;
      if (log.trackTimer <= 0) {
        log.trackTimer = 2.5;
        log.track.push([me.pos[0], me.pos[2]]);
        if (log.track.length > 900) log.track.shift();
      }
    } else {
      wonders.moveWhale(dt);
    }
    if (swimming || soundings.pulse || was.form === 'dolphin') {
      soundings.update(dt, cmd.sing && mode === 'fly' && !sheet, me, seaSites, camera.right, hearSounding);
    }
    const active = mode === 'fly' && !traveller.caught && !swimming;
    living.update(dt, { body: me, sky, immediate: loop.paused, present: active });
    mystery.update(dt, { body: me, sky, active });
    if (active) mystery.sing(dt, me);
    sleeper.update(dt, me, { calling: !!me.singing, sunUp: sky.sun[1], active });
    for (const [name, data] of sleeper.drain()) giant(name, data);
    if (loop.stepping) {
      if (!swimming) wonderView.updateFlocks(dt, me, simTime);
      flockTime = simTime;
    }
    if (!swimming) effects.update(dt, traveller.pose(1), human ? { pos: me.pos, yaw: me.heading, speed: me.speed, roll: 0, skim: 0, boost: 0, agl: me.agl, run: me.run, skid: me.skid, feet: me.y } : flight.state, climate, sky.night);
    gates.since += dt;

    // Rings spreading on the water behind a low pass, or a swimmer.
    wakeTimer -= dt;
    const stir = human ? (me.swimming && me.speed > 0.5 ? 0.35 : 0) : me.skim > 0.06 ? me.skim : 0;
    if (stir && wakeTimer <= 0 && land.heightAt(me.pos[0], me.pos[2]) < -0.4) {
      const slot = trail.length >= 24 ? trail.pop() : { x: 0, z: 0, age: 0, strength: 0 };
      slot.x = me.pos[0];
      slot.z = me.pos[2];
      slot.age = 0;
      slot.strength = stir;
      trail.unshift(slot);
      wakeTimer = human ? 0.3 : 0.085;
    }
    if (trail.length) {
      for (let i = 0; i < trail.length; i++) trail[i].age += dt;
      wakeDirty = true;
    }

    traveller.aim(dt, {
      title: mode === 'title', sunYaw: Math.atan2(sky.sun[0], -sky.sun[2]),
      aspect: canvas.width / Math.max(canvas.height, 1),
      solids: swimming ? [] : wonders.obstacles(camera.pos), focus: human ? mystery.focus(me) : null,
    });
    flash = Math.max(0, flash - dt * 0.9);
    const fEv = flight.drain();
    for (let i = 0; i < fEv.length; i++) handle(fEv[i][0], fEv[i][1]);
    const wEv = wonders.drain();
    for (let i = 0; i < wEv.length; i++) handle(wEv[i][0], wEv[i][1]);
    for (const [name, data] of traveller.drain()) travel(name, data);
    for (const [name, data] of mystery.drain()) mysterious(name, data);
    if (mode !== 'title' && !swimming) calls.update(dt, traveller.body(), simTime);
    for (const [name, data] of calls.drain()) called(name, data);
    // Tailwind: built from how the body moves and what just happened; the wings read it next tick.
    const body = traveller.body();
    flow.update(dt, body, {
      clearance: (x, y, z) => y - Math.max(land.surfaceAt(x, z), 0),
      water: (x, z) => land.heightAt(x, z) < 0, solids: swimming ? [] : standing(body.pos), events: happened,
      light: calls.light, wake: calls.stars().creature,
    });
    happened.length = 0;
    for (const [name, data] of flow.drain()) { juice.event(name, data); audio.event(name, data); }
    flight.state.flow = flow.value;
    juice.update(dt, body, flow.value);
    if (hunt && mode === 'fly' && !sheet && !swimming) hunt.after(dt);
  }

  function draw(alpha, dt, immediate = loop.paused, immediatePlants = immediate) {
    if (contextLost) return;
    const me = traveller.body();
    const walking = traveller.form === 'human';
    if (simTime > flockTime) {
      // The flocks above wait while the traveller swims, rather than catching up all at once.
      if (me.form !== 'dolphin') wonderView.updateFlocks(simTime - flockTime, me, simTime);
      flockTime = simTime;
    }
    if (wakeDirty) {
      wake.fill(0);
      for (let i = 0; i < trail.length; i++) {
        const p = trail[i];
        const o = i * 4;
        wake[o] = p.x;
        wake[o + 1] = p.z;
        wake[o + 2] = p.age;
        wake[o + 3] = p.strength * Math.max(0, 1 - p.age / 2.6);
      }
      wakeDirty = false;
    }
    // Photographs hold still: no kick or shake in them.
    const eye = mode === 'photo' ? camera.sample(alpha) : juice.apply(camera.sample(alpha));
    const submerged = me.form === 'dolphin';
    const daylight = clock.state();
    const alive = submerged ? { sky: daylight, flash: 0, meteors: 0 } : living.view(alpha, eye, daylight);
    const sky = submerged ? daylight : mystery.under(alive.sky);
    const strange = mystery.view();
    strange.meteor = Math.max(strange.meteor, alive.meteors);
    const shown = zoo ? zoo(simTime) : null;
    const mount = camera.mode === 'eyes' ? null : traveller.figure(alpha, living.life.wind);
    const wanderer = shown ? shown.wanderer : null;
    const feet = walking ? [traveller.walker.state.x, traveller.walker.state.y, traveller.walker.state.z] : null;
    const picture = {
      camera: eye, submerged, calm, echo: submerged ? soundings.pulse : null,
      pose: traveller.pose(mode === 'photo' ? 1 : alpha),
      bird: walking || submerged ? me : flight.state,
      sky,
      time: simTime,
      wake,
      immediate,
      immediatePlants,
      smoothPlant: device.smoothPlant && !stepped,
      fade: smoothstep(0, 1, fade),
      flash: Math.max(flash, alive.flash),
      rush: mode === 'fly' && !walking ? Math.max(smoothstep(80, 172, me.speed), (me.sprint || 0) * 0.28) : 0,
      // On hooves the run bends the picture round the point it is heading for.
      warp: mode === 'fly' && walking ? {
        amount: juice.warp, ripple: juice.ripple, heat: smoothstep(3.85, 4.2, me.run || 0),
        toward: [me.x + Math.sin(me.heading) * 400, me.y + 1.6, me.z - Math.cos(me.heading) * 400],
      } : null,
      creatures: shown ? shown.creatures : alive.creatures,
      wanderer,
      mount,
      heightAt: heightAtFn,
      hideBird: walking || submerged,
      playerPos: feet,
      ground: alive.ground,
      elements: alive.elements,
      omen: submerged ? null : strange,
      marks: submerged ? null : mystery.marks(eye.pos[0], eye.pos[2]),
      stones: submerged ? null : mystery.stonesNear(eye.pos[0], eye.pos[2]),
      caught: traveller.dark(),
      signs: submerged ? null : calls.signs(eye.pos),
      stars: submerged ? null : calls.stars(),
      flow: flow.value,
      sleeper: submerged ? null : { skeleton: sleeper.skeleton(), state: sleeper.state, enabled: sleeper.enabled },
    };
    if (!submerged) hunt?.view(picture, alpha);
    renderer.render(picture);
    prompts(me);
    if (hunt && mode === 'fly' && !sheet && !submerged) {
      const line = hunt.prompt(me, !!touch?.active);
      if (line) ui.prompt(line);
    }
    if (immediate || loop.paused || stepped) return;
    if (audio.needsUpdate()) {
      const heard = submerged ? STILL_WEATHER : living.sounds(me);
      audioState.speed = me.speed;
      audioState.dive = me.tuck;
      audioState.flapping = me.flapEffort;
      audioState.agl = me.agl;
      audioState.height = me.pos[1];
      audioState.overWater = land.heightAt(me.pos[0], me.pos[2]) < 0;
      audioState.skim = me.skim;
      audioState.cloud = clamp((renderer.insideCloud || 0) * 1.6);
      audioState.bank = me.roll;
      audioState.timeOfDay = clock.hours;
      audioState.sunElevation = Math.asin(clamp(sky.sun[1], -1, 1));
      audioState.biome = submerged ? 'lagoon' : region.biome || 'verdant';
      audioState.title = mode === 'title';
      audioState.form = me.form;
      audioState.surface = me.surface;
      audioState.flow = flow.value;
      audioState.gust = submerged ? 0 : Math.min(1, windAt(me.pos[0], me.pos[1], me.pos[2], simTime, surfaceAtFn).strength / 1.3);
      audioState.rain = heard.rain;
      audioState.storm = heard.storm;
      audioState.fire = heard.fire;
      audioState.dread = submerged ? 0 : strange.dread;
      audioState.hush = submerged ? 0 : mystery.hush;
      audio.update(audioState, dt);
    }
    if (mode === 'fly') hud();
    adapt(dt);
  }

  function marks(force = false) {
    if (traveller.form === 'dolphin') {
      const me = traveller.body();
      return seaSites.map((s) => ({ ...s, found: !!wonders.found[s.id], distance: Math.hypot(s.x - me.x, s.z - me.z),
        bearing: Math.atan2(s.x - me.x, me.z - s.z) }));
    }
    if (!force && marksAt >= 0 && simTime - marksAt < 0.1) return marksCache;
    marksAt = simTime;
    const p = traveller.body().pos;
    const px = p[0], pz = p[2];
    const out = marksCache;
    let n = 0;
    const pushMark = (x, z, kind, name, found) => {
      const dx = x - px, dz = z - pz;
      const distance = Math.hypot(dx, dz);
      if (distance >= (kind === 'whale' && !found ? 6000 : 26000)) return;
      const m = out[n] || (out[n] = { x: 0, z: 0, kind: '', name: '', found: false, distance: 0, bearing: 0 });
      m.x = x; m.z = z; m.kind = kind; m.name = name; m.found = found; m.distance = distance; m.bearing = Math.atan2(dx, -dz);
      n++;
    };
    const wList = wonders.list;
    for (let i = 0; i < wList.length; i++) {
      const w = wList[i];
      pushMark(w.pos[0], w.pos[2], w.kind, w.name, w.found);
    }
    const wh = wonders.whale;
    pushMark(wh.pos[0], wh.pos[2], wh.kind, wh.name, wh.found);
    const places = mystery.places(px, pz);
    for (let i = 0; i < places.length; i++) {
      const s = places[i];
      pushMark(s.x, s.z, s.kind, s.name, s.found);
    }
    out.length = n;
    return out;
  }

  function hud() {
    const me = traveller.body();
    // The needle will not settle while the thing is about.
    const waver = me.form === 'dolphin' ? 0 : (Math.sin(simTime * 2.1) + Math.sin(simTime * 5.3) * 0.5) * 0.22 * mystery.presence;
    const horse = traveller.form === 'human';
    // Past a gallop there are no more gaits, only names for how fast.
    const pace = !horse ? null : me.gait === 'stand' ? 'at rest' : me.speed > 343 ? 'outrunning sound' : me.speed > 150 ? 'storming' : me.speed > 60 ? 'flying' : me.speed > 26 ? 'flat out' : me.gait;
    ui.frame({ yaw: me.yaw + waver, marks: marks(), height: me.pos[1], speed: me.speed, quiet: drifting || input.idle > 12, walking: horse, depth: me.form === 'dolphin' ? me.depth : null, pace });
    // Only the bird has breath to run out of.
    const breath = me.form === 'bird' && me.breath < 0.97 ? me.breath : null;
    const winded = !horse && me.winded;
    ui.breath(breath, winded);
    if (touch?.active) {
      const lowLand = traveller.form === 'bird' && !traveller.swoop && me.agl < 55 && me.speed < 95 && land.heightAt(me.x, me.z) > 0.4;
      touch.sync({
        form: traveller.form,
        swoop: !!traveller.swoop,
        quiet: drifting || input.idle > 12,
        breath,
        winded,
        lowLand,
        hunted: simTime - dangerAt < 10 || (mystery.phase === 'watching' && mystery.attention > 0.16),
        stone: horse ? mystery.stoneState(me) : null,
        hunt: hunt && me.form !== 'dolphin' ? hunt.touchState(me) : null,
      });
    }
  }

  // Trade resolution for smoothness when the frame rate sags.
  // Reacts within ~30 frames, respects resize hysteresis, and detects 30 Hz Low Power Mode
  // so a hardware 30 Hz cap does not slam quality down to 0.5.
  function adapt(dt) {
    frameTimes.push(dt);
    if (frameTimes.length < 30) return;
    const sorted = frameTimes.splice(0).sort((a, b) => a - b);
    const typical = sorted[15];
    const spread = sorted[25] - sorted[4];
    if (!autoQuality || document.hidden) return;
    const tight30 = typical >= 0.031 && typical <= 0.036 && spread < 0.0028;
    if (pace.lpm30) {
      if (typical < 0.022) {
        pace.lpm30 = false;
        pace.steady = 0;
      }
    } else if (pace.probe30 && tight30) {
      pace.lpm30 = true;
      pace.probe30 = false;
      pace.ceiling = 1;
      pace.steady = 3;
    } else if (!tight30) {
      pace.probe30 = false;
    }
    const dropAt = pace.lpm30 ? 0.0385 : 0.0215;
    const climbAt = pace.lpm30 ? 0.0355 : 0.0172;
    let next = quality;
    if (++pace.since > 45) pace.ceiling = 1;
    if (pace.cooldown > 0) {
      pace.cooldown--;
      if (typical > dropAt) pace.steady = 0;
      return;
    }
    if (typical > dropAt) {
      if (pace.climbed) pace.ceiling = quality * 0.96;
      pace.probe30 = !pace.lpm30 && tight30;
      next = Math.max(0.5, quality * 0.85);
      pace.steady = 0;
    } else if (typical < climbAt && ++pace.steady >= 3) {
      next = Math.min(pace.ceiling, quality * 1.16);
      pace.steady = 0;
    } else if (typical >= climbAt) {
      pace.steady = 0;
    }
    if (Math.abs(next - quality) > 0.045) {
      pace.climbed = next > quality;
      if (!pace.climbed) pace.since = 0;
      pace.cooldown = pace.climbed ? 2 : 1;
      quality = next;
      pace.resizes++;
      resize();
    }
  }

  perf.bindCanvas(() => ({
    width: canvas.width,
    height: canvas.height,
    cssWidth: innerWidth,
    cssHeight: innerHeight,
    dpr: devicePixelRatio || 1,
    tier: device.tier,
    quality: Number(quality.toFixed(2)),
    autoQuality,
    resizes: pace.resizes,
  }));

  const loop = createLoop({
    update,
    draw,
    onFrame: (now, rawMs) => { if (perf.enabled) perf.onFrameEnd(now, rawMs); },
  });
  activeLoop = loop;

  function lockPointer() {
    if (touch?.active) return;
    try {
      const asked = canvas.requestPointerLock?.();
      asked?.catch?.(() => {});
    } catch { /* keyboard flight still works */ }
  }

  let audioWanted = false;
  const sound = () => {
    audioWanted = true;
    return audio.start().catch((e) => console.warn('No sound:', e.message));
  };

  function begin(inSea = false) {
    // While the hunt is loading the choice is made: Take wing must not start today's game under it.
    if (mode !== 'title' || (starting && !hunt)) return;
    mode = 'fly';
    sound();
    ui.huntLoading(false);
    ui.title(false);
    ui.hud(true);
    if (inSea === true) {
      // The home bay has a reef gate looking out over the shelf.
      land.update(10, 48, clock.state().key, { all: true, immediate: true });
      const floor = land.heightAt(10, 48);
      traveller.dive({ x: 10, y: Math.max(-11, floor + 3), z: 48, yaw: -0.21, pitch: -0.08, speed: 9 });
      living.relocate(10, 48);
      renderer.resetHistory();
    } else ui.clue();
    touch?.setMode('fly');
    living.life.mercy = living.life.time + 60;
    input.wake();
    input.script.releaseAll();
    camera.snap();
    traveller.aim(STEP);
    lockPointer();
  }

  // Where a remembered thing happened, from where you are now.
  function whereFrom(s) {
    const p = traveller.body().pos;
    const dx = s.x - p[0], dz = s.z - p[2], d = Math.hypot(dx, dz);
    if (d < 60) return '(Here.)';
    const point = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((Math.atan2(dx, -dz) / (Math.PI * 2) + 1) % 1) * 8) % 8];
    return d < 950 ? `(${Math.round(d / 10) * 10} m ${point} of here.)` : `(${(d / 1000).toFixed(1)} km ${point} of here.)`;
  }

  function chartMarks() {
    const visible = marks(true).filter((m) => m.found || m.distance < 12000);
    const onChart = new Set(visible.map((m) => m.id));
    for (const [id, entry] of Object.entries(wonders.found)) {
      if (id.startsWith('sea-') && !onChart.has(id)) visible.push({ ...entry, found: true });
    }
    return visible;
  }

  function openSheet(next) {
    sheet = next;
    ui.help(next === 'help');
    ui.journal(next === 'journal' ? {
      pos: traveller.body().pos, yaw: traveller.body().yaw, reach: 15000, track: log.track, flown: log.flown, swum: log.swum, deepest: log.deepest, lands: log.lands,
      stories: living.stories.slice(0, 30).map((s) => (s.x === undefined ? s : { ...s, text: `${s.text} ${whereFrom(s)}` })), signs: mystery.journal(),
      entries: Object.values(wonders.found).sort((a, b) => a.at - b.at),
      stars: calls.stars(),
      marks: chartMarks(),
    } : null);
    touch?.setSheet(!!next);
    if (next) document.exitPointerLock?.();
    input.wake();
  }

  // Photographs: the world holds still and the eye moves freely around the bird.
  const orbit = { yaw: 0, pitch: 0, distance: 14 };
  function repose() {
    camera.hold(traveller.pose(1), orbit);
  }
  function setPhoto(on) {
    if (on) {
      openSheet(null);
      mode = 'photo';
      const me = traveller.body();
      orbit.yaw = me.yaw;
      orbit.pitch = clamp(me.pitch - 0.12, -1.2, 1.2);
      orbit.distance = me.form === 'human' ? 6 : 14;
      document.exitPointerLock?.();
      repose();
    } else {
      mode = 'fly';
      camera.snap();
      renderer.resetHistory();
    }
    ui.hideAll(on);
    ui.photo(on);
    touch?.setMode(mode);
    audio.setPaused(on);
    input.wake();
  }
  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function shutter() {
    draw(1, STEP);
    const filename = `fernweh-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    canvas.toBlob((blob) => {
      if (!blob) return;
      if (touch?.active && typeof navigator.share === 'function' && typeof File === 'function') {
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) {
          navigator.share({ files: [file], title: 'Fernweh' }).catch((e) => {
            if (e?.name !== 'AbortError') downloadBlob(blob, filename);
          });
          return;
        }
      }
      downloadBlob(blob, filename);
    }, 'image/png');
    audio.event('shutter');
    ui.toast('Photograph saved');
  }

  function stepSun(delta) {
    clock.hours = (clock.hours + delta + 24) % 24;
    if (loop.paused && mode === 'photo') draw(1, STEP);
  }
  function cycleView() {
    const next = camera.cycle();
    ui.toast({ chase: 'Following', eyes: 'Through your own eyes', wide: 'From afar' }[next]);
    return next;
  }
  function toggleCompass() {
    needle = !needle;
    ui.compass(needle);
    ui.toast(needle ? 'The compass returns' : 'No compass: go by the land');
    return needle;
  }
  function toggleMute() {
    audio.setMuted(!audio.isMuted());
    ui.toast(audio.isMuted() ? 'Silence' : 'Sound returns');
    return audio.isMuted();
  }
  function toggleInvert() {
    const inv = input.toggleInvert();
    ui.toast(inv ? 'Pitch inverted' : 'Pitch restored');
    return inv;
  }
  function stepQuality(dir) {
    autoQuality = false;
    quality = clamp(quality * (dir < 0 ? 0.85 : 1.18), 0.4, 1.4);
    resize();
    const pct = Math.round(quality * 100);
    ui.toast(`Picture ${pct}%`);
    return pct;
  }

  touch = createTouch({
    root: ui.root,
    canvas,
    input,
    actions: {
      onModeChange: (on) => {
        ui.setTouchMode(on);
        if (on && document.pointerLockElement === canvas) document.exitPointerLock?.();
      },
      onUserGesture: sound,
      openJournal: () => openSheet('journal'),
      openHelp: () => openSheet('help'),
      closeSheet: () => openSheet(null),
      togglePhoto: (on) => setPhoto(on),
      stepSun,
      shutter,
      cycleCamera: cycleView,
      toggleCompass,
      toggleMute,
      toggleInvert,
      stepQuality,
      getDrawerState: () => ({
        cameraMode: camera.mode,
        compass: needle,
        muted: audio.isMuted(),
        invert: input.invert,
        qualityPct: Math.round(quality * 100),
      }),
      orbitBy: (dyaw, dpitch) => {
        if (!Number.isFinite(dyaw) || !Number.isFinite(dpitch)) return;
        orbit.yaw += dyaw;
        orbit.pitch = clamp(orbit.pitch + dpitch, -1.35, 1.35);
        repose();
        if (loop.paused && mode === 'photo') draw(1, STEP);
      },
      getPhotoDistance: () => orbit.distance,
      setPhotoDistance: (d) => {
        if (!Number.isFinite(d)) return;
        orbit.distance = clamp(d, 2.5, 220);
        repose();
        if (loop.paused && mode === 'photo') draw(1, STEP);
      },
    },
  });
  ui.setTouchMode(touch.active);
  touch.setMode(mode);
  ui.onCloseSheet(() => openSheet(null));

  input.onKey((code) => {
    if (mode === 'title') {
      if (code === 'Enter' || code === 'Space') begin();
      return;
    }
    sound();
    if (mode === 'photo') {
      if (code === 'KeyP' || code === 'Escape') setPhoto(false);
      else if (code === 'Enter') shutter();
      else if (code === 'BracketLeft' || code === 'BracketRight') stepSun(code === 'BracketLeft' ? -0.25 : 0.25);
      return;
    }
    if (code === 'KeyP') setPhoto(true);
    else if (code === 'KeyJ' || code === 'Tab') openSheet(sheet === 'journal' ? null : 'journal');
    else if (code === 'KeyH') openSheet(sheet === 'help' ? null : 'help');
    else if (code === 'Escape') openSheet(null);
    else if (code === 'KeyV') cycleView();
    else if (code === 'KeyN') toggleCompass();
    else if (code === 'KeyM') toggleMute();
    else if (code === 'KeyI') toggleInvert();
    else if (code === 'Minus' || code === 'Equal') stepQuality(code === 'Minus' ? -1 : 1);
  });

  ui.onBegin(() => begin());
  ui.onSea(() => begin(true));
  ui.onHunt(() => {
    if (starting) return;
    // Unlock AudioContext synchronously in the click stack before async import() for iOS Safari.
    sound();
    ui.huntLoading(true);
    startHunt('a').then(begin, (e) => {
      ui.huntLoading(false);
      ui.toast('The hunt did not load');
      console.warn('The hunt did not load:', e.message);
    });
  });
  const wakeAudio = () => { if (audioWanted && !document.hidden) sound(); };
  addEventListener('pointerdown', wakeAudio, { passive: true });
  addEventListener('touchstart', wakeAudio, { passive: true });
  canvas.addEventListener('click', () => {
    if (mode === 'fly' && !sheet && !touch.active && document.pointerLockElement !== canvas) lockPointer();
  });
  // Without a locked pointer, mouse dragging still turns your head on foot (tracked pointerId, never e.movementX).
  let mouseLook = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || mode !== 'fly' || traveller.form !== 'human' || document.pointerLockElement === canvas) return;
    mouseLook = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!mouseLook || e.pointerId !== mouseLook.id) return;
    if (mode !== 'fly' || traveller.form !== 'human' || document.pointerLockElement === canvas || !(e.buttons & 1)) {
      mouseLook = null;
      return;
    }
    const dx = e.clientX - mouseLook.x;
    const dy = e.clientY - mouseLook.y;
    mouseLook.x = e.clientX;
    mouseLook.y = e.clientY;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    traveller.look.yaw += dx * 0.004;
    traveller.look.pitch = clamp(traveller.look.pitch - dy * 0.003, -1.2, 1.05);
    traveller.looked = 0;
  });
  const endMouseLook = (e) => { if (mouseLook && e.pointerId === mouseLook.id) mouseLook = null; };
  addEventListener('pointerup', endMouseLook);
  addEventListener('pointercancel', endMouseLook);
  addEventListener('blur', () => { mouseLook = null; });
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'photo') return;
    e.preventDefault();
    orbit.distance = clamp(orbit.distance * Math.exp(e.deltaY * 0.0012), 2.5, 220);
    repose();
  }, { passive: false });
  let resizeTimer = 0;
  const onViewportResize = () => {
    if (loop.paused) {
      resize();
      ui.resize();
      touch.resize();
      draw(1, STEP);
      return;
    }
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = 0;
      resize();
      ui.resize();
      touch.resize();
    }, 120);
  };
  addEventListener('resize', onViewportResize);
  window.visualViewport?.addEventListener('resize', onViewportResize);

  let hiddenPaused = false;
  function onVisibility(hidden) {
    audio.setPaused(hidden || mode === 'photo', { hidden });
    if (hidden) {
      if (!loop.paused) {
        hiddenPaused = true;
        loop.pause(true);
      }
    } else if (hiddenPaused) {
      hiddenPaused = false;
      loop.resume();
    }
  }
  document.addEventListener('visibilitychange', () => onVisibility(document.hidden));
  addEventListener('pagehide', () => onVisibility(true));
  addEventListener('pageshow', () => onVisibility(document.hidden));

  resize();
  camera.update(STEP, flight.pose(1), flight.state, { title: mode === 'title', sunYaw: Math.atan2(clock.state().sun[0], -clock.state().sun[2]), aspect: canvas.width / Math.max(canvas.height, 1) });

  window.__fernweh = {
    ready: false,
    get hunt() { return hunt?.debug; },
    info() {
      const me = traveller.body();
      const b = me.form === 'dolphin' ? me : flight.state;
      const here = land.infoAt(me.pos[0], me.pos[2]);
      let near = 0;
      living.life.near(me.x, me.z, 400, (c) => { if (c.alive) near++; });
      return {
        visit: mystery.phase, attention: Number(mystery.attention.toFixed(2)), read: mystery.read.length,
        form: traveller.form, depth: Math.round(me.depth || 0), body: me.pos.map((v) => Math.round(v)), creatures: living.life.creatures.length, near,
        counts: { ...living.life.counts }, weather: living.weather.phase, fires: living.fire.burning.length, tales: living.stories.length,
        mode, seed, tick: loop.tick, hours: Number(clock.hours.toFixed(3)),
        pos: b.pos.map((v) => Math.round(v)), yaw: Number(b.yaw.toFixed(2)), pitch: Number(b.pitch.toFixed(2)),
        speed: Math.round(b.speed), agl: Math.round(b.agl), biome: dominantBiome(here.temp, here.moist),
        found: Object.keys(wonders.found), nodes: renderer.stats.nodes, trees: plants.stats.trees, grass: plants.stats.grass,
        cloud: Number((renderer.insideCloud || 0).toFixed(2)), size: [canvas.width, canvas.height], quality: Number(quality.toFixed(2)), resizes: pace.resizes,
      };
    },
    step: (n = 1) => loop.step(n),
    // Ticks without drawing, for judges that only watch the simulation.
    tick(n = 1) {
      loop.pause(true);
      for (let i = 0; i < n; i++) update(STEP);
    },
    // One frame as live play draws it (two ticks, then a draw that waits for nothing), for timing.
    frame() {
      loop.pause(true);
      update(STEP);
      update(STEP);
      draw(1, STEP * 2, false);
    },
    pause: (on = true) => loop.pause(on),
    capture(settle = 24) {
      loop.pause(true);
      for (let i = 0; i < settle; i++) draw(1, STEP);
      if (mode === 'fly') hud();
      return canvas.toDataURL('image/png');
    },
    setTime(hours) {
      clock.hours = hours;
      land.update(traveller.body().x, traveller.body().z, clock.state().key, { all: true, immediate: true });
      renderer.resetHistory();
    },
    teleport(to) {
      traveller.reset();
      const p = flight.state.pos;
      flight.place({ x: p[0], y: p[1], z: p[2], ...to });
      effects.clear();
      trail.length = 0;
      wake.fill(0);
      wakeDirty = false;
      marksAt = -1;
      const q = flight.state.pos;
      land.update(q[0], q[2], clock.state().key, { all: true, immediate: true });
      wonderView.stream(q, true);
      living.relocate(q[0], q[2]);
      camera.snap();
      for (let i = 0; i < 90; i++) camera.update(STEP * 4, flight.pose(1), flight.state, { title: mode === 'title', sunYaw: Math.atan2(clock.state().sun[0], -clock.state().sun[2]), aspect: canvas.width / Math.max(canvas.height, 1) });
      renderer.resetHistory();
    },
    setMode(next) {
      if (next === 'photo') return setPhoto(true);
      mode = next;
      ui.title(next === 'title');
      ui.hud(next === 'fly');
      touch?.setMode(next);
    },
    // Bring on a visitation, up to the given phase.
    visit: (phase = 'watching') => mystery.begin(traveller.body(), phase),
    // Stand somewhere at once, for pictures and tests.
    walk(at = {}) {
      const me = traveller.body();
      const x = at.x ?? me.x, z = at.z ?? me.z;
      if (Math.hypot(x - me.x, z - me.z) > 60) {
        traveller.wake({ x, y: me.y, z, yaw: at.heading ?? me.yaw, pitch: 0, speed: 43 });
        land.update(x, z, clock.state().key, { all: true, immediate: true });
        wonderView.stream([x, me.y, z], true);
        living.relocate(x, z);
      }
      traveller.reset();
      effects.clear();
      marksAt = -1;
      juice.still();
      traveller.arrive(x, z, at.heading ?? me.yaw, { quiet: true });
      if (at.pitch !== undefined) traveller.look.pitch = at.pitch;
      camera.snap();
      for (let i = 0; i < 40; i++) traveller.aim(STEP * 4);
      renderer.resetHistory();
    },
    begin,
    openSheet,
    input: input.script,
    perfMonitor: perf,
    debug: { device, sleeper, giant: giantView, land, renderer, flight, clock, camera, wonders, audio, ui, touch, input, orbit, plants, living, traveller, mystery, calls, signs, flow, juice, effects },
    // Cost of one 60 Hz frame (two ticks and a draw), waiting for the GPU each time.
    bench(frames = 90) {
      loop.pause(true);
      const px = new Uint8Array(4);
      const times = [];
      for (let i = 0; i < frames + 20; i++) {
        if (i === 20 && perf.enabled) perf.resetRenderStats();
        const t0 = performance.now();
        update(STEP);
        update(STEP);
        draw(1, STEP * 2, false);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (i >= 20) times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const n = times.length;
      const at = (q) => Number(times[Math.min(n - 1, Math.floor(n * q))].toFixed(2));
      const mean = Number((times.reduce((a, b) => a + b, 0) / n).toFixed(2));
      let jank20 = 0, jank33 = 0;
      for (let i = 0; i < n; i++) {
        if (times[i] > 20) jank20++;
        if (times[i] > 33.333) jank33++;
      }
      return {
        median: at(0.5),
        p95: at(0.95),
        p99: at(0.99),
        max: Number(times[n - 1].toFixed(2)),
        mean,
        jank20,
        jank33,
        size: [canvas.width, canvas.height],
      };
    },
    // Real frame intervals while the game runs live.
    perf(seconds = 3) {
      loop.pause(false);
      return new Promise((resolve) => {
        const gaps = [];
        let last = null;
        const t0 = performance.now();
        const tick = (now) => {
          if (last !== null) gaps.push(now - last);
          last = now;
          if (now - t0 < seconds * 1000) return requestAnimationFrame(tick);
          gaps.sort((a, b) => a - b);
          resolve({ frames: gaps.length, median: gaps[gaps.length >> 1], p95: gaps[Math.floor(gaps.length * 0.95)], size: [canvas.width, canvas.height], quality });
        };
        requestAnimationFrame(tick);
      });
    },
  };

  // The first picture is drawn complete before the curtain lifts. On live mobile boot,
  // plant vegetation smoothly across the opening frames rather than stalling firstFrame
  // with synchronous float readbacks; stepped/paused and desktop keep immediate planting.
  draw(1, STEP, true, !(device.smoothPlant && !stepped));
  perf.mark('firstFrame');
  if (stepped) loop.pause(true);
  if (mode === 'title') ui.title(true);
  else {
    ui.hud(mode === 'fly');
    if (mode === 'fly' && touch.active) hud();
  }
  loop.start();
  ui.ready();
  window.__fernweh.ready = true;
  perf.mark('ready');
  if (!stepped) setTimeout(() => warmPrograms(gl), 4000);
}

boot().catch((e) => {
  console.error('Boot failed:', e.stack || e.message || e);
  ui.failed(String(e.message || e));
});
