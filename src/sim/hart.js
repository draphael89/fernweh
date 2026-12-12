// A stolen heart beneath a coat of black glass. The crown lowers before
// a charge, rises for a shockwave and sheds its stars when wounded. All
// decisions use ground space, never screen position or a frame counter.
import { clamp, damp, smoothstep, wrap } from '../core/math.js';

export const rawDistance = (b, p) => Math.hypot(p[0] - b.x, p[2] - b.z);
export const freshHero = () => ({
  health: 3, max: 3, roll: 9, hurt: 0, safe: 0, sting: 0, flare: 0, shift: 0,
  charge: 0, release: 0, cooldown: 0, swing: 0, last: '', feedback: 0, queued: 0, held: false,
  shot: null, burst: null, counter: 0, combo: 0, chain: 0, repel: 0,
  spell: 0, spellDelay: 6, wind: 0, windDelay: 6,
});

function say(hero, text) {
  hero.last = text;
  hero.feedback = 0.85;
}

export function wound(hero, b, emit) {
  if (hero.safe || !hero.health) return;
  hero.health--;
  hero.sting = 1;
  hero.safe = 1.36;
  hero.hurt = 0.36;
  hero.combo = hero.charge = hero.chain = hero.queued = 0;
  say(hero, 'A heart lost');
  emit('hurt', { pos: b.pos });
}

export function counter(hero, b, emit) {
  hero.counter = 2.1;
  hero.cooldown = 0;
  hero.spell = Math.max(0, hero.spell - 2.5);
  hero.flare = 0.8;
  say(hero, 'Perfect dodge');
  emit('reflect', { pos: b.pos });
}

export function tickHero(hero, dt) {
  hero.roll += dt;
  for (const key of ['hurt', 'safe', 'shift', 'cooldown', 'swing', 'counter', 'feedback', 'spell', 'wind', 'chain', 'queued', 'repel']) {
    hero[key] = Math.max(0, hero[key] - dt);
  }
  hero.flare = Math.max(0, hero.flare - dt * 2.65);
  hero.sting = Math.max(0, hero.sting - dt * 1.62);
  if (hero.burst && (hero.burst.age += dt) > 0.85) hero.burst = null;
  if (hero.shot && (hero.shot.age += dt) > 0.42) hero.shot = null;
}

// Return a pulse even when the target has gone. Casts have weight, rhythm
// and a recovery time whether they connect or miss. Dodge cancels winding up.
export function groundMagic(dt, c, b, { sing, spell }, emit, foe) {
  const h = c.hero;
  // A single tap in the last stretch of recovery should flow into the
  // following strike. A held heavy can never repeat by itself.
  if (sing && !h.held) h.queued = 0.145;
  h.held = sing;
  if (h.hurt || h.roll < 0.2 || !h.health) { h.charge = 0; return; }
  if (spell && c.done.hart && !h.spell && !c.watch && !c.escape) {
    const p = [...b.pos];
    h.spell = h.spellDelay = 6;
    h.flare = 1;
    h.charge = h.queued = 0;
    h.safe = Math.max(h.safe, c.oath === 'mercy' ? 1.35 : 0.45);
    h.burst = { pos: p, age: 0, radius: 24 };
    h.release = h.swing = 0.44;
    c.defence?.flare(b, h.burst.radius);
    c.predator = null;
    emit('sunbreak', { pos: p });
    if (foe && foe.distance < 24) foe.damage(c.oath === 'thorn' ? 4 : 2, true);
    return;
  }
  if (c.near && !foe && !c.predator || c.watch || c.escape || c.choice) {
    h.charge = h.queued = 0;
    return;
  }
  if (!sing && h.charge < 0) h.charge = 0;
  if (h.cooldown || h.charge < 0) return;
  if (sing) {
    h.queued = 0;
    h.charge += dt;
    if (h.charge >= 0.54 && h.charge - dt < 0.54) emit('gather', { pos: b.pos });
    if (c.starfall && h.charge >= 0.9 && h.charge - dt < 0.9) emit('inhale', { pos: b.pos });
    if (h.charge < (c.starfall ? 1.28 : 1.08)) return;
  }
  if (!h.charge && !h.queued) return;
  h.queued = 0;
  releaseStrike(c, b, sing, emit, foe);
}

