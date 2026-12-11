// The traveller on foot: walking, running, leaping, swimming, and keeping out of the trees.
import { clamp, damp, smoothstep, wrap } from '../core/math.js';

const WALK = 3.1, RUN = 7.6, CREEP = 1.35, SWIM = 2.1;
const GRAVITY = 19, LEAP = 6.6;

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
    // What only cmd.agile ever moves (see update): a leap asked for early or late, a roll under
    // way, a blink just made, robes spread to glide, and how the last fall ended.
    asked: 0, footing: 0, leapt: false,
    dodge: 0, dodgeCd: 0, dvx: 0, dvz: 0, airDodged: false,
    blinkCd: 0, blinked: 9,
    glide: 0, fell: 0, landed: 0,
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
    Object.assign(w, { asked: 0, footing: 0, leapt: false, dodge: 0, dodgeCd: 0, airDodged: false, blinkCd: 0, blinked: 9, glide: 0, landed: 0 });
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

  // A blink (cmd.agile.blink): gone from here and there at once, along the ground or through the
  // air, as far as the way is open. It does not pass a trunk or a stone, climb a face, or end in
  // deep water. Returns whether it went anywhere.
  function blink(A, ux, uz, blockers) {
    const from = [w.x, w.y, w.z], STEP = 0.75;
    let x = w.x, z = w.z, y = w.y;
    for (let d = STEP; d <= A.blinkFar + 1e-6; d += STEP) {
      const tx = w.x + ux * d, tz = w.z + uz * d, g = ground(tx, tz);
      if (g < -1.0 || g > y + STEP * 1.7) break;
      if (blockers.some((b) => !(b.y !== undefined && Math.abs(b.y - y) > (b.ry ?? b.r) + 2) && Math.hypot(tx - b.x, tz - b.z) < b.r + 0.4)) break;
      x = tx; z = tz; y = Math.max(y, g);
    }
    if (Math.hypot(x - w.x, z - w.z) < 1.5) return false;
    const keep = Math.max(Math.hypot(w.vx, w.vz), A.blinkOut);
    Object.assign(w, { x, z, y, vx: ux * keep, vz: uz * keep, vy: Math.max(w.vy, 0), heading: Math.atan2(ux, -uz), blinkCd: A.blinkEvery, blinked: 0, dodge: 0 });
    if (y - Math.max(ground(x, z), -1.15) > 0.7) w.onGround = false;
    // It is not drawn part of the way there.
    w.prev = snapshot();
    w.events.push(['blink', { from, to: [x, y, z] }]);
    return true;
  }

  // The hands of the wizard that fights (cmd.agile), for one tick: the roll, the blink, the pace on
  // the ground and in the air, which way it faces, and the leap.
  function agile(dt, cmd, A, { moving, top, wx, wz }, blockers) {
    w.dodgeCd = Math.max(0, w.dodgeCd - dt);
    w.blinkCd = Math.max(0, w.blinkCd - dt);
    w.blinked += dt;
    w.landed = Math.max(0, w.landed - dt);
    if (w.onGround) w.airDodged = false;
    const free = w.busy <= 0;
    if (A.blink && free && w.blinkCd <= 0) blink(A, A.blink[0], A.blink[1], blockers);
    if (A.dodge && free && w.dodge <= 0 && w.dodgeCd <= 0 && (w.onGround || !w.airDodged)) {
      Object.assign(w, { dodge: A.dodgeFor, dodgeCd: A.dodgeEvery, dvx: A.dodge[0] * A.dodgeSpeed, dvz: A.dodge[1] * A.dodgeSpeed });
      if (!w.onGround) { w.airDodged = true; w.vy = Math.max(w.vy, A.dodgeUp); }
      w.events.push(['dodge', { x: A.dodge[0], z: A.dodge[1], air: !w.onGround }]);
    }
    const v = Math.hypot(w.vx, w.vz), ux = moving ? wx / top : 0, uz = moving ? wz / top : 0;
    if (w.dodge > 0) {
      // The roll: fast out, easing into whatever pace follows it.
      w.dodge = Math.max(0, w.dodge - dt);
      const k = 1 - 0.62 * smoothstep(0.45, 1, 1 - w.dodge / A.dodgeFor);
      w.vx = w.dvx * k;
      w.vz = w.dvz * k;
    } else if (!w.onGround) {
      if (cmd.lift && w.glide > 0.2) {
        // Robes spread: carried forward the way it is asked, or the way it was going.
        const gx = moving ? ux : v > 0.5 ? w.vx / v : Math.sin(w.heading), gz = moving ? uz : v > 0.5 ? w.vz / v : -Math.cos(w.heading);
        const pace = Math.max(A.glideSpeed, v - A.glideShed * dt);
        w.vx = damp(w.vx, gx * pace, A.glideGrip, dt);
        w.vz = damp(w.vz, gz * pace, A.glideGrip, dt);
      } else if (moving) {
        // A hand on the air: pace is found the way it is asked, and none already carried is lost.
        const most = Math.max(top, A.airTop), push = A.airAccel * dt;
        const along = w.vx * ux + w.vz * uz, add = Math.min(push, Math.max(0, most - along));
        w.vx += ux * add;
        w.vz += uz * add;
        // Carried faster than a hand can add to (a fall begun on the wing, W held): what is asked
        // across the way it is going still bends that way round, and gains it nothing.
        if (add < push && v > most) {
          const across = (uz * w.vx - ux * w.vz) / v, bend = (push - add) * across;
          const bx = w.vx - (w.vz / v) * bend, bz = w.vz + (w.vx / v) * bend, k = Math.hypot(w.vx, w.vz) / (Math.hypot(bx, bz) || 1);
          w.vx = bx * k;
          w.vz = bz * k;
        }
      } else {
        const k = Math.exp(-A.airDrag * dt);
        w.vx *= k;
        w.vz *= k;
      }
    } else if (v > top * 1.25 + 0.5) {
      // Brought down at more than a run: a slide that sheds it, bent a little the way asked.
      const left = Math.max(top, v - A.slide * dt);
      const sx = w.vx + ux * A.slideSteer * dt, sz = w.vz + uz * A.slideSteer * dt, l = Math.hypot(sx, sz) || 1;
      w.vx = (sx / l) * left;
      w.vz = (sz / l) * left;
    } else {
      w.vx = damp(w.vx, wx, A.grip, dt);
      w.vz = damp(w.vz, wz, A.grip, dt);
    }
    // It faces the way it is asked to face (a fight), else the way it goes.
    const going = Math.hypot(w.vx, w.vz);
    const face = A.face !== undefined && A.face !== null && w.dodge <= 0 ? A.face
      : w.dodge > 0 || (!w.onGround && going > 2) ? Math.atan2(w.vx, -w.vz)
        : moving ? Math.atan2(wx, -wz) : null;
    if (face !== null) {
      const off = wrap(face - w.heading);
      w.heading = wrap(w.heading + off * Math.min(1, dt * A.turn));
      w.lean = damp(w.lean, clamp(off * 2, -1, 1) * Math.min(1, top / run), 6, dt);
    } else w.lean = damp(w.lean, 0, 5, dt);

    // A leap asked for a moment early waits for the ground; a moment late still has it.
    w.asked = cmd.jump ? A.early : Math.max(0, w.asked - dt);
    if (w.onGround) w.leapt = false;
    w.footing = w.onGround ? A.late : Math.max(0, w.footing - dt);
    if (w.asked > 0 && (w.onGround || (w.footing > 0 && !w.leapt)) && free) {
      w.vy = leap * A.leap;
      Object.assign(w, { onGround: false, leapt: true, asked: 0, footing: 0 });
      w.events.push(['jump']);
    }
  }

  // cmd.agile, when a mode sends it (Unbound: src/unbound/controls/tune.js WIZARD), is a wizard
  // that fights: quicker on its feet, a leap that waits for the ground and still counts a moment
  // past the edge, a hand on the air while it falls, robes spread to glide, a roll, a blink, and
  // a fall of any height taken on its feet. Without it every line below is the calm game's.
  function update(dt, cmd, camYaw, blockers = []) {
    const A = cmd.agile || null;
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
    const top = w.swimming ? SWIM * (cmd.run ? 1.5 : 1) : w.crouch ? creep : cmd.run ? (A ? A.run : run) : (A ? A.walk : walk);
    // Movement is relative to where the camera looks.
    const fx = Math.sin(camYaw), fz = -Math.cos(camYaw);
    const wx = moving ? (fx * my - fz * mx) * top : 0;
    const wz = moving ? (fz * my + fx * mx) * top : 0;
    if (A && !w.swimming) agile(dt, cmd, A, { moving, top, wx, wz }, blockers);
    else {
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
        if (A) {
          // Held, a leap carries higher; let go, it comes down sooner. Falling, the robes are
          // spread while the leap is held, and the air is given up to no faster than it may be.
          const gliding = !!cmd.lift && w.vy < 0 && (w.glide > 0.05 || w.y - rest > A.glideOver);
          w.glide = damp(w.glide, gliding ? 1 : 0, gliding ? 9 : 6, dt);
          const most = A.fall + (A.sink - A.fall) * w.glide;
          w.vy -= GRAVITY * (w.leapt && w.vy > 0 ? (cmd.lift ? A.held : A.cut) : 1) * dt;
          if (w.vy < -most) w.vy = Math.min(-most, w.vy + (GRAVITY + A.flare) * dt);
        } else w.vy -= GRAVITY * dt;
        w.y += w.vy * dt;
        if (w.y <= rest) {
          const hard = smoothstep(7, 18, -w.vy);
          w.fell = -w.vy;
          w.events.push([deep ? 'splash' : 'land', { surface: surfaceAt(w.x, w.z, floor), strength: clamp(-w.vy / 14) }]);
          // (The wizard that fights takes any fall on its feet, down on one knee for a moment.)
          if (A) { if (!deep && -w.vy > A.thud) w.landed = A.kneel; }
          else if (hard > 0.5 && !deep) hold('hurt', hard);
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

    if (A && w.onGround) w.glide = 0;
    if (w.busy > 0) setAnim(w.busyAnim);
    else if (w.swimming) setAnim('swim');
    else if (A && w.dodge > 0) setAnim('dodge');
    else if (!w.onGround) setAnim(A && w.glide > 0.5 ? 'glide' : w.vy > 0 ? 'jump' : 'fall');
    else if (A && w.landed > 0 && w.speed < 2.5) setAnim('landed');
    else if (w.speed > 4.6) setAnim('run');
    else if (w.speed > 0.25) setAnim('walk');
    else setAnim(cmd.sing ? 'sing' : 'idle');
  }

  function pose(alpha) {
    const a = w.prev || snapshot(), b = snapshot();
    const mix = (k) => a[k] + (b[k] - a[k]) * alpha;
    return { x: mix('x'), y: mix('y'), z: mix('z'), heading: a.heading + wrap(b.heading - a.heading) * alpha, phase: mix('phase'), lean: mix('lean'), speed: w.speed, anim: w.anim, t: w.t, groundAt: gait.person ? ground : undefined, vx: w.vx, vy: w.vy, vz: w.vz, glide: w.glide, fell: w.fell };
  }

  return { state: w, update, place, pose, hold, drain: () => w.events.splice(0) };
}
