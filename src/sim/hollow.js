// The thing that takes a song. Its wings are closed around the heart during an
// attack. A call aimed into the open heart cuts it. Rolling through an attack
// sends the blow back. Turning out of its path also works, but does no damage.
import { clamp, damp, lerp, smoothstep, V, wrap } from '../core/math.js';
import { forwardOf } from './flight.js';

const up = [0, 1, 0];
const right = yaw => [Math.cos(yaw), 0, Math.sin(yaw)];
const heading = b => forwardOf(b.yaw, b.pitch);
const DURATIONS = { arrive: 2.85, open: 2.65, warn: 1.35, rush: 0.9, pass: 1.85, scatter: 1.8, hush: 2.5, echo: 1.95 };
const GOLD = 0.61; // seconds from a fresh roll to the end of the counter

export function createHollow({ body, elder, surface, emit, haunt = null, capacity = 3, health = capacity, oath = null, echo = false }) {
  const at = (b, forward, across, lift) => {
    const p = V.mad(V.mad(b.pos, heading(b), forward), right(b.yaw), across);
    p[1] = Math.max(p[1] + lift, surface(p[0], p[2]) + 13);
    return p;
  };
  const life = haunt ? 6 : elder ? 12 : 3;
  const h = {
    elder, life, hearts: life, feathers: health, capacity, ward: 0, phase: 'arrive', age: 0, time: 0, cycle: 0, side: 1,
    pos: at(body, 240, -98, 65), facing: V.scale(heading(body), -1), bank: 0, wing: 0,
    red: 0, open: 0, aimed: false, ready: false, hit: 0, sting: 0, counter: 0, power: 0,
    haunt, follow: false, shot: null, dart: null, volley: haunt === 'spire', last: '', feedback: 0, result: null, rolling: false, timing: 0,
    heard: false, returned: false, broken: false,
  };
  let rollAge = 5, recovery = 0, buffer = 0, spent = false;
  let approach = body.yaw, height = body.pitch;
  let launch, mark, exit, caught, double = false;
  const enter = phase => {
    h.phase = phase;
    h.time = 0;
  };
  const report = (name, pos, text = '') => {
    if (text) { h.last = text; h.feedback = 0.85; }
    emit(name, { pos, elder, hearts: h.hearts, power: h.shot?.power || 1 });
  };

  function cut(power) {
    h.hearts = Math.max(0, h.hearts - power);
    h.hit = 1;
    if (!h.hearts) {
      enter('scatter');
      h.dart = null;
      report('break', h.pos);
    } else report('cut', h.pos, power > 1 ? 'Heart pierced' : 'Heart struck');
  }

  function fire(b) {
    const hit = h.ready && h.aimed;
    const target = hit ? h.pos : V.mad(b.pos, heading(b), 134);
    h.shot = {
      start: [...b.pos], end: target, time: 0, duration: clamp(V.dist(b.pos, target) / 510, 0.09, 0.33),
      hit, power: hit && (b.speed >= 68 || h.power > 0) ? 2 : 1,
    };
    if (hit) {
      spent = true;
      h.power = 0;
    }
    recovery = 0.55;
    report('strike', b.pos, hit ? '' : h.ready ? 'Aim into its heart' : 'Its wings are shut');
  }

  function arm(b) {
    // Lock a point in space once, never home in on the player after release.
    // The elder alternates a diving pass with a faster, ranged attack.
    launch = [...h.pos];
    mark = V.mad(b.pos, heading(b), b.speed * h.impact);
    exit = V.mad(mark, V.norm(V.sub(mark, launch)), 55);
    exit[1] += 24;
    caught = false;
    enter('rush');
    report('dive', launch);
  }

  function wound(b) {
    h.sting = 1;
    h.feathers--;
    report('wound', b.pos, 'A feather lost');
    if (!h.feathers) h.result = 'taken';
  }

  function impact(b) {
    if (caught) return;
    caught = true;
    const miss = V.dist(mark, b.pos);
    if (h.ward > 0 || (rollAge < GOLD && miss < 24)) {
      const warded = h.ward > 0;
      h.ward = 0;
      h.counter = 1;
      h.power = 5;
      report('reflect', b.pos, 'Turned back');
      cut(warded && oath === 'thorn' ? 2 : 1);
      h.last = 'Turned back';
      if (echo && !warded && h.feathers < capacity) {
        h.feathers++;
        echo = false;
        report('unseal', b.pos, 'Echo restored a heart');
      }
    } else if (miss > (h.volley ? 7 : 10)) {
      report('evade', b.pos, 'Clear');
    } else wound(b);
  }

  // At the turn of the fight the elder steals the calf's call. The two
  // lessons meet here: silence under the red gaze, then answer the gold.
  // Missing this exchange costs one feather at most. The fight continues.
  function answer(b, held) {
    buffer = 0;
    if (h.phase === 'hush') {
      if (held && h.time > 0.84 && !h.broken) {
        h.broken = true;
        wound(b);
      }
      if (h.time >= DURATIONS.hush) {
        enter('echo');
        report('answer', h.pos);
      }
      return;
    }
    const fraction = clamp(h.time / DURATIONS.echo);
    h.dart = V.lerp(h.pos, b.pos, fraction);
    h.dart[1] += 9 * Math.sin(fraction * Math.PI);
    if (held && !h.broken) {
      h.returned = true;
      h.counter = 1;
      h.feathers = Math.min(capacity, h.feathers + 1);
      h.dart = null;
      report('reflect', b.pos);
      cut(2);
      h.last = 'The calf sings with you';
    } else if (fraction >= 1 || h.broken) {
      h.dart = null;
      if (!h.broken) wound(b);
    } else return;
    // In the silence the mother has closed the distance. A dart and
    // then the body itself, before the heart opens again.
    if (h.phase === 'scatter' || h.result) return;
    h.cycle++;
    double = h.volley = true;
    enter('warn');
    report('cry', h.pos);
  }

  function move(dt, b) {
    approach += wrap(b.yaw - approach) * (1 - Math.exp(-dt * 2.2));
    height = damp(height, b.pitch, 2.7, dt);
    const t = h.time, stage = h.phase;
    h.wing += dt * (stage === 'warn' ? 5.7 : stage === 'rush' ? 2 : 3.25);
    h.impact = h.volley ? 0.72 : DURATIONS.rush;

    // A sweeping approach with inertia. The body has to come round to meet a
    // turn. Only the last part of a stoop is committed to a straight line.
    const aim = { pos: b.pos, yaw: approach, pitch: height };
    const bank = Math.sin(h.age * 1.42) * 0.16;
    const facing = V.norm(V.sub(b.pos, h.pos));
    if (stage !== 'rush' && stage !== 'pass' && stage !== 'scatter') {
      h.facing = V.norm(V.lerp(h.facing, facing, 1 - Math.exp(-dt * 6)));
    }
    const track = (pos, speed) => {
      const d = V.dist(pos, h.pos);
      h.pos = V.lerp(h.pos, pos, Math.min(1 - Math.exp(-dt * 6), dt * speed / Math.max(0.01, d)));
    };
    if (stage === 'arrive') {
      const u = smoothstep(0, DURATIONS.arrive, t);
      track(at(aim, lerp(220, 92, u), lerp(-98, 21, u), lerp(64, 12, u)), b.speed + 91);
      h.bank = -0.62 * (1 - u) + bank;
      if (t >= DURATIONS.arrive) enter('open');
    } else if (stage === 'open') {
      const u = clamp(t / DURATIONS.open);
      // In open sky the isle hunters sweep wider. A bank can catch one
      // before it crosses the nose. Above the beacons they fire in pairs.
      const across = h.side * (haunt === 'isles' ? 62 : elder ? 34 : 23) * Math.cos(u * Math.PI);
      track(at(aim, 92 + 15 * Math.cos(h.age), across, 12 + Math.sin(h.age * 2.1) * 6 + h.hit * 11), b.speed + 86);
      h.bank = damp(h.bank, bank - h.side * 0.33 * Math.sin(Math.PI * u) + 0.6 * h.hit, 5, dt);
      if ((t >= DURATIONS.open || (spent && !h.shot && h.hit < 0.1)) && !h.shot) {
        enter('warn');
        report('cry', h.pos);
      }
    } else if (stage === 'hush' || stage === 'echo') {
      track(at(aim, 91 + 17 * Math.cos(t * 2), 7 * Math.sin(h.age), 9), b.speed + 115);
      h.bank = damp(h.bank, 0, 4, dt);
    } else if (stage === 'warn') {
      const u = smoothstep(0, DURATIONS.warn, t);
      track(at(aim, Math.max(75, b.speed * 1.24) + 16 * u, -h.side * lerp(19, 4, u), 16 + u * 5), b.speed + 100);
      h.bank = damp(h.bank, 0, 6, dt);
      if (t >= DURATIONS.warn) arm(b);
    } else if (stage === 'rush') {
      const u = clamp(t / h.impact);
      const p = V.lerp(launch, mark, u);
      p[1] += (h.volley ? 2 : 6) * Math.sin(u * Math.PI);
      if (h.volley) {
        h.dart = p;
        track(at(aim, 107, -h.side * 18, 21), b.speed + 45);
      } else {
        h.pos = p;
        h.bank = h.side * u * 0.52;
      }
      if (t >= h.impact) {
        h.dart = null;
        impact(b);
        if (h.phase !== 'scatter') {
          if ((haunt === 'spire' || double) && !h.follow) {
            double = false;
            h.follow = true;
            h.volley = false;
            enter('warn');
            report('cry', h.pos);
          } else enter('pass');
        }
      }
    } else if (stage === 'pass') {
      const u = clamp(t / DURATIONS.pass);
      const forward = h.volley ? 110 : lerp(-22, 103, smoothstep(0.08, 0.98, u));
      const across = -h.side * (21 + (h.volley ? 14 : 66) * Math.sin(Math.PI * u));
      const flyby = at(aim, forward, across, 12 + Math.sin(Math.PI * u) * 25);
      if (!h.volley && t < 0.24) h.pos = V.lerp(mark, exit, t / 0.24);
      else track(flyby, b.speed + 172);
      h.bank = damp(h.bank, bank + h.side * Math.sin(Math.PI * u), 7, dt);
      h.facing = V.norm(V.lerp(h.facing, facing, 1 - Math.exp(-dt * 5)));
      if (u >= 1) {
        h.side *= -1;
        h.cycle++;
        h.follow = false;
        h.volley = haunt ? haunt === 'spire' : elder && h.cycle % 2 === 1;
        spent = false;
        if (elder && !haunt && h.hearts <= h.life / 2 && !h.heard) {
          h.heard = true;
          h.volley = true;
          enter('hush');
          report('watch', h.pos);
        } else enter('open');
      }
    } else if (stage === 'scatter') {
      h.pos = V.mad(h.pos, up, dt * 14);
      if (t >= DURATIONS.scatter) h.result = 'won';
    }
    if (h.phase !== 'rush' && h.phase !== 'pass') {
      h.pos[1] = Math.max(h.pos[1], surface(h.pos[0], h.pos[2]) + 7);
    }
  }

  function advance(dt, b, press, rolled, held = press) {
    if (h.result) return;
    h.time += dt;
    h.age += dt;
    h.hit = Math.max(0, h.hit - dt * 3.3);
    h.sting = Math.max(0, h.sting - dt * 1.55);
    h.counter = Math.max(0, h.counter - dt * 1.6);
    h.power = Math.max(0, h.power - dt);
    h.ward = Math.max(0, h.ward - dt);
    h.feedback = Math.max(0, h.feedback - dt);
    rollAge = rolled ? 0 : rollAge + dt;
    recovery -= dt;
    buffer = press ? 0.19 : Math.max(0, buffer - dt);
    move(dt, b);
    if (h.phase === 'hush' || h.phase === 'echo') answer(b, held);
    h.rolling = h.phase === 'rush' && h.time >= h.impact - GOLD;
    h.timing = h.phase === 'warn' ? h.time / (DURATIONS.warn + h.impact)
      : h.phase === 'rush' ? (DURATIONS.warn + h.time) / (DURATIONS.warn + h.impact)
        : h.phase === 'hush' || h.phase === 'echo' ? h.time / DURATIONS[h.phase] : 0;
    h.red = damp(h.red, ['warn', 'rush', 'hush'].includes(h.phase) ? 1 : 0, 10, dt);
    h.ready = h.phase === 'open' && !spent;
    h.open = damp(h.open, h.ready || h.shot?.hit || h.phase === 'echo' ? 1 : 0, 10, dt);
    const delta = V.sub(h.pos, b.pos);
    h.aimed = h.ready && V.dot(heading(b), V.norm(delta)) > (elder ? 0.935 : 0.875)
      && V.len(delta) < 230 && !occluded(b.pos, h.pos, surface);
    // A press just before the wings part should land. Holding a single call
    // through several passages will never win a fight.
    if (buffer > 0 && !h.shot && recovery <= 0 && h.phase !== 'scatter') {
      if (h.ready || buffer < dt * 1.1 || (h.phase === 'open' && spent)) {
        buffer = 0;
        fire(b);
      }
    }
    if (h.shot) {
      const shot = h.shot;
      if (shot.hit) shot.end = h.pos;
      shot.time += dt;
      if (shot.time >= shot.duration) {
        h.shot = null;
        if (shot.hit) cut(shot.power);
      }
    }
  }

  function ward() {
    if (h.phase !== 'warn' && h.phase !== 'rush') return false;
    h.ward = oath === 'mercy' ? 2.35 : 1.35;
    return true;
  }
  return { state: h, advance, ward };
}

function occluded(a, b, ground) {
  for (let i = 1; i < 8; i++) {
    const p = V.lerp(a, b, i / 8);
    if (p[1] < ground(p[0], p[2])) return true;
  }
  return false;
}
