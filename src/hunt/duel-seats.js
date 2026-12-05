// Who sits in a wizard's seat. Each entry makes a source: a function from what one wizard can see
// this tick (plain numbers about itself, the other, and the ground ahead) to the command object the
// keys fill. The duel asks a source for a command and never asks what kind of source it is, so a
// person on another machine can take a seat later.
import { idle, bearing, steerTo, diveAt } from './pilot.js';
import { TUNE } from './duel-tune.js';
import { createRng } from '../core/rng.js';
import { forwardOf } from '../sim/flight.js';
import { clamp, V } from '../core/math.js';

const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const gap = (see) => V.dist(see.me.pos, see.foe.pos);

// How the bot flies. What a blow does is in duel-tune.js.
const ABOVE = 50;          // metres over the other it likes to come from,
const HIGH = 400;          // while that is no higher than this over the land: two bots must not race for the sky
const COMMIT = 2.4;        // seconds from meeting at which it stoops,
const CLOSE = 150;         // or metres, when it is gaining slowly from behind
const GIVE_UP = 4.5;       // seconds in a stoop with nothing to show for it
const SWING = 0.22;        // seconds from meeting at which it swings
const AWAY = [2.2, 3.4];   // seconds it flies off for after a pass
const WITS = 0.12;         // seconds between seeing a swing begin and rolling from it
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

// Three things in turn: get above the other and on a line to it (climb), fall on it (stoop), and
// fly off to come round again (break). It shows a stoop for TUNE.tell before it may strike, and
// one stoop is one swing.
function bot(salt) {
  const rng = createRng(salt);
  let phase = 'climb', t = 0, away = 0, seen = 0;
  // The way the other was heading a tick ago, and how fast it is turning.
  let was = null, curl = 0;
  const go = (next) => { phase = next; t = 0; };
  return (see) => {
    const { me, foe, dt } = see;
    t += dt;
    const rel = V.sub(foe.pos, me.pos), d = V.len(rel) || 1;
    const closing = -V.dot(rel, V.sub(foe.vel, me.vel)) / d;
    const meetIn = closing > 1 ? d / closing : Infinity;
    const heading = Math.atan2(foe.vel[0], -foe.vel[2]);
    if (was !== null) curl = clamp(curl + (turn(was, heading) / dt - curl) * Math.min(1, dt * 8), -1.3, 1.3);
    was = heading;
    const at = meeting(me, foe, curl);
    const off = (x, z) => Math.abs(turn(me.yaw, bearing(me.pos[0], me.pos[2], x, z)));
    const behind = off(foe.pos[0], foe.pos[2]) > 1.7 && d > 40;
    // It stoops at a thing ahead of it and no more below it than it is far.
    const ahead = off(at[0], at[2]) < 0.4 && me.pos[1] - foe.pos[1] < Math.hypot(rel[0], rel[2]);
    if (phase === 'climb' && t > 1 && ahead && (meetIn < COMMIT || d < CLOSE)) go('stoop');
    else if (phase === 'stoop' && ((me.rest > 0 && me.swing <= 0) || t > GIVE_UP || behind)) { go('break'); away = rng.range(...AWAY); }
    else if (phase === 'break' && t > away) go('climb');

    let cmd;
    if (phase === 'stoop') {
      // Fast at what is dead ahead. To come round on anything else it must be slow.
      const quick = off(at[0], at[2]) < 0.3;
      cmd = diveAt({ flight: { state: me } }, { x: at[0], y: at[1], z: at[2] }, { sprint: quick, fold: quick, above: 0 });
      // One swing, when the other is about to be in reach and in front of the beak.
      const facing = V.dot(forwardOf(me.yaw, me.pitch), rel) / d > Math.cos(TUNE.cone);
      cmd.strike = t >= TUNE.tell && me.rest <= 0 && facing && d < TUNE.reach + Math.max(closing, 0) * SWING;
    } else {
      // Toward the meeting, or straight on when breaking away, and up over the other either way.
      const to = phase === 'break' ? [me.pos[0] + Math.sin(me.yaw) * 300, 0, me.pos[2] - Math.cos(me.yaw) * 300] : at;
      const height = Math.max(Math.min(foe.pos[1] + ABOVE, see.over + HIGH), foe.pos[1] - 10);
      // It beats its wings toward what is in front of it and lets its speed go to turn on what is not.
      cmd = steerTo(me, see.over, to[0], to[2], { agl: height - see.over, sprint: off(to[0], to[2]) < 1 });
      // It rolls out from under a swing it can see coming, a moment after it sees it.
      seen = foe.swing > 0 && off(foe.pos[0], foe.pos[2]) < 1.9 ? seen + dt : 0;
      if (seen > WITS && !me.rolling && meetIn < 0.5) cmd[rel[0] * Math.cos(me.yaw) + rel[2] * Math.sin(me.yaw) > 0 ? 'rollLeft' : 'rollRight'] = true;
    }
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
