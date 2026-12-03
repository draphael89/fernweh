// The eye that follows: it lags in turns, leans a little, and widens with speed.
import { V, Q, damp, smoothstep, clamp } from '../core/math.js';
import { noise3 } from '../core/rng.js';
import { forwardOf } from './flight.js';

export const CAMERA_MODES = ['chase', 'eyes', 'wide'];

export function createCamera(land) {
  const c = {
    mode: 'chase',
    pos: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1],
    fov: 1.05, yaw: 0, pitch: 0, roll: 0, dist: 15, time: 0, ready: false,
    look: [0, 0], orbit: 0,
    prevPos: [0, 0, 0],
  };

  function aim(from, to, roll) {
    const f = V.norm(V.sub(to, from));
    let r = V.norm(V.cross(f, [0, 1, 0]));
    let u = V.cross(r, f);
    const cs = Math.cos(roll), sn = Math.sin(roll);
    [r, u] = [V.sub(V.scale(r, cs), V.scale(u, sn)), V.add(V.scale(u, cs), V.scale(r, sn))];
    Object.assign(c, { forward: f, right: r, up: u });
  }

  let prev = null;
  const snap = () => ({ pos: [...c.pos], forward: [...c.forward], up: [...c.up], fov: c.fov });

  // The view between the last two ticks.
  function sample(alpha) {
    const a = prev || snap();
    const forward = V.norm(V.lerp(a.forward, c.forward, alpha));
    const right = V.norm(V.cross(forward, V.lerp(a.up, c.up, alpha)));
    return {
      pos: V.lerp(a.pos, c.pos, alpha), forward, right, up: V.cross(right, forward),
      fov: a.fov + (c.fov - a.fov) * alpha, mode: walking && c.mode === 'eyes' ? 'foot' : c.mode,
    };
  }

  let walking = false;
  let mix = null;     // easing from one way of seeing to another

  function ease(dt) {
    if (!mix) return;
    mix.t += dt;
    const k = smoothstep(0, mix.seconds, mix.t);
    if (k >= 1) { mix = null; return; }
    const from = mix.from;
    c.pos = V.lerp(from.pos, c.pos, k);
    const forward = V.norm(V.lerp(from.forward, c.forward, k));
    const right = V.norm(V.cross(forward, V.lerp(from.up, c.up, k)));
    Object.assign(c, { forward, right, up: V.cross(right, forward), fov: from.fov + (c.fov - from.fov) * k });
  }

  function update(dt, pose, bird, opts) {
    walking = false;
    const before = c.ready ? snap() : null;
    move(dt, pose, bird, opts);
    ease(dt);
    prev = before || snap();
  }

  // On foot: over the shoulder, or through your own eyes, looking wherever you look.
  function follow(dt, who, { yaw, pitch }) {
    walking = true;
    const before = c.ready ? snap() : null;
    c.time += dt;
    c.ready = true;
    c.yaw = yaw;
    c.pitch = pitch;
    c.roll = damp(c.roll, 0, 6, dt);
    const swim = who.anim === 'swim';
    const bob = who.anim === 'run' || who.anim === 'walk' ? Math.sin(who.phase * Math.PI * 4) * (who.anim === 'run' ? 0.055 : 0.025) : 0;
    const head = [who.x, Math.max(who.y + 1.55, swim ? 0.55 : -1e9) + bob, who.z];
    const dir = forwardOf(yaw, pitch);
    const right = [Math.cos(yaw), 0, Math.sin(yaw)];
    if (c.mode === 'eyes') {
      c.pos = head;
      aim(head, V.add(head, dir), c.roll);
      c.fov = damp(c.fov, who.anim === 'run' ? 1.2 : 1.08, 4, dt);
    } else {
      const far = c.mode === 'wide' ? 12 : 4.3;
      c.dist = damp(c.dist > 20 ? far : c.dist, far + (who.anim === 'run' ? 0.7 : 0), 3.5, dt);
      const shoulder = c.mode === 'wide' ? 0 : 0.62;
      const anchor = V.add(head, V.scale(right, shoulder));
      const eye = V.add(V.mad(anchor, dir, -c.dist), [0, 0.2 + (c.mode === 'wide' ? 1.6 : 0), 0]);
      // Never under the grass.
      const floor = land.surfaceAt(eye[0], eye[2]) + 0.55;
      if (eye[1] < floor) eye[1] = floor;
      c.pos = eye;
      aim(eye, V.add(V.mad(anchor, dir, 12), [0, 0.1, 0]), c.roll);
      c.fov = damp(c.fov, who.anim === 'run' ? 1.08 : 0.99, 4, dt);
    }
    ease(dt);
    prev = before || snap();
  }

  function move(dt, pose, bird, { title = false, sunYaw = null } = {}) {
    c.time += dt;
    const speed = bird.speed;
    const rush = smoothstep(45, 160, speed);
    if (!c.ready) {
      c.yaw = pose.yaw;
      c.pitch = pose.pitch;
      c.ready = true;
    }
    const turn = Math.atan2(Math.sin(pose.yaw - c.yaw), Math.cos(pose.yaw - c.yaw));
    c.yaw += turn * (1 - Math.exp(-dt * 4.3));
    c.pitch = damp(c.pitch, pose.pitch * 0.86, 3.6, dt);

    if (title) {
      // Looking partway toward the low sun, with the bird off to the right of the words.
      c.orbit += dt * 0.06;
      const toSun = sunYaw === null ? 0.7 : Math.atan2(Math.sin(sunYaw - pose.yaw), Math.cos(sunYaw - pose.yaw));
      const a = pose.yaw + clamp(toSun * 0.62, -1.05, 1.05) + Math.sin(c.orbit) * 0.22;
      const look = forwardOf(a, 0);
      const eye = [pose.pos[0] - look[0] * 17, pose.pos[1] + 2.6 + Math.sin(c.orbit * 1.7) * 1.1, pose.pos[2] - look[2] * 17];
      eye[1] = Math.max(eye[1], land.surfaceAt(eye[0], eye[2]) + 2);
      c.pos = eye;
      const left = [-Math.cos(a), 0, -Math.sin(a)];
      aim(eye, [pose.pos[0] + left[0] * 4.6, pose.pos[1] + 2.7, pose.pos[2] + left[2] * 4.6], 0);
      c.fov = 0.9;
      return;
    }

    if (c.mode === 'eyes') {
      const head = V.add(pose.pos, Q.rotate(pose.quat, [0, 0.75, -2.1]));
      c.pos = head;
      c.forward = Q.rotate(pose.quat, [0, 0, -1]);
      c.right = Q.rotate(pose.quat, [1, 0, 0]);
      c.up = Q.rotate(pose.quat, [0, 1, 0]);
      c.fov = damp(c.fov, 1.12 + rush * 0.38, 3, dt);
    } else {
      const wide = c.mode === 'wide';
      const wantDist = (wide ? 52 : 12.6) + rush * (wide ? 8 : 3.4) - bird.tuck * 1.6;
      c.dist = damp(c.dist, wantDist, 2.4, dt);
      const dir = forwardOf(c.yaw + c.look[0], clamp(c.pitch + c.look[1], -1.4, 1.4));
      const lift = (wide ? 11 : 3.9) - rush * 0.7;
      const eye = V.add(V.mad(pose.pos, dir, -c.dist), [0, lift, 0]);
      // Never let the ground swallow the view.
      const floor = land.surfaceAt(eye[0], eye[2]) + 1.7;
      if (eye[1] < floor) eye[1] = floor;
      const target = V.add(V.mad(pose.pos, forwardOf(c.yaw, c.pitch), wide ? 26 : 13), [0, wide ? 1 : 2.15, 0]);
      c.pos = eye;
      c.roll = damp(c.roll, clamp(bird.roll, -1.3, 1.3) * 0.3, 3.2, dt);
      aim(eye, target, c.roll);
      c.fov = damp(c.fov, 0.98 + rush * 0.46 + bird.skim * 0.09, 2.6, dt);
    }

    // Air buffets the view at speed and near the ground.
    const shake = smoothstep(82, 175, speed) * 0.0052 + bird.skim * 0.0016 + bird.wall * 0.012;
    if (shake > 0.00005) {
      const t = c.time * 17;
      c.forward = V.norm(V.add(c.forward, V.add(V.scale(c.right, noise3(t, 0, 0, 3) * shake), V.scale(c.up, noise3(0, t, 0, 4) * shake))));
      c.right = V.norm(V.cross(c.forward, c.up));
      c.up = V.cross(c.right, c.forward);
    }
  }

  // A still orbit around the bird, for photographs.
  c.hold = (pose, orbit) => {
    const dir = forwardOf(orbit.yaw, orbit.pitch);
    const eye = V.mad(pose.pos, dir, -orbit.distance);
    eye[1] = Math.max(eye[1], land.surfaceAt(eye[0], eye[2]) + 0.9);
    c.pos = eye;
    aim(eye, V.add(pose.pos, [0, 0.6, 0]), 0);
    c.fov = 0.9;
    prev = snap();
  };
  c.update = update;
  c.follow = follow;
  c.sample = sample;
  c.blend = (seconds) => { mix = { from: snap(), t: 0, seconds }; };
  c.cycle = () => {
    c.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(c.mode) + 1) % CAMERA_MODES.length];
    c.blend(0.45);
    return c.mode;
  };
  c.snap = () => { c.ready = false; c.dist = 13.2; c.roll = 0; mix = null; };
  return c;
}
