// The distance-driven Blender cycles share phase zero with the controller's left footfall.
// The authored sweep supplies the step; the two-bone solve keeps its support on the landscape.
import { Q, V, clamp, lerp, smoothstep } from '../core/math.js';
import { personRunMix } from '../sim/wanderer.js';

const up = [0, 1, 0],
  forward = [0, 0, 1];
const fract = (n) => n - Math.floor(n);
const pose = (t, q) => ({ t, q });
const mixPose = (a, b, weight) =>
  weight === 0 ? a : weight === 1 ? b : pose(V.lerp(a.t, b.t, weight), Q.slerp(a.q, b.q, weight));

function aim(from, to) {
  const a = V.norm(from),
    b = V.norm(to),
    cosine = V.dot(a, b);
  if (cosine < -0.99999) return [...V.norm(V.cross(a, Math.abs(a[1]) < 0.8 ? up : forward)), 0];
  return Q.norm([...V.cross(a, b), 1 + cosine]);
}

function compile(clip) {
  const keys = {};
  for (const [name, track] of Object.entries(clip.tracks)) {
    if (track.length !== clip.frames || track.some((k) => k.length !== 7 || !k.every(Number.isFinite))) {
      throw new Error('Invalid wizard gait track ' + name);
    }
    keys[name] = track.map((k) => pose(k.slice(0, 3), Q.norm(k.slice(3))));
  }
  return { ...clip, keys };
}

function sample(clip, name, phase) {
  const track = clip.keys[name];
  const f = phase * track.length,
    i = Math.floor(f);
  return mixPose(track[i], track[(i + 1) % track.length], f - i);
}

function rotateXZ(p, heading) {
  const c = Math.cos(heading),
    s = Math.sin(heading);
  return [-c * p[0] + s * p[2], p[1], -s * p[0] - c * p[2]];
}

function legTo(B, side, goal, soleQ) {
  const thigh = B[7 + side],
    shin = B[9 + side],
    foot = B[11 + side];
  const upper = V.sub(shin.t, thigh.t),
    lower = V.sub(foot.t, shin.t);
  const a = V.len(upper),
    b = V.len(lower),
    ray = V.sub(goal, thigh.t),
    axis = V.norm(ray);
  const d = clamp(V.len(ray), Math.abs(a - b) + 1e-5, a + b - 1e-5);
  const along = (a * a + d * d - b * b) / (2 * d);
  const originalAxis = V.norm(V.sub(foot.t, thigh.t));
  let pole = V.sub(upper, V.scale(originalAxis, V.dot(originalAxis, upper)));
  if (V.len(pole) < 0.005) pole = forward;
  const bend = V.sub(pole, V.scale(axis, V.dot(axis, pole)));
  const offset = V.add(V.scale(axis, along), V.scale(V.norm(bend), Math.sqrt(Math.max(0, a * a - along * along))));
  const knee = V.add(thigh.t, offset),
    ankle = V.mad(thigh.t, axis, d);
  thigh.q = Q.mul(aim(upper, offset), thigh.q);
  shin.q = Q.mul(aim(lower, V.sub(ankle, knee)), shin.q);
  shin.t = knee;
  foot.t = ankle;
  foot.q = soleQ;
}

export class WizardGait {
  constructor(performance) {
    this.walk = compile(performance.gaits.walk);
    this.run = compile(performance.gaits.run);
    this.weight = 0;
    this.runWeight = 0;
    this.phase = 0;
    this.feet = [{}, {}];
    const sole = performance.sole;
    this.soles = sole && [sole.map(([x, y, z]) => [-x, y, z]), sole];
  }

  resetContacts() {
    this.feet = [{}, {}];
    this.shift = [0, 0, 0];
    this.lowering = 0;
    this.hasContacts = false;
  }

