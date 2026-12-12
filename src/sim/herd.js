// The shadow pursues the mare, not the rider. Ride in the lee of her
// shoulder and break the falling stars before they can strike her.
import { clamp, damp, smoothstep, wrap } from '../core/math.js';
import { strideFor } from './gaits.js';
import { counter, rawDistance, wound } from './hart.js';

const ATTACKS = ['star', 'breakers', 'star', 'breakers', 'star'];

// When the road runs out she keeps running. Turn uphill in a long arc so
// the rider sees both the leap and the hunter escaping to the high islands.
export function parting(h, toward) {
  const { mare, shadow } = h;
  const start = mare.heading;
  const turn = wrap(Math.atan2(toward[0] - mare.x, mare.z - toward[2]) - start);
  return {
    mare, shadow, start, turn, toward, age: 0, from: shadow, time: h.time,
    base: mare.y, trail: [], flash: 1, next: 0,
  };
}

export function followMare(p, dt, ground, emit) {
  const m = p.mare;
  const t = p.age += dt, lift = smoothstep(0.15, 1.5, t);
  const heading = p.start + p.turn * smoothstep(0.45, 4.3, t);
  m.turn = (heading - m.heading) / dt;
  m.lean = -m.turn * 0.28;
  m.heading = heading;
  m.speed = 41 + 6 * lift;
  m.x += dt * m.speed * Math.sin(heading);
  m.z -= dt * m.speed * Math.cos(heading);
  m.y = Math.max(ground(m.x, m.z), p.base + lift * (1.3 + t * t * 2.5));
  m.slope = damp(m.slope, lift * 0.55, 5, dt);
  m.pos = [m.x, m.y + 1.35, m.z];
  m.t += dt;
  m.phase += dt * m.speed / strideFor(m.gait, m.speed);
  m.appear = 1 - smoothstep(2.4, 3.9, t);
  m.spirit = 1 + smoothstep(1.3, 3.2, t) * 1.4;
  p.flash = 1 - smoothstep(0, 1, t);
  const f = smoothstep(0.65, 6.2, t);
  p.shadow = p.from.map((v, i) => v + (p.toward[i] - v) * f);
  p.shadow[0] += Math.sin(heading) * 46 * t * (1 - f);
  p.shadow[2] -= Math.cos(heading) * 46 * t * (1 - f);
  if (m.appear > 0 && t >= p.next) {
    const hoof = [m.x, m.y + 0.3, m.z];
    p.trail.push({ hoof, born: t });
    emit('hooflight', { pos: hoof });
    p.next = t + 0.14;
  }
  while (p.trail.length && p.trail[0].born < t - 1.24) p.trail.shift();
  return t < 6.2;
}

