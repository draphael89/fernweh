// The Bell of Morrow. A pair of hands tracks then commits to a patch of
// ground. The bell itself tolls outward. A heavy answer interrupts the
// intake of breath before a toll. Everything can be read from the pose.
import { clamp, damp, smoothstep, wrap } from '../core/math.js';
import { rawDistance, counter, wound } from './hart.js';

export function createBell({ site, hero, emit, ground }) {
  const [x, , z] = site.pos;
  const pos = [x, ground(x, z), z];
  const a = {
    life: 18, hearts: 18, active: false, pos, yaw: site.spot.heading + Math.PI, distance: 0,
    phase: 'sleep', age: 0, time: 0, tolls: 0, hand: 1, stage: 0, cycle: 0,
    flash: 0, red: 0, exposed: 0, rise: 0, dial: 0, reach: 0, open: 0,
    mark: null, wave: null, tell: '', window: false, timing: 0, guarded: true, damage,
  };
  let next = 'pair', strikes = 0, count = 0, pause = 0;
  function change(phase) {
    a.phase = phase;
    a.time = 0;
    a.timing = 0;
    a.tell = '';
    a.window = false;
    a.guarded = phase !== 'open';
    a.wave = a.mark = null;
  }
  function say(line) {
    hero.last = line;
    hero.feedback = 0.78;
  }
  function open(duration) {
    change('open');
    pause = duration;
    emit('unseal', { pos });
  }
  function wind(kind, wait) {
    change('rise');
    next = kind;
    pause = wait;
    emit('belfry', { pos });
  }
  function damage(power, flare) {
    if (!a.active || !a.hearts) return;
    const interrupt = a.phase === 'draw' && (flare || power > 1);
    if (a.guarded && !interrupt) {
      emit('shell', { pos });
      say(a.phase === 'draw' ? 'Charge a heavy blow' : 'The bell is sealed');
      return;
    }
    const lost = interrupt ? 1 : power;
    a.hearts = Math.max(0, a.hearts - lost);
    a.flash = 1;
    if (!a.hearts) {
      change('fall');
      emit('fell', { pos });
      return;
    }
    emit('rend', { pos, power: lost });
    if (a.hearts <= 6 && a.stage < 2) {
      a.stage = 2;
      wind('triple', 1.12);
    } else if (a.hearts <= 12 && a.stage < 1) {
      a.stage = 1;
      wind('toll', 1.26);
    } else if (interrupt) {
      open(2.4);
      say('The note shatters');
      emit('reflect', { pos });
    } else say(lost > 1 ? 'Heart pierced' : '');
  }
  function hand() {
    change('hand');
    a.hand = strikes % 2 ? -1 : 1;
    emit('cry', { pos });
  }
  function toll() {
    change('toll');
    a.tolls++;
    a.wave = { radius: 0, hit: false };
    emit('toll', { pos });
  }
  function enter() {
    if (next === 'toll') {
      count = 2;
      toll();
    } else if (next === 'draw') {
      change('draw');
      emit('inhale', { pos });
    } else {
      strikes = next === 'triple' ? 3 : 2;
      hand();
    }
  }
  function strike(b) {
    const duration = a.stage === 2 ? 1.18 : 1.51;
    const left = duration - a.time;
    a.timing = clamp(a.time / duration);
    if (left > 0.5 || !a.mark) a.mark = { pos: [b.x, ground(b.x, b.z), b.z], hit: false, age: 0 };
    const m = a.mark;
    if (left > 0) {
      a.tell = 'hand';
      a.window = left < 0.36;
      return;
    }
    m.age = -left;
    a.tell = '';
    a.window = false;
    if (!m.hit) {
      m.hit = true;
      const d = rawDistance(b, m.pos);
      if (hero.roll < 0.38 && d < 8) counter(hero, b, emit);
      else if (d < 3.24) wound(hero, b, emit);
      emit('starfall', { pos: m.pos });
    }
    if (m.age < 0.46) return;
    if (--strikes > 0) hand();
    else if (a.stage === 2) wind('toll', 0.87);
    else open(2.61);
  }
  function shock(b) {
    const wave = a.wave;
    const speed = a.stage === 2 ? 27 : 22;
    wave.radius = a.time * speed;
    const d = a.distance - wave.radius;
    a.window = !wave.hit && d < speed * .43;
    a.tell = wave.hit ? '' : 'shock';
    a.timing = clamp(1 - d / 29);
    if (d < 0.55 && !wave.hit) {
      wave.hit = true;
      a.window = false;
      if (!b.airborne || b.y - ground(b.x, b.z) < 0.4) wound(hero, b, emit);
      else {
        counter(hero, b, emit);
        say('Over the wave');
      }
    }
    if (wave.radius < 39) return;
    if (--count > 0) toll();
    else if (a.stage === 2 && !a.cycle) {
      a.cycle++;
      wind('draw', 0.55);
    } else open(2.84);
  }
  function advance(dt, b, call) {
    a.time += dt;
    a.age += dt;
    pos[1] = ground(x, z);
    a.distance = rawDistance(b, pos);
    a.flash = Math.max(0, a.flash - dt * 4.45);
    const face = Math.atan2(b.x - x, z - b.z);
    a.yaw += clamp(wrap(face - a.yaw) * 6, -3, 3) * dt;
    if (!a.active && ((call && a.distance < 30) || a.distance < 10)) {
      a.active = true;
      wind('pair', 1.42);
    }
    if (a.active && a.hearts && a.distance > 42) {
      a.active = false;
      a.hearts = a.life;
      a.stage = a.cycle = 0;
      change('sleep');
    }
    switch (a.phase) {
      case 'rise':
        a.timing = clamp(a.time / pause);
        a.tell = next === 'toll' ? 'lift' : next === 'draw' ? 'breath' : 'raise';
        if (a.time >= pause) enter();
        break;
      case 'hand': strike(b); break;
      case 'toll': shock(b); break;
      case 'draw':
        a.tell = 'draw';
        a.timing = clamp(a.time / 2.45);
        if (a.time >= 2.45) {
          count = 2;
          toll();
        }
        break;
      case 'open':
        if (a.time > pause) {
          a.cycle++;
          const kind = a.cycle % 2 ? 'draw' : a.stage === 2 ? 'triple' : 'pair';
          wind(kind, 1.06);
        }
        break;
    }
    const open = a.phase === 'open', down = a.phase === 'fall';
    a.red = damp(a.red, a.tell && a.tell !== 'draw' ? 1 : 0, 7, dt);
    a.open = damp(a.open, open || down ? 1 : a.phase === 'draw' ? 0.68 : 0, 6, dt);
    a.exposed = damp(a.exposed, open || a.phase === 'draw' ? 1 : 0, 8, dt);
    const high = a.phase === 'rise' ? 1 : a.phase === 'toll' ? smoothstep(0.34, 1.42, a.time) : 0;
    a.rise = damp(a.rise, high, high ? 5.2 : 18, dt);
    a.reach = damp(a.reach, a.phase === 'hand' ? (a.mark?.hit ? -0.72 : 1) : 0, 12, dt);
    a.dial += dt * (0.2 + a.red * 1.6 + a.timing * 0.54 + a.open * 0.5);
  }
  return { state: a, advance };
}
