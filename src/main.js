import { createContext } from './gl/gl.js';
import { Renderer } from './render/renderer.js';
import { Bird, OtherBird } from './render/bird.js';
import { HorseView, OtherHorse } from './render/horse.js';
import { Dolphin } from './render/dolphin.js';
import { DolphinWake } from './render/dolphin-wake.js';
import { prepareGiantKelp } from './render/giant-kelp.js';
import { nearbyBlueHole } from './world/blue-holes.js';
import { createGlassGarden } from './world/glass-garden.js';
import { createGardenContact } from './world/glass-garden-contact.js';
import { silverOar } from './world/oarfish.js';
import { nearbySeaSites, seaObstacleAt } from './world/sea-sites.js';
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
// In the hand: fingers and nothing to hover with. A phone, a tablet. Decided once, by what the machine is.
const inHand = !!globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches;

// Where the traveller was when the page before this one was taken away, in this same tab: by a lost
// picture, or by a phone clearing a hidden page out of its memory (docs/mobile.md). Read once.
const LEFT = 'fernweh:left';
function pickUp(seed) {
  try {
    const left = JSON.parse(sessionStorage.getItem(LEFT) || 'null');
    sessionStorage.removeItem(LEFT);
    return left && left.seed === seed && left.at?.every(Number.isFinite) ? left : null;
  } catch {
    return null;
  }
}

