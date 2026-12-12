import { createContext } from './gl/gl.js';
import { Renderer } from './render/renderer.js';
import { Bird, OtherBird } from './render/bird.js';
import { HorseView, OtherHorse } from './render/horse.js';
import { Dolphin } from './render/dolphin.js';
import { DolphinWake } from './render/dolphin-wake.js';
import { prepareGiantKelp } from './render/giant-kelp.js';
import { createGlassGarden } from './world/glass-garden.js';
import { createGardenContact } from './world/glass-garden-contact.js';
import { silverOar } from './world/oarfish.js';
import { Effects } from './render/effects.js';
import { Vegetation } from './render/vegetation.js';
import { WonderView } from './render/wonders.js';
import { loadHomeArch } from './render/home-arch.js';
import { groveSightline } from './shaders/grove.js';
import { CreatureView } from './render/creatures.js';
import { Elements } from './render/elements.js';
import { createLiving } from './life/living.js';
import { createCoop } from './net/coop.js';
import { createAbyssalEye } from './sim/abyssal-eye.js';
import { createChoirReefContact } from './world/choir-reef-contact.js';
import { seaObstacleAt } from './world/sea-sites.js';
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
import { SWIM_ENTRY } from './sim/swimming.js';
import { createLoop, STEP } from './core/loop.js';
import { decide, createHand } from './core/pace.js';
import { createSurvey } from './world/survey.js';
import { FIGURES } from './mystery/lore.js';
import { createProbe } from './core/probe.js';
import { createUi } from './ui/ui.js';
import { createTouch, forFingers } from './ui/touch.js';
import { createAudio } from './audio/audio.js';
import { createCalls } from './world/calls.js';
import { createSleeper } from './world/sleeper.js';
import { protectLandmarks } from './world/guarded.js';
import { EDITS_ON, UNBOUND } from './world/edits.js';
import { SleeperView } from './render/sleeper.js';
import { Signs } from './render/signs.js';
import { createFlow } from './sim/flow.js';
import { createJuice } from './view/juice.js';
import { clamp, smoothstep, V } from './core/math.js';
import { createRng, hashInts } from './core/rng.js';
import { readJson, writeJson, removeKey } from './core/storage.js';
import { createCapture } from './app/capture.js';
import { createSeaExploration } from './app/sea-exploration.js';
import { createEventRouter } from './app/events.js';
import { createMigration, crossingSky } from './app/migration.js';
import { createHarness } from './app/harness.js';

// What the journal calls the things that can take you.
const TAKERS = { wolf: 'The wolves', bear: 'A bear', eagle: 'An eagle', serpent: 'The thing in the deep', eye: 'The eye', fire: 'The fire', aurochs: 'The thundering herd', deer: 'The running herd', wizard: 'The other wizard' };
const THREATS = { wolf: 'Wolves have your scent', bear: 'The bear has seen you', eagle: 'An eagle is falling toward you', serpent: 'Something is rising beneath you' };

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('world');
const ui = createUi();
const breathe = () => new Promise((r) => setTimeout(r, 30));
// In the hand: fingers and nothing to hover with. A phone, a tablet. Decided once, by what the machine is.
const inHand = !!globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches;

// Where the traveller was when the page before this one was taken away, in this same tab: by a lost
// picture, or by a phone clearing a hidden page out of its memory (docs/mobile.md). Read once.
const LEFT = 'fernweh:left';
// Set by a title button that must open the page again under another address (Unbound, or back
// from it): the page that opens begins at once, as the button meant. Read once.
const BEGIN = 'fernweh:begin';
function pickUp(seed) {
  const left = readJson(LEFT, null, { session: true });
  removeKey(LEFT, { session: true });
  return left && left.seed === seed && left.at?.every(Number.isFinite) ? left : null;
}

