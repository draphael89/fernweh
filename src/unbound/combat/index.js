// Track 2, combat (docs/unbound.md): who fights, how they hit, and what the player sees of it.
//
// What stands here is the walking skeleton. One attack to each of the player's three bodies, on
// the left button. Wolves and bears that come for the player on the ground, each with a wind-up
// that can be read (it crouches or rears, a ring closes on the ground under it, it growls) and
// then a strike that takes health if the player is still in front of it. The player's health,
// and falling and rising again (the falling itself is services/player.js).
//
// Still to come from this track: stagger and poise worked out properly, eagles, packs that
// fight as packs, rival wizards (on the same body code and command interface as the player:
// src/hunt/ has one), whole sets of attacks to each body, the combat HUD.
import { forwardOf } from '../../sim/flight.js';
import { bearingTo, clamp, wrap, V } from '../../core/math.js';

// The player's one attack in each body. Damage is in health; the wolf of the living world has 60.
export const ATTACKS = {
  // A rake of the talons at whatever is ahead: the faster the bird, the harder.
  bird: { name: 'Talons', cool: 0.42, range: 15, half: 0.62, base: 24, perSpeed: 0.5, knock: 7, lift: 3, stagger: 0.35 },
  // The forehooves brought down just ahead: everything in a round of ground there.
  horse: { name: 'Hooves', cool: 0.6, ahead: 2.6, radius: 4.6, damage: 40, knock: 12, lift: 5, stagger: 0.6 },
  // A bolt along the way the eye looks, to the first thing it meets.
  wizard: { name: 'Bolt', cool: 0.34, range: 70, radius: 1.5, assist: 0.12, assistNear: 2.4, damage: 34, knock: 6, lift: 2, stagger: 0.3 },
};

// How each hunter comes for the player. Distances are the gap between the two bodies, m.
export const FOES = {
  wolf: { notice: 95, lose: 150, close: 2.4, windup: 0.7, recover: 0.95, lunge: 9, reach: 3.4, arc: 1.15, hit: 13, knock: 5, stagger: 0, poise: 0.25, voice: 'growl', ring: 3.2 },
  bear: { notice: 70, lose: 120, close: 3.2, windup: 1.0, recover: 1.45, lunge: 7, reach: 4.2, arc: 1.25, hit: 28, knock: 11, stagger: 0.3, poise: 0.5, voice: 'roar', ring: 4.6 },
};
const TOKENS = 2;            // no more than this many wind up at once: the rest hold off and circle
const HIGH = 4.5;            // a player this far off the ground is out of a hunter's reach, m
const PEACE = 5;             // seconds after rising again before anything comes for the player
const MEND = { after: 7, rate: 2.5 };   // health comes back slowly once nothing has hurt you a while

