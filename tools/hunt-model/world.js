// The world a bot plays in: the real flight, mount, traveller, animals, director, weather and
// mystery on the coarse living-land map. Ground detail under 12 m, trees and wonders are missing.
import { Habitat } from '../../src/world/habitat.js';
import { TerrainMap } from '../../src/world/terrain-map.js';
import { findSpawn } from '../../src/world/spawn.js';
import { createClock } from '../../src/world/clock.js';
import { createWeather } from '../../src/world/weather.js';
import { createFlight } from '../../src/sim/flight.js';
import { createTraveller } from '../../src/sim/traveller.js';
import { createMystery } from '../../src/mystery/mystery.js';
import { createPopulation } from '../../src/life/world.js';
import { createDirector } from '../../src/life/director.js';
import { Fire } from '../../src/life/fire.js';
import { Life, SIM_DT } from '../../src/life/sim.js';
import { createBeast } from './beast.js';
import { createRng, hashInts } from '../../src/core/rng.js';
import { clamp } from '../../src/core/math.js';

export const DT = 1 / 120;
const spawns = new Map();
let terrain = null;

function wakingPlace(gl, seed, sun, key) {
  if (!spawns.has(seed)) {
    terrain = new TerrainMap(gl, seed);
    terrain.update(0, 0, key, { all: true, immediate: true });
    spawns.set(seed, findSpawn(terrain, sun));
  }
  return spawns.get(seed);
}

// The closed disc the web is judged in (copied from tools/lab.html).
function arenaSite(h, r = 800) {
  let best = null;
  for (let a = 0; a < 8; a++) {
    const ox = Math.cos(a * Math.PI / 4) * 3300, oz = Math.sin(a * Math.PI / 4) * 3300;
    h.update(ox, oz, true);
    for (let z = oz - 1040; z <= oz + 1040; z += 260) for (let x = ox - 1040; x <= ox + 1040; x += 260) {
      let land = 0, shallow = 0, deep = 0, n = 0;
      for (let j = -r; j <= r; j += 85) for (let i = -r; i <= r; i += 85) {
        if (i * i + j * j > r * r) continue;
        const y = h.height(x + i, z + j);
        n++;
        if (y > 3 && h.slope(x + i, z + j) < 0.45 && y < 900) land++;
        else if (y > -1.5 && y < 0.8) shallow++;
        else if (y < -30) deep++;
      }
      const score = -Math.abs(land / n - 0.5) + Math.min((shallow / n) * 9, 0.4) + Math.min((deep / n) * 2, 0.3);
      if (!best || score > best.score) best = { x, z, r, score };
    }
  }
  h.update(best.x, best.z, true);
  return best;
}

