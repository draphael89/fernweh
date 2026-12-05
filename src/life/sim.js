// The living world. Plain data in, plain data out: no DOM, no GL, no wall clock.
//
// Every creature senses (sight in a cone, hearing by how much noise others make, scent
// carried on the wind), weighs its needs and acts. Nothing here scripts an outcome. Each
// event records the event that caused it, so the sifter can follow chains afterwards.
import { SPECIES } from './species.js';
import { createRng, hashInts } from '../core/rng.js';

export const SIM_DT = 1 / 15;
const THINK = 3;               // steps between decisions, staggered by id
const BUCKET = 48;

export const GRAZERS = ['hare', 'deer', 'aurochs'];
export const HUNTERS = ['wolf', 'bear', 'eagle', 'serpent'];

const PREY = {
  wolf: ['deer', 'hare', 'aurochs'],
  bear: ['deer', 'hare', 'fish'],
  eagle: ['hare', 'fish', 'flamingo'],
  serpent: ['dolphin', 'flamingo', 'fish'],
  dolphin: ['fish'],
};
const FEARS = {
  hare: ['wolf', 'bear', 'eagle', 'human'],
  deer: ['wolf', 'bear', 'human'],
  aurochs: ['wolf', 'bear'],
  flamingo: ['wolf', 'bear', 'eagle', 'serpent', 'human', 'bird'],
  fish: ['dolphin', 'serpent', 'eagle', 'bear'],
  dolphin: ['serpent'],
  raven: [],
  wolf: [], bear: [], eagle: [], serpent: [],
};
// Food in meals: one meal takes a hunter from starving to full.
const MEALS = { hare: 0.8, deer: 3.6, aurochs: 10, wolf: 2, bear: 6, eagle: 0.6, raven: 0.2, flamingo: 0.7, fish: 0.2, dolphin: 5, serpent: 30 };
// Hunger per second; 1 means starving.
const APPETITE = { hare: 1 / 240, deer: 1 / 260, aurochs: 1 / 300, wolf: 1 / 235, bear: 1 / 520, eagle: 1 / 340, raven: 1 / 900, flamingo: 1 / 400, fish: 1 / 900, dolphin: 1 / 340, serpent: 1 / 1400 };
const BREED = { hare: [80, 170], deer: [190, 330], aurochs: [270, 430], flamingo: [200, 320], fish: [40, 90], raven: [320, 520] };
const ROOM = { hare: 2.0, deer: 1.9, aurochs: 1.7, wolf: 1.7, bear: 1.5, eagle: 1.6, raven: 1.5, flamingo: 1.6, fish: 1.35, dolphin: 1.5, serpent: 1 };
const YOUTH = 160;             // seconds to grow up
const HUMAN = { realm: 'land', length: 2.4, height: 1.75, walk: 3.2, trot: 6.5, run: 18.5, sight: 0, fov: 0, hearing: 0, smell: 0, mass: 480 };
const BIRD = { realm: 'air', length: 1.0, height: 0.4, walk: 12, trot: 24, run: 48, sight: 0, fov: 0, hearing: 0, smell: 0, mass: 6 };

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const bearing = (dx, dz) => Math.atan2(dx, -dz);

export class Life {
  constructor({ seed = 1, land, seafloor, iceDraft, reefAt, interactions = true, arena = null, removed = [] }) {
    Object.assign(this, { land, seafloor, iceDraft, reefAt, interactions, arena });
    this.seed = seed >>> 0;
    this.rng = createRng(hashInts(this.seed, 0x11fe));
    this.removed = new Set(removed);
    this.creatures = [];
    this.byId = new Map();
    this.groups = [];
    this.events = [];
    this.eventById = new Map();
    this.counts = {};
    this.caps = {};
    this.nextId = 1;
    this.nextEvent = 1;
    this.nextGroup = 1;
    this.mercy = 0;            // until then, nothing hunts the traveller
    this.time = 0;
    this.steps = 0;
    this.grassUsed = new Map();
    this.hash = new Map();
    this.player = null;
    this.nextPodCall = 0;
    this._callCool = 0;
    this._songHowlCool = 0;
    this._tremorCool = 0;
    this.wind = [0.83, 0.56];
    this.light = 1;
    this.fog = 0;
    this.rain = 0;
    this.fire = null;          // { near(x, z, r) -> { x, z, d, ev } | null }
    this.omen = null;          // { x, z, stage, ev }
    this.listeners = [];
    this.tally = { kills: 0, births: 0, deaths: {}, pairs: {}, starved: {} };
  }

  on(fn) { this.listeners.push(fn); }

  // ---------------------------------------------------------------- bookkeeping

  emit(type, who, extra = {}) {
    const first = who[0];
    const e = {
      id: this.nextEvent++, type, t: this.time,
      x: extra.x ?? first?.x ?? 0, z: extra.z ?? first?.z ?? 0,
      who: who.map((c) => c.id), sp: who.map((c) => c.sp),
      cause: extra.cause ?? null, by: extra.by ?? 'life', data: extra.data ?? null,
    };
    this.events.push(e);
    this.eventById.set(e.id, e);
    if (this.events.length > 9000) {
      for (const old of this.events.splice(0, 1500)) this.eventById.delete(old.id);
    }
    for (const fn of this.listeners) fn(e);
    return e.id;
  }

  group(sp, x, z) {
    const g = { id: this.nextGroup++, sp, x, z, gx: x, gz: z, members: [], alarm: null, hunt: null, rest: 0, next: 0, fed: 0, howl: this.rng.range(20, 90) };
    this.groups.push(g);
    return g;
  }

  spawn(sp, x, z, { group = null, size = 1, age = null, hunger = null, coat = null } = {}) {
    const S = SPECIES[sp];
    const rng = this.rng;
    const g = group || this.group(sp, x, z);
    const biome = this.land.biome(x, z);
    const c = {
      id: this.nextId++, sp, S, x, z, y: 0, px: x, pz: z, py: 0, ph: 0, pq: 0,
      heading: rng() * TAU, pitch: 0, speed: 0, phase: rng(), anim: 'idle', animT: 0,
      state: 'calm', stateT: 0, gx: x, gz: z, want: 0,
      size, age: age ?? YOUTH + rng() * 600, tint: rng(),
      coat: coat ?? (biome === 'frost' ? 1 : biome === 'desert' ? 2 : biome === 'steppe' ? 3 : 0),
      female: rng() < 0.55, hunger: hunger ?? rng.range(0.1, 0.45), stamina: 1, health: 1, fear: 0,
      alive: true, meat: 0, deadFor: 0, starving: 0, breed: rng.range(10, BREED[sp]?.[1] ?? 400),
      cause: null, causeAt: -99, huntEv: null, target: -1, threat: -1, tx: 0, tz: 0, hidden: 0,
      alt: 0, rank: g.members.length, group: g, cool: 0, mother: 0, orphan: 0,
      staggerUntil: 0, calmedByPlayer: 0, herdedUntil: 0, curiousUntil: 0,
    };
    c.y = c.py = this.restingHeight(c, x, z);
    if (S.realm === 'air') c.alt = c.y;
    g.members.push(c);
    this.creatures.push(c);
    this.byId.set(c.id, c);
    this.counts[sp] = (this.counts[sp] || 0) + 1;
    return c;
  }

  restingHeight(c, x, z) {
    const h = this.land.height(x, z);
    if (c.S.realm === 'air') return Math.max(h, 0) + 40;
    if (c.S.realm === 'water') return c.sp === 'serpent' ? -14 : c.sp === 'fish' ? -1.1 : -2.5;
    if (c.S.realm === 'wade') return Math.max(h, -0.7);
    return h;
  }

  // Finds a spot in a disc that satisfies a test on (height, slope, forest).
  spot(cx, cz, r, test, tries = 260) {
    for (let i = 0; i < tries; i++) {
      const a = this.rng() * TAU, d = Math.sqrt(this.rng()) * r;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (test(this.land.height(x, z), this.land.slope(x, z), this.land.forest(x, z))) return [x, z];
    }
    return null;
  }

  // Places groups of a species within a disc, where that species can live.
  settle(sp, count, cx, cz, r, opts = {}) {
    if (this.removed.has(sp) || count <= 0) return 0;
    const S = SPECIES[sp];
    const fits = S.realm === 'land' ? (h, s) => h > 3 && s < 0.45 && h < 900
      : S.realm === 'wade' ? (h) => h > -1.1 && h < 0.7
        : S.realm === 'water' ? (h) => h < (sp === 'serpent' ? -30 : -5)
          : () => true;
    let placed = 0;
    while (placed < count) {
      const centre = this.spot(cx, cz, r, fits);
      if (!centre) break;
      const g = this.group(sp, centre[0], centre[1]);
      const n = Math.min(count - placed, S.group[0] + this.rng.int(S.group[1] - S.group[0] + 1));
      for (let i = 0; i < n; i++) {
        const at = this.spot(centre[0], centre[1], 6 + n * 0.9, fits, 40) || centre;
        const young = this.rng() < 0.16 && S.group[0] > 1 && sp !== 'fish';
        this.spawn(sp, at[0], at[1], { group: g, size: young ? 0.55 : this.rng.range(0.9, 1.12), age: young ? this.rng() * 60 : null, ...opts });
        placed++;
      }
    }
    return placed;
  }

  // The fixed cast used to judge the web: a closed disc, nothing enters or leaves.
  populate(cx, cz, r) {
    const cast = { hare: 44, deer: 40, aurochs: 28, wolf: 10, bear: 2, eagle: 4, raven: 14, flamingo: 30, fish: 150, dolphin: 8, serpent: 1 };
    for (const [sp, n] of Object.entries(cast)) {
      const placed = this.settle(sp, n, cx, cz, r * 0.82);
      this.caps[sp] = Math.round(placed * ROOM[sp]);
    }
    return this.census();
  }

  census() {
    const out = {};
    for (const c of this.creatures) if (c.alive) out[c.sp] = (out[c.sp] || 0) + 1;
    return out;
  }

  remove(c) {
    if (c.gone) return;
    c.gone = true;
    if (c.alive) this.counts[c.sp]--;
    c.alive = false;
    c.meat = 0;
    this.byId.delete(c.id);
    const m = c.group.members;
    const i = m.indexOf(c);
    if (i >= 0) m.splice(i, 1);
  }

  die(c, how, extra = {}) {
    if (!c.alive || c === this.player) return null;
    c.alive = false;
    this.counts[c.sp]--;
    this.tally.deaths[how] = (this.tally.deaths[how] || 0) + 1;
    if (how === 'starve') this.tally.starved[c.sp] = (this.tally.starved[c.sp] || 0) + 1;
    c.state = 'dead';
    c.anim = 'dead';
    c.animT = 0;
    c.speed = 0;
    c.meat = MEALS[c.sp] * c.size;
    c.deadFor = 0;
    if (c.S.realm === 'water') c.meat = 0;
    if (c.S.realm === 'air') c.y = c.alt = Math.max(this.land.height(c.x, c.z), 0);
    const ev = how === 'kill' ? extra.ev : this.emit(how, extra.who ? [c, ...extra.who] : [c], { cause: extra.cause ?? c.cause });
    c.killEv = ev;
    // Young left behind.
    for (const k of c.group.members) {
      if (k.alive && k.mother === c.id && k.age < YOUTH) {
        k.orphan = this.emit('orphan', [k, c], { cause: ev });
        this.mark(k, k.orphan);
        k.mother = 0;
      }
    }
    return ev;
  }

  kill(hunter, prey, cause) {
    if (prey === this.player) {
      this.emit('caught', [hunter, prey], { cause });
      return null;
    }
    this.tally.kills++;
    const pair = `${hunter.sp}>${prey.sp}`;
    this.tally.pairs[pair] = (this.tally.pairs[pair] || 0) + 1;
    const ev = this.emit('kill', [hunter, prey], { cause, x: prey.x, z: prey.z });
    this.die(prey, 'kill', { ev });
    prey.killer = hunter.id;
    hunter.group.fed += MEALS[prey.sp] * prey.size;
    return ev;
  }

  mark(c, ev) {
    c.cause = ev;
    c.causeAt = this.time;
  }

  recent(c, within = 30) {
    return this.time - c.causeAt < within ? c.cause : null;
  }

  setState(c, s) {
    if (c.state !== s) {
      c.state = s;
      c.stateT = 0;
    }
  }

  // ---------------------------------------------------------------- senses

  rebuild() {
    this.hash.clear();
    const add = (c) => {
      const k = (Math.floor(c.x / BUCKET) << 16) ^ (Math.floor(c.z / BUCKET) & 0xffff);
      let cell = this.hash.get(k);
      if (!cell) this.hash.set(k, (cell = []));
      cell.push(c);
    };
    for (const c of this.creatures) if (!c.gone) add(c);
    if (this.player) add(this.player);
  }

  near(x, z, r, fn, y = null) {
    const x0 = Math.floor((x - r) / BUCKET), x1 = Math.floor((x + r) / BUCKET);
    const z0 = Math.floor((z - r) / BUCKET), z1 = Math.floor((z + r) / BUCKET);
    const r2 = r * r;
    for (let i = x0; i <= x1; i++) {
      for (let j = z0; j <= z1; j++) {
        const cell = this.hash.get((i << 16) ^ (j & 0xffff));
        if (!cell) continue;
        for (const o of cell) {
          // A diving dolphin can pass directly under a school or another pod.
          const dy = y !== null && o.sp === 'dolphin' ? o.y - y : 0;
          const d2 = (o.x - x) ** 2 + (o.z - z) ** 2 + dy * dy;
          if (d2 <= r2) fn(o, d2);
        }
      }
    }
  }

