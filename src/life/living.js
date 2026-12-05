// The living layer of the game: the web of creatures, the weather and fire over it, the
// director and the sifter, and how all of it reaches the eyes and ears.
import { texture } from '../gl/gl.js';
import { Habitat } from '../world/habitat.js';
import { createWeather, underWeather } from '../world/weather.js';
import { Life, SIM_DT } from './sim.js';
import { SPECIES } from './species.js';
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
  podReply: ['podWhistle', 100, 3], fend: ['growl', 180, 1.2], rescue: ['cry', 280, 2],
};

const HUNTING = new Set(['hunt', 'charge', 'stoop', 'rise']);

export function createLiving({ gl, seed, spawn, audio, seafloor, iceDraft, reefAt, onStory, onCaught, onDanger, onMoment, onInterrupt }) {
  const habitat = new Habitat(gl, seed);
  habitat.update(spawn.x, spawn.z, true);
  const life = new Life({ seed, land: habitat, seafloor, iceDraft, reefAt });
  const population = createPopulation(life, habitat, seed);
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

  // Could the traveller have genuinely seen a thing at (x, z)? Scaled by creature angular size,
  // forest cover, fog/light, camera frustum, and terrain/canopy line of sight.
  function sighted(x, z, sourceY, lastEv = null) {
    const underwater = sourceY !== undefined;
    const sp = lastEv?.sp?.[0];
    const S = sp ? SPECIES[sp] : null;
    const macro = lastEv && (lastEv.type === 'stampede' || lastEv.type === 'fire_flee' || sp === 'serpent');
    const size = macro ? 4.6 : Math.max(S?.length ?? 1.8, S?.span ?? 0);
    let maxRange = underwater ? 105 : clamp(size * 95, 110, macro ? 440 : 380);
    if (!underwater) {
      const targetForest = habitat.covers(x, z) ? habitat.forest(x, z) : 0;
      const canopy = macro ? 0.25 : 0.48;
      maxRange *= (1 - canopy * targetForest) * (1 - 0.45 * life.fog) * (0.45 + 0.55 * life.light);
    }
    const y = sourceY ?? Math.max(habitat.height(x, z), 0) + 1.5;
    const dx = x - listener.x, dy = y - listener.y, dz = z - listener.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > maxRange) return false;
    if (!underwater && d < 18) return true;
    if (d > 0.01 && (dx * listener.forward[0] + dy * listener.forward[1] + dz * listener.forward[2]) < 0.52 * d) return false;
    let canopyHits = 0;
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      const px = listener.x + dx * t, pz = listener.z + dz * t;
      if (!habitat.covers(px, pz)) continue;
      const rayY = listener.y + dy * t;
      const bed = underwater && seafloor ? seafloor(px, pz) : habitat.height(px, pz);
      if (bed > rayY + 1) return false;
      if (!underwater && !macro && rayY < bed + 14 && habitat.forest(px, pz) > 0.65 && ++canopyHits >= 3) return false;
    }
    return true;
  }

  const sifter = new Sifter(life, {
    onStory: (s) => {
      const last = life.eventById.get(s.events.at(-1));
      let sourceY;
      if (listener.submerged) {
        const source = last && life.byId.get(last.who[0]);
        if (source?.S.realm !== 'water') return;
        sourceY = source.y;
      }
      const d = Math.hypot(s.x - listener.x, s.z - listener.z);
      const saw = sighted(s.x, s.z, sourceY, last) || (!listener.submerged && s.involvesPlayer);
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
      if (e.who[1] === 0) onCaught?.(e.sp[0]);
      return;
    }
    if (e.type === 'interrupt') {
      if (e.who[1] === 0) onInterrupt?.(e.sp[0]);
      const height = life.byId.get(e.who[0])?.y;
      sound('growl', e.x, e.z, { sp: e.sp[0] }, height, 180);
      return;
    }
    if (e.who.length > 1 && e.who[1] === 0 && HUNTING.has(e.type)) onDanger?.(e.sp[0]);
    const v = VOICES[e.type];
    if (!v) return;
    const [name, range, gap] = v;
    if (clock - (heard[name] ?? -99) < gap) return;
    const actor = life.byId.get(e.who[0]);
    const height = actor?.y;
    const pack = e.data?.pack ?? (e.sp[0] === 'wolf' ? (actor?.group?.alive || 3) : 3);
    if (sound(name, e.x, e.z, { sp: e.sp[0], pack, size: clamp((e.data?.n || 16) / 30) }, height, range)) heard[name] = clock;
  });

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
    weather.update(dt, body);
    for (const [name, bolt] of weather.drain()) {
      if (name !== 'lightning') continue;
      const ev = life.emit('lightning', [], { x: bolt.x, z: bolt.z, by: weather.by === 'director' ? 'director' : 'weather' });
      life.lightning(bolt.x, bolt.z, ev);
      if (habitat.covers(bolt.x, bolt.z) && fire.fuel(bolt.x, bolt.z) > 0.15 && rng() < (weather.dry ? 0.78 : 0.55)) {
        fire.ignite(bolt.x, bolt.z, life.emit('ignite', [], { cause: ev, x: bolt.x, z: bolt.z }), 1);
      }
      sound('thunder', bolt.x, bolt.z);
    }
    fire.update(dt, { wind: life.wind, rain: weather.rain, gust: weather.storm });
    director.update(dt, { x: body.x, z: body.z, yaw: body.yaw ?? body.heading ?? 0, night: sky.night });
    for (const [name] of director.drain()) {
      if (name === 'meteor') {
        audio.event('meteor', {});
        onMoment?.('Stars are falling');
      }
    }
    life.light = clamp((sky.sun[1] + 0.06) / 0.22);
    life.rain = weather.rain;
    life.fog = weather.rain * 0.45;
    life.setPlayer(present ? body : null);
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
    if (submerged) return { sky, creatures, flash: 0, meteors: 0 };
    if (fire.version !== uploaded) {
      uploaded = fire.version;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scorch.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIRE_SIZE, FIRE_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, fire.bytes);
    }
    const under = underWeather(sky, weather);
    under.rainbow = weather.rainbow * smoothstep(0.0, 0.06, sky.sun[1]) * (1 - smoothstep(0.45, 0.68, sky.sun[1]));
    return {
      sky: under,
      creatures,
      ground: { scorch, scorchMap: fire.map, wet: weather.wet, storm: weather.storm },
      elements: { fire, bolts: weather.bolts, rain: weather.rain, ground: (x, z) => habitat.height(x, z) },
      ecoVfx: vfx(),
      flash: weather.flash * 0.3,
      meteors: clamp(director.meteors / 5),
    };
  }

  // Sky-legible ecological VFX cues for stampeding herds, dolphin frenzies/serpents, and kill-circling ravens.
  function vfx() {
    const dust = [];
    const foam = [];
    const ravens = [];
    const now = life.time;
    const seenCarcass = new Set();
    for (const g of life.groups) {
      if (!g.alive) continue;
      if (g.sp === 'aurochs' || g.sp === 'deer') {
        let running = 0;
        for (const c of g.members) if (c.alive && c.speed > c.S.trot * 0.9) running++;
        const stampeding = !!g.stampede || running >= 4;
        const marching = g.march > now && g.alive >= 6;
        if (stampeding || marching) {
          const y = Math.max(habitat.height(g.x, g.z), 0);
          const weight = g.sp === 'aurochs' ? 1.2 : 0.85;
          const strength = clamp(((stampeding ? running : g.alive * 0.5) / 14) * weight, 0.25, 1);
          dust.push({ x: g.x, y, z: g.z, strength });
        }
      } else if (g.sp === 'dolphin') {
        if (g.frenzy && now - g.frenzy.t < 24) {
          const fade = clamp(1 - (now - g.frenzy.t) / 24, 0.2, 1);
          foam.push({ x: g.frenzy.x, z: g.frenzy.z, strength: clamp(0.65 + fade * 0.35, 0.3, 1) });
        } else if (g.hunt?.ball && now - g.hunt.t < 35) {
          foam.push({ x: g.x, z: g.z, strength: 0.55 });
        }
      } else if (g.sp === 'serpent') {
        for (const c of g.members) {
          if (c.alive && (c.state === 'rise' || c.state === 'chase') && c.y > -12) {
            foam.push({ x: c.x, z: c.z, strength: clamp(1 - Math.max(0, -c.y) / 14, 0.35, 1) });
          }
        }
      } else if (g.sp === 'raven') {
        let gathering = 0, rx = 0, ry = 0, rz = 0;
        for (const c of g.members) {
          if (c.alive && c.state === 'gather') {
            gathering++;
            rx += c.x; ry += c.y; rz += c.z;
          }
        }
        if (gathering >= 2) {
          const key = `${Math.round(rx / gathering / 16)},${Math.round(rz / gathering / 16)}`;
          if (!seenCarcass.has(key)) {
            seenCarcass.add(key);
            ravens.push({ x: rx / gathering, y: ry / gathering, z: rz / gathering });
          }
        }
      }
    }
    return { dust, foam, ravens };
  }

  const thermalAt = (x, z, y = null) => fire.thermalAt(x, z, y);
  const sleeperPulse = (x, z, radius = 280) => life.sleeperPulse(x, z, radius);

  function sounds(body) {
    const f = fire.near(body.x, body.z, 240);
    return { rain: weather.rain, storm: weather.gloom, fire: f ? clamp(1 - f.d / 240) : 0 };
  }

  return { life, habitat, weather, fire, director, sifter, population, stories, update, relocate, view, sounds, sound, vfx, thermalAt, sleeperPulse };
}