export function createWorld(gl, seed, { hours = 17.9, at = null, closed = false } = {}) {
  const clock = createClock(hours);
  const first = clock.state();
  const habitat = new Habitat(gl, seed);
  const site = closed ? arenaSite(habitat) : null;
  const spawn = site ? { x: site.x, z: site.z, y: 120, yaw: 0 } : at ? { y: 120, yaw: 0, ...at } : wakingPlace(gl, seed, createClock(17.9).state().sun, first.key);
  habitat.update(spawn.x, spawn.z, true);
  const land = {
    heightAt: (x, z) => habitat.height(x, z),
    surfaceAt: (x, z) => Math.max(habitat.height(x, z), 0),
    cutAt: () => 0,
    infoAt: (x, z) => { const k = habitat.index(x, z); return k < 0 ? { temp: 0.5, moist: 0.5 } : { temp: habitat.data[k + 2], moist: habitat.data[k + 3] }; },
    query: (list) => list.map(([x, z]) => ({ h: habitat.height(x, z) })),
  };
  const flight = createFlight(land);
  flight.place(spawn);
  const camera = { snap() {}, blend() {}, follow() {}, update() {} };
  const traveller = createTraveller({ land, flight, camera, effects: { emit() {} }, seed });
  traveller.guide = false;
  const life = new Life({ seed, land: habitat, arena: site });
  const population = createPopulation(life, habitat, seed);
  if (site) { life.populate(site.x, site.z, site.r); population.update = () => 0; } else population.update(spawn.x, spawn.z, 99);
  const fire = new Fire(createRng(hashInts(seed, 0xf17e)), habitat);
  life.fire = fire;
  const weather = createWeather(seed);
  const director = createDirector({ life, weather, seed });
  for (let i = 0; i < 360; i++) life.step(SIM_DT);
  life.mercy = life.time + 40;
  const mystery = createMystery({ land: habitat, life, weather, seed, spawn, persist: false });
  const chance = createRng(hashInts(seed, 0xa4a));
  const w = { beast: null, seed, gl, habitat, land, life, population, director, weather, mystery, flight, traveller, clock, spawn, time: 0, ticks: 0, log: [], rules: null, night: 0, sky: first };
  w.note = (type, data = {}) => w.log.push({ t: w.time, type, ...data });

  life.on((e) => {
    if (e.type === 'caught' && e.who[1] === 0) seize(e.sp[0], e);
  });
  function seize(by, e = null) {
    if (traveller.caught) return;
    if (w.rules?.refuse?.(by, e)) return;
    if (traveller.seize(by)) {
      w.note('caught', { by });
      w.rules?.caught?.(by);
    }
  }
  w.seize = seize;

  function relocate(by) {
    const p = w.body().pos;
    w.beast = null;
    // In a closed arena nobody is carried out of it.
    const a = chance() * Math.PI * 2, d = site ? chance() * site.r * 0.7 : 2900 + chance() * 1700;
    const x = (site ? site.x : p[0]) + Math.cos(a) * d, z = (site ? site.z : p[2]) + Math.sin(a) * d;
    clock.hours = (clock.hours + 1.5 + chance() * 2) % 24;
    habitat.update(x, z, true);
    habitat.update(x, z, true);
    const sky = clock.state();
    traveller.wake({ x, y: land.surfaceAt(x, z) + 380, z, yaw: Math.atan2(sky.sun[0], -sky.sun[2]), pitch: -0.05, speed: 43 });
    // The game halves a place's animals when you are carried off from it (a known bug, not
    // relied on here): what each cell held is put back once it has gone to sleep.
    const held = new Map();
    for (const c of population.cells.values()) if (c.awake) {
      const n = {};
      for (const a of life.creatures) if (!a.gone && a.alive && a.group.home === c.key) n[a.sp] = (n[a.sp] || 0) + 1;
      held.set(c.key, n);
    }
    population.update(x, z, 99);
    for (const c of population.cells.values()) if (!c.awake && held.has(c.key)) for (const sp in c.counts) c.counts[sp] = held.get(c.key)[sp] || 0;
    for (let i = 0; i < 90; i++) life.step(SIM_DT);
  }

  w.step = (cmd) => {
    const dt = DT;
    w.time += dt;
    w.ticks++;
    const lookDelta = cmd.look || [0, 0];
    const was = w.body();
    if (Number.isFinite(cmd.face) && traveller.form === 'human') {
      const d = Math.atan2(Math.sin(cmd.face - traveller.look.yaw), Math.cos(cmd.face - traveller.look.yaw));
      traveller.look.yaw += clamp(d, -5 * dt, 5 * dt);
    }
    w.rules?.before?.(dt, cmd, was);
    if (w.beast) w.beast.update(dt, cmd);
    else traveller.update(dt, cmd, { look: lookDelta, locked: true, simTime: w.time });
    if (w.beast && traveller.caught) traveller.update(dt, cmd, { look: lookDelta, locked: true, simTime: w.time });
    for (const [name, data] of traveller.drain()) {
      if (name === 'relocate') relocate(data.by);
      if (name === 'caught') mystery.dismiss();
      w.rules?.travel?.(name, data);
    }
    flight.drain();
    const me = w.body();
    if (w.ticks % 12 === 0) clock.advance(dt * 12, { climate: land.infoAt(me.pos[0], me.pos[2]) });
    if (w.ticks % 12 === 0) w.sky = clock.state();
    const sky = w.sky;
    w.night = sky.night;
    const active = !traveller.caught;
    if (w.ticks % 12 === 0) {
      weather.update(dt * 12, me);
      for (const [name, bolt] of weather.drain()) {
        if (name !== 'lightning') continue;
        const ev = life.emit('lightning', [], { x: bolt.x, z: bolt.z, by: 'weather' });
        life.lightning(bolt.x, bolt.z, ev);
      }
      director.update(dt * 12, { x: me.x, z: me.z, night: sky.night });
      director.drain();
      life.light = clamp((sky.sun[1] + 0.06) / 0.22);
      life.rain = weather.rain;
      life.fog = weather.rain * 0.45;
    }
    life.setPlayer(active ? me : null);
    if (active) w.rules?.row?.(life.player, me);
    if (w.ticks % 240 === 0) habitat.update(me.x, me.z, true);
    if (w.ticks % 60 === 30) population.update(me.x, me.z, 1);
    if (w.ticks % 8 === 0) life.step(SIM_DT);
    if (w.ticks % 4 === 0) {
      mystery.update(dt * 4, { body: me, sky, active });
      for (const [name, data] of mystery.drain()) {
        if (name === 'taken') seize('eye');
        else w.rules?.mystery?.(name, data);
        if (name === 'omen') w.note('omen', data);
      }
    }
    w.rules?.after?.(dt, cmd, me);
  };
  // Closed: the animals that are there are all there will be, and the player stays among them.
  if (site) {
    director.update = () => {};
    w.arena = { x: site.x, z: site.z, r: site.r * 0.8 };
  }
  w.body = () => (w.beast ? w.beast.body() : traveller.body());
  // Onto the ground as a person or a beast, and back.
  w.become = (kind, at = null) => {
    const b = w.body(), from = at || b;
    w.beast = kind ? createBeast(land, kind, { x: from.x, z: from.z, heading: b.heading ?? b.yaw, speed: Math.min(b.speed, 6) }) : null;
  };
  w.wing = () => {
    const b = w.body();
    traveller.walker.place({ x: b.x, z: b.z, heading: b.heading, speed: b.speed });
    traveller.form = 'human';
    w.beast = null;
    traveller.look.yaw = b.heading;
    traveller.takeWing();
  };
  w.hooves = () => {
    const b = w.body();
    traveller.walker.place({ x: b.x, z: b.z, heading: b.heading, speed: b.speed });
    traveller.form = 'human';
    w.beast = null;
  };
  w.mark = () => ({ ticks: w.ticks % 8, alpha: ((w.ticks % 8)) / 8 });
  return w;
}
