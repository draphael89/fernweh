// The traveller on four legs: walking, trotting, cantering and galloping, leaping, wading
// and swimming, with only so much wind in their chest. Footfalls follow the one table in
// gaits.js, so what is heard and seen is the same beat.
import { clamp, damp, lerp, smoothstep } from '../core/math.js';
import { GAITS, LEGS, gaitFor, strideFor } from './gaits.js';

export const PACE = { back: -1.1, creep: 1.35, walk: 1.7, trot: 4.4, canter: 8.4, gallop: 18.5, swim: 3.0 };
const GRAVITY = 17, LEAP = 5.8;
const SPENT = 17;                 // seconds of flat-out gallop in a full chest
const STEEP = 1.6;                // the most a stride climbs for each metre it covers
const STRIDE = 0.45;              // the least distance a climb is judged over, however slow
const SEES = 0.34;                // seconds ahead it minds a face or a trunk, and starts round it
const EARLY = 0.15, LATE = 0.12;  // how soon before landing, or after the edge, a leap still takes
const HELD = 0.74, CUT = 1.3;     // gravity on the way up with the leap held, or let go
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createMount(land) {
  const m = {
    x: 0, y: 0, z: 0, vy: 0, heading: 0, speed: 0, gait: 'stand', phase: 0, lean: 0, turn: 0,
    anim: 'idle', t: 0, onGround: true, swimming: false, wading: 0, crouch: false, surface: 'grass', slope: 0,
    wind: 1, winded: false, busy: 0, busyAnim: null, held: 0, still: 0, braced: false, events: [], prev: null,
    asked: 0,           // a leap asked for and not yet taken
    footing: 0,         // how long since leaving the ground a leap still counts
    leapt: false,       // in the air because it jumped, not because the ground fell away
    stagger: 0,         // speed a hard landing has still to take
  };
  const ground = (x, z) => land.heightAt(x, z);
  const snapshot = () => ({ x: m.x, y: m.y, z: m.z, heading: m.heading, speed: m.speed, phase: m.phase, lean: m.lean, turn: m.turn });

  function surfaceAt(x, z, h) {
    if (h < 0.15) return 'water';
    if (land.cutAt?.(x, z) > 0.2) return 'rock';
    const info = land.infoAt(x, z);
    if (info.temp < 0.3 || h > 1500) return 'snow';
    if (h < 4.5) return 'sand';
    if (Math.hypot(ground(x + 2, z) - ground(x - 2, z), ground(x, z + 2) - ground(x, z - 2)) / 4 > 0.7) return 'rock';
    if (info.temp > 0.66 && info.moist < 0.5) return 'sand';
    return info.moist > 0.62 ? 'forest' : 'grass';
  }

  function place({ x, z, heading = m.heading, speed = 0 }) {
    const h = ground(x, z);
    // Pulling back to land means halting, not backing off, until the rein is let go.
    Object.assign(m, { x, z, y: Math.max(h, -1.3), vy: 0, heading, speed, onGround: h >= -1.3, swimming: h < -1.3, busy: 0, held: speed > 6 ? 2 : 0, still: 0, turn: 0, lean: 0, braced: speed < 0.5, asked: 0, footing: 0, leapt: false, stagger: 0 });
    m.gait = gaitFor(speed, speed > 11 ? 'gallop' : speed > 6 ? 'canter' : speed > 2.7 ? 'trot' : 'stand');
    m.prev = snapshot();
  }

  // A moment given to something else: reading with the head down, calling, reeling.
  function hold(anim, seconds) {
    m.busy = seconds;
    m.busyAnim = anim;
  }

  function setAnim(a) {
    if (m.anim !== a) {
      m.anim = a;
      m.t = 0;
    }
  }

  // Whether going that way asks more than a stride can climb. Judged over a stride's length
  // at least, so that creeping at a face gets no further up it than charging it.
  const tooSteep = (x, z) => {
    const d = Math.hypot(x - m.x, z - m.z) || 1e-6, far = Math.max(d, STRIDE);
    const there = ground(m.x + ((x - m.x) / d) * far, m.z + ((z - m.z) / d) * far);
    return there - Math.max(ground(m.x, m.z), -1.3) > far * STEEP && there > m.y + 0.1;
  };

  // Which hand a face already falls away on: +1 to the right. Turning that way only makes
  // it more so, so the choice never dithers.
  function falls(x, z) {
    const gx = ground(x + 0.6, z) - ground(x - 0.6, z), gz = ground(x, z + 0.6) - ground(x, z - 0.6);
    return gx * -Math.cos(m.heading) - gz * Math.sin(m.heading) >= 0 ? 1 : -1;
  }

  // A face or a body seen coming: how near it is (0..1) and which hand goes round it.
  function mind(blockers) {
    const look = m.speed * SEES;
    const seen = { near: 0, side: 0, room: Infinity };
    if (look < 1.2 || !m.onGround) return seen;
    const fx = Math.sin(m.heading), fz = -Math.cos(m.heading);
    for (const u of [0.3, 0.6, 1]) {
      const x = m.x + fx * look * u, z = m.z + fz * look * u;
      if (ground(x, z) - ground(x - fx * STRIDE, z - fz * STRIDE) <= STRIDE * STEEP) continue;
      Object.assign(seen, { near: 1 - u * 0.6, side: falls(x, z), room: look * u * 0.7 });
      break;
    }
    for (const b of blockers) {
      if (b.y !== undefined && Math.abs(b.y - m.y) > (b.ry ?? b.r) + 2.4) continue;
      const dx = b.x - m.x, dz = b.z - m.z, min = b.r + 0.6;
      const along = dx * fx + dz * fz, across = dx * -fz + dz * fx;
      if (along <= 0 || along > look + min || Math.abs(across) >= min) continue;
      const near = (1 - along / (look + min * 2)) * (1 - 0.4 * Math.abs(across) / min);
      if (near > seen.near) Object.assign(seen, { near, side: across > 0 ? -1 : 1 });
    }
    return seen;
  }

  // The part of a step that does not go into the face ahead: along it, not up it.
  function alongFace(dx, dz) {
    const x = m.x + dx, z = m.z + dz;
    const gx = ground(x + 0.6, z) - ground(x - 0.6, z), gz = ground(x, z + 0.6) - ground(x, z - 0.6);
    const g = Math.hypot(gx, gz);
    if (g < 1e-4) return [0, 0];
    const into = Math.max(0, (dx * gx + dz * gz) / g);
    const sx = dx - (gx / g) * into, sz = dz - (gz / g) * into;
    return Math.hypot(sx, sz) < 1e-5 || tooSteep(m.x + sx, m.z + sz) ? [0, 0] : [sx, sz];
  }

  // cmd: x, y relative to the eyes; run (gallop), jump, lift (the leap held), crouch (creep), sing.
  function update(dt, cmd, camYaw, blockers = []) {
    m.prev = snapshot();
    m.t += dt;
    m.busy = Math.max(0, m.busy - dt);
    m.crouch = !!cmd.crouch && m.onGround && !m.swimming;
    let ix = cmd.x || 0, iy = cmd.y || 0;
    if (m.busy > 0) ix = iy = 0;
    if (m.braced) {
      if (iy < -0.3) ix = iy = 0;
      else m.braced = false;
    }
    const push = Math.min(1, Math.hypot(ix, iy));
    const going = push > 0.18;
    m.held = going ? m.held + dt : 0;

    // What the rider asks.
    const backing = going && iy < -0.7 && Math.abs(ix) < 0.45 && m.speed < 1.0;
    let want = 0;
    if (backing) want = PACE.back;
    else if (going) {
      if (m.crouch) want = PACE.creep;
      else if (cmd.run && !m.winded) want = PACE.gallop;
      else want = push < 0.55 ? PACE.walk : m.held < 1.1 && m.speed < 5 ? PACE.trot : PACE.canter;
      // Down on the carved flags it picks its way, unless urged.
      if (!cmd.run && land.cutAt?.(m.x, m.z) > 0.25) want = Math.min(want, PACE.trot);
    } else if (cmd.run && m.speed > 6 && !m.winded) want = m.speed;

    let turnWant = 0;
    if (going && !backing) turnWant = wrap(camYaw + Math.atan2(ix, iy) - m.heading);
    // Asked to turn right round at speed, it gathers itself first.
    if (Math.abs(turnWant) > 2.2 && m.speed > 3) want = Math.min(want, 2.5);

    // Wind in the chest.
    if (m.speed > 11.5) m.wind -= dt / SPENT;
    else m.wind += dt / (m.speed > 6 ? 40 : m.speed > 0.5 ? 16 : 9);
    m.wind = clamp(m.wind);
    if (m.wind <= 0.02) m.winded = true;
    else if (m.wind > 0.38) m.winded = false;

    // Slopes: slower climbing, no walls.
    const fx = Math.sin(m.heading), fz = -Math.cos(m.heading);
    const here = Math.max(ground(m.x, m.z), -1.3);
    const ahead = Math.max(ground(m.x + fx * 1.8, m.z + fz * 1.8), -1.3);
    m.slope = damp(m.slope, (ahead - here) / 1.8, 8, dt);
    if (want > 0) want *= clamp(1 - Math.max(0, m.slope - 0.16) * 0.95, 0.22, 1) * (1 + clamp(-m.slope - 0.05, 0, 0.2) * 0.5);
    m.wading = smoothstep(-0.1, -0.9, ground(m.x, m.z));
    if (want > 0) want *= 1 - 0.2 * m.wading;
    if (m.swimming) want = clamp(want, -0.8, PACE.swim);

    // Gather and brake.
    if (m.onGround || m.swimming) {
      const rate = want > m.speed ? (m.speed < 8 ? 8.4 : 9.8) : going ? 9.5 : 5.2;
      m.speed += clamp(want - m.speed, -rate * dt, rate * dt);
    }

    // Turn, tighter when slow, leaning into it when fast.
    const fast = Math.abs(m.speed);
    const rate = fast < 2 ? 2.8 : fast < 6 ? 2.5 : fast < 11 ? 1.95 : 1.3;
    let turn = going && !backing && (m.onGround || m.swimming) ? clamp(turnWant * 3.6, -rate, rate) : 0;
    // Stepping round what is coming, whatever the rein says, and easing off a little for it.
    const seen = mind(blockers);
    if (seen.near) {
      turn = lerp(turn, seen.side * (rate + 1.4), clamp(seen.near * 1.7));
      if (m.speed > 6) m.speed -= 12 * seen.near * dt;
    }
    // A face ahead is not met at full tilt: the pace comes off in the room there is.
    if (seen.room < Infinity) m.speed -= clamp(m.speed - (5 + seen.room * 2), 0, 45 * dt);
    m.turn = damp(m.turn, turn, 9, dt);
    m.heading = wrap(m.heading + m.turn * dt);
    m.lean = damp(m.lean, clamp(Math.atan((m.speed * m.turn) / 12), -0.42, 0.42), 6, dt);

    // A leap asked for a moment early waits for the ground; a moment late still has it.
    m.asked = cmd.jump ? EARLY : Math.max(0, m.asked - dt);
    if (m.onGround) m.leapt = false;
    m.footing = m.onGround ? LATE : Math.max(0, m.footing - dt);
    if (m.asked > 0 && (m.onGround || (m.footing > 0 && !m.leapt)) && !m.swimming && m.busy <= 0 && m.wind > 0.06) {
      m.vy = LEAP + Math.max(0, m.speed) * 0.045;
      m.onGround = false;
      m.leapt = true;
      m.asked = 0;
      m.wind -= 0.05;
      m.events.push(['jump']);
    }
    // A hard landing takes its speed over a few strides' worth of time.
    if (m.stagger > 0) {
      const take = Math.min(m.stagger, 55 * dt, Math.max(0, m.speed));
      m.speed -= take;
      m.stagger = take > 0 ? m.stagger - take : 0;
    }

    let nx = m.x + Math.sin(m.heading) * m.speed * dt, nz = m.z - Math.cos(m.heading) * m.speed * dt;
    // Too steep to climb: go along it instead.
    const step = Math.hypot(nx - m.x, nz - m.z);
    // (A leap carries over a lip, not up through a wall.)
    if (step > 1e-4 && !m.swimming && tooSteep(nx, nz)) {
      const face = [nx, nz];
      const [sx, sz] = alongFace(nx - m.x, nz - m.z);
      nx = m.x + sx;
      nz = m.z + sz;
      const kept = Math.hypot(sx, sz) / step;
      // The shoulders come round the way it is going (square on, to one hand), and what the
      // slope took is lost over time.
      const round = kept > 0.1 ? wrap(Math.atan2(sx, -sz) - m.heading) : falls(...face);
      m.heading = wrap(m.heading + clamp(round, -2.4 * dt, 2.4 * dt));
      const left = Math.sign(m.speed) * Math.max(Math.abs(m.speed) * kept, kept > 0.1 ? Math.min(Math.abs(m.speed), 4) : 0);
      m.speed += clamp(left - m.speed, -45 * dt, 45 * dt);
    }
    // Trunks, boulders, stones and other bodies, felt by the chest and the quarters.
    for (const reach of [0.75, -0.55]) {
      const ox = Math.sin(m.heading) * reach, oz = -Math.cos(m.heading) * reach;
      for (const b of blockers) {
        if (b.y !== undefined && Math.abs(b.y - m.y) > (b.ry ?? b.r) + 2.4) continue;
        const dx = nx + ox - b.x, dz = nz + oz - b.z, d = Math.hypot(dx, dz), min = b.r + 0.42;
        if (d < min && d > 1e-3) {
          // No deeper than it already is, and out of it by degrees: a push, not a jump.
          const was = Math.hypot(m.x + ox - b.x, m.z + oz - b.z);
          const keep = was >= min ? min : was + (min - was) * Math.min(1, 9 * dt);
          if (d < keep) {
            nx = b.x + (dx / d) * keep - ox;
            nz = b.z + (dz / d) * keep - oz;
          }
        }
      }
    }
    // Pulled up against something: slow over time.
    const moved = Math.hypot(nx - m.x, nz - m.z);
    if (step > 1e-4 && moved < step * 0.5 && m.speed > 3) m.speed = Math.max(3, m.speed - 40 * dt);
    m.x = nx;
    m.z = nz;

    const floor = ground(m.x, m.z);
    const deep = floor < -1.3;
    m.swimming = deep && m.y <= -1.0;
    if (m.swimming) {
      m.y = damp(m.y, -1.28, 6, dt);
      m.vy = 0;
      m.onGround = false;
    } else {
      const rest = Math.max(floor, -1.3);
      // Over a crest at speed the ground may fall away; within a stride's reach, follow it.
      if (m.onGround && m.y - rest < 0.35 + fast * 0.025) {
        m.vy = (rest - m.y) / Math.max(dt, 1e-3) * 0.4;
        m.y = rest;
      } else {
        m.onGround = false;
        // Held, a leap carries higher; let go, it comes down sooner.
        m.vy -= GRAVITY * (m.leapt && m.vy > 0 ? (cmd.lift ? HELD : CUT) : 1) * dt;
        m.y += m.vy * dt;
        if (m.y <= rest) {
          m.events.push([deep ? 'splash' : 'land', { surface: surfaceAt(m.x, m.z, floor), strength: clamp(-m.vy / 12) }]);
          if (-m.vy > 15 && !deep) {
            hold('hurt', 0.8);
            m.stagger = Math.max(0, m.speed) * 0.65;
          }
          m.y = rest;
          m.vy = 0;
          m.onGround = !deep;
        }
      }
    }

    // The gait, and each hoof as it strikes.
    const moving = Math.abs(m.speed) > 0.12;
    m.gait = moving ? gaitFor(m.speed, m.gait === 'stand' ? 'walk' : m.gait) : 'stand';
    const before = m.phase;
    if (moving) m.phase += (Math.abs(m.speed) * dt) / strideFor(m.gait, m.speed);
    m.surface = surfaceAt(m.x, m.z, floor);
    if (moving && m.onGround && m.gait !== 'stand') {
      for (const leg of LEGS) {
        const off = GAITS[m.gait].feet[leg];
        if (Math.floor(m.phase - off) > Math.floor(before - off)) {
          m.events.push(['hoof', { leg, gait: m.gait, speed: Math.abs(m.speed), surface: floor < 0.1 ? 'water' : m.surface }]);
        }
      }
    }

    m.still = moving || going || cmd.sing ? 0 : m.still + dt;
    if (m.busy > 0) setAnim(m.busyAnim);
    else if (m.swimming) setAnim('swim');
    else if (!m.onGround) setAnim(m.vy > 0 ? 'jump' : 'fall');
    else if (moving) setAnim('move');
    else if (cmd.sing) setAnim('sing');
    else setAnim(m.still > 7 && !m.crouch && floor > 0.4 ? 'graze' : 'idle');
  }

  function pose(alpha) {
    const a = m.prev || snapshot(), b = snapshot();
    const mix = (k) => a[k] + (b[k] - a[k]) * alpha;
    return {
      x: mix('x'), y: mix('y'), z: mix('z'), heading: a.heading + wrap(b.heading - a.heading) * alpha,
      speed: mix('speed'), phase: mix('phase'), lean: mix('lean'), turn: mix('turn'),
      gait: m.gait, anim: m.anim, t: m.t, vy: m.vy, wind: m.wind, slope: m.slope, crouch: m.crouch,
    };
  }

  return { state: m, update, place, pose, hold, drain: () => m.events.splice(0) };
}