export function createRun({ road, ground, hero, emit }) {
  const mare = {
    ...road.at(0), y: 0, gait: 'stand', anim: 'idle', t: 0, phase: 0, speed: 0,
    slope: 0, lean: 0, turn: 0, vy: 0, crouch: 0, side: 0, skid: 0,
    appear: 1, spirit: 1, pos: [0, 0, 0],
  };
  const pace = clamp(road.length / 45, 7, 32);
  const h = {
    mare, active: false, life: 2, health: 2, time: 0, along: 0, distance: 0,
    warning: null, away: 0, pace, to: null, lost: false, won: false,
    rider: 0, flash: 0, last: '', note: 0, index: 0, shadow: null,
  };
  let due = 6;
  function tell(line) {
    h.last = line;
    h.note = 1.6;
  }
  function place(dt) {
    const { x, z, heading } = road.at(h.along);
    const angle = wrap(heading - mare.heading) / dt;
    const side = Math.cos(heading), forward = Math.sin(heading);
    const y = ground(x, z), bank = ground(x + forward * 2, z - side * 2);
    mare.slope = damp(mare.slope, (bank - y) * 0.5, 9, dt);
    mare.lean = damp(mare.lean, clamp(-angle * 0.32, -0.34, 0.34), 5, dt);
    Object.assign(mare, { x, z, y, pos: [x, y + 1.35, z], heading, turn: angle });
    mare.t += dt;
    if (mare.speed > 0.4) {
      mare.anim = 'move';
      mare.gait = mare.speed > 11 ? 'gallop' : mare.speed > 6 ? 'canter' : 'trot';
      mare.phase += dt * mare.speed / strideFor(mare.gait, mare.speed);
    } else mare.gait = 'stand';
    if (h.active) {
      const t = h.time, d = 24 + 8 * Math.sin(t * 0.54), bank = Math.cos(t * 0.9) * 18;
      const high = 17 + 7 * Math.sin(t * 0.94);
      h.shadow = [x + forward * d + side * bank, y + high, z - side * d + forward * bank];
    }
  }
  function danger(dt, b) {
    if (!h.warning && h.index < ATTACKS.length && h.time >= due) {
      const kind = ATTACKS[h.index++];
      h.warning = { kind, age: 0, time: kind === 'star' ? 2.65 : 1.94, hit: false, pos: null, broken: false };
      emit(kind === 'star' ? 'cry' : 'snarl', { pos: h.shadow });
      due = h.time + 7.95;
    }
    const a = h.warning;
    if (!a) return;
    a.age += dt;
    const left = a.time - a.age;
    const star = a.kind === 'star';
    if (star) {
      a.pos = [...mare.pos];
      a.pos[1] += 72 * (1 - smoothstep(0, a.time, a.age));
    } else {
      const next = road.at(h.rider + left * clamp(mare.speed + 12, 18, 48));
      const axis = [Math.cos(next.heading) * 44, 0, Math.sin(next.heading) * 44];
      a.pos = [next.x, ground(next.x, next.z), next.z];
      a.line = [-1, 1].map(side => a.pos.map((v, i) => v + side * axis[i]));
    }
    if (a.hit) {
      if (a.age > a.time + 0.62) h.warning = null;
      return;
    }
    if (star && hero.burst && hero.burst.age < 0.25 && h.distance <= hero.burst.radius) {
      a.broken = a.hit = true;
      h.flash = 1;
      tell('The mare is safe');
      emit('reflect', { pos: a.pos });
      return;
    }
    if (left > 0) return;
    a.hit = true;
    if (star) {
      h.health--;
      mare.spirit = -1;
      emit('starfall', { pos: a.pos });
      if (h.distance < 7) wound(hero, b, emit);
      tell('The mare is wounded');
    } else {
      emit('quake', { pos: a.pos });
      if (hero.roll < 0.38 || b.airborne && b.y - ground(b.x, b.z) > 0.45) {
        counter(hero, b, emit);
        tell('Clear');
      } else wound(hero, b, emit);
    }
  }
  function advance(dt, b, call) {
    h.distance = rawDistance(b, mare.pos);
    if (!h.active && call && h.distance < 45) {
      h.active = true;
      emit('singer', { pos: mare.pos });
      hero.spell = 0;
      hero.charge = 0;
    }
    if (!h.active) { place(dt); return; }
    h.time += dt;
    h.note = Math.max(0, h.note - dt);
    h.flash = Math.max(0, h.flash - dt);
    mare.spirit = damp(mare.spirit, 1, 1.45, dt);
    const { along, distance } = road.closest(b);
    const off = h.distance > 70 || distance > 48;
    h.rider = along;
    h.away = clamp(h.away + dt * (off ? 1 : -2), 0, 6);
    mare.speed = damp(mare.speed, h.time > 1 ? pace : 0, 1.05, dt);
    h.along = Math.min(road.length, h.along + dt * mare.speed);
    place(dt);
    h.distance = rawDistance(b, mare.pos);
    const goal = road.at(along + clamp(b.speed * 0.78, 14, 35));
    // Leave room for two bodies. The rein tends a little left of the lead.
    h.to = [goal.x - 2.9 * Math.cos(goal.heading), 0, goal.z - 2.9 * Math.sin(goal.heading)];
    h.pace = clamp(mare.speed + (h.along - along - 7) * 0.83, 4, 46);
    danger(dt, b);
    h.lost = !hero.health || !h.health || h.away >= 6;
    h.won = !h.lost && h.along >= road.length && h.distance <= 35 && h.index === ATTACKS.length && !h.warning;
    if (h.along >= road.length) mare.speed = 0;
  }
  place(1 / 120);
  return { state: h, advance };
}
