// What each of the three bodies does in a fight: every attack, and what carries between them.
//
// A kit is made for one who fights, an `actor`: the player, or a wizard who is not the player.
// It is the same code for both, and it is handed the same thing each tick: the hands (which of
// attack, heavy and special were pressed this tick and which are held) and the command the body
// is about to be given. It never moves a body itself; where a move needs the body to do
// something (a charge runs flat out), it changes the command.
//
//   bird    attack  Talons: a rake of what is ahead; farther off, a stoop of the talons at the nearest
//           heavy   in level flight the Gale; in a dive the Dive-bomb is armed and goes off at the ground
//           special Feather storm
//   horse   attack  Hooves, the third of three a rearing slam
//           heavy   Charge       special Rear kick       and at a gallop it rides down what it meets
//   wizard  attack  Bolt, every third a lance; held, the Arc orb
//           heavy   Shock nova; in the air the Meteor slam
//           special (held) Ward
import { clamp, lerp, wrap, V } from '../../core/math.js';
import { ATTACKS, FLOW } from './tune.js';

const BUFFER = 0.22;      // a press this long before a move is ready is not lost
// The lightning from an orb, a nova or a slam to each thing it struck (fx.arc): kept under the
// power at which every one of them would thunder and flash the whole picture.
const ARC = 0.4;

/**
 * @param {any} S the shared services
 * @param {any} bolts createBolts()
 * @param {any} actor who fights: { c, player, power, hue, who, form, feet(), middle(), facing(), nose(),
 *   aim(far), clear(), grounded(), speed(), push(), sinceShift(), shifts(), staggered(), alive() }
 */