/** @param {any} S the shared services */
export function create(S) {
  const { keys, player, combat, fx, audio, hud, bus, time, life } = S;
  keys.bind('attack', { codes: ['Mouse0'], owner: 'combat', says: 'Attack' });

  // ------------------------------------------------------------ the player's attacks
  let ready = 0, swings = 0, last = null;
  const mine = { except: player.combatant, where: (c) => c.team !== 'player' };

  function strike(form) {
    const A = ATTACKS[form], me = player.combatant, b = player.body();
    let hits = [], hit = null;
    if (form === 'bird') {
      const dir = forwardOf(b.yaw, b.pitch), at = b.pos;
      hits = combat.cone(at, dir, A.range, A.half, mine).slice(0, 3);
      hit = { amount: A.base + A.perSpeed * b.speed, kind: 'melee', name: A.name };
      fx.particles('feather', 5, at, { spread: 5, up: 1, size: 0.26, life: 0.8, alpha: 0.8, drag: 1.4, fall: 1.4, cx: dir[0] * 14, cz: dir[2] * 14 });
      fx.ring(V.mad(at, dir, 5), { from: 0.6, to: 3.4, life: 0.2, width: 0.4, colour: fx.HUES.white, power: 1.1, lie: 'wheel', yaw: b.yaw });
      audio.swing();
    } else if (form === 'horse') {
      const f = player.facing(), feet = player.feet(), at = [feet[0] + f[0] * A.ahead, feet[1] + 0.6, feet[2] + f[2] * A.ahead];
      hits = combat.sphere(at, A.radius, mine);
      hit = { amount: A.damage, kind: 'melee', name: A.name };
      fx.particles('dust', 26, at, { spread: 9, up: 2.5, size: 1.1, life: 1.1, colour: fx.HUES.dust, alpha: 0.6, grow: 1.6, drag: 1.6, fall: 0.5, flat: true, radius: 1.5 });
      fx.ring([at[0], feet[1] + 0.15, at[2]], { from: 0.8, to: A.radius, life: 0.26, width: 0.5, colour: fx.HUES.gold, power: 1.3 });
      fx.shake(0.22, { tight: true });
      audio.play('thud', { strength: 0.6 });
    } else if (form === 'wizard') {
      const from = V.add(player.middle(), [0, 0.45, 0]), aim = player.aim(A.range * 2);
      // What was meant is whatever stands nearest the middle of the picture, within a little of
      // it: the hand is not at the eye, and a bolt along the eye's own line would pass over a
      // wolf at your feet. (This helps the bolt; it does not turn the eye.)
      let seen = null, least = 0;
      for (const { c } of combat.sphere(from, A.range, mine)) {
        const to = V.sub(combat.middle(c), aim.from), far = Math.max(V.len(to), 1e-3);
        // How far off the middle of the picture it is, less what it fills of it; nearer, more is forgiven.
        const off = Math.acos(clamp(V.dot(to, aim.dir) / far, -1, 1)) - Math.atan2(Math.max(c.radius, c.height * 0.5), far) - (A.assist + A.assistNear / far);
        if (off < least) { least = off; seen = c; }
      }
      const to = seen ? combat.middle(seen) : aim.at;
      const dir = V.norm(V.sub(to, from)), end = V.mad(from, dir, Math.min(A.range, V.dist(from, to) + 2));
      const first = combat.segment(from, end, A.radius, mine)[0];
      if (first) hits = [first];
      hit = { amount: A.damage, kind: 'spell', name: A.name };
      const stop = first ? first.at : end, n = Math.max(6, Math.round(V.dist(from, stop) / 1.6));
      for (let i = 0; i <= n; i++) {
        fx.particles('spark', 2, V.lerp(from, stop, i / n), { spread: 1.2, up: 0.3, size: 0.13, life: 0.22 + 0.12 * (i / n), colour: fx.HUES.arc, glow: 3.6, drag: 3, fall: 0 });
      }
      fx.light(from, { colour: fx.HUES.arc, power: 7, reach: 26, life: 0.16 });
      if (!first) fx.particles('spark', 12, stop, { spread: 5, up: 2, size: 0.1, life: 0.4, colour: fx.HUES.arc, glow: 3, drag: 2, fall: 6 });
      audio.cast();
    } else return null;
    const dealt = hits.map(({ c, at }) => ({ c, ...combat.damage(c, { ...hit, by: me, from: player.middle(), at, knock: A.knock, lift: A.lift, stagger: A.stagger }) }));
    swings++;
    last = { form, at: time.now, hits: dealt.length, dealt: dealt.reduce((sum, d) => sum + d.dealt, 0), killed: dealt.filter((d) => d.killed).length };
    bus.emit('attack', last);
    return last;
  }

  // ------------------------------------------------------------ what comes for the player
  /** @type {Map<number, { phase: 'chase' | 'windup' | 'recover', t: number, sp: 'wolf' | 'bear', side: number }>} */
  const foes = new Map();
  let peaceUntil = 0;
  bus.on('respawn', () => { peaceUntil = time.now + PEACE; foes.clear(); });

  const gapTo = (c) => {
    const f = player.feet(), me = player.combatant;
    return Math.hypot(f[0] - c.x, f[2] - c.z) - me.radius - Math.max(0.35, c.S.length * 0.36 * (c.size ?? 1));
  };
  const reachable = () => player.alive && player.form !== 'dolphin' && time.now >= peaceUntil;

  // Asked of each wolf and bear as it thinks: is it the player's foe just now?
  function minded(sp) {
    return (_life, c) => {
      const F = FOES[sp], had = foes.get(c.id), gap = gapTo(c);
      const wants = reachable() && c.alive && gap < (had ? F.lose : F.notice) && (had || player.clear() < HIGH * 3);
      if (!wants) { foes.delete(c.id); return false; }
      if (!had) foes.set(c.id, { phase: 'chase', t: 0, sp, side: c.id % 2 ? 1 : -1 });
      return true;
    };
  }
  combat.brain('wolf', minded('wolf'));
  combat.brain('bear', minded('bear'));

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
    const foe = foes.get(c.id) ?? { phase: 'chase', t: 0, sp: c.sp, side: c.id % 2 ? 1 : -1 };
    foes.set(c.id, foe);
    if ((hit.stagger ?? 0) >= F.poise && foe.phase !== 'recover') Object.assign(foe, { phase: 'recover', t: F.recover * 0.45 });
  });

  function drive(dt) {
    if (!foes.size) return;
    const f = player.feet(), me = player.combatant, high = player.clear() > HIGH;
    let winding = 0;
    for (const foe of foes.values()) if (foe.phase === 'windup') winding++;
    for (const [id, foe] of foes) {
      const c = life.byId.get(id), F = FOES[foe.sp];
      if (!c || !c.alive || c.gone || !reachable()) { foes.delete(id); continue; }
      // Thrown through the air or reeling, it does nothing of its own.
      if (combat.flight(c) || combat.staggered(combat.of(c) ?? {})) { if (foe.phase === 'windup') Object.assign(foe, { phase: 'recover', t: 0 }); continue; }
      const gap = gapTo(c);
      foe.t += dt;
      c.target = 0;
      if (foe.phase === 'chase') {
        life.setState(c, 'chase');
        if (gap < F.close && !high && winding < TOKENS) {
          Object.assign(foe, { phase: 'windup', t: 0 });
          winding++;
          // The warning: it gathers itself where it stands, a ring closes under it, and it says so.
          life.setState(c, foe.sp === 'bear' ? 'charge' : 'stalk');
          if (foe.sp === 'bear') { c.anim = 'rear'; c.animT = 0; }
          const under = [c.x, c.y + 0.15, c.z];
          fx.ring(under, { from: F.ring, to: 0.6, life: F.windup, width: 0.5, colour: fx.HUES.blood, power: 3.4 });
          fx.ring(under, { from: F.ring, to: F.ring * 1.04, life: F.windup, width: 0.22, colour: fx.HUES.ember, power: 2.2 });
          fx.light([c.x, c.y + 1.2, c.z], { colour: fx.HUES.blood, power: 5, reach: 16, life: F.windup, rise: F.windup * 0.8 });
          audio.at(F.voice, [c.x, c.y, c.z], { size: clamp(c.size ?? 1), sp: foe.sp }, 260);
          bus.emit('windup', { c, foe, lands: time.now + F.windup });
        } else if (gap < F.close * 2.4 && (high || winding >= TOKENS)) {
          // No room to strike: hold off and circle.
          const a = bearingTo(f[0], f[2], c.x, c.z) + foe.side * 0.7, r = me.radius + F.close * 2.2 + 2;
          life.go(c, f[0] + Math.sin(a) * r, f[2] - Math.cos(a) * r, c.S.trot);
        } else life.go(c, f[0], f[2], c.S.run);
      } else if (foe.phase === 'windup') {
        // It turns to keep you in front of it, and does not step.
        life.go(c, f[0], f[2], 0);
        c.speed = Math.min(c.speed, 0.6);
        if (foe.sp === 'bear') c.anim = 'rear';
        if (foe.t >= F.windup) {
          // The strike: a lunge along the way it faces, and it lands only on what is still there.
          const off = Math.abs(wrap(bearingTo(c.x, c.z, f[0], f[2]) - c.heading));
          c.anim = 'attack';
          c.animT = 0;
          c.speed = F.lunge;
          life.setState(c, 'chase');
          const lands = !high && gapTo(c) < F.reach && off < F.arc;
          if (lands) combat.damage(me, { amount: F.hit, by: combat.of(c), kind: 'bite', name: foe.sp, from: [c.x, c.y + 0.6, c.z], knock: F.knock, lift: F.knock * 0.3, stagger: F.stagger, heavy: foe.sp === 'bear' });
          else audio.swing();
          bus.emit('strike', { c, foe, lands });
          Object.assign(foe, { phase: 'recover', t: 0 });
        }
      } else {
        // Spent: it gives ground a moment, and that is when to hit it.
        life.setState(c, 'chase');
        const a = bearingTo(f[0], f[2], c.x, c.z);
        life.go(c, c.x + Math.sin(a) * 4, c.z - Math.cos(a) * 4, foe.t < 0.25 ? 0 : c.S.walk);
        if (foe.t >= F.recover) Object.assign(foe, { phase: 'chase', t: 0 });
      }
    }
  }

  // ------------------------------------------------------------ what is shown
  const bars = hud.panel('health', 'top-left');
  const health = hud.bar(bars, { label: 'Wizard' });
  const foeBar = hud.bar(hud.panel('foe', 'top'), { label: '', foe: true });
  foeBar.el.hidden = true;
  const fall = hud.panel('fallen', 'centre');
  let watched = null, watchedAt = -99;
  bus.on('hit', ({ target, hit }) => {
    if (hit.by !== player.combatant || target === player.combatant) return;
    watched = target;
    watchedAt = time.now;
  });
  const NAMES = { bird: 'On the wing', horse: 'On hooves', wizard: 'On foot', dolphin: 'In the sea' };

  return {
    name: 'combat',
    input(cmd, dt) {
      ready -= dt;
      if (keys.tapped('attack') && ready <= 0 && player.alive && !player.staggered && ATTACKS[player.form]) {
        ready = ATTACKS[player.form].cool;
        strike(player.form);
      }
      return cmd;
    },
    step(dt) {
      drive(dt);
      if (player.alive && player.sinceHurt > MEND.after) player.heal(MEND.rate * dt);
    },
    // The eye is never locked to anything. On the ground it is told of the foe that is about to
    // strike, and leans a little that way if it is near (src/sim/camera.js follow(), `focus`).
    aim(opts) {
      if (opts.focus || player.form === 'bird' || player.form === 'dolphin') return;
      let best = null, least = 14;
      for (const [id, foe] of foes) {
        const c = life.byId.get(id);
        if (!c || !c.alive) continue;
        const gap = gapTo(c) - (foe.phase === 'windup' ? 6 : 0);
        if (gap < least) { least = gap; best = c; }
      }
      if (best) opts.focus = { x: best.x, y: best.y, z: best.z };
    },
    after() {
      health.set(player.hp / player.maxHp, `${NAMES[player.form] ?? ''}  ${Math.ceil(player.hp)}`);
      const show = watched && time.now - watchedAt < 4 && (watched.alive || time.now - watchedAt < 0.8);
      foeBar.el.hidden = !show;
      if (show) foeBar.set(watched.hp / watched.maxHp, watched.name);
      const down = player.fallen !== null;
      if (down !== !!fall.firstChild) fall.innerHTML = down ? '<div class="ub-fallen">You fall</div>' : '';
    },
    check: {
      ATTACKS, FOES,
      get foes() { return [...foes].map(([id, f]) => ({ id, ...f })); },
      get swings() { return swings; },
      get last() { return last; },
    },
  };
}
