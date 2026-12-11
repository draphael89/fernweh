// Skies that turn: clouds gather, rain falls, lightning strikes the land and starts fires,
// and when it clears there is sometimes a rainbow. Seeded and stepped like the rest.
import { createRng, hashInts } from '../core/rng.js';
import { clamp, damp, smoothstep, TAU } from '../core/math.js';

export function createWeather(seed) {
  const rng = createRng(hashInts(seed, 0x57012));
  const w = {
    phase: 'clear', t: 0, length: 240, target: 0,
    gloom: 0, rain: 0, wet: 0, storm: 0.1, rainbow: 0, flash: 0,
    nextBolt: 6, bolts: [],
    events: [],
    // In a shared world one traveller's game keeps the sky and the others follow it: they turn
    // no phases and throw no bolts of their own (src/net/coop.js).
    follow: false,
    // Under Unbound the sky is ruled from outside (src/unbound/living/): { gloom, rain, rainbow },
    // each 0 to 1, said every tick by the storms that are abroad. While it is set this turns no
    // phases, throws no bolts and draws no chance: it only eases toward what it is told.
    ruled: null,
  };

  // The director, or the passage of time, brews a storm.
  w.brew = (strength = 1, by = 'weather') => {
    if (w.phase === 'gathering' || w.phase === 'storm') return false;
    w.phase = 'gathering';
    w.t = 0;
    w.length = 35;
    w.target = clamp(strength, 0.4, 1);
    w.by = by;
    return true;
  };

  w.clear = () => {
    w.phase = 'clear';
    w.t = 0;
    w.length = rng.range(220, 520);
    w.target = 0;
  };

  function strike(x, z, near) {
    const a = rng() * TAU, d = near ? rng.range(70, 420) : rng.range(250, 1300);
    const bolt = { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, age: 0, seed: rng.int(1e6) };
    w.bolts.push(bolt);
    w.events.push(['lightning', bolt]);
    return bolt;
  }
  w.strikeAt = (x, z, seed) => {
    const bolt = { x, z, age: 0, seed: seed ?? rng.int(1e6) };
    w.bolts.push(bolt);
    w.events.push(['lightning', bolt]);
    return bolt;
  };

  // The sky as it is told to be (w.ruled): the same easing as below, and nothing else.
  function obey(dt) {
    const r = w.ruled;
    w.gloom = damp(w.gloom, clamp(r.gloom ?? 0), 0.8, dt);
    w.rain = damp(w.rain, clamp(r.rain ?? 0), 0.9, dt);
    w.storm = damp(w.storm, 0.1 + w.gloom * 0.9, 0.7, dt);
    w.wet = clamp(w.wet + (w.rain > 0.15 ? dt * 0.06 * w.rain : -dt / 110));
    w.rainbow = damp(w.rainbow, clamp(r.rainbow ?? 0), 0.25, dt);
    w.flash = Math.max(0, w.flash - dt * 3.2);
    for (const b of w.bolts) b.age += dt;
    w.bolts = w.bolts.filter((b) => b.age < (b.life ?? 0.5) + 0.05);
  }

  w.update = (dt, { x = 0, z = 0 } = {}) => {
    if (w.ruled) return obey(dt);
    w.t += dt;
    if (!w.follow && w.t > w.length) {
      if (w.phase === 'clear') w.brew(rng.range(0.55, 1));
      else if (w.phase === 'gathering') { w.phase = 'storm'; w.t = 0; w.length = rng.range(70, 150); }
      else if (w.phase === 'storm') { w.phase = 'passing'; w.t = 0; w.length = 55; }
      else w.clear();
    }
    const k = w.t / w.length;
    const gloom = w.phase === 'gathering' ? w.target * smoothstep(0, 1, k) : w.phase === 'storm' ? w.target : w.phase === 'passing' ? w.target * (1 - smoothstep(0, 1, k)) : 0;
    w.gloom = damp(w.gloom, gloom, 0.8, dt);
    const rain = w.phase === 'storm' ? w.target * smoothstep(0, 0.12, k) : w.phase === 'passing' ? w.target * (1 - smoothstep(0, 0.45, k)) : 0;
    w.rain = damp(w.rain, rain, 0.9, dt);
    w.storm = damp(w.storm, 0.1 + w.gloom * 0.9, 0.7, dt);
    w.wet = clamp(w.wet + (w.rain > 0.15 ? dt * 0.06 * w.rain : -dt / 110));
    w.rainbow = damp(w.rainbow, w.phase === 'passing' ? smoothstep(0.15, 0.45, k) : 0, 0.25, dt);
    w.flash = Math.max(0, w.flash - dt * 3.2);
    if (!w.follow && (w.phase === 'storm' || (w.phase === 'gathering' && k > 0.7)) && w.target > 0.5) {
      w.nextBolt -= dt;
      if (w.nextBolt <= 0) {
        w.nextBolt = rng.range(3.5, 13) / w.target;
        const bolt = strike(x, z, rng() < 0.4);
        const d = Math.hypot(bolt.x - x, bolt.z - z);
        w.flash = Math.max(w.flash, clamp(1.1 - d / 1100, 0.12, 1));
      }
    }
    for (const b of w.bolts) b.age += dt;
    w.bolts = w.bolts.filter((b) => b.age < 0.55);
  };

  w.drain = () => w.events.splice(0);
  // What a follower needs to keep the same sky, and how it takes it.
  w.told = () => ({ phase: w.phase, t: w.t, length: w.length, target: w.target, by: w.by });
  w.adopt = (s) => Object.assign(w, { phase: s.phase, t: s.t, length: s.length, target: s.target, by: s.by });
  w.clear();
  w.length = rng.range(150, 260);
  return w;
}

// How the weather bends the clock's account of the sky.
export function underWeather(sky, w) {
  const g = w.gloom;
  if (g < 0.01 && w.rainbow < 0.01) return sky;
  const shade = 1 - g * 0.72;
  return {
    ...sky,
    sunE: sky.sunE * shade,
    moonLight: sky.moonLight.map((v) => v * shade),
    coverage: sky.coverage + (0.93 - sky.coverage) * g,
    mie: sky.mie + g * 0.9,
    mist: sky.mist + g * 0.00011 + w.rain * 0.00008,
    exposure: sky.exposure * (1 + g * 0.55),
    aurora: sky.aurora * (1 - g),
  };
}
