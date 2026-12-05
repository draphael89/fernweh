// The dolphin keeps gliding between strokes. Pitch is neutral when the hands are
// released, so a swimmer can follow a contour or cruise at any depth.
import { Q, TAU, V, clamp, damp, lerp, smoothstep } from '../core/math.js';
import { openLead, openWaterAt } from '../world/ice-map.js';
import { forwardOf } from './flight.js';
import { nearbySeaSites, seaObstacleAt } from '../world/sea-sites.js';
import { ventCurrentAt } from '../world/vent-current.js';

const CRUISE = 11, BURST = 36, ROLL_TIME = 0.88;
const BELLY = 0.85, WATERLINE = -0.65;
export const SWIM_ENTRY = -1.65;
const WALK_OUT = -1.05;   // a separate threshold keeps a wading body from changing back and forth
const BREACH_G = 17.0;
const BREACH_MIN_SPEED = 18;
const BREACH_MIN_PITCH = 0.35;
const BREACH_SURGE_TIME = 0.45;
const ICE_REFUSAL = 'Solid ice overhead — seek an open lead';

export function createSwimmer(land) {
  const s = {
    pos: [0, -2, 0], yaw: 0, course: 0, pitch: 0, contourPitch: 0, roll: 0, speed: CRUISE, swimPhase: 0,
    effort: 0.32, turnRate: 0, rollAngle: 0, rollStart: 0, rollSign: 0, rollTime: 0, rollPressed: false,
    bed: -2, surfacing: false,
    breaching: false, vel: [0, 0, 0], breachPeak: 0, breachTime: 0, breachBoost: 0,
    ventFlow: 0, ventVec: [0, 0, 0],
    events: [],
  };
  const snapshot = () => ({
    ...s,
    pos: [...s.pos],
    vel: [...s.vel],
    ventVec: [...s.ventVec],
    events: undefined,
  });
  let previous = snapshot();
  let lead = null, leadRetry = 0, ventPulseCooldown = 0;
  let breachSurgeTotal = 0, breachSurgeElapsed = 0;
  let cachedSites = null, cachedCellX = NaN, cachedCellZ = NaN, siteRefresh = 0;

  function place({ x, y = -1.4, z, yaw = 0, pitch = -0.24, speed = CRUISE }) {
    const bed = land.heightAt(x, z);
    if (bed > SWIM_ENTRY) return false;
    const ice = y > -4 ? land.iceDraftAt?.(x, z) || 0 : 0;
    if (ice && y > -ice - BELLY) return false;
    lead = null;
    leadRetry = 0;
    ventPulseCooldown = 0;
    breachSurgeTotal = 0;
    breachSurgeElapsed = 0;
    cachedSites = null;
    cachedCellX = NaN;
    cachedCellZ = NaN;
    siteRefresh = 0;
    s.events.length = 0;
    Object.assign(s, {
      pos: [x, clamp(y, bed + BELLY, WATERLINE), z], yaw, course: yaw, pitch, speed: clamp(speed, 4, BURST),
      contourPitch: 0, roll: 0, swimPhase: 0, effort: 0.32, turnRate: 0, rollAngle: 0, rollStart: 0, rollSign: 0,
      rollTime: 0, rollPressed: false, bed, surfacing: false,
      breaching: false, vel: [0, 0, 0], breachPeak: 0, breachTime: 0, breachBoost: 0,
      ventFlow: 0, ventVec: [0, 0, 0],
    });
    previous = snapshot();
    return true;
  }

  function abortIceSurfacing() {
    s.surfacing = false;
    lead = null;
    leadRetry = 0;
    if (s.pitch > -0.06) s.pitch = -0.08;
    const refusal = { event: 'refuse', why: ICE_REFUSAL };
    s.events.push(['refuse', { why: ICE_REFUSAL }]);
    return refusal;
  }

  function updateBreach(dt, cmd) {
    // Pressing F while airborne in a breach seamlessly unfurls straight into Bird form.
    if (cmd.transform || s.surfacing) {
      s.breaching = false;
      s.surfacing = false;
      return 'breach';
    }
    const steering = clamp((cmd.x || 0) + (cmd.lookX || 0), -1, 1);
    const rollInput = (cmd.rollRight ? 1 : 0) - (cmd.rollLeft ? 1 : 0);
    if (rollInput && !s.rollPressed && !s.rollSign) {
      s.rollSign = rollInput;
      s.rollStart = s.rollAngle;
      s.rollTime = 0;
      s.events.push(['swimRoll', { side: rollInput, pan: rollInput * 0.65, speed: s.speed, breaching: true }]);
    }
    s.rollPressed = !!rollInput;
    if (s.rollSign) {
      const airRollTime = ROLL_TIME * 0.85;
      s.rollTime = Math.min(airRollTime, s.rollTime + dt);
      const u = s.rollTime / airRollTime;
      s.rollAngle = s.rollStart + s.rollSign * TAU * smoothstep(0, 1, u);
      if (u >= 1) s.rollSign = 0;
    }

    const [x, y, z] = s.pos;
    s.breachTime += dt;
    s.vel[1] -= BREACH_G * dt;
    // Gentle midair carve rotates horizontal heading without breaking the parabolic arc.
    if (Math.abs(steering) > 0.02) {
      const turn = steering * 0.65 * dt;
      const cs = Math.cos(turn), sn = Math.sin(turn);
      const vx = s.vel[0] * cs - s.vel[2] * sn;
      const vz = s.vel[0] * sn + s.vel[2] * cs;
      s.vel[0] = vx;
      s.vel[2] = vz;
    }
    const nx = x + s.vel[0] * dt;
    const ny = y + s.vel[1] * dt;
    const nz = z + s.vel[2] * dt;
    const bed = land.heightAt(nx, nz);
    s.bed = bed;
    s.breachPeak = Math.max(s.breachPeak, ny);

    const horiz = Math.hypot(s.vel[0], s.vel[2]);
    s.speed = Math.hypot(horiz, s.vel[1]);
    const course = Math.atan2(s.vel[0], -s.vel[2]);
    const dCourse = Math.atan2(Math.sin(course - s.yaw), Math.cos(course - s.yaw));
    s.course = course;
    s.yaw += dCourse * (1 - Math.exp(-9 * dt));
    const arcPitch = clamp(Math.atan2(s.vel[1], Math.max(horiz, 1.5)), -1.25, 1.25);
    s.pitch = damp(s.pitch, arcPitch, 11, dt);
    s.contourPitch = damp(s.contourPitch, 0, 14, dt);
    s.roll = damp(s.roll, steering * 0.55, 6, dt);
    s.effort = damp(s.effort, 0.24, 5, dt);
    s.swimPhase += dt * (2.2 + 2.0 * smoothstep(0, 0.35, 0.35 - s.breachTime));
    s.turnRate = steering * 1.1;
    s.ventFlow = damp(s.ventFlow, 0, 8, dt);
    s.ventVec = [0, 0, 0];

    if (bed >= WALK_OUT && ny <= bed + BELLY) {
      s.breaching = false;
      s.pos = [nx, bed + BELLY, nz];
      return 'shore';
    }
    if (s.vel[1] < 0 && ny <= WATERLINE) {
      const ice = land.iceDraftAt?.(nx, nz) || 0;
      if (ice && bed < WALK_OUT) {
        s.breaching = false;
        s.pos = [nx, 0.1, nz];
        return 'shore';
      }
      s.breaching = false;
      const clampedY = Math.max(bed + BELLY, Math.min(WATERLINE, ny));
      s.pos = [nx, clampedY, nz];
      const strength = clamp(s.breachPeak / 5.5, 0.3, 1);
      // Joyous re-entry plunge ramps smoothly into a hydrodynamic speed & flow surge over 0.45 s.
      const targetSpeed = clamp(Math.max(s.speed, CRUISE + 6) + 6 + 9 * strength, CRUISE + 8, BURST + 8);
      s.breachBoost = 2.6;
      breachSurgeTotal = Math.max(0, targetSpeed - s.speed);
      breachSurgeElapsed = 0;
      s.pitch = clamp(arcPitch, -0.95, -0.22);
      s.events.push(['breachDive', {
        pos: [nx, 0, nz],
        speed: s.speed,
        height: s.breachPeak,
        strength,
        flow: 0.14 + 0.18 * strength,
      }]);
      return null;
    }
    s.pos = [nx, ny, nz];
    return null;
  }

  function update(dt, cmd = {}, env = null) {
    previous = snapshot();
    if (s.breaching) return updateBreach(dt, cmd);

    if (s.breachBoost > 0) s.breachBoost = Math.max(0, s.breachBoost - dt);
    if (ventPulseCooldown > 0) ventPulseCooldown = Math.max(0, ventPulseCooldown - dt);
    if (siteRefresh > 0) siteRefresh = Math.max(0, siteRefresh - dt);

    if (!s.surfacing) {
      lead = null;
      leadRetry = 0;
    } else if (!lead && s.pos[1] > -32 && (leadRetry -= dt) <= 0 &&
               !openWaterAt(land, s.pos[0], s.pos[2])) {
      lead = openLead(land, s.pos[0], s.pos[2], s.course);
      if (!lead) return abortIceSurfacing();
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
    const effort = fast ? 1 : (1 - smoothstep(13, 28, s.speed)) * (0.38 + 0.17 * Math.sin(s.swimPhase * 0.24));
    s.effort = damp(s.effort, effort, fast ? 13 : 5.3, dt);
    s.swimPhase += dt * (1.65 + 4.35 * s.effort + 3.6 * rush * s.effort);
    const power = 1 + 0.42 * Math.cos(s.swimPhase - 0.55);
    const resistance = 0.32 + 0.24 * Math.abs(s.roll) + 0.14 * smoothstep(0, 0.9, s.pitch);
    const prevSpeed = s.speed;
    const surgeBonus = 10 * smoothstep(0, 2.6, s.breachBoost);
    const terminal = lead
      ? clamp(remaining * 0.72, 5, 22)
      : fast
        ? BURST + surgeBonus * 0.75
        : CRUISE + surgeBonus + s.effort * Math.cos(s.swimPhase - 0.72);
    s.speed = damp(s.speed, terminal, fast ? (0.70 + 1.65 * s.effort) * power : resistance, dt);
    if (breachSurgeTotal > 0 && breachSurgeElapsed < BREACH_SURGE_TIME) {
      const prevU = smoothstep(0, BREACH_SURGE_TIME, breachSurgeElapsed);
      breachSurgeElapsed = Math.min(BREACH_SURGE_TIME, breachSurgeElapsed + dt);
      const nextU = smoothstep(0, BREACH_SURGE_TIME, breachSurgeElapsed);
      s.speed = Math.min(BURST + 8, s.speed + breachSurgeTotal * (nextU - prevU));
      if (breachSurgeElapsed >= BREACH_SURGE_TIME) breachSurgeTotal = 0;
    }
    s.speed = clamp(s.speed, prevSpeed - 120 * dt, prevSpeed + 140 * dt);
    // Bank first, then carve. Fin loading gives keys a progressive onset while
    // preserving the fine angular control of a partly deflected thumbstick.
    s.roll = damp(s.roll, steering * lerp(0.60, 0.88, rush), steering ? 8.5 : 5.8, dt);
    const loaded = s.roll / lerp(0.60, 0.88, rush);
    s.turnRate = lerp(2.5, 1.47, rush) * (0.09 * steering + 0.91 * loaded);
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
      s.events.push(['swimRoll', { side: rollInput, pan: rollInput * 0.65, speed: s.speed, breaching: false }]);
    }
    s.rollPressed = !!rollInput;
    let slip = 0;
    if (s.rollSign) {
      s.rollTime = Math.min(ROLL_TIME, s.rollTime + dt);
      const u = s.rollTime / ROLL_TIME;
      s.rollAngle = s.rollStart + s.rollSign * TAU * smoothstep(0, 1, u);
      slip = s.rollSign * Math.sin(u * Math.PI) ** 2 * lerp(5, 10, rush);
      if (u >= 1) s.rollSign = 0;
    }
    // Respect both keyboard/stick cmd.y and gamepad/inverted cmd.lookY cleanly.
    const vertical = s.surfacing || cmd.flap ? 1 : clamp((cmd.y || 0) - (cmd.lookY || 0), -1, 1);
    // Along the surface the head levels off when cruising slowly; a fast upward
    // run toward open water keeps its climb pitch to launch cleanly into a breach.
    const openOverhead = s.pos[1] > -10 ? openWaterAt(land, s.pos[0], s.pos[2]) : true;
    const breachIntent = !s.surfacing && vertical > 0.3 && s.speed > BREACH_MIN_SPEED - 1.5 && openOverhead;
    let pitch = vertical * (s.surfacing ? 1.27 : 1.17);
    if (lead) pitch = Math.min(1.54, Math.atan2(Math.max(0.25, -s.pos[1]), Math.max(0.11, remaining)));
    if (pitch > 0 && !s.surfacing && !breachIntent) pitch *= smoothstep(0.5, 3.5, -s.pos[1]);
    s.pitch = damp(s.pitch, pitch, breachIntent ? 5.2 : 2.9, dt);

    const [x, y, z] = s.pos, dir = forwardOf(s.course, s.pitch);
    // Hydrothermal vent plumes and canyon currents physically propel & lift the dolphin.
    let vfx = 0, vfy = 0, vfz = 0;
    if (y < -45) {
      let sites = env?.seaSites || env?.sites || null;
      if (!sites) {
        const cx = Math.round(x / 285), cz = Math.round(z / 285);
        if (!cachedSites || cx !== cachedCellX || cz !== cachedCellZ || siteRefresh <= 0) {
          cachedSites = nearbySeaSites(land.seed, x, z, land);
          cachedCellX = cx;
          cachedCellZ = cz;
          siteRefresh = 0.5;
        }
        sites = cachedSites;
      }
      const push = ventCurrentAt(x, y, z, sites);
      vfx = push[0];
      vfy = push[1];
      vfz = push[2];
    }
    const vMag = Math.hypot(vfx, vfy, vfz);
    s.ventFlow = damp(s.ventFlow, clamp(vMag / 9, 0, 1), 6, dt);
    s.ventVec = [vfx, vfy, vfz];
    let curDx = 0, curDy = 0, curDz = 0;
    if (vMag > 0.05) {
      const along = vfx * dir[0] + vfy * dir[1] + vfz * dir[2];
      // Riding with the current grants full slipstream surge; cutting upstream meets gentle fusiform drag.
      const alongScale = along >= 0 ? 1.25 : 0.22;
      const px = dir[0] * along, py = dir[1] * along, pz = dir[2] * along;
      const rx = vfx - px, ry = vfy - py, rz = vfz - pz;
      curDx = (px * alongScale + rx * 0.72) * dt;
      curDy = (py * alongScale + ry * 0.85) * dt;
      curDz = (pz * alongScale + rz * 0.72) * dt;
      if ((along > 1.8 || vfy > 2.5) && ventPulseCooldown <= 0) {
        ventPulseCooldown = 1.6;
        s.events.push(['ventCurrent', { strength: s.ventFlow, lift: vfy, flow: 0.08 * s.ventFlow }]);
      }
    }

    const dx = (dir[0] * s.speed + Math.cos(s.course) * slip) * dt + curDx;
    const dz = (dir[2] * s.speed + Math.sin(s.course) * slip) * dt + curDz;
    // Spend the stroke on distance along the shelf. A rising bed takes some
    // of the forward travel, and pitching up lets the player climb steeper ribs.
    const dy = dir[1] * s.speed * dt + curDy;
    const flatStep2 = dx * dx + dz * dz, stride2 = flatStep2 + dy * dy;
    const stepCeiling = y + Math.max(0.68 * s.speed * dt + Math.max(0, curDy), dy);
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
    const roofAt = (f) => {
      const draft = land.iceDraftAt?.(x + dx * f, z + dz * f) || 0;
      return draft ? -draft - BELLY - Math.max(0, dir[1]) * 1.2 : WATERLINE;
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

    // True ballistic breaching: remove the -0.65 m glass ceiling when swimming fast
    // upward in open water, launching out of the waves in a parabolic arc!
    const canBreach =
      !s.surfacing &&
      !dip &&
      s.pitch > BREACH_MIN_PITCH &&
      s.speed > BREACH_MIN_SPEED &&
      bed < WALK_OUT &&
      openWaterAt(land, nx, nz);
    if (canBreach && ny >= WATERLINE) {
      s.breaching = true;
      s.breachTime = 0;
      s.breachPeak = Math.max(0, ny);
      breachSurgeTotal = 0;
      breachSurgeElapsed = 0;
      const launchVy = clamp(dir[1] * s.speed * 0.64, 7.8, 16.2);
      const launchHoriz = Math.sqrt(Math.max(1, s.speed * s.speed - launchVy * launchVy));
      s.vel = [Math.sin(s.course) * launchHoriz, launchVy, -Math.cos(s.course) * launchHoriz];
      s.pos = [nx, Math.max(WATERLINE + 0.05, ny), nz];
      s.bed = bed;
      if (!s.rollSign && Math.abs(steering) > 0.45) {
        s.rollSign = Math.sign(steering);
        s.rollStart = s.rollAngle;
        s.rollTime = 0;
      }
      s.events.push(['breach', {
        pos: [nx, 0, nz],
        speed: s.speed,
        pitch: s.pitch,
        vy: launchVy,
        strength: clamp(((s.speed - BREACH_MIN_SPEED) / (BURST - BREACH_MIN_SPEED)) * 0.7 + 0.3, 0.3, 1),
      }]);
      return null;
    }

    const roof = ny > -4 ? roofAt(go) : WATERLINE;
    // Only the narrow intertidal strip can be shallower than a dolphin's belly.
    s.pos = [nx, Math.max(bed + BELLY, Math.min(roof, ny)), nz];
    s.bed = bed;
    // Slide along a rib of limestone; the hollow between its legs stays open.
    const hit = seaObstacleAt(land.seed, ...s.pos, land);
    if (hit) {
      s.pos[0] += hit.nx * hit.depth;
      s.pos[2] += hit.nz * hit.depth;
      s.bed = land.heightAt(s.pos[0], s.pos[2]);
      const ice = s.pos[1] > -4 ? land.iceDraftAt?.(s.pos[0], s.pos[2]) || 0 : 0;
      s.pos[1] = clamp(s.pos[1] + hit.ny * hit.depth, s.bed + BELLY, ice ? -ice - BELLY : WATERLINE);
    }
    // Pitch the animal into terrain-guided movement, keeping its commanded
    // course level when the controls are released beyond the crest.
    const rise = s.pos[1] - y;
    const correction = smoothstep(0.05, 1, Math.abs(rise - dy) / dt);
    const trackPitch = Math.atan2(rise, Math.hypot(s.pos[0] - x, s.pos[2] - z));
    s.contourPitch = damp(s.contourPitch, (trackPitch - s.pitch) * correction, correction ? 15 : 9, dt);
    if (s.surfacing && s.pos[1] >= WATERLINE - 0.06 && openWaterAt(land, s.pos[0], s.pos[2])) return 'breach';
    // Safety net: if surfacing ever reaches solid ice without a valid lead, abort cleanly.
    if (s.surfacing && !lead && roof < WATERLINE - 0.02 && s.pos[1] >= roof - 0.08 && !openWaterAt(land, s.pos[0], s.pos[2])) {
      return abortIceSurfacing();
    }
    return null;
  }

  function pose(alpha) {
    const pos = V.lerp(previous.pos, s.pos, alpha);
    const yaw = lerp(previous.yaw, s.yaw, alpha), bank = lerp(previous.roll, s.roll, alpha);
    const pitch = lerp(previous.pitch + previous.contourPitch, s.pitch + s.contourPitch, alpha);
    const roll = bank + lerp(previous.rollAngle, s.rollAngle, alpha);
    return {
      form: 'dolphin', pos, yaw, pitch, roll, bank, quat: Q.euler(yaw, pitch, roll), depth: Math.max(0, -pos[1]),
      surfacing: s.surfacing, breaching: s.breaching, airborne: s.breaching,
      breachBoost: lerp(previous.breachBoost, s.breachBoost, alpha),
      ventFlow: lerp(previous.ventFlow, s.ventFlow, alpha),
      effort: lerp(previous.effort, s.effort, alpha), turn: lerp(previous.turnRate, s.turnRate, alpha),
      speed: lerp(previous.speed, s.speed, alpha), swimPhase: lerp(previous.swimPhase, s.swimPhase, alpha),
    };
  }

  return { state: s, place, update, pose, drain: () => s.events.splice(0) };
}
