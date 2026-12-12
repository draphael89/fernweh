// The living layer of the game: the web of creatures, the weather and fire over it, the
// director and the sifter, and how all of it reaches the eyes and ears.
import { texture } from '../gl/gl.js';
import { Habitat } from '../world/habitat.js';
import { createWeather, underWeather } from '../world/weather.js';
import { Life, SIM_DT } from './sim.js';
import { createPopulation } from './world.js';
import { Fire, FIRE_SIZE } from './fire.js';
import { Sifter } from './sifter.js';
import { createDirector } from './director.js';
import { createRng, hashInts } from '../core/rng.js';
import { clamp, smoothstep, V } from '../core/math.js';

const TICKS = 8;     // game ticks (120 Hz) per step of the living world (15 Hz)

// What each happening sounds like, how far it carries, and how often it may be heard.
const VOICES = {
  howl: ['howl', 1700, 3], charge: ['roar', 300, 2], clash: ['growl', 220, 2], stand: ['roar', 200, 4],
  alarm: ['alarm', 240, 1.2], flush: ['alarm', 450, 3], ravens: ['caw', 450, 4], mob: ['caw', 450, 3], follow: ['caw', 300, 5],
  stoop: ['cry', 450, 3], stampede: ['stampede', 700, 5], migration: ['stampede', 1100, 8], kill: ['kill', 130, 1.5],
  baitball: ['chitter', 350, 5], frenzy: ['chitter', 450, 5], scatter: ['chitter', 260, 8], rise: ['serpent', 1700, 8],
  podReply: ['podWhistle', 100, 3],
};

const HUNTING = new Set(['hunt', 'charge', 'stoop', 'rise']);