  // The nearest living thing that passes a test.
  closest(c, r, test) {
    let best = null, bd = r * r;
    this.near(c.x, c.z, r, (o, d2) => {
      if (o !== c && d2 < bd && test(o)) {
        best = o;
        bd = d2;
      }
    }, c.y);
    return best;
  }

  // How clearly a senses b: 1 seen, 0.7 heard, 0.5 smelled, 0 unaware.
  detect(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const dy = (a.sp === 'dolphin' || b.sp === 'dolphin') && a.S.realm === 'water' && b.S.realm === 'water' ? a.y - b.y : 0;
    const d = Math.hypot(dx, dy, dz);
    const S = a.S;
    const night = a.sp === 'wolf' || a.sp === 'serpent' ? 0.85 : 0.45;
    const light = night + (1 - night) * this.light;
    const cover = b.S.realm === 'land' ? 1 - 0.55 * this.land.forest(b.x, b.z) : 1;
    const big = clamp(0.65 + b.S.length * 0.2, 0.65, 1.35);
    const head = a.anim === 'graze' || a.anim === 'eat' ? 0.65 : 1;
    // A low, slow approach is hard to see.
    const creeping = b.anim === 'stalk' || b.crouch ? 0.38 : b.speed < 0.2 ? 0.75 : 1;
    const sight = S.sight * light * cover * big * head * creeping * (1 - 0.5 * this.fog);
    if (d < sight && Math.abs(wrap(bearing(dx, dz) - a.heading)) < S.fov / 2) return 1;
    const noise = b.anim === 'stalk' || b.crouch ? 0.08 : 0.12 + 0.88 * clamp((b.speed || 0) / (b.S.run * 0.7), 0, 1);
    if (d < S.hearing * noise * (1 - 0.6 * this.rain)) return 0.7;
    // Scent travels with the wind: a smells b when b is upwind.
    if (S.smell && d < S.smell * (1 - 0.8 * this.rain) && d > 1 && (-dx * this.wind[0] - dz * this.wind[1]) / d > 0.62) return 0.5;
    return 0;
  }

  danger(c) {
    if (!this.interactions) return null;
    const fears = FEARS[c.sp];
    if (!fears.length) return null;
    let best = null, level = 0;
    const range = Math.max(c.S.sight, c.S.hearing) * 1.1;
    this.near(c.x, c.z, range, (o, d2) => {
      if (o === c || !o.alive || o.hidden > this.time || !fears.includes(o.sp)) return;
      if (o === this.player && c.calmedByPlayer > this.time) return;
      if (o.sp === 'bird' && (o.y - Math.max(this.land.height(o.x, o.z), 0) > 28 || d2 > 70 * 70)) return;
      if (o.sp === 'eagle' && o.state !== 'stoop' && d2 > 40 * 40) return;
      // A serpent far below troubles nobody.
      if (o.sp === 'serpent' && o.state !== 'rise') return;
      const sensed = this.detect(c, o);
      if (!sensed) return;
      const intent = o.target === c.id ? 1.7 : o.state === 'chase' || o.state === 'stoop' || o.state === 'hunt' ? 1.35 : o.state === 'feed' || o.state === 'rest' ? 0.35 : o.sp === 'human' ? 0.9 : 0.8;
      const v = sensed * intent * clamp(1.25 - Math.sqrt(d2) / (range * 0.85), 0, 1);
      if (v > level) {
        level = v;
        best = o;
      }
    }, c.y);
    return best ? { o: best, level } : null;
  }

  carcass(c, r, test = () => true) {
    if (!this.interactions) return null;
    let best = null, score = 0;
    this.near(c.x, c.z, r, (o, d2) => {
      if (o.alive || o.gone || !(o.meat > 0.05) || o.id === c.avoid || (o.sp === 'wolf' && c.sp === 'wolf') || !test(o)) return;
      if (c.S.realm === 'land' && this.land.height(o.x, o.z) < -0.4) return;
      const v = o.meat / (30 + Math.sqrt(d2));
      if (v > score) {
        score = v;
        best = o;
      }
    });
    return best;
  }

  // ---------------------------------------------------------------- the step

  step(dt = SIM_DT) {
    this.time += dt;
    this.steps++;
    this.rebuild();
    if (this.player) this.playerActions(dt);
    if (this.steps % 5 === 1) this.tendGroups(dt * 5);
    const n = this.creatures.length;
    for (let i = 0; i < n; i++) {
      const c = this.creatures[i];
      if (c.gone) continue;
      c.px = c.x; c.pz = c.z; c.py = c.y; c.ph = c.heading; c.pq = c.phase;
      if (!c.alive) {
        c.deadFor += dt;
        if (c.deadFor > 200 || (c.meat <= 0.05 && c.deadFor > 45)) this.remove(c);
        continue;
      }
      this.needs(c, dt);
      if (!c.alive) continue;
      if ((this.steps + c.id) % THINK === 0) this.think(c, dt * THINK);
      this.move(c, dt);
    }
    if (this.steps % 90 === 0) this.creatures = this.creatures.filter((c) => !c.gone);
  }

  needs(c, dt) {
    c.stateT += dt;
    c.animT += dt;
    c.age += dt;
    c.cool -= dt;
    if (c.size < 1 && c.age < YOUTH) c.size = 0.55 + 0.45 * (c.age / YOUTH);
    c.hunger = clamp(c.hunger + APPETITE[c.sp] * dt * (c.speed > c.S.trot ? 1.5 : 1), 0, 1);
    const effort = c.speed > c.S.trot * 1.15;
    c.stamina = clamp(c.stamina + (effort ? -dt / c.S.stamina : dt / (c.S.stamina * 2.6)), 0, 1);
    c.fear = Math.max(0, c.fear - dt * 0.13);
    c.health = Math.min(1, c.health + dt / 240);
    if (c.hunger >= 1) {
      c.starving += dt;
      if (c.starving > 80 && c.sp !== 'serpent' && c.sp !== 'fish') this.die(c, 'starve');
    } else c.starving = Math.max(0, c.starving - dt);
    if (c.alive && BREED[c.sp]) this.breed(c, dt);
    if (this.fire && c.S.realm === 'land') {
      const f = this.fire.near(c.x, c.z, 3.5);
      if (f) {
        c.health -= dt * 0.45;
        if (c.health <= 0) this.die(c, 'burned', { cause: f.ev });
      }
    }
  }

  breed(c, dt) {
    c.breed -= dt;
    if (c.breed > 0 || c.age < YOUTH) return;
    const [a, b] = BREED[c.sp];
    c.breed = this.rng.range(a, b);
    if (!c.female && c.sp !== 'fish') return;
    if (c.hunger > 0.55 || (c.sp !== 'fish' && c.state === 'flee')) return;
    const cap = this.caps[c.sp] ?? 0;
    const room = 1 - (this.counts[c.sp] || 0) / Math.max(cap, 1);
    if (this.rng() > room * 2.6) return;
    const kid = this.spawn(c.sp, c.x + this.rng.range(-1.5, 1.5), c.z + this.rng.range(-1.5, 1.5), { group: c.group, size: 0.55, age: 0, hunger: 0.15, coat: c.coat });
    kid.mother = c.id;
    this.tally.births++;
    if (c.sp !== 'fish') this.emit('birth', [kid, c]);
  }

  tendGroups(dt) {
    for (const g of this.groups) {
      const m = g.members;
      let n = 0, x = 0, z = 0, running = 0;
      for (const c of m) {
        if (!c.alive) continue;
        n++; x += c.x; z += c.z;
        if (c.speed > c.S.trot * 1.2) running++;
      }
      g.alive = n;
      if (!n) continue;
      g.x = x / n;
      g.z = z / n;
      g.howl -= dt;
      if (g.alarm && g.alarm.until < this.time) g.alarm = null;
      if (g.stampede && running < 4) g.stampede = null;
      if ((g.sp === 'aurochs' || g.sp === 'deer') && running >= 8 && !g.stampede && g.alarm) {
        const lead = m.find((c) => c.alive);
        g.stampede = this.emit('stampede', [lead], { cause: g.alarm.ev, x: g.x, z: g.z, data: { n: running } });
      }
      if (g.stampede) this.trample(g);
      if (this.time > g.next) this.wander(g);
    }
    // A pack that has eaten well raises young.
    for (const g of this.groups) {
      const room = (this.caps[g.sp] ?? 0) - (this.counts[g.sp] || 0);
      const need = g.sp === 'wolf' ? 12 : g.sp === 'dolphin' ? 9 : g.sp === 'eagle' ? 2.5 : g.sp === 'bear' ? 14 : 0;
      if (need && g.fed >= need && room > 0 && g.alive > 0) {
        g.fed = 0;
        const parent = g.members.find((c) => c.alive && c.age >= YOUTH);
        if (parent) {
          const kid = this.spawn(g.sp, parent.x + 1, parent.z + 1, { group: g, size: 0.55, age: 0, hunger: 0.1, coat: parent.coat });
          kid.mother = parent.id;
          this.tally.births++;
          this.emit('birth', [kid, parent]);
        }
      }
    }
  }

  // Where a group means to go next.
  wander(g) {
    const rng = this.rng;
    g.next = this.time + rng.range(18, 50);
    const S = SPECIES[g.sp];
    if (g.sp === 'wolf' && this.interactions) {
      const hungry = g.members.some((w) => w.alive && w.hunger > 0.35);
      if (hungry) {
        let herd = null, nd = 1100;
        for (const o of this.groups) {
          if ((o.sp !== 'deer' && (o.sp !== 'aurochs' || g.wary > this.time)) || !o.alive) continue;
          const d = Math.hypot(o.x - g.x, o.z - g.z) * rng.range(0.7, 1.3);
          if (d < nd) { nd = d; herd = o; }
        }
        if (herd) {
          // Close in from downwind.
          g.gx = herd.x + this.wind[0] * 70;
          g.gz = herd.z + this.wind[1] * 70;
          g.next = this.time + rng.range(10, 22);
          return;
        }
      }
    }
    if (g.sp === 'dolphin' && this.interactions && g.members.some((c) => c.alive && c.hunger > 0.4)) {
      // A hungry pod goes after the nearest school.
      let school = null, sd = 900;
      for (const o of this.groups) {
        if (o.sp !== 'fish' || !o.alive) continue;
        const d = Math.hypot(o.x - g.x, o.z - g.z) * rng.range(0.8, 1.25);
        if (d < sd) { sd = d; school = o; }
      }
      if (school) {
        g.gx = school.x;
        g.gz = school.z;
        g.next = this.time + rng.range(8, 16);
        return;
      }
    }
    if (S.realm === 'wade') {
      const at = this.spot(g.x, g.z, 220, (h) => h > -1 && h < 0.5, 50);
      if (at) { g.gx = at[0]; g.gz = at[1]; }
      return;
    }
    let best = null, score = -1;
    for (let i = 0; i < 9; i++) {
      const a = rng() * TAU, d = rng.range(25, S.realm === 'air' ? 320 : g.sp === 'wolf' ? 260 : 130);
      let x = g.x + Math.cos(a) * d, z = g.z + Math.sin(a) * d;
      if (this.arena) {
        const dx = x - this.arena.x, dz = z - this.arena.z, r = Math.hypot(dx, dz);
        if (r > this.arena.r * 0.9) { x = this.arena.x + (dx / r) * this.arena.r * 0.6; z = this.arena.z + (dz / r) * this.arena.r * 0.6; }
      }
      const h = this.land.height(x, z);
      let v = rng() * 0.25;
      if (S.realm === 'land') v += h > 2 && this.land.slope(x, z) < 0.5 ? (GRAZERS.includes(g.sp) ? this.grassAt(x, z) : 0.5) + (g.sp === 'bear' ? this.land.forest(x, z) : 0) : -2;
      else if (S.realm === 'wade') v += h > -1 && h < 0.6 ? 1 : -1 - Math.abs(h) * 0.05;
      else if (S.realm === 'water') v += h < -6 ? 0.8 : -2;
      if (v > score) { score = v; best = [x, z]; }
    }
    if (best && score > -0.5) { g.gx = best[0]; g.gz = best[1]; }
  }

  grassAt(x, z) {
    const k = `${Math.floor(x / 32)},${Math.floor(z / 32)}`;
    const used = this.grassUsed.get(k);
    const base = this.land.grass(x, z);
    if (!used) return base;
    const left = Math.min(1, used.v + (this.time - used.t) / 260);
    return base * left;
  }

  graze(c, dt) {
    const here = this.grassAt(c.x, c.z);
    if (here < 0.06) return 0;
    c.hunger = Math.max(0, c.hunger - (dt / 13) * (0.35 + here));
    const k = `${Math.floor(c.x / 32)},${Math.floor(c.z / 32)}`;
    const u = this.grassUsed.get(k);
    const left = u ? Math.min(1, u.v + (this.time - u.t) / 260) : 1;
    this.grassUsed.set(k, { v: Math.max(0.05, left - (dt * c.S.mass ** 0.5) / 5200), t: this.time });
    return here;
  }