async function boot() {
  const stepped = params.get('paused') === '1';
  // Was this page opened by a title button of the other address (reopen, below)? The word is
  // taken now and never left behind: a page that fails to wake, or is left before it has, must
  // not make the next one opened in this tab begin without its title.
  const reopened = !!readJson(BEGIN, 0, { session: true });
  removeKey(BEGIN, { session: true });
  // An invitation (?room=) names a companion's world: which one to wake in, and its hour.
  const coop = createCoop({ params, say: (text) => ui.toast(text) });
  if (params.has('room')) ui.loading('Looking for your companion', 0.14);
  const theirs = await coop.join();
  const seed = theirs ? theirs.seed : Number(params.get('seed') ?? 42) >>> 0;
  // A page taken away is picked up where it was. One taken from a companion's world is not: it
  // comes back the way the invitation brings anyone, at their hour and beside them.
  const kept = stepped || params.has('at') ? null : pickUp(seed);
  const left = theirs ? null : kept;

  // For finding one's way by the land alone: ?compass=0, or the N key.
  let needle = params.get('compass') !== '0';
  ui.compass(needle);
  ui.loading('Raising the mountains', 0.24);
  await breathe();
  // ?filter=0 draws as a GPU that will not blend float texels must, which is most phones.
  const gl = createContext(canvas, { filter: params.get('filter') !== '0' });
  // In the hand the sun's shadow maps are half as far across, as the picture they fall in is: a
  // quarter of their memory, and the same shadows at a phone's size (docs/mobile.md). ?shadows=N to judge.
  const renderer = new Renderer(gl, seed, { shadows: Number(params.get('shadows')) || (inHand ? 1024 : undefined) });
  // Where the time goes, written in a corner: ?perf=1 (src/core/probe.js).
  const probe = renderer.probe = createProbe(gl, canvas);
  if (params.get('perf') === '1') probe.enable(true, { overlay: true });
  const land = renderer.land;
  const clock = createClock(theirs ? theirs.hours : Number(params.get('time') ?? left?.hours ?? 17.9), { clearStart: !EDITS_ON });

  ui.loading('Finding a place to wake', 0.44);
  await breathe();
  const first = clock.state();
  // Home belongs to the seed. Lighting, a restored hour and an alternate starting
  // position must all leave the arch and every pin on an existing chart in place.
  let startAt;
  if (!theirs && params.get('at')) {
    const [x, y, z, yaw = 0] = params.get('at').split(',').map(Number);
    if ([x, y, z, yaw].every(Number.isFinite)) startAt = { x, y, z, yaw };
  }
  // The editors have their own saved cuts and protected ground tied to the
  // original survey, including their explicit starting hour and coordinates.
  const spawn = theirs ? theirs.spawn : EDITS_ON ? startAt ?? findSpawn(land, first.sun)
    : findSpawn(land, createClock().state().sun);

  ui.loading('Scattering wonders', 0.66);
  await breathe();
  const wonders = new Wonders(land, seed, spawn, { persist: !stepped, editor: EDITS_ON });
  const homeArch = wonders.list.find(w => w.id === 'home-arch');
  const revealEnabled = params.get('reveal') !== '0';
  // Survey the lands around the waking place now, so nothing stalls the first flight.
  for (let i = 0; i < 25; i++) wonders.explore(spawn.x, spawn.z);
  // A page taken away is picked up where it was; the world itself wakes as it always does.
  const departure = startAt ?? (params.has('zoo') ? spawn
    : left ? { x: left.at[0], y: left.at[1], z: left.at[2], yaw: left.at[3] } : wonders.departure);
  land.update(departure.x, departure.z, first.key, { all: true, immediate: true });
  const flight = createFlight(land);
  flight.place(departure);
  const camera = createCamera(land, { aimedSpells: EDITS_ON });
  const input = createInput(canvas);
  // Thumbs on glass, where there are no keys (src/ui/touch.js). On a held picture they move the eye.
  const touch = createTouch({
    canvas, input, root: document.getElementById('ui'),
    onFinger: (e) => probe.input(e.timeStamp),
    onOrbit(dx, dy, nearer) {
      photo.nudgeOrbit(dx, dy, nearer);
    },
  });
  const audio = createAudio({ seed, music: params.get('music') });
  const [bird, horse, dolphin, coastalArch] = await Promise.all([
    Bird.load(gl), HorseView.load(gl), Dolphin.load(gl),
    seed === 42 ? loadHomeArch().catch(error => { console.warn('Using the seeded arch:', error); return null; }) : null,
  ]);
  renderer.dolphin = dolphin;
  renderer.dolphinWake = new DolphinWake(gl, seed);
  const effects = new Effects(gl, bird, land, seed);
  let mode = params.get('mode') || (stepped || left ? 'fly' : 'title');
  // A solo journey has its own approach to the listening stone. Invitations
  // share a world, and the playgrounds retain their own combat rules.
  const story = !params.has('hunt') && !EDITS_ON && !params.has('zoo') && !params.has('room') && !params.has('roam') && !startAt
    && (mode === 'title' || left?.journey || params.has('campaign'));
  const groveGap = groveSightline(homeArch.pos);
  renderer.ground.groveGap = groveGap;
  const plants = new Vegetation(gl, land, groveGap, renderer.noise.detail, story);
  const wonderView = new WonderView(gl, wonders, land, seed, coastalArch);
  const creatureView = new CreatureView(gl);
  renderer.solids.push(plants, wonderView, creatureView, bird, horse);
  if (params.has('zoo')) await creatureView.loadWizard();
  const zoo = params.has('zoo') ? makeZoo(departure, (x, z) => land.surfaceAt(x, z)) : null;
  renderer.veils.push(wonderView.veil());
  renderer.overlays.push(effects, new Elements(gl));
  wonderView.stream(flight.state.pos, true);

  ui.loading('Waking the creatures', 0.88);
  await breathe();
  const traveller = createTraveller({ land, flight, camera, effects, seed });
  const living = createLiving({
    gl, seed, spawn, audio, held: coop.held,
    seafloor: (x, z) => land.heightAt(x, z),
    iceDraft: (x, z) => land.iceDraftAt(x, z),
    reefAt: (x, y, z) => seaObstacleAt(seed, x, y, z, land),
    onStory: (s) => witness(s),
    onCaught: (by, attacker) => {
      // In the Crossing even a stampede spends hearts. Only the last
      // wound invokes the traveller's full capture and waking sequence.
      if (migration?.survive(traveller.body(), !!flight.state.spinDir, attacker)) {
        living.life.mercy = living.life.time + 5;
      } else traveller.seize(by);
    },
    onDanger: (by) => danger(by),
    onMoment: (text) => { if (mode === 'fly' && !sheet && traveller.form !== 'dolphin') ui.toast(text); },
  });
  // A spell can change both the coast on the chart and the scars left by fire.
  // Keep those records with Unbound's edits, leaving Take wing's existing keys intact.
  const worldKey = UNBOUND ? `fernweh:unbound:${seed}` : `fernweh:${seed}`;
  const talesKey = `${worldKey}:tales`;
  if (!stepped) {
    const savedTales = readJson(talesKey, []);
    if (Array.isArray(savedTales)) living.stories.push(...savedTales);
    const savedBurns = readJson(`${talesKey}:burns`, []);
    if (Array.isArray(savedBurns)) for (const k of savedBurns) living.fire.scars.add(k);
  }
  coop.attach({
    living, clock, wonders, traveller, flight, seed, spawn,
    // The hour was taken whole from a companion: the land is lit for it at once.
    onSkyJump: () => {
      const b = traveller.body();
      land.update(b.x, b.z, clock.state().key, { all: true, immediate: true });
      renderer.resetHistory();
    },
  });
  // The companion and mare get independent poses on the player's geometry.
  let otherBird = null, otherHorse = null;
  function bringHorse() {
    if (!otherHorse) renderer.solids.push(otherHorse = new OtherHorse(gl, horse));
  }
  function bringCompany() {
    bringHorse();
    if (!otherBird) renderer.solids.push(otherBird = new OtherBird(bird, 'friend'));
  }
  if (coop.active) bringCompany();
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
  mystery.attach(sleeper);
  protectLandmarks({ land, seed, spawn, wonders, sleeper });   // under ?edits: what no cast may cut or bury
  // Seeded home sites use the original survey. At departure the journal and local animals
  // need the habitat under the bird, including when the player opens the book immediately.
  living.habitat.update(departure.x, departure.z, true);
  const giantView = new SleeperView(gl, land, seed);
  renderer.solids.push(giantView);
  renderer.veils.unshift(giantView.veil());
  renderer.solids.push(new StonesView(gl));
  // Calm: no camera shake or kicks, by the address or the system's reduced-motion setting.
  const calm = params.get('calm') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  camera.calm = calm;
  const juice = createJuice({ calm, onCue: (name, data) => effects.cue(name, data) });
  const flow = createFlow();
  const soundings = createEcholocation(land, seed);
  const abyssalEye = createAbyssalEye(seed, land);
  const glassGarden = createGlassGarden(seed, land);
  const gardenContact = createGardenContact();
  const choirContact = createChoirReefContact();
  const calls = createCalls({ land, seed, wonders, sites: mystery.sites, mystery, persist: !stepped, clues: sleeper.clues });
  const signs = new Signs(gl, land, seed);
  // ?hunt preloads Hunt mode from the address bar; &duel=1 adds a rival to it.
  let hunt = null;
  if (params.has('hunt') && !coop.active && !UNBOUND) {
    const [{ createHunt }, duel] = await Promise.all([
      import('./hunt/index.js'), params.get('duel') === '1' ? import('./hunt/duel.js') : null,
      creatureView.loadWizard(),
    ]);
    const notices = Object.create(ui, { toast: { value: (text) => ui.toast(input.touch ? forFingers(String(text), shape()) : text) } });
    hunt = createHunt({
      seed, land, living, traveller, flight, camera, mystery, effects, juice, audio, ui: notices, calm, recordTale,
      onFlowEvent: (name, data) => { happened.push([name, data]); juice.event(name, data); },
    });
    input.enableHunt();
    ui.hunt(true);
    if (duel) {
      hunt.attachDuel(duel.createDuel);
      renderer.solids.push(new OtherBird(bird));
    }
  }
  // Unbound: the mode that holds the god powers and the fighting (src/unbound/index.js), made
  // below once everything it is handed exists. Without ?unbound=1 none of it is fetched and
  // this stays null. Everything it does to the game it does through the few calls on this one
  // name; docs/unbound.md lists them.
  let unbound = null;
  // ?sandbox: the blade that cuts the land (src/spell/sandbox.js). Without the flag none of it is
  // fetched. A companion's land is not this page's to cut: the list of edits is one page's own.
  // Unbound has the blade too, and on hooves and on foot as well as on the wing.
  const spells = (params.has('sandbox') || UNBOUND) && !coop.active ? (await import('./spell/sandbox.js')).createSandbox({
    gl, canvas, land, renderer, calm, greet: !UNBOUND,
    free: () => mode === 'fly' && !sheet && !traveller.caught && (traveller.form === 'bird' || (UNBOUND && traveller.form === 'human')) && !coop.company && !unbound?.busy(),
    drop: () => input.takeLook(), say: (line) => say(line), toast: (text) => ui.toast(text),
    feel: (name, data) => juice.event(name, data), sound: (name, data) => audio.event(name, data),
    startle: (x, z, r) => living.life.quake(x, z, r),
    pushBird: (dx, dy, dz) => flight.push(dx, dy, dz),
    time: () => simTime,
    wind: () => clock.wind,
  }) : null;
  renderer.veils.push(signs);
  renderer.overlays.unshift(signs.overlay());   // crisper moving leaves, birds and motes
  flight.lifts = (x, y, z) => {
    let lift = calls.lift(x, y, z) + sleeper.lift(x, y, z);
    const wh = wonders.whale?.pos;
    if (wh) {
      const wd = Math.hypot(x - wh[0], y - wh[1], z - wh[2]);
      if (wd < 180) lift += 14 * smoothstep(180, 35, wd);
    }
    return lift;
  };
  // What the bird and the tailwind cannot pass through: the wonders, and the giant.
  const standing = (p) => wonders.obstacles(p).concat(sleeper.obstacles(p));
  let happened = [];              // what the sim did this tick, for the tailwind
  const chance = createRng(hashInts(seed, 0xa4a));
  let dangerAt = -99;
  let changedAt = -99;
  let changes = 0;
  let echoAt = -99;
  let whaleSparkAt = -99;

  let sheet = null;               // 'journal' | 'help'
  let journalFrames = 0, restorePointer = false;
  let simTime = 0, titleTime = 0;
  const crossings = [];
  let fade = stepped ? 1 : 0;
  let flash = 0;
  // A phone's screen has more pixels than a phone can fill sixty times a second (docs/mobile.md). In the
  // hand the picture begins at two of the screen's pixels to each of the page's, may grow to all of
  // them if the machine proves it has the room, and may shrink as far as one to one.
  const dense = devicePixelRatio || 1;
  let quality = Number(params.get('quality') ?? (inHand ? Math.min(1, 2 / dense) : 1));
  let autoQuality = !params.has('quality');
  const hand = inHand ? createHand({ floor: clamp(1 / dense, 0.34, 0.5) }) : null;
  let drifting = false;
  const frameTimes = [];
  const pace = { steady: 0, meadowSteady: 0, ceiling: 1, since: 0, climbed: false, resizes: 0 };
  let reading = false;            // there is something here to read
  const trail = [];
  const wake = new Float32Array(24 * 4);
  let wakeTimer = 0;

  // What the journal remembers about this flight.
  const log = { flown: 0, walked: 0, swum: 0, deepest: 0, track: [], lands: [], trackTimer: 0 };
  const survey = createSurvey(living.habitat, stepped ? null : `${worldKey}:coast`);
  const region = { biome: null, name: '', candidate: null, held: 0, timer: 0 };
  const gates = { count: 0, since: 99 };
  const sea = createSeaExploration({
    seed, land, camera, traveller, wonders, living, abyssalEye, glassGarden,
    renderer, audio, ui, log, getSheet: () => sheet, getSimTime: () => simTime,
  });
  let migration = story ? createMigration({
    seed, persist: !stepped, land, wonders, mystery, calls, traveller, flight, camera, input, audio, juice, living, effects, recordTale, calm, bringDragon,
    onDriven() { dangerAt = -99; ui.warn(''); },
  }) : null;
  async function bringDragon() {
    const [{ Dragon }, { mountainRig }] = await Promise.all([
      import('./render/dragon.js'), import('./render/dragon-pose.js'),
    ]);
    const dragon = await Dragon.load(gl);
    const rig = mountainRig(dragon.header);
    if (migration) {
      renderer.solids.push(dragon);
      renderer.overlays.push(dragon.fire);
    }
    return rig;
  }
  if (migration) {
    const [{ HollowView }, hart, mantles] = await Promise.all([
      import('./render/hollow.js'), import('./render/hart.js').then(m => m.HartView.load(gl)),
      import('./render/mantle.js').then(m => m.Mantles.load(gl, horse, bird, creatureView)), creatureView.loadWizard(),
    ]);
    const hollow = new HollowView(gl, hart);
    bringHorse();
    renderer.solids.push(hollow, hart, mantles);
    renderer.overlays.push(hollow.overlay());
  }
  ui.journey(migration?.state, calm);

  function resize() {
    journalFrames = 0;
    const w = Math.max(innerWidth, 16), h = Math.max(innerHeight, 16);
    const budget = 2560 * 1440 * 0.9;
    const baseRatio = Math.min(devicePixelRatio || 1, Math.sqrt(budget / (w * h)));
    const maxScale = Math.max(1, quality);
    const maxW = Math.max(16, Math.round(w * baseRatio * maxScale));
    const maxH = Math.max(16, Math.round(h * baseRatio * maxScale));
    if (canvas.width !== maxW || canvas.height !== maxH || renderer.maxWidth !== maxW || renderer.maxHeight !== maxH) {
      canvas.width = maxW;
      canvas.height = maxH;
      renderer.resize(maxW, maxH);
    }
    renderer.setScale(quality / maxScale);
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

  function keepTales() {
    if (stepped) return;
    writeJson(talesKey, living.stories.slice(0, 40));
    writeJson(`${talesKey}:burns`, [...living.fire.scars]);
  }

  function recordTale(story) {
    living.stories.unshift(story);
    if (living.stories.length > 60) living.stories.length = 60;
    keepTales();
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
    crossings.length = 0;
    const from = [...traveller.body().pos];
    const where = region.name || 'the open country';
    const retry = migration?.recover();
    const a = chance() * Math.PI * 2, d = 2900 + chance() * 1700;
    const x = retry ? retry.x : from[0] + Math.cos(a) * d, z = retry ? retry.z : from[2] + Math.sin(a) * d;
    // With a companion the hour is the one you share, and stays.
    const later = 1.5 + chance() * 2;
    if (!retry && !coop.company) clock.hours = (clock.hours + later) % 24;
    const sky = clock.state();
    land.update(x, z, sky.key, { all: true, immediate: true });
    traveller.wake({ x, y: land.surfaceAt(x, z) + 380, z, yaw: retry?.heading ?? Math.atan2(sky.sun[0], -sky.sun[2]), pitch: -0.05, speed: 43, ...retry });
    if (retry?.form) {
      traveller.arrive(x, z, retry.heading, { quiet: true });
      migration.ground(retry);
    }
    effects.clear();
    trail.length = 0;
    wonderView.stream(flight.state.pos, true);
    living.relocate(x, z);
    renderer.resetHistory();
    audio.event('wake', {});
    if (retry) {
      living.life.mercy = living.life.time + 30;
      ui.wake('The Singer calls you back.');
      return;
    }
    ui.wake('You wake on the wing, somewhere else.');
    recordTale({ title: 'Taken', text: `${TAKERS[by] || 'Something'} had you, near ${where}. You woke on the wing, far from there.`, x: Math.round(from[0]), z: Math.round(from[2]), saw: true });
  }

  const events = createEventRouter({
    land, flight, camera, traveller, plants, mystery, effects, juice, audio, ui,
    gates, chance,
    getMode: () => mode,
    getSheet: () => sheet,
    pushHappened: (name, data) => happened.push([name, data]),
    addFlash: (amount) => { flash = Math.max(flash, amount); },
    onTransform: (data) => {
      changedAt = simTime;
      changes++;
      flash = Math.max(flash, 0.22);
      if (data.to === 'dolphin') {
        sea.clearEcho();
        effects.clear();
      } else if (sea.resetOnSurface()) {
        effects.clear();
      }
    },
    onSplash: (data) => {
      if (crossings.length === 4) crossings.shift();
      crossings.push({ ...data, time: simTime });
    },
    wakeElsewhere,
  });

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

  // The line that says what there is to do. Where thumbs are the hands, a line that names a key
  // names the thing under the thumb instead (src/ui/touch.js).
  function shape() {
    if (migration) {
      const c = migration.state;
      if (c.choice) return 'oath';
      if (migration.onFoot()) return c.done.hart ? 'shifter' : 'keeper';
      if (traveller.form === 'human') {
        if (!c.done.stone) return 'rider';
        return c.hart?.variant || c.wyrm?.active || c.predator ? 'knight' : 'steed';
      }
      if (traveller.form === 'bird' && !traveller.swoop) {
        if (c.done.home && input.touch && !c.fight) {
          const [x, , z] = flight.state.pos;
          if (land.heightAt(x, z) <= SWIM_ENTRY) return 'tidal';
        }
        return c.done.gate ? 'singer' : 'bird';
      }
    }
    if (traveller.form === 'human' || traveller.form === 'dolphin') return traveller.form;
    if (traveller.swoop) return 'swoop';
    const [x, , z] = flight.state.pos;
    return input.touch && land.heightAt(x, z) <= SWIM_ENTRY ? 'sea' : 'bird';
  }
  const told = { line: null, as: '', said: null };
  function say(line) {
    if (!line || !input.touch) return ui.prompt(line);
    const as = shape();
    if (line !== told.line || as !== told.as) Object.assign(told, { line, as, said: forFingers(line, as) });
    ui.prompt(told.said);
  }

  function prompts(me) {
    reading = false;
    if (mode !== 'fly' || sheet || traveller.caught) return say(null);
    if (migration && !traveller.swoop && !traveller.landing && (migration.busy || mystery.phase === 'quiet')) {
      const line = ui.guide(migration.state, me, input, land.heightAt(me.x, me.z));
      if (line != null) return ui.prompt(line);
    }
    if (me.form === 'dolphin') {
      if (me.surfacing) return say('Rising to the surface');
      if (simTime - changedAt >= 12) return say(null);
      return say(input.usingPad
        ? 'Left stick steer  ·  LT / RT sprint  ·  A rise  ·  View / Back sound  ·  B surface'
        : 'S dive  ·  W rise  ·  Shift sprint  ·  R sound ahead  ·  F surface');
    }
    // Under the eye, coming down is what it asks: it has the word, and never 'pull out'.
    if (traveller.swoop) return say(mystery.phase === 'watching' ? mystery.prompt(me) : 'F — pull out');
    const hunted = simTime - dangerAt < 10;
    const strange = mystery.prompt(me);
    if (strange) {
      reading = strange.includes('read');
      return say(strange);
    }
    if (traveller.form === 'human') {
      if (migration?.onFoot()) {
        if (hunted) return ui.prompt(input.touch ? 'Horse, then Fly' : input.usingPad ? 'B twice to take wing' : '1   ·   Take wing');
        return say(null);
      }
      if (hunted) return say('F — take wing');
      // After any danger: the one thing the Sleeper, stirring, asks of hooves by its head.
      const asked = sleeper.prompt(me);
      if (asked) return say(asked);
      return say(simTime - changedAt < 10 && changes < 4 ? 'F take wing  ·  W run  ·  Shift gallop  ·  Space leap  ·  R call' : null);
    }
    if (traveller.form === 'bird' && changes < 2 && !drifting && me.agl < 100 && land.heightAt(me.x, me.z) < -4) {
      return say('F — plunge into the sea');
    }
    const low = traveller.form === 'bird' && changes < 2 && !drifting && me.agl < 40 && me.speed < 80 && land.heightAt(me.x, me.z) > 0.4;
    say(low ? 'F — set down and run  (hold Shift to keep your speed, S to halt)' : null);
  }

  function update(dt) {
    // An open sheet holds the world still. Under the help sheet the keys are still read and
    // let go, as they were when the world went on beneath it, so none waits for it to close.
    // With a companion the world is not one traveller's to hold: it goes on under the sheet,
    // with nobody at the controls.
    const away = mode === 'photo' || !!sheet;
    if (away && !coop.company) {
      if (sheet && migration) {
        const page = input.sample(dt, { journey: true, book: true });
        if (page.pageAction) input.key(page.pageAction);
        else if (page.lookY) ui.scrollSheet(sheet, page.lookY * 560 * dt);
      } else if (sheet === 'help') input.sample(dt);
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
    if (unbound?.frozen(dt)) return;
    if (migration?.frozen(dt)) return;
    simTime += dt;
    while (crossings.length && simTime - crossings[0].time > 7) crossings.shift();
    fade = Math.min(1, fade + dt / 2.6);
    const controls = readControls(dt, away);
    if (!controls) return;

    // A landing can change bodies within a tick. Every system after movement
    // sees the same arrival and departure, even if combat initiates a retry.
    const step = advanceTraveller(dt, controls);
    const { sky, climate } = explore(dt, step);
    stepLife(dt, step, sky, climate, away);
    frameCamera(dt, step, sky);
    deliverEvents(dt, step);
    tailwind(dt, step);
    const { me, swimming } = step;
    if (!away) prompts(me);
    if (hunt && mode === 'fly' && !swimming) {
      hunt.after(dt);
      const line = hunt.prompt(traveller.body());
      if (line) say(line);
    }
    if (unbound && mode === 'fly') {
      unbound.after(dt);
      const line = unbound.prompt();
      if (line) say(line);
    }
    const marked = spells?.each();
    if (marked) say(marked);
  }

  function readControls(dt, away) {
    const walking = traveller.form === 'human';
    let cmd = input.sample(dt, { freeLook: walking, swimming: traveller.form === 'dolphin', journey: !!migration });
    if (cmd.pageAction) {
      input.key(cmd.pageAction);
      return;
    }
    let look = walking ? input.takeLook() : [0, 0];
    if (mode !== 'fly' || away) {
      cmd = { ...cmd, x: 0, y: 0, flap: false, dive: false, jump: false, run: false, transform: false, rollLeft: false, rollRight: false, sing: false, lookX: 0, lookY: 0, glance: null };
      look = [0, 0];
    }
    const drift = traveller.form === 'bird' && !stepped && !migration?.busy && (away || input.idle > 45);
    if (drift && !drifting && mode === 'fly' && !away) ui.toast('The wind takes you');
    drifting = drift;
    if (drift) cmd = { ...flight.autopilot(simTime), hurry: cmd.hurry, transform: cmd.transform };
    if (hunt && mode === 'fly' && traveller.form !== 'dolphin') cmd = hunt.input(cmd, dt);
    if (unbound && mode === 'fly') cmd = unbound.input(cmd, dt, look);
    if (migration && mode === 'fly') cmd = migration.command(cmd, dt);
    return { cmd, walking, look, drift };
  }

  function advanceTraveller(dt, { cmd, walking, look, drift }) {
    const was = traveller.body();
    const previous = [...was.pos];
    // When stepping, the collision texels are refreshed every tick so runs repeat exactly.
    if (loop.paused) {
      land.fine.update(previous[0], previous[2], true);
      land.wide.update(previous[0], previous[2], true);
    }
    const abyssReady = Boolean(renderer.undersea?.oculusReady);
    glassGarden.step(was);
    camera.swimGarden = gardenContact(glassGarden.roots, renderer.undersea?.garden.ribs, was.pos);
    camera.swimMantle = was.form === 'dolphin' && abyssReady ? abyssalEye.view : null;
    const reefArt = renderer.undersea?.oculus.reef;
    const reef = choirContact(reefArt?.contactData, camera.swimMantle, reefArt?.ridgeContacts, reefArt?.gill?.contactData);
    camera.swimReef = reef;
    traveller.update(dt, cmd, {
      mantle: camera.swimMantle, gardenContact: camera.swimGarden, reef,
      foldedPosition: was.form === 'dolphin' ? abyssalEye.retrace(simTime) : null,
      look, simTime,
      locked: document.pointerLockElement === canvas,
      blockers: walking ? solidsAround(was) : [],
      obstacles: was.form === 'bird' ? standing(previous) : [],
    });
    migration?.after();
    const me = traveller.body();
    const human = traveller.form === 'human';
    const swimming = traveller.form === 'dolphin';
    if (swimming && me.y <= -115) {
      const sightline = camera.sample(1);
      sightline.aspect = renderer.width / Math.max(1, renderer.height);
      abyssalEye.step(dt, me, sightline, simTime, abyssReady && mode === 'fly' && !sheet, sea.hearAbyss, !!reefArt?.loaded, reef, reefArt);
    } else if (abyssalEye.view) abyssalEye.reset();
    return { cmd, drift, previous, was, me, human, swimming, reef };
  }

  function explore(dt, { cmd, previous, was, me, human, swimming, reef }) {
    const climate = land.infoAt(me.pos[0], me.pos[2]);
    clock.advance(dt, { hurry: cmd.hurry && !coop.company, climate });   // the sun is not one companion's to hurry
    const sky = clock.state();
    const moved = V.dist(previous, me.pos);
    if (swimming) {
      sea.explore(me, climate);
      wonders.moveWhale(dt);
    } else {
      wonders.update(dt, me, previous);
      watchRegion(dt, climate);
    }
    if (moved < 20) log[swimming ? 'swum' : human ? 'walked' : 'flown'] += moved;
    log.trackTimer -= dt;
    if (log.trackTimer <= 0) {
      log.trackTimer = 2.5;
      survey.visit(me.pos, me.agl);
      log.track.push([me.pos[0], me.pos[2], me.form]);
      if (log.track.length > 900) log.track.shift();
    }
    if (swimming || soundings.pulse || was.form === 'dolphin') {
      soundings.update(dt, cmd.sing && mode === 'fly' && !sheet, me, sea.sites, camera.right, sea.hearSounding, wonders.found, simTime, sky.night, abyssalEye.view, renderer.undersea?.garden.ribs ? glassGarden : null, reef);
    }
    return { sky, climate };
  }

  function stepLife(dt, { cmd, drift, was, me, human, swimming }, sky, climate, away) {
    // In the world to be seen: by a companion always, by the creatures only while at the controls.
    const present = (mode === 'fly' || mode === 'photo') && !traveller.caught;
    const active = present && !swimming && !away;
    // During a challenge the Hollow has driven off the ordinary hunters.
    // A serpent cannot grab the dolphin mid-answer or a wolf during the vigil.
    living.update(dt, { body: me, sky, immediate: loop.paused, present: present && !away && !migration?.busy });
    coop.update(dt, { me, present });
    if (swimming && me.swimming) renderer.dolphinWake.update(dt, traveller.pose(1), simTime, sky.night, land, living.life);
    else if (was.form === 'dolphin' && was.swimming) renderer.dolphinWake.clear();
    if (mode === 'fly' && !away) migration?.update(dt, me, {
      sing: !!cmd.sing, spell: !!cmd.spell, spin: !!flight.state.spinDir, caught: !!traveller.caught, quiet: mystery.phase === 'quiet' && !drift,
    });
    // The wandering eye has its own long vigil. Do not start that second
    // demand for silence over the story's stone or the returning family.
    const visiting = !migration || (migration.state.done.home && !migration.state.run);
    mystery.update(dt, { body: me, sky, active: active && !migration?.busy, visiting });
    if (active && !migration?.busy) mystery.sing(dt, me);
    sleeper.update(dt, me, { calling: !!me.singing, sunUp: sky.sun[1], active });
    for (const [name, data] of sleeper.drain()) events.giant(name, data);
    if (!swimming) wonderView.updateFlocks(dt, me, simTime);
    if (!swimming) effects.update(dt, traveller.pose(1), human ? { pos: me.pos, yaw: me.heading, speed: me.speed, roll: 0, skim: 0, boost: 0, agl: me.agl, run: me.run, skid: me.skid, feet: me.y } : flight.state, climate, sky.night);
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
  }

  function frameCamera(dt, { cmd, me, human, swimming }, sky) {
    if (mode === 'photo') photo.repose();
    else {
      const aim = {
        title: mode === 'title', sunYaw: Math.atan2(sky.sun[0], -sky.sun[2]),
        solids: swimming ? [] : wonders.obstacles(camera.pos), focus: human ? mystery.focus(me) : null,
        foe: hunt?.foe() ?? null,
        arch: revealEnabled && !hunt && !unbound && !migration?.busy && me.form === 'bird' && !traveller.landing && !traveller.launch &&
          mode === 'fly' && canvas.width >= canvas.height && !drifting &&
          !cmd.dive && Math.max(Math.abs(cmd.x), Math.abs(cmd.y)) < 0.42 && !cmd.lookX && !cmd.lookY
          ? homeArch?.pos : null,
      };
      if (human) migration?.frameGround(aim);
      // Unbound may say what the eye should keep in the picture (a foe, softly: never a lock).
      unbound?.aim(aim, dt);
      traveller.aim(dt, aim);
    }
  }

  function deliverEvents(dt, { cmd, me, swimming }) {
    flash = Math.max(0, flash - dt * 0.9);
    for (const [name, data] of [...flight.drain(), ...wonders.drain()]) {
      if (name === 'discover' && Number.isFinite(data.depth)) calls.seaFind(data);
      events.handle(name, data);
    }
    for (const [name, data] of traveller.drain()) events.travel(name, data);
    for (const [name, data] of mystery.drain()) events.mysterious(name, data);
    if (!swimming) calls.update(dt, me, simTime, !migration?.busy && !migration?.state.run);
    for (const [name, data] of calls.drain()) events.called(name, data);
    // Diegetic resonant World Calling (R) outside Hunt/Sea: sends a soft light-ripple across the
    // land and draws a subtle panned harmonic answer from the nearest unfound wonder or stone.
    if (mode === 'fly' && !hunt && !migration?.busy && (!migration || me.form === 'bird') && !swimming && !sheet && !traveller.caught && cmd.sing && simTime - echoAt > 3.2) {
      echoAt = simTime;
      let nearest = null, bestD = 3200;
      for (const m of marks(false)) {
        if (!m.found && m.kind !== 'heart' && m.distance > 35 && m.distance < bestD) { bestD = m.distance; nearest = m; }
      }
      let pan = 0, resonance = 0;
      if (nearest) {
        const eye = camera.sample(1);
        const dx = nearest.x - me.x, dz = nearest.z - me.z, flat = Math.hypot(dx, dz) || 1;
        pan = clamp((dx * eye.right[0] + dz * eye.right[2]) / flat, -1, 1);
        resonance = clamp(1 - bestD / 3200, 0.25, 1);
      }
      juice.event('worldEcho', { reach: 320 });
      audio.event('worldEcho', { pan, resonance, distance: nearest?.distance ?? null });
    }
  }

  function tailwind(dt, { me, human, swimming }) {
    // Shimmering stardust slipstream motes when soaring close alongside the Sky Whale.
    if (!calm && mode === 'fly' && !swimming && !human && wonders.whale?.pos && simTime - whaleSparkAt > 0.25 && V.dist(me.pos, wonders.whale.pos) < 170) {
      whaleSparkAt = simTime;
      effects.answer('slipstream', { x: me.x, y: me.y, z: me.z, yaw: me.yaw, speed: me.speed, form: me.form });
    }
    // Tailwind: built from how the body moves and what just happened; the wings read it next tick.
    const body = traveller.body();
    const nearTrees = !swimming && !human && body.agl < 55 && body.speed > 42 ? plants.trunksNear(body.x, body.z, 22) : null;
    const whale = !swimming && !human && wonders.whale?.pos ? { x: wonders.whale.pos[0], y: wonders.whale.pos[1], z: wonders.whale.pos[2] } : null;
    flow.update(dt, body, {
      clearance: (x, y, z) => y - Math.max(land.surfaceAt(x, z), 0),
      water: (x, z) => land.heightAt(x, z) < 0, solids: swimming ? [] : standing(body.pos), trees: nearTrees, events: happened,
      light: calls.light, wake: calls.stars().creature, whale,
    });
    happened = [];
    for (const [name, data] of flow.drain()) { juice.event(name, data); audio.event(name, data); }
    flight.state.flow = flow.value;
    juice.update(dt, body, flow.value);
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
    if (unbound && mode === 'fly') unbound.eye(eye, alpha, dt);
    // A picture taller than it is wide would see the land through a slit. It keeps the width of view
    // a square one has, and sees more above and below instead.
    const tall = canvas.height / canvas.width;
    if (tall > 1) eye.fov = Math.min(1.95, 2 * Math.atan(Math.tan(eye.fov / 2) * tall));
    touch.update(shape(), !!hunt, reading, mode === 'fly' && !sheet && !traveller.caught, mode === 'photo', migration?.state.done.herd);
    const dolphin = me.form === 'dolphin';
    const submerged = eye.pos[1] < 0 && (dolphin || crossings.length > 0 && land.heightAt(eye.pos[0], eye.pos[2]) < 0);
    const daylight = clock.state();
    const alive = living.view(alpha, eye, daylight, submerged);
    const strange = mystery.view();
    const crossing = migration?.state;
    const sky = submerged ? alive.sky : crossingSky(crossing, mystery.under(alive.sky), strange);
    strange.meteor = Math.max(strange.meteor, alive.meteors);
    const shown = zoo ? zoo(simTime) : null;
    const mount = camera.mode === 'eyes' ? null : traveller.figure(alpha, living.life.wind);
    const wanderer = shown ? shown.wanderer : null;
    const feet = walking ? [traveller.walker.state.x, traveller.walker.state.y, traveller.walker.state.z] : null;
    const pose = traveller.pose(mode === 'photo' ? 1 : alpha);
    if (mode === 'title') {
      pose.flapPhase = titleTime * 1.4;
      pose.flapAmp = 0.14;
    }
    const picture = {
      crossing,
      playing: mode === 'fly',
      camera: eye, submerged, form: me.form, crossings, calm, silverOar: submerged ? silverOar(simTime, land, me.x, me.z) : null, echo: submerged ? soundings.pulse : null,
      glassGarden: submerged && dolphin ? glassGarden.roots : null,
      abyssalEye: submerged && dolphin ? abyssalEye.view : null,
      pose,
      bird: walking || dolphin ? me : flight.state,
      sky,
      time: mode === 'title' ? titleTime : simTime,
      wake,
      immediate,
      fade: smoothstep(0, 1, fade),
      flash: Math.max(flash, alive.flash, spells?.glare ?? 0),
      rush: mode === 'fly' && !walking ? Math.max(smoothstep(80, 172, me.speed), (me.sprint || 0) * 0.28) : 0,
      // On hooves the run bends the picture round the point it is heading for.
      warp: mode === 'fly' && walking ? {
        amount: juice.warp, ripple: juice.ripple, heat: smoothstep(3.85, 4.2, me.run || 0),
        toward: [me.x + Math.sin(me.heading) * 400, me.y + 1.6, me.z - Math.cos(me.heading) * 400],
      } : null,
      creatures: shown ? shown.creatures : alive.creatures,
      wanderer,
      mount,
      heightAt: (x, z) => land.heightAt(x, z),
      // The ground under the eye and under the traveller. Shadows are left out when the eye is
      // far above it; measured from the sea instead, high ground had none.
      floor: Math.max(0, land.heightAt(eye.pos[0], eye.pos[2]), land.heightAt(me.x, me.z)),
      hideBird: walking || dolphin || Boolean(mount?.launching),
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
      flowGlow: smoothstep(0.45, 1.0, flow.value),
      sleeper: submerged ? null : { skeleton: sleeper.skeleton(), state: sleeper.state, enabled: sleeper.enabled },
    };
    if (!submerged) hunt?.view(picture, alpha);
    unbound?.view(picture, alpha, dt);
    migration?.view(picture, alpha);
    if (!shown) coop.view(picture, { submerged, wind: living.life.wind });
    renderer.render(picture);
    if (immediate || loop.paused || stepped) return;
    // Under a sheet the world holds still and so does its sound, but the music is still fed.
    if (sheet) return listen(dt);
    const weather = submerged ? { rain: 0, storm: 0, fire: 0 } : living.sounds(me);
    const { ventDistance, ventPan } = submerged ? sea.ventSound(me, eye.right) : { ventDistance: 1000, ventPan: 0 };
    heard = {
      speed: me.speed, dive: me.tuck, flapping: me.flapEffort, agl: me.agl, height: me.pos[1],
      overWater: land.heightAt(me.pos[0], me.pos[2]) < 0, skim: me.skim, cloud: clamp((renderer.insideCloud || 0) * 1.6),
      bank: me.roll, timeOfDay: clock.hours, sunElevation: Math.asin(clamp(sky.sun[1], -1, 1)),
      biome: submerged ? 'lagoon' : region.biome || 'verdant', title: mode === 'title',
      form: me.form, submerged, surface: me.surface, flow: flow.value, ventDistance, ventPan,
      gust: submerged ? 0 : Math.min(1, windAt(me.pos[0], me.pos[1], me.pos[2], simTime, (x, z) => land.surfaceAt(x, z)).strength / 1.3), rain: weather.rain, storm: weather.storm, fire: weather.fire,
      dread: submerged ? (crossing?.dark || 0) : strange.dread, hush: Math.max(submerged ? 0 : mystery.hush, crossing?.dark || 0),
    };
    audio.update(heard, dt);
    if (mode === 'fly') hud();
    adapt(dt);
  }

  function marks(underwater = traveller.form === 'dolphin') {
    if (underwater) return sea.marks(traveller.body());
    const p = traveller.body().pos;
    return [...wonders.list, wonders.whale, ...mystery.places(p[0], p[2]).map((s) => ({ ...s, pos: [s.x, 0, s.z] }))]
      .map((w) => {
        const dx = w.pos[0] - p[0], dz = w.pos[2] - p[2];
        return { x: w.pos[0], z: w.pos[2], kind: w.kind, name: w.name, found: w.found, distance: Math.hypot(dx, dz), bearing: Math.atan2(dx, -dz) };
      })
      .filter((m) => m.distance < (m.kind === 'whale' && !m.found ? 6000 : 26000));
  }

  function hud() {
    const me = traveller.body();
    // The needle will not settle while the thing is about.
    const waver = me.form === 'dolphin' ? 0 : (Math.sin(simTime * 2.1) + Math.sin(simTime * 5.3) * 0.5) * 0.22 * mystery.presence;
    const horse = traveller.form === 'human';
    // Past a gallop there are no more gaits, only names for how fast.
    const pace = !horse ? null : me.gait === 'stand' ? 'at rest' : me.speed > 343 ? 'outrunning sound' : me.speed > 150 ? 'storming' : me.speed > 60 ? 'flying' : me.speed > 26 ? 'flat out' : me.gait;
    ui.frame({ yaw: me.yaw + waver, marks: coop.company ? marks().concat(coop.marks(me.x, me.z)) : marks(), height: me.pos[1], speed: me.speed, quiet: !migration?.busy && (drifting || input.idle > 12), walking: horse, depth: me.form === 'dolphin' ? me.depth : null, pace });
    ui.crossing(migration?.state, me, !sheet && !traveller.caught);
    // Only the bird has breath to run out of.
    ui.breath(me.form === 'bird' && me.breath < 0.97 ? me.breath : null, !horse && me.winded);
  }

  // Trade resolution for smoothness when the frame rate sags (src/core/pace.js).
  function adapt(dt) {
    // In the hand the picture is paced more closely (src/core/pace.js); a desk as it always was.
    if (hand) {
      const next = hand.frame(dt, quality, autoQuality && !document.hidden);
      if (next === null) return;
      quality = next;
      pace.resizes++;
      resize();
      return;
    }
    frameTimes.push(dt);
    if (frameTimes.length < 80) return;
    const sorted = frameTimes.splice(0).sort((a, b) => a - b);
    if (!autoQuality || document.hidden) return;
    // What to give up and when to take it back is decided in core/pace.js, where it can be
    // judged without a page. Here the window is measured and the answer applied.
    const { quality: scale, grassTarget, ...kept } = decide({ ...pace, quality, grassTarget: plants.grassTarget }, {
      typical: sorted[40], late: sorted[Math.floor(sorted.length * 0.95)],
      // A far tussock is a fifth of a blade to the pacer: high over a meadow no blade is drawn,
      // and without them it would take the picture's resolution before any of the grass.
      grass: plants.stats.grass + 0.2 * plants.stats.tussocks,
    });
    Object.assign(pace, kept);
    plants.grassTarget = grassTarget;
    if (scale !== quality) {
      quality = scale;
      pace.resizes++;
      resize();
    }
  }

  // The picture can be gone a frame or two before the page is told so (webglcontextlost, below).
  // Both are asked every frame: each keeps a clock of its own by being asked.
  const loop = createLoop({
    update, draw, probe, halted: () => gl.isContextLost(),
    rate: (spells || UNBOUND) && (() => { const held = spells ? spells.rate() : 1, slowed = unbound ? unbound.rate() : 1; return held * slowed; }),
  });

  function lockPointer() {
    try {
      const asked = canvas.requestPointerLock?.();
      asked?.catch?.(() => {});
    } catch { /* keyboard flight still works */ }
  }

  const sound = () => audio.start().catch((e) => console.warn('No sound:', e.message));

  function begin(inSea = false) {
    if (mode !== 'title') return;
    crossings.length = 0;
    renderer.crossing.prepare(simTime);
    mode = 'fly';
    sound();
    ui.title(false);
    ui.hud(true);
    if (inSea === true) {
      leaveJourney();
      prepareGiantKelp();
      // The home bay has a reef gate looking out over the shelf.
      land.update(10, 48, clock.state().key, { all: true, immediate: true });
      const floor = land.heightAt(10, 48);
      traveller.dive({ x: 10, y: Math.max(-11, floor + 3), z: 48, yaw: -0.21, pitch: -0.08, speed: 9, quiet: true });
      changedAt = simTime;
      living.relocate(10, 48);
      renderer.resetHistory();
    } else if (migration) {
      beginJourney();
      ui.clue(9500, input.usingPad);
    } else {
      ui.clue();
      // Invited: you arrive on the wing beside the one who asked you.
      const friend = coop.beside();
      if (friend) arriveBeside(friend);
    }
    living.life.mercy = living.life.time + 60;
    input.wake();
    // A title press should never spend an action in the world.
    input.clear();
    camera.snap();
    traveller.aim(STEP);
    renderer.resetHistory();
    if (!input.touch) lockPointer();
    else if (innerHeight > innerWidth) ui.toast('Turn it on its side for a wider sky');
    unbound?.begin();
  }

  function beginJourney() {
    const spot = migration.checkpoint();
    if (spot.form) {
      stand(spot);
      migration.ground(spot);
    } else goTo(spot);
    migration.after();
    changedAt = simTime;
  }

  function leaveJourney() {
    if (!migration) return;
    migration.leave();
    wonders.gates = wonders.gates.filter(g => g.chain !== 'tide');
    wonders.whale.travel = null;
    wonders.whale.reunion = null;
    migration = null;
    ui.journey(null);
  }

  // A title button that belongs to the other address: the page is opened again under it, every
  // other word of the address kept (?seed and the rest), and begins at once when it has loaded.
  function reopen(godly) {
    const next = new URLSearchParams(location.search);
    if (godly) next.set('unbound', '1');
    else {
      next.delete('unbound');
      next.set('roam', '1');
    }
    writeJson(BEGIN, 1, { session: true });
    location.search = next.toString();
  }

  // Puts the bird somewhere at once, with the land, the creatures and the eye already there.
  function goTo(to) {
    crossings.length = 0;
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
  }

  // A little behind a companion and above them, flying the way they are going.
  function arriveBeside(b) {
    const back = b.heading + Math.PI + 0.5;
    const x = b.x + Math.sin(back) * 70, z = b.z - Math.cos(back) * 70;
    land.update(x, z, clock.state().key, { all: true, immediate: true });
    goTo({ x, y: Math.max(b.y + 12, land.surfaceAt(x, z) + 60, 40), z, yaw: b.heading, pitch: 0 });
  }

  // L: opens this world to one companion, and puts the way in on the clipboard.
  async function invite() {
    if (migration && !migration.state.done.stone) {
      ui.toast('Recover your wings to fly with a companion');
      return { ok: false };
    }
    if (hunt || EDITS_ON || migration?.busy) {
      ui.toast(hunt ? 'A hunt is for one traveller' : EDITS_ON ? 'This world is for one traveller' : 'Finish the encounter before inviting a companion');
      return { ok: false };
    }
    try {
      // Asked at once, while the key is still being handled: only then may the clipboard be written.
      // Prepare a second pose only once there is a way for a companion to come.
      const made = await coop.invite();
      if (made.ok) {
        leaveJourney();
        bringCompany();
      }
      ui.toast(made.text);
      return made;
    } catch (e) {
      console.warn('No invitation:', e.message);
      ui.toast('Could not open the way to a companion');
      return { ok: false };
    }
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
    if (migration || sheet === 'journal' || next === 'journal') input.clear();
    sheet = next;
    journalFrames = 0;
    // The world is held under a sheet, so nothing would take a waiting line away: do it here.
    // The first tick after the sheet shuts asks again.
    if (next) ui.prompt(null);
    audio.setPaused(document.hidden || mode === 'photo' || !!sheet);
    if (next === 'journal') survey.visit(traveller.body().pos, traveller.body().agl);
    ui.menu(next === 'menu');
    ui.help(next === 'help', migration?.state, input);
    if (next === 'journal') {
      const body = traveller.body();
      const diveMarks = Object.entries(wonders.found)
        .filter(([id]) => id.startsWith('sea-'))
        .map(([id, entry]) => ({ ...entry, id, found: true }));
      ui.journal({
        pos: [...body.pos], yaw: body.yaw, clearance: body.agl, survey, track: log.track.slice(),
        flown: log.flown, walked: log.walked, swum: log.swum, deepest: log.deepest, lands: log.lands,
        stories: living.stories.slice(0, 30).map((s) => (s.x === undefined ? s : { ...s, text: `${s.text} ${whereFrom(s)}` })),
        signs: mystery.journal(), entries: Object.values(wonders.found).sort((a, b) => a.at - b.at),
        stars: calls.stars(),
        crossing: migration?.state,
        onPin: id => migration?.pin(id, body),
        marks: [
          ...Object.entries(wonders.found).map(([id, w]) => ({ ...w, refuge: migration?.state.freed.has(id) || migration?.state.awakened.has(id) })),
          ...mystery.sites.stones.filter((s) => mystery.read.includes(s.id)).map((s) => ({
            x: s.x, z: s.z, kind: 'stone', name: s.id === mystery.read[0] ? 'The first stone' : 'Standing stone',
          })),
          ...mystery.sites.figures.filter((f) => f.understood || mystery.understood.some((u) => u.id === f.id)).map((f) => ({
            x: f.x, z: f.z, kind: 'figure', name: FIGURES[f.type]?.title || 'Hill carving',
          })),
        ],
        seabed: body.form === 'dolphin' ? land.surveySeabed(body.x, body.z, body.yaw) : null,
        diveMarks, lastEcho: sea.recentEcho(simTime),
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
  const photo = createCapture({
    canvas, camera, traveller, renderer, clock, coop, audio, ui, input,
    isPhoto: () => mode === 'photo',
    setMode: (next) => { mode = next; },
    closeSheet: () => openSheet(null, false),
    drawFrame: (alpha, dt) => draw(alpha, dt),
  });

  input.onKey((code) => {
    if (mode === 'title') {
      if (code === 'Enter' || code === 'Space') begin();
      return;
    }
    sound();
    if (mode === 'photo') {
      photo.onKey(code);
      return;
    }
    if (code === 'KeyP') photo.setPhoto(true);
    else if (code === 'KeyJ' || code === 'Tab') openSheet(sheet === 'journal' ? null : 'journal');
    else if (code === 'KeyH') openSheet(sheet === 'help' ? null : 'help');
    else if (code === 'Escape') openSheet(migration && !sheet ? 'help' : null, false);
    else if (code === 'Menu') openSheet(sheet === 'menu' ? null : 'menu');
    else if (code === 'Screen') fill();
    else if (sheet === 'journal') ui.routeKey(code);
    else if (code === 'KeyL') invite();
    else if (code === 'KeyV') ui.toast({ chase: 'Following', eyes: 'Through your own eyes', wide: 'From afar' }[camera.cycle()]);
    else if (code === 'KeyN') {
      needle = !needle;
      ui.compass(needle);
      ui.toast(needle ? 'The compass returns' : 'No compass: go by the land');
    } else if (code === 'KeyM') {
      audio.setMuted(!audio.isMuted());
      ui.toast(audio.isMuted() ? 'Silence' : 'Sound returns');
    } else if (code === 'KeyI') ui.toast(input.toggleInvert() ? 'Pitch inverted' : 'Pitch restored');
    else if (code === 'Minus' || code === 'Equal') {
      autoQuality = false;
      plants.grassTarget = 1;
      quality = clamp(quality * (code === 'Minus' ? 0.85 : 1.18), 0.4, 1.4);
      resize();
      ui.toast(`Picture ${Math.round(quality * 100)}%`);
    }
  });

  // The whole screen, where a browser will give it, and on its side if it will turn.
  function fill() {
    if (document.fullscreenElement) return document.exitFullscreen?.();
    try {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.then(() => screen.orientation?.lock?.('landscape'))?.catch(() => {});
    } catch { /* not here */ }
  }
  // A word tapped in the menu, on a sheet or under a held picture is the key it stands for.
  ui.onWord((code) => {
    if (sheet === 'menu' && code !== 'Escape') openSheet(null);
    input.key(code);
  });
  // A solo crossing offers Unbound after the reunion. The playground's
  // other button opens free flight. A companion's world has no Unbound.
  ui.onBegin(() => (UNBOUND ? reopen(false) : begin()));
  ui.onUnbound(() => (UNBOUND ? begin() : reopen(true)));
  // Unbound has no verbs for thumbs yet (docs/unbound.md): where there are no keys it is not offered.
  ui.offerUnbound(!params.has('room') && !inHand && (!migration || migration.state.done.home));
  canvas.addEventListener('click', () => {
    if (mode !== 'fly' || sheet) return;
    sound();
    if (!input.touch && document.pointerLockElement !== canvas) lockPointer();
  });
  photo.bindEvents();
  // Without a locked pointer, dragging still turns your head on foot.
  canvas.addEventListener('pointermove', (e) => {
    if (mode !== 'fly' || traveller.form !== 'human' || document.pointerLockElement === canvas || !(e.buttons & 1) || e.pointerType === 'touch') return;
    traveller.look.yaw += e.movementX * 0.004;
    traveller.look.pitch = clamp(traveller.look.pitch - e.movementY * 0.003, -1.2, 1.05);
  });
  // A phone turned on its side, or one whose bars slide away, says so several times over. There the
  // picture is rebuilt once the turning has stopped, and stretched to fit until then.
  let turning = 0;
  addEventListener('resize', () => {
    clearTimeout(turning);
    if (input.touch && !loop.paused) return void (turning = setTimeout(resize, 180));
    resize();
    if (loop.paused) draw(1, STEP);
  });
  // A hidden page may never be shown again: a phone short of memory throws it out without a word, and
  // loads it afresh when it is next looked at. So where you are is kept each time the page is hidden,
  // and forgotten when it is shown again or left in the ordinary way; only a page taken away leaves it
  // behind for the next to pick up (pickUp, above).
  let leaving = false, lost = false;
  const keep = () => {
    if (stepped || leaving || mode === 'title') return;
    const me = traveller.body();
    writeJson(LEFT, { seed, hours: clock.hours, form: traveller.form, journey: !!migration, at: [me.pos[0], me.pos[1], me.pos[2], me.yaw] }, { session: true });
  };
  const forget = () => {
    removeKey(LEFT, { session: true });
  };
  addEventListener('pagehide', survey.save);
  addEventListener('pagehide', () => coop.leave());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) survey.save();
    audio.setPaused(document.hidden || mode === 'photo' || !!sheet);
    if (lost) return;
    if (document.hidden) keep();
    else forget();
  });
  addEventListener('pagehide', (e) => {
    if (e.persisted || lost) return;
    leaving = true;
    forget();
  });
  addEventListener('pageshow', (e) => {
    leaving = false;
    // Put away whole and brought back by the Back button: the room was left on the way out.
    if (e.persisted) coop.back();
  });

  resize();
  camera.update(STEP, flight.pose(1), flight.state, { title: mode === 'title', sunYaw: Math.atan2(clock.state().sun[0], -clock.state().sun[2]) });
  // The GPU may take every picture and program away at any time, and a phone does when memory runs
  // short. Nothing here can be drawn again without making all of it again, so the page is loaded
  // afresh and picks up where it was: at once if it had been running a while, and at a touch if it
  // had only just begun, so that a machine which cannot hold the world does not load it for ever.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    if (lost) return;
    keep();
    lost = true;
    loop.stop();
    audio.setPaused(true);
    const again = () => location.reload();
    const settled = performance.now() > 30000;
    ui.lost(again, settled);
    if (settled) canvas.addEventListener('webglcontextrestored', again, { once: true });
  });

  // On hooves somewhere at once: for pictures and tests, and for picking up where a lost page left off.
  function stand(at = {}) {
    crossings.length = 0;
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
  }

  if (UNBOUND && !coop.active) {
    // Everything the game is made of, handed over whole (services.game), so that nothing a
    // track of Unbound comes to need is a reason to change this file.
    unbound = await (await import('./unbound/index.js')).createUnbound({
      params, seed, stepped, calm, inHand, gl, canvas, renderer, land, clock, flight, camera, input, touch, audio, effects,
      plants, wonders, wonderView, creatureView, bird, horse, traveller, living, mystery, sleeper, calls, signs, flow,
      juice, coop, spells, ui, loop, events, photo, sea, survey, log, region, spawn, homeArch,
      getMode: () => mode, getSheet: () => sheet, getQuality: () => quality, simTime: () => simTime,
      say, toast: (text) => ui.toast(text), recordTale, witness, danger,
      happened: (name, data) => happened.push([name, data]),
      addFlash: (amount) => { flash = Math.max(flash, amount); },
      setFade: (to) => { fade = clamp(to, 0, 1); },
      goTo, stand, begin, openSheet, wakeElsewhere, solidsAround, standing, lockPointer,
    });
  }

  window.__fernweh = createHarness({
    gl, canvas, seed, loop, probe, land, renderer, flight, clock, wonders, ui, plants,
    living, traveller, mystery, input, pace,
    debug: { get crossing() { return migration?.state; }, glassGarden, abyssalEye, sleeper, giant: giantView, land, renderer, flight, clock, camera, wonders, audio, ui, plants, living, survey, traveller, mystery, calls, signs, flow, juice, effects, input, touch, coop, spells, unbound },
    getMode: () => mode,
    setModeRaw: (next) => { mode = next; },
    getQuality: () => quality,
    getHunt: () => hunt,
    update, draw, hud, goTo, stand, invite,
    setPhoto: photo.setPhoto,
    begin, openSheet,
  });

  if (left || migration && mode !== 'title') {
    if (migration) beginJourney();
    else if (left.form === 'human') stand({ x: left.at[0], z: left.at[2], heading: left.at[3] });
    // A swimmer is put back in the water where it was, never a bird under the sea.
    else if (left.form === 'dolphin') {
      traveller.dive({ x: left.at[0], y: Math.min(left.at[1], -1), z: left.at[2], yaw: left.at[3], pitch: 0, speed: 9, quiet: true });
      living.relocate(left.at[0], left.at[2]);
    }
    living.life.mercy = living.life.time + 60;
    // No one has touched this page yet, and nothing may sound until someone does.
    for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, sound, { once: true, capture: true });
  }
  // The first picture is drawn complete, with every patch planted, before the curtain lifts.
  draw(1, STEP, true);
  if (stepped) loop.pause(true);
  if (mode === 'title') ui.title(true);
  else ui.hud(mode === 'fly');
  loop.start();
  ui.ready();
  if (coop.note) setTimeout(() => ui.toast(coop.note), 900);
  // Opened again by a title button (reopen, above): it begins as the button meant. Nobody has
  // touched this page yet, so its sound waits for the first touch.
  if (!stepped && reopened) {
    if (mode === 'title') {
      begin();
      for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, sound, { once: true, capture: true });
    }
  }
  window.__fernweh.ready = true;
}

boot().catch((e) => {
  console.error('Boot failed:', e.stack || e.message || e);
  ui.failed(String(e.message || e));
});
