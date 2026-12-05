// The dolphin keeps gliding between strokes. Pitch is neutral when the hands are
// released, so a swimmer can follow a contour or cruise at any depth.
import { Q, V, clamp, damp, lerp, smoothstep } from '../core/math.js';
import { forwardOf } from './flight.js';
import { seaObstacleAt } from '../world/sea-sites.js';

const CRUISE = 13, BURST = 75;
const BELLY = 0.85, WATERLINE = -0.65;
export const SWIM_ENTRY = -1.65;
const WALK_OUT = -1.05;   // a separate threshold keeps a wading body from changing back and forth

export function createSwimmer(land) {
  const s = { pos: [0, -2, 0], yaw: 0, pitch: 0, roll: 0, speed: CRUISE, swimPhase: 0, bed: -2, surfacing: false };
  const snapshot = () => ({ ...s, pos: [...s.pos] });
  let previous = snapshot();

  function place({ x, y = -1.4, z, yaw = 0, pitch = -0.24, speed = CRUISE }) {
    const bed = land.heightAt(x, z);
    if (bed > SWIM_ENTRY) return false;
    Object.assign(s, { pos: [x, clamp(y, bed + BELLY, WATERLINE), z], yaw, pitch, speed: clamp(speed, 4, BURST), roll: 0, swimPhase: 0, bed, surfacing: false });
    previous = snapshot();
    return true;
  }

  function update(dt, cmd) {
    previous = snapshot();
    const steering = clamp((cmd.x || 0) + (cmd.lookX || 0), -1, 1);
    const fast = cmd.dive || cmd.run || s.surfacing;
    s.speed = damp(s.speed, fast ? BURST : CRUISE, fast ? 1.8 : 0.95, dt);
    const rush = smoothstep(CRUISE, BURST, s.speed);
    s.yaw += steering * lerp(2.15, 1.28, rush) * dt;
    s.roll = damp(s.roll, steering * (0.44 + rush * 0.36), 4.4, dt);
    const vertical = s.surfacing || cmd.flap ? 1 : clamp((cmd.y || 0) - (cmd.lookY || 0), -1, 1);
    // Along the surface the head levels off. An intentional breach keeps its upward pitch.
    let pitch = vertical * (s.surfacing ? 1.27 : 1.17);
    if (pitch > 0 && !s.surfacing) pitch *= smoothstep(0.5, 3.5, -s.pos[1]);
    s.pitch = damp(s.pitch, pitch, 2.9, dt);
    s.swimPhase += (4.1 + 5.6 * rush) * dt;

    const [x, y, z] = s.pos, dir = forwardOf(s.yaw, s.pitch);
    const dx = dir[0] * s.speed * dt, dz = dir[2] * s.speed * dt;
    // Follow a rising shelf, but a steep underwater cliff must stop horizontal travel
    // instead of pulling the body instantly to whatever stands on top of it.
    const stepCeiling = y + (12 + s.speed * 0.82) * dt;
    const floorAt = (f) => land.heightAt(x + dx * f, z + dz * f);
    let go = 1, bed = floorAt(1);
    if (bed + BELLY > stepCeiling) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 7; i++) {
        const k = (lo + hi) * 0.5;
        if (floorAt(k) + BELLY > stepCeiling) hi = k;
        else lo = k;
      }
      go = lo;
      bed = floorAt(go);
    }
    const nx = x + dx * go, nz = z + dz * go;
    if (bed >= WALK_OUT && y > -2.6) {
      s.pos = [nx, Math.max(y, bed + BELLY), nz];
      return 'shore';
    }
    const futureBed = land.heightAt(nx + dir[0] * 3.5, nz + dir[2] * 3.5);
    const shelf = futureBed < bed + 5 ? Math.min(futureBed + BELLY, stepCeiling) : bed + BELLY;
    const floor = Math.max(bed + BELLY, shelf);
    const ny = Math.max(y + dir[1] * s.speed * dt, floor);
    // Only the narrow intertidal strip can be shallower than a dolphin's belly.
    s.pos = [nx, Math.max(bed + BELLY, Math.min(WATERLINE, ny)), nz];
    s.bed = bed;
    // Slide along a rib of limestone; the hollow between its legs stays open.
    const hit = seaObstacleAt(land.seed, ...s.pos, land);
    if (hit) {
      s.pos[0] += hit.nx * hit.depth;
      s.pos[2] += hit.nz * hit.depth;
      s.bed = land.heightAt(s.pos[0], s.pos[2]);
      s.pos[1] = clamp(s.pos[1] + hit.ny * hit.depth, s.bed + BELLY, WATERLINE);
    }
    if (s.surfacing && ny >= WATERLINE - 0.06) return 'breach';
    return null;
  }

  function pose(alpha) {
    const pos = V.lerp(previous.pos, s.pos, alpha);
    const yaw = lerp(previous.yaw, s.yaw, alpha), pitch = lerp(previous.pitch, s.pitch, alpha), roll = lerp(previous.roll, s.roll, alpha);
    return {
      form: 'dolphin', pos, yaw, pitch, roll, quat: Q.euler(yaw, pitch, roll), depth: -pos[1], surfacing: s.surfacing,
      speed: lerp(previous.speed, s.speed, alpha), swimPhase: lerp(previous.swimPhase, s.swimPhase, alpha),
    };
  }

  return { state: s, place, update, pose };
}