  trample(g) {
    for (const c of g.members) {
      if (!c.alive || c.speed < c.S.trot) continue;
      const hit = this.interactions ? this.closest(c, 1.2 + c.S.length * 0.45, (o) => o.alive && o.sp !== c.sp && o.S.realm === 'land' && o.S.mass < c.S.mass * 0.8) : null;
      if (hit && hit.cool <= 0) {
        hit.cool = 5;
        // A hunter is light on its feet, and mostly gets out of the way.
        if (hit.sp === 'wolf') hit.group.wary = this.time + 320;
        if ((hit.sp === 'wolf' || hit.sp === 'bear') && this.rng() < 0.78) continue;
        hit.health -= 0.2 + Math.min(0.5, (c.S.mass / Math.max(hit.S.mass, 4)) * 0.035);
        if (hit === this.player) this.emit('caught', [c, hit], { cause: g.stampede });
        else if (hit.health <= 0) this.die(hit, 'trample', { cause: g.stampede, who: [c] });
        else this.mark(hit, this.emit('bowled', [hit, c], { cause: g.stampede }));
      }
    }
  }

  // Lightning comes to the ground: death under it, panic around it.
  lightning(x, z, ev) {
    this.rebuild();
    const herds = new Set();
    this.near(x, z, 170, (o, d2) => {
      if (!o.alive || o === this.player) return;
      if (d2 < 49 && o.S.realm !== 'water') this.die(o, 'struck', { cause: ev });
      else if (o.S.realm === 'land') herds.add(o.group);
    });
    for (const g of herds) {
      if (g.sp !== 'deer' && g.sp !== 'aurochs' && g.sp !== 'hare') continue;
      const first = g.members.find((c) => c.alive);
      if (!first) continue;
      const startle = this.emit('startle', [first], { cause: ev });
      g.alarm = { x, z, until: this.time + 12, ev: startle };
      for (const c of g.members) {
        if (!c.alive) continue;
        this.setState(c, 'flee');
        c.fear = 1;
        c.tx = x;
        c.tz = z;
        this.mark(c, startle);
      }
    }
  }

  // Waking or striding Sleeper footfalls stir nearby herds and make them give the colossus wide berth.
  sleeperPulse(x, z, radius = 280) {
    if (!this.interactions || this.time < this._tremorCool) return;
    this._tremorCool = this.time + 1.2;
    this.rebuild();
    const r = Math.max(60, radius);
    const ev = this.emit('tremor', [], { x, z, by: 'sleeper' });
    const groups = new Set();
    this.near(x, z, r, (o) => {
      if (o.alive && o !== this.player && o.S.realm !== 'water') groups.add(o.group);
    });
    for (const g of groups) {
      const first = g.members.find((c) => c.alive);
      if (!first) continue;
      const dx = g.x - x, dz = g.z - z;
      const d = Math.hypot(dx, dz) || 1;
      const ux = dx / d, uz = dz / d;
      if (g.sp === 'flamingo') {
        if (d < r * 0.6) {
          const flush = this.emit('flush', [first], { cause: ev });
          const next = this.spot(x + ux * (r * 0.9), z + uz * (r * 0.9), 120, (h) => h > -1.1 && h < 0.6, 50);
          if (next) { g.gx = next[0]; g.gz = next[1]; g.next = this.time + 50; }
          for (const m of g.members) if (m.alive) { this.setState(m, 'fly'); this.mark(m, flush); }
        }
        continue;
      }
      if (g.sp === 'raven') {
        g.gx = x + ux * Math.max(d, r * 0.75);
        g.gz = z + uz * Math.max(d, r * 0.75);
        g.next = this.time + 18;
        continue;
      }
      if (g.sp === 'eagle') continue;
      // Push herd goal outward to give the colossus wide berth.
      const berth = Math.max(d + 80, r * 0.85);
      const gx = x + ux * berth, gz = z + uz * berth;
      if (this.land.height(gx, gz) > 2) { g.gx = gx; g.gz = gz; g.next = this.time + 28; }
      if (d < r * 0.5) {
        const startle = this.emit('startle', [first], { cause: ev });
        if (GRAZERS.includes(g.sp)) {
          g.alarm = { x, z, until: this.time + 14, ev: startle };
          for (const c of g.members) {
            if (!c.alive) continue;
            this.setState(c, 'flee');
            c.fear = 0.95;
            c.tx = x;
            c.tz = z;
            this.mark(c, startle);
          }
        } else {
          if (g.hunt) g.hunt = null;
          for (const c of g.members) {
            if (!c.alive) continue;
            c.target = -1; c.tx = x; c.tz = z; c.fear = 0.9;
            this.setState(c, 'driven');
            this.mark(c, startle);
          }
        }
      } else {
        // Outer ring: turn heads toward the colossus and stay watchful.
        for (const c of g.members) {
          if (!c.alive || c.state === 'flee' || c.state === 'chase' || c.state === 'charge') continue;
          this.setState(c, 'alert');
          c.gx = x; c.gz = z; c.want = 0;
        }
      }
    }
  }

  // Land ecological verbs, low aerial dive-swoop, rear-kick counterplay, and supersonic horse scattering.
  playerActions(dt) {
    const p = this.player;
    if (!p || !this.interactions) return;

    // 1. Tap R (callPulse): sharp rider call within 75 m flushes/herds grazers & flamingos away from player.
    if (p.sp === 'human' && p.callPulse && this.time >= this._callCool) {
      this._callCool = this.time + 0.6;
      const ev = this.emit('call', [p], { x: p.x, z: p.z });
      const herds = new Set();
      this.near(p.x, p.z, 75, (o) => {
        if (!o.alive || o === p) return;
        if (o.sp === 'deer' || o.sp === 'aurochs' || o.sp === 'hare' || o.sp === 'flamingo') herds.add(o.group);
        else if ((o.sp === 'wolf' || o.sp === 'bear') && (o.state === 'calm' || o.state === 'rest')) {
          o.gx = p.x; o.gz = p.z;
          this.setState(o, 'alert');
        }
      });
      for (const g of herds) {
        const lead = g.members.find((c) => c.alive);
        if (!lead) continue;
        const dx = g.x - p.x, dz = g.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        const ux = dx / d, uz = dz / d;
        if (g.sp === 'flamingo') {
          g.flush = this.emit('flush', [lead, p], { cause: ev });
          g.flushAt = this.time;
          const next = this.spot(p.x + ux * 180, p.z + uz * 180, 140, (h) => h > -1.1 && h < 0.6, 60);
          if (next) { g.gx = next[0]; g.gz = next[1]; g.next = this.time + 60; }
          for (const m of g.members) if (m.alive) { this.setState(m, 'fly'); this.mark(m, g.flush); }
        } else {
          const alarm = this.emit('alarm', [lead, p], { cause: ev });
          g.alarm = { x: p.x, z: p.z, from: p.id, until: this.time + 13, ev: alarm };
          const gx = g.x + ux * 150, gz = g.z + uz * 150;
          if (this.land.height(gx, gz) > 2) { g.gx = gx; g.gz = gz; g.next = this.time + 24; }
          for (const m of g.members) {
            if (!m.alive) continue;
            m.calmedByPlayer = 0;
            m.herdedUntil = this.time + 8;
            m.fear = 1;
            m.threat = p.id;
            m.tx = p.x;
            m.tz = p.z;
            this.setState(m, 'flee');
            this.mark(m, alarm);
          }
        }
      }
    }

    // 2. Hold R (singing): deep calming song within 65 m on land calms grazers, draws ravens, evokes wolf chorus.
    if (p.sp === 'human' && p.singing) {
      p.songTime = (p.songTime || 0) + dt;
      this.near(p.x, p.z, 95, (o, d2) => {
        if (!o.alive || o === p) return;
        if (d2 <= 65 * 65 && GRAZERS.includes(o.sp)) {
          o.calmedByPlayer = this.time + 6;
          o.fear = Math.max(0, o.fear - dt * 1.4);
          if (o.threat === 0 && (o.state === 'flee' || o.state === 'alert' || o.state === 'defend')) {
            if (o.fear < 0.55 || o.state === 'defend' || o.state === 'alert') {
              this.setState(o, 'calm');
              o.threat = -1;
              if (o.group.alarm?.from === 0) o.group.alarm = null;
            }
          }
        } else if (o.sp === 'raven' && o.state !== 'gather') {
          o.curiousUntil = this.time + 6;
          o.group.gx = p.x;
          o.group.gz = p.z;
          o.group.next = this.time + 12;
        }
      });
      if (p.songTime > 1.0 && this.time >= this._songHowlCool) {
        let best = null, bd = 900;
        for (const g of this.groups) {
          if (g.sp !== 'wolf' || g.hunt?.running) continue;
          const alive = g.alive || g.members.filter((m) => m.alive).length;
          if (!alive) continue;
          const d = Math.hypot(g.x - p.x, g.z - p.z);
          if (d > 55 && d < bd) { bd = d; best = g; }
        }
        if (best) {
          const w = best.members.find((m) => m.alive && m.state !== 'driven');
          if (w) {
            this._songHowlCool = this.time + 26;
            best.howl = this.rng.range(45, 110);
            const pack = best.alive || best.members.filter((m) => m.alive).length;
            this.emit('howl', [w], { data: { pack, reply: true } });
          }
        }
      }
    } else {
      p.songTime = 0;
    }

    // 3. Low Aerial Dive-Swoop (swooping in bird form): breaks off wolf/bear hunts within 35 m and scatters them.
    if (p.sp === 'bird' && p.swooping) {
      const hitGroups = new Set();
      this.near(p.x, p.z, 35, (o) => {
        if (!o.alive || o === p || (o.sp !== 'wolf' && o.sp !== 'bear')) return;
        if (Math.abs(p.y - o.y) > 38 || o.state === 'driven') return;
        if (o.group.swoopCool > this.time) return;
        hitGroups.add(o.group);
      });
      for (const g of hitGroups) {
        g.swoopCool = this.time + 5;
        const lead = g.members.find((m) => m.alive);
        if (!lead) continue;
        let rescued = null, origCause = null;
        if (g.sp === 'wolf' && g.hunt) {
          rescued = g.hunt.id === 0 ? null : this.byId.get(g.hunt.id);
          origCause = (rescued && this.recent(rescued, 25)) || g.hunt.ev;
          g.hunt = null;
          g.rest = this.time + 14;
        } else if (g.sp === 'bear' && (lead.state === 'charge' || lead.state === 'chase')) {
          rescued = lead.target > 0 ? this.byId.get(lead.target) : null;
          origCause = (rescued && this.recent(rescued, 25)) || lead.huntEv || this.recent(lead, 25);
        }
        const ev = rescued && rescued.alive
          ? this.emit('rescue', [p, lead, rescued], { cause: origCause, x: lead.x, z: lead.z })
          : this.emit('swoop_scatter', [p, lead], { cause: origCause, x: lead.x, z: lead.z });
        for (const m of g.members) {
          if (!m.alive) continue;
          m.target = -1;
          m.huntEv = null;
          m.tx = p.x;
          m.tz = p.z;
          m.fear = 1;
          m.cool = Math.max(m.cool, 4);
          m.staggerUntil = this.time + 4.5;
          this.setState(m, 'driven');
          this.mark(m, ev);
        }
      }
    }

    // 4. Horseback Rear-Kick (rearKick): staggers & repels wolf/bear within 6.5 m for 3.5 s, emits 'fend'.
    if (p.sp === 'human' && p.rearKick) {
      this.near(p.x, p.z, 6.5, (o) => {
        if (!o.alive || o === p || (o.sp !== 'wolf' && o.sp !== 'bear')) return;
        if (o.staggerUntil > this.time) return;
        const g = o.group;
        const wasWolfHunt = o.sp === 'wolf' && g.hunt?.id === 0;
        const wasBearCharge = o.sp === 'bear' && (o.state === 'charge' || o.state === 'chase');
        const origCause = (o.sp === 'wolf' ? g.hunt?.ev : null) ?? o.huntEv ?? this.recent(o, 25);
        const ev = this.emit('fend', [p, o], { cause: origCause, x: o.x, z: o.z });
        let finalEv = ev;
        if (wasWolfHunt || wasBearCharge) {
          finalEv = this.emit('giveup', [o, p], { cause: ev, x: o.x, z: o.z });
        }
        const dx = o.x - p.x, dz = o.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        const nx = o.x + (dx / d) * 1.4, nz = o.z + (dz / d) * 1.4;
        if (this.land.height(nx, nz) > 0.35) { o.x = nx; o.z = nz; }
        o.staggerUntil = this.time + 3.5;
        o.tx = p.x; o.tz = p.z; o.fear = 1;
        o.target = -1; o.huntEv = null;
        o.cool = Math.max(o.cool, 3.5);
        this.setState(o, 'driven');
        this.mark(o, finalEv);
        if (o.sp === 'wolf') {
          if (g.hunt?.id === 0) { g.hunt = null; g.rest = this.time + 14; }
          for (const w of g.members) {
            if (!w.alive || w === o) continue;
            if (Math.hypot(w.x - p.x, w.z - p.z) < 12) {
              w.staggerUntil = this.time + 3.5;
              w.tx = p.x; w.tz = p.z; w.fear = 1; w.target = -1; w.huntEv = null;
              w.cool = Math.max(w.cool, 3.5);
              this.setState(w, 'driven');
              this.mark(w, finalEv);
            }
          }
        }
      });
    }

    // 5. Supersonic Horse Scattering: when galloping > 26 m/s, nearby land animals (< 10 m) scatter laterally.
    if (p.sp === 'human' && p.speed > 26) {
      const fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
      this.near(p.x, p.z, 10, (o, d2) => {
        if (!o.alive || o === p || o.S.realm !== 'land') return;
        const dx = o.x - p.x, dz = o.z - p.z;
        const side = dx * -fz + dz * fx >= 0 ? 1 : -1;
        let px = -fz * side * 0.88 + fx * 0.22;
        let pz = fx * side * 0.88 + fz * 0.22;
        const pl = Math.hypot(px, pz) || 1;
        px /= pl; pz /= pl;
        const push = clamp((10 - Math.sqrt(d2)) * 0.34, 0.45, 2.8);
        const nx = o.x + px * push, nz = o.z + pz * push;
        if (this.land.height(nx, nz) > 0.35) { o.x = nx; o.z = nz; }
        o.heading = bearing(px, pz);
        o.speed = Math.max(o.speed, o.S.run * 1.15);
        o.tx = p.x; o.tz = p.z; o.fear = 1;
        if (GRAZERS.includes(o.sp)) {
          if (!o.group.alarm) {
            const ev = this.emit('alarm', [o, p], { x: o.x, z: o.z });
            o.group.alarm = { x: p.x, z: p.z, from: p.id, until: this.time + 10, ev };
          }
          this.setState(o, 'flee');
          this.go(o, o.x + px * 45, o.z + pz * 45, o.S.run);
          this.mark(o, o.group.alarm.ev);
        } else {
          o.target = -1; o.huntEv = null; o.cool = Math.max(o.cool, 2.5);
          if (o.group.hunt) o.group.hunt = null;
          o.staggerUntil = Math.max(o.staggerUntil || 0, this.time + 3.0);
          this.setState(o, 'driven');
          this.go(o, o.x + px * 35, o.z + pz * 35, o.S.run);
        }
      });
    }

    // Consume latched one-shot pulses.
    p.callPulse = false;
    p.rearKick = false;
  }

