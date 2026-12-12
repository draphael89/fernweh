// The dragon on the Red Mountain is pinned by a star. The three breaks
// expose it for a few seconds. The encounter uses the same poses, mouth,
// clip events and advancing cone of fire as the creature on screen.
import { clamp, damp, lerp, Q, smoothstep, V, wrap } from '../core/math.js';
import { counter, rawDistance, wound } from './hart.js';

const CLIP = { bound: 'stand', rise: 'hover', flame: 'fire', tail: 'tailswipe', jaws: 'bite', open: 'hover', loose: 'flap' };
const facing = (a, b) => Math.atan2(b[0] - a[0], a[2] - b[2]);

// Signed clearance of the body from the part of the flame that has arrived.
// A flat test against a circle on the ground would miss a horse jumping
// through it, and hurt a runner who had already passed behind the head.
function clearance(p, { a, b, ra, rb }) {
  const d = V.sub(b, a);
  const t = clamp(V.dot(V.sub(p, a), d) / Math.max(.01, V.dot(d, d)));
  return V.dist(V.mad(a, d, t), p) - lerp(ra, rb, t);
}

export function createWyrm({ site, rig, ground, hero, emit, free = false }) {
  const origin = site.pos, height = origin[1];
  const scale = .86, rest = height - rig.ground * scale;
  let yaw = site.spot.heading + Math.PI;
  const actor = {
    pos: [origin[0], rest, origin[2]], quat: Q.euler(yaw, 0, 0), clip: 'stand', time: 0, clock: 0,
    scale, hurt: 0, ash: free ? 0 : 1, mix: 1, from: null, aimAt: null, aimWeight: 1,
  };
  const a = {
    actor, pos: [...origin], life: 18, hearts: free ? 0 : 18, active: false,
    phase: 'bound', time: 0, distance: 0, cycle: 0, tell: '', window: false, timing: 0,
    mark: null, wave: null, star: null, flash: 0, damage,
  };
  let spent = false, launched = false, locked = null;
  let home = [...actor.pos], reach = null, minimum = 12, pitch = 0, turn = 0;
  const body = b => [b.x, ground(b.x, b.z) + 1, b.z];
  const face = (p, dt) => { yaw += clamp(wrap(facing(actor.pos, p) - yaw) * 6, -2.4, 2.4) * dt; };
  const cue = text => { hero.last = text; hero.feedback = .88; };

  function enter(phase) {
    a.phase = phase;
    a.time = a.timing = 0;
    a.mark = a.wave = locked = reach = null;
    a.tell = '';
    a.window = spent = launched = false;
    home = [...actor.pos];
    turn = yaw;
    actor.from = { clip: actor.clip, time: actor.time };
    actor.clip = CLIP[phase];
    actor.mix = actor.time = 0;
    if (phase === 'rise') emit('bellow', { pos: actor.pos });
    if (phase === 'tail' || phase === 'jaws') emit('snarl', { pos: actor.pos });
    if (phase === 'flame') emit('inhale', { pos: actor.pos });
    if (phase === 'open') emit('unseal', { pos: a.pos });
  }

  function damage(power, burst, falling) {
    if (!a.hearts) return;
    if (a.phase === 'bound' && falling) {
      a.active = true;
      enter('rise');
    } else if (a.phase !== 'open' || !(falling || burst || power >= 2)) {
      emit('shell', { pos: a.pos });
      cue(a.phase === 'open' || !a.active ? 'Call down a star' : 'The star is closed');
      return;
    }
    const before = a.hearts;
    a.hearts = Math.max(minimum, a.hearts - power);
    actor.hurt = a.flash = 1;
    emit(a.hearts ? 'rend' : 'fell', { pos: a.pos, power: before - a.hearts });
    if (!a.hearts) {
      enter('loose');
      a.active = false;
    } else if (a.hearts === minimum) {
      minimum -= 6;
      enter('rise');
    } else cue('The star cracks');
  }

  // A rolling dodge is safe for one pass. Stand inside a jet and the
  // initial hit cannot tick down the entire health bar.
  function contact(b) {
    if (spent) return;
    spent = true;
    a.window = false;
    if (hero.roll < .38) counter(hero, b, emit);
    else wound(hero, b, emit);
  }

  function sight(dt, b, lockAt, hitAt, radius, rate = 1) {
    if (!locked) {
      const p = body(b);
      face(p, dt);
      if (actor.time >= lockAt) locked = p;
      a.mark = { pos: p, radius };
    }
    actor.aimAt = a.mark.pos;
    a.timing = clamp(actor.time / hitAt);
    a.window = !spent && actor.time >= hitAt - .36 * rate && actor.time < hitAt + .04;
  }

  function fire(dt, b, clip) {
    const { active, recover } = clip.events;
    // The accelerating front reaches the close end of the shelf after
    // about a tenth of a second. This cue leads the actual cone contact.
    const hit = active + clamp((a.distance - 10) / 135, .09, .7);
    a.tell = spent || actor.time >= recover ? '' : 'fire';
    sight(dt, b, active - .55, hit, 4.8);
    if (!launched && actor.time >= active) {
      launched = true;
      emit('furnace', { pos: a.pos });
    }
    if (actor.time >= clip.seconds) enter('open');
  }

  // Lock the jaw's destination before the lunge. The skull is driven by
  // the bite clip, so the collision is tested at the teeth, not the root.
  function bite(dt, b, clip) {
    const { hit, recover } = clip.events;
    a.tell = spent || actor.time >= recover ? '' : 'bite';
    sight(dt, b, hit - .36, hit - .085, 4.9, .75);
    if (locked) {
      const p = locked;
      reach ??= [p[0] - Math.sin(yaw) * 21.5, p[1] + 8, p[2] + Math.cos(yaw) * 21.5];
      const extend = smoothstep(hit - .36, hit, actor.time) * (1 - smoothstep(recover, clip.seconds, actor.time));
      actor.pos = V.lerp(home, reach, extend);
      // Commit the skull to the bite clip. Trying to track a target
      // already inside its jaws turns the neck back on itself.
      pitch = -.34 * extend;
      actor.aimWeight = 1 - extend;
      if (!launched && actor.time > clip.events.active) {
        launched = true;
        emit('lunge', { pos: a.pos });
      }
    }
    if (actor.time >= clip.seconds) enter('tail');
  }

  function sweep(b, clip) {
    const hit = clip.events.hit;
    const radius = Math.max(0, (a.time - hit) * 29);
    const delta = rawDistance(b, origin) - radius;
    const left = Math.max(0, hit - a.time) + delta / 29;
    a.timing = clamp(1 - left / (hit + rawDistance(b, origin) / 29));
    a.tell = spent ? '' : 'shock';
    a.window = !spent && left < .41;
    actor.aimAt = null;
    if (a.time < hit) return;
    if (!a.wave) {
      a.wave = { pos: origin, radius: 0 };
      emit('quake', { pos: origin });
    }
    a.wave.radius = radius;
    if (!spent && delta < .8) {
      spent = true;
      a.window = false;
      if (b.airborne && b.y - ground(b.x, b.z) > .4) counter(hero, b, emit);
      else wound(hero, b, emit);
    }
    if ((spent && left < -.33 && a.time > clip.seconds) || radius > 86) enter('flame');
  }

  function advance(dt, b) {
    a.time += dt;
    actor.time += dt * (a.phase === 'jaws' ? .75 : 1);
    actor.clock += dt;
    actor.mix = Math.min(1, actor.mix + dt / .32);
    a.flash = actor.hurt = Math.max(0, actor.hurt - dt * 3.8);
    const clip = rig.clips[actor.clip];
    if (actor.from) actor.from.time += dt;
    if (a.phase === 'bound') {
      actor.aimAt = b.pos;
      if (rawDistance(b, origin) < 94) face(b.pos, dt * .3);
    } else if (a.phase === 'rise') {
      const t = smoothstep(0, 1.5, a.time);
      actor.pos = V.lerp(home, [origin[0], height + 13, origin[2]], t);
      face(b.pos, dt);
      actor.aimAt = b.pos;
      if (a.time >= 1.65) enter(a.hearts > 12 ? 'flame' : a.hearts > 6 ? 'tail' : 'jaws');
    } else if (a.phase === 'flame') fire(dt, b, clip);
    else if (a.phase === 'jaws') bite(dt, b, clip);
    else if (a.phase === 'tail') sweep(b, clip);
    else if (a.phase === 'open') {
      face(b.pos, dt);
      actor.aimAt = b.pos;
      actor.pos[1] = damp(actor.pos[1], height + 10.8, 3, dt);
      if (a.time >= 3.35) { a.cycle++; enter('rise'); }
    } else if (a.phase === 'loose') {
      const t = a.time, speed = smoothstep(.22, 3.6, t);
      actor.aimAt = null;
      if (!free) actor.ash = smoothstep(1.28, .08, t);
      // A banking climb away from the rim, over the valley.
      yaw = turn + 2.78 * smoothstep(.16, 2.67, t);
      actor.pos[0] += dt * 58 * speed * Math.sin(yaw);
      actor.pos[1] += dt * (9 * smoothstep(0, .68, t) + 7 * speed);
      actor.pos[2] -= dt * 58 * speed * Math.cos(yaw);
    }
    const bank = a.phase === 'loose' ? .51 * Math.sin(Math.PI * smoothstep(.12, 3.3, a.time)) : 0;
    actor.quat = Q.euler(yaw, a.phase === 'loose' ? smoothstep(0, 3, a.time) * .24 : pitch, bank);
    const { mouth, cone } = rig.sample(actor);
    a.star = mouth;
    a.pos = [mouth[0], mouth[1] - 2.25, mouth[2]];
    a.distance = rawDistance(b, a.pos);
    if (a.phase === 'flame' && cone && clearance(b.pos, cone) < .85) contact(b);
    if (a.phase === 'jaws' && Math.abs(actor.time - clip.events.hit) < .085 && V.dist(b.pos, mouth) < 5.1) contact(b);
  }
  if (free) enter('loose');
  return { state: a, advance };
}