function releaseStrike(c, b, sing, emit, foe) {
  const h = c.hero, p = b.pos;
  const riposte = h.counter > 0;
  const hard = h.charge >= 0.54 || riposte;
  const falling = !!c.starfall && h.charge >= 0.9;
  const horse = c.form === 'horse';
  h.charge = sing ? -1 : 0;
  const combo = !hard && h.chain ? (h.combo + 1) % 3 : 0;
  const strong = hard || combo === 2 || horse && b.speed > 14;
  const power = (falling ? 3 : hard ? 2 : 1) + (h.counter || combo === 2 || (horse && b.speed > 14) ? 1 : 0);
  h.combo = combo;
  h.chain = strong ? 0 : 0.91;
  h.cooldown = falling ? 0.7 : strong ? 0.53 : 0.32;
  h.swing = strong ? 0.45 : 0.3;
  h.release = h.swing;
  const range = falling ? 52 : strong ? 27 : 18;
  // Aim against the live pack on release. Wolves can cross a blade's
  // full width while the Keeper is charging.
  if (!foe && c.defence) foe = c.defence.target(b, h);
  h.counter = 0;
  const aim = foe && Math.abs(wrap(Math.atan2(foe.pos[0] - b.x, b.z - foe.pos[2]) - b.yaw)) < 1.2;
  const hit = aim && foe.distance <= range && Math.abs(foe.pos[1] - b.y) < range * 0.64;
  const dx = Math.sin(b.yaw), dz = -Math.cos(b.yaw);
  const x = b.x + dx * range, z = b.z + dz * range;
  const end = hit ? [foe.pos[0], foe.pos[1] + (foe.height ?? 2.25), foe.pos[2]]
    : [x, falling ? c.footing(x, z) + .18 : p[1] + Math.sin(b.pitch) * range, z];
  const side = (horse ? 0 : 0.52) * (combo === 1 ? -1 : 1);
  const start = [p[0] - dz * side + dx * 0.65, p[1] + 0.22, p[2] + dx * side + dz * 0.65];
  h.shot = { age: 0, start, end, hit: !!hit, wild: !!foe?.sp, power, combo, falling, riposte, blocked: false };
  emit('lash', { pos: start, power, end });
  if (falling) emit('comet', { pos: end });
  if (hit) {
    const before = foe.hearts;
    foe.damage(power, false, falling);
    h.shot.blocked = foe.hearts === before;
    if (h.shot.wild && !h.shot.blocked) c.predator = null;
  } else if (foe) say(h, aim ? 'Move closer' : 'Turn toward it');
}

