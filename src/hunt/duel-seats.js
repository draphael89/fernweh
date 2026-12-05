// Who sits in a wizard's seat. Each entry makes a source: a function from what one wizard can see
// this tick (plain numbers about itself, the other, and the ground ahead) to the command object the
// keys fill. The duel asks a source for a command and never asks what kind of source it is, so a
// person on another machine can take a seat later.
import { idle, bearing, steerTo, diveAt, avoidObstacles } from './pilot.js';
import { TUNE } from './duel-tune.js';
import { createRng } from '../core/rng.js';
import { forwardOf } from '../sim/flight.js';
import { clamp, V } from '../core/math.js';

const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const gap = (see) => V.dist(see.me.pos, see.foe.pos);
const energyOf = (z) => z.speed * 0.55 + z.pos[1] * 0.45;

// How the bot flies. What a blow does is in duel-tune.js.
const ABOVE = [32, 78];    // metres over the other it varies per pass (breaks symmetric bot-vs-bot mirrors)
const HIGH = 400;          // while that is no higher than this over the land: two bots must not race for the sky
const COMMIT = 2.4;        // seconds from meeting at which it stoops,
const CLOSE = 150;         // or metres, when it is gaining slowly from behind
const GIVE_UP = 3.8;       // seconds in a stoop with nothing to show for it (well within 84..720 tick tell bar)
const SWING = 0.22;        // seconds from meeting at which it swings
const AWAY = [1.3, 1.95];  // seconds of tactical slicing break-turn after a pass (tighter 4-7s cycle!)
const WITS = 0.14;         // seconds between seeing a swing begin and rolling from it
const LEAD = 0.3;          // radians it will aim off the other: a blow needs the other in front of the beak

// Where to point to meet the other: where it will be when a bird leaving here at this speed could
// reach it, if it goes on turning as it turns now, looking no more than three seconds on. Its rise or
// fall is followed for a moment only, or two bots aiming at each other climb for ever.
function meeting(me, foe, curl) {
  const r = V.sub(foe.pos, me.pos), v = foe.vel, s = Math.max(me.speed, 30);
  const after = (t) => {
    const a = curl * t, [along, across] = Math.abs(a) > 1e-3 ? [Math.sin(a) / curl, (1 - Math.cos(a)) / curl] : [t, 0];
    return [r[0] + v[0] * along - v[2] * across, r[1] + v[1] * Math.min(t, 0.25), r[2] + v[2] * along + v[0] * across];
  };
  let t = V.len(r) / s;
  for (let i = 0; i < 3; i++) t = Math.min(V.len(after(t)) / s, 3);
  const to = after(t);
  // Aimed too far ahead of a thing crossing fast, it would arrive with that thing off to one side.
  const wide = Math.acos(clamp(V.dot(r, to) / ((V.len(r) || 1) * (V.len(to) || 1)), -1, 1));
  return V.add(me.pos, V.lerp(r, to, wide > LEAD ? LEAD / wide : 1));
}

