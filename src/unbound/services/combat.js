// Who can be hit, and the one place a hit is dealt (docs/unbound.md).
//
// A combatant is anything with a place, a size and health: the player, each animal of the living
// world near enough to matter (adapted here, so the life sim does not know), and whatever else a
// track adds (a boss, a rival wizard). Attacks find their targets with the three queries, and
// every hit goes through damage(): that is where knockback, stagger, death, the spark and the
// sound of a hit are done, so none of them can be forgotten by whoever struck.
//
// Shapes are upright capsules: feet at (x, y, z), `height` tall, `radius` about.
import { HUNTERS } from '../../life/sim.js';
import { clamp } from '../../core/math.js';

// Health of the living world's animals, full grown. The life sim keeps each one's as 0 to 1.
export const NATIVE_HP = { hare: 12, deer: 55, aurochs: 240, wolf: 70, bear: 400, eagle: 80, raven: 10, flamingo: 20, fish: 6, dolphin: 80, serpent: 400 };
const NEAR = 460, FAR = 620;        // animals are adapted within NEAR of the player, and let go past FAR
const GRAVITY = 24;
// A body struck while it is off the ground takes this much more: what was launched is there to be hit again.
export const JUGGLE = 1.4;
const BIG = 150;                 // health: what has this much is big enough that its death stops the world a moment
const FELT = 60;                 // m: the world is held only for what the player did, took, or stood this near
// A thrown body that meets another hurts both, and one that comes down from high is hurt by the ground.
const THROWN = { fast: 7, perSpeed: 1.1, most: 18, give: 0.55, fallFrom: 2.2, perMetre: 2, fallMost: 24 };

/**
 * @typedef {object} Hit
 * @property {number} amount health taken
 * @property {any} [by] the combatant that struck, if one did
 * @property {string} [kind] 'melee' | 'spell' | 'blast' | 'bite' | 'fire' | 'fall' ...: what the HUD and the tales call it
 * @property {number[]} [from] where the blow came from, [x, y, z]: knockback is away from it
 * @property {number} [knock] knockback along the ground, m/s
 * @property {number} [lift] and upward, m/s
 * @property {number} [stagger] seconds the struck cannot act
 * @property {boolean} [heavy] one of the heaviest hits: the world stands still a moment
 * @property {number[]} [at] where the spark is shown, if not the target's middle
 * @property {number} [juggle] what a body in the air takes of it (JUGGLE if not given)
 * @property {boolean} [bolt] it is a thing in flight that a ward may turn back (the hit is then not dealt: `reflected`)
 * @property {boolean} [quiet] no spark and no sound of its own (the striker shows it another way)
 */