  // ---------------------------------------------------------------- decisions

  think(c, dt) {
    if (c.S.realm !== 'water' && this.omen && this.omen.stage >= 1 && this.unearthly(c, dt)) return;
    if (c.S.realm === 'land' && this.fire && this.flame(c)) return;
    switch (c.sp) {
      case 'hare': case 'deer': case 'aurochs': this.grazer(c, dt); break;
      case 'wolf': this.wolf(c, dt); break;
      case 'bear': this.bear(c, dt); break;
      case 'eagle': this.eagle(c, dt); break;
      case 'raven': this.raven(c, dt); break;
      case 'flamingo': this.flamingo(c, dt); break;
      case 'fish': this.fish(c, dt); break;
      case 'dolphin': this.dolphin(c, dt); break;
      case 'serpent': this.serpent(c, dt); break;
    }
  }

  go(c, x, z, speed) {
    c.gx = x;
    c.gz = z;
    c.want = speed;
  }

  away(c, x, z, speed, jink = 0) {
    const a = Math.atan2(c.z - z, c.x - x) + jink;
    this.go(c, c.x + Math.cos(a) * 30, c.z + Math.sin(a) * 30, speed);
  }

  flame(c) {
    const f = this.fire.near(c.x, c.z, 46);
    if (!f) return false;
    const g = c.group;
    if (!g.fireEv || g.fireOf !== f.ev) {
      g.fireOf = f.ev;
      g.fireEv = this.emit('fire_flee', [c], { cause: f.ev });
    }
    this.mark(c, g.fireEv);
    if (!g.alarm) g.alarm = { x: f.x, z: f.z, until: this.time + 8, ev: g.fireEv };
    this.setState(c, 'flee');
    c.fear = 1;
    c.tx = f.x;
    c.tz = f.z;
    c.target = -1;
    if (g.hunt) g.hunt = null;
    this.away(c, f.x, f.z, c.S.run);
    return true;
  }

  // The first warning needs witnesses within sight. Prefer animals already on the
  // approach. Where the player finds an empty meadow, let a small local herd be there.
  omenWitness(body) {
    const fx = Math.sin(body.yaw), fz = -Math.cos(body.yaw);
    const eye = body.y + 2;
    const visible = (x, y, z) => {
      const dx = x - body.x, dz = z - body.z, d = Math.hypot(dx, dz);
      if (d < 8 || d > 125 || dx * fx + dz * fz < d * 0.79 || Math.abs(y - eye) > d * 0.43) return false;
      for (let step = 1; step < 6; step++) {
        const t = step / 6;
        if (this.land.height(body.x + dx * t, body.z + dz * t) > eye + (y - eye) * t) return false;
      }
      return true;
    };
    const herd = this.groups.find(g => (g.sp === 'deer' || g.sp === 'aurochs')
      && g.members.filter(c => c.alive && visible(c.x, c.y + 1.25, c.z)).length >= 2);
    if (herd) return herd;
    if (this.arena) return null;
    const sp = this.removed.has('deer') ? 'aurochs' : 'deer';
    if (!this.removed.has(sp)) {
      for (const d of [38, 58, 85, 108]) for (const a of [0.34, -0.34, 0]) {
        const x = body.x + Math.sin(body.yaw + a) * d, z = body.z - Math.cos(body.yaw + a) * d;
        const positions = [];
        for (const [side, ahead] of [[-6, 2], [-2, 0], [4, -2], [7, 4]]) {
          const px = x - fz * side + fx * ahead, pz = z + fx * side + fz * ahead;
          const h = this.land.height(px, pz);
          if (h > 1 && this.land.slope(px, pz) < 0.42 && this.land.forest(px, pz) < 0.52 && visible(px, h + 1.25, pz)) positions.push([px, pz]);
        }
        if (positions.length < 3) continue;
        const group = this.group(sp, x, z);
        for (const [px, pz] of positions) this.spawn(sp, px, pz, { group });
        return group;
      }
    }
    // At sea or above the summits there is no ground in sight. A passing flight
    // of ravens can show the same turn without planting land animals in water.
    if (this.removed.has('raven')) return null;
    const x = body.x + fx * 55, z = body.z + fz * 55;
    const g = this.group('raven', x, z);
    for (let j = 0; j < 4; j++) {
      const side = (j - 1.5) * 4;
      const c = this.spawn('raven', x - fz * side, z + fx * side, { group: g });
      c.alt = c.py = c.y = Math.max(eye + 7 + j, this.land.height(c.x, c.z) + 7);
    }
    return g;
  }

  unearthly(c, dt) {
    const o = this.omen, g = c.group;
    if (o.witness != null && o.witness !== g.id) return false;
    if (g.omenOf !== o.ev || g.omenStage !== o.stage) {
      g.omenOf = o.ev;
      g.omenStage = o.stage;
      g.omenEv = this.emit(o.stage >= 2 ? 'panic' : 'turned', [c], { cause: o.stage >= 2 && g.omenEv ? g.omenEv : o.ev });
      if (o.stage >= 2) g.alarm = { x: o.x, z: o.z, until: this.time + 20, ev: g.omenEv };
    }
    this.mark(c, g.omenEv);
    g.hunt = null;
    c.target = -1;
    if (o.stage === 1) {
      // Everything stops, and faces the same way.
      this.setState(c, 'gaze');
      c.want = c.S.realm === 'air' ? c.S.walk : 0;
      c.gx = o.x;
      c.gz = o.z;
    } else {
      this.setState(c, 'flee');
      c.fear = 1;
      c.tx = o.x;
      c.tz = o.z;
      this.away(c, o.x, o.z, c.S.run, ((c.id % 7) - 3) * 0.09);
    }
    return true;
  }

  grazer(c, dt) {
    const g = c.group;
    const threat = this.danger(c);
    if (threat && threat.level > 0.2) {
      const o = threat.o;
      if (c.state !== 'flee' && c.state !== 'defend') {
        if (!g.alarm) {
          g.alarm = { x: o.x, z: o.z, from: o.id, until: this.time + 10, ev: this.emit('alarm', [c, o], { cause: o.huntEv ?? this.recent(o) }) };
        }
        this.mark(c, g.alarm.ev);
      }
      if (g.alarm) { g.alarm.x = o.x; g.alarm.z = o.z; g.alarm.until = this.time + 8; }
      c.threat = o.id;
      c.tx = o.x;
      c.tz = o.z;
      c.fear = 1;
      // A herd of great beasts turns to face the wolves instead of running (unless driven by rider call).
      if (c.sp === 'aurochs' && o.sp === 'wolf' && c.size > 0.85 && g.alive >= 7 && (c.id % 3 !== 0) && !(c.herdedUntil > this.time)) {
        this.setState(c, 'defend');
        if (!g.stood || this.time - g.stoodAt > 40) {
          g.stood = this.emit('stand', [c, o], { cause: g.alarm?.ev });
          g.stoodAt = this.time;
        }
        this.mark(c, g.stood);
      } else this.setState(c, 'flee');
    } else if (g.alarm && c.state !== 'flee' && (c.x - g.x) ** 2 + (c.z - g.z) ** 2 < 8100 && g.alarm.until - this.time > 2) {
      this.setState(c, 'flee');
      c.fear = Math.max(c.fear, 0.8);
      c.tx = g.alarm.x;
      c.tz = g.alarm.z;
      this.mark(c, g.alarm.ev);
    }

    if (c.state === 'defend') {
      const o = c.threat === 0 ? (this.player?.sp === 'human' ? this.player : null) : this.byId.get(c.threat);
      const d = o ? Math.hypot(o.x - c.x, o.z - c.z) : 1e9;
      if (o === this.player) {
        if (!o || !o.alive || d > 28 || c.calmedByPlayer > this.time) { this.setState(c, 'calm'); c.threat = -1; }
        else if (c.stateT < 2.2) { c.want = 0; c.gx = o.x; c.gz = o.z; }
        else if (d < 22) {
          this.go(c, o.x, o.z, c.S.run * 0.85);
          if (d < 2.8 && c.cool <= 0) this.gore(c, o);
        } else { c.want = 0; c.gx = o.x; c.gz = o.z; }
        return;
      }
      if (!o || !o.alive || d > 55 || c.fear < 0.25) { this.setState(c, 'calm'); c.threat = -1; }
      else if (d < 20 && (o.sp !== 'wolf' || o.state === 'stalk' || o.state === 'chase' || d < 6)) {
        // Horns go after a wolf that means harm; one that is only near is watched.
        this.go(c, o.x, o.z, c.S.run * 0.75);
        if (d < 2.6 && c.cool <= 0) this.gore(c, o);
      } else { c.want = 0; c.gx = o.x; c.gz = o.z; }
      return;
    }
    // Bull aurochs warns and charges if a rider crowds calves without calming song.
    const p = this.player;
    if (c.sp === 'aurochs' && !c.female && c.size > 0.85 && p && p.sp === 'human' && this.time > this.mercy && !(c.calmedByPlayer > this.time) && !(c.herdedUntil > this.time) && c.state !== 'flee') {
      const dp = Math.hypot(p.x - c.x, p.z - c.z);
      if (dp < 34) {
        const calfCrowded = g.members.some((k) => k.alive && k.size < 0.8 && Math.hypot(p.x - k.x, p.z - k.z) < 16);
        if (calfCrowded) {
          this.setState(c, 'defend');
          c.threat = 0;
          c.fear = 0.85;
          c.tx = p.x;
          c.tz = p.z;
          if (!g.stood || this.time - g.stoodAt > 25) {
            g.stood = this.emit('stand', [c, p], { cause: g.alarm?.ev });
            g.stoodAt = this.time;
          }
          this.mark(c, g.stood);
          c.want = 0;
          c.gx = p.x;
          c.gz = p.z;
          return;
        }
      }
    }
    if (c.state === 'flee') {
      const jink = c.sp === 'hare' ? Math.sin(c.stateT * 4.3 + c.id) * 1.1 : ((c.id % 5) - 2) * 0.07;
      this.away(c, c.tx, c.tz, c.S.run * (0.46 + 0.54 * c.stamina), jink);
      if (c.sp !== 'hare') { c.gx += (g.x - c.x) * 0.45; c.gz += (g.z - c.z) * 0.45; }
      if (c.sp === 'hare' && c.stateT > 2.5 && this.rng() < 0.025) {
        c.hidden = this.time + 22;
        this.setState(c, 'hide');
        c.want = 0;
      }
      if (c.fear < 0.22 && c.stateT > 4) this.setState(c, 'calm');
      return;
    }
    if (c.state === 'hide') {
      c.want = 0;
      if (this.time > c.hidden) this.setState(c, 'calm');
      return;
    }
    if (c.orphan && this.interactions) {
      const mum = this.closest(c, 90, (o) => o.alive && o.sp === c.sp && o.female && o.age >= YOUTH);
      if (mum) {
        this.go(c, mum.x, mum.z, c.S.trot);
        if (Math.hypot(mum.x - c.x, mum.z - c.z) < 5) {
          const ev = this.emit('adopt', [c, mum], { cause: c.orphan });
          this.move_(c, mum.group);
          c.mother = mum.id;
          c.orphan = 0;
          this.mark(c, ev);
        }
        return;
      }
    }
    if (threat) {
      this.setState(c, 'alert');
      c.want = 0;
      c.gx = threat.o.x;
      c.gz = threat.o.z;
      return;
    }
    // (threats noticed faintly are only watched)
    if (g.march > this.time) {
      this.setState(c, 'calm');
      const lane = ((c.rank % 9) - 4) * 4.5, back = (c.rank % 5) * 5;
      const a = Math.atan2(g.gz - g.z, g.gx - g.x);
      this.go(c, g.x + Math.cos(a) * (30 - back) - Math.sin(a) * lane, g.z + Math.sin(a) * (30 - back) + Math.cos(a) * lane, c.S.trot * (0.75 + (c.id % 5) * 0.06));
      return;
    }
    const spread = 9 + Math.sqrt(g.alive || 1) * (c.sp === 'aurochs' ? 5.5 : 3.8);
    const dg = Math.hypot(c.x - g.x, c.z - g.z);
    if (dg > spread * 1.6) {
      this.setState(c, 'calm');
      this.go(c, g.x, g.z, c.S.trot);
      return;
    }
    const dusk = this.light < 0.12;
    if (c.state === 'rest') {
      c.want = 0;
      if (c.stateT > 14 + (c.id % 11) || c.hunger > 0.6) this.setState(c, 'calm');
      return;
    }
    if (c.hunger < (dusk ? 0.35 : 0.1) && this.rng() < 0.02) { this.setState(c, 'rest'); return; }
    // Graze, drifting with the herd toward wherever it is heading.
    if (c.state !== 'graze' || c.stateT > 5 + (c.id % 7)) {
      this.setState(c, 'graze');
      c.stateT = 0;
      const a = this.rng() * TAU;
      const pull = Math.hypot(g.gx - g.x, g.gz - g.z) > 20 ? 0.55 : 0.1;
      c.gx = c.x + Math.cos(a) * 7 + ((g.gx - c.x) * pull) / 3;
      c.gz = c.z + Math.sin(a) * 7 + ((g.gz - c.z) * pull) / 3;
    }
    const here = this.graze(c, dt);
    c.want = c.stateT < 2.4 + (c.id % 3) || here < 0.1 ? c.S.walk * (here < 0.1 ? 1.3 : 0.7) : 0;
    if (here < 0.1) { c.gx = g.gx; c.gz = g.gz; }
  }

