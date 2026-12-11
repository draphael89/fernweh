// What comes for the player out of the living world, and how each of them fights.
//
// The life sim decides who lives where and thinks five times a second; once one of its wolves,
// bears or eagles is the player's foe, it is driven from here every tick instead, so that a
// wind-up is a length of time that can be read and a strike lands on the tick it should.
//
//   wolf   alone it comes straight in and bites. In a pack they stand off in a ring about the
//          player and come in by turns, the one most behind first; from the ring one may leap.
//          When half of a pack is dead, or its leader, the rest break and run.
//   bear   two swipes and then both paws brought down; from a way off, a charge in a straight
//          line. Slow to rise from each, and hurt more while it does: that is when to hit it.
//   eagle  it climbs over the player, hangs there and cries, and stoops. A roll or a hard turn
//          leaves it going past; then it is slow and low, and can be struck.
//
// Every strike has a warning first (a crouch or a rear, a ring closing on the ground, a cry, a
// light), and lands only on a player still in its way when the warning has run out.
import { bearingTo, clamp, wrap, V, TAU } from '../../core/math.js';
import { FOES, TOKENS, HIGH, PEACE } from './tune.js';

/** @param {any} S the shared services */
export function createFoes(S) {
  const { player, combat, fx, audio, bus, time, life } = S;
  const rng = S.rng('combat:foes');
  /** @type {Map<number, any>} */
  const foes = new Map();
  /** @type {Map<number, number>} */
  const fled = new Map();
  /** @type {Set<number>} */
  const sent = new Set();
  const PACK = 45;    // m: wolves this near one that is struck are its pack
  const WATCH = 28;   // m: nearer than this, what walks and is not a foe is not left to the calm game's mind
  let peaceUntil = 0, turnAt = 0, packMost = 0, packBroke = 0;
  bus.on('respawn', () => { peaceUntil = time.now + PEACE; for (const [id, foe] of foes) release(life.byId.get(id), foe); });

  const gapTo = (c) => {
    const f = player.feet(), me = player.combatant;
    return Math.hypot(f[0] - c.x, f[2] - c.z) - me.radius - Math.max(0.35, c.S.length * 0.36 * (c.size ?? 1));
  };
  const reachable = () => player.alive && player.form !== 'dolphin' && time.now >= peaceUntil;
  function make(c, sp) {
    const foe = { id: c.id, phase: 'chase', t: 0, sp, side: c.id % 2 ? 1 : -1, move: '', n: 0, lands: 0, went: -9, rest: 0, chargeAt: time.now + 1.5, dir: 0, v: [0, 0, 0], struck: false, firmUntil: 0, least: c.health, low: false, alpha: (c.size ?? 1) >= 1.2 };
    const cc = combat.adopt(c), F = FOES[sp];
    // Its poise: a light blow does not stagger it, and one that does leaves it firm for a while after.
    // An eagle on the wing is hard to catch: it takes a share of a blow until its stoop is spent.
    if (cc) cc.block = (hit) => {
      const now = time.now, scale = sp === 'eagle' && foe.phase !== 'recover' ? F.wheel : 1;
      if (now < foe.firmUntil) return F.heavy ? { firm: true, scale } : { steady: true, scale };
      if ((hit.stagger ?? 0) < F.poise || scale < 1) return { steady: true, scale };
      foe.firmUntil = now + hit.stagger + F.firm;
      return null;
    };
    return foe;
  }
  function release(c, foe) {
    if (foe) foes.delete(foe.id);
    if (!c) return;
    const cc = combat.of(c);
    if (cc) { cc.open = 1; cc.block = null; }
    if (c.sp === 'eagle' && c.alive) { life.setState(c, 'calm'); c.target = 0; c.cool = 20; }
  }

  // Asked of each wolf, bear and eagle as it thinks: is it the player's foe just now?
  function minded(sp) {
    return (_life, c) => {
      const F = FOES[sp], had = foes.get(c.id), bidden = sent.has(c.id);
      if (!c.alive) return false;
      const gap = gapTo(c);
      // An eagle is a foe only when sent or struck; what walks comes for whoever it notices on the ground.
      const wants = (had || (fled.get(c.id) ?? 0) <= time.now) && reachable() && gap < (had || bidden ? F.lose : F.notice) && (had || bidden || (sp !== 'eagle' && player.clear() < HIGH * 3));
      if (wants) { if (!had) foes.set(c.id, make(c, sp)); return true; }
      if (had) release(c, had);
      // Left to itself it thinks as the calm game's animal does, and that animal runs the player
      // down with no warning at all (services/player.js makes it a wound). So an eagle that has
      // chosen the bird is made a foe, and warns like one; and what walks, near a player it is
      // not to fight (a bird over its head, one just risen), stands and watches.
      if (!player.alive) return false;
      if (sp === 'eagle') {
        if (c.state !== 'stoop' || c.target !== 0 || !reachable()) return false;
        sent.add(c.id);
        foes.set(c.id, make(c, sp));
        return true;
      }
      if (gap > WATCH) return false;
      const f = player.feet();
      life.setState(c, 'calm');
      life.go(c, f[0], f[2], 0);
      return true;
    };
  }
  combat.brain('wolf', minded('wolf'));
  combat.brain('bear', minded('bear'));
  combat.brain('eagle', minded('eagle'));

  // Struck by the player, a hunter turns on them from however far; struck hard enough, it loses
  // the blow it was winding up. Anything else that is struck runs.
  bus.on('hit', ({ target, hit }) => {
    const c = target.native;
    if (!c || hit.by !== player.combatant || !c.alive) return;
    const F = FOES[c.sp];
    if (!F) {
      const f = player.feet();
      c.fear = 1;
      life.setState(c, 'flee');
      life.away(c, f[0], f[2], c.S.run);
      return;
    }
    if (!reachable()) return;
    if (!foes.has(c.id)) foes.set(c.id, make(c, c.sp));
    // And a wolf's pack turns with it.
    if (c.sp === 'wolf') life.near(c.x, c.z, PACK, (o) => { if (o.sp === 'wolf' && o.alive && !o.gone && !foes.has(o.id) && (fled.get(o.id) ?? 0) <= time.now) foes.set(o.id, make(o, 'wolf')); });
  });
  // A pack that has lost half its number, or its leader, breaks.
  bus.on('death', ({ target }) => {
    const c = target.native, foe = c && foes.get(c.id);
    if (!foe) return;
    if (foe.phase === 'windup' || foe.phase === 'close' || foe.phase === 'leap') turnAt = time.now + 0.4;
    foes.delete(c.id);
    if (foe.sp !== 'wolf') return;
    const left = [...foes.values()].filter((o) => o.sp === 'wolf' && o.phase !== 'flee');
    if (!left.length || packMost < 3) return;
    if (foe.alpha || left.length <= Math.floor(packMost * (1 - FOES.wolf.breaks))) {
      for (const o of left) Object.assign(o, { phase: 'flee', t: 0 });
      packBroke = time.now;
      const at = life.byId.get(left[0].id);
      if (at) audio.at('howl', [at.x, at.y, at.z], { size: 0.7, sp: 'wolf' }, 400);
      bus.emit('combat:broke', { sp: 'wolf', left: left.length });
    }
  });

  // ------------------------------------------------------------ the warning, and the blow
  // It gathers itself where it stands, a ring closes on the ground where the blow will fall, and it says so.
  function windup(c, foe, F, move) {
    const M = move === 'bite' || move === 'swipe' ? F : F[move];
    Object.assign(foe, { phase: 'windup', t: 0, move, lands: time.now + M.windup, went: time.now, struck: false });
    if (foe.sp === 'wolf') turnAt = Infinity;
    life.setState(c, foe.sp === 'bear' ? 'charge' : 'stalk');
    if (foe.sp === 'bear') { c.anim = 'rear'; c.animT = 0; }
    const under = [c.x, c.y + 0.15, c.z];
    const r = move === 'slam' ? M.radius : F.ring;
    const where = move === 'slam' ? [c.x + Math.sin(c.heading) * M.ahead, c.y + 0.15, c.z - Math.cos(c.heading) * M.ahead] : under;
    fx.ring(where, { from: r * (move === 'slam' ? 1 : 1), to: 0.6, life: M.windup, width: 0.5, colour: fx.HUES.blood, power: 3.4 });
    fx.ring(where, { from: r, to: r * 1.04, life: M.windup, width: 0.22, colour: fx.HUES.ember, power: 2.2 });
    fx.light([c.x, c.y + 1.2, c.z], { colour: fx.HUES.blood, power: 5, reach: 16, life: M.windup, rise: M.windup * 0.8 });
    if (move === 'charge' || move === 'pounce') {
      // The line it will come along, laid on the ground ahead of it.
      const f = player.feet(), a = bearingTo(c.x, c.z, f[0], f[2]), far = move === 'charge' ? M.speed * M.time * 0.75 : 9;
      for (let i = 1; i <= 5; i++) {
        const d = (far * i) / 5, x = c.x + Math.sin(a) * d, z = c.z - Math.cos(a) * d;
        fx.ring([x, Math.max(S.terrain.height(x, z), 0) + 0.2, z], { from: 2.2, to: 0.5, life: M.windup, width: 0.3, colour: fx.HUES.blood, power: 2.6 });
      }
    }
    audio.at(F.voice, [c.x, c.y, c.z], { size: clamp(c.size ?? 1), sp: foe.sp }, 260);
    bus.emit('windup', { c, foe, lands: foe.lands, move });
  }

  function strike(c, foe, lands, hit) {
    const me = player.combatant;
    let res = null;
    if (lands) res = combat.damage(me, { by: combat.of(c), kind: 'bite', name: foe.sp, from: [c.x, c.y + 0.6, c.z], ...hit });
    else audio.swing();
    foe.struck = true;
    bus.emit('strike', { c, foe, lands: !!lands && !res?.blocked, move: foe.move, parried: !!res?.parried });
    // A blow that would have landed, and came in the safe moment of a dodge (the bird's roll, a
    // roll or a spring on the ground): the dodge turned it to nothing, and that is said.
    if (res?.blocked && me.alive) bus.emit('combat:slipped', { c, foe });
    return res;
  }

  // Spent after a blow (or knocked out of one): it gives ground, and is open to be hit.
  function spent(c, foe, F, rest, broken = false) {
    const cc = combat.of(c);
    if (foe.phase === 'windup' || foe.phase === 'close' || foe.phase === 'leap') turnAt = time.now + rng.range(...(F.turn ?? [0.4, 0.8])) * (broken ? 0.6 : 1);
    Object.assign(foe, { phase: 'recover', t: 0, rest });
    // Spent by a blow of its own it is open; knocked out of one it has only lost the blow.
    if (cc) cc.open = broken ? 1 : F.open ?? 1;
    if (broken) bus.emit('combat:broken', { c, foe });
  }

  // ------------------------------------------------------------ the wolf
  function wolf(c, foe, F, dt, ctx) {
    const { f, me, high, gap, now, ring } = ctx, pack = ring.length, lone = pack <= 1;
    if (foe.phase === 'flee') {
      life.setState(c, 'flee');
      life.away(c, f[0], f[2], c.S.run, foe.side * 0.3);
      if (foe.t > 9 || gap > 130) { fled.set(c.id, now + F.fled); release(c, foe); }
      return;
    }
    if (foe.phase === 'chase') {
      life.setState(c, 'chase');
      if (lone) {
        if (gap < F.close && !high && ctx.winding < TOKENS) { ctx.winding++; return windup(c, foe, F, 'bite'); }
        if (gap < F.close * 2.4 && (high || ctx.winding >= TOKENS)) {
          // No room to strike: hold off and circle.
          const a = bearingTo(f[0], f[2], c.x, c.z) + foe.side * 0.7, r = me.radius + F.close * 2.2 + 2;
          return life.go(c, f[0] + Math.sin(a) * r, f[2] - Math.cos(a) * r, c.S.trot);
        }
        return life.go(c, f[0], f[2], c.S.run);
      }
      // In a pack: its place in the ring about the player. The ring turns slowly, so they are never still.
      const i = ring.indexOf(foe), a = ctx.face + Math.PI + ((i + 0.5) / pack) * TAU + now * F.drift * (ring[0].id % 2 ? 1 : -1);
      const r = me.radius + F.stand + (i % 2) * 1.5, sx = f[0] + Math.sin(a) * r, sz = f[2] - Math.cos(a) * r;
      const off = Math.hypot(sx - c.x, sz - c.z);
      if (off > 2.2) life.go(c, sx, sz, off > 9 || gap > F.stand + 7 ? c.S.run : c.S.trot * 1.3);
      else { life.setState(c, 'stalk'); life.go(c, f[0], f[2], 0.4); }
      return;
    }
    if (foe.phase === 'close') {
      // Its turn: in it comes.
      life.setState(c, 'chase');
      const P = F.pounce;
      if (high || foe.t > 4.5) { Object.assign(foe, { phase: 'chase', t: 0 }); turnAt = now + 0.3; return; }
      if (foe.move === 'pounce' && gap > P.from[0] && gap < P.from[1]) return windup(c, foe, F, 'pounce');
      if (gap < F.close) return windup(c, foe, F, 'bite');
      return life.go(c, f[0], f[2], c.S.run);
    }
    if (foe.phase === 'windup') {
      const M = foe.move === 'pounce' ? F.pounce : F;
      // It turns to keep you in front of it, and does not step.
      life.go(c, f[0], f[2], 0);
      c.speed = Math.min(c.speed, 0.6);
      if (foe.t < M.windup) return;
      const off = Math.abs(wrap(bearingTo(c.x, c.z, f[0], f[2]) - c.heading));
      c.anim = 'attack';
      c.animT = 0;
      life.setState(c, 'chase');
      if (foe.move === 'pounce') {
        // The leap: along the way it faces, and it cannot turn in the air.
        Object.assign(foe, { phase: 'leap', t: 0, dir: bearingTo(c.x, c.z, f[0], f[2]) });
        c.heading = foe.dir;
        c.speed = M.leap;
        return;
      }
      // The strike: a lunge along the way it faces, and it lands only on what is still there.
      c.speed = F.lunge;
      strike(c, foe, !high && gapTo(c) < F.reach && off < F.arc, { amount: F.hit, knock: F.knock, lift: F.knock * 0.3, stagger: F.stagger });
      return spent(c, foe, F, F.recover);
    }
    if (foe.phase === 'leap') {
      const P = F.pounce;
      c.heading = foe.dir;
      c.speed = P.leap;
      life.go(c, c.x + Math.sin(foe.dir) * 20, c.z - Math.cos(foe.dir) * 20, P.leap);
      const off = Math.abs(wrap(bearingTo(c.x, c.z, f[0], f[2]) - foe.dir));
      if (!high && gap < P.reach - 1.2 && off < P.arc + 0.6) {
        strike(c, foe, true, { amount: P.hit, knock: P.knock, lift: P.knock * 0.35, stagger: P.stagger });
        return spent(c, foe, F, P.recover);
      }
      if (foe.t > 0.62) { strike(c, foe, false, {}); return spent(c, foe, F, P.recover); }
      return;
    }
    // Spent: it gives ground a moment, and that is when to hit it.
    life.setState(c, 'chase');
    const a = bearingTo(f[0], f[2], c.x, c.z);
    life.go(c, c.x + Math.sin(a) * 4, c.z - Math.cos(a) * 4, foe.t < 0.25 ? 0 : c.S.walk);
    if (foe.t >= foe.rest) { Object.assign(foe, { phase: 'chase', t: 0 }); const cc = combat.of(c); if (cc) cc.open = 1; }
  }

  // ------------------------------------------------------------ the bear
  function bear(c, foe, F, dt, ctx) {
    const { f, me, high, gap, now } = ctx, G = F.charge, L = F.slam;
    if (foe.phase === 'chase') {
      life.setState(c, 'chase');
      const free = !high && ctx.winding < TOKENS;
      if (free && gap > G.from[0] && gap < G.from[1] && now >= foe.chargeAt) { ctx.winding++; return windup(c, foe, F, 'charge'); }
      if (free && gap < F.close) { ctx.winding++; return windup(c, foe, F, F.order[foe.n++ % F.order.length]); }
      if (gap < F.close * 2.4 && !free) {
        const a = bearingTo(f[0], f[2], c.x, c.z) + foe.side * 0.7, r = me.radius + F.close * 2.2 + 2;
        return life.go(c, f[0] + Math.sin(a) * r, f[2] - Math.cos(a) * r, c.S.trot);
      }
      return life.go(c, f[0], f[2], c.S.run);
    }
    if (foe.phase === 'windup') {
      const M = foe.move === 'swipe' ? F : F[foe.move];
      // It turns to keep you in front of it until it is too far gone to turn, and does not step.
      if (foe.move !== 'slam' || foe.t < M.windup * M.commit) life.go(c, f[0], f[2], 0);
      else life.go(c, c.x + Math.sin(c.heading) * 3, c.z - Math.cos(c.heading) * 3, 0);
      c.speed = Math.min(c.speed, 0.6);
      c.anim = 'rear';
      if (foe.t < M.windup) return;
      c.anim = 'attack';
      c.animT = 0;
      life.setState(c, 'chase');
      if (foe.move === 'charge') {
        Object.assign(foe, { phase: 'rush', t: 0, dir: bearingTo(c.x, c.z, f[0], f[2]), struck: false });
        c.heading = foe.dir;
        return;
      }
      if (foe.move === 'slam') {
        const at = [c.x + Math.sin(c.heading) * L.ahead, c.y + 0.2, c.z - Math.cos(c.heading) * L.ahead];
        const lands = !high && Math.hypot(f[0] - at[0], f[2] - at[2]) - me.radius < L.radius;
        c.speed = 2;
        strike(c, foe, lands, { amount: L.hit, knock: L.knock, lift: L.lift, stagger: L.stagger, heavy: true, from: at });
        fx.ring(at, { from: 0.8, to: L.radius, life: 0.3, width: 1, colour: fx.HUES.white, power: 2 });
        fx.wave(at, { reach: L.radius * 2, life: 0.7, power: 1, kind: 'dust' });
        fx.debris(at, { n: 16, speed: 9, size: 0.16, kind: 'earth', up: 0.7, life: 6, radius: 1.5 });
        fx.particles('dust', 30, at, { spread: 13, up: 5, size: 1.2, vary: 0.8, life: 1.3, colour: fx.HUES.earth, alpha: 0.42, grow: 2, drag: 1.2, fall: 2.5, radius: 2 });
        fx.shake(lands ? 0.3 : 0.5);
        audio.play('thud', { strength: 1 });
        return spent(c, foe, F, L.recover);
      }
      const off = Math.abs(wrap(bearingTo(c.x, c.z, f[0], f[2]) - c.heading));
      c.speed = F.lunge;
      strike(c, foe, !high && gapTo(c) < F.reach && off < F.arc, { amount: F.hit, knock: F.knock, lift: F.knock * 0.3, stagger: F.stagger });
      return spent(c, foe, F, F.recover);
    }
    if (foe.phase === 'rush') {
      // The charge: a straight line. It cannot turn, and whoever is not in the line is not hit.
      c.heading = foe.dir;
      c.speed = G.speed;
      life.setState(c, 'charge');
      life.go(c, c.x + Math.sin(foe.dir) * 40, c.z - Math.cos(foe.dir) * 40, G.speed);
      if ((time.ticks & 3) === 0) fx.particles('dust', 2, [c.x, c.y + 0.3, c.z], { spread: 4, up: 1.4, size: 1, life: 0.8, colour: fx.HUES.dust, alpha: 0.32, grow: 1.8, drag: 1.6, fall: 0.3, flat: true });
      if (!foe.struck && !high && gap < G.reach) {
        strike(c, foe, true, { amount: G.hit, knock: G.knock, lift: G.lift, stagger: G.stagger, heavy: true });
        foe.t = Math.max(foe.t, G.time - 0.3);
      }
      if (foe.t >= G.time) {
        if (!foe.struck) strike(c, foe, false, {});
        foe.chargeAt = now + G.again;
        return spent(c, foe, F, G.recover);
      }
      return;
    }
    // Spent: it stands where the blow left it, heaving.
    life.setState(c, 'chase');
    life.go(c, c.x, c.z, 0);
    c.speed = Math.min(c.speed, foe.move === 'charge' ? Math.max(0, G.speed * (1 - foe.t * 1.6)) : 0.5);
    if (foe.t >= foe.rest) { Object.assign(foe, { phase: 'chase', t: 0 }); const cc = combat.of(c); if (cc) cc.open = 1; }
  }

  // ------------------------------------------------------------ the eagle
  // An eagle's height is its own here: the life sim climbs too slowly to fight in three dimensions.
  function rise(c, to, F, dt) {
    const floor = Math.max(life.land.height(c.x, c.z), 0) + 3;
    c.alt = Math.max(to, floor);
    c.y += clamp(c.alt - c.y, -F.sink * dt, F.climb * dt);
    if (c.y < floor) c.y = floor;
  }
  // Where the player will be when a stoop from `at` gets there, if they fly on as they are.
  function meet(at, F) {
    const m = player.middle();
    if (player.form !== 'bird') return m;
    const vel = V.scale(player.facing(), player.body().speed ?? 0);
    let aim = m;
    for (let i = 0; i < 2; i++) aim = V.mad(m, vel, Math.min(V.dist(aim, at) / F.stoop, F.time));
    return aim;
  }
  function eagle(c, foe, F, dt, ctx) {
    const { now } = ctx, m = player.middle(), me = player.combatant;
    const flat = Math.hypot(c.x - m[0], c.z - m[2]);
    if (foe.phase === 'chase') {
      // Round and over the player, waiting its turn.
      life.setState(c, 'calm');
      // (Over one on the ground it comes lower and closer: in reach of a bolt.)
      const low = player.clear() < HIGH, off = low ? F.offLow : F.off;
      const a = foe.side * now * 0.45 + foe.id * 2.1;
      life.go(c, m[0] + Math.cos(a) * off, m[2] + Math.sin(a) * off, c.S.run);
      rise(c, m[1] + (low ? F.aboveLow : F.above), F, dt);
      if (foe.t > F.again && flat < off * 1.8 && c.y > m[1] + 8 && ctx.stooping < 1) {
        ctx.stooping++;
        Object.assign(foe, { phase: 'windup', t: 0, move: 'stoop', lands: now + F.windup, went: now, struck: false });
        const at = [c.x, c.y, c.z];
        // It hangs and cries, and a light burns on it: this is the one that is coming.
        fx.ring(at, { from: F.ring, to: 0.5, life: F.windup, width: 0.5, colour: fx.HUES.blood, power: 4, lie: 'wheel', yaw: bearingTo(c.x, c.z, m[0], m[2]) });
        fx.light(at, { colour: fx.HUES.blood, power: 9, reach: 30, life: F.windup + 0.3, rise: F.windup * 0.6 });
        audio.at(F.voice, at, { size: 0.8, sp: 'eagle' }, 700);
        // Told with the time it will strike: the end of the warning and the way it has to come.
        bus.emit('windup', { c, foe, lands: foe.lands + Math.max(0, V.dist(at, m) - F.reach) / F.stoop, move: 'stoop' });
      }
      return;
    }
    if (foe.phase === 'windup') {
      life.go(c, m[0], m[2], 9);
      c.speed = Math.min(c.speed, 12);
      rise(c, Math.max(c.y, m[1] + 6), F, dt);
      if ((time.ticks % 6) === 0) fx.particles('spark', 2, [c.x, c.y, c.z], { spread: 2, up: 0.4, size: 0.16, life: 0.3, colour: fx.HUES.blood, glow: 3.4, drag: 2, fall: 0 });
      if (foe.t < F.windup) return;
      Object.assign(foe, { phase: 'stoop', t: 0, v: V.norm(V.sub(meet([c.x, c.y, c.z], F), [c.x, c.y, c.z])) });
      life.setState(c, 'stoop');
      c.anim = 'attack';
      c.animT = 0;
      return;
    }
    if (foe.phase === 'stoop') {
      // Down the line to where the player is going, bending only a little: a bird that flies
      // straight on is struck; a roll, or a hard turn made late, and it goes by.
      const at = [c.x, c.y, c.z], to = V.sub(m, at), far = V.len(to);
      foe.v = V.norm(V.lerp(foe.v, V.norm(V.sub(meet(at, F), at)), Math.min(1, F.bend * dt)));
      const lvl = Math.hypot(foe.v[0], foe.v[2]) || 1e-3;
      c.heading = Math.atan2(foe.v[0], -foe.v[2]);
      c.speed = F.stoop * lvl;
      life.go(c, c.x + (foe.v[0] / lvl) * 60, c.z + (foe.v[2] / lvl) * 60, c.speed);
      const floor = Math.max(life.land.height(c.x, c.z), 0) + 1.2;
      c.y = Math.max(c.y + foe.v[1] * F.stoop * dt, floor);
      c.alt = c.y;
      if ((time.ticks & 1) === 0) fx.particles('spark', 1, at, { spread: 1, up: 0, size: 0.14, life: 0.35, colour: fx.HUES.blood, glow: 3, drag: 2, fall: 0 });
      // Tried along the whole of the way it went since the life sim last moved it.
      const a = [c.px, c.py, c.pz], ab = V.sub(at, a), l2 = V.dot(ab, ab) || 1, t = clamp(V.dot(V.sub(m, a), ab) / l2);
      const near = V.dist(m, V.mad(a, ab, t)) - me.radius;
      if (near < F.reach) {
        // A body in the safe moment of its dodge (the bird's roll, a roll or a spring on the
        // ground) is not there to be struck: the blow is dealt, and the dodge turns it to nothing.
        strike(c, foe, true, { amount: F.hit, knock: F.knock, lift: 2, stagger: F.stagger, from: at });
        return away(c, foe, F);
      }
      if (foe.t > F.time || (foe.t > 0.3 && V.dot(to, foe.v) < 0 && far > 9)) { strike(c, foe, false, {}); return away(c, foe, F); }
      return;
    }
    // Gone past: slow, straight and low for a while. This is when to strike it. One that came
    // down at something on the ground is all but down itself, and labours up from just beyond:
    // in reach of hooves and bolts.
    const slow = foe.low ? F.awayLow : F.away;
    life.setState(c, 'calm');
    life.go(c, c.x + Math.sin(c.heading) * 80, c.z - Math.cos(c.heading) * 80, slow);
    c.speed = Math.min(c.speed, Math.max(slow, c.speed - (foe.low ? 420 : 60) * dt));
    rise(c, c.y + (foe.low ? 0 : 5 * dt), F, dt);
    if (foe.t >= foe.rest) { Object.assign(foe, { phase: 'chase', t: 0 }); const cc = combat.of(c); if (cc) cc.open = 1; }
  }
  function away(c, foe, F) {
    const cc = combat.of(c);
    const low = player.clear() < HIGH;
    Object.assign(foe, { phase: 'recover', t: 0, rest: low ? F.recoverLow : F.recover, low });
    if (cc) cc.open = F.open;
  }

  const MIND = { wolf, bear, eagle };

  function drive(dt) {
    if (!foes.size) { packMost = 0; return; }
    const f = player.feet(), me = player.combatant, pf = player.facing();
    const ctx = { f, me, high: player.clear() > HIGH, gap: 0, now: time.now, winding: 0, stooping: 0, face: Math.atan2(pf[0], -pf[2]), ring: /** @type {any[]} */ ([]) };
    for (const foe of foes.values()) {
      if (foe.sp === 'eagle') { if (foe.phase === 'windup' || foe.phase === 'stoop') ctx.stooping++; continue; }
      if (foe.phase === 'windup' || foe.phase === 'rush' || foe.phase === 'leap') ctx.winding++;
      if (foe.sp === 'wolf' && foe.phase !== 'flee') ctx.ring.push(foe);
    }
    ctx.ring.sort((a, b) => a.id - b.id);
    packMost = ctx.ring.length ? Math.max(packMost, ctx.ring.length) : 0;
    if (!reachable()) { for (const [id, foe] of foes) release(life.byId.get(id), foe); return; }
    // Whose turn it is among a pack: the one most behind the player, and not the one that has just been.
    if (ctx.ring.length > 1 && ctx.now >= turnAt && ctx.winding < TOKENS && !ctx.high && !ctx.ring.some((o) => o.phase === 'close')) {
      let best = null, most = -Infinity;
      for (const o of ctx.ring) {
        const c = life.byId.get(o.id);
        if (!c || o.phase !== 'chase' || combat.of(c)?.aloft() || combat.staggered(combat.of(c) ?? {})) continue;
        const gap = gapTo(c);
        if (gap > FOES.wolf.stand + 9) continue;
        const behind = Math.abs(wrap(bearingTo(f[0], f[2], c.x, c.z) - ctx.face));
        const score = behind + rng() * 1.2 - (ctx.now - o.went < 3.5 ? 2 : 0);
        if (score > most) { most = score; best = o; }
      }
      if (best) {
        const P = FOES.wolf.pounce;
        Object.assign(best, { phase: 'close', t: 0, move: rng() < P.chance ? 'pounce' : 'bite', went: ctx.now });
        turnAt = Infinity;
      }
    }
    for (const [id, foe] of foes) {
      const c = life.byId.get(id), F = FOES[foe.sp];
      if (!c || !c.alive || c.gone) { release(c, foe); if (foe.phase === 'windup' || foe.phase === 'close' || foe.phase === 'leap') turnAt = ctx.now + 0.4; continue; }
      const cc = combat.of(c);
      // Thrown through the air or reeling, it does nothing of its own.
      if (cc?.aloft() || (cc && combat.staggered(cc))) {
        if (foe.phase === 'windup' || foe.phase === 'close' || foe.phase === 'leap' || foe.phase === 'rush' || foe.phase === 'stoop') spent(c, foe, F, F.recover * 0.45, true);
        if (foe.sp !== 'eagle') { c.want = 0; c.speed = Math.min(c.speed, 1); }
        continue;
      }
      ctx.gap = gapTo(c);
      // A hunter in a fight does not mend (the living world mends its animals slowly).
      if (c.health > foe.least) c.health = foe.least; else foe.least = c.health;
      foe.t += dt;
      c.target = 0;
      MIND[foe.sp](c, foe, F, dt, ctx);
    }
    // A turn that nobody is taking is not held for ever.
    if (turnAt === Infinity && !ctx.ring.some((o) => o.phase === 'close' || o.phase === 'windup' || o.phase === 'leap')) turnAt = ctx.now + 0.3;
  }

  // How each is drawn while it fights: the wind-up read on the body, the leap off the ground, the reeling.
  combat.pose((o) => {
    const foe = foes.get(o.id);
    if (!foe) return;
    const c = life.byId.get(o.id), cc = c && combat.of(c);
    if (foe.alpha) o.coat = 1;
    if (cc && combat.staggered(cc) && !combat.flight(c)) { o.heading += Math.sin(time.now * 34 + o.id) * 0.2; o.pitch = (o.pitch || 0) + 0.12; return; }
    if (foe.phase === 'windup') {
      const M = foe.move === 'bite' || foe.move === 'swipe' || foe.move === 'stoop' ? FOES[foe.sp] : FOES[foe.sp][foe.move], k = clamp(foe.t / M.windup);
      o.size = (o.size ?? 1) * (1 + 0.1 * k);
      if (foe.sp === 'wolf') { o.pitch = (o.pitch || 0) + 0.3 * k; o.heading += Math.sin(time.now * 40) * 0.03 * k; }
      if (foe.sp === 'eagle') o.pitch = (o.pitch || 0) + 0.5 * k;
    } else if (foe.phase === 'leap') {
      const k = clamp(foe.t / 0.55);
      o.grounded = false;
      o.y = (o.y ?? 0) + Math.sin(k * Math.PI) * 1.7;
      o.pitch = 0.5 - k;
    } else if (foe.phase === 'stoop') o.pitch = Math.asin(clamp(foe.v[1], -1, 1));
  });

  return {
    drive,
    /** An animal sent for the player by the director: it comes from however far, whatever it is. @param {any} c */
    send(c) { sent.add(c.id); fled.delete(c.id); if (FOES[c.sp] && !foes.has(c.id) && reachable()) foes.set(c.id, make(c, c.sp)); },
    recall(id) { sent.delete(id); const foe = foes.get(id); if (foe) release(life.byId.get(id), foe); },
    has: (id) => foes.has(id),
    get: (id) => foes.get(id) ?? null,
    get size() { return foes.size; },
    /** Each foe as the HUD and the check read it: { id, sp, phase, move, t, lands, c (the animal), far }. */
    list() {
      const out = [];
      for (const [id, foe] of foes) { const c = life.byId.get(id); if (c) out.push({ ...foe, c, far: gapTo(c) }); }
      return out;
    },
    get raw() { return foes; },
    get packBroke() { return packBroke; },
    fledUntil: (id) => fled.get(id) ?? 0,
    quiet() { peaceUntil = Math.max(peaceUntil, time.now + PEACE); },
  };
}