/** @param {{ game: any, time: any, bus: any, fx: any, audio: any }} S */
export function createCombat({ game, time, bus, fx, audio }) {
  const { living } = game, life = living.life;
  /** @type {Map<string | number, any>} */
  const all = new Map();
  /** @type {Map<number, any>} */
  const natives = new Map();
  /** @type {Map<number, { vx: number, vy: number, vz: number, h: number, spin: number, turn: number, top: number, by: any, met: Set<any> }>} */
  const flung = new Map();
  /** @type {((o: any) => void)[]} */
  const posers = [];
  let nextId = 1, sinceSync = 99;
  // Where the player was at the last step: a blow far from there is not theirs to feel.
  let px = 0, pz = 0;

  const middle = (c) => [c.x, c.y + c.height * 0.5, c.z];
  // How far a point lies from a combatant's capsule (less than nothing: inside it).
  function reachTo(c, p) {
    const y = clamp(p[1], c.y + Math.min(c.radius, c.height * 0.5), c.y + Math.max(c.height - c.radius, c.height * 0.5));
    return Math.hypot(p[0] - c.x, p[1] - y, p[2] - c.z) - c.radius;
  }
  const passes = (c, { team = null, except = null, dead = false, where = null } = {}) =>
    (dead || c.alive) && c !== except && (!team || c.team === team) && (!where || where(c));

  /** @param {any} spec */
  function add(spec) {
    const c = {
      id: spec.id ?? `c${nextId++}`, kind: spec.kind ?? 'thing', name: spec.name ?? spec.kind ?? 'thing',
      team: spec.team ?? 'wild', radius: spec.radius ?? 0.6, height: spec.height ?? 1.6, mass: spec.mass ?? 80,
      maxHp: spec.maxHp ?? 100, hp: spec.hp ?? spec.maxHp ?? 100, alive: true,
      x: 0, y: 0, z: 0, staggerUntil: 0, safeUntil: 0, native: null,
      onHit: spec.onHit ?? null, onDeath: spec.onDeath ?? null, push: spec.push ?? null,
      // open: what it takes of a hit just now (over 1 while it is spent and can be punished).
      // block(hit): a guard of its own, asked before every hit: { scale, firm, steady, reflect, parry } or null.
      //   scale: the share of the blow taken. steady: it is not staggered. firm: nor thrown far (a quarter).
      //   reflect: a thing in flight is turned back whole. parry: seconds whoever struck is left reeling.
      // aloft(): whether it is off the ground (a body in the air takes more).
      open: 1, block: spec.block ?? null, aloft: spec.aloft ?? null,
    };
    // A combatant that moves itself says where it is each time it is asked.
    if (spec.at) {
      const at = spec.at;
      Object.defineProperties(c, { x: { get: () => at()[0] }, y: { get: () => at()[1] }, z: { get: () => at()[2] } });
    } else Object.assign(c, { x: spec.x ?? 0, y: spec.y ?? 0, z: spec.z ?? 0 });
    if (all.has(c.id)) throw new Error(`unbound combat: there is already a combatant "${c.id}"`);
    all.set(c.id, c);
    bus.emit('combatant', { c, added: true });
    return c;
  }

  function remove(cOrId) {
    const c = typeof cOrId === 'object' ? cOrId : all.get(cOrId);
    if (!c || !all.delete(c.id)) return false;
    if (c.native) { natives.delete(c.native.id); flung.delete(c.native.id); }
    bus.emit('combatant', { c, added: false });
    return true;
  }

  // An animal of the living world as a combatant: its place and its health are the life sim's
  // own, read and written through.
  function adapt(n) {
    const S = n.S, size = n.size ?? 1, maxHp = (NATIVE_HP[n.sp] ?? 40) * (0.5 + 0.5 * size);
    const c = {
      id: `life${n.id}`, kind: n.sp, name: n.sp, native: n,
      team: HUNTERS.includes(n.sp) ? 'wild' : 'grazer',
      radius: Math.max(0.35, S.length * 0.36 * size), height: Math.max(0.4, S.height * size), mass: S.mass * size,
      maxHp, staggerUntil: 0, safeUntil: 0, onHit: null, onDeath: null, open: 1, block: null,
      aloft: () => (flung.get(n.id)?.h ?? 0) > 0.45,
      get x() { return n.x; }, get y() { return n.y + (flung.get(n.id)?.h ?? 0); }, get z() { return n.z; },
      get hp() { return Math.max(0, n.health) * maxHp; },
      set hp(v) { n.health = v / maxHp; },
      get alive() { return n.alive && !n.gone; },
      set alive(_v) { /* the life sim says */ },
      push(vx, vy, vz) {
        const f = flung.get(n.id) ?? { vx: 0, vy: 0, vz: 0, h: 0, spin: 0, turn: 0, top: 0, by: null, met: new Set() };
        // What flies is knocked about the sky, not thrown up it: its height is its own.
        if (S.realm === 'air') vy = 0;
        f.vx += vx; f.vy = Math.max(f.vy, 0) + vy; f.vz += vz;
        f.turn = (Math.abs(vx) + Math.abs(vz)) * 0.12 * (n.id % 2 ? 1 : -1);
        flung.set(n.id, f);
      },
    };
    natives.set(n.id, c);
    all.set(c.id, c);
    return c;
  }

  // One animal made a combatant now, wherever it is and however lately it was born (the life
  // sim's own search does not find an animal until its next step).
  function adopt(n) {
    if (!n || n === life.player || n.guest || !n.alive || n.gone) return null;
    return natives.get(n.id) ?? adapt(n);
  }

  // The animals near a place are made combatants.
  function reach(x, z, r) {
    life.near(x, z, r, (n) => {
      if (n !== life.player && !n.guest && n.alive && !natives.has(n.id)) adapt(n);
    });
  }
  // The animals near the player are kept as combatants; those long gone are let go, once
  // anything that threw them has set them down.
  function sync(px, pz) {
    reach(px, pz, NEAR);
    for (const [id, c] of natives) {
      const n = c.native;
      if (n.gone || (!flung.has(id) && (!n.alive || Math.hypot(n.x - px, n.z - pz) > FAR))) remove(c);
    }
  }

  // What was thrown comes down: a body in the air is carried by what struck it, then lies.
  function fly(dt) {
    for (const [id, f] of flung) {
      const n = natives.get(id)?.native;
      if (!n || n.gone) { flung.delete(id); continue; }
      const nx = n.x + f.vx * dt, nz = n.z + f.vz * dt;
      if (life.land.height(nx, nz) > -0.3 || n.S.realm !== 'land') { n.x = nx; n.z = nz; }
      else f.vx = f.vz = 0;
      f.h += f.vy * dt;
      f.vy -= GRAVITY * dt;
      f.spin += f.turn * dt;
      f.top = Math.max(f.top, f.h);
      const drag = Math.exp(-(f.h > 0 ? 0.4 : 7) * dt);
      f.vx *= drag; f.vz *= drag;
      // The living animal does not run back along the way it was thrown.
      n.gx = n.x; n.gz = n.z; n.speed = 0;
      // A body thrown fast into another: both are hurt, and the one struck is carried along.
      const fast = Math.hypot(f.vx, f.vz), me = natives.get(id);
      if (me && fast > THROWN.fast && n.S.realm === 'land') {
        for (const o of all.values()) {
          if (o === me || !o.alive || o.team === 'player' || o === f.by || f.met.has(o.id)) continue;
          if (Math.hypot(o.x - n.x, o.z - n.z) > o.radius + me.radius + 0.3 || Math.abs(o.y - (n.y + f.h)) > Math.max(o.height, 1.6)) continue;
          f.met.add(o.id);
          const amount = Math.min(THROWN.most, fast * THROWN.perSpeed * clamp(Math.sqrt(me.mass / Math.max(o.mass, 5)), 0.4, 1.6));
          damage(o, { amount, by: f.by, kind: 'thrown', from: [n.x - f.vx, n.y, n.z - f.vz], knock: fast * THROWN.give, lift: 3, stagger: 0.5 });
          if (me.alive) damage(me, { amount: amount * 0.6, by: f.by, kind: 'thrown' });
          f.vx *= 1 - THROWN.give; f.vz *= 1 - THROWN.give;
          break;
        }
      }
      if (f.h <= 0 && f.vy <= 0) {
        // Down again: from high enough the ground is a blow of its own.
        const fell = f.top;
        f.h = 0;
        f.top = 0;
        f.turn *= 0.5;
        if (fell > THROWN.fallFrom && n.S.realm === 'land') {
          const at = [n.x, n.y + 0.2, n.z];
          fx.particles('dust', 10 + fell * 2, at, { spread: 5 + fell * 0.5, up: 1.6, size: 0.9, life: 1.1, colour: fx.HUES.dust, alpha: 0.55, grow: 1.6, drag: 1.8, fall: 0.4, flat: true, radius: 1 });
          fx.debris(at, { n: 6, speed: 5 + fell * 0.4, size: 0.25, kind: 'earth', up: 0.5, life: 5 });
          if (me?.alive) damage(me, { amount: Math.min(THROWN.fallMost, (fell - THROWN.fallFrom) * THROWN.perMetre), by: f.by, kind: 'fall', stagger: 0.7 });
          else audio.play('thud', { strength: clamp(0.25 + fell / 20, 0.2, 0.8) });
        }
        if (Math.hypot(f.vx, f.vz) < 0.6) flung.delete(id);
        else f.vy = 0;
      }
    }
  }

  /**
   * Deals a hit. Returns { dealt, killed, hp, blocked }: nothing is dealt to the dead, or to one
   * made safe for the moment (blocked).
   * @param {any} target @param {Hit} hit
   */
  function damage(target, hit) {
    if (!target || !target.alive) return { dealt: 0, killed: false, hp: 0, blocked: true };
    if (time.now < target.safeUntil) return { dealt: 0, killed: false, hp: target.hp, blocked: true };
    // Its own guard is asked first: a ward turns a thing in flight back whole, or takes most of a blow.
    const guard = target.block ? target.block(hit) : null;
    if (guard?.reflect && hit.bolt) return { dealt: 0, killed: false, hp: target.hp, blocked: true, reflected: true };
    const air = !!target.aloft?.();
    let amount = Math.max(0, hit.amount ?? 0) * (target.open || 1) * (guard?.scale ?? 1);
    if (air && hit.by && hit.kind !== 'thrown' && hit.kind !== 'fall') amount *= hit.juggle ?? JUGGLE;
    const before = target.hp;
    const left = Math.max(0, before - amount);
    target.hp = left;
    const firm = guard?.firm ? 0.25 : 1;
    const from = hit.from ?? (hit.by ? middle(hit.by) : null);
    if (from && (hit.knock || hit.lift) && target.push) {
      const dx = target.x - from[0], dz = target.z - from[2], d = Math.hypot(dx, dz) || 1;
      // The heavy are moved less by the same blow.
      const give = clamp(Math.sqrt(90 / Math.max(target.mass, 5)), 0.25, 1.8) * firm;
      target.push((dx / d) * (hit.knock ?? 0) * give, (hit.lift ?? 0) * give, (dz / d) * (hit.knock ?? 0) * give);
      const f = target.native && flung.get(target.native.id);
      if (f) { f.by = hit.by ?? null; f.met.clear(); }
    }
    if (hit.stagger && !guard?.firm && !guard?.steady) target.staggerUntil = Math.max(target.staggerUntil, time.now + hit.stagger);
    // A blow met in the moment the guard went up is turned on whoever struck it.
    if (guard?.parry && hit.by && hit.by !== target && !hit.bolt) hit.by.staggerUntil = Math.max(hit.by.staggerUntil, time.now + guard.parry);
    const killed = left <= 0;
    const told = { target, hit, dealt: before - left, killed, at: hit.at ?? middle(target), air, guarded: !!guard, parried: !!guard?.parry };
    // Every hit is seen and heard; only the heaviest hold the world still.
    if (!hit.quiet) {
      fx.hit(told.at, { heavy: !!hit.heavy, killed, amount: told.dealt, kind: hit.kind });
      audio.hit(told.at, { heavy: !!hit.heavy, killed, kind: hit.kind });
    }
    // The world is held still for the heaviest only: a heavy blow, or the death of something big.
    // And only where the player is there to feel it: a blow they dealt or took, or one that fell
    // near them. (A bear killed by a storm a kilometre off must not stop the player's game.)
    if (hit.heavy || (killed && target.maxHp >= BIG)) {
      const felt = hit.by?.team === 'player' || target.team === 'player' || Math.hypot(told.at[0] - px, told.at[2] - pz) <= FELT;
      if (felt) time.hitstop(hit.heavy ? 9 : 5);
    }
    target.onHit?.(hit, told);
    bus.emit('hit', told);
    if (killed) {
      if (target.native) {
        // The life sim's own death, with the player as the one who did it, as the hunt does.
        const p = life.player;
        if (p) { p.group = p.group || { hunt: null, fed: 0 }; p.group.fed = p.group.fed || 0; life.kill(p, target.native, null); }
        else life.die(target.native, 'struck');
      } else target.alive = false;
      target.onDeath?.(hit, told);
      bus.emit('death', told);
    }
    return { dealt: told.dealt, killed, hp: left, blocked: false, air, guarded: told.guarded, parried: told.parried };
  }

  // The hunters' minds, shared between tracks: each brain is asked in turn about an animal that
  // is about to think, and the first to answer true has it for that thought. Asked of no one, or
  // answered by none, the animal thinks as it always has.
  /** @type {Record<string, ((life: any, c: any, dt: number) => boolean | void)[]>} */
  const brains = { wolf: [], bear: [], eagle: [] };
  const minded = (sp) => (l, c, dt) => {
    for (const fn of brains[sp]) if (fn(l, c, dt)) return;
    l[sp](c, dt);
  };
  life.hooks = { ...life.hooks, wolf: minded('wolf'), bear: minded('bear'), eagle: minded('eagle') };

  const found = (c, d, extra) => ({ c, d, ...extra });
  return {
    add, remove, damage,
    /**
     * Takes a say in how the wolves, bears or eagles of the living world think (about five times a
     * second each). fn(life, animal, dt) returns true when it has decided for that animal this
     * time: set where it goes with life.go(animal, x, z, speed) and what it is doing with
     * life.setState(). Returns a function that takes the brain away again.
     * @param {'wolf' | 'bear' | 'eagle'} sp @param {(life: any, c: any, dt: number) => boolean | void} fn
     */
    brain(sp, fn) {
      if (!brains[sp]) throw new Error(`unbound combat: no brain may be given to "${sp}" (wolf, bear and eagle only: src/life/sim.js SPECIES_BRAIN)`);
      brains[sp].push(fn);
      return () => { brains[sp] = brains[sp].filter((f) => f !== fn); };
    },
    /**
     * Makes combatants of the living world's animals within `r` of a place, however far that is
     * from the player: a blow that falls far off asks this first, or it would find nobody there.
     * @param {number} x @param {number} z @param {number} r
     */
    reach,
    /** Makes a combatant of one animal of the living world at once, and returns it. @param {any} native */
    adopt,
    /** @param {string | number} id */
    get: (id) => all.get(id) ?? null,
    /** The combatant an animal of the living world is, if it is near enough to be one. @param {any} native */
    of: (native) => natives.get(native?.id) ?? (native && all.get(native.id) === native ? native : null),
    all: () => [...all.values()],
    get count() { return all.size; },
    /** Whether two would fight: of different sides, and neither a grazing animal. @param {any} a @param {any} b */
    hostile: (a, b) => a.team !== b.team && a.team !== 'grazer' && b.team !== 'grazer',
    middle, reachTo,

    /**
     * Everyone within `r` of a point, nearest first: [{ c, d }], d being how far the point is
     * from their body (less than nothing inside it).
     * @param {number[]} p @param {number} r @param {{ team?: string, except?: any, dead?: boolean, where?: (c: any) => boolean }} [who]
     */
    sphere(p, r, who) {
      const out = [];
      for (const c of all.values()) {
        if (!passes(c, who)) continue;
        const d = reachTo(c, p);
        if (d <= r) out.push(found(c, d));
      }
      return out.sort((a, b) => a.d - b.d);
    },

    /**
     * Everyone a line from a to b passes within `r` of, first met first: [{ c, d, t, at }], t
     * being how far along the line (0 to 1) and `at` the point of it nearest them.
     * @param {number[]} a @param {number[]} b @param {number} r @param {object} [who]
     */
    segment(a, b, r, who) {
      const out = [], ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
      for (const c of all.values()) {
        if (!passes(c, who)) continue;
        const m = middle(c);
        const t = clamp(((m[0] - a[0]) * ab[0] + (m[1] - a[1]) * ab[1] + (m[2] - a[2]) * ab[2]) / l2);
        const at = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
        const d = reachTo(c, at);
        if (d <= r) out.push(found(c, d, { t, at }));
      }
      return out.sort((p, q) => p.t - q.t);
    },

    /**
     * Everyone inside a cone: from `apex` along the unit vector `dir`, `range` long and
     * `half` radians to each side, nearest first: [{ c, d }], d the distance from the apex.
     * @param {number[]} apex @param {number[]} dir @param {number} range @param {number} half @param {object} [who]
     */
    cone(apex, dir, range, half, who) {
      const out = [];
      for (const c of all.values()) {
        if (!passes(c, who)) continue;
        const m = middle(c), to = [m[0] - apex[0], m[1] - apex[1], m[2] - apex[2]], d = Math.hypot(to[0], to[1], to[2]);
        const size = Math.max(c.radius, c.height * 0.5);
        if (d - size > range) continue;
        if (d > size) {
          const off = Math.acos(clamp((to[0] * dir[0] + to[1] * dir[1] + to[2] * dir[2]) / d, -1, 1));
          if (off > half + Math.atan2(size, d)) continue;
        }
        out.push(found(c, d));
      }
      return out.sort((a, b) => a.d - b.d);
    },

    /** Makes a combatant safe from every hit for some seconds. @param {any} c @param {number} seconds */
    shield(c, seconds) { c.safeUntil = Math.max(c.safeUntil, time.now + seconds); },
    /** Whether a combatant is staggered just now. @param {any} c */
    staggered: (c) => time.now < c.staggerUntil,
    /** How high above the ground a thrown animal is, and how it has turned, or null. @param {any} native */
    flight: (native) => flung.get(native?.id) ?? null,
    /**
     * A say in how an animal of the living world is drawn this frame: fn(o) is handed each one's
     * record of the picture (o.id is the animal's; pitch, y, size, heading and anim may be changed),
     * so that a wind-up, a stagger or a lunge can be read on the body. Returns a function that takes it away.
     * @param {(o: any) => void} fn
     */
    pose(fn) { posers.push(fn); return () => { const i = posers.indexOf(fn); if (i >= 0) posers.splice(i, 1); }; },

    // ---- for the root only
    step(dt, x, z) {
      px = x; pz = z;
      if ((sinceSync += 1) >= 8) { sinceSync = 0; sync(px, pz); }
      if (flung.size) fly(dt);
    },
    // Thrown animals are drawn where they are: off the ground, turning.
    view(picture) {
      if (!picture.creatures || (!flung.size && !posers.length)) return;
      for (const o of picture.creatures) {
        for (const fn of posers) fn(o);
        const f = flung.get(o.id);
        if (!f || f.h <= 0.02) continue;
        o.grounded = false;
        o.y = Math.max(o.y ?? 0, 0) + f.h;
        o.pitch = Math.sin(f.spin) * 0.9;
        o.heading = (o.heading ?? 0) + f.spin;
      }
    },
  };
}