  move_(c, g) {
    const m = c.group.members;
    const i = m.indexOf(c);
    if (i >= 0) m.splice(i, 1);
    c.group = g;
    c.rank = g.members.length;
    g.members.push(c);
  }

  gore(beast, o) {
    beast.cool = 2.2;
    beast.anim = 'attack';
    beast.animT = 0;
    if (o === this.player) { this.emit('caught', [beast, o], { cause: beast.cause }); return; }
    if (this.rng() < 0.45) {
      o.health -= 0.45;
      // A pack that has met the horns thinks twice for a long while.
      o.group.wary = this.time + 320;
      const ev = this.emit('gore', [beast, o], { cause: this.recent(beast, 45) ?? beast.cause ?? o.group.hunt?.ev });
      this.mark(o, ev);
      if (o.group.hunt) { o.group.hunt = null; o.group.rest = this.time + 80; }
      for (const w of o.group.members) {
        if (!w.alive) continue;
        w.tx = beast.x; w.tz = beast.z; w.fear = 1;
        this.setState(w, 'driven');
        this.mark(w, ev);
      }
      if (o.health <= 0) this.die(o, 'gored', { cause: ev, who: [beast] });
    }
  }

  // Eating from a carcass. Returns false once there is nothing left.
  feed(c, body, dt) {
    if (!body || body.gone || body.alive || body.meat <= 0.05) return false;
    const d = Math.hypot(body.x - c.x, body.z - c.z);
    if (d > 2.2 + body.S.length * 0.5) {
      // Meat that cannot be reached is left to lie.
      if (c.stateT > 24) {
        c.avoid = body.id;
        return false;
      }
      this.go(c, body.x, body.z, c.S.trot);
      return true;
    }
    c.want = 0;
    c.gx = body.x;
    c.gz = body.z;
    c.anim = 'eat';
    const bite = Math.min(body.meat, dt * (c.sp === 'bear' ? 0.17 : c.sp === 'raven' ? 0.015 : 0.085));
    body.meat -= bite;
    c.hunger = Math.max(0, c.hunger - bite * (c.sp === 'raven' ? 4 : 1));
    return true;
  }

  retreat(c) {
    if (c.state !== 'driven') return false;
    if (c.staggerUntil && this.time < c.staggerUntil) {
      this.away(c, c.tx, c.tz, c.stateT < 0.55 ? c.S.walk * 0.35 : c.S.run * 0.85);
      return true;
    }
    this.away(c, c.tx, c.tz, c.S.run * 0.8);
    if (c.staggerUntil || c.stateT > 7) { c.staggerUntil = 0; this.setState(c, 'calm'); }
    return true;
  }

  wolf(c, dt) {
    const g = c.group;
    if (this.retreat(c)) return;
    if (c.state === 'feed') {
      const body = this.byId.get(c.target);
      if (c.hunger < 0.06 || !this.feed(c, body, dt)) { this.setState(c, 'calm'); c.target = -1; }
      return;
    }
    const body = c.hunger > 0.28 && !g.hunt ? this.carcass(c, 130) : null;
    if (body) {
      this.setState(c, 'feed');
      c.target = body.id;
      // Another pack already at the meat: preserve rival cause before clash()!
      const rival = this.closest(c, 40, (o) => o.alive && o.sp === 'wolf' && o.group !== g && o.target === body.id);
      if (rival) this.clash(g, rival.group, c, rival);
      if (c.state === 'feed' && !(g.rivalEv && this.time - g.rivalAt < 180)) this.mark(c, body.killEv);
      return;
    }
    if (g.hunt) {
      const prey = g.hunt.id === 0 ? this.player : this.byId.get(g.hunt.id);
      if (!prey || !prey.alive || prey.hidden > this.time || (prey === this.player && prey.sp === 'dolphin')) {
        g.hunt = null; c.target = -1; return;
      }
      const dx = prey.x - c.x, dz = prey.z - c.z, d = Math.hypot(dx, dz);
      c.target = prey.id;
      c.huntEv = g.hunt.ev;
      const spotted = (prey.state === 'flee' && d < 75) || prey.state === 'defend' || (prey === this.player ? d < 40 : d < 28) || g.hunt.running;
      if (!spotted) {
        // Come at it from downwind, low and slow.
        this.setState(c, 'stalk');
        const fan = ((c.rank % 4) - 1.5) * 9;
        this.go(c, prey.x + this.wind[0] * Math.min(d * 0.55, 26) - this.wind[1] * fan, prey.z + this.wind[1] * Math.min(d * 0.55, 26) + this.wind[0] * fan, d > 65 ? c.S.trot * 0.9 : c.S.walk * 1.6);
        if (c.stateT > 70) { g.hunt = null; g.rest = this.time + 15; }
        return;
      }
      g.hunt.running = true;
      this.setState(c, 'chase');
      const lead = Math.min(d * 0.022, 0.65), side = ((c.rank % 4) - 1.5) * clamp(d * 0.14 - 0.6, 0, 6);
      const vx = Math.sin(prey.heading) * (prey.speed || 0) * lead, vz = -Math.cos(prey.heading) * (prey.speed || 0) * lead;
      // Far off they lope, saving their wind; close in they give everything.
      this.go(c, prey.x + vx - (dz / (d || 1)) * side, prey.z + vz + (dx / (d || 1)) * side, d > 75 ? c.S.trot * 1.25 : c.S.run * (0.64 + 0.36 * c.stamina));
      // Lunge interrupts vulnerable F takeoff windup within 4.5 m.
      if (prey === this.player && prey.windup > 0 && d < 4.5 && this.time > this.mercy && this.time >= (prey._interruptCool || 0)) {
        prey._interruptCool = this.time + 0.8;
        c.anim = 'attack'; c.animT = 0;
        const iev = this.emit('interrupt', [c, prey], { cause: g.hunt.ev });
        g.hunt.ev = iev;
        this.mark(c, iev);
      }
      if (d < 1.4 + prey.S.length * 0.45 && c.cool <= 0) this.strike(c, prey);
      if (c.stamina < 0.22 && g.hunt && g.hunt.front === c.id) {
        const fresh = g.members.find((w) => w.alive && w !== c && w.stamina > 0.55);
        if (fresh) {
          g.hunt.front = fresh.id;
          g.hunt.ev = this.emit('relay', [fresh, prey, c], { cause: g.hunt.ev });
        }
      }
      if (g.hunt && c.stateT > 8 && g.members.every((w) => !w.alive || w.stamina < 0.12 || Math.hypot(w.x - prey.x, w.z - prey.z) > 130)) {
        const gu = this.emit('giveup', [c, prey], { cause: g.hunt.ev });
        for (const w of g.members) if (w.alive) this.mark(w, gu);
        g.hunt = null;
        g.rest = this.time + 28;
      }
      return;
    }
    c.target = -1;
    c.huntEv = null;
    if (c.hunger > 0.3 && this.time > g.rest && this.interactions) this.chooseQuarry(c);
    if (g.hunt) return;
    if (g.howl <= 0 && this.light < 0.25) {
      g.howl = this.rng.range(45, 130);
      this.emit('howl', [c], { cause: this.recent(c, 40), data: { pack: g.alive } });
    }
    if (c.hunger < 0.2 && c.stateT > 8 && this.rng() < 0.05) this.setState(c, 'rest');
    if (c.state === 'rest' && c.stateT < 20 && c.hunger < 0.45) { c.want = 0; return; }
    this.setState(c, 'calm');
    const ang = (c.rank * 2.4) % TAU;
    this.go(c, g.gx + Math.cos(ang) * 7, g.gz + Math.sin(ang) * 7, Math.hypot(g.gx - c.x, g.gz - c.z) > 30 ? c.S.trot * 0.75 : c.S.walk * 0.6);
  }

  chooseQuarry(c) {
    const g = c.group;
    let best = null, score = 0;
    this.near(c.x, c.z, 240, (o, d2) => {
      if (!o.alive || o.hidden > this.time || !PREY.wolf.includes(o.sp) || (o.sp === 'hare' && d2 > 80 * 80)) return;
      if (!this.detect(c, o)) return;
      const weak = (o.size < 0.8 ? 2.2 : 1) * (1 + (1 - o.stamina) + (1 - o.health)) * (o.orphan ? 1.8 : 1) * (this.recent(o, 20) ? 1.5 : 1);
      // A small pack leaves the great horned beasts alone.
      const horned = o.sp === 'aurochs';
      if (horned && (g.alive < 5 || g.wary > this.time) && o.size >= 0.8 && o.group.alive >= 6) return;
      const worth = o.sp === 'deer' ? 1 : o.sp === 'hare' ? 0.35 : o.group.alive < 6 || o.size < 0.8 ? 0.8 : 0.28;
      const v = (weak * worth) / (45 + Math.sqrt(d2));
      if (v > score) { score = v; best = o; }
    });
    // The hungry will take a rider after dark, or in dense forest during daylight/dusk.
    const p = this.player;
    if (p && p.sp === 'human' && this.time > this.mercy && g.alive >= 3 && Math.hypot(p.x - c.x, p.z - c.z) < 120 && this.detect(c, p)) {
      const nightHunt = this.light < 0.35 && c.hunger > 0.55;
      const forestHunt = c.hunger > 0.65 && (this.land.forest(p.x, p.z) > 0.45 || this.land.forest(c.x, c.z) > 0.45);
      if (nightHunt || forestHunt) best = p;
    }
    if (!best) return;
    g.hunt = { id: best.id, front: c.id, running: false, ev: this.emit('hunt', [c, best], { cause: this.recent(best, 36) ?? this.recent(c, 36) }) };
    c.target = best.id;
  }

  strike(hunter, prey) {
    hunter.cool = 1.1;
    hunter.anim = 'attack';
    hunter.animT = 0;
    const g = hunter.group;
    let mates = 0;
    for (const w of g.members) if (w.alive && Math.hypot(w.x - prey.x, w.z - prey.z) < 7) mates++;
    const p = 0.3 + 0.13 * Math.max(0, mates - 1) + (prey.size < 0.8 ? 0.3 : 0) + (1 - prey.stamina) * 0.35 - (prey.sp === 'aurochs' && prey.size > 0.85 ? 0.22 : 0) - (prey.sp === 'hare' ? 0.08 : 0);
    if (prey === this.player) {
      this.emit('caught', [hunter, prey], { cause: g.hunt?.ev });
      g.hunt = null;
      g.rest = this.time + 90;
      return;
    }
    if (this.rng() < p) {
      const ev = this.kill(hunter, prey, g.hunt?.ev ?? hunter.huntEv);
      g.hunt = null;
      g.rest = this.time + 20;
      for (const w of g.members) {
        if (w.alive && Math.hypot(w.x - prey.x, w.z - prey.z) < 130) {
          this.setState(w, 'feed');
          w.target = prey.id;
          this.mark(w, ev);
        }
      }
      if (this.rng() < 0.45) {
        const howl = this.emit('howl', [hunter], { cause: ev, data: { pack: g.alive } });
        for (const other of this.groups) {
          if (other.sp !== 'wolf' || other === g || !other.alive || other.hunt) continue;
          const w = other.members.find((m) => m.alive && m.hunger > 0.3);
          if (w && Math.hypot(other.x - prey.x, other.z - prey.z) < 700) {
            other.gx = prey.x; other.gz = prey.z; other.next = this.time + 60;
            const ans = this.emit('rival', [w, hunter], { cause: howl });
            other.rivalEv = ans;
            other.rivalAt = this.time;
            for (const m of other.members) this.mark(m, ans);
          }
        }
      }
    } else if (prey.sp === 'aurochs' && prey.size > 0.85 && this.rng() < 0.35) {
      this.gore(prey, hunter);
    } else prey.stamina = Math.min(1, prey.stamina + 0.12);
  }