async function boot() {
  const stepped = params.get('paused') === '1';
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
  const clock = createClock(theirs ? theirs.hours : Number(params.get('time') ?? left?.hours ?? 17.9));

  ui.loading('Finding a place to wake', 0.44);
  await breathe();
  const first = clock.state();
  let spawn = theirs ? theirs.spawn : findSpawn(land, first.sun);
  if (!theirs && params.get('at')) {
    const [x, y, z, yaw = 0] = params.get('at').split(',').map(Number);
    spawn = { x, y, z, yaw };
  }

  ui.loading('Scattering wonders', 0.66);
  await breathe();
  const wonders = new Wonders(land, seed, spawn, { persist: !stepped });
  const homeArch = wonders.list.find(w => w.id === 'home-arch');
  const revealEnabled = params.get('reveal') !== '0';
  // Survey the lands around the waking place now, so nothing stalls the first flight.
  for (let i = 0; i < 25; i++) wonders.explore(spawn.x, spawn.z);
  // A page taken away is picked up where it was; the world itself wakes as it always does.
  const departure = params.has('at') || params.has('zoo') ? spawn
    : left ? { x: left.at[0], y: left.at[1], z: left.at[2], yaw: left.at[3] } : wonders.departure;
  land.update(departure.x, departure.z, first.key, { all: true, immediate: true });
  const flight = createFlight(land);
  flight.place(departure);
  const camera = createCamera(land);
  const input = createInput(canvas);
  // Thumbs on glass, where there are no keys (src/ui/touch.js). On a held picture they move the eye.
  const touch = createTouch({
    canvas, input, root: document.getElementById('ui'),
    onFinger: (e) => probe.input(e.timeStamp),
    onOrbit(dx, dy, nearer) {
      orbit.yaw += dx * 0.005;
      orbit.pitch = clamp(orbit.pitch - dy * 0.004, -1.35, 1.35);
      orbit.distance = clamp(orbit.distance * nearer, 2.5, 220);
      repose();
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
  const groveGap = groveSightline(homeArch.pos);
  renderer.ground.groveGap = groveGap;
  const plants = new Vegetation(gl, land, groveGap);
  const wonderView = new WonderView(gl, wonders, land, seed, coastalArch);
  const creatureView = new CreatureView(gl);
  renderer.solids.push(plants, wonderView, creatureView, bird, horse);
  if (params.has('zoo')) await creatureView.loadWizard();
  const zoo = params.has('zoo') ? makeZoo(spawn, (x, z) => land.surfaceAt(x, z)) : null;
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
  coop.attach({
    living, clock, wonders, traveller, flight, seed, spawn,
    // The hour was taken whole from a companion: the land is lit for it at once.
    onSkyJump: () => {
      const b = traveller.body();
      land.update(b.x, b.z, clock.state().key, { all: true, immediate: true });
      renderer.resetHistory();
    },
  });
  // A companion is drawn with a second bird and a second horse, fetched when there is a room.
  let companyViews = null;
  const bringCompany = () => (companyViews ||= Promise.all([OtherBird.load(gl, 'friend'), OtherHorse.load(gl)])
    .then((views) => { renderer.solids.push(...views); }));
  if (coop.active) await bringCompany();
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
  const juice = createJuice({ calm });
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
  async function loadHunt(wantDuel = false) {
    const addDuel = (wantDuel || params.get('duel') === '1') && !hunt?.hasDuel;
    if (hunt && !addDuel) return;
    const [{ createHunt }, duel, other] = await Promise.all([
      import('./hunt/index.js'), addDuel ? import('./hunt/duel.js') : null, addDuel ? OtherBird.load(gl) : null,
      creatureView.loadWizard(),
    ]);
    if (!hunt) {
      // The hunt's own notices name keys too. Where thumbs are the hands they are said for fingers.
      const notices = Object.create(ui, { toast: { value: (text) => ui.toast(input.touch ? forFingers(String(text), shape()) : text) } });
      hunt = createHunt({ seed, land, living, traveller, flight, camera, mystery, effects, juice, audio, ui: notices, calm, recordTale });
      input.enableHunt();
    }
    if (duel) {
      hunt.attachDuel(duel.createDuel);
      renderer.solids.push(other);
    }
  }
  if (params.has('hunt') && !coop.active) await loadHunt();
  // ?sandbox: the blade that cuts the land (src/spell/sandbox.js). Without the flag none of it is
  // fetched. A companion's land is not this page's to cut: the list of edits is one page's own.
  const spells = params.has('sandbox') && !coop.active ? (await import('./spell/sandbox.js')).createSandbox({
    gl, canvas, land, renderer, calm,
    free: () => mode === 'fly' && !sheet && !traveller.caught && traveller.form === 'bird' && !coop.company,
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

  let mode = params.get('mode') || (stepped || left ? 'fly' : 'title');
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
  const survey = createSurvey(living.habitat, stepped ? null : `fernweh:${seed}:coast`);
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

  function hearAbyss(action, creature) {
    const me = traveller.body(), delta = V.sub(action === 'reefBreath' ? creature.choirReef.center : creature.center, me.pos);
    const pan = V.dot(delta, camera.right) / Math.max(1, V.len(delta));
    audio.event('abyssalEye', { action, pan, range: creature.range, choir: creature.choir, role: creature.choirRole, ridge: creature.wake !== undefined });
    if (action === 'stir' || action === 'choirNote' || action === 'reefBreath' || action === 'ridgeLift' || action === 'gillTurn') return;
    if (action === 'sighting') {
      if (wonders.found[creature.id]) return;
      wonders.discover({
        id: creature.id, name: creature.name, kind: creature.kind,
        line: creature.choir ? 'One eye opened. In its light I could see two more. Neither had needed to blink.' :
          creature.wake !== undefined ? 'I took its folded crown for another glass sponge. It lifted off the ridge and the water curved around its eye.' :
          'A folded mantle in the dark. The great eye opened, and the water seemed to remember my way here.',
        pos: creature.center, depth: Math.round(-creature.center[1]), quiet: creature.choir,
      });
    } else if (!sheet) {
      const messages = {
        watch: 'It sees you · turn away or sound R',
        fold: 'The water carries you back',
        break: creature.choir ? 'One eye closes. The others keep watching.' : 'The eye closes',
      };
      ui.toast(messages[action]);
    }
  }

  function hearSounding(name, data) {
    audio.event(name === 'click' ? 'dolphinClick' : 'dolphinEcho', data);
    if (name === 'click') {
      living.life.answerPodCall(traveller.body());
      abyssalEye.blink(hearAbyss);
    }
    if (name === 'echo') lastSeaEcho = data.target ? { ...data.target, heardAt: simTime } : null;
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
      if (ribbon && Math.hypot(ribbon.x - me.x, ribbon.y - me.y, ribbon.z - me.z) < 74) seaSites.push(ribbon);
      if (renderer.undersea?.garden.ribs && glassGarden.roots.length) {
        const eye = camera.sample(1);
        const sight = glassGarden.landmark(eye.pos, eye.forward, 35, .52, wonders.found);
        if (sight && Math.hypot(sight.x-me.x, sight.y-me.y, sight.z-me.z) < 27) {
          wonders.discover({ ...sight, pos: [sight.x,sight.y,sight.z], depth: Math.round(-sight.y) });
        }
      }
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
    happened.push([name, data]);
    // The Choir already has three spatial voices and a visible reveal. The
    // sighting is in the dive chart without an achievement flash across it.
    if (name === 'discover' && data.quiet) return;
    juice.event(name, data);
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
    audio.event(name, data);
  }

  function keepTales() {
    if (stepped) return;
    try {
      localStorage.setItem(talesKey, JSON.stringify(living.stories.slice(0, 40)));
      localStorage.setItem(`${talesKey}:burns`, JSON.stringify([...living.fire.scars]));
    } catch { /* private window */ }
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
    const from = traveller.body().pos;
    const where = region.name || 'the open country';
    const a = chance() * Math.PI * 2, d = 2900 + chance() * 1700;
    const x = from[0] + Math.cos(a) * d, z = from[2] + Math.sin(a) * d;
    // With a companion the hour is the one you share, and stays.
    const later = 1.5 + chance() * 2;
    if (!coop.company) clock.hours = (clock.hours + later) % 24;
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
    recordTale({ title: 'Taken', text: `${TAKERS[by] || 'Something'} had you, near ${where}. You woke on the wing, far from there.`, x: Math.round(from[0]), z: Math.round(from[2]), saw: true });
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
    if (name === 'splash') {
      if (crossings.length === 4) crossings.shift();
      crossings.push({ ...data, time: simTime });
      return audio.event('splash', data);
    }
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

  // The line that says what there is to do. Where thumbs are the hands, a line that names a key
  // names the thing under the thumb instead (src/ui/touch.js).
  function shape() { return traveller.form === 'human' ? 'human' : traveller.swoop ? 'swoop' : 'bird'; }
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
      if (hunted) return say('F — take wing');
      // After any danger: the one thing the Sleeper, stirring, asks of hooves by its head.
      const asked = sleeper.prompt(me);
      if (asked) return say(asked);
      return say(simTime - changedAt < 10 && changes < 4 ? 'F take wing  ·  W run, ever faster  ·  Shift spur  ·  S pull up  ·  Space leap  ·  C creep  ·  R call' : null);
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
    while (crossings.length && simTime - crossings[0].time > 7) crossings.shift();
    fade = Math.min(1, fade + dt / 2.6);
    const walking = traveller.form === 'human';
    let cmd = input.sample(dt, { freeLook: walking, swimming: traveller.form === 'dolphin', title: mode === 'title' });
    if (cmd.titleAction) {
      ui.navigateTitle(cmd.titleAction);
      if (mode !== 'title') return;
    }
    let look = walking ? input.takeLook() : [0, 0];
    if (mode !== 'fly' || away) {
      cmd = { ...cmd, x: 0, y: 0, flap: false, dive: false, jump: false, run: false, transform: false, rollRight: false, sing: false, lookX: 0, lookY: 0, glance: null };
      look = [0, 0];
    }
    const drift = !walking && traveller.form === 'bird' && !stepped && (away || input.idle > 45);
    if (drift && !drifting && mode === 'fly' && !away) ui.toast('The wind takes you');
    drifting = drift;
    if (drift) cmd = { ...flight.autopilot(simTime), hurry: cmd.hurry, transform: cmd.transform };
    if (hunt && mode === 'fly' && traveller.form !== 'dolphin') cmd = hunt.input(cmd, dt);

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
    const me = traveller.body();
    const human = traveller.form === 'human';
    const swimming = traveller.form === 'dolphin';
    if (swimming && me.y <= -115) {
      const sightline = camera.sample(1);
      sightline.aspect = renderer.width / Math.max(1, renderer.height);
      abyssalEye.step(dt, me, sightline, simTime, abyssReady && mode === 'fly' && !sheet, hearAbyss, !!reefArt?.loaded, reef, reefArt);
    } else if (abyssalEye.view) abyssalEye.reset();
    const climate = land.infoAt(me.pos[0], me.pos[2]);
    clock.advance(dt, { hurry: cmd.hurry && !coop.company, climate });   // the sun is not one companion's to hurry
    const sky = clock.state();
    const moved = V.dist(previous, me.pos);
    if (swimming) {
      exploreSea(me, climate);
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
      soundings.update(dt, cmd.sing && mode === 'fly' && !sheet, me, seaSites, camera.right, hearSounding, wonders.found, simTime, sky.night, abyssalEye.view, renderer.undersea?.garden.ribs ? glassGarden : null, reef);
    }
    // In the world to be seen: by a companion always, by the creatures only while at the controls.
    const present = (mode === 'fly' || mode === 'photo') && !traveller.caught;
    const active = present && !swimming && !away;
    living.update(dt, { body: me, sky, immediate: loop.paused, present: present && !away });
    coop.update(dt, { me, present });
    if (swimming && me.swimming) renderer.dolphinWake.update(dt, traveller.pose(1), simTime, sky.night, land, living.life);
    else if (was.form === 'dolphin' && was.swimming) renderer.dolphinWake.clear();
    mystery.update(dt, { body: me, sky, active });
    if (active) mystery.sing(dt, me);
    sleeper.update(dt, me, { calling: !!me.singing, sunUp: sky.sun[1], active });
    for (const [name, data] of sleeper.drain()) giant(name, data);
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

    if (mode === 'photo') repose();
    else traveller.aim(dt, {
      title: mode === 'title', sunYaw: Math.atan2(sky.sun[0], -sky.sun[2]),
      solids: swimming ? [] : wonders.obstacles(camera.pos), focus: human ? mystery.focus(me) : null,
      foe: hunt?.foe() ?? null,
      arch: revealEnabled && !hunt && me.form === 'bird' && !traveller.landing && !traveller.launch &&
        mode === 'fly' && canvas.width >= canvas.height && !drifting &&
        !cmd.dive && Math.max(Math.abs(cmd.x), Math.abs(cmd.y)) < 0.42 && !cmd.lookX && !cmd.lookY
        ? homeArch?.pos : null,
    });
    flash = Math.max(0, flash - dt * 0.9);
    for (const [name, data] of [...flight.drain(), ...wonders.drain()]) handle(name, data);
    for (const [name, data] of traveller.drain()) travel(name, data);
    for (const [name, data] of mystery.drain()) mysterious(name, data);
    if (!swimming) calls.update(dt, traveller.body(), simTime);
    for (const [name, data] of calls.drain()) called(name, data);
    // Diegetic resonant World Calling (R) outside Hunt/Sea: sends a soft light-ripple across the
    // land and draws a subtle panned harmonic answer from the nearest unfound wonder or stone.
    if (mode === 'fly' && !hunt && !swimming && !sheet && !traveller.caught && cmd.sing && simTime - echoAt > 3.2) {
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
    if (!away) prompts(me);
    if (hunt && mode === 'fly' && !swimming) {
      hunt.after(dt);
      const line = hunt.prompt(traveller.body());
      if (line) say(line);
    }
    const marked = spells?.each();
    if (marked) say(marked);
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
    // A picture taller than it is wide would see the land through a slit. It keeps the width of view
    // a square one has, and sees more above and below instead.
    const tall = canvas.height / canvas.width;
    if (tall > 1) eye.fov = Math.min(1.95, 2 * Math.atan(Math.tan(eye.fov / 2) * tall));
    touch.update(shape(), !!hunt, reading, mode === 'fly' && !sheet && !traveller.caught, mode === 'photo');
    const dolphin = me.form === 'dolphin';
    const submerged = eye.pos[1] < 0 && (dolphin || crossings.length > 0 && land.heightAt(eye.pos[0], eye.pos[2]) < 0);
    const daylight = clock.state();
    const alive = living.view(alpha, eye, daylight, submerged);
    const sky = submerged ? alive.sky : mystery.under(alive.sky);
    const strange = mystery.view();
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
    if (!shown) coop.view(picture, { submerged, wind: living.life.wind });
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
    heard = {
      speed: me.speed, dive: me.tuck, flapping: me.flapEffort, agl: me.agl, height: me.pos[1],
      overWater: land.heightAt(me.pos[0], me.pos[2]) < 0, skim: me.skim, cloud: clamp((renderer.insideCloud || 0) * 1.6),
      bank: me.roll, timeOfDay: clock.hours, sunElevation: Math.asin(clamp(sky.sun[1], -1, 1)),
      biome: submerged ? 'lagoon' : region.biome || 'verdant', title: mode === 'title',
      form: me.form, submerged, surface: me.surface, flow: flow.value, ventDistance, ventPan,
      gust: submerged ? 0 : Math.min(1, windAt(me.pos[0], me.pos[1], me.pos[2], simTime, (x, z) => land.surfaceAt(x, z)).strength / 1.3), rain: weather.rain, storm: weather.storm, fire: weather.fire, dread: submerged ? 0 : strange.dread, hush: submerged ? 0 : mystery.hush,
    };
    audio.update(heard, dt);
    if (mode === 'fly') hud();
    adapt(dt);
  }

  function marks(underwater = traveller.form === 'dolphin') {
    if (underwater) {
      const me = traveller.body();
      return seaSites.map((s) => ({ ...s, found: !!wonders.found[s.id], distance: Math.hypot(s.x - me.x, s.z - me.z),
        bearing: Math.atan2(s.x - me.x, me.z - s.z) }));
    }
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
    ui.frame({ yaw: me.yaw + waver, marks: coop.company ? marks().concat(coop.marks(me.x, me.z)) : marks(), height: me.pos[1], speed: me.speed, quiet: drifting || input.idle > 12, walking: horse, depth: me.form === 'dolphin' ? me.depth : null, pace });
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

  // The picture can be gone a frame or two before the page is told so (webglcontextlost, below).
  const loop = createLoop({ update, draw, probe, halted: () => gl.isContextLost(), rate: spells && (() => spells.rate()) });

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
      prepareGiantKelp();
      // The home bay has a reef gate looking out over the shelf.
      land.update(10, 48, clock.state().key, { all: true, immediate: true });
      const floor = land.heightAt(10, 48);
      traveller.dive({ x: 10, y: Math.max(-11, floor + 3), z: 48, yaw: -0.21, pitch: -0.08, speed: 9, quiet: true });
      changedAt = simTime;
      living.relocate(10, 48);
      renderer.resetHistory();
    } else {
      ui.clue();
      // Invited: you arrive on the wing beside the one who asked you.
      const friend = coop.beside();
      if (friend) arriveBeside(friend);
    }
    living.life.mercy = living.life.time + 60;
    input.wake();
    // The title never samples the keys, so whatever was pressed there is still waiting. None of
    // it was meant for the bird: a tap of F would set it down three ticks into the flight.
    input.clear();
    camera.snap();
    traveller.aim(STEP);
    renderer.resetHistory();
    if (!input.touch) lockPointer();
    else if (innerHeight > innerWidth) ui.toast('Turn it on its side for a wider sky');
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
    if (hunt) {
      ui.toast('A hunt is for one traveller');
      return { ok: false };
    }
    try {
      // Asked at once, while the key is still being handled: only then may the clipboard be written.
      // A companion's body is fetched only when there is a way for one to come.
      const made = await coop.invite();
      if (made.ok) await bringCompany();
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
    if (sheet === 'journal' || next === 'journal') input.clear();
    sheet = next;
    journalFrames = 0;
    // The world is held under a sheet, so nothing would take a waiting line away: do it here.
    // The first tick after the sheet shuts asks again.
    if (next) ui.prompt(null);
    audio.setPaused(document.hidden || mode === 'photo' || !!sheet);
    if (next === 'journal') survey.visit(traveller.body().pos, traveller.body().agl);
    ui.menu(next === 'menu');
    ui.help(next === 'help');
    if (next === 'journal') {
      const body = traveller.body();
      const diveMarks = Object.entries(wonders.found)
        .filter(([id]) => id.startsWith('sea-'))
        .map(([id, entry]) => ({ ...entry, id, found: true }));
      ui.journal({
        pos: [...body.pos], yaw: body.yaw, clearance: body.agl, survey, track: log.track.slice(),
        flown: log.flown, swum: log.swum, deepest: log.deepest, lands: log.lands,
        stories: living.stories.slice(0, 30).map((s) => (s.x === undefined ? s : { ...s, text: `${s.text} ${whereFrom(s)}` })),
        signs: mystery.journal(), entries: Object.values(wonders.found).sort((a, b) => a.at - b.at),
        stars: calls.stars(),
        marks: [
          ...Object.values(wonders.found),
          ...mystery.sites.stones.filter((s) => mystery.read.includes(s.id)).map((s) => ({
            x: s.x, z: s.z, kind: 'stone', name: s.id === mystery.read[0] ? 'The first stone' : 'Standing stone',
          })),
          ...mystery.sites.figures.filter((f) => f.understood || mystery.understood.some((u) => u.id === f.id)).map((f) => ({
            x: f.x, z: f.z, kind: 'figure', name: FIGURES[f.type]?.title || 'Hill carving',
          })),
        ],
        seabed: body.form === 'dolphin' ? land.surveySeabed(body.x, body.z, body.yaw) : null,
        diveMarks, lastEcho: lastSeaEcho && simTime - lastSeaEcho.heardAt < (lastSeaEcho.kind === 'lanternfish' ? 15 : 90) ? lastSeaEcho : null,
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
    camera.hold(traveller.pose(1), orbit);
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
      if (code === 'Enter' || code === 'Space') begin();
      return;
    }
    sound();
    if (mode === 'photo') {
      if (code === 'KeyP' || code === 'Escape') setPhoto(false);
      else if (code === 'Enter') shutter();
      else if ((code === 'BracketLeft' || code === 'BracketRight') && !coop.company) {
        clock.hours = (clock.hours + (code === 'BracketLeft' ? -0.25 : 0.25) + 24) % 24;
      }
      return;
    }
    if (code === 'KeyP') setPhoto(true);
    else if (code === 'KeyJ' || code === 'Tab') openSheet(sheet === 'journal' ? null : 'journal');
    else if (code === 'KeyH') openSheet(sheet === 'help' ? null : 'help');
    else if (code === 'Escape') openSheet(null, false);
    else if (code === 'Menu') openSheet(sheet === 'menu' ? null : 'menu');
    else if (code === 'Screen') fill();
    else if (sheet === 'journal') return;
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
    if (sheet === 'menu') openSheet(null);
    input.key(code);
  });
  ui.onBegin(() => begin());
  canvas.addEventListener('click', () => {
    if (mode !== 'fly' || sheet) return;
    sound();
    if (!input.touch && document.pointerLockElement !== canvas) lockPointer();
  });
  let dragging = null;
  canvas.addEventListener('pointerdown', (e) => { if (mode === 'photo' && e.pointerType !== 'touch') dragging = [e.clientX, e.clientY]; });
  addEventListener('pointerup', () => { dragging = null; });
  // Without a locked pointer, dragging still turns your head on foot.
  canvas.addEventListener('pointermove', (e) => {
    if (mode !== 'fly' || traveller.form !== 'human' || document.pointerLockElement === canvas || !(e.buttons & 1) || e.pointerType === 'touch') return;
    traveller.look.yaw += e.movementX * 0.004;
    traveller.look.pitch = clamp(traveller.look.pitch - e.movementY * 0.003, -1.2, 1.05);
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
    try {
      sessionStorage.setItem(LEFT, JSON.stringify({ seed, hours: clock.hours, form: traveller.form, at: [me.pos[0], me.pos[1], me.pos[2], me.yaw] }));
    } catch { /* private window */ }
  };
  const forget = () => {
    try { sessionStorage.removeItem(LEFT); } catch { /* private window */ }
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
    teleport: goTo,
    invite,
    setMode(next) {
      if (next === 'photo') return setPhoto(true);
      mode = next;
      ui.title(next === 'title');
      ui.hud(next === 'fly');
    },
    // Bring on a visitation, up to the given phase.
    visit: (phase = 'watching') => mystery.begin(traveller.body(), phase),
    // Stand somewhere at once, for pictures and tests.
    walk: stand,
    begin,
    openSheet,
    input: input.script,
    probe,
    // Where the time of a frame goes: frames of `ticks` ticks and a draw, with the page yielding between
    // them so the GPU's own timings come back. Returns the probe's report.
    async profile(frames = 60, ticks = 2) {
      loop.pause(true);
      const was = probe.on;
      probe.enable(true);
      probe.reset();
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        for (let k = 0; k < ticks; k++) update(STEP);
        const t1 = performance.now();
        draw(1, STEP * ticks, false);
        probe.frame(t0, ticks, t1 - t0, performance.now() - t1);
        await new Promise((r) => setTimeout(r, 0));
      }
      await probe.settle();
      const out = probe.report();
      probe.enable(was);
      return out;
    },
    debug: { glassGarden, abyssalEye, sleeper, giant: giantView, land, renderer, flight, clock, camera, wonders, audio, ui, plants, living, traveller, mystery, calls, signs, flow, juice, effects, input, touch, coop, spells },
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
    // Frames back to back with one wait for the GPU at the end: what a frame costs when nothing is
    // waiting on the screen, in ms. Steadier than bench(), which waits on every frame.
    burst(frames = 30) {
      loop.pause(true);
      const px = new Uint8Array(4);
      const wait = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
      this.frame();
      wait();
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) this.frame();
      wait();
      return (performance.now() - t0) / frames;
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

  if (left) {
    if (left.form === 'human') stand({ x: left.at[0], z: left.at[2], heading: left.at[3] });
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
  window.__fernweh.ready = true;
}

boot().catch((e) => {
  console.error('Boot failed:', e.stack || e.message || e);
  ui.failed(String(e.message || e));
});
