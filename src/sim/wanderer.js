// The traveller on foot: walking, running, leaping, swimming, and keeping out of the trees.
import { clamp, damp, smoothstep } from '../core/math.js';

const WALK = 3.1, RUN = 7.6, CREEP = 1.35, SWIM = 2.1;
const GRAVITY = 19, LEAP = 6.6;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Metres per full left-to-left cycle in the two Blender actions.
export const PERSON_STRIDES = { walk: 1.8, run: 3.15 };
export const personRunMix = speed => smoothstep(WALK, 6.35, speed);

// `gait` lets the same legs walk at another animal's pace (?hunt); unnamed, it is the person.
export function createWanderer(land, gait = {}) {
  const { walk = WALK, run = RUN, creep = CREEP, turn = 10, leap = LEAP } = gait;
  const w = {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, speed: 0, phase: gait.person ? 0.275 : 0, lean: 0,
    anim: 'idle', t: 0, onGround: true, swimming: false, crouch: false, surface: 'grass',
    hurt: 0, busy: 0, busyAnim: null, events: [], prev: null,
  };
  let lastHalf = 0;

  const snapshot = () => ({ x: w.x, y: w.y, z: w.z, heading: w.heading, phase: w.phase, lean: w.lean });

  const ground = (x, z) => land.footingAt?.(x, z) ?? land.heightAt(x, z);

  function surfaceAt(x, z, h) {
    if (h < 0.12) return land.iceDraftAt?.(x, z) ? 'snow' : 'water';
    const info = land.infoAt(x, z);
    if (info.temp < 0.3 || h > 1500) return 'snow';
    if (h < 4.5) return 'sand';
    const dx = ground(x + 2, z) - ground(x - 2, z), dz = ground(x, z + 2) - ground(x, z - 2);
    if (Math.hypot(dx, dz) / 4 > 0.7) return 'rock';
    if (info.temp > 0.66 && info.moist < 0.5) return 'sand';
    return info.moist > 0.62 ? 'forest' : 'grass';
  }

  function place({ x, z, heading = w.heading }) {
    const h = ground(x, z);
    Object.assign(w, { x, z, y: Math.max(h, -1.15), vx: 0, vy: 0, vz: 0, heading, speed: 0, onGround: true, swimming: h < -1.15, busy: 0, hurt: 0 });
    w.prev = snapshot();
  }

  // A moment of stillness while reading, singing or staggering.
  function hold(anim, seconds) {
    w.busy = seconds;
    w.busyAnim = anim;
  }

  function setAnim(a) {
    if (w.anim !== a) {
      w.anim = a;
      w.t = 0;
    }
  }

  function update(dt, cmd, camYaw, blockers = []) {
    const beforeSpeed = w.speed;
    const wasAirborne = !w.onGround && !w.swimming;
    w.prev = snapshot();
    w.t += dt;
    w.busy = Math.max(0, w.busy - dt);
    w.hurt = Math.max(0, w.hurt - dt);
    w.crouch = !!cmd.crouch && w.onGround && !w.swimming;
    let mx = cmd.x || 0, my = cmd.y || 0;
    if (w.busy > 0) mx = my = 0;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    const moving = len > 0.12;
    const top = w.swimming ? SWIM * (cmd.run ? 1.5 : 1) : w.crouch ? creep : cmd.run ? run : walk;
    // Movement is relative to where the camera looks.
    const fx = Math.sin(camYaw), fz = -Math.cos(camYaw);
    const wx = moving ? (fx * my - fz * mx) * top : 0;
    const wz = moving ? (fz * my + fx * mx) * top : 0;
    const grip = w.onGround || w.swimming ? 11 : 2;
    w.vx = damp(w.vx, wx, grip, dt);
    w.vz = damp(w.vz, wz, grip, dt);
    if (moving) {
      const face = Math.atan2(wx, -wz);
      const off = wrap(face - w.heading);
      w.heading = wrap(w.heading + off * Math.min(1, dt * turn));
      w.lean = damp(w.lean, clamp(off * 2, -1, 1) * Math.min(1, top / run), 6, dt);
    } else w.lean = damp(w.lean, 0, 5, dt);

    if (cmd.jump && w.onGround && !w.swimming && w.busy <= 0) {
      w.vy = leap;
      w.onGround = false;
      w.events.push(['jump']);
    }

    let nx = w.x + w.vx * dt, nz = w.z + w.vz * dt;
    // Too steep to climb: slide along instead.
    const here = ground(w.x, w.z), there = ground(nx, nz);
    const ahead = Math.hypot(nx - w.x, nz - w.z);
    if (w.onGround && ahead > 1e-4 && there - Math.max(here, -1.15) > ahead * 1.45 && there > w.y + 0.12) {
      const gx = ground(nx + 0.8, nz) - ground(nx - 0.8, nz), gz = ground(nx, nz + 0.8) - ground(nx, nz - 0.8);
      const gl = Math.hypot(gx, gz) || 1;
      const into = (w.vx * gx + w.vz * gz) / gl;
      if (into > 0) { w.vx -= (gx / gl) * into; w.vz -= (gz / gl) * into; }
      nx = w.x + w.vx * dt;
      nz = w.z + w.vz * dt;
      if (ground(nx, nz) - w.y > ahead * 1.9 + 0.1) { nx = w.x; nz = w.z; }
    }
    // Trunks, boulders and standing stones.
    for (const b of blockers) {
      if (b.y !== undefined && Math.abs(b.y - w.y) > (b.ry ?? b.r) + 2) continue;
      const dx = nx - b.x, dz = nz - b.z, d = Math.hypot(dx, dz), min = b.r + 0.35;
      if (d < min && d > 1e-3) { nx = b.x + (dx / d) * min; nz = b.z + (dz / d) * min; }
    }
    const moved = Math.hypot(nx - w.x, nz - w.z);
    w.x = nx;
    w.z = nz;
    w.speed = moved / dt;

    const floor = ground(w.x, w.z);
    const deep = floor < -1.15;
    w.swimming = deep && w.y <= -0.9;
    if (w.swimming) {
      w.y = damp(w.y, -1.12, 6, dt);
      w.vy = 0;
      w.onGround = false;
    } else {
      const rest = Math.max(floor, -1.15);
      if (w.onGround && w.y - rest < 0.7) {
        w.y = rest;
        w.vy = 0;
      } else {
        w.onGround = false;
        w.vy -= GRAVITY * dt;
        w.y += w.vy * dt;
        if (w.y <= rest) {
          const hard = smoothstep(7, 18, -w.vy);
          w.events.push([deep ? 'splash' : 'land', { surface: surfaceAt(w.x, w.z, floor), strength: clamp(-w.vy / 14) }]);
          if (hard > 0.5 && !deep) hold('hurt', hard);
          w.y = rest;
          w.vy = 0;
          w.onGround = !deep;
        }
      }
    }

    const stride = gait.person ? PERSON_STRIDES.walk + (PERSON_STRIDES.run - PERSON_STRIDES.walk) * personRunMix(w.speed)
      : w.speed > 4.5 ? 2.5 : 1.5;
    // Standing soles begin under the hips, midway through support. Let the first
    // free leg swing ahead from there instead of pinning an entire stride behind.
    if (gait.person && beforeSpeed < 0.04 && moving && w.onGround) {
      w.phase = (Math.floor(w.phase * 2) + 0.55) / 2;
      w.prev.phase = w.phase;
      lastHalf = Math.floor(w.phase * 2);
    }
    if (gait.person && wasAirborne && w.onGround && w.speed > 0.8) {
      w.phase = Math.round(w.phase * 2) / 2;
      w.prev.phase = w.phase;
      lastHalf = Math.floor(w.phase * 2);
    } else w.phase += moved / (w.swimming ? 1.8 : stride);
    w.surface = surfaceAt(w.x, w.z, floor);
    const half = Math.floor(w.phase * 2);
    if (half !== lastHalf && w.speed > 0.8 && (w.onGround || w.swimming)) {
      w.events.push(['step', { surface: w.swimming ? 'water' : floor < 0.1 ? 'water' : w.surface, speed: w.speed }]);
    }
    lastHalf = half;

    if (w.busy > 0) setAnim(w.busyAnim);
    else if (w.swimming) setAnim('swim');
    else if (!w.onGround) setAnim(w.vy > 0 ? 'jump' : 'fall');
    else if (w.speed > 4.6) setAnim('run');
    else if (w.speed > 0.25) setAnim('walk');
    else setAnim(cmd.sing ? 'sing' : 'idle');
  }

  function pose(alpha) {
    const a = w.prev || snapshot(), b = snapshot();
    const mix = (k) => a[k] + (b[k] - a[k]) * alpha;
    return { x: mix('x'), y: mix('y'), z: mix('z'), heading: a.heading + wrap(b.heading - a.heading) * alpha, phase: mix('phase'), lean: mix('lean'), speed: w.speed, anim: w.anim, t: w.t, groundAt: gait.person ? ground : undefined, vx: w.vx, vy: w.vy, vz: w.vz };
  }

  return { state: w, update, place, pose, hold, drain: () => w.events.splice(0) };
}