  clash(a, b, wa, wb) {
    if (a.fought && this.time - a.fought < 60) return;
    a.fought = b.fought = this.time;
    const [win, lose, w, l] = a.alive >= b.alive ? [a, b, wa, wb] : [b, a, wb, wa];
    const rivalCause = (a.rivalEv && this.time - a.rivalAt < 180 ? a.rivalEv : null)
      ?? (b.rivalEv && this.time - b.rivalAt < 180 ? b.rivalEv : null);
    const ev = this.emit('clash', [w, l], { cause: rivalCause ?? this.recent(wa, 90) ?? this.recent(wb, 90) });
    a.rivalEv = b.rivalEv = null;
    for (const m of lose.members) {
      if (!m.alive) continue;
      m.tx = win.x; m.tz = win.z; m.fear = 1; m.target = -1;
      this.setState(m, 'driven');
      this.mark(m, ev);
    }
    l.health -= this.rng() * 0.8;
    if (l.health <= 0.2) this.die(l, 'mauled', { cause: ev, who: [w] });
  }

  bear(c, dt) {
    if (this.retreat(c)) return;
    const p = this.player;
    if (p && p.sp === 'human' && this.time > this.mercy && c.state !== 'feed' && (c.state === 'charge' || c.hunger > 0.15)) {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      const committed = c.state === 'charge' && d < 42 && c.stamina > 0.08 && c.stateT < 16;
      if (committed || (d < 24 && this.detect(c, p))) {
        if (c.state !== 'charge') {
          this.setState(c, 'charge');
          const cev = this.emit('charge', [c, p], { cause: this.recent(c) });
          c.huntEv = cev;
          this.mark(c, cev);
        }
        c.target = 0;
        c.anim = c.stateT < 1.6 ? 'rear' : 'move';
        this.go(c, p.x, p.z, c.stateT < 1.6 ? 0 : c.S.run);
        if (p.windup > 0 && c.stateT >= 1.6 && d < 4.5 && this.time >= (p._interruptCool || 0)) {
          p._interruptCool = this.time + 0.8;
          c.anim = 'attack'; c.animT = 0;
          const iev = this.emit('interrupt', [c, p], { cause: c.huntEv ?? c.cause });
          c.huntEv = iev;
          this.mark(c, iev);
        }
        if (d < 2.4 && c.stateT >= 1.2) {
          this.emit('caught', [c, p], { cause: c.huntEv ?? c.cause });
          this.setState(c, 'driven');
          c.target = -1; c.huntEv = null;
          c.tx = p.x; c.tz = p.z;
        }
        return;
      }
      if (c.state === 'charge') { this.setState(c, 'calm'); c.target = -1; c.huntEv = null; }
    } else if (c.state === 'charge') {
      this.setState(c, 'calm'); c.target = -1; c.huntEv = null;
    }
    if (c.state === 'feed') {
      const body = this.byId.get(c.target);
      if (c.hunger < 0.05 || !this.feed(c, body, dt)) { this.setState(c, 'calm'); c.target = -1; return; }
      // Wolves harry a bear at their meat if there are enough of them.
      if (body && c.stateT > 3 && c.cool <= 0) {
        const mob = [];
        this.near(c.x, c.z, 22, (o) => { if (o.alive && o.sp === 'wolf' && o.state !== 'driven') mob.push(o); });
        if (mob.length >= 5) {
          const ev = this.emit('mobbed', [c, mob[0]], { cause: c.cause });
          c.cool = 30;
          c.health -= 0.3;
          c.tx = mob[0].x; c.tz = mob[0].z;
          this.setState(c, 'driven');
          this.mark(c, ev);
          for (const w of mob) { this.setState(w, 'feed'); w.target = body.id; this.mark(w, ev); }
        }
      }
      return;
    }
    // Ravens wheeling overhead mean meat.
    const flock = c.hunger > 0.2 && this.interactions ? this.closest(c, 420, (o) => o.alive && o.sp === 'raven' && o.state === 'gather') : null;
    const body = c.hunger > 0.18 ? this.carcass(c, c.S.smell) : null;
    if (body) {
      const d = Math.hypot(body.x - c.x, body.z - c.z);
      this.go(c, body.x, body.z, c.S.trot);
      if (d < 14) {
        const holders = [];
        this.near(body.x, body.z, 12, (o) => { if (o.alive && o !== c && o.target === body.id) holders.push(o); });
        const cause = this.recent(c, 60) ?? body.killEv;
        if (holders.length) {
          const led = this.recent(c, 60);
          const ev = this.emit('steal', [c, body, holders[0]], { cause: led && this.eventById.get(led)?.type === 'follow' ? led : body.killEv });
          this.mark(c, ev);
          if (holders.length < 5) {
            for (const w of holders) { w.tx = c.x; w.tz = c.z; w.fear = 0.8; w.target = -1; this.setState(w, 'driven'); this.mark(w, ev); }
          }
        } else this.mark(c, cause);
        this.setState(c, 'feed');
        c.target = body.id;
      } else this.setState(c, 'calm');
      return;
    }
    if (flock) {
      if (c.state !== 'follow') {
        this.setState(c, 'follow');
        this.mark(c, this.emit('follow', [c, flock], { cause: this.recent(flock, 60) }));
      }
      this.go(c, flock.group.gx, flock.group.gz, c.S.trot);
      return;
    }
    // Fishing in the shallows.
    const h = this.land.height(c.x, c.z);
    if (h < 1.5 && c.hunger > 0.25 && this.interactions) {
      const fish = this.closest(c, 14, (o) => o.alive && o.sp === 'fish');
      if (fish && c.cool <= 0) {
        c.cool = 6;
        c.anim = 'attack';
        c.animT = 0;
        if (this.rng() < 0.4) { this.kill(c, fish, this.recent(fish)); c.hunger = Math.max(0, c.hunger - 0.2); }
      }
    }
    if (c.hunger > 0.55 && this.interactions) {
      const prey = this.closest(c, 46, (o) => o.alive && !(o.hidden > this.time) && (o.sp === 'deer' || o.sp === 'hare') && this.detect(c, o));
      if (prey) {
        if (c.target !== prey.id) {
          c.target = prey.id;
          c.huntEv = this.emit('hunt', [c, prey], { cause: this.recent(prey, 25) ?? this.recent(c, 25) });
        }
        this.setState(c, 'chase');
        this.go(c, prey.x, prey.z, c.S.run * (0.45 + 0.55 * c.stamina));
        if (Math.hypot(prey.x - c.x, prey.z - c.z) < 2.4 && c.cool <= 0) {
          c.cool = 1.4;
          if (this.rng() < 0.4 + (1 - prey.stamina) * 0.3) { const ev = this.kill(c, prey, c.huntEv); this.setState(c, 'feed'); c.target = prey.id; this.mark(c, ev); }
        }
        if (c.stamina < 0.1) { c.target = -1; c.hunger -= 0.05; this.setState(c, 'rest'); }
        return;
      }
    }
    c.target = -1;
    // Berries and grubs keep a bear going, slowly.
    if (this.land.forest(c.x, c.z) > 0.35 && c.hunger > 0.3) { c.hunger -= dt / 700; this.setState(c, 'graze'); c.want = c.stateT % 9 < 4 ? c.S.walk * 0.6 : 0; this.go(c, c.group.gx, c.group.gz, c.want); return; }
    if (c.state === 'rest' && c.stateT < 18) { c.want = 0; return; }
    this.setState(c, 'calm');
    this.go(c, c.group.gx, c.group.gz, c.S.walk);
  }

  eagle(c, dt) {
    const g = c.group;
    const ground = Math.max(this.land.height(c.x, c.z), 0);
    if (c.state === 'feed') {
      c.alt = ground + 0.4;
      const body = this.byId.get(c.target);
      if (c.hunger < 0.05 || c.stateT > 28 || (body && !this.feed(c, body, dt * 1.6))) { this.setState(c, 'calm'); c.target = -1; c.cool = 40; }
      if (!body) { c.want = 0; c.hunger = Math.max(0, c.hunger - dt * 0.03); }
      return;
    }
    if (c.state === 'stoop') {
      const prey = this.byId.get(c.target) || (c.target === 0 && this.player?.sp === 'bird' ? this.player : null);
      if (!prey || !prey.alive || prey.hidden > this.time || c.stateT > 14) { this.setState(c, 'calm'); c.target = -1; return; }
      const d = Math.hypot(prey.x - c.x, prey.z - c.z);
      if (prey === this.player && d > 240) { this.setState(c, 'calm'); c.target = -1; c.cool = 20; return; }
      const py = prey === this.player ? prey.y : prey.S.realm === 'water' ? 0 : Math.max(this.land.height(prey.x, prey.z), 0);
      const stoopSpeed = prey === this.player ? (c.S.stoop || 85) : (d > 25 ? c.S.run : c.S.run * 0.75);
      const lead = prey === this.player ? Math.min(d / stoopSpeed, 0.45) : 0;
      const tx = prey.x + Math.sin(prey.heading || 0) * (prey.speed || 0) * lead;
      const tz = prey.z - Math.cos(prey.heading || 0) * (prey.speed || 0) * lead;
      this.go(c, tx, tz, stoopSpeed);
      c.alt = prey === this.player ? py + Math.min(45, d * 0.35) : py + 0.5 + Math.min(70, d * 0.5);
      if (d < (prey === this.player ? 3.8 : 3.2) && Math.abs(c.y - py) < (prey === this.player ? 5.5 : 5)) {
        if (prey === this.player) {
          const dodged = !!(prey.deflecting || prey.spinDir || Math.abs(prey.roll || 0) > 1.15 || prey.speed > 76 || (prey.tuck > 0.5 && prey.speed > 68));
          if (dodged) {
            this.setState(c, 'calm');
            c.target = -1;
            c.cool = 28;
            this.mark(c, this.emit('miss', [c, prey], { cause: c.huntEv }));
            return;
          }
          this.emit('strike', [c, prey], { cause: c.huntEv });
          this.emit('caught', [c, prey], { cause: c.huntEv });
          this.setState(c, 'calm');
          c.target = -1;
          c.cool = 35;
          return;
        }
        const p = 0.27 + (prey.cause && this.recent(prey, 12) ? 0.25 : 0) + (prey.size < 0.8 ? 0.2 : 0);
        if (this.rng() < p) {
          const ev = this.kill(c, prey, c.huntEv);
          this.setState(c, 'feed');
          c.target = prey.id;
          this.mark(c, ev);
          if (prey.S.realm !== 'land') { c.target = -1; c.hunger = Math.max(0, c.hunger - MEALS[prey.sp] * 0.8); this.setState(c, 'calm'); }
        } else {
          this.setState(c, 'calm');
          c.cool = 9;
          this.mark(c, this.emit('miss', [c, prey], { cause: c.huntEv }));
        }
      }
      return;
    }
    this.setState(c, 'calm');
    const circle = this.time * 0.11 * (c.id % 2 ? 1 : -1) + c.id * 2.1;
    this.go(c, g.gx + Math.cos(circle) * 90, g.gz + Math.sin(circle) * 90, c.S.trot * 0.8);
    c.alt = ground + 55 + (c.id % 5) * 14 + Math.sin(this.time * 0.13 + c.id) * 12;
    // Territorial cliff stoops against flying bird players over high cliffs (h > 140 m).
    const p = this.player;
    if (p && p.sp === 'bird' && this.time > this.mercy && c.cool <= 0 && this.interactions && ground > 140) {
      const dp = Math.hypot(p.x - c.x, p.z - c.z);
      if (dp < 150 && Math.abs(p.y - c.y) < 140 && p.y < c.y + 70) {
        this.setState(c, 'stoop');
        c.target = 0;
        c.huntEv = this.emit('stoop', [c, p], { cause: this.recent(p, 14) });
        return;
      }
    }
    if (c.hunger > 0.3 && c.cool <= 0 && this.interactions) {
      let best = null, score = 0;
      this.near(c.x, c.z, c.S.sight, (o, d2) => {
        if (!o.alive || o.hidden > this.time || !PREY.eagle.includes(o.sp)) return;
        const open = o.S.realm === 'land' ? 1 - this.land.forest(o.x, o.z) : 1;
        const stirred = this.recent(o, 14) ? 2.6 : 1;
        const v = (open * stirred * (o.sp === 'fish' ? 0.35 : 1)) / (80 + Math.sqrt(d2));
        if (v > score) { score = v; best = o; }
      });
      if (best) {
        this.setState(c, 'stoop');
        c.target = best.id;
        c.huntEv = this.emit('stoop', [c, best], { cause: this.recent(best, 14) });
      }
    }
  }