export function createKit(S, bolts, actor) {
  const { combat, fx, audio, bus, time, terrain } = S;
  const T = ATTACKS, W = T.wizard.ward;
  const st = {
    ready: { attack: 0, heavy: 0, special: 0 },
    /** @type {Record<string, number>} */
    wanted: {},
    combo: { form: '', n: 0, at: -9 },
    chain: { n: 0, at: -9 },
    held: 0,
    /** @type {{ t: number, lit: any } | null} */
    charge: null,
    ward: { on: false, since: -9, energy: W.most, rest: 0, struck: -9 },
    /** @type {{ until: number } | null} */
    bomb: null,
    /** @type {{ until: number, met: Map<any, number>, began: number } | null} */
    rush: null,
    slam: false,
    rebound: 0,
    air: { top: 0, up: false },
    /** @type {Map<any, number>} */
    ridden: new Map(),
    shiftSpent: -1,
    formWas: '',
    swings: 0,
    /** @type {any} */
    last: null,
  };
  const hue = () => actor.hue ?? fx.HUES.arc;
  // What a rival throws is slower and seeks less than what the player throws: it can be stepped out of.
  const swift = () => actor.swift ?? 1, homes = () => actor.homes ?? 1;
  const told = (move, phase, more = {}) => bus.emit('combat:move', { actor, form: actor.form, move, phase, ...more });

  // ------------------------------------------------------------ what every move shares
  // A swing begun: how much harder this one is for the run of hits it is part of and for a body
  // just changed, and the tally the check and the HUD read.
  function begin(move, counted = true) {
    const now = time.now;
    if (now - st.chain.at > FLOW.chain.window) st.chain.n = 0;
    let m = (actor.power ?? 1) * (1 + Math.min(FLOW.chain.most, FLOW.chain.per * st.chain.n));
    const shifted = actor.sinceShift() < FLOW.shift.window && st.shiftSpent !== actor.shifts();
    if (shifted) {
      m *= FLOW.shift.bonus;
      st.shiftSpent = actor.shifts();
      const at = actor.middle();
      fx.ring(at, { from: 0.5, to: 6, life: 0.28, width: 0.6, colour: fx.HUES.gold, power: 2.6 });
      fx.particles('spark', 18, at, { spread: 8, up: 3, size: 0.12, life: 0.45, colour: fx.HUES.gold, glow: 3.2, drag: 2, fall: 3 });
    }
    const rec = { form: actor.form, move, at: now, hits: 0, dealt: 0, killed: 0, m, shifted };
    if (counted) {
      st.swings++;
      st.last = rec;
      if (actor.player) bus.emit('attack', rec);
    }
    told(move, 'swing', { shifted });
    return rec;
  }
  function tally(rec, res) {
    if (!res || res.blocked) return;
    rec.hits++;
    rec.dealt += res.dealt;
    if (res.killed) rec.killed++;
    if (res.dealt > 0) { st.chain.n++; st.chain.at = time.now; }
  }
  const land = (rec, c, hit) => { const res = combat.damage(c, { ...hit, amount: hit.amount * rec.m, by: actor.c }); tally(rec, res); return res; };
  // Which of a body's three it is at: the third in a row is the heavy one. A whiff breaks the row.
  function stage(A, form) {
    const C = st.combo;
    if (C.form !== form || time.now - C.at > A.gap) C.n = 0;
    C.form = form;
    return C.n % A.combo.length;
  }
  const advance = (rec) => { if (rec.hits > 0) { st.combo.n++; st.combo.at = time.now; } else st.combo.n = 0; };
  // A burst that is this actor's doing: the blast service deals it, so that trees fall and the grass runs with it.
  function burst(rec, at, { radius, damage, fling, lift, kind = 'melee', heavy = false, scorch = false, fell = true }) {
    const done = S.blast({ at, radius, damage: damage * rec.m, fling, lift, by: actor.c, kind, crater: null, fell, scorch, fire: false, shock: true, startle: true, fx: false, sound: true, heavy });
    for (const h of done.hits) tally(rec, { dealt: h.dealt, killed: h.killed, blocked: false });
    return done;
  }
  const ground = (x, z) => Math.max(terrain.height(x, z), 0);

  // ------------------------------------------------------------ the bird
  function rake() {
    const A = T.bird, n = actor.nose(), s = stage(A, 'bird'), rec = begin(A.name);
    let found = combat.cone(n.pos, n.dir, A.near, A.half, actor.who).slice(0, 3), share = 1;
    if (!found.length) {
      // Nothing at arm's length: the talons go for the one nearest the line of flight, below and ahead.
      // (Or dead ahead and farther off: another bird in the sky.)
      const down = V.norm([n.dir[0], n.dir[1] - A.drop, n.dir[2]]);
      let best = null, least = Infinity;
      for (const [axis, half] of [[down, A.wide], [n.dir, A.half]]) {
        for (const f of combat.cone(n.pos, axis, A.range, half, actor.who)) {
          const to = V.norm(V.sub(combat.middle(f.c), n.pos)), score = Math.acos(clamp(V.dot(to, axis), -1, 1)) + (f.d / A.range) * 0.6;
          if (score < least) { least = score; best = f; }
        }
      }
      if (best) { found = [best]; share = A.far; }
    }
    const third = s === A.combo.length - 1;
    const amount = Math.min(A.most, A.base + A.perSpeed * n.speed) * A.combo[s] * share;
    for (const f of found) {
      const at = combat.middle(f.c);
      land(rec, f.c, { amount, kind: 'melee', name: A.name, from: n.pos, at, knock: third ? A.third.knock : A.knock, lift: third ? A.third.lift : A.lift, stagger: third ? A.third.stagger : A.stagger });
      // The stroke itself, seen: three bright cuts across the mark, and the way the talons came.
      const yaw = Math.atan2(n.dir[0], -n.dir[2]);
      for (let i = -1; i <= 1; i++) fx.ring(V.add(at, [0, i * 0.45, 0]), { from: 0.4, to: third ? 4.4 : 3, life: 0.2 + 0.03 * i, width: 0.22, colour: fx.HUES.white, power: 2.2, lie: 'wheel', yaw: yaw + 0.5 });
      if (share < 1) {
        const far = V.dist(n.pos, at), steps = Math.max(4, Math.round(far / 3));
        for (let i = 1; i <= steps; i++) fx.particles(i % 3 ? 'spark' : 'feather', 1, V.lerp(n.pos, at, i / steps), { spread: 1.5, up: 0.3, size: i % 3 ? 0.1 : 0.22, life: 0.3 + 0.2 * (i / steps), colour: fx.HUES.white, glow: 2.4, drag: 2.5, fall: 0.4 });
        // A little of the stoop is the bird's own: it is carried toward the mark.
        if (actor.clear() > 14) { const to = V.norm(V.sub(at, n.pos)); actor.push(to[0] * 12, to[1] * 9, to[2] * 12); }
      }
    }
    fx.particles('feather', third ? 9 : 5, n.pos, { spread: 5, up: 1, size: 0.26, life: 0.8, alpha: 0.8, drag: 1.4, fall: 1.4, cx: n.dir[0] * 14, cz: n.dir[2] * 14 });
    fx.ring(V.mad(n.pos, n.dir, 5), { from: 0.6, to: third ? 5 : 3.4, life: 0.2, width: 0.4, colour: third ? fx.HUES.gold : fx.HUES.white, power: third ? 1.8 : 1.1, lie: 'wheel', yaw: Math.atan2(n.dir[0], -n.dir[2]) });
    audio.swing();
    advance(rec);
    return rec;
  }

  function gale() {
    const G = T.bird.gale, n = actor.nose(), rec = begin(G.name);
    const down = V.norm([n.dir[0], n.dir[1] - G.drop, n.dir[2]]);
    for (const f of combat.cone(n.pos, down, G.range, G.half, actor.who)) {
      land(rec, f.c, { amount: G.damage, kind: 'melee', name: G.name, from: n.pos, knock: G.knock, lift: G.lift, stagger: G.stagger });
    }
    const turned = bolts.deflect(n.pos, down, G.range, G.half, actor.c);
    // Where the wind meets the ground, and what it does there.
    const reach = Math.min(G.range * 0.6, Math.max(actor.clear(), 2) / Math.max(-down[1], 0.25));
    const p = V.mad(n.pos, down, reach), at = [p[0], ground(p[0], p[2]) + 0.3, p[2]];
    fx.wave(at, { reach: 22, life: 0.7, power: 1, kind: 'dust' });
    fx.vortex(V.lerp(n.pos, at, 0.5), { radius: 5, height: reach, life: 0.5, power: 0.8, kind: 'wind' });
    fx.ring(at, { from: 1.5, to: 20, life: 0.55, width: 1.4, colour: fx.HUES.white, power: 1.3, soft: 1 });
    fx.particles('dust', 30, at, { spread: 17, up: 2.2, size: 1.3, vary: 0.8, life: 1.2, colour: fx.HUES.dust, alpha: 0.32, grow: 2.2, drag: 1.3, fall: 0.3, flat: true, radius: 3, cx: n.dir[0] * 9, cz: n.dir[2] * 9 });
    fx.particles('leaf', 16, at, { spread: 13, up: 5, size: 0.22, life: 1.5, drag: 1, fall: 2.5, radius: 3 });
    fx.particles('feather', 8, n.pos, { spread: 6, up: 2, size: 0.3, life: 0.9, alpha: 0.8, drag: 1.4, fall: 1.2 });
    fx.shake(0.2, { tight: true });
    audio.swing();
    audio.play('thud', { strength: 0.35 });
    if (turned) audio.play('parry', { perfect: true });
    return rec;
  }

  function bomb(why) {
    const B = T.bird.bomb, n = actor.nose(), rec = begin(B.name);
    st.bomb = null;
    const p = why?.c ? combat.middle(why.c) : V.mad(n.pos, n.dir, 5);
    const at = [p[0], why?.c ? p[1] : ground(p[0], p[2]) + 0.4, p[2]];
    const done = burst(rec, at, { radius: B.radius, damage: Math.min(B.most, B.base + B.perSpeed * n.speed), fling: B.fling, lift: B.lift, heavy: true });
    fx.wave(at, { reach: B.radius * 2.2, life: 0.9, power: 1.4, kind: 'dust' });
    fx.debris(at, { n: 26, speed: 15, size: 0.2, kind: 'earth', up: 0.75, life: 7, radius: 2 });
    fx.column(at, { radius: 5, height: 20, life: 2.4, kind: 'dust', rise: 9 });
    fx.ring(at, { from: 1, to: B.radius * 1.5, life: 0.5, width: 1.6, colour: fx.HUES.white, power: 2.6 });
    fx.ring(at, { from: 0.5, to: B.radius, life: 0.8, width: 2.6, colour: fx.HUES.gold, power: 1.5, soft: 1 });
    fx.particles('dust', 44, at, { spread: 22, up: 9, size: 1.5, vary: 0.8, life: 1.7, colour: fx.HUES.earth, alpha: 0.5, grow: 2.2, drag: 0.9, fall: 5, radius: B.radius * 0.3 });
    fx.particles('dust', 28, at, { spread: 26, up: 1.5, size: 1.9, vary: 0.7, life: 1.5, colour: fx.HUES.dust, alpha: 0.3, grow: 2.4, drag: 1.1, fall: 0.2, radius: B.radius * 0.4, flat: true });
    fx.particles('feather', 14, n.pos, { spread: 9, up: 4, size: 0.3, life: 1.2, alpha: 0.85, drag: 1.2, fall: 1.4 });
    fx.light(V.add(at, [0, 2, 0]), { colour: fx.HUES.gold, power: 26, reach: B.radius * 3, life: 0.5 });
    fx.shockwave(at, { reach: B.radius * 3, life: 0.6, strength: 0.9 });
    // The bird is thrown back up off what it struck: a shove a tick for a few ticks, up and on.
    st.rebound = B.bounce.ticks;
    told(B.name, 'lands', { at, hits: done.hits.length });
    return rec;
  }

  function volley() {
    const Y = T.bird.volley, n = actor.nose(), rec = begin(Y.name);
    const down = V.norm([n.dir[0], n.dir[1] - Y.drop, n.dir[2]]);
    const marks = combat.cone(n.pos, down, Y.range, Y.half, actor.who).filter((f) => combat.hostile(f.c, actor.c)).slice(0, Y.darts);
    const right = V.norm(V.cross(n.dir, [0, 1, 0]));
    for (let i = 0; i < Y.darts; i++) {
      const mark = marks.length ? marks[i % marks.length].c : null, k = i - (Y.darts - 1) / 2;
      bolts.spawn({
        by: actor.c, who: actor.who, kind: 'dart', from: V.add(V.mad(n.pos, right, k * 0.7), [0, -0.3, 0]),
        dir: V.norm([down[0] + right[0] * k * 0.09, down[1] + 0.12 - Math.abs(k) * 0.03, down[2] + right[2] * k * 0.09]),
        speed: (Y.speed + n.speed * 0.5) * swift(), life: (Y.range * 1.4) / (Y.speed * swift()), radius: Y.radius, homing: mark ? { c: mark, turn: Y.turn * homes() } : null,
        hue: fx.HUES.white, size: 0.8, light: i === 0 ? 3 : 0,
        hit: { amount: Y.damage * rec.m, kind: 'melee', name: Y.name, knock: Y.knock, stagger: Y.stagger },
        onHit: (res) => tally(rec, res),
      });
    }
    fx.particles('feather', 16, n.pos, { spread: 8, up: 2, size: 0.28, life: 1, alpha: 0.85, drag: 1.3, fall: 1.3, cx: n.dir[0] * 20, cz: n.dir[2] * 20 });
    fx.ring(V.mad(n.pos, n.dir, 3), { from: 0.5, to: 5, life: 0.25, width: 0.5, colour: fx.HUES.white, power: 1.6, lie: 'wheel', yaw: Math.atan2(n.dir[0], -n.dir[2]) });
    audio.swing();
    audio.cast();
    return rec;
  }

  // ------------------------------------------------------------ the horse
  const before = (d) => { const f = actor.facing(), p = actor.feet(); return [p[0] + f[0] * d, p[1] + 0.6, p[2] + f[2] * d]; };

  function hooves() {
    const A = T.horse, s = stage(A, 'horse'), third = s === A.combo.length - 1, rec = begin(third ? 'Rearing slam' : A.name);
    const at = before(A.ahead), feet = actor.feet(), r = third ? A.third.radius : A.radius;
    let first = true;
    for (const f of combat.sphere(at, r, actor.who)) {
      land(rec, f.c, { amount: A.damage * A.combo[s], kind: 'melee', name: A.name, from: actor.middle(), knock: third ? A.third.knock : A.knock, lift: third ? A.third.lift : A.lift, stagger: third ? A.third.stagger : A.stagger, heavy: third && first });
      first = false;
    }
    const low = [at[0], feet[1] + 0.15, at[2]];
    fx.particles('dust', third ? 26 : 10, at, { spread: third ? 14 : 9, up: third ? 4 : 2, size: 0.8, life: 0.9, colour: fx.HUES.dust, alpha: 0.32, grow: 1.4, drag: 1.6, fall: 0.5, flat: true, radius: 1.5 });
    fx.ring(low, { from: 0.8, to: r, life: 0.26, width: 0.5, colour: fx.HUES.gold, power: third ? 2.2 : 1.3 });
    if (third) {
      fx.ring(low, { from: 0.5, to: r * 1.5, life: 0.5, width: 1.4, colour: fx.HUES.white, power: 1.6, soft: 1 });
      fx.wave(low, { reach: r * 2, life: 0.6, power: 1, kind: 'dust' });
      fx.debris(low, { n: 14, speed: 9, size: 0.13, kind: 'earth', up: 0.65, life: 5, radius: 2.5 });
      fx.shockwave(low, { reach: 30, life: 0.45, strength: 0.5 });
    }
    fx.shake(third ? 0.5 : 0.22, { tight: !third });
    audio.play('thud', { strength: third ? 1 : 0.6 });
    advance(rec);
    return rec;
  }

  function charge() {
    const C = T.horse.charge, rec = begin(C.name);
    st.rush = { until: time.now + C.time, met: new Map(), began: time.now };
    const at = actor.middle();
    fx.ring(actor.feet(), { from: 1, to: 9, life: 0.4, width: 0.9, colour: fx.HUES.gold, power: 2 });
    fx.particles('dust', 14, at, { spread: 10, up: 2, size: 0.9, life: 0.9, colour: fx.HUES.dust, alpha: 0.32, grow: 1.5, drag: 1.5, fall: 0.4, flat: true, radius: 1.5 });
    fx.light(at, { colour: fx.HUES.gold, power: 8, reach: 24, life: 0.4 });
    audio.play('thud', { strength: 0.8 });
    audio.charge();
    return rec;
  }

  // Each tick of a charge, and of any gallop: what is met is ridden down.
  function ride(dt, R, met, rec) {
    const speed = actor.speed(), at = before(R.ahead), now = time.now, f = actor.facing();
    for (const { c } of combat.sphere(at, R.radius, actor.who)) {
      if ((met.get(c.id) ?? -9) > now - R.again) continue;
      met.set(c.id, now);
      // Thrown aside, to whichever side of the horse it stood.
      const side = (c.x - at[0]) * f[2] - (c.z - at[2]) * f[0] > 0 ? 1 : -1;
      const from = [c.x - f[0] * 2 - f[2] * side * 2.5, at[1], c.z - f[2] * 2 + f[0] * side * 2.5];
      land(rec, c, { amount: Math.min(R.most, R.base + R.perSpeed * speed), kind: 'melee', name: rec.move, from, knock: R.knock, lift: R.lift, stagger: R.stagger });
      fx.shake(0.3, { tight: true });
      audio.play('thud', { strength: 0.7 });
    }
    if (speed > 6 && (time.ticks & 3) === 0) {
      const p = actor.feet();
      fx.particles('dust', st.rush ? 2 : 1, [p[0], p[1] + 0.2, p[2]], { spread: 3, up: 1.2, size: st.rush ? 0.8 : 0.6, life: 0.7, colour: fx.HUES.dust, alpha: 0.28, grow: 1.4, drag: 1.8, fall: 0.3, flat: true });
      if (st.rush && (time.ticks & 15) === 0) fx.ring([p[0], p[1] + 0.15, p[2]], { from: 0.6, to: 3.2, life: 0.3, width: 0.4, colour: fx.HUES.gold, power: 1.2 });
    }
  }
  const SILENT = { form: 'horse', move: 'Trample', at: 0, hits: 0, dealt: 0, killed: 0, m: 1 };

  function kick() {
    const K = T.horse.kick, rec = begin(K.name), at = before(-K.behind), feet = actor.feet();
    let first = true;
    for (const f of combat.sphere(at, K.radius, actor.who)) {
      land(rec, f.c, { amount: K.damage, kind: 'melee', name: K.name, from: actor.middle(), knock: K.knock, lift: K.lift, stagger: K.stagger, heavy: first });
      first = false;
    }
    const low = [at[0], feet[1] + 0.15, at[2]], f = actor.facing();
    fx.ring(low, { from: 0.6, to: K.radius, life: 0.22, width: 0.6, colour: fx.HUES.gold, power: 1.8 });
    fx.particles('dust', 14, at, { spread: 9, up: 3, size: 0.8, life: 0.9, colour: fx.HUES.dust, alpha: 0.32, grow: 1.4, drag: 1.5, fall: 0.5, radius: 1.2, cx: -f[0] * 10, cz: -f[2] * 10 });
    fx.shake(0.3, { tight: true });
    audio.swing();
    audio.play('thud', { strength: 0.75 });
    return rec;
  }

  // ------------------------------------------------------------ the wizard
  const hand = () => V.add(actor.middle(), [0, 0.45, 0]);
  // What was meant is whatever stands nearest the middle of the picture, within a little of it:
  // the hand is not at the eye, and a bolt along the eye's own line would pass over a wolf at
  // your feet. (This helps the bolt; it does not turn the eye.)
  function meant(from, aim, range) {
    const A = T.wizard;
    let seen = null, least = 0;
    for (const { c } of combat.sphere(from, range, actor.who)) {
      const to = V.sub(combat.middle(c), aim.from), far = Math.max(V.len(to), 1e-3);
      const off = Math.acos(clamp(V.dot(to, aim.dir) / far, -1, 1)) - Math.atan2(Math.max(c.radius, c.height * 0.5), far) - (A.assist + A.assistNear / far);
      if (off < least) { least = off; seen = c; }
    }
    if (seen) return seen;
    // Nothing on the line: what is in the sky over it is found too. Nobody should have to tilt
    // the eye at an eagle to throw at it.
    const yaw = Math.atan2(aim.dir[0], -aim.dir[2]);
    for (const { c } of combat.sphere(from, range, actor.who)) {
      const m = combat.middle(c);
      if (m[1] - from[1] < 4) continue;
      const off = Math.abs(wrap(Math.atan2(m[0] - from[0], -(m[2] - from[2])) - yaw)) - A.assistSky;
      if (off < least) { least = off; seen = c; }
    }
    return seen;
  }

  // Where on a thing a bolt is sent: its middle, or higher on it when a swell of the ground
  // stands between the hand and its middle. What can be seen of it is what is thrown at: a bear
  // in plain view down a slope is not missed because the turf hides its belly.
  function mark(from, c) {
    const over = (to) => { let least = Infinity; for (let i = 1; i <= 8; i++) { const p = V.lerp(from, to, i / 9); least = Math.min(least, p[1] - ground(p[0], p[2])); } return least; };
    const m = combat.middle(c);
    if (over(m) > 0.5) return m;
    const top = [m[0], m[1] + c.height * 0.42, m[2]];
    return over(top) > over(m) ? top : m;
  }

  function bolt() {
    const A = T.wizard, s = stage(A, 'wizard'), third = s === A.combo.length - 1, rec = begin(third ? 'Lance' : A.name);
    const from = hand(), aim = actor.aim(A.range * 2), seen = meant(from, aim, A.range);
    const to = seen ? mark(from, seen) : aim.at, dir = V.norm(V.sub(to, from));
    bolts.spawn({
      by: actor.c, who: actor.who, from, dir, speed: A.speed * swift(), life: A.range / (A.speed * swift()), radius: A.radius,
      homing: seen ? { c: seen, turn: A.turn * homes() } : null, pierce: third, hue: third ? fx.HUES.white : hue(), size: third ? 1.6 : 1, light: third ? 9 : 6,
      hit: { amount: A.damage * A.combo[s] * rec.m, kind: 'spell', name: A.name, knock: third ? A.third.knock : A.knock, lift: A.lift, stagger: third ? A.third.stagger : A.stagger },
      onHit: (res) => tally(rec, res),
      onEnd: (at, why) => { if (why !== 'hit') fx.particles('spark', 10, at, { spread: 5, up: 2, size: 0.1, life: 0.4, colour: hue(), glow: 3, drag: 2, fall: 6 }); },
    });
    fx.light(from, { colour: hue(), power: 7, reach: 26, life: 0.16 });
    fx.ring(V.mad(from, dir, 0.8), { from: 0.2, to: third ? 2.6 : 1.5, life: 0.16, width: 0.3, colour: hue(), power: 2.4, lie: 'wheel', yaw: Math.atan2(dir[0], -dir[2]) });
    audio.cast({ heavy: third });
    // The row goes on whether or not this one lands: it is counted when it is thrown.
    st.combo.n++;
    st.combo.at = time.now;
    return rec;
  }

  function gather(dt) {
    const O = T.wizard.orb, c = st.charge;
    if (!c) return;
    c.t += dt;
    const k = clamp(c.t / (O.full - O.hold)), from = hand();
    if (!c.lit) { c.lit = fx.light(from, { colour: hue(), power: 2, reach: 14 }); audio.charge(); told(O.name, 'gathers'); }
    c.lit.at = from;
    c.lit.power = 3 + 16 * k;
    if ((time.ticks & 1) === 0) fx.particles('spark', 1 + Math.round(2 * k), from, { spread: -3 - 5 * k, up: 0, size: 0.1 + 0.08 * k, life: 0.28, colour: hue(), glow: 3.6, drag: 0.5, fall: 0, radius: 1.4 + k });
    if ((time.ticks % 14) === 0) fx.ring(from, { from: 1.6 + k, to: 0.2, life: 0.22, width: 0.18, colour: hue(), power: 1.4 + 2 * k, lie: 'wheel', yaw: time.now * 3 });
    if (k >= 1 && !c.full) { c.full = true; fx.ring(from, { from: 0.2, to: 2.4, life: 0.25, width: 0.3, colour: fx.HUES.white, power: 3, lie: 'wheel' }); audio.play('parry', { perfect: true }); }
  }

  function orb() {
    const O = T.wizard.orb, c = st.charge;
    if (!c) return null;
    st.charge = null;
    c.lit?.end();
    const k = clamp(c.t / (O.full - O.hold)), rec = begin(O.name);
    const from = hand(), aim = actor.aim(T.wizard.range * 2), seen = meant(from, aim, T.wizard.range);
    const to = seen ? combat.middle(seen) : aim.at, dir = V.norm(V.sub(to, from));
    const go = (at) => {
      const r = lerp(O.radius[0], O.radius[1], k);
      const done = burst(rec, at, { radius: r, damage: lerp(O.damage[0], O.damage[1], k), fling: O.fling, lift: O.lift, kind: 'spell', heavy: k > 0.9, scorch: true, fell: k > 0.5 });
      fx.ring(at, { from: 0.5, to: r * 1.6, life: 0.45, width: 1.2, colour: fx.HUES.white, power: 3 });
      fx.ring(at, { from: 0.3, to: r, life: 0.7, width: 2.2, colour: hue(), power: 2, soft: 1 });
      fx.particles('spark', 70 + 60 * k, at, { spread: 18 + 10 * k, up: 10, size: 0.15, life: 1, colour: hue(), glow: 3.6, drag: 1, fall: 9, radius: r * 0.2 });
      fx.particles('flame', 26 + 20 * k, at, { spread: 7, up: 5, size: 2 + 1.5 * k, life: 0.5, colour: hue(), alpha: 0.85, glow: 3.4, drag: 2, fall: -1, grow: 3, radius: r * 0.25 });
      fx.particles('dust', 22, at, { spread: 15, up: 5, size: 1.2, vary: 0.8, life: 1.4, colour: fx.HUES.earth, alpha: 0.42, grow: 2, drag: 1, fall: 4, radius: r * 0.3 });
      fx.light(V.add(at, [0, 1.5, 0]), { colour: hue(), power: 30 + 30 * k, reach: r * 5, life: 0.7 });
      fx.shockwave(at, { reach: r * 3.5, life: 0.55, strength: 0.5 + 0.5 * k });
      fx.debris(at, { n: 10 + 14 * k, speed: 12, size: 0.18, kind: 'earth', up: 0.7, life: 6 });
      for (const h of done.hits.slice(0, 4)) fx.arc(at, combat.middle(h.c), { power: ARC, life: 0.2, branches: 1 });
      told(O.name, 'lands', { at, hits: done.hits.length, k });
    };
    bolts.spawn({
      by: actor.c, who: actor.who, kind: 'orb', from, dir, speed: O.speed * Math.sqrt(swift()), life: T.wizard.range / (O.speed * Math.sqrt(swift())), radius: 1.3,
      homing: seen ? { c: seen, turn: 1.2 * homes() } : null, hue: hue(), size: 1.6 + 1.2 * k, light: 10 + 10 * k,
      onHit: (_res, _c, at) => go(at), onEnd: (at, why) => { if (why !== 'hit') go(at); },
    });
    fx.ring(V.mad(from, dir, 0.8), { from: 0.3, to: 3, life: 0.2, width: 0.4, colour: hue(), power: 3, lie: 'wheel', yaw: Math.atan2(dir[0], -dir[2]) });
    audio.cast({ heavy: true });
    st.ready.attack = time.now + O.cool;
    return rec;
  }

  function nova() {
    const N = T.wizard.nova, rec = begin(N.name), at = actor.middle(), feet = actor.feet();
    for (const f of combat.sphere(at, N.radius, actor.who)) {
      land(rec, f.c, { amount: N.damage, kind: 'spell', name: N.name, from: [at[0], at[1] - 1, at[2]], knock: N.knock, lift: N.lift, stagger: N.stagger });
      fx.arc(at, combat.middle(f.c), { power: ARC, life: 0.2, branches: 1 });
    }
    const low = [feet[0], feet[1] + 0.2, feet[2]];
    fx.ring(low, { from: 0.5, to: N.radius, life: 0.3, width: 0.8, colour: fx.HUES.white, power: 2.6 });
    fx.ring(low, { from: 0.3, to: N.radius * 1.3, life: 0.5, width: 1.6, colour: hue(), power: 1.8, soft: 1 });
    fx.particles('spark', 46, at, { spread: 13, up: 7, size: 0.13, life: 0.6, colour: hue(), glow: 3.4, drag: 1.8, fall: 5, radius: 1 });
    fx.particles('dust', 22, low, { spread: 10, up: 2, size: 1.1, life: 1, colour: fx.HUES.dust, alpha: 0.5, grow: 1.8, drag: 1.6, fall: 0.4, flat: true, radius: 2 });
    fx.light(at, { colour: hue(), power: 16, reach: 34, life: 0.3 });
    fx.shake(0.25, { tight: true });
    audio.cast({ heavy: true });
    audio.play('thud', { strength: 0.5 });
    return rec;
  }

  function slam(fallen) {
    const M = T.wizard.slam, rec = begin(M.name), feet = actor.feet(), at = [feet[0], feet[1] + 0.3, feet[2]];
    const r = Math.min(M.wide, M.radius + M.perMetre * fallen);
    // Whatever is still in the air over it is driven into the ground with it.
    const spike = combat.sphere(at, r, actor.who).filter((f) => f.c.aloft?.());
    const done = burst(rec, at, { radius: r, damage: Math.min(M.most, M.base + M.perFall * fallen), fling: M.fling, lift: M.lift, kind: 'spell', heavy: true, scorch: true });
    for (const f of spike) if (f.c.alive) land(rec, f.c, { amount: M.base * (M.spike - 1), kind: 'spell', name: M.name, from: [at[0], at[1] + 6, at[2]], knock: 3, lift: 0, stagger: 1.2, juggle: 1 });
    const k = clamp(fallen / 30);
    fx.ring(at, { from: 1, to: r * 1.7, life: 0.5, width: 1.8, colour: fx.HUES.white, power: 3.2 });
    fx.ring(at, { from: 0.5, to: r * 1.1, life: 0.9, width: 3, colour: hue(), power: 2, soft: 1 });
    fx.wave(at, { reach: r * 2.4, life: 1, power: 1.2 + k, kind: 'dust' });
    fx.debris(at, { n: 20 + 30 * k, speed: 14 + 8 * k, size: 0.16, kind: 'rock', up: 0.8, life: 9, radius: r * 0.3 });
    fx.column(at, { radius: r * 0.4, height: 14 + 30 * k, life: 3, kind: 'dust', rise: 10 });
    for (const h of done.hits.slice(0, 5)) fx.arc(V.add(at, [0, 1, 0]), combat.middle(h.c), { power: ARC, life: 0.25, branches: 2 });
    fx.particles('spark', 110, at, { spread: 22, up: 13, size: 0.16, life: 1.1, colour: hue(), glow: 3.6, drag: 0.9, fall: 10, radius: r * 0.2 });
    fx.particles('dust', 44, at, { spread: 20, up: 10, size: 1.5, vary: 0.8, life: 1.8, colour: fx.HUES.earth, alpha: 0.5, grow: 2.2, drag: 0.8, fall: 6, radius: r * 0.3 });
    fx.particles('dust', 30, at, { spread: 28, up: 1.5, size: 2, vary: 0.7, life: 1.6, colour: fx.HUES.dust, alpha: 0.3, grow: 2.4, drag: 1, fall: 0.2, radius: r * 0.4, flat: true });
    fx.light(V.add(at, [0, 2, 0]), { colour: hue(), power: 40 + 40 * k, reach: r * 5, life: 0.9 });
    fx.shockwave(at, { reach: r * 4, life: 0.7, strength: 0.8 + 0.6 * k });
    fx.flash(0.12 + 0.2 * k);
    told(M.name, 'lands', { at, fallen, hits: done.hits.length });
    return rec;
  }

  // The ward: asked of every hit while it is up (services/combat.js damage()).
  function guard(hit) {
    if (st.rush) return { scale: T.horse.charge.soak, firm: true };
    if (!st.ward.on || !(hit.by || hit.bolt)) return null;
    const now = time.now, perfect = now - st.ward.since <= W.perfect, at = actor.middle();
    st.ward.struck = now;
    fx.ring(at, { from: 1.2, to: 2.6, life: 0.25, width: 0.4, colour: perfect ? fx.HUES.white : hue(), power: perfect ? 4 : 2.2, lie: 'wheel', yaw: hit.from ? Math.atan2(hit.from[0] - at[0], -(hit.from[2] - at[2])) : 0 });
    fx.particles('spark', perfect ? 26 : 10, at, { spread: 8, up: 3, size: 0.12, life: 0.4, colour: perfect ? fx.HUES.white : hue(), glow: 3.4, drag: 2, fall: 4, radius: 1 });
    if (hit.bolt) {
      if (perfect) { told(W.name, 'turns'); return { reflect: true }; }
      st.ward.energy -= W.bolt;
      audio.play('parry', { perfect: false });
      return { scale: 0, firm: true };
    }
    if (perfect) {
      audio.play('parry', { perfect: true });
      fx.light(at, { colour: fx.HUES.white, power: 14, reach: 26, life: 0.25 });
      // A blow struck by hand, tooth or claw is turned on whoever struck it; a burst is only held off.
      const close = hit.kind === 'melee' || hit.kind === 'bite';
      told(W.name, close ? 'parries' : 'holds', { of: hit.by });
      return close ? { scale: 0, firm: true, parry: W.parry } : { scale: 0, firm: true };
    }
    st.ward.energy -= W.bolt * 0.6;
    audio.play('parry', { perfect: false });
    return { scale: W.soak, firm: true };
  }
  actor.c.block = guard;

  function warding(dt, held) {
    const w = st.ward, now = time.now;
    if (held && now >= w.rest && w.energy > (w.on ? 0 : W.least)) {
      if (!w.on) {
        w.on = true;
        w.since = now;
        const at = actor.middle();
        fx.ring(at, { from: 0.3, to: 2.4, life: 0.2, width: 0.3, colour: fx.HUES.white, power: 3, lie: 'wheel', yaw: actor.nose().yaw });
        audio.play('parry', { perfect: false });
        told(W.name, 'up');
      }
      w.energy -= dt;
      if (w.energy <= 0) { w.on = false; w.energy = 0; w.rest = now + W.rest * 2.5; told(W.name, 'breaks'); audio.play('thud', { strength: 0.5 }); }
      else if ((time.ticks % 9) === 0) {
        // A shell of light about the wizard while it holds.
        const at = actor.middle(), a = time.now * 2.2;
        fx.ring(at, { from: 1.9, to: 2.05, life: 0.16, width: 0.14, colour: hue(), power: 1.5, lie: 'wheel', yaw: a });
        fx.ring(at, { from: 1.9, to: 2.05, life: 0.16, width: 0.14, colour: hue(), power: 1.5, lie: 'wheel', yaw: a + Math.PI / 2 });
        fx.ring([at[0], at[1] - 0.8, at[2]], { from: 1.9, to: 2.05, life: 0.16, width: 0.14, colour: hue(), power: 1.2 });
      }
    } else {
      if (w.on) { w.on = false; w.rest = now + W.rest; told(W.name, 'down'); }
      w.energy = Math.min(W.most, w.energy + W.regain * dt);
    }
  }

  // ------------------------------------------------------------ a tick
  const MOVES = {
    bird: { attack: () => [rake(), T.bird.cool], heavy: () => heavyBird(), special: () => [volley(), T.bird.volley.cool] },
    horse: { attack: () => [hooves(), T.horse.cool], heavy: () => [charge(), T.horse.charge.cool], special: () => [kick(), T.horse.kick.cool] },
    wizard: { attack: () => [bolt(), T.wizard.cool], heavy: () => heavyWizard(), special: null },
  };
  function heavyBird() {
    const B = T.bird.bomb, n = actor.nose();
    if (n.pitch < B.pitch && n.speed > B.speed) {
      st.bomb = { until: time.now + B.armed };
      fx.ring(V.mad(n.pos, n.dir, 4), { from: 3, to: 0.6, life: 0.3, width: 0.4, colour: fx.HUES.gold, power: 2.6, lie: 'wheel', yaw: n.yaw });
      audio.charge();
      told(B.name, 'armed');
      return [null, B.cool];
    }
    return [gale(), T.bird.gale.cool];
  }
  function heavyWizard() {
    const M = T.wizard.slam;
    if (!actor.grounded()) {
      if (st.slam || actor.clear() < M.least) return [null, 0];
      st.slam = true;
      fx.ring(actor.middle(), { from: 2.6, to: 0.5, life: 0.3, width: 0.4, colour: hue(), power: 3, lie: 'wheel' });
      audio.charge();
      told(M.name, 'armed');
      return [null, 0];
    }
    return [nova(), T.wizard.nova.cool];
  }

  /**
   * One tick of the fight for this actor.
   * @param {number} dt
   * @param {{ cmd: any, tap: { attack?: boolean, heavy?: boolean, special?: boolean }, held: { attack?: boolean, heavy?: boolean, special?: boolean } }} hands
   * @returns {any} the command the body is to be given
   */
  function step(dt, hands) {
    let cmd = hands.cmd;
    const now = time.now, form = actor.form, moves = MOVES[form];
    if (form !== st.formWas) {
      // Another body: what the last one was in the middle of is let go.
      st.charge?.lit?.end();
      Object.assign(st, { charge: null, bomb: null, rush: null, slam: false, rebound: 0, held: 0, formWas: form });
      st.ward.on = false;
      st.air = { top: actor.feet()[1], up: !actor.grounded() };
    }
    if (!actor.alive() || !moves) {
      st.charge?.lit?.end();
      Object.assign(st, { charge: null, bomb: null, rush: null, slam: false, wanted: {} });
      st.ward.on = false;
      return cmd;
    }
    const can = !actor.staggered();
    for (const verb of /** @type {const} */ (['attack', 'heavy', 'special'])) {
      if (hands.tap[verb]) st.wanted[verb] = now + BUFFER;
      if (!(st.wanted[verb] >= now) || !can || now < st.ready[verb] || !moves[verb] || st.charge || st.ward.on) continue;
      st.wanted[verb] = 0;
      const [, cool] = moves[verb]();
      st.ready[verb] = Math.max(st.ready[verb], now + cool);
    }

    if (form === 'bird') {
      const B = T.bird.bomb;
      if (st.rebound > 0) { st.rebound--; const f = actor.facing(); actor.push(f[0] * B.bounce.on, B.bounce.up, f[2] * B.bounce.on); }
      if (st.bomb) {
        const n = actor.nose(), near = combat.sphere(n.pos, B.near, actor.who).find((f) => combat.hostile(f.c, actor.c));
        if (now > st.bomb.until) { st.bomb = null; told(B.name, 'lapsed'); }
        else if (actor.clear() < B.low || near) bomb(near);
        else if ((time.ticks & 1) === 0) fx.particles('spark', 2, n.pos, { spread: 2, up: 0.5, size: 0.14, life: 0.4, colour: fx.HUES.gold, glow: 3.2, drag: 1.5, fall: 0 });
      }
    } else if (form === 'horse') {
      const C = T.horse.charge, R = T.horse.trample;
      if (st.rush) {
        if (now > st.rush.until || (now - st.rush.began > 0.7 && actor.speed() < 2)) { st.rush = null; told(C.name, 'ends'); }
        else {
          cmd = { ...cmd, y: 1, run: true, crouch: false };
          ride(dt, C, st.rush.met, st.last?.move === C.name ? st.last : SILENT);
        }
      } else if (actor.speed() > R.speed) ride(dt, R, st.ridden, { ...SILENT, m: actor.power ?? 1 });
    } else if (form === 'wizard') {
      const O = T.wizard.orb, M = T.wizard.slam, feet = actor.feet(), down = actor.grounded();
      // The button held on becomes the orb; let go, it is thrown.
      if (hands.held.attack && can && !st.ward.on) {
        st.held += dt;
        if (!st.charge && st.held > O.hold && now >= st.ready.attack - T.wizard.cool) st.charge = { t: 0, lit: null };
        if (st.charge) { gather(dt); if (st.charge.t > O.most) orb(); }
      } else {
        if (st.charge) { if (can) orb(); else { st.charge.lit?.end(); st.charge = null; } }
        st.held = 0;
      }
      warding(dt, !!hands.held.special && can && !st.charge);
      if (st.ward.on && cmd.run) cmd = { ...cmd, run: false };
      // The fall, and what it is made into.
      if (!down) {
        st.air.top = st.air.up ? Math.max(st.air.top, feet[1]) : feet[1];
        st.air.up = true;
        if (st.slam && (time.ticks & 1) === 0) {
          fx.particles('spark', 2, actor.middle(), { spread: 2.5, up: 2, size: 0.14, life: 0.5, colour: hue(), glow: 3.4, drag: 1.2, fall: -2 });
          if ((time.ticks % 16) === 0) { const g = ground(feet[0], feet[2]); fx.ring([feet[0], g + 0.2, feet[2]], { from: Math.min(M.wide, M.radius + M.perMetre * (st.air.top - g)), to: 1, life: 0.3, width: 0.5, colour: hue(), power: 2 }); }
        }
      } else if (st.air.up) {
        const fallen = st.air.top - feet[1];
        st.air.up = false;
        if (st.slam) { st.slam = false; if (fallen >= M.least) slam(fallen); }
      }
    }
    return cmd;
  }

  return {
    step, state: st,
    get last() { return st.last; },
    get swings() { return st.swings; },
    /** How long until each of the three may be used again, 0 when ready. */
    cooling() { const now = time.now; return { attack: Math.max(0, st.ready.attack - now), heavy: Math.max(0, st.ready.heavy - now), special: Math.max(0, st.ready.special - now) }; },
    /** The run of hits just now, 0 when it has lapsed. */
    get chain() { return time.now - st.chain.at > FLOW.chain.window ? 0 : st.chain.n; },
    reset() { st.charge?.lit?.end(); Object.assign(st, { charge: null, bomb: null, rush: null, slam: false, wanted: {}, held: 0 }); st.ward.on = false; st.ward.energy = W.most; st.chain.n = 0; st.combo.n = 0; },
  };
}