export function createHart({ den, ground, emit, hero, variant = false }) {
  const [x, z] = den;
  const pos = [x, ground(x, z), z];
  const life = variant ? 16 : 12;
  const a = {
    pos, life, hearts: life, variant, yaw: 3.05, active: false, distance: 0,
    phase: 'graze', age: 0, time: 0, speed: 0, stride: 0, cycle: 0,
    flash: 0, red: 0, lean: 0, bow: 0, rear: 0, exposed: 0, guarded: false,
    tell: '', timing: 0, window: false, wave: null, line: null, mark: null,
    // A transform is always earned before a wild hunt. It can also be used
    // to leave that fight completely.
    damage,
  };
  let spent = false, impact = 0, contact = 0, heading = 0, startX = x, startZ = z, reach = 0;
  let locked = null;
  let opening = 0, follow = false, stars = 0;
  const go = phase => {
    a.phase = phase;
    a.time = 0;
    a.timing = 0;
    a.window = false;
    a.tell = '';
    a.mark = a.line = null;
    locked = null;
  };
  const to = b => Math.atan2(b.x - pos[0], pos[2] - b.z);
  const turn = (goal, rate, dt) => {
    a.yaw += clamp(wrap(goal - a.yaw) * 5, -rate, rate) * dt;
  };
  function walk(yaw, speed, dt) {
    const nx = pos[0] + Math.sin(yaw) * speed * dt;
    const nz = pos[2] - Math.cos(yaw) * speed * dt;
    const next = ground(nx, nz);
    if (next > -1.2 && Math.abs(next - pos[1]) < 2 + speed * dt * 1.5) {
      pos[0] = nx; pos[2] = nz;
      a.speed = Math.abs(speed);
    }
  }
  function engage(b) {
    go('stalk');
    a.active = true;
    a.yaw = to(b);
    a.cycle = 0;
    opening = 0;
    emit('bellow', { pos });
  }
  function damage(power, breakGuard) {
    if (!a.hearts || !a.active) return;
    const vulnerable = a.phase === 'stagger' || a.phase === 'recover';
    const shell = a.guarded && !breakGuard;
    if (shell) {
      emit('shell', { pos });
      say(hero, 'The crown shields it');
      return;
    }
    const lost = vulnerable || breakGuard ? power : Math.min(1, power);
    a.hearts = Math.max(0, a.hearts - lost);
    a.flash = 1;
    opening++;
    if (a.hearts <= 0) {
      go('fall');
      a.wave = null;
      emit('fell', { pos });
      return;
    }
    if (breakGuard) { go('stagger'); a.wave = null; follow = false; }
    emit('rend', { pos, power: lost });
    say(hero, lost >= 3 ? 'Heart pierced' : lost === 2 ? 'Crown split' : '');
    // Breaking the first layer throws up a second attack. It can be read
    // from the same lifting hooves even if the opening ended in a combo.
    if (a.hearts <= life / 2 && a.hearts + lost > life / 2) {
      go('rear');
      a.cycle = Math.max(2, a.cycle);
      a.guarded = true;
      follow = false;
      emit('snarl', { pos });
    } else if (a.hearts <= 3 && a.hearts + lost > 3) {
      // One last, shorter wind-up before the crown breaks.
      go('paw');
      a.guarded = true;
      a.wave = null;
      follow = true;
      emit('snarl', { pos });
    }
  }
  function dodge(b) {
    counter(hero, b, emit);
    go('stagger');
    follow = false;
    a.guarded = false;
    a.wave = null;
  }
  // At arm's length, contact comes well before the end of the charge.
  // Stop tracking and open the dodge cue at the same time at every range.
  function measure(b) {
    const d = rawDistance(b, pos);
    reach = clamp(d, 4, 36);
    impact = clamp(reach / (variant ? 36 : 28), 0.28, 0.82);
    contact = impact * clamp((d - 0.62) / reach);
  }
  function lower(dt, b) {
    const wind = follow ? 0.8 : variant ? 0.88 : 1.08;
    if (!locked) {
      measure(b);
      if (wind - a.time + contact <= 0.34) locked = { x: b.x, y: b.y, z: b.z };
    }
    const aim = locked || b;
    turn(to(aim), 5, dt);
    a.window = !!locked;
    a.timing = clamp(a.time / (wind + contact));
    a.tell = 'charge';
    a.line = [[...pos], [aim.x, aim.y, aim.z]];
    if (a.time >= wind) commit(aim);
  }
  function commit(b) {
    heading = to(b);
    a.yaw = heading;
    startX = pos[0]; startZ = pos[2];
    spent = false;
    go('rush');
    a.tell = 'charge';
    a.window = contact <= 0.34;
    a.line = [[startX, pos[1] + 0.24, startZ], [startX + Math.sin(heading) * reach, b.y + 0.24, startZ - Math.cos(heading) * reach]];
    emit('lunge', { pos });
  }
  function rush(dt, b) {
    const past = a.time - impact;
    const pace = reach / impact;
    walk(heading, pace * (1 - smoothstep(0, 0.34, past)), dt);
    a.window = !spent && contact - a.time < 0.34;
    a.timing = clamp(1 + (a.time - contact) / (contact + 1));
    a.tell = 'charge';
    if (!spent) {
      const along = (b.x - startX) * Math.sin(heading) - (b.z - startZ) * Math.cos(heading);
      const across = Math.abs((b.x - startX) * Math.cos(heading) + (b.z - startZ) * Math.sin(heading));
      const travelled = Math.hypot(pos[0] - startX, pos[2] - startZ);
      if (travelled + 0.62 >= along || past >= 0.1) {
        spent = true;
        if (hero.roll < 0.38 && across < 6.8 && Math.abs(along - travelled) < 6.5) return dodge(b);
        if (across < 2.1 && Math.abs(along - travelled) < 2.9 && Math.abs(b.y - pos[1]) < 3.2) wound(hero, b, emit);
      }
    }
    if (past > 0.34) go('recover');
  }
  function slam(b) {
    const lift = variant ? 1 : 1.19;
    const until = lift - a.time + Math.max(0, a.distance - 0.65) / 22;
    a.timing = clamp(1 - until / (lift + a.distance / 22));
    a.window = until < 0.43;
    a.tell = 'shock';
    if (a.time < lift) return;
    a.wave = { pos: [...pos], age: 0, radius: 0, hit: false };
    emit('quake', { pos });
    go('wave');
    a.tell = 'shock';
    a.window = until < 0.43;
    a.timing = clamp(1 - until / (lift + a.distance / 22));
    turn(to(b), 1, 0.1);
  }
  function wave(dt, b) {
    const w = a.wave;
    w.age += dt;
    w.radius = w.age * 22;
    const until = a.distance - w.radius;
    a.window = !w.hit && until < 10.1;
    a.timing = clamp(1 - until / ((variant ? 22 : 26.18) + a.distance));
    a.tell = w.hit ? '' : 'shock';
    if (until < 0.65 && !w.hit) {
      w.hit = true;
      a.window = false;
      if (!b.airborne || b.y - ground(b.x, b.z) < 0.4) wound(hero, b, emit);
      else {
        counter(hero, b, emit);
        say(hero, 'Over the wave');
      }
    }
    if (w.radius > 25 || (w.hit && w.age > 0.67)) { a.wave = null; go('recover'); }
  }
  function attack(b) {
    opening = 0;
    a.cycle++;
    follow = (a.hearts <= a.life * 0.5 || variant) && a.cycle % 3 === 0;
    if (variant && a.cycle % 3 === 1) {
      stars = a.hearts <= life / 2 ? 3 : 2;
      go('stars');
      emit('cry', { pos });
    } else go(a.distance <= 17 && a.cycle % 2 === 0 ? 'rear' : 'paw');
    a.yaw = to(b);
    emit('snarl', { pos });
  }
  // The white Hart pins successive stars to the ground. Each stops
  // tracking before it falls. The last one can be turned against it.
  function rain(b) {
    const duration = a.hearts <= life / 2 ? 1.03 : 1.29;
    const left = duration - a.time;
    a.tell = 'stars';
    a.window = left <= 0.34 && left > 0;
    a.timing = clamp(a.time / duration);
    if (!a.mark || left > 0.52) a.mark = { pos: [b.x, ground(b.x, b.z), b.z], hit: false };
    const m = a.mark;
    if (left > 0) return;
    if (!m.hit) {
      m.hit = true;
      const d = rawDistance(b, m.pos);
      emit('starfall', { pos: m.pos });
      if (hero.roll < 0.38 && d < 8) {
        if (stars === 1) return dodge(b);
        counter(hero, b, emit);
      } else if (d < 4.4) wound(hero, b, emit);
    }
    if (left < -0.25) {
      if (--stars > 0) {
        go('stars');
        emit('cry', { pos });
      } else go('recover');
    }
  }
  function advance(dt, b, press) {
    a.time += dt;
    a.age += dt;
    a.speed = 0;
    a.flash = Math.max(0, a.flash - dt * 4.9);
    pos[1] = ground(pos[0], pos[2]);
    a.distance = rawDistance(b, pos);
    const d = a.distance;
    if (!a.active && (d < 21 || (press && d < 28))) engage(b);
    if (a.active && a.hearts && (d > 54 || Math.hypot(pos[0] - x, pos[2] - z) > 58 || b.form !== 'human')) {
      go('graze');
      a.active = false;
      a.hearts = life;
      a.wave = null;
      pos[0] = x; pos[2] = z;
    }
    switch (a.phase) {
      case 'graze':
        if (d < 65) turn(to(b) + 0.22 * Math.sin(a.age * 0.67), 1.5, dt);
        break;
      case 'stalk': {
        const face = to(b);
        turn(face, 4.2, dt);
        const side = Math.sign(a.cycle % 2 - 0.5);
        if (d > 13) walk(face, 7.9, dt);
        else if (d < 7) walk(face, -3.1, dt);
        else walk(face + side * 1.41, 2.5, dt);
        if (a.time > (a.cycle ? 1.22 : 1.86) && d < 33) attack(b);
        break;
      }
      case 'paw': lower(dt, b); break;
      case 'rush': rush(dt, b); break;
      case 'rear': slam(b); break;
      case 'wave': wave(dt, b); break;
      case 'stars': turn(to(b), 3.2, dt); rain(b); break;
      case 'recover':
      case 'stagger': {
        turn(to(b), 3.9, dt);
        if (follow && a.time > 0.48) {
          follow = false;
          go('rear');
          emit('snarl', { pos });
        } else if (a.time > (a.phase === 'stagger' ? 2.32 : 1.46)) go('stalk');
        break;
      }
    }
    a.stride += a.speed * dt * 1.03;
    const exposed = a.phase === 'stagger' || a.phase === 'recover';
    a.guarded = a.active && !exposed && (a.phase !== 'stalk' || opening >= 2);
    a.red = damp(a.red, a.tell ? 1 : 0, 9, dt);
    a.exposed = damp(a.exposed, exposed ? 1 : 0, 10, dt);
    a.bow = damp(a.bow, a.phase === 'stagger' || a.phase === 'paw' || a.phase === 'rush' ? 1 : 0, 10, dt);
    const rising = a.phase === 'rear' || a.phase === 'stars' && a.timing < 0.82;
    a.rear = damp(a.rear, rising ? 1 : 0, rising ? 5 : 23, dt);
  }
  return { state: a, advance };
}

