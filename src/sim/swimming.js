// The dolphin keeps gliding between strokes. Pitch is neutral when the hands are
// released, so a swimmer can follow a contour or cruise at any depth.
import { Q, TAU, V, clamp, damp, lerp, smoothstep } from '../core/math.js';
import { swimmerMantleContact } from '../world/abyssal-eye.js';
import { openLead, openWaterAt } from '../world/ice-map.js';
import { forwardOf } from './flight.js';
import { seaObstacleAt } from '../world/sea-sites.js';

const CRUISE = 13, BURST = 75, ROLL_TIME = .88;
const BELLY = 0.85, WATERLINE = -0.65;
export const SWIM_ENTRY = -1.65;
const WALK_OUT = -1.05;   // a separate threshold keeps a wading body from changing back and forth

export function createSwimmer(land) {
  const s = { pos: [0, -2, 0], yaw: 0, course: 0, pitch: 0, contourPitch: 0, roll: 0, speed: CRUISE, swimPhase: 0,
    effort: .32, turnRate: 0, rollAngle: 0, rollStart: 0, rollSign: 0, rollTime: 0, rollPressed: false,
    bed: -2, surfacing: false, airborne: false };
  const snapshot = () => ({ ...s, pos: [...s.pos] });
  let previous = snapshot();
  let lead = null, leadRetry = 0;

  function place({ x, y = -1.4, z, yaw = 0, pitch = -0.24, roll = 0, speed = CRUISE, fromAir = false }) {
    const bed = land.heightAt(x, z);
    if (bed > SWIM_ENTRY) return false;
    const ice = y > -4 ? land.iceDraftAt?.(x, z) || 0 : 0;
    if (ice && y > -ice - BELLY) return false;
    lead = null;
    leadRetry = 0;
    Object.assign(s, { pos: [x, clamp(y, bed + BELLY, fromAir ? 0 : WATERLINE), z], yaw, course: yaw, pitch, speed: clamp(speed, 4, BURST),
      contourPitch: 0, roll, swimPhase: 0, effort: .32, turnRate: 0, rollAngle: 0, rollStart: 0, rollSign: 0, rollTime: 0, rollPressed: false,
      bed, surfacing: false, airborne: false });
    previous = snapshot();
    return true;
  }

  function update(dt, cmd, mantle = null, foldedPosition = null, gardenContact = null, reef = null) {
    previous = snapshot();
    if (foldedPosition && !s.airborne) {
      // Retrace only positions that this swimmer previously reached on this
      // dive. Snapshotting first preserves interpolation through the reversal.
      s.pos = [...foldedPosition];
      s.bed = land.heightAt(s.pos[0],s.pos[2]);
      s.pos[1] = Math.max(s.pos[1],s.bed+BELLY);
      s.speed = damp(s.speed,CRUISE,4,dt);
      s.effort = damp(s.effort,.09,6,dt);
      s.swimPhase += dt*2.1;
      return null;
    }
    if (!s.surfacing) {
      lead = null;
      leadRetry = 0;
    } else if (lead && s.pos[1] > -2 && openWaterAt(land, s.pos[0], s.pos[2])) {
      // With room for both flippers, spend the final stroke rising straight
      // out of the lead. Steering toward its centre would keep braking here.
      lead = null;
      leadRetry = 0;
    } else if (!lead && s.pos[1] > -32 && (leadRetry -= dt) <= 0 &&
               !openWaterAt(land, s.pos[0], s.pos[2])) {
      lead = openLead(land, s.pos[0], s.pos[2], s.course);
      leadRetry = 0.65;
    }
    const bearing = lead ? Math.atan2(lead.x - s.pos[0], s.pos[2] - lead.z) : s.yaw;
    const error = Math.atan2(Math.sin(bearing - s.yaw), Math.cos(bearing - s.yaw));
    const remaining = lead ? Math.hypot(lead.x - s.pos[0], lead.z - s.pos[2]) : Infinity;
    const steering = lead ? clamp(error * 1.8, -1, 1) : clamp((cmd.x || 0) + (cmd.lookX || 0), -1, 1);
    const fast = cmd.dive || cmd.run || s.surfacing;
    const rush = smoothstep(CRUISE, BURST, s.speed);
    // Sprinting drives a continuous stroke. When the player lets go, the flukes
    // feather immediately and momentum carries the dolphin between strokes.
    const effort = fast ? 1 : (1 - smoothstep(16, 43, s.speed)) * (.38 + .17 * Math.sin(s.swimPhase * .24));
    s.effort = damp(s.effort, effort, fast ? 13 : 5.3, dt);
    s.swimPhase += dt * (1.65 + 4.35 * s.effort + 3.6 * rush * s.effort);
    const power = 1 + .42 * Math.cos(s.swimPhase - .55);
    const resistance = .32 + .24 * Math.abs(s.roll) + .14 * smoothstep(0, .9, s.pitch);
    const terminal = lead ? clamp(remaining * 0.72, 5, 22) : fast ? BURST : CRUISE + s.effort * Math.cos(s.swimPhase - .72);
    s.speed = damp(s.speed, terminal, fast ? (.70 + 1.65 * s.effort) * power : resistance, dt);
    // Bank first, then carve. Fin loading gives keys a progressive onset while
    // preserving the fine angular control of a partly deflected thumbstick.
    s.roll = damp(s.roll, steering * lerp(.60, .88, rush), steering ? 8.5 : 5.8, dt);
    const loaded = s.roll / lerp(.60, .88, rush);
    s.turnRate = lerp(2.5, 1.47, rush) * (.09 * steering + .91 * loaded);
    if (lead) s.turnRate = clamp(error * 3.9, -3.2, 3.2);
    s.yaw += s.turnRate * dt;
    s.course = damp(s.course, s.yaw, lerp(15, 7.5, rush), dt);

    // The barrel roll moves across the water as well as around the spine. Both
    // hands use one rising edge, including a held gamepad shoulder button.
    const rollInput = (cmd.rollRight ? 1 : 0) - (cmd.rollLeft ? 1 : 0);
    if (rollInput && !s.rollPressed && !s.rollSign && !s.surfacing) {
      s.rollSign = rollInput;
      s.rollStart = s.rollAngle;
      s.rollTime = 0;
    }
    s.rollPressed = !!rollInput;
    let slip = 0;
    if (s.rollSign) {
      s.rollTime = Math.min(ROLL_TIME, s.rollTime + dt);
      const u = s.rollTime / ROLL_TIME;
      s.rollAngle = s.rollStart + s.rollSign * TAU * smoothstep(0, 1, u);
      slip = s.rollSign * Math.sin(u * Math.PI) ** 2 * lerp(6, 12, rush);
      if (u >= 1) s.rollSign = 0;
    }
    const vertical = s.surfacing || cmd.flap ? 1 : clamp((cmd.y || 0) - (cmd.lookY || 0), -1, 1);
    // Along the surface the head levels off. An intentional breach keeps its upward pitch.
    let pitch = vertical * (s.surfacing ? 1.27 : 1.17);
    if (lead) pitch = Math.min(1.54, Math.atan2(Math.max(0.25, -s.pos[1]), Math.max(0.11, remaining)));
    if (pitch > 0 && !s.surfacing) pitch *= smoothstep(0.5, 3.5, -s.pos[1]);
    s.pitch = damp(s.pitch, pitch, 2.9, dt);
    const [x, y, z] = s.pos, dir = forwardOf(s.course, s.pitch);
    // Drift is relative to the rock. It does not change thrust, yaw or the
    // dolphin's own speed through the water, and goes through full collision.
    const current = mantle?.choirRidge?.gill?.velocity;
    const dx = (dir[0] * s.speed + Math.cos(s.course) * slip + (current?.[0] ?? 0)) * dt;
    const dz = (dir[2] * s.speed + Math.sin(s.course) * slip + (current?.[2] ?? 0)) * dt;
    // Spend the stroke on distance along the shelf. A rising bed takes some
    // of the forward travel, and pitching up lets the player climb steeper ribs.
    const dy = (dir[1] * s.speed + (current?.[1] ?? 0)) * dt;
    const flatStep2 = dx * dx + dz * dz, stride2 = flatStep2 + dy * dy;
    const stepCeiling = y + Math.max(.68 * s.speed * dt, dy);
    const floorAt = (f) => land.heightAt(x + dx * f, z + dz * f);
    const supportAt = (f, bed) => {
      if (bed + BELLY < y - 5) return bed + BELLY;
      const nose = land.heightAt(x + dx * f + dir[0] * 3.5, z + dz * f + dir[2] * 3.5);
      return Math.max(bed + BELLY, nose < bed + 5 ? Math.min(nose + BELLY, stepCeiling) : bed + BELLY);
    };
    const fitsStep = (f, support) => {
      const rise = Math.max(0, support - y);
      return support <= stepCeiling + 1e-8 && f * f * flatStep2 + rise * rise <= stride2 + 1e-8;
    };
    let go = 1, bed = floorAt(1), floor = supportAt(1, bed);
    if (!fitsStep(1, floor)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 7; i++) {
        const k = (lo + hi) * 0.5;
        if (fitsStep(k, supportAt(k, floorAt(k)))) lo = k;
        else hi = k;
      }
      go = lo;
      bed = floorAt(go);
      floor = supportAt(go, bed);
    }
    // At a floe's lip, dip under its keel before taking the remaining
    // horizontal step. Keeping this separate from the bed permits both limits.
    const roofAt = f => {
      const draft = land.iceDraftAt?.(x + dx * f, z + dz * f) || 0;
      return draft ? -draft - BELLY - Math.max(0, dir[1]) * 1.2 : Math.max(WATERLINE, y);
    };
    let dip = false;
    if (y > -4 && roofAt(go) < y - 12 * dt) {
      let lo = 0, hi = go;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) * 0.5;
        if (roofAt(mid) < y - 12 * dt) hi = mid;
        else lo = mid;
      }
      go = lo;
      bed = floorAt(go);
      floor = supportAt(go, bed);
      dip = true;
    }
    const nx = x + dx * go, nz = z + dz * go;
    if (bed >= WALK_OUT && y > -2.6) {
      s.pos = [nx, Math.max(y, bed + BELLY), nz];
      return 'shore';
    }
    const ny = Math.max(y + (dip ? -12 * dt : dy), floor);
    const roof = ny > -4 ? roofAt(go) : WATERLINE;
    // Only the narrow intertidal strip can be shallower than a dolphin's belly.
    s.pos = [nx, Math.max(bed + BELLY, Math.min(roof, ny)), nz];
    s.bed = bed;
    // Slide along a rib of limestone; the hollow between its legs stays open.
    const bodyAxis = forwardOf(s.yaw, s.pitch + s.contourPitch);
    for (let contact = 0; contact < 3; contact++) {
      const hit = seaObstacleAt(land.seed, ...s.pos, land, bodyAxis) || swimmerMantleContact(mantle, s.pos, bodyAxis)
        || gardenContact?.(s.pos, bodyAxis) || reef?.probe(s.pos, bodyAxis);
      if (!hit || hit.depth < .0001) break;
      s.pos[0] += hit.nx * hit.depth;
      s.pos[1] += hit.ny * hit.depth;
      s.pos[2] += hit.nz * hit.depth;
      // Keep separation from the stone and spend the rest of the available
      // stroke on sliding. A second contact on an inclined ledge can otherwise
      // add speed along the face of the first one.
      const mx = s.pos[0] - x, my = s.pos[1] - y, mz = s.pos[2] - z;
      const travelled2 = mx * mx + my * my + mz * mz;
      if (travelled2 > stride2) {
        const normal = mx * hit.nx + my * hit.ny + mz * hit.nz;
        const tangent2 = Math.max(1e-12, travelled2 - normal * normal);
        const scale = Math.sqrt(Math.max(0, stride2 - normal * normal) / tangent2);
        s.pos[0] -= (mx - hit.nx * normal) * (1 - scale);
        s.pos[1] -= (my - hit.ny * normal) * (1 - scale);
        s.pos[2] -= (mz - hit.nz * normal) * (1 - scale);
      }
      s.bed = land.heightAt(s.pos[0], s.pos[2]);
      const ice = s.pos[1] > -4 ? land.iceDraftAt?.(s.pos[0], s.pos[2]) || 0 : 0;
      s.pos[1] = clamp(s.pos[1], s.bed + BELLY, ice ? -ice - BELLY : WATERLINE);
    }
    // Pitch the animal into terrain-guided movement, keeping its commanded
    // course level when the controls are released beyond the crest.
    const rise = s.pos[1] - y;
    const correction = smoothstep(.05, 1, Math.abs(rise - dy) / dt);
    const trackPitch = Math.atan2(rise, Math.hypot(s.pos[0] - x, s.pos[2] - z));
    s.contourPitch = damp(s.contourPitch, (trackPitch - s.pitch) * correction, correction ? 15 : 9, dt);
    if (s.surfacing && dy > 7 * dt && s.pos[1] >= WATERLINE - 0.06 && openWaterAt(land, s.pos[0], s.pos[2])) return 'breach';
    return null;
  }

  // The last stroke leaves the flukes extended as gravity rounds the leap.
  // Keep both poses so the render between physics ticks follows the same arc.
  function leap(dt, velocity) {
    previous = snapshot();
    s.airborne = true;
    s.pos = V.mad(s.pos, velocity, dt);
    s.pos[1] -= 0.5 * 9.81 * dt * dt;
    velocity[1] -= 9.81 * dt;
    s.speed = V.len(velocity);
    s.pitch = Math.atan2(velocity[1], Math.hypot(velocity[0], velocity[2]));
    s.yaw = damp(s.yaw, s.course, 12, dt);
    s.rollAngle = damp(s.rollAngle, TAU * Math.round(s.rollAngle / TAU), 12, dt);
    s.contourPitch = 0;
    s.effort = damp(s.effort, 0.03, 9, dt);
    s.swimPhase += dt * (1.1 + s.effort * 2);
    s.roll = damp(s.roll, 0, 3, dt);
    s.bed = land.heightAt(s.pos[0], s.pos[2]);
  }

  function pose(alpha) {
    const pos = V.lerp(previous.pos, s.pos, alpha);
    const yaw = lerp(previous.yaw, s.yaw, alpha), bank = lerp(previous.roll, s.roll, alpha);
    const pitch = lerp(previous.pitch + previous.contourPitch, s.pitch + s.contourPitch, alpha);
    const roll = bank + lerp(previous.rollAngle, s.rollAngle, alpha);
    return {
      form: 'dolphin', pos, yaw, pitch, roll, bank, quat: Q.euler(yaw, pitch, roll), depth: -pos[1], surfacing: s.surfacing, airborne: s.airborne,
      effort: lerp(previous.effort, s.effort, alpha), turn: lerp(previous.turnRate, s.turnRate, alpha),
      speed: lerp(previous.speed, s.speed, alpha), swimPhase: lerp(previous.swimPhase, s.swimPhase, alpha),
    };
  }

  return { state: s, place, update, leap, pose };
}
