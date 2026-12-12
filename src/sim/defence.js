// The beasts of the ordinary world keep their own minds. A wolf pursuing a
// deer is never a target. The same pack hunting the Keeper in the dark can
// be turned one at a time, or scattered together with a counter.
import { wrap } from '../core/math.js';

export function createDefence(life, floor, emit, onDriven = () => {}) {
  let parried = null, previous = null, next = 0;

  function hunting(a) {
    if (!a.alive || a.guest || a.state === 'driven') return false;
    if (a.sp === 'wolf') return a.group.hunt?.id === 0;
    return a.sp === 'bear' && a.state === 'charge';
  }

  function drive(a, b) {
    a.tx = b.x;
    a.tz = b.z;
    a.target = 0;
    a.fear = 1;
    a.speed *= .15;
    life.setState(a, 'driven');
    life.away(a, b.x, b.z, a.S.run * .8);
  }

  function turn(a, b, whole) {
    const g = a.group;
    drive(a, b);
    if (a.sp === 'wolf' && !whole && g.members.some(hunting)) return 'Wolf driven off';
    onDriven();
    if (a.sp === 'bear') return 'Bear driven off';
    const ev = life.emit('giveup', [a, life.player], { cause: g.hunt?.ev ?? a.huntEv });
    g.hunt = null;
    g.rest = Math.max(life.time + 45, g.rest);
    for (const m of g.members) {
      if (!m.alive || m.guest) continue;
      if (m !== a) drive(m, b);
      life.mark(m, ev);
    }
    return 'Pack scattered';
  }

  function visible(b, a, d) {
    const end = a.y + a.S.height * a.size * .72;
    if (Math.abs(b.y - end) > 4 + d * .7) return false;
    for (let i = 2; i < d; i += 2) {
      const t = i / d;
      const h = floor(b.x + (a.x - b.x) * t, b.z + (a.z - b.z) * t);
      if (h > (b.y + .5) * (1 - t) + end * t) return false;
    }
    return true;
  }

  function target(b, h) {
    if (life.player?.sp !== 'human') return null;
    if (!h.counter) parried = null;
    let best = Infinity, beast = null;
    life.near(b.x, b.z, 52, a => {
      if (!hunting(a) && !(a === parried && a.alive)) return;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      const angle = Math.abs(wrap(Math.atan2(a.x - b.x, b.z - a.z) - b.yaw));
      // Prefer a close threat already in view. Hysteresis keeps the view
      // steady when the members of the same pack cross paths.
      const score = d + angle * 5 - (a === previous ? 3 : 0) - (a === parried ? 35 : 0);
      if (score >= best || !visible(b, a, d)) return;
      best = score;
      beast = a;
    });
    previous = beast;
    if (!beast) return null;
    const a = beast;
    const pos = [a.x, a.y, a.z], height = a.S.height * a.size * .72;
    const distance = Math.hypot(a.x - b.x, a.z - b.z);
    const mark = {
      id: a.id, sp: a.sp, pos, height, hearts: 1, distance,
      window: distance <= 2.05 + Math.min(4.55, a.speed * .34),
      damage(power) {
        const text = turn(a, b, power >= 3);
        mark.hearts = 0;
        next = 0;
        parried = null;
        h.last = text;
        h.repel = h.feedback = 1.12;
        emit('repel', { pos: [a.x, a.y + height, a.z], power });
      },
    };
    return mark;
  }

  return {
    // Life retires the hunt on contact even if the player rolled. Remember
    // that one attacker just long enough for the answering blow to connect.
    parry(id) {
      const a = life.byId.get(id);
      parried = a?.sp === 'wolf' || a?.sp === 'bear' ? a : null;
      next = 0;
    },
    focus(b, h, current) {
      if (life.time < next) return current;
      next = life.time + .065;
      return target(b, h);
    },
    target,
    flare(b, radius) {
      if (life.player?.sp !== 'human') return;
      life.near(b.x, b.z, radius, a => {
        if (hunting(a) && Math.abs(a.y - b.y) < radius * .55) turn(a, b, true);
      });
      next = 0;
      parried = null;
    },
  };
}