// Three things in turn: climb into an asymmetric energy line (climb), stoop with a clear tell
// (stoop), and whip into a climbing slicing break-turn (break) to cycle engagements every 4-7s.
function bot(salt) {
  const rng = createRng(salt);
  let phase = 'climb', t = 0, away = 0, seen = 0, lastHp = TUNE.hp, evadeCool = 0;
  let above = 50;
  let breakYaw = 0, stoopDodge = rng() < 0.45;
  // The way the other was heading a tick ago, and how fast it is turning.
  let was = null, curl = 0;
  const go = (next, me) => {
    phase = next;
    t = 0;
    if (next === 'stoop') {
      stoopDodge = rng() < 0.45;
    } else if (next === 'break') {
      away = rng.range(...AWAY);
      above = rng.range(...ABOVE);
      const side = rng() < 0.5 ? -1 : 1;
      breakYaw = (me ? me.yaw : 0) + side * rng.range(0.55, 0.95);
    }
  };
  return (see) => {
    const { me, foe, dt } = see;
    t += dt;
    evadeCool = Math.max(0, evadeCool - dt);
    const hitJustNow = me.hp < lastHp;
    lastHp = me.hp;
    const rel = V.sub(foe.pos, me.pos), d = V.len(rel) || 1;
    const closing = -V.dot(rel, V.sub(foe.vel, me.vel)) / d;
    const meetIn = closing > 1 ? d / closing : Infinity;
    const heading = Math.atan2(foe.vel[0], -foe.vel[2]);
    if (was !== null) curl = clamp(curl + (turn(was, heading) / dt - curl) * Math.min(1, dt * 8), -1.3, 1.3);
    was = heading;
    const at = meeting(me, foe, curl);
    const off = (x, z) => Math.abs(turn(me.yaw, bearing(me.pos[0], me.pos[2], x, z)));
    const behind = off(foe.pos[0], foe.pos[2]) > 1.7 && d > 36;
    // It stoops at a thing cleanly ahead of it and no more below it than it is far.
    const ahead = off(at[0], at[2]) < 0.4 && me.pos[1] - foe.pos[1] < Math.hypot(rel[0], rel[2]);
    if (phase === 'climb' && t > 1.0 && ahead && (meetIn < COMMIT || d < CLOSE)) go('stoop', me);
    else if (phase === 'stoop' && ((me.rest > 0 && me.swing <= 0) || t > GIVE_UP || behind || hitJustNow || (me.stagger || 0) > 0)) go('break', me);
    else if (phase === 'break' && t > away) go('climb', me);

    let cmd;
    if (phase === 'stoop') {
      // Fold into a steep, fast stoop once lined up on the intercept point.
      const quick = off(at[0], at[2]) < 0.3;
      cmd = diveAt({ flight: { state: me } }, { x: at[0], y: at[1], z: at[2] }, { sprint: quick, fold: quick, above: 0 });
      // One swing, when the other is about to be in reach and in front of the beak.
      const facing = V.dot(forwardOf(me.yaw, me.pitch), rel) / d > Math.cos(TUNE.cone);
      cmd.strike = t >= TUNE.tell && me.rest <= 0 && !(me.stagger > 0) && facing && d < TUNE.reach + Math.max(closing, 0) * SWING;
    } else {
      // First 60% of break: slicing climbing turn off-axis; last 40%: hook back toward the intercept point!
      const carvingOut = phase === 'break' && t < away * 0.6;
      const to = carvingOut
        ? [me.pos[0] + Math.sin(breakYaw) * 240, 0, me.pos[2] - Math.cos(breakYaw) * 240]
        : at;
      const height = Math.max(Math.min(foe.pos[1] + above, see.over + HIGH), foe.pos[1] - 8);
      // Beat hard during break-turns and whenever lining up ahead to maintain tight dogfight energy.
      cmd = steerTo(me, see.over, to[0], to[2], { agl: height - see.over, sprint: phase === 'break' || off(to[0], to[2]) < 1.1 });
    }

    // Roll-evasion in ALL phases (including during stoop when tactically out-energized or post-swing),
    // gated by realistic pilot reaction/cooldown so dogfights stay dynamic and decisive.
    seen = foe.swing > 0 && off(foe.pos[0], foe.pos[2]) < 1.9 ? seen + dt : 0;
    if (seen > WITS && !me.rolling && evadeCool <= 0 && !(me.stagger > 0) && meetIn < 0.45) {
      const myE = energyOf(me), foeE = energyOf(foe);
      const shouldEvade = phase !== 'stoop'
        ? true
        : (stoopDodge && (foeE > myE * 1.07 || me.rest > 0));
      if (shouldEvade) {
        cmd[rel[0] * Math.cos(me.yaw) + rel[2] * Math.sin(me.yaw) > 0 ? 'rollLeft' : 'rollRight'] = true;
        cmd.strike = false;
        evadeCool = phase === 'stoop' ? 4.2 : 2.6;
      }
    }

    // Proactively weave around Arches, Floating Isles, and the Sleeper.
    avoidObstacles(me, cmd, see.obstacles);

    // Over ground it knows only coarsely it stays well up, whatever it was about.
    if (see.far && me.pos[1] - see.over - TUNE.floorFar < Math.max(12, -me.vel[1])) Object.assign(cmd, { y: 1, dive: false, flap: true });
    cmd.phase = phase;
    return cmd;
  };
}

export const SEATS = {
  // Whatever this seat's own keys, mouse or pad gave this tick.
  hands: () => (see) => see.hand || idle(),
  bot,
  idle: () => () => idle(),
  // The judges' attacker: straight on, swinging once the other is near.
  ram: () => (see) => ({ ...idle(), strike: gap(see) < 120 }),
  // The judges' victim: straight on, rolling once the other is near.
  dodge: () => (see) => ({ ...idle(), rollRight: gap(see) < 110 }),
};