  advance(w, dt) {
    this.dt = dt;
    this.phase = fract(w.phase);
    const moving = w.anim === 'walk' || w.anim === 'run' || (w.anim === 'read' && w.speed > 0.25);
    const target = moving ? smoothstep(0.18, 1.25, w.speed) : 0;
    this.weight += (target - this.weight) * (1 - Math.exp(-dt * (moving ? 14 : 19)));
    if (Math.abs(this.weight - target) < 0.0015) this.weight = target;
    this.runWeight = personRunMix(w.speed);
    this.stance = lerp(this.walk.stance, this.run.stance, this.runWeight);
    this.landing = moving && this.wasFalling ? 1 : Math.max(0, (this.landing || 0) - 6 * dt);
    this.wasFalling = w.anim === 'fall';
    if (this.wasFalling && w.speed > 0.8 && w.groundAt) {
      const clearance = Math.max(0, w.y - Math.max(-1.15, w.groundAt(w.x, w.z)));
      const vy = w.vy || 0,
        timeToImpact = (vy + Math.sqrt(vy * vy + 38 * clearance)) / 19;
      const stride = lerp(this.walk.stride, this.run.stride, this.runWeight);
      this.phase = fract(Math.round((w.phase + (w.speed * timeToImpact) / stride) * 2) / 2);
      this.landing = 1 - smoothstep(0.035, 0.72, clearance);
    }
  }

  sample(name) {
    if (!this.walk.keys[name] || !this.run.keys[name]) return null;
    if (this.runWeight === 0) return sample(this.walk, name, this.phase);
    if (this.runWeight === 1) return sample(this.run, name, this.phase);
    return mixPose(sample(this.walk, name, this.phase), sample(this.run, name, this.phase), this.runWeight);
  }