  raven(c, dt) {
    const g = c.group;
    const body = this.carcass(c, 380, (o) => o.S.realm !== 'water' && o.deadFor > 2);
    const circle = this.time * 0.45 * (g.id % 2 ? 1 : -1) + c.rank * 1.3;
    if (body) {
      if (!body.gathered) body.gathered = this.emit('ravens', [c, body], { cause: body.killEv });
      g.gx = body.x;
      g.gz = body.z;
      g.next = this.time + 8;
      this.mark(c, body.gathered);
      const busy = this.closest(body, 9, (o) => o.alive && o !== c && o.S.realm === 'land');
      const eagle = this.closest(body, 7, (o) => o.alive && o.sp === 'eagle' && o.state === 'feed');
      if (eagle && c.rank < 3 && g.alive >= 4) {
        const ev = this.emit('mob', [c, eagle], { cause: body.gathered });
        this.setState(eagle, 'calm');
        eagle.cool = 20;
        eagle.target = -1;
        this.mark(eagle, ev);
      }
      if (!busy && !eagle && c.hunger > 0.02 && (c.rank + Math.floor(this.time / 11)) % 3 === 0) {
        this.setState(c, 'gather');
        c.alt = Math.max(this.land.height(c.x, c.z), 0) + 0.2;
        this.go(c, body.x + Math.cos(c.rank) * 1.6, body.z + Math.sin(c.rank) * 1.6, c.S.walk * 0.7);
        if (Math.hypot(body.x - c.x, body.z - c.z) < 3.5) { c.want = 0; this.feed(c, body, dt); }
        return;
      }
      this.setState(c, 'gather');
      c.alt = Math.max(this.land.height(c.x, c.z), 0) + 11 + (c.rank % 4) * 4;
      this.go(c, body.x + Math.cos(circle) * 14, body.z + Math.sin(circle) * 14, c.S.trot * 0.75);
      return;
    }
    // Curious ravens drawn down by the rider's deep song.
    if (c.curiousUntil > this.time && this.player && this.player.sp === 'human') {
      this.setState(c, 'shadow');
      c.alt = Math.max(this.land.height(c.x, c.z), 0) + 10 + (c.rank % 4) * 2.5 + Math.sin(this.time * 0.9 + c.id) * 2;
      this.go(c, this.player.x + Math.cos(circle) * 14, this.player.z + Math.sin(circle) * 14, c.S.trot * 0.75);
      c.hunger = Math.max(0, c.hunger - dt / 1100);
      return;
    }
    // Follow the hunters: where wolves run, there will be pickings.
    const wolf = this.interactions ? this.closest(c, 320, (o) => o.alive && o.sp === 'wolf' && (o.state === 'chase' || o.state === 'stalk')) : null;
    this.setState(c, wolf ? 'shadow' : 'calm');
    const cx = wolf ? wolf.x : g.gx, cz = wolf ? wolf.z : g.gz;
    if (wolf && !this.recent(c, 20)) this.mark(c, wolf.huntEv);
    c.alt = Math.max(this.land.height(c.x, c.z), 0) + 18 + (c.rank % 5) * 3 + Math.sin(this.time * 0.7 + c.id) * 3;
    this.go(c, cx + Math.cos(circle) * 28, cz + Math.sin(circle) * 28, c.S.trot * 0.8);
    c.hunger = Math.max(0, c.hunger - dt / 1100);
  }

  flamingo(c, dt) {
    const g = c.group;
    const threat = this.danger(c);
    if (threat && threat.level > 0.16 && c.state !== 'fly') {
      if (!g.flush || this.time - g.flushAt > 25) {
        g.flush = this.emit('flush', [c, threat.o], { cause: threat.o.huntEv ?? this.recent(threat.o) });
        g.flushAt = this.time;
        // Somewhere else shallow.
        const next = this.spot(threat.o.x + (c.x - threat.o.x) * 5, threat.o.z + (c.z - threat.o.z) * 5, 140, (h) => h > -1.1 && h < 0.6, 60);
        if (next) { g.gx = next[0]; g.gz = next[1]; g.next = this.time + 60; }
      }
      for (const m of g.members) if (m.alive && m.state !== 'fly') { this.setState(m, 'fly'); this.mark(m, g.flush); }
    }
    if (c.state === 'fly') {
      const circle = c.stateT * 0.5 + c.id;
      const d = Math.hypot(g.gx - c.x, g.gz - c.z);
      this.go(c, g.gx + Math.cos(circle) * Math.min(30, d * 0.3), g.gz + Math.sin(circle) * Math.min(30, d * 0.3), c.S.run);
      c.alt = clamp(d * 0.4, 0, 22) + (c.id % 5) + (c.stateT < 6 ? 8 : 0);
      if (c.stateT > 8 && d < 30 && this.land.height(c.x, c.z) < 0.8) { this.setState(c, 'calm'); c.alt = 0; }
      if (c.stateT > 45) { this.setState(c, 'calm'); c.alt = 0; }
      return;
    }
    c.alt = 0;
    const h = this.land.height(c.x, c.z);
    if (h < 1.4 && h > -1.3) c.hunger = Math.max(0, c.hunger - dt / 40);
    else if (c.hunger > 0.45 && this.time > (g.seek || 0)) {
      // Nothing to sift here: the whole flock goes looking for shallows.
      g.seek = this.time + 25;
      const found = this.spot(g.x, g.z, 340, (v) => v > -0.9 && v < 0.5, 110);
      if (found) {
        g.gx = found[0];
        g.gz = found[1];
        g.next = this.time + 50;
        for (const m of g.members) if (m.alive) this.setState(m, 'fly');
        return;
      }
    }
    if (c.state !== 'graze' || c.stateT > 7 + (c.id % 6)) {
      this.setState(c, 'graze');
      c.stateT = 0;
      const at = this.spot(g.x * 0.4 + g.gx * 0.6, g.z * 0.4 + g.gz * 0.6, 16, (v) => v > -0.9 && v < 0.5, 20);
      if (at) { c.gx = at[0]; c.gz = at[1]; }
    }
    c.want = c.stateT < 3 ? c.S.walk : 0;
  }

  fish(c, dt) {
    const g = c.group;
    const threat = this.danger(c);
    c.hunger = Math.max(0, c.hunger - dt / 300);
    if (threat && threat.level > 0.2) {
      this.setState(c, 'flee');
      this.mark(c, threat.o.huntEv ?? this.recent(threat.o) ?? c.cause);
      this.away(c, threat.o.x, threat.o.z, c.S.run, ((c.id % 9) - 4) * 0.2);
      c.gx += (g.x - c.x) * 1.6;
      c.gz += (g.z - c.z) * 1.6;
      return;
    }
    this.setState(c, 'calm');
    const swirl = this.time * 0.35 + c.id;
    this.go(c, g.x + (g.gx - g.x) * 0.25 + Math.cos(swirl) * 9, g.z + (g.gz - g.z) * 0.25 + Math.sin(swirl * 1.3) * 9, c.S.walk * (1 + (c.id % 4) * 0.12));
  }

  dolphinFloor(x, z) {
    const p = this.player;
    if (this.seafloor && p && Math.abs(x - p.x) < 100 && Math.abs(z - p.z) < 100) return this.seafloor(x, z);
    return this.land.height(x, z);
  }

  dolphinReef(x, y, z) {
    if (!this.reefAt || !this.player || Math.abs(x - this.player.x) > 125 || Math.abs(z - this.player.z) > 125) return null;
    return this.reefAt(x, y, z);
  }

  openWaterBetween(c, p) {
    const dx = p.x - c.x, dz = p.z - c.z;
    const steps = Math.ceil(Math.hypot(dx, p.y - c.y, dz) / 2);
    for (let i = 1; i < steps; i++) {
      const t = i / steps, x = c.x + dx * t, z = c.z + dz * t, y = c.y + (p.y - c.y) * t;
      if (this.dolphinFloor(x, z) + 0.6 >= y || this.dolphinReef(x, y, z)) return false;
    }
    return true;
  }

  answerPodCall(p) {
    if (!this.interactions || p.form !== 'dolphin' || this.time < this.nextPodCall || p.y < -56) return;
    const willing = [];
    this.near(p.x, p.z, 78, (c, d2) => {
      if (c === this.player || c.sp !== 'dolphin' || !c.alive || c.gone || c.state === 'flee' || c.hunger > 0.67) return;
      const prey = c.state === 'hunt' && this.byId.get(c.target);
      if (prey?.alive && Math.hypot(c.x - prey.x, c.y - prey.y, c.z - prey.z) < 22) return;
      if (this.openWaterBetween(c, p)) willing.push({ c, d2 });
    }, p.y);
    willing.sort((a, b) => a.d2 - b.d2);
    if (!willing.length) return;
    const lead = willing[0].c;
    const pair = willing.filter(({ c }) => c.group === lead.group).slice(0, 2);
    const side = (lead.x - p.x) * Math.cos(p.heading) + (lead.z - p.z) * Math.sin(p.heading) >= 0 ? 1 : -1;
    for (const [i, { c }] of pair.entries()) {
      c.company = { side: i ? -side : side, lead: !i, replyAt: this.time + 0.65,
        until: this.time + 26 + c.tint * 7 };
    }
    this.nextPodCall = this.time + 48;
  }