// The Keeper's choice outlasts combat. A spared Hart shows the way down
// to the stone. Once the bird is free it lives there, including on reload.
// A taken crown leaves an empty space between the antlers, then falls to ash.
export function leaveHart(path, ground, mercy, arrived, fallen = null) {
  const [x, z] = path.den, { stone } = path;
  const angle = Math.atan2(stone.x - x, z - stone.z);
  const limit = Math.max(9, Math.hypot(stone.x - x, stone.z - z) - 24);
  const dx = Math.sin(angle), dz = -Math.cos(angle);
  const side = fallen && (fallen.pos[0] - x) * -dz + (fallen.pos[2] - z) * dx < 0 ? -1 : 1;
  const trail = d => [x + dx * d - dz * side * 6.4, z + dz * d + dx * side * 6.4];
  const [sx, sz] = trail(arrived ? limit : 12);
  return {
    phase: mercy ? 'free' : 'ash', age: fallen?.age || 0, time: fallen ? 0 : 4,
    pos: fallen ? [...fallen.pos] : [sx, ground(sx, sz), sz],
    yaw: fallen?.yaw ?? angle, speed: 0, stride: 0, flash: 0, red: 0, rear: 0, bow: 0, exposed: 0,
    distance: Infinity, trail, dx, dz, limit, renewed: false,
  };
}

