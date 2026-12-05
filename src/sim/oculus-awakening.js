// The home animal rests among the glass sponges. Passing its ridge wakes it.
// The longer, hostile gaze is handled separately by the territory simulation.
import { clamp, damp, smoothstep, V } from '../core/math.js';

const REST_YAW = 1.24, REST_PITCH = -.12;

function ridgePerch(site, land) {
  const bed = land.readBedPatch?.(-104, -278) ?? ((x, z) => land.heightAt(x, z));
  let best = null, bestScore = Infinity;
  for (let x = -108; x <= -96; x += 2) {
    for (let z = -284; z <= -270; z += 2) {
      const floor = bed(x, z);
      if (floor > -280 || floor < -321) continue;
      // The rear of the mantle points west and down the ridge. The soft
      // skirts can brush the shelf while the solid bell clears the rock.
      const y = Math.max(floor + 14, bed(x - 5, z - 2) + 7, bed(x - 11, z - 4) + 5);
      if (y > -255) continue;
      const score = Math.abs(y + 277) + .55 * Math.hypot(x + 103, z + 277);
      if (score < bestScore) {
        bestScore = score;
        best = [x, y, z];
      }
    }
  }
  // Some seeds have open ocean at the home coordinates.
  return best ?? [site.x, site.y, site.z];
}

export function createOculusAwakening(site, land) {
  const perch = ridgePerch(site, land);
  let observed = 0, age = -1, yaw = REST_YAW, pitch = REST_PITCH, bend = 0;
  let center = perch, previousAxis = null;
  return function step(dt, animal, body, camera, visible) {
    if (age < 0) {
      const delta = V.sub(center, camera.pos);
      const inView = V.dot(delta, camera.forward) > .53 * V.len(delta);
      const near = V.dist(center, body.pos) < 92 && body.y < -227;
      // A swimmer banking away may still see the ridge in the chase camera.
      const dx = center[0] - body.x, dz = center[2] - body.z;
      const approaching = dx * Math.sin(body.yaw) - dz * Math.cos(body.yaw) > .35 * Math.hypot(dx, dz);
      observed = clamp(observed + dt * (near && visible && inView && approaching ? 1 : -2), 0, .50);
      if (observed >= .44) age = 0;
    }
    if (age >= 0) age = Math.min(age + dt, 8);
    const wake = smoothstep(0, 2.70, age), turn = smoothstep(.25, 2.75, age);

    // The dorsal fans open first. A rising arc clears the ledge before the
    // animal settles into its patrol over deep water.
    const travel = smoothstep(.32, 6.4, age);
    center = V.lerp(perch, animal.center, travel);
    center[1] += 3.8 * Math.sin(Math.PI * travel);
    const [dx, dy, dz] = V.sub(body.pos, center);
    const bearing = Math.atan2(dx, dz) - yaw;
    const yawError = Math.atan2(Math.sin(bearing), Math.cos(bearing));
    const elevation = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -.82, .82);
    const lift = smoothstep(.25, 1.04, age);
    yaw += clamp(yawError * (1 - Math.exp(-2.35 * dt)), -1.52 * dt, 1.52 * dt) * lift;
    pitch = damp(pitch, elevation, 1.7 * lift, dt);

    // Work in the mantle's axes, relative to the globe at [0, 1, 5]. The
    // vertex shader uses these same local slopes to point the iris.
    const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const side = c * dx - s * dz, axial = s * dx + c * dz;
    const up = cp * dy - sp * axial - 1, front = sp * dy + cp * axial - 5;
    const rangeToIris = Math.max(.01, Math.hypot(side, up, front));
    const opening = smoothstep(.16, 1.38, age);
    const eyeAim = [
      -.48 * (1 - turn) + turn * .65 * clamp(side / rangeToIris, -.72, .72),
      -.17 * (1 - turn) + turn * .65 * clamp(up / rangeToIris, -.53, .53),
    ];

    // Measure the globe's angular velocity in world space. Both the mantle
    // pivot and the eye turning in its socket contribute to the first bend.
    const [ix, iy, iz] = V.norm([...eyeAim, 1]);
    const ahead = iz * cp - iy * sp;
    const axis = [ix * c + ahead * s, iy * cp + iz * sp, ahead * c - ix * s];
    const lastAxis = previousAxis ?? axis;
    const arc = V.cross(lastAxis, axis);
    const speed = Math.atan2(V.len(arc), V.dot(lastAxis, axis)) / Math.max(dt, .0001);
    previousAxis = axis;
    const envelope = opening * (1 - smoothstep(2.65, 3.35, age));
    bend = damp(bend, envelope * smoothstep(.05, .84, speed), 7, dt);
    return { center, yaw, pitch, eyeAim, wake, turn,
      turnBend: bend, turnSide: arc[1] < 0 ? -1 : 1, shut: 1 - opening };
  };
}