  plant(B, w) {
    if (!w.groundAt || !this.soles || ['jump', 'fall', 'swim'].includes(w.anim)) {
      if (this.hasContacts) this.resetContacts();
      return;
    }
    this.hasContacts = true;
    const origin = [w.x, w.y, w.z];
    const world = (p) => V.add(origin, rotateXZ(p, w.heading));
    const local = (p) => rotateXZ(V.sub(p, origin), -w.heading);
    const height = (x, z) => Math.max(w.groundAt(x, z), -1.15);
    const goals = [];
    let shift = [0, 0, 0],
      supports = 0;
    for (let i = 0; i < 2; i++) {
      const foot = B[11 + i],
        state = this.feet[i];
      const cycle = Math.floor(w.phase + i * 0.5),
        phase = fract(w.phase + i * 0.5);
      const moving = w.speed > 0.15 && this.weight > 0.01;
      let stance = moving ? phase < this.stance : !!state.anchor || this.weight < 0.025;
      if (!state.anchor && w.speed < 0.8 && this.weight < 0.78 && foot.t[1] < 0.16) stance = true;
      // Finish a braking stride with a short collecting step. Otherwise a long
      // sprint footprint can hold the pelvis in a lunge after the player stops.
      const home = world([i ? 0.095 : -0.095, 0, 0]);
      if (w.speed > 0.8) state.gathered = false;
      if (
        !state.gather &&
        !state.gathered &&
        state.ankle &&
        w.speed < 0.85 &&
        this.weight < 0.92 &&
        this.feet[1 - i].anchor &&
        !this.feet[1 - i].gather &&
        Math.hypot(home[0] - state.ankle[0], home[2] - state.ankle[2]) > 0.19
      ) {
        state.gather = { from: state.ankle, elapsed: 0 };
        state.anchor = null;
      }
      if (state.gather) stance = false;
      if (moving && cycle !== state.cycle) {
        state.anchor = null;
        state.correction = null;
      }
      state.cycle = cycle;
      const site = stance && state.anchor ? state.anchor : world(foot.t);
      const h = 0.12,
        dx = (height(site[0] + h, site[2]) - height(site[0] - h, site[2])) / (2 * h);
      const dz = (height(site[0], site[2] + h) - height(site[0], site[2] - h)) / (2 * h);
      const normal = V.norm(rotateXZ([-dx, 1, -dz], -w.heading));
      const terrainQ = aim(up, normal);
      if (stance && !state.anchor) state.heading = w.heading;
      const yaw = stance ? Q.axis(up, w.heading - state.heading) : Q.identity();
      const flatQ = Q.mul(yaw, foot.q),
        soleQ = Q.mul(terrainQ, flatQ);
      let lowest = Infinity,
        contact;
      const [x, y, z, r] = flatQ;
      const vertical = [2 * (x * y + z * r), 1 - 2 * (x * x + z * z), 2 * (y * z - x * r)];
      for (const p of this.soles[i]) {
        const y = V.dot(vertical, p);
        if (y < lowest) {
          lowest = y;
          contact = p;
        }
      }
      const under = Q.rotate(soleQ, contact);
      let goal = [...foot.t];
      if (stance) {
        // The support point moves along the tread as the heel rolls onto the
        // toe. A new support inherits that material point's last world position.
        const pinned = state.anchor
          ? V.add(state.anchor, rotateXZ(Q.rotate(state.rotation, V.sub(contact, state.contact)), state.bodyHeading))
          : world(V.add(goal, under));
        pinned[1] = height(pinned[0], pinned[2]);
        state.anchor = pinned;
        state.contact = contact;
        state.rotation = soleQ;
        state.bodyHeading = w.heading;
        goal = V.sub(local(pinned), under);
        state.correction = V.sub(goal, foot.t);
      } else {
        state.anchor = null;
        const at = world(V.add(goal, under));
        // On a slope, retain the Blender swing height above each passing patch of ground.
        goal[1] += clamp(height(at[0], at[2]) - w.y, -0.55, 0.55);
        const fade = 1 - smoothstep(0, 0.12, phase - this.stance);
        if (state.correction && fade) {
          goal[0] += state.correction[0] * fade;
          goal[2] += state.correction[2] * fade;
        }
        goal[1] = Math.max(goal[1], height(at[0], at[2]) - w.y - under[1]);
        if (state.gather) {
          state.gather.elapsed += this.dt;
          const u = clamp(state.gather.elapsed / 0.2);
          const contactAt = V.add(home, rotateXZ(under, w.heading));
          home[1] = height(contactAt[0], contactAt[2]) - under[1];
          const step = V.lerp(state.gather.from, home, smoothstep(0, 1, u));
          step[1] += 0.065 * Math.sin(Math.PI * u);
          goal = local(step);
          const underStep = world(V.add(goal, under));
          goal[1] = Math.max(goal[1], height(underStep[0], underStep[2]) - w.y - under[1]);
          if (u >= 1) {
            state.gather = null;
            state.gathered = true;
          }
        }
      }
      state.stance = stance;
      const hip = B[7 + i].t,
        knee = B[9 + i].t;
      const reach = V.dist(hip, knee) + V.dist(knee, foot.t) - 0.001;
      const nearingGround = stance ? 1 : smoothstep(0.82, 0.99, phase);
      const offset = [goal[0] - hip[0], 0, goal[2] - hip[2]],
        horizontal = V.len(offset);
      const standing = Math.max(0, hip[1] - goal[1] - 0.13);
      const excess = horizontal - Math.sqrt(Math.max(0, reach * reach - standing * standing));
      if (stance && excess > 0 && horizontal > 0.01) {
        shift = V.mad(shift, offset, Math.min(0.2, excess) / horizontal);
        supports++;
      }
      goals.push({ goal, soleQ, reach, nearingGround });
    }
    // Transfer the hips over a stretched support foot on a brake or steep step.
    // Then lower the pelvis only as far as its remaining reach requires.
    if (supports) shift = V.scale(shift, 1 / supports);
    this.shift = V.lerp(this.shift || [0, 0, 0], shift, 1 - Math.exp(-18 * this.dt));
    let drop = 0;
    for (let i = 0; i < 2; i++) {
      const { goal, reach, nearingGround } = goals[i],
        hip = V.add(B[7 + i].t, this.shift);
      const horizontal = Math.hypot(goal[0] - hip[0], goal[2] - hip[2]);
      drop = Math.max(
        drop,
        nearingGround * (hip[1] - goal[1] - Math.sqrt(Math.max(0, reach * reach - horizontal * horizontal)))
      );
    }
    drop = this.lowering = Math.max(Math.min(drop, 0.3), (this.lowering || 0) * Math.exp(-18 * this.dt));
    for (const bone of B) bone.t = V.add(bone.t, [this.shift[0], -drop, this.shift[2]]);
    for (let i = 0; i < 2; i++) {
      legTo(B, i, goals[i].goal, goals[i].soleQ);
      this.feet[i].ankle = world(B[11 + i].t);
    }
  }
}

export { mixPose };
