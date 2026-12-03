// The traveller on four legs: walking, trotting, cantering and galloping, leaping, wading
// and swimming, with only so much wind in their chest. Footfalls follow the one table in
// gaits.js, so what is heard and seen is the same beat.
import { clamp, damp, smoothstep } from '../core/math.js';
import { GAITS, LEGS, gaitFor, strideFor } from './gaits.js';

export const PACE = { back: -1.1, creep: 1.35, walk: 1.7, trot: 4.4, canter: 8.4, gallop: 18.5, swim: 3.0 };
const GRAVITY = 17, LEAP = 5.8;
const SPENT = 17;                 // seconds of flat-out gallop in a full chest
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function createMount(land) {
  const m = {
    x: 0, y: 0, z: 0, vy: 0, heading: 0, speed: 0, gait: 'stand', phase: 0, lean: 0, turn: 0,
    anim: 'idle', t: 0, onGround: true, swimming: false, wading: 0, crouch: false, surface: 'grass', slope: 0,
    wind: 1, winded: false, busy: 0, busyAnim: null, held: 0, still: 0, braced: false, events: [], prev: null,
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
    Object.assign(m, { x, z, y: Math.max(h, -1.3), vy: 0, heading, speed, onGround: h >= -1.3, swimming: h < -1.3, busy: 0, held: speed > 6 ? 2 : 0, still: 0, turn: 0, lean: 0, braced: speed < 0.5 });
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

  // cmd: x, y relative to the eyes; run (gallop), jump, crouch (creep), sing.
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
    const turn = going && !backing && (m.onGround || m.swimming) ? clamp(turnWant * 3.6, -rate, rate) : 0;
    m.turn = damp(m.turn, turn, 9, dt);
    m.heading = wrap(m.heading + m.turn * dt);
    m.lean = damp(m.lean, clamp(Math.atan((m.speed * m.turn) / 12), -0.42, 0.42), 6, dt);

    if (cmd.jump && m.onGround && !m.swimming && m.busy <= 0 && m.wind > 0.06) {
      m.vy = LEAP + Math.max(0, m.speed) * 0.045;
      m.onGround = false;
      m.wind -= 0.05;
      m.events.push(['jump']);
    }

    let nx = m.x + Math.sin(m.heading) * m.speed * dt, nz = m.z - Math.cos(m.heading) * m.speed * dt;
    // Too steep: refuse.
    const step = Math.hypot(nx - m.x, nz - m.z);
    if (m.onGround && step > 1e-4) {
      const there = ground(nx, nz);
      if (there - Math.max(ground(m.x, m.z), -1.3) > step * 1.6 && there > m.y + 0.1) {
        nx = m.x;
        nz = m.z;
        m.speed *= 0.5;
      }
    }
    // Trunks, boulders, stones and other bodies, felt by the chest and the quarters.
    for (const reach of [0.75, -0.55]) {
      const ox = Math.sin(m.heading) * reach, oz = -Math.cos(m.heading) * reach;
      for (const b of blockers) {
        if (b.y !== undefined && Math.abs(b.y - m.y) > (b.ry ?? b.r) + 2.4) continue;
        const dx = nx + ox - b.x, dz = nz + oz - b.z, d = Math.hypot(dx, dz), min = b.r + 0.42;
        if (d < min && d > 1e-3) {
          nx = b.x + (dx / d) * min - ox;
          nz = b.z + (dz / d) * min - oz;
        }
      }
    }
    const moved = Math.hypot(nx - m.x, nz - m.z);
    if (step > 1e-4 && moved < step * 0.5 && m.speed > 3) m.speed *= 0.9;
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
        m.vy -= GRAVITY * dt;
        m.y += m.vy * dt;
        if (m.y <= rest) {
          m.events.push([deep ? 'splash' : 'land', { surface: surfaceAt(m.x, m.z, floor), strength: clamp(-m.vy / 12) }]);
          if (-m.vy > 15 && !deep) {
            hold('hurt', 0.8);
            m.speed *= 0.35;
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
