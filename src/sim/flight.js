// Gliding flight: height buys speed, speed buys height, and the air near the land helps.
import { clamp, lerp, damp, smoothstep, TAU, Q } from '../core/math.js';
import { windAt, BREEZE } from '../world/gust.js';

const GRAVITY = 15.5;
const CRUISE = 43;
const DRAG_OPEN = 0.00062;
const DRAG_TUCKED = 0.0003;
const TOP_SPEED = 185;

export const forwardOf = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function createFlight(land) {
  const s = {
    pos: [0, 120, 0], yaw: 0, pitch: 0, roll: 0, speed: CRUISE,
    spin: 0, spinDir: 0, tuck: 0, flapPhase: 0, flapAmp: 0.1, flapEffort: 0,
    agl: 120, skim: 0, updraft: 0, boost: 0, wall: 0, glideTimer: 3, sprint: 0, breath: 1, blown: false, beating: 0,
    events: [],
    prev: null,
  };

  const snapshot = () => ({ pos: [...s.pos], yaw: s.yaw, pitch: s.pitch, roll: s.roll + s.spin, flapPhase: s.flapPhase, flapAmp: s.flapAmp, tuck: s.tuck });
  const wind = BREEZE;

  function place({ x, y, z, yaw = s.yaw, pitch = 0, speed = CRUISE }) {
    s.pos = [x, y, z];
    Object.assign(s, { yaw, pitch, speed, roll: 0, spin: 0, spinDir: 0, boost: 0, tuck: 0 });
    s.prev = snapshot();
  }

  function slopeAlong(dirX, dirZ, d) {
    return (land.surfaceAt(s.pos[0] + dirX * d, s.pos[2] + dirZ * d) - land.surfaceAt(s.pos[0] - dirX * d, s.pos[2] - dirZ * d)) / (2 * d);
  }

  function update(dt, cmd, obstacles = [], now = 0) {
    s.prev = snapshot();
    const surface = land.surfaceAt(s.pos[0], s.pos[2]);
    s.agl = s.pos[1] - surface;

    // Wings.
    const wantTuck = cmd.dive ? 1 : smoothstep(-0.35, -1.0, s.pitch) * 0.55;
    s.tuck = damp(s.tuck, cmd.flap ? 0 : wantTuck, 5, dt);

    // Attitude. The bird banks into a turn and the turn follows the bank.
    const bankTarget = cmd.x * 1.18;
    s.roll = damp(s.roll, bankTarget, cmd.x ? 3.1 : 2.2, dt);
    const agility = 0.5 + 21 / Math.max(s.speed, 32);
    s.yaw += s.roll * agility * 0.96 * dt;

    let pitchRate = cmd.y * (cmd.y > 0 ? 1.15 : 1.05);
    if (cmd.dive && cmd.y <= 0.15) pitchRate += clamp(-0.92 - s.pitch, -1.2, 0) * 1.3;
    else if (Math.abs(cmd.y) < 0.08) pitchRate += ((cmd.flap ? 0.17 : -0.015) - s.pitch) * (cmd.flap ? 1.5 : 0.85);
    s.pitch += pitchRate * dt;
    if (Math.abs(s.roll) > 0.4) s.pitch += (Math.abs(s.roll) - 0.4) * cmd.y * 0.25 * dt;

    // Barrel roll.
    if (!s.spinDir && (cmd.rollLeft || cmd.rollRight)) {
      s.spinDir = cmd.rollLeft ? -1 : 1;
      s.spin = 0;
      s.events.push(['roll']);
    }
    let sidestep = 0;
    if (s.spinDir) {
      const left = TAU - Math.abs(s.spin);
      s.spin += s.spinDir * Math.min(left, dt * (2.2 + 11 * Math.sin(Math.min(left, Math.PI) / 2)));
      sidestep = s.spinDir * 23 * Math.sin(Math.abs(s.spin) / 2);
      if (Math.abs(s.spin) >= TAU - 0.02) {
        s.spin = 0;
        s.spinDir = 0;
      }
    }

    // Energy.
    const drag = lerp(DRAG_OPEN, DRAG_TUCKED, s.tuck) * (s.boost > 0 ? 0.5 : 1);
    let accel = -GRAVITY * Math.sin(s.pitch) - drag * s.speed * s.speed;
    accel += Math.max(CRUISE - s.speed, 0) * 0.62 + 1.1;
    if (cmd.flap) accel += 15 * (1 - smoothstep(55, 92, s.speed));
    // Keep beating and the stroke deepens into a sprint, for as long as the breath lasts.
    s.beating = cmd.flap && !cmd.auto ? s.beating + dt : 0;
    if (s.breath <= 0.02) s.blown = true;
    else if (s.breath > 0.35) s.blown = false;
    s.sprint = damp(s.sprint, s.beating > 0.55 && !s.blown ? 1 : 0, 5.5, dt);
    s.breath = clamp(s.breath + (s.sprint > 0.5 ? -dt / 8.5 : cmd.flap ? dt / 30 : dt / 11));
    accel += s.sprint * 25 * (1 - smoothstep(92, 116, s.speed));
    if (Math.abs(s.roll) > 0.5) accel -= (Math.abs(s.roll) - 0.5) * 2.2;
    s.skim = smoothstep(17, 2.5, s.agl) * smoothstep(32, 62, s.speed);
    accel += s.skim * 5.5;
    s.speed = clamp(s.speed + accel * dt, 17, TOP_SPEED);
    s.boost = Math.max(0, s.boost - dt);
    if (s.speed < 27) s.pitch -= (27 - s.speed) * 0.055 * dt;

    // Air rising against slopes: gently in the breeze, hard when a gust comes through,
    // hardly at all in the lee of higher ground.
    s.air = windAt(s.pos[0], s.pos[1], s.pos[2], now, (x, z) => land.surfaceAt(x, z));
    const rise = slopeAlong(wind[0], wind[1], 55);
    const lift = smoothstep(0.1, 0.85, rise) * smoothstep(380, 30, s.agl) * 15 * s.air.strength;
    s.updraft = damp(s.updraft, lift + s.air.gust * smoothstep(90, 10, s.agl) * 2.2, 2.4, dt);
    if (s.air.gust > 0.05) s.speed += s.air.gust * 3.2 * dt;

    // Look ahead and ease the nose up before the ground arrives.
    const f = forwardOf(s.yaw, s.pitch);
    let urgency = 0;
    for (const t of [0.22, 0.5, 0.95, 1.5]) {
      const d = s.speed * t;
      const x = s.pos[0] + f[0] * d, z = s.pos[2] + f[2] * d;
      const y = s.pos[1] + f[1] * d;
      const need = land.surfaceAt(x, z) + (cmd.y < -0.5 ? 1.6 : 4.5) + t * 5;
      urgency = Math.max(urgency, clamp((need - y) / (14 + t * 34)) * (1.5 - t * 0.55));
    }
    s.pitch += urgency * 3.1 * dt;
    if (s.pos[1] > 4300) s.pitch -= smoothstep(4300, 5200, s.pos[1]) * 1.6 * dt;
    s.pitch = clamp(s.pitch, -1.36, 1.22);

    // Move.
    const fw = forwardOf(s.yaw, s.pitch);
    const right = [Math.cos(s.yaw), 0, Math.sin(s.yaw)];
    const nx = s.pos[0] + (fw[0] * s.speed + right[0] * sidestep + wind[0] * 1.2) * dt;
    const nz = s.pos[2] + (fw[2] * s.speed + right[2] * sidestep + wind[1] * 1.2) * dt;
    let ny = s.pos[1] + (fw[1] * s.speed + s.updraft - Math.max(32 - s.speed, 0) * 0.35) * dt;
    const ahead = land.surfaceAt(nx, nz);
    s.wall = Math.max(0, s.wall - dt);

    if (ahead > ny + 7) {
      // A cliff face: turn along it instead of climbing through it.
      const gx = land.surfaceAt(nx + 6, nz) - land.surfaceAt(nx - 6, nz);
      const gz = land.surfaceAt(nx, nz + 6) - land.surfaceAt(nx, nz - 6);
      const gl = Math.hypot(gx, gz) || 1;
      const out = [-gx / gl, -gz / gl];
      const into = fw[0] * out[0] + fw[2] * out[1];
      const rx = fw[0] - 2 * Math.min(into, 0) * out[0] + out[0] * 0.5;
      const rz = fw[2] - 2 * Math.min(into, 0) * out[1] + out[1] * 0.5;
      const want = Math.atan2(rx, -rz);
      s.yaw += angleDelta(s.yaw, want) * 0.7;
      s.pos[0] += out[0] * 25 * dt;
      s.pos[2] += out[1] * 25 * dt;
      s.pos[1] += 22 * dt;
      s.pitch = Math.max(s.pitch, 0.35);
      if (!s.wall) {
        s.events.push(['thud', { strength: clamp(s.speed / 90) }]);
        s.speed = Math.max(24, s.speed * 0.62);
      }
      s.wall = 0.7;
    } else {
      const floor = ahead + 1.35;
      if (ny < floor) {
        const sink = (floor - ny) / dt;
        ny = floor;
        if (sink > 9 && !s.wall) {
          const wet = land.heightAt(nx, nz) < 0.2;
          s.events.push([wet ? 'splash' : 'thud', { strength: clamp(sink / 60) }]);
          s.speed *= 1 - clamp(sink / 190, 0, 0.35);
          s.wall = 0.5;
        }
        s.pitch = Math.max(s.pitch, 0.07);
      }
      s.pos = [nx, ny, nz];
    }

    for (const o of obstacles) {
      // Spheres, or squashed spheres where ry differs from r.
      const squash = o.r / (o.ry || o.r);
      const d = [s.pos[0] - o.c[0], (s.pos[1] - o.c[1]) * squash, s.pos[2] - o.c[2]];
      const l = Math.hypot(...d);
      if (l < o.r && l > 0.01) {
        const out = o.r / l;
        s.pos = [o.c[0] + d[0] * out, o.c[1] + (d[1] * out) / squash, o.c[2] + d[2] * out];
        if (!s.wall) {
          s.events.push(['thud', { strength: 0.35 }]);
          s.speed = Math.max(26, s.speed * 0.8);
          s.wall = 0.6;
        }
      }
    }

    // Wingbeats: strong when asked, lazy and occasional while gliding.
    s.glideTimer -= dt;
    if (s.glideTimer < -1.9) s.glideTimer = 5 + ((Math.abs(s.pos[0]) % 7) + (s.speed % 3));
    const lazy = s.glideTimer < 0 && s.tuck < 0.2 && Math.abs(s.pitch) < 0.3 && s.speed < 62;
    const amp = cmd.flap ? 1 : lazy ? 0.48 : 0.045;
    s.flapAmp = damp(s.flapAmp, amp * (1 - s.tuck), cmd.flap ? 9 : 3, dt);
    s.flapEffort = damp(s.flapEffort, cmd.flap ? 1 : 0, 6, dt);
    const before = s.flapPhase;
    s.flapPhase += dt * TAU * (cmd.flap ? 2.15 + s.sprint * 0.75 : 1.15);
    if (Math.floor(before / TAU) !== Math.floor(s.flapPhase / TAU) && s.flapAmp > 0.3) {
      s.events.push(['flap', { strength: s.flapAmp }]);
    }
  }

  // The bird being carried along a path (setting down), with its wings working as asked.
  function guide(dt, { pos, yaw, pitch, speed, flap }) {
    s.prev = snapshot();
    s.pos = pos;
    Object.assign(s, { yaw, pitch, speed, roll: damp(s.roll, 0, 5, dt), spin: 0, spinDir: 0, tuck: damp(s.tuck, 0, 8, dt), skim: 0 });
    s.agl = pos[1] - land.surfaceAt(pos[0], pos[2]);
    s.flapAmp = damp(s.flapAmp, flap, 7, dt);
    s.flapEffort = damp(s.flapEffort, flap, 6, dt);
    s.flapPhase += dt * TAU * 2.4;
  }

  // A burst of wind, from flying through one of the old rings.
  function surge() {
    s.speed = Math.min(TOP_SPEED, s.speed + 46);
    s.boost = 4;
  }

  // Smoothed pose between the last two ticks, for drawing.
  function pose(alpha) {
    const a = s.prev || snapshot(), b = snapshot();
    const mix = (k) => a[k] + (b[k] - a[k]) * alpha;
    const yaw = a.yaw + angleDelta(a.yaw, b.yaw) * alpha;
    const pitch = mix('pitch');
    const roll = a.roll + angleDelta(a.roll, b.roll) * alpha;
    return {
      pos: [0, 1, 2].map((i) => a.pos[i] + (b.pos[i] - a.pos[i]) * alpha),
      yaw, pitch, roll,
      quat: Q.euler(yaw, pitch, roll),
      flapPhase: mix('flapPhase'), flapAmp: mix('flapAmp'), tuck: mix('tuck'), sprint: s.sprint,
    };
  }

  // A calm hand on the controls, for the title screen and for drifting.
  function autopilot(t) {
    const f = forwardOf(s.yaw, 0);
    const want = Math.max(land.surfaceAt(s.pos[0] + f[0] * 140, s.pos[2] + f[2] * 140), land.surfaceAt(s.pos[0] + f[0] * 420, s.pos[2] + f[2] * 420), 0) + 85;
    let turn = Math.sin(t * 0.071) * 0.22 + Math.sin(t * 0.033 + 2) * 0.17;
    const reach = 330;
    const probe = (off) => {
      const d = forwardOf(s.yaw + off, 0);
      return land.surfaceAt(s.pos[0] + d[0] * reach, s.pos[2] + d[2] * reach);
    };
    const mid = probe(0);
    if (mid > s.pos[1] - 30) turn += probe(0.7) < probe(-0.7) ? 0.6 : -0.6;
    const climb = clamp((want - s.pos[1]) / 130, -0.5, 0.7);
    return { x: clamp(turn, -0.75, 0.75), y: clamp((climb - s.pitch) * 2, -0.7, 0.8), flap: s.speed < 36 || climb > 0.4, dive: false, auto: true };
  }

  place({ x: 0, y: 120, z: 0 });
  return { state: s, update, pose, place, guide, surge, autopilot, drain: () => s.events.splice(0) };
}