export function leadHart(h, dt, c, b, emit) {
  h.time += dt;
  h.age += dt;
  const p = h.pos;
  h.distance = rawDistance(b, p);
  if (h.phase === 'ash') {
    if (h.time > 1.72) c.grace = null;
    return;
  }
  if (h.time < 1.18 || h.distance > 520) return;
  const [x, z] = c.path.den;
  const travel = (b.x - x) * h.dx + (b.z - z) * h.dz;
  const lead = c.done.stone ? h.limit : clamp(travel + 18, 12, h.limit);
  const [tx, tz] = h.trail(lead), distance = Math.hypot(tx - p[0], tz - p[2]);
  const waiting = distance < 1.2 && Math.abs(b.speed) < 1.2;
  const watch = waiting && h.distance < 30;
  const yaw = watch ? Math.atan2(b.x - p[0], p[2] - b.z)
    : distance > .75 ? Math.atan2(tx - p[0], p[2] - tz) : h.yaw;
  const turn = wrap(yaw - h.yaw);
  h.yaw += clamp(turn * 5, -2.85, 2.85) * dt;
  const pace = waiting ? 0 : Math.min(distance * 2.25, 34) * smoothstep(1.54, .26, Math.abs(turn));
  h.speed = damp(h.speed, pace, 5, dt);
  h.stride += h.speed * dt * (1.03 - .41 * smoothstep(5, 25, h.speed));
  h.bow = damp(h.bow, waiting ? (.55 + .46 * Math.cos(h.age * 1.15)) * (watch ? .47 : 1.35) : .15, 3, dt);
  p[0] += Math.sin(h.yaw) * h.speed * dt;
  p[2] -= Math.cos(h.yaw) * h.speed * dt;
  p[1] = c.footing(p[0], p[2]);
  if (!c.done.stone || b.form !== 'human' || c.hart || c.bell || c.herd) return;
  if (h.distance > 52) h.renewed = false;
  if (!h.renewed && h.distance < 9 && c.hero.health < c.hero.max && Math.abs(p[1] - b.y) < 5) {
    h.renewed = true;
    c.hero.health = c.hero.max;
    c.hero.flare = 1;
    say(c.hero, 'A heart remembered');
    emit('unseal', { pos: b.pos });
  }
}
