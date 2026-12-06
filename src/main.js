import { createContext } from './gl/gl.js';
import { Renderer } from './render/renderer.js';
import { Bird, OtherBird } from './render/bird.js';
import { HorseView } from './render/horse.js';
import { Dolphin } from './render/dolphin.js';
import { DolphinWake } from './render/dolphin-wake.js';
import { nearbyBlueHole } from './world/blue-holes.js';
import { OARFISH_SONAR_REACH, silverOar } from './world/oarfish.js';
import { nearbySeaSites, seaObstacleAt, seaSitePingedUntil } from './world/sea-sites.js';
import { ventCurrentAt } from './world/vent-current.js';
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
import { decide } from './core/pace.js';
import { createSurvey } from './world/survey.js';
import { FIGURES } from './mystery/lore.js';
import { createUi } from './ui/ui.js';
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

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('world');
const ui = createUi();
const breathe = () => new Promise((r) => setTimeout(r, 30));

async function boot() {
  const seed = Number(params.get('seed') ?? 42) >>> 0;
  const stepped = params.get('paused') === '1';

  // For finding one's way by the land alone: ?compass=0, or the N key.
  let needle = params.get('compass') !== '0';
  ui.compass(needle);
  ui.loading('Raising the mountains');
  await breathe();
  const gl = createContext(canvas);
  const renderer = new Renderer(gl, seed);
  const land = renderer.land;
  const clock = createClock(Number(params.get('time') ?? 17.9));

  ui.loading('Finding a place to wake');
  await breathe();
  const first = clock.state();
  let spawn = findSpawn(land, first.sun);
  if (params.get('at')) {
    const [x, y, z, yaw = 0] = params.get('at').split(',').map(Number);
    spawn = { x, y, z, yaw };
  }

  ui.loading('Scattering wonders');
  await breathe();
  const wonders = new Wonders(land, seed, spawn, { persist: !stepped });
  // Survey the lands around the waking place now, so nothing stalls the first flight.
  for (let i = 0; i < 25; i++) wonders.explore(spawn.x, spawn.z);
  const departure = params.has('at') || params.has('zoo') ? spawn : wonders.departure;
  land.update(departure.x, departure.z, first.key, { all: true, immediate: true });
  const flight = createFlight(land);
  flight.place(departure);
  const camera = createCamera(land);
  const input = createInput(canvas);
  let mode = params.get('mode') || (stepped ? 'fly' : 'title');
  let sheet = null;               // 'journal' | 'help'
  let simTime = 0, titleTime = 0;
  let dangerAt = -99;
  const audio = createAudio({ seed, music: params.get('music') });
  // Optional accessibility captions for key spatial/story audio cues (no-op unless enabled in H -> Settings).
  const CAPTION_EVENTS = {
    whale: (d) => (d?.distance > 2500 ? '[Distant whale song]' : '[Whale song overhead]'),
    whaleDuet: () => '[The Old Singer answers your song]',
    howl: (d) => ((d?.pack ?? 1) > 1 ? '[Wolf pack howls]' : '[Lone wolf howls]'),
    cry: () => '[Eagle stoops overhead]',
    roar: (d) => (d?.sp === 'aurochs' ? '[Aurochs bellows]' : '[Bear roars nearby]'),
    thunder: () => '[Thunder rolls]',
    serpent: () => '[Deep rumble in the trench]',
    podWhistle: () => '[Dolphins whistle nearby]',
    omen: (d) => (d?.stage === 0 ? '[Sudden hush falls]' : d?.stage === 2 ? '[Deep hum in the sky]' : null),
    gaze: () => '[The Eye locks on]',
    deepEye: (d) => (d?.stage === 'calm' ? '[Deep resonance softens]' : '[Abyssal drone rises below]'),
    convergence: () => '[Harmonic chorus fills the sky]',
    duelTell: () => '[Rival dives from above]',
    duelDeflect: () => '[Ring of deflected wings]',
  };
  const captionAt = {};
  const rawAudioEvent = audio.event;
  audio.event = (name, data) => {
    const fn = CAPTION_EVENTS[name];
    if (fn && mode === 'fly' && !sheet && simTime - (captionAt[name] ?? -99) > 3.2) {
      const text = fn(data);
      if (text) {
        captionAt[name] = simTime;
        ui.caption(text);
      }
    }
    return rawAudioEvent(name, data);
  };
  const [bird, horse, dolphin] = await Promise.all([Bird.load(gl), HorseView.load(gl), Dolphin.load(gl)]);
  renderer.dolphin = dolphin;
  renderer.dolphinWake = new DolphinWake(gl, seed);
  const effects = new Effects(gl, bird, land, seed);
  const plants = new Vegetation(gl, land);
  const wonderView = new WonderView(gl, wonders, land, seed);
  const creatureView = new CreatureView(gl);
  renderer.solids.push(plants, wonderView, creatureView, bird, horse);
  const zoo = params.has('zoo') ? makeZoo(spawn, (x, z) => land.surfaceAt(x, z)) : null;
  renderer.veils.push(wonderView.veil());
  renderer.overlays.push(effects, new Elements(gl));
  wonderView.stream(flight.state.pos, true);

  ui.loading('Waking the creatures');
  await breathe();
  const deckAt = (x, z, refY) => wonders.deckAt?.(x, z, refY) ?? null;
  const traveller = createTraveller({ land, flight, camera, effects, seed, deckAt });
  traveller.deckAt = deckAt;
  const living = createLiving({
    gl, seed, spawn, audio,
    seafloor: (x, z) => land.heightAt(x, z),
    iceDraft: (x, z) => land.iceDraftAt(x, z),
    reefAt: (x, y, z) => seaObstacleAt(seed, x, y, z, land),
    onStory: (s) => witness(s),
    onCaught: (by) => traveller.seize(by),
    onDanger: (by) => danger(by),
    onInterrupt: (by) => { traveller.interruptTakeoff?.(by); ui.warn('Too close to take wing'); },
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
    land, seed, spawn, persist: !stepped,
    avoid: [
      ...mystery.sites.figures.map((f) => ({ x: f.x, z: f.z, r: f.r })),
      ...mystery.sites.stones.map((s) => ({ x: s.x, z: s.z, r: 20 })),
      ...wonders.list.map((w) => ({ x: w.pos[0], z: w.pos[2], r: w.kind === 'isles' ? 380 : 180 })),
    ],
  });
  // Seeded home sites use the original survey. At departure the journal and local animals
  // need the habitat under the bird, including when the player opens the book immediately.
  living.habitat.update(departure.x, departure.z, true);
  const giantView = new SleeperView(gl, land, seed);
  renderer.solids.push(giantView);
  renderer.veils.unshift(giantView.veil());
  renderer.solids.push(new StonesView(gl));
  // Calm & Settings: honour ?calm=1, system reduced-motion, and persisted Help Settings.
  const calm = params.get('calm') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const settingsKey = 'fernweh:settings';
  const sessionKey = `fernweh:${seed}:session`;
  camera.calm = calm;
  const juice = createJuice({ calm });
  const applySettings = (patch) => {
    input.applySettings(patch);
    camera.reducedMotion = !!input.settings.reducedMotion;
    juice.calm = calm || camera.reducedMotion;
  };
  const saveSettings = () => {
    if (stepped) return;
    try { localStorage.setItem(settingsKey, JSON.stringify(ui.getSettings())); } catch { /* private window */ }
  };
  if (!stepped) {
    try {
      const savedSettings = JSON.parse(localStorage.getItem(settingsKey) || 'null');
      if (savedSettings && typeof savedSettings === 'object') {
        if (calm) savedSettings.reducedMotion = true;
        ui.setSettings(savedSettings);
        applySettings(savedSettings);
      }
    } catch { /* defaults */ }
  }
  if (calm) {
    ui.setSettings({ reducedMotion: true });
    applySettings({ reducedMotion: true });
  }
  ui.onSettings((patch) => {
    applySettings(patch);
    saveSettings();
  });
  const flow = createFlow();
  const soundings = createEcholocation(land);
  const calls = createCalls({
    land, seed, wonders, sites: mystery.sites, mystery,
    persist: !stepped, clues: sleeper.clues,
    sleeperPos: [sleeper.place.x, sleeper.place.z], sleeper,
  });
  mystery.attach(sleeper, { wonders, calls });
  const signs = new Signs(gl, land, seed);
  // What the bird, rival wizard, and tailwind cannot pass through: the wonders, and the giant.
  const standing = (p) => wonders.obstacles(p).concat(sleeper.obstacles(p));
  // The hunt (docs/wear-what-you-eat.md): a mode, loaded only when asked for. There is one way in, used
  // at boot by ?hunt (the docs and the judges write ?hunt=a; the value is not read) and after it by the
  // title's Hunt and Air Duel buttons.
  // Without either, nothing below changes.
  let hunt = null, starting = null, huntDuel = false, huntBusy = false, lastDeflects = 0;
  const startHunt = ({ duel = params.get('duel') === '1' } = {}) => {
    // ?duel=1 or the Air Duel button brings the other wizard (docs/wizards.md) with it, and is fetched
    // for nothing else. Its body is your bird's over again in another coat, and is made only then.
    if (starting && (!duel || huntDuel)) return starting;
    const prev = starting;
    const needDuel = duel && !huntDuel;
    huntDuel = huntDuel || duel;
    huntBusy = true;
    const job = Promise.all([
      prev ?? Promise.resolve(),
      hunt ? Promise.resolve(null) : import('./hunt/index.js'),
      needDuel ? import('./hunt/duel.js') : Promise.resolve({}),
      needDuel ? OtherBird.load(gl) : Promise.resolve(null),
    ]).then(([, huntMod, { createDuel }, other]) => {
      if (other) renderer.solids.push(other);
      if (!hunt) {
        hunt = huntMod.createHunt({
          seed, land, living, traveller, flight, camera, mystery, effects, juice, audio, ui, calm,
          createDuel, obstaclesAt: standing,
        });
        input.enableHunt();
      } else if (createDuel) {
        hunt.attachDuel?.(createDuel);
      }
      lastDeflects = hunt.debug?.duel?.record?.deflects ?? 0;
    }).catch((e) => {
      if (starting === job) starting = null;
      if (needDuel) huntDuel = Boolean(hunt?.debug?.duel);
      throw e;
    }).finally(() => {
      if (starting === job) huntBusy = false;
    });
    starting = job;
    return starting;
  };
  if (params.has('hunt')) await startHunt();
  renderer.veils.push(signs);
  renderer.overlays.unshift(signs.overlay());   // crisper moving leaves, birds and motes
  flight.lifts = (x, y, z) => calls.lift(x, y, z) + sleeper.lift(x, y, z);
  let happened = [];              // what the sim did this tick, for the tailwind
  const chance = createRng(hashInts(seed, 0xa4a));
  let changedAt = -99;
  let changes = 0;

  let journalFrames = 0, restorePointer = false;
  let fade = stepped ? 1 : 0;
  let flash = 0;
  let quality = Number(params.get('quality') ?? 1);
  let autoQuality = !params.has('quality');
  let drifting = false;
  const frameTimes = [];
  const pace = { steady: 0, meadowSteady: 0, ceiling: 1, since: 0, climbed: false, resizes: 0 };
  const trail = [];
  const wake = new Float32Array(24 * 4);
  let wakeTimer = 0;

  // What the journal remembers about this flight.
  const log = { flown: 0, walked: 0, swum: 0, deepest: 0, track: [], lands: [], trackTimer: 0 };
  const survey = createSurvey(living.habitat, stepped ? null : `fernweh:${seed}:coast`);
  let savedSession = null, saveTimer = 0;
  if (!stepped) {
    try {
      const raw = JSON.parse(localStorage.getItem(sessionKey) || 'null');
      if (raw && Array.isArray(raw.pos) && raw.pos.length >= 3 && raw.pos.every(Number.isFinite)) savedSession = raw;
    } catch { savedSession = null; }
  }
  ui.setHasSave(!stepped && Boolean(savedSession || Object.keys(wonders.found).length || mystery.read.length));

  function saveSession() {
    if (stepped || mode !== 'fly' || hunt || traveller.caught) return;
    const me = traveller.body();
    if (!me?.pos?.every(Number.isFinite)) return;
    const form = traveller.form === 'landing' ? 'bird' : traveller.form;
    savedSession = {
      pos: [me.pos[0], me.pos[1], me.pos[2]],
      yaw: me.yaw,
      heading: me.heading ?? me.yaw,
      pitch: me.pitch ?? 0,
      speed: me.speed ?? 43,
      form,
      hours: clock.hours,
      flown: log.flown,
      walked: log.walked,
      swum: log.swum,
      deepest: log.deepest,
      lands: log.lands.slice(0, 32),
    };
    try { localStorage.setItem(sessionKey, JSON.stringify(savedSession)); } catch { /* private window */ }
  }

  function restoreSession(saved) {
    if (!saved || !Array.isArray(saved.pos) || saved.pos.length < 3) return;
    const [sx, sy, sz] = saved.pos;
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz)) return;
    if (Number.isFinite(saved.hours)) clock.hours = ((saved.hours % 24) + 24) % 24;
    if (Number.isFinite(saved.flown)) log.flown = Math.max(0, saved.flown);
    if (Number.isFinite(saved.walked)) log.walked = Math.max(0, saved.walked);
    if (Number.isFinite(saved.swum)) log.swum = Math.max(0, saved.swum);
    if (Number.isFinite(saved.deepest)) log.deepest = Math.max(0, saved.deepest);
    if (Array.isArray(saved.lands)) {
      for (const l of saved.lands) if (typeof l === 'string' && !log.lands.includes(l)) log.lands.push(l);
    }
    const yaw = Number.isFinite(saved.yaw) ? saved.yaw : 0;
    const heading = Number.isFinite(saved.heading) ? saved.heading : yaw;
    const pitch = Number.isFinite(saved.pitch) ? saved.pitch : 0;
    const speed = Number.isFinite(saved.speed) ? saved.speed : 43;
    const sky = clock.state();
    land.update(sx, sz, sky.key, { all: true, immediate: true });
    for (let i = 0; i < 25; i++) wonders.explore(sx, sz);
    if (saved.form === 'dolphin') {
      const floor = land.heightAt(sx, sz);
      const dived = floor <= -1.65 && traveller.dive({
        x: sx, y: Math.max(Math.min(sy, -1.4), floor + 1.5), z: sz,
        yaw, pitch: clamp(pitch, -0.8, 0.4), speed: clamp(speed, 8, 30), quiet: true,
      });
      if (!dived) {
        flight.place({ x: sx, y: Math.max(sy, land.surfaceAt(sx, sz) + 60), z: sz, yaw, pitch: 0, speed: 43 });
      }
    } else if (saved.form === 'human') {
      traveller.arrive(sx, sz, heading, { quiet: true, y: sy });
      traveller.look.yaw = yaw;
      traveller.look.pitch = clamp(pitch, -1.1, 0.9);
    } else {
      const minY = land.surfaceAt(sx, sz) + 28;
      flight.place({ x: sx, y: Math.max(sy, minY), z: sz, yaw, pitch: clamp(pitch, -0.6, 0.6), speed: clamp(speed, 28, 120) });
    }
    wonderView.stream(traveller.body().pos, true);
    living.relocate(sx, sz);
    effects.clear();
    trail.length = 0;
  }
  const region = { biome: null, name: '', candidate: null, held: 0, timer: 0 };
  let seaSites = [], soundingAt = -Infinity, seaZone = '', seaLayer = 0;
  let nearestVent = null, lastSeaEcho = null;
  const gates = { count: 0, since: 99 };

  function resize() {
    journalFrames = 0;
    const w = Math.max(innerWidth, 16), h = Math.max(innerHeight, 16);
    const budget = 2560 * 1440 * 0.9;
    const ratio = Math.min(devicePixelRatio || 1, Math.sqrt(budget / (w * h))) * quality;
    canvas.width = Math.max(16, Math.round(w * ratio));
    canvas.height = Math.max(16, Math.round(h * ratio));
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
    if (name === 'click') living.life.answerPodCall(traveller.body());
    if (name === 'echo') {
      happened.push(['dolphinEcho', data]);
      lastSeaEcho = data.target ? { ...data.target, heardAt: simTime } : null;
    }
    if (data.text && !sheet) ui.toast(data.text);
  }

  function exploreSea(me, climate) {
    log.deepest = Math.max(log.deepest, me.depth);
    if (simTime - soundingAt > 0.5) {
      seaSites = nearbySeaSites(seed, me.x, me.z, land);
      wonders.alignSeaChart(seaSites);
      nearestVent = null;
      let nearestDistance = Infinity;
      for (const site of seaSites) {
        if (site.kind !== 'ventField') continue;
        const distance = Math.hypot(site.x - me.x, site.y - me.y, site.z - me.z);
        if (distance < nearestDistance) {
          nearestVent = site;
          nearestDistance = distance;
        }
      }
      const well = nearbyBlueHole(seed, me.x, me.z, land);
      if (well) seaSites.push(well);
      const ribbon = silverOar(simTime, land, me.x, me.z);
      if (ribbon && Math.hypot(ribbon.x - me.x, ribbon.y - me.y, ribbon.z - me.z) < OARFISH_SONAR_REACH) seaSites.push(ribbon);
      soundingAt = simTime;
    }
    for (const site of seaSites) {
      if (wonders.found[site.id] || Math.hypot(me.x - site.x, me.y - site.y, me.z - site.z) > 18) continue;
      if (site.kind === 'oarfish') {
        const eye = camera.sample(1), target = [site.x, site.y, site.z];
        if (V.dot(V.norm(V.sub(target, eye.pos)), eye.forward) < 0.45) continue;
        // An echo can travel around a shoulder. A sighting in the journal needs an open view.
        const hidden = [0.2, 0.4, 0.6, 0.8].some((t) => {
          const [x, y, z] = V.lerp(eye.pos, target, t);
          return land.heightAt(x, z) > y || !!seaObstacleAt(seed, x, y, z, land);
        });
        if (hidden) continue;
      }
      wonders.discover({ ...site, pos: [site.x, site.y, site.z], depth: Math.round(-site.y) });
      calls.credit(site.kind, undefined, { id: site.id, name: site.name, line: site.line, x: site.x, y: site.y, z: site.z });
    }
    // A little overlap at the boundaries keeps a level swim from renaming the water repeatedly.
    const depth = me.depth;
    seaLayer = depth > (seaLayer === 2 ? 184 : 190) ? 2 : depth > (seaLayer >= 1 ? 51 : 55) ? 1 : 0;
    let zone = ['Sunlit Reef', 'Twilight Waters', 'Midnight Trench'][seaLayer];
    const { temp, moist } = climate;
    if (seaLayer === 0 && temp < (seaZone === 'Polar Shelf' ? 0.33 : 0.29)) zone = 'Polar Shelf';
    if (seaLayer === 2) {
      // Name the exposed mineral beds only where their material dominates the wall.
      const ochre = seaZone === 'Ochre Canyon', silt = seaZone === 'Siltstone Channel';
      if (temp > (ochre ? 0.65 : 0.665) && moist < (ochre ? 0.47 : 0.43)) zone = 'Ochre Canyon';
      else if (temp > (silt ? 0.43 : 0.46) && temp < (silt ? 0.635 : 0.615)
          && moist < (silt ? 0.47 : 0.43)) zone = 'Siltstone Channel';
    }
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
      audio.event('gate', { index: gates.count - 1 });
      return;
    }
    if (name === 'discover') {
      flash = Math.max(flash, 0.2);
      ui.discover(data);
    }
    if (name === 'spireLight') {
      flash = Math.max(flash, 0.25);
      if (mode === 'fly' && !sheet) ui.toast(`${data.name} blazes (${data.litBeacons} lit)`);
    }
    if (name === 'treeBless') {
      flash = Math.max(flash, 0.2);
      if (mode === 'fly' && !sheet) ui.toast(`${data.name} grants a longer breath`);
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
      lastSeaEcho = null;
      changedAt = simTime;
      changes++;
      flash = Math.max(flash, 0.22);
      if (data.to === 'dolphin') effects.clear();
      else if (seaZone) {
        effects.clear();
        seaZone = '';
        seaLayer = 0;
        seaSites = [];
        soundingAt = -Infinity;
      }
    }
    if (name === 'breach') return audio.event('splash', { strength: data.strength ?? 0.85, breach: true });
    if (name === 'breachDive') return audio.event('breachDive', { strength: data.strength ?? 0.9 });
    if (name === 'swimRoll') return audio.event('swimRoll', data);
    if (name === 'ventCurrent') { flow.pulse?.(data.flow ?? 0.08, 'vent'); return; }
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
  function mysterious(name, data = {}) {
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
    if (name === 'answer') {
      calls.credit('answered', undefined, { id: 'milestone:answered', name: 'The Answer' });
    }
    if (name === 'whaleDuet') {
      const cam = camera.sample(1), p = traveller.body().pos;
      const dx = (data.x ?? p[0]) - p[0], dz = (data.z ?? p[2]) - p[2], d = Math.hypot(dx, dz) || 1;
      data = { ...data, pan: (dx * cam.right[0] + dz * cam.right[2]) / d, behind: clamp(-(dx * cam.forward[0] + dz * cam.forward[2]) / d) };
      calls.credit('duet', undefined, { id: 'milestone:duet', name: 'The Old Song', x: data.x, y: data.y, z: data.z });
      flash = Math.max(flash, 0.15);
    }
    if (name === 'deepEye' && data.stage === 'calm') {
      calls.credit('deepEye', undefined, { id: 'milestone:deepEye', name: 'The Deep Eye', x: data.x, y: data.y, z: data.z });
      flash = Math.max(flash, 0.22);
    }
    if (name === 'convergence') flash = Math.max(flash, 0.35);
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
    if (name === 'wake') calls.credit('sleeper', undefined, { id: 'milestone:sleeper', name: 'The Sleeper' });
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
    for (const o of wonders.obstacles(me.pos)) list.push({ x: o.c[0], z: o.c[2], r: o.r, y: o.c[1], ry: o.ry, id: o.id });
    list.push(...mystery.blockers(me.x, me.z));
    for (const o of sleeper.obstacles(me.pos)) list.push({ x: o.c[0], z: o.c[2], r: o.r, y: o.c[1], ry: o.ry });
    living.life.near(me.x, me.z, reach + 3, (c) => {
      if (c === living.life.player || c.id === 0) return;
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
    if (me.form === 'dolphin') {
      if (me.surfacing) return ui.prompt('Rising to the surface');
      const deepAsk = mystery.prompt(me);
      if (deepAsk) return ui.prompt(deepAsk);
      if (simTime - changedAt >= 12) return ui.prompt(null);
      return ui.prompt(input.usingPad
        ? 'Left stick steer  ·  LT / RT sprint  ·  A rise  ·  View / Back sound  ·  B surface'
        : 'S dive  ·  W rise  ·  Shift sprint  ·  R sound ahead  ·  F surface');
    }
    // Under the eye, coming down is what it asks: it has the word, and never 'pull out'.
    if (traveller.swoop) return ui.prompt(mystery.phase === 'watching' ? mystery.prompt(me) : 'F — pull out');
    if (traveller.form === 'human' && me.windup > 0) return ui.prompt('Gathering wings…');
    const hunted = simTime - dangerAt < 10;
    const strange = mystery.prompt(me);
    if (strange) return ui.prompt(strange);
    if (traveller.form === 'human') {
      if (hunted) return ui.prompt('F — take wing');
      // After any danger: the one thing the Sleeper, stirring, asks of hooves by its head.
      const asked = sleeper.prompt(me);
      if (asked) return ui.prompt(asked);
      const ritual = wonders.prompt?.(me);
      if (ritual) return ui.prompt(ritual);
      return ui.prompt(simTime - changedAt < 10 && changes < 4 ? 'F take wing  ·  W run  ·  Shift fire-spur  ·  S brake  ·  Space leap / kick  ·  C creep  ·  R call / song' : null);
    }
    const ritual = wonders.prompt?.(me);
    if (ritual) return ui.prompt(ritual);
    if (traveller.form === 'bird' && changes < 2 && !drifting && me.agl < 100 && land.heightAt(me.x, me.z) < -4) {
      return ui.prompt('F — plunge into the sea');
    }
    const low = traveller.form === 'bird' && changes < 2 && !drifting && me.agl < 40 && me.speed < 80 && land.heightAt(me.x, me.z) > 0.4;
    ui.prompt(low ? 'F — set down and run  (hold Shift to keep your speed, S to halt)' : null);
  }

  function update(dt) {
    // An open sheet holds the world still. Under the help sheet the keys are still read and
    // let go, as they were when the world went on beneath it, so none waits for it to close.
    if (mode === 'photo' || sheet) {
      if (sheet === 'help') input.sample(dt);
      return;
    }
    if (mode === 'title') {
      titleTime += dt;
      fade = Math.min(1, fade + dt / 2.6);
      camera.update(dt, flight.pose(1), flight.state, { title: true, sunYaw: Math.atan2(first.sun[0], -first.sun[2]) });
      // A pad chooses on the title too. Reading it here also spends anything pressed on the
      // title, so none of it is left for the flight.
      const { titleAction } = input.sample(dt, { title: true });
      if (titleAction) ui.navigateTitle(titleAction);
      return;
    }
    if (hunt?.frozen(dt)) return;
    simTime += dt;
    fade = Math.min(1, fade + dt / 2.6);
    const walking = traveller.form === 'human';
    let cmd = input.sample(dt, { freeLook: walking, swimming: traveller.form === 'dolphin' });
    let look = walking ? input.takeLook() : [0, 0];
    if (mode !== 'fly') {
      cmd = { ...cmd, x: 0, y: 0, flap: false, dive: false, jump: false, run: false, walk: false, kick: false, transform: false, rollRight: false, sing: false, lookX: 0, lookY: 0, flightLook: null, glance: null };
      look = [0, 0];
    }
    const drift = !walking && traveller.form === 'bird' && !stepped && input.idle > 45;
    if (drift && !drifting && mode === 'fly') ui.toast('The wind takes you');
    drifting = drift;
    if (drift) cmd = { ...flight.autopilot(simTime), hurry: cmd.hurry, transform: cmd.transform };
    if (hunt && mode === 'fly') cmd = hunt.input(cmd, dt);

    const was = traveller.body();
    const previous = [...was.pos];
    // When stepping, the collision texels are refreshed every tick so runs repeat exactly.
    if (loop.paused) {
      land.fine.update(previous[0], previous[2], true);
      land.wide.update(previous[0], previous[2], true);
    }
    const breathScale = wonders.breathScale ?? 1;
    traveller.update(dt, cmd, {
      look, simTime,
      locked: document.pointerLockElement === canvas,
      blockers: walking ? solidsAround(was) : [],
      obstacles: was.form === 'bird' ? standing(previous) : [],
      breathScale,
      capSpeed: hunt ? 20 : null,
      nearThreat: simTime - dangerAt < 6,
      env: {
        thermalAt: (x, z, y) => living.thermalAt?.(x, z, y) ?? 0,
        slipstreamAt: (pos) => wonders.slipstreamAt?.(pos) ?? null,
        storm: living.weather?.storm ?? 0,
        breathScale,
        seaSites,
      },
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
    if (swimming) {
      exploreSea(me, climate);
      wonders.moveWhale(dt);
    } else {
      wonders.update(dt, me, previous);
      watchRegion(dt, climate);
      if (mode === 'fly' && !traveller.caught && (me.callPulse || me.singing)) {
        const spire = wonders.igniteSpire(me.pos);
        if (spire.lit) {
          calls.credit('spireLight', undefined, { id: `ritual:${spire.id}`, name: spire.name });
          if (spire.reveal) survey.visit([spire.reveal.x, 0, spire.reveal.z], 1200);
        }
        const blessed = wonders.blessTree(me.pos);
        if (blessed.blessed) calls.credit('treeBless', undefined, { id: `ritual:${blessed.id}`, name: blessed.name });
      }
    }
    if (moved < 20) log[swimming ? 'swum' : human ? 'walked' : 'flown'] += moved;
    log.trackTimer -= dt;
    if (log.trackTimer <= 0) {
      log.trackTimer = 2.5;
      survey.visit(me.pos, me.agl);
      log.track.push([me.pos[0], me.pos[2], me.form]);
      if (log.track.length > 900) log.track.shift();
    }
    if (!stepped && mode === 'fly' && !hunt && !traveller.caught) {
      saveTimer += dt;
      if (saveTimer >= 10) {
        saveTimer = 0;
        saveSession();
      }
    }
    if (swimming || soundings.pulse || was.form === 'dolphin') {
      const extraTargets = [];
      const deepTarget = mystery.deepEyeTarget?.();
      if (deepTarget) extraTargets.push(deepTarget);
      living.life.near(me.x, me.z, 240, (c) => {
        if (c === living.life.player || c.id === 0) return;
        if (!c.alive || (c.sp !== 'dolphin' && c.sp !== 'serpent')) return;
        extraTargets.push({ x: c.x, y: c.y ?? -10, z: c.z, kind: c.sp === 'dolphin' ? 'pod' : 'serpent' });
      });
      soundings.update(dt, cmd.sing && mode === 'fly', me, seaSites, camera.right, hearSounding, wonders.found, {
        extraTargets, now: simTime,
      });
    }
    const present = mode === 'fly' && !traveller.caught;
    const active = present && !swimming;
    living.update(dt, { body: me, sky, immediate: loop.paused, present });
    mystery.update(dt, { body: me, sky, active, calling: !!(swimming ? cmd.sing : (me.singing || me.callPulse)), whale: wonders.whale });
    if (active) mystery.sing(dt, me);
    sleeper.update(dt, me, { calling: !!me.singing, sunUp: sky.sun[1], active });
    for (const [name, data] of sleeper.drain()) giant(name, data);
    let tremor;
    while ((tremor = sleeper.stepPulse?.())) living.sleeperPulse?.(tremor.x, tremor.z, tremor.r);
    if (!swimming) wonderView.updateFlocks(dt, me, simTime);
    if (!swimming) effects.update(dt, traveller.pose(1), human ? { pos: me.pos, yaw: me.heading, speed: me.speed, roll: 0, skim: 0, boost: 0, agl: me.agl, run: me.run, skid: me.skid, feet: me.y, appear: traveller.appear, windup: me.windup, rearKick: me.rearKick } : flight.state, climate, sky.night);
    gates.since += dt;

    // Rings spreading on the water behind a low pass, or a swimmer.
    wakeTimer -= dt;
    const stir = human ? (me.swimming && me.speed > 0.5 ? 0.35 : 0) : me.skim > 0.06 ? me.skim : 0;
    if (stir && wakeTimer <= 0 && land.heightAt(me.pos[0], me.pos[2]) < -0.4) {
      trail.unshift({ x: me.pos[0], z: me.pos[2], age: 0, strength: stir });
      trail.length = Math.min(trail.length, 24);
      wakeTimer = human ? 0.3 : 0.085;
    }
    wake.fill(0);
    trail.forEach((p, i) => {
      p.age += dt;
      wake.set([p.x, p.z, p.age, p.strength * Math.max(0, 1 - p.age / 2.6)], i * 4);
    });

    traveller.aim(dt, {
      title: mode === 'title', sunYaw: Math.atan2(sky.sun[0], -sky.sun[2]),
      solids: swimming ? [] : wonders.obstacles(camera.pos), focus: human ? mystery.focus(me) : null,
      foe: hunt?.foe() ?? null,
      onDeckId: me.onDeck?.id ?? null,
    });
    flash = Math.max(0, flash - dt * 0.9);
    for (const [name, data] of [...flight.drain(), ...wonders.drain()]) handle(name, data);
    for (const [name, data] of traveller.drain()) travel(name, data);
    for (const [name, data] of mystery.drain()) mysterious(name, data);
    if (!swimming) calls.update(dt, traveller.body(), simTime);
    for (const [name, data] of calls.drain()) called(name, data);
    // Tailwind: built from how the body moves and what just happened; the wings read it next tick.
    const body = traveller.body();
    let podDraft = 0, reefArch = false;
    if (swimming) {
      living.life.near(body.x, body.z, 26, (c) => {
        if (c === living.life.player || c.id === 0) return;
        if (c.alive && c.sp === 'dolphin' && Math.hypot(c.x - body.x, (c.y ?? body.y) - body.y, c.z - body.z) < 24) {
          podDraft = Math.max(podDraft, 0.8);
        }
      });
      for (const s of seaSites) {
        if (s.kind === 'reefArch' && Math.hypot(s.x - body.x, s.y - body.y, s.z - body.z) < 20) {
          reefArch = true;
          break;
        }
      }
    }
    flow.update(dt, body, {
      clearance: (x, y, z) => y - Math.max(land.surfaceAt(x, z), 0),
      water: (x, z) => land.heightAt(x, z) < 0, solids: swimming ? [] : standing(body.pos), events: happened,
      light: calls.light, wake: calls.stars().creature,
      ventCurrent: swimming ? ventCurrentAt(body.x, body.y, body.z, seaSites) : null,
      podDraft, reefArch,
    });
    happened = [];
    for (const [name, data] of flow.drain()) { juice.event(name, data); audio.event(name, data); }
    flight.state.flow = flow.value;
    juice.update(dt, body, flow.value);
    prompts(me);
    if (hunt && mode === 'fly') {
      hunt.after(dt, !swimming ? standing(me.pos) : null);
      const defs = hunt.debug?.duel?.record?.deflects ?? 0;
      if (defs > lastDeflects) {
        flow.pulse(0.18, 'deflect');
        lastDeflects = defs;
      }
      if (!swimming) {
        const line = hunt.prompt(traveller.body());
        if (line) ui.prompt(line);
      }
    }
  }

  // What the world last sounded like. Under a sheet the world holds still, so its sound is held
  // at this, but the music must still be fed: a piece is only queued a few seconds ahead.
  let heard = null;
  function listen(dt) {
    if (heard && !loop.paused && !stepped) audio.update(heard, dt);
  }

  function draw(alpha, dt, immediate = loop.paused) {
    if (sheet === 'journal') {
      // Let temporal antialiasing settle, then keep the last presented canvas behind the page.
      if (!immediate && journalFrames >= 8) return listen(dt);
      journalFrames++;
      alpha = 1;
    }
    const me = traveller.body();
    if (sheet === 'journal' && me.form === 'dolphin') alpha = 1;
    const walking = traveller.form === 'human';
    // Photographs hold still: no kick or shake in them.
    const eye = mode === 'photo' ? camera.sample(alpha) : juice.apply(camera.sample(alpha));
    const submerged = me.form === 'dolphin';
    const daylight = clock.state();
    const alive = living.view(alpha, eye, daylight, submerged);
    const sky = submerged ? daylight : mystery.under(alive.sky);
    const strange = mystery.view();
    strange.meteor = Math.max(strange.meteor, alive.meteors);
    const shown = zoo ? zoo(simTime) : null;
    const photoMode = mode === 'photo';
    const saddleView = walking && camera.mode === 'eyes' && !photoMode;
    const mount = (camera.mode === 'eyes' && !walking && !photoMode) ? null : traveller.figure(alpha, living.life.wind);
    const wanderer = shown ? shown.wanderer : null;
    const feet = walking ? [traveller.walker.state.x, traveller.walker.state.y, traveller.walker.state.z] : null;
    const pose = traveller.pose(photoMode ? 1 : alpha);
    if (mode === 'title') {
      pose.flapPhase = titleTime * 1.4;
      pose.flapAmp = 0.14;
    }
    const picture = {
      camera: eye, submerged, calm, silverOar: submerged ? silverOar(simTime, land, me.x, me.z) : null, echo: submerged ? soundings.pulse : null,
      pose,
      bird: walking || submerged ? me : flight.state,
      sky,
      time: mode === 'title' ? titleTime : simTime,
      wake,
      immediate,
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
      saddleView,
      photoMode,
      playerSwing: 0,
      convergence: strange.convergence ?? 0,
      deepEye: submerged ? strange.deepEye : null,
      ecoVfx: submerged ? null : (alive.ecoVfx ?? living.vfx?.() ?? null),
      heightAt: (x, z) => {
        const h = land.heightAt(x, z);
        if (me.onDeck) {
          const d = wonders.deckAt?.(x, z, me.pos[1]);
          if (d) return Math.max(h, d.h);
        }
        return h;
      },
      // The ground under the eye and under the traveller (including elevated wonder decks).
      floor: Math.max(0, land.heightAt(eye.pos[0], eye.pos[2]), land.heightAt(me.x, me.z), me.onDeck ? me.onDeck.h : 0),
      hideBird: walking || submerged || Boolean(mount?.launching),
      playerPos: feet,
      ground: alive.ground,
      elements: alive.elements,
      omen: submerged ? null : strange,
      marks: submerged ? null : mystery.marks(eye.pos[0], eye.pos[2]),
      stones: submerged ? null : mystery.stonesNear(eye.pos[0], eye.pos[2]),
      caught: traveller.dark(),
      signs: submerged ? null : calls.signs(eye.pos),
      windwardBank: !submerged && calls.enabled ? calls.windwardBank : null,
      stars: submerged ? null : calls.stars(),
      flow: flow.value,
      sleeper: submerged ? null : { skeleton: sleeper.skeleton(), state: sleeper.state, enabled: sleeper.enabled },
    };
    hunt?.view(picture, alpha);
    renderer.render(picture);
    if (immediate || loop.paused || stepped) return;
    // Under a sheet the world holds still and so does its sound, but the music is still fed.
    if (sheet) return listen(dt);
    const weather = submerged ? { rain: 0, storm: 0, fire: 0 } : living.sounds(me);
    let ventDistance = 1000, ventPan = 0;
    if (submerged && nearestVent) {
      const dx = nearestVent.x - me.x, dy = nearestVent.y - me.y, dz = nearestVent.z - me.z;
      ventDistance = Math.hypot(dx, dy, dz);
      ventPan = (dx * eye.right[0] + dy * eye.right[1] + dz * eye.right[2]) / Math.max(ventDistance, 1);
    }
    const prog = mystery.progress?.() || { act: 1, converged: false };
    heard = {
      speed: me.speed, dive: me.tuck, flapping: me.flapEffort, agl: me.agl, height: me.pos[1],
      overWater: land.heightAt(me.pos[0], me.pos[2]) < 0, skim: me.skim, cloud: clamp((renderer.insideCloud || 0) * 1.6),
      bank: me.roll, timeOfDay: clock.hours, sunElevation: Math.asin(clamp(sky.sun[1], -1, 1)),
      biome: submerged ? 'lagoon' : region.biome || 'verdant', title: mode === 'title',
      form: me.form, surface: me.surface, flow: flow.value, ventDistance, ventPan,
      gust: submerged ? 0 : Math.min(1, windAt(me.pos[0], me.pos[1], me.pos[2], simTime, (x, z) => land.surfaceAt(x, z)).strength / 1.3),
      rain: weather.rain, storm: weather.storm, fire: weather.fire,
      dread: submerged ? (strange.deepEye?.active ? strange.deepEye.attention * 0.45 : 0) : strange.dread,
      hush: submerged ? 0 : mystery.hush,
      submerged,
      depth: submerged ? me.depth : 0,
      seaZone,
      gait: me.gait || 'stand',
      horsePhase: walking && !hunt?.wearing?.() ? (traveller.walker?.state?.phase ?? -1) : -1,
      act: prog.act,
      converged: prog.converged ? 1 : 0,
    };
    audio.update(heard, dt);
    if (mode === 'fly') hud();
    adapt(dt);
  }

  function marks(underwater = traveller.form === 'dolphin') {
    if (underwater) {
      const me = traveller.body();
      const targets = [...seaSites];
      const deepTarget = mystery.deepEyeTarget?.();
      if (deepTarget) targets.push({ ...deepTarget, found: !!mystery.deepEye?.calmed });
      return targets
        .filter((s) => {
          const pingUntil = Math.max(s.pingedUntil ?? -1, seaSitePingedUntil(s.id), soundings.pingedUntil(s.id));
          return !!wonders.found[s.id] || !!s.found || pingUntil > simTime;
        })
        .map((s) => {
          const found = !!wonders.found[s.id] || !!s.found;
          const pingUntil = Math.max(s.pingedUntil ?? -1, seaSitePingedUntil(s.id), soundings.pingedUntil(s.id));
          const pingStrength = pingUntil > simTime ? clamp((pingUntil - simTime) / 28, 0, 1) : 0;
          return {
            ...s,
            found,
            pinged: pingStrength > 0,
            pingStrength,
            sonarFade: found ? 1 : pingStrength,
            distance: Math.hypot(s.x - me.x, s.z - me.z),
            bearing: Math.atan2(s.x - me.x, me.z - s.z),
          };
        });
    }
    const p = traveller.body().pos;
    const list = [...wonders.list, wonders.whale, ...mystery.places(p[0], p[2]).map((s) => ({ ...s, pos: [s.x, 0, s.z] }))];
    if (sleeper.enabled && sleeper.pin?.found) list.push({ ...sleeper.pin, pos: [sleeper.pin.x, 0, sleeper.pin.z] });
    return list
      .map((w) => {
        const dx = w.pos[0] - p[0], dz = w.pos[2] - p[2];
        return { x: w.pos[0], z: w.pos[2], kind: w.kind, name: w.name, found: w.found, distance: Math.hypot(dx, dz), bearing: Math.atan2(dx, -dz) };
      })
      .filter((m) => m.distance < (m.kind === 'whale' && !m.found ? 6000 : 26000));
  }

  function hud() {
    const me = traveller.body();
    const submerged = me.form === 'dolphin';
    // The needle will not settle while the thing is about.
    const waver = submerged ? 0 : (Math.sin(simTime * 2.1) + Math.sin(simTime * 5.3) * 0.5) * 0.22 * mystery.presence;
    const horse = traveller.form === 'human';
    const wornBeast = hunt?.wearing?.() || null;
    // Past a gallop there are no more gaits, only names for how fast.
    const pace = hunt?.pace || me.pace || (!horse ? null : me.gait === 'stand' ? 'at rest' : me.speed > 343 ? 'outrunning sound' : me.speed > 150 ? 'storming' : me.speed > 60 ? 'flying' : me.speed > 26 ? 'flat out' : me.gait);
    const windVec = living.life.wind;
    const windYaw = !submerged && windVec ? Math.atan2(windVec[0], -windVec[1]) : null;
    ui.frame({
      yaw: me.yaw + waver,
      marks: marks(),
      height: me.pos[1],
      agl: me.agl,
      speed: me.speed,
      quiet: drifting || input.idle > 12,
      walking: horse,
      depth: submerged ? me.depth : null,
      pace,
      beast: wornBeast,
      stamina: wornBeast && hunt.stamina < 0.97 ? hunt.stamina : undefined,
      blown: wornBeast ? hunt.winded : false,
      windYaw,
      reticle: input.settings?.reticle ?? null,
      stick: input.stick ?? null,
    });
    const showStamina = me.form === 'bird'
      ? (me.breath < 0.97 ? me.breath : null)
      : wornBeast
        ? (hunt.stamina < 0.97 ? hunt.stamina : null)
        : (horse && (me.wind ?? 1) < 0.97 ? me.wind : null);
    const winded = me.form === 'bird' ? !!me.winded : wornBeast ? !!hunt.winded : false;
    ui.breath(showStamina, winded);
  }

  // Trade resolution for smoothness when the frame rate sags.
  function adapt(dt) {
    frameTimes.push(dt);
    if (frameTimes.length < 80) return;
    const sorted = frameTimes.splice(0).sort((a, b) => a - b);
    if (!autoQuality || document.hidden) return;
    // What to give up and when to take it back is decided in core/pace.js, where it can be
    // judged without a page. Here the window is measured and the answer applied.
    const { quality: scale, grassTarget, ...kept } = decide({ ...pace, quality, grassTarget: plants.grassTarget }, {
      typical: sorted[40], late: sorted[Math.floor(sorted.length * 0.95)], grass: plants.stats.grass,
    });
    Object.assign(pace, kept);
    plants.grassTarget = grassTarget;
    if (scale !== quality) {
      quality = scale;
      pace.resizes++;
      resize();
    }
  }

  const loop = createLoop({ update, draw });

  function lockPointer() {
    try {
      const asked = canvas.requestPointerLock?.();
      asked?.catch?.(() => {});
    } catch { /* keyboard flight still works */ }
  }

  const sound = () => audio.start().catch((e) => console.warn('No sound:', e.message));

  function begin(arg = false) {
    const inSea = arg === true || Boolean(arg && typeof arg === 'object' && arg.inSea);
    const resume = Boolean(arg && typeof arg === 'object' && arg.resume);
    // While the hunt is loading the choice is made: Take wing must not start today's game under it.
    if (mode !== 'title' || huntBusy) return;
    if (sheet) openSheet(null, false);
    mode = 'fly';
    sound();
    ui.title(false);
    ui.hud(true);
    let jumped = false;
    if (inSea) {
      // The home bay has a reef gate looking out over the shelf.
      land.update(10, 48, clock.state().key, { all: true, immediate: true });
      const floor = land.heightAt(10, 48);
      traveller.dive({ x: 10, y: Math.max(-11, floor + 3), z: 48, yaw: -0.21, pitch: -0.08, speed: 9 });
      living.relocate(10, 48);
      jumped = true;
    } else if (resume && savedSession) {
      restoreSession(savedSession);
      ui.clue();
      jumped = true;
    } else {
      ui.clue();
    }
    living.life.mercy = living.life.time + 60;
    input.wake();
    // The title never samples the keys, so whatever was pressed there is still waiting. None of
    // it was meant for the bird: a tap of F would set it down three ticks into the flight.
    input.clear();
    if (jumped) {
      camera.snap();
      traveller.aim(STEP);
      renderer.resetHistory();
    } else {
      camera.blend(0.9);
      traveller.aim(STEP);
    }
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

  function openSheet(next, resumePointer = true) {
    if (!sheet && next) restorePointer = document.pointerLockElement === canvas;
    if (sheet === 'journal' || next === 'journal') input.clear();
    sheet = next;
    journalFrames = 0;
    // The world is held under a sheet, so nothing would take a waiting line away: do it here.
    // The first tick after the sheet shuts asks again.
    if (next) ui.prompt(null);
    audio.setPaused(document.hidden || mode === 'photo' || !!sheet);
    if (next === 'journal') {
      survey.visit(traveller.body().pos, traveller.body().agl);
      saveSession();
    }
    ui.help(next === 'help');
    if (next === 'journal') {
      const body = traveller.body();
      const diveMarks = Object.entries(wonders.found)
        .filter(([id]) => id.startsWith('sea-'))
        .map(([id, entry]) => ({ ...entry, id, found: true }));
      const chartMarks = [
        ...Object.values(wonders.found),
        ...(wonders.revealedMarks?.() || []),
        ...mystery.sites.stones.filter((s) => mystery.read.includes(s.id)).map((s) => ({
          x: s.x, z: s.z, kind: s.id === mystery.read[0] ? 'heart' : 'stone',
          name: s.id === mystery.read[0] ? 'The first stone' : 'Standing stone',
        })),
        ...mystery.sites.figures.filter((f) => f.understood || mystery.understood.some((u) => u.id === f.id)).map((f) => ({
          x: f.x, z: f.z, kind: 'figure', name: FIGURES[f.type]?.title || 'Hill carving',
        })),
      ];
      if (mystery.read.length && mystery.firstStonePos && !chartMarks.some((m) => m.kind === 'heart')) {
        chartMarks.push({ x: mystery.firstStonePos[0], z: mystery.firstStonePos[1], kind: 'heart', name: 'The first stone' });
      }
      if (sleeper.enabled && sleeper.pin?.found) chartMarks.push(sleeper.pin);
      if (mystery.deepEye?.woken && (mystery.deepEye.x || mystery.deepEye.z)) {
        chartMarks.push({ x: Math.round(mystery.deepEye.x), z: Math.round(mystery.deepEye.z), kind: 'deepEye', name: 'The Deep Eye' });
      }
      ui.journal({
        pos: [...body.pos], yaw: body.yaw, clearance: body.agl, survey, track: log.track.slice(),
        flown: log.flown, walked: log.walked, swum: log.swum, deepest: log.deepest, lands: log.lands,
        stories: living.stories.slice(0, 30).map((s) => (s.x === undefined ? s : { ...s, text: `${s.text} ${whereFrom(s)}` })),
        signs: mystery.journal(), entries: Object.values(wonders.found).sort((a, b) => a.at - b.at),
        stars: calls.stars(),
        progress: mystery.progress?.() ?? null,
        huntSummary: hunt?.summary?.() ?? null,
        marks: chartMarks,
        seabed: body.form === 'dolphin' ? land.surveySeabed(body.x, body.z, body.yaw) : null,
        diveMarks, lastEcho: lastSeaEcho && simTime - lastSeaEcho.heardAt < 90 ? lastSeaEcho : null,
      });
    } else {
      ui.journal(null);
    }
    if (next) document.exitPointerLock?.();
    else {
      if (restorePointer && resumePointer && mode === 'fly') lockPointer();
      restorePointer = false;
    }
    input.wake();
  }

  // Photographs: the world holds still and the eye moves freely around the bird.
  const orbit = { yaw: 0, pitch: 0, distance: 14 };
  function repose() {
    camera.hold(traveller.pose(1), orbit, traveller.form === 'dolphin' ? null : standing(traveller.body().pos));
  }
  function setPhoto(on) {
    if (on) {
      mode = 'photo';
      openSheet(null, false);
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
    audio.setPaused(on || document.hidden);
    input.wake();
  }
  function shutter() {
    draw(1, STEP);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `fernweh-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
    audio.event('shutter');
    ui.toast('Photograph saved');
  }

  input.onKey((code) => {
    if (mode === 'title') {
      if (code === 'KeyH') openSheet(sheet === 'help' ? null : 'help');
      else if (code === 'Escape' && sheet) openSheet(null, false);
      else if (!sheet && (code === 'Enter' || code === 'Space')) begin();
      return;
    }
    sound();
    if (mode === 'photo') {
      if (code === 'KeyP' || code === 'Escape') setPhoto(false);
      else if (code === 'Enter') shutter();
      else if (code === 'BracketLeft' || code === 'BracketRight') {
        clock.hours = (clock.hours + (code === 'BracketLeft' ? -0.25 : 0.25) + 24) % 24;
      }
      return;
    }
    if (code === 'KeyP') setPhoto(true);
    else if (code === 'KeyJ' || (code === 'Tab' && sheet !== 'help')) openSheet(sheet === 'journal' ? null : 'journal');
    else if (code === 'KeyH') openSheet(sheet === 'help' ? null : 'help');
    else if (code === 'Escape') openSheet(null, false);
    else if (sheet) return;
    else if (code === 'KeyV') ui.toast({ chase: 'Following', eyes: 'Through your own eyes', wide: 'From afar' }[camera.cycle()]);
    else if (code === 'KeyN') {
      needle = !needle;
      ui.compass(needle);
      ui.toast(needle ? 'The compass returns' : 'No compass: go by the land');
    } else if (code === 'KeyM') {
      audio.setMuted(!audio.isMuted());
      ui.toast(audio.isMuted() ? 'Silence' : 'Sound returns');
    } else if (code === 'KeyI') {
      const inv = input.toggleInvert();
      ui.setSettings({ invert: inv });
      saveSettings();
      ui.toast(inv ? 'Pitch inverted' : 'Pitch restored');
    } else if (code === 'Minus' || code === 'Equal') {
      autoQuality = false;
      plants.grassTarget = 1;
      quality = clamp(quality * (code === 'Minus' ? 0.85 : 1.18), 0.4, 1.4);
      resize();
      ui.toast(`Picture ${Math.round(quality * 100)}%`);
    }
  });

  ui.onClose?.(() => openSheet(null));
  ui.onBegin(() => begin());
  ui.onSea(() => begin(true));
  ui.onContinue(() => begin({ resume: true }));
  ui.onHunt(() => startHunt().then(() => begin(), (e) => console.warn('The hunt did not load:', e.message)));
  ui.onDuel(() => startHunt({ duel: true }).then(() => begin(), (e) => console.warn('Air Duel did not load:', e.message)));
  canvas.addEventListener('click', () => {
    if (mode !== 'fly' || sheet) return;
    sound();
    if (document.pointerLockElement !== canvas) lockPointer();
  });
  let dragging = null;
  canvas.addEventListener('pointerdown', (e) => { if (mode === 'photo') dragging = [e.clientX, e.clientY]; });
  addEventListener('pointerup', () => { dragging = null; });
  // Without a locked pointer, dragging still turns your head on foot.
  canvas.addEventListener('pointermove', (e) => {
    if (mode !== 'fly' || traveller.form !== 'human' || document.pointerLockElement === canvas || !(e.buttons & 1)) return;
    traveller.dragLook(e.movementX, e.movementY, input.settings.invert);
  });
  addEventListener('pointermove', (e) => {
    if (mode !== 'photo' || !dragging) return;
    orbit.yaw += (e.clientX - dragging[0]) * 0.005;
    orbit.pitch = clamp(orbit.pitch - (e.clientY - dragging[1]) * 0.004, -1.35, 1.35);
    dragging = [e.clientX, e.clientY];
    repose();
  });
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'photo') return;
    e.preventDefault();
    orbit.distance = clamp(orbit.distance * Math.exp(e.deltaY * 0.0012), 2.5, 220);
    repose();
  }, { passive: false });
  addEventListener('resize', () => {
    resize();
    if (loop.paused) draw(1, STEP);
  });
  addEventListener('pagehide', () => {
    survey.save();
    saveSession();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      survey.save();
      saveSession();
    }
    audio.setPaused(document.hidden || mode === 'photo' || !!sheet);
  });

  resize();
  camera.update(STEP, flight.pose(1), flight.state, { title: mode === 'title', sunYaw: Math.atan2(clock.state().sun[0], -clock.state().sun[2]) });
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    loop.stop();
    document.getElementById('ui').textContent = 'The picture was lost. Reload the page to fly again.';
  });

  window.__fernweh = {
    ready: false,
    get hunt() { return hunt?.debug; },
    info() {
      const me = traveller.body();
      const b = me.form === 'dolphin' ? me : flight.state;
      const here = land.infoAt(me.pos[0], me.pos[2]);
      let near = 0;
      living.life.near(me.x, me.z, 400, (c) => { if (c.alive && c !== living.life.player && c.id !== 0) near++; });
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
      const q = flight.state.pos;
      land.update(q[0], q[2], clock.state().key, { all: true, immediate: true });
      wonderView.stream(q, true);
      living.relocate(q[0], q[2]);
      camera.snap();
      for (let i = 0; i < 90; i++) camera.update(STEP * 4, flight.pose(1), flight.state, { title: mode === 'title', sunYaw: Math.atan2(clock.state().sun[0], -clock.state().sun[2]) });
      renderer.resetHistory();
    },
    setMode(next) {
      if (next === 'photo') return setPhoto(true);
      mode = next;
      ui.title(next === 'title');
      ui.hud(next === 'fly');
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
    debug: { sleeper, giant: giantView, land, renderer, flight, clock, camera, wonders, audio, ui, plants, living, traveller, mystery, calls, signs, flow, juice, effects },
    // Cost of one 60 Hz frame (two ticks and a draw), waiting for the GPU each time.
    bench(frames = 90) {
      loop.pause(true);
      const px = new Uint8Array(4);
      const times = [];
      for (let i = 0; i < frames + 20; i++) {
        const t0 = performance.now();
        update(STEP);
        update(STEP);
        draw(1, STEP * 2, false);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (i >= 20) times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      return { median: Number(times[times.length >> 1].toFixed(2)), p95: Number(times[Math.floor(times.length * 0.95)].toFixed(2)), size: [canvas.width, canvas.height] };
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

  // The first picture is drawn complete, with every patch planted, before the curtain lifts.
  draw(1, STEP, true);
  if (stepped) loop.pause(true);
  if (mode === 'title') ui.title(true);
  else ui.hud(mode === 'fly');
  loop.start();
  ui.ready();
  window.__fernweh.ready = true;
}

boot().catch((e) => {
  console.error('Boot failed:', e.stack || e.message || e);
  ui.failed(String(e.message || e));
});