  accompany(c) {
    const p = this.player, visit = c.company;
    if (p?.sp !== 'dolphin' || this.time >= visit.until || c.hunger > 0.70 || p.y < -60 ||
        Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) > 94 || !this.openWaterBetween(c, p)) {
      c.company = null;
      return false;
    }
    if (this.time < visit.replyAt) return false;
    if (visit.lead) {
      this.emit('podReply', [c]);
      visit.lead = false;
    }
    this.setState(c, 'accompany');
    c.target = -1;
    const fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
    const phase = this.time * 0.40 + c.tint * TAU;
    const side = visit.side * (4.6 + 0.6 * Math.cos(phase));
    const ahead = 6 + c.tint * 3 + Math.sin(phase);
    const x = p.x + fx * ahead - fz * side, z = p.z + fz * ahead + fx * side;
    const speed = p.speed + 0.75 * ((x - c.x) * fx + (z - c.z) * fz) + 0.25 * Math.abs((x - c.x) * fz - (z - c.z) * fx);
    this.go(c, x + fx * 3, z + fz * 3, clamp(speed, c.S.walk, c.S.run));
    c.alt = Math.min(-0.65, p.y + 0.75 + Math.sin(phase) * 0.65);
    return true;
  }

  dolphin(c, dt) {
    const g = c.group;
    const threat = this.danger(c);
    if (threat && threat.level > 0.25) {
      c.company = null;
      if (c.state !== 'flee') this.mark(c, this.emit('scatter', [c, threat.o], { cause: threat.o.huntEv }));
      this.setState(c, 'flee');
      this.away(c, threat.o.x, threat.o.z, c.S.run, ((c.id % 5) - 2) * 0.25);
      g.hunt = null;
      return;
    }
    if (c.company && this.accompany(c)) return;
    if (c.hunger > 0.25 && this.interactions) {
      let prey = this.byId.get(c.target);
      if (!prey || !prey.alive) prey = this.closest(c, c.S.sight * 2.4, (o) => o.alive && o.sp === 'fish');
      if (prey) {
        if (!g.hunt || this.time - g.hunt.t > 50) g.hunt = { t: this.time, ev: this.emit('seahunt', [c, prey], { cause: this.recent(c, 30) }), kills: 0, ball: null };
        c.target = prey.id;
        c.huntEv = g.hunt.ev;
        this.setState(c, 'hunt');
        const d = Math.hypot(prey.x - c.x, prey.y - c.y, prey.z - c.z);
        // The pod circles the school into a ball before taking from it.
        if (!g.hunt.ball && d < 20 && g.alive >= 3) g.hunt.ball = this.emit('baitball', [prey, c], { cause: g.hunt.ev });
        if (g.hunt.ball) for (const f of prey.group.members) if (f.alive && this.time - f.causeAt > 6) this.mark(f, g.hunt.ball);
        this.go(c, prey.x, prey.z, d > 18 ? c.S.trot : c.S.run * 0.8);
        if (d < 2.6 && c.cool <= 0) {
          c.cool = 2.5;
          if (this.rng() < 0.55) {
            this.kill(c, prey, g.hunt.ball ?? g.hunt.ev);
            c.hunger = Math.max(0, c.hunger - MEALS.fish * 0.9);
            if (++g.hunt.kills === 4) {
              g.frenzy = { ev: this.emit('frenzy', [c], { cause: g.hunt.ball ?? g.hunt.ev }), t: this.time, x: c.x, z: c.z };
              this.frenzy = g.frenzy;
            }
          }
          c.target = -1;
        }
        return;
      }
    }
    this.setState(c, 'calm');
    const a = c.rank * 1.7 + this.time * 0.2;
    this.go(c, g.gx + Math.cos(a) * 9, g.gz + Math.sin(a) * 9, c.S.walk);
  }

  serpent(c, dt) {
    const g = c.group;
    const f = this.frenzy;
    const p = this.player;
    const quarry = (o) => o.alive && (o.sp === 'dolphin' || o.sp === 'flamingo') &&
      (o !== p || (this.time > this.mercy && Math.abs(p.y - c.y) <= c.S.sight));
    if (c.state === 'rise' || c.state === 'chase') {
      let prey = c.target === 0 ? (p && (p.sp === 'bird' || p.sp === 'dolphin' || p.swimming) ? p : null) : this.byId.get(c.target);
      if (prey?.sp === 'dolphin' && Math.abs(prey.y - c.y) > c.S.sight) prey = null;
      if (!prey || !prey.alive) prey = this.interactions ? this.closest(c, 90, quarry) : null;
      if (c.stateT > 34 || !prey) { this.setState(c, 'calm'); c.target = -1; c.cool = 60; return; }
      c.target = prey.id;
      const diving = prey.sp === 'dolphin';
      const d = Math.hypot(prey.x - c.x, diving ? prey.y - c.y : 0, prey.z - c.z);
      this.go(c, prey.x, prey.z, c.S.run * (c.stateT < 3 ? 0.35 : prey === p ? 0.92 : 0.8));
      c.alt = diving ? Math.max(this.land.height(c.x, c.z) + 3, prey.y) : d < 16 ? 4.5 : -0.5;
      if (c.stateT > 2.5 && d < 7 && c.cool <= 0) {
        c.cool = 5;
        c.anim = 'attack';
        c.animT = 0;
        if (prey === p) {
          if (p.y < 14) this.emit('caught', [c, p], { cause: c.huntEv });
          this.setState(c, 'calm'); c.cool = 80; return;
        }
        if (this.rng() < 0.45) { const ev = this.kill(c, prey, c.huntEv); this.mark(c, ev); c.hunger = 0; this.setState(c, 'calm'); c.cool = 90; }
      }
      return;
    }
    this.setState(c, 'calm');
    c.alt = -15;
    this.go(c, g.gx, g.gz, c.S.walk * 0.8);
    if (c.cool > 0) return;
    // Commotion on the surface wakes it.
    let cause = null, target = null;
    if (this.interactions && f && this.time - f.t < 20 && Math.hypot(f.x - c.x, f.z - c.z) < 460) {
      target = this.closest(c, 480, (o) => o.sp === 'dolphin' && quarry(o));
      cause = f.ev;
    } else if (this.interactions && c.hunger > 0.5) {
      target = this.closest(c, 150, quarry);
      if (target) cause = this.recent(target, 20);
    }
    const surfaceTarget = (p?.sp === 'bird' && p.y < 9) || (p?.sp === 'human' && p.swimming);
    if (!target && this.time > this.mercy && surfaceTarget && this.land.height(p.x, p.z) < -8 && Math.hypot(p.x - c.x, p.z - c.z) < 150 && this.rng() < 0.05) target = p;
    if (target) {
      this.setState(c, 'rise');
      c.target = target.id;
      c.huntEv = this.emit('rise', [c, target], { cause, x: c.x, z: c.z });
    }
  }

  // ---------------------------------------------------------------- movement

  move(c, dt) {
    const S = c.S;
    const dx = c.gx - c.x, dz = c.gz - c.z;
    const d = Math.hypot(dx, dz);
    let want = c.want;
    if (d < 1.2 && c.state !== 'flee' && c.state !== 'gaze' && c.state !== 'alert' && c.state !== 'defend') want = 0;
    let agility = S.realm === 'water' ? (c.sp === 'serpent' ? 0.7 : 3) : S.realm === 'air' ? 1.9 : c.sp === 'aurochs' ? 1.8 : c.sp === 'bear' ? 2.4 : c.sp === 'hare' ? 7 : 3.6;
    // Closing on quarry (including player id === 0), a hunter turns tight enough to reach it.
    const pursuing = c.state === 'chase' || c.state === 'charge' || c.state === 'stoop' || c.state === 'hunt';
    if (d < 11 && (c.target > 0 || (c.target === 0 && pursuing)) && c.sp !== 'serpent') agility *= 2.6;
    if (d > 0.3) {
      let turn = wrap(bearing(dx, dz) - c.heading);
      const flying = S.realm === 'air' || (c.sp === 'flamingo' && c.state === 'fly');
      if (!flying && want > 0.2) {
        // Feel ahead: turn from deep water, cliffs and, for swimmers, the shore.
        const look = 3 + c.speed * 0.6;
        const clear = (a) => {
          const x = c.x + Math.sin(c.heading + a) * look, z = c.z - Math.cos(c.heading + a) * look;
          if (c.sp === 'dolphin') return this.dolphinFloor(x, z) < Math.min(-1.8, c.y + 0.35 * look - 1) && !this.dolphinReef(x, c.y, z);
          const h = this.land.height(x, z);
          if (S.realm === 'water') return h < (c.sp === 'serpent' ? -9 : -1.8);
          if (S.realm === 'wade') return h > -1.4 && h < 3;
          return h > 0.35 && this.land.slope(x, z) < 1.05;
        };
        if (!clear(0)) {
          const left = clear(-0.9), right = clear(0.9);
          turn = left && !right ? -1.4 : right && !left ? 1.4 : left ? (c.id % 2 ? 1.2 : -1.2) : clear(-2.1) ? -2.6 : 2.6;
          if (!left && !right) want *= 0.35;
        }
      }
      if (this.arena) {
        const ax = c.x - this.arena.x, az = c.z - this.arena.z;
        if (ax * ax + az * az > this.arena.r * this.arena.r) turn = wrap(bearing(-ax, -az) - c.heading);
      }
      c.heading = wrap(c.heading + clamp(turn, -agility * dt, agility * dt));
      if (Math.abs(turn) > 1.6 && want > S.trot) want *= 0.7;
    }
    const accel = c.sp === 'eagle' && c.state === 'stoop' && c.target === 0 ? 38 : c.sp === 'aurochs' ? 4 : c.sp === 'serpent' ? 5 : 9;
    c.speed += clamp(want - c.speed, -accel * 1.6 * dt, accel * dt);
    const nx = c.x + Math.sin(c.heading) * c.speed * dt, nz = c.z - Math.cos(c.heading) * c.speed * dt;
    const h = c.sp === 'dolphin' ? this.dolphinFloor(nx, nz) : this.land.height(nx, nz);
    const blocked = (S.realm === 'land' && h < -0.45) || (S.realm === 'water' && h > -1.2) ||
      (c.sp === 'dolphin' && h + 1 > c.y + dt * 5);
    if (!blocked) { c.x = nx; c.z = nz; }
    else { c.heading = wrap(c.heading + 2.4); c.speed *= 0.4; }
    // Herd mates keep a little room between them.
    if ((this.steps + c.id) % 4 === 0 && S.realm !== 'air') {
      const room = S.length * c.size * 0.9;
      const x0 = c.x, z0 = c.z;
      this.near(c.x, c.z, room, (o, d2) => {
        if (o === c || o.sp !== c.sp || !o.alive || d2 < 1e-4) return;
        const l = Math.sqrt(d2), push = ((room - l) / l) * 0.35;
        c.x += (c.x - o.x) * push;
        c.z += (c.z - o.z) * push;
      }, c.y);
      // In a tight crowd the pushes feed on one another and can fling a beast beyond reach,
      // where looking for its neighbours never ends. No tick moves it further than this.
      const far = Math.hypot(c.x - x0, c.z - z0);
      if (!(far <= room * 3)) {
        const k = Number.isFinite(far) ? (room * 3) / far : 0;
        c.x = x0 + (k ? (c.x - x0) * k : 0);
        c.z = z0 + (k ? (c.z - z0) * k : 0);
      }
    }
    c.phase += (c.speed * dt) / (1.4 * S.length * c.size);
    this.settleHeight(c, dt);
    this.pose(c);
  }

  settleHeight(c, dt) {
    const S = c.S;
    const h = this.land.height(c.x, c.z);
    let y = h;
    if (S.realm === 'air') {
      const rate = c.state === 'stoop' ? (c.target === 0 ? 65 : 46) : c.state === 'feed' || c.state === 'gather' ? 14 : 9;
      c.y += clamp(c.alt - c.y, -rate * dt, rate * dt);
      c.pitch = clamp((c.alt - c.py) * 0.05, -1.1, 0.5);
      return;
    }
    if (S.realm === 'wade') {
      const floor = Math.max(h, -0.7);
      const target = c.state === 'fly' ? floor + c.alt : floor;
      c.y += clamp(target - c.y, -8 * dt, 6 * dt);
      c.pitch = 0;
      return;
    }
    if (S.realm === 'water') {
      if (c.sp === 'fish') y = -0.9 - (c.id % 5) * 0.28 + Math.sin(this.time * 0.7 + c.id) * 0.2 + (c.state === 'flee' && (c.id + Math.floor(this.time * 2)) % 23 === 0 ? 1.7 : 0);
      else if (c.sp === 'dolphin') {
        const bed = this.dolphinFloor(c.x, c.z);
        // Pod mates breathe in loose succession. A feeding animal follows its quarry
        // up, then rejoins the group's longer dive when the school disperses.
        const cycle = this.time / (29 + c.group.id % 13) + c.group.id * 0.37 + c.rank * 0.047;
        const wave = 0.5 - 0.5 * Math.cos(TAU * cycle);
        let depth = Math.min(15 + 18 * c.tint + 4 * Math.sin(cycle * 1.9), Math.max(1, -bed - 2));
        const prey = c.state === 'hunt' && this.byId.get(c.target);
        if (prey?.alive) depth = Math.min(depth, 1.8 + 0.25 * Math.hypot(c.x - prey.x, c.z - prey.z));
        if (c.state === 'flee') depth = Math.min(depth, 7);
        let target = c.state === 'accompany' ? c.alt : 0.8 - (depth + 0.8) * wave;
        if (target > -4 && this.iceDraft) {
          // Within the observer's local water, feel the keel ahead of the melon.
          // Beyond those tiles, stay under the polar pack until a lead is known.
          let draft = 0;
          if (this.player && Math.hypot(c.x - this.player.x, c.z - this.player.z) < 180) {
            const look = 2.5 + 0.7 * c.speed;
            draft = Math.max(this.iceDraft(c.x, c.z), this.iceDraft(c.x + Math.sin(c.heading) * look, c.z - Math.cos(c.heading) * look));
          } else if (this.land.biome(c.x, c.z) === 'frost') draft = 2;
          if (draft > 0) target = Math.min(target, -draft - 1.25);
        }
        const vertical = clamp((Math.max(bed + 1.05, target) - c.y) * 1.65, -5.5, 5.5);
        c.y += vertical * dt;
        const rock = this.dolphinReef(c.x, c.y, c.z);
        if (rock) {
          c.x += rock.nx * rock.depth;
          c.y += rock.ny * rock.depth;
          c.z += rock.nz * rock.depth;
        }
        c.pitch += (clamp(Math.atan2(vertical, Math.max(2, c.speed)), -0.85, 0.85) - c.pitch) * Math.min(1, dt * 3.5);
        return;
      } else y = c.alt;
      const rate = c.sp === 'serpent' ? (c.state === 'rise' && c.target === 0 ? 7.5 : 5) : 8;
      c.y += clamp(y - c.y, -rate * dt, rate * dt);
      return;
    }
    c.y = h;
  }

  pose(c) {
    let anim = 'idle';
    const moving = c.speed > 0.18;
    if (c.anim === 'attack' && c.animT < 0.7) return;
    if (c.state === 'feed' && !moving) anim = 'eat';
    else if (c.state === 'rest') anim = 'rest';
    else if ((c.state === 'alert' || c.state === 'gaze' || c.state === 'defend') && !moving) anim = 'alert';
    else if (c.state === 'hide') anim = 'rest';
    else if (c.state === 'stalk') anim = 'stalk';
    else if (c.anim === 'rear' && c.state === 'charge' && c.stateT < 1.6) anim = 'rear';
    else if (moving) anim = 'move';
    else if (c.state === 'graze') anim = c.sp === 'bear' || c.S.realm !== 'air' ? 'graze' : 'idle';
    if (anim !== c.anim) {
      c.anim = anim;
      c.animT = 0;
    }
  }

  // ---------------------------------------------------------------- the player

  setPlayer(p) {
    if (!p) { this.player = null; return; }
    const sp = p.form === 'dolphin' || p.form === 'human' ? p.form : 'bird';
    if (!this.player) {
      this.player = {
        id: 0, S: HUMAN, alive: true, hidden: 0, size: 1, stamina: 1, health: 1, cool: 0,
        cause: null, causeAt: -99, group: { hunt: null }, target: -1, state: 'calm', anim: 'idle',
        callPulse: false, singing: false, rearKick: false, swooping: false, windup: 0,
        songTime: 0, yaw: 0, roll: 0, deflecting: false, spinDir: 0, tuck: 0, _interruptCool: 0,
      };
    }
    const prev = this.player;
    const S = sp === 'dolphin' ? SPECIES.dolphin : sp === 'bird' ? BIRD : HUMAN;
    Object.assign(prev, {
      sp, S, x: p.x, y: p.y, z: p.z,
      heading: p.heading ?? p.yaw ?? 0,
      yaw: p.yaw ?? p.heading ?? 0,
      speed: p.speed || 0,
      crouch: !!p.crouch,
      swimming: !!p.swimming,
      singing: !!p.singing,
      swooping: !!p.swooping,
      windup: Number(p.windup) || 0,
      roll: p.roll || 0,
      deflecting: !!p.deflecting,
      spinDir: p.spinDir || 0,
      tuck: p.tuck || 0,
    });
    if (p.callPulse) prev.callPulse = true;
    if (p.rearKick) prev.rearKick = true;
    prev.health = 1;
  }

  // Creature records for drawing, blended between the last two steps.
  records(alpha, cx, cz, radius, out = [], realm = null) {
    let n = 0;
    const r2 = radius * radius;
    for (const c of this.creatures) {
      if (c.gone || (c.hidden > this.time && c.alive)) continue;
      if (realm && c.S.realm !== realm) continue;
      if ((c.x - cx) ** 2 + (c.z - cz) ** 2 > r2) continue;
      const o = out[n] || (out[n] = {});
      o.id = c.id;
      o.sp = c.sp;
      o.x = c.px + (c.x - c.px) * alpha;
      o.z = c.pz + (c.z - c.pz) * alpha;
      o.y = c.py + (c.y - c.py) * alpha;
      o.grounded = c.S.realm === 'land' || (c.S.realm === 'wade' && c.state !== 'fly') || !c.alive;
      o.heading = c.ph + wrap(c.heading - c.ph) * alpha;
      o.pitch = c.pitch;
      o.bank = c.sp === 'dolphin' ? clamp(wrap(c.heading - c.ph) / SIM_DT * 0.19, -0.48, 0.48) : 0;
      o.speed = c.speed;
      o.phase = c.pq + (c.phase - c.pq) * alpha;
      o.anim = c.alive ? (c.sp === 'flamingo' && c.state === 'fly' ? 'move' : c.anim) : 'dead';
      o.t = c.animT;
      o.size = c.size;
      o.tint = c.tint;
      o.coat = c.coat;
      n++;
    }
    out.length = n;
    return out;
  }
}