export function createLiving({ gl, seed, spawn, audio, seafloor, iceDraft, reefAt, onStory, onCaught, onDanger, onMoment, held = null }) {
  const habitat = new Habitat(gl, seed);
  habitat.update(spawn.x, spawn.z, true);
  const life = new Life({ seed, land: habitat, seafloor, iceDraft, reefAt });
  const population = createPopulation(life, habitat, seed);
  population.held = held;       // in a shared world, the land a companion's game is keeping
  population.update(spawn.x, spawn.z, 99);
  const rng = createRng(hashInts(seed, 0xf17e));
  const fire = new Fire(rng, habitat);
  life.fire = fire;
  const weather = createWeather(seed);
  const director = createDirector({ life, weather, seed });
  const scorch = texture(gl, { w: FIRE_SIZE, h: FIRE_SIZE });
  let uploaded = -1;
  let ticks = 0;
  let clock = 0;
  let lastStory = -99;
  const listener = { x: spawn.x, y: spawn.y, z: spawn.z, right: [1, 0, 0], forward: [0, 0, -1] };
  const heard = {};
  const records = [];
  const stories = [];
  // A shared world (src/net/coop.js) sets this while a companion is here; alone it stays null and
  // nothing below is any different. { keeper, herds, guests, onBolt, onMeteor, onVoice }
  let shared = null;
  // Under Unbound the storms, the falling stars and the great herds are sent by the living track
  // (src/unbound/living/), which says so here; the director then keeps only its stirring of
  // packs. Never set without the flag.
  const ruled = { sky: false, herds: false };

  const sound = (name, x, z, extra = {}, height = listener.y, range = Infinity) => {
    if (listener.submerged && name !== 'chitter' && name !== 'serpent' && name !== 'podWhistle') return false;
    const dx = x - listener.x, dz = z - listener.z;
    const dy = listener.submerged ? height - listener.y : 0;
    const distance = Math.hypot(dx, dy, dz);
    if (distance > range) return false;
    const pan = distance > 1 ? clamp((dx * listener.right[0] + dy * listener.right[1] + dz * listener.right[2]) / distance, -1, 1) : 0;
    audio.event(name, { distance, pan, ...extra });
    return true;
  };

  // A little warm-up so that nobody is standing about when the traveller first looks.
  for (let i = 0; i < 360; i++) life.step(SIM_DT);
  life.mercy = life.time + 40;

  // Could the traveller have seen a thing at (x, z)? In front, near enough, no hill between.
  function sighted(x, z, sourceY) {
    const underwater = sourceY !== undefined;
    const dx = x - listener.x, dz = z - listener.z, dy = underwater ? sourceY - listener.y : 0;
    const d = Math.hypot(dx, dy, dz);
    if (underwater && d > 105) return false;
    if (d > 520) return false;
    if (!underwater && d < 45) return true;
    if ((dx * listener.forward[0] + dy * listener.forward[1] + dz * listener.forward[2]) < 0.45 * d) return false;
    const y = sourceY ?? Math.max(habitat.height(x, z), 0) + 1.5;
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      const px = listener.x + dx * t, pz = listener.z + dz * t;
      if (!habitat.covers(px, pz)) continue;
      const bed = underwater && seafloor ? seafloor(px, pz) : habitat.height(px, pz);
      if (bed > listener.y + (y - listener.y) * t + 1) return false;
    }
    return true;
  }

  const sifter = new Sifter(life, {
    onStory: (s) => {
      let sourceY;
      if (listener.submerged) {
        const last = life.eventById.get(s.events.at(-1));
        const source = last && life.byId.get(last.who[0]);
        if (source?.S.realm !== 'water') return;
        sourceY = source.y;
      }
      const d = Math.hypot(s.x - listener.x, s.z - listener.z);
      const saw = sighted(s.x, s.z, sourceY) || (!listener.submerged && s.involvesPlayer);
      // What was only close enough to hear is written down as heard.
      if (!saw && (listener.submerged || d > 140)) return;
      stories.unshift({ title: s.title, text: s.text, at: clock, x: Math.round(s.x), z: Math.round(s.z), saw });
      if (stories.length > 60) stories.pop();
      if (clock - lastStory > 22) {
        lastStory = clock;
        onStory?.({ ...s, saw });
      }
    },
  });

  life.on((e) => {
    if (e.type === 'caught') {
      if (e.who[1] === 0) onCaught?.(e.sp[0], e.who[0]);
      return;
    }
    if (e.who.length > 1 && e.who[1] === 0 && HUNTING.has(e.type)) onDanger?.(e.sp[0]);
    if (!VOICES[e.type]) return;
    const voiced = { type: e.type, x: e.x, z: e.z, sp: e.sp[0], n: e.data?.n || 16, y: life.byId.get(e.who[0])?.y };
    shared?.onVoice?.(voiced);
    hear(voiced);
  });

  // The cry of a happening, if it is near enough and that cry has not just been heard. A
  // companion's animals are heard through this too.
  function hear({ type, x, z, sp, n, y }) {
    const [name, range, gap] = VOICES[type] || [];
    if (!name || clock - (heard[name] ?? -99) < gap) return;
    if (sound(name, x, z, { sp, pack: 3, size: clamp(n / 30) }, y ?? undefined, range)) heard[name] = clock;
  }

  let burning = 0;

  // `present`: whether the creatures can see, hear and hunt the traveller just now.
  function update(dt, { body, sky, immediate, present = true }) {
    clock += dt;
    ticks++;
    listener.submerged = body.form === 'dolphin';
    listener.x = body.x;
    listener.y = body.y;
    listener.z = body.z;
    if (ticks % 90 === 0) fire.follow(body.x, body.z);
    // Standing in the flames is a way to be taken too.
    const flames = present && body.form === 'human' && life.time > life.mercy ? fire.near(body.x, body.z, 7) : null;
    burning = flames ? burning + dt : Math.max(0, burning - dt * 2);
    if (burning > 1.6) {
      burning = 0;
      life.mercy = life.time + 150;
      onCaught?.('fire');
    }
    weather.follow = !!shared && !shared.keeper;
    weather.update(dt, body);
    for (const [name, bolt] of weather.drain()) {
      if (name !== 'lightning') continue;
      const ev = life.emit('lightning', [], { x: bolt.x, z: bolt.z, by: weather.by === 'director' ? 'director' : 'weather' });
      life.lightning(bolt.x, bolt.z, ev);
      // A bolt told of by the sky's keeper lights a fire only where theirs did.
      const lit = bolt.told ? bolt.told.lit && habitat.covers(bolt.x, bolt.z) : habitat.covers(bolt.x, bolt.z) && fire.fuel(bolt.x, bolt.z) > 0.15 && rng() < 0.55;
      if (lit) fire.ignite(bolt.x, bolt.z, life.emit('ignite', [], { cause: ev, x: bolt.x, z: bolt.z }), 1);
      if (!bolt.told) shared?.onBolt?.({ x: bolt.x, z: bolt.z, seed: bolt.seed, lit });
      sound('thunder', bolt.x, bolt.z);
    }
    fire.update(dt, { wind: life.wind, rain: weather.rain, gust: weather.storm });
    director.update(dt, { x: body.x, z: body.z, night: sky.night, sky: !ruled.sky && (!shared || shared.keeper), herds: !ruled.herds && (!shared || shared.herds) });
    for (const [name] of director.drain()) {
      if (name === 'meteor') {
        shared?.onMeteor?.(director.meteors);
        audio.event('meteor', {});
        onMoment?.('Stars are falling');
      }
    }
    life.light = clamp((sky.sun[1] + 0.06) / 0.22);
    life.rain = weather.rain;
    life.fog = weather.rain * 0.45;
    life.setPlayer(present ? body : null);
    if (shared || life.guests.length) life.setGuests(shared?.guests || []);
    if (ticks % 120 === 0) habitat.update(body.x, body.z, immediate);
    if (ticks % 60 === 30) population.update(body.x, body.z, 1);
    if (immediate) habitat.update(body.x, body.z, true);
    else if (habitat.pending) habitat.update(body.x, body.z, false);
    if (ticks % TICKS === 0) life.step(SIM_DT);
  }

  // Move the whole living world to a far place (waking elsewhere).
  function relocate(x, z) {
    habitat.update(x, z, true);
    habitat.update(x, z, true);
    population.update(x, z, 99);
    listener.x = x;
    listener.z = z;
    for (let i = 0; i < 90; i++) life.step(SIM_DT);
  }

  function view(alpha, camera, sky, submerged = false) {
    listener.right = camera.right;
    listener.forward = camera.forward;
    const blend = ((ticks % TICKS) + alpha) / TICKS;
    // The water column has absorbed even blue light by this distance.
    const creatures = life.records(blend, camera.pos[0], camera.pos[2], submerged ? 900 : 2100, records, submerged ? 'water' : null);
    const under = underWeather(sky, weather);
    if (submerged) return { sky: under, creatures, flash: 0, meteors: 0 };
    if (fire.version !== uploaded) {
      uploaded = fire.version;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scorch.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIRE_SIZE, FIRE_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, fire.bytes);
    }
    under.rainbow = weather.rainbow * smoothstep(0.0, 0.06, sky.sun[1]) * (1 - smoothstep(0.45, 0.68, sky.sun[1]));
    return {
      sky: under,
      creatures,
      ground: { scorch, scorchMap: fire.map, wet: weather.wet, storm: weather.storm },
      elements: { fire, bolts: weather.bolts, rain: weather.rain, ground: (x, z) => habitat.height(x, z) },
      flash: weather.flash * 0.3,
      meteors: clamp(director.meteors / 5),
    };
  }

  function sounds(body) {
    const f = fire.near(body.x, body.z, 240);
    return { rain: weather.rain, storm: weather.gloom, fire: f ? clamp(1 - f.d / 240) : 0 };
  }

  // A bolt the sky's keeper threw, and whether it lit anything there.
  function strike({ x, z, seed, lit }) {
    weather.strikeAt(x, z, seed).told = { lit };
    weather.flash = Math.max(weather.flash, clamp(1.1 - Math.hypot(x - listener.x, z - listener.z) / 1100, 0.12, 1));
  }

  // Stars the keeper saw begin to fall.
  function starfall(seconds) {
    director.meteors = seconds;
    audio.event('meteor', {});
    onMoment?.('Stars are falling');
  }

  return {
    life, habitat, weather, fire, director, sifter, population, stories, update, relocate, view, sounds, sound,
    hear, strike, starfall, share: (with_) => { shared = with_ || null; },
    /** Unbound's living track takes the sky, the herds, or both from the director. @param {{ sky?: boolean, herds?: boolean }} what */
    rule: (what) => { Object.assign(ruled, what); },
  };
}
