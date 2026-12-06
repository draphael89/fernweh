// Each sewn gore pivots at the belt. The gait keys lift the wool around a passing
// leg; a coupled, damped ring carries wind, braking and rotational inertia around it.
import { Q, V, clamp, smoothstep } from '../core/math.js';

const identity = [0, 0, 0, 1],
  zero = [0, 0, 0];
const TURN = 2 * Math.PI;
const limited = (v, max) => V.scale(v, Math.min(1, max / (V.len(v) || 1)));

// Sweep the same hose, shaft and toe fitting forms used for the Blender keys
// against the final terrain-adjusted legs, in the resting pelvis coordinates.
function fittingForms(B, pelvisHead) {
  const inv = B[0].q.map((n, i) => (i < 3 ? -n : n)),
    forms = [];
  function add(bone, offset, radius) {
    const pt = V.add(bone.t, Q.rotate(bone.q, offset));
    forms.push([V.add(pelvisHead, Q.rotate(inv, V.sub(pt, B[0].t))), radius]);
  }
  for (let i = 0; i < 2; i++) {
    for (const [z, r] of [
      [0.855, 0.091],
      [0.76, 0.087],
      [0.64, 0.08],
      [0.53, 0.07],
      [0.47, 0.069],
    ])
      add(B[7 + i], [0, z - 0.91, -0.009], r);
    for (const [z, r] of [
      [0.41, 0.066],
      [0.36, 0.077],
      [0.325, 0.072],
      [0.24, 0.065],
      [0.15, 0.061],
    ])
      add(B[9 + i], [0, z - 0.47, -0.008], r);
    for (const [f, z, r] of [
      [-0.038, 0.08, 0.055],
      [0.035, 0.072, 0.064],
      [0.108, 0.062, 0.06],
      [0.158, 0.054, 0.045],
    ])
      add(B[11 + i], [0, z - 0.105, f], r);
  }
  return forms;
}

function contactAngle(panel, forms, hinge = panel.pivot, lower = false) {
  let angle = lower ? -0.3 : 0;
  for (const [pt, r] of forms) {
    if (pt[1] + r < panel.bottom) continue;
    const v = V.sub(pt, hinge),
      radial = V.dot(v, panel.dir),
      height = -v[1];
    if (panel.tip && ((!lower && Math.hypot(height, radial) - r > panel.span + 0.065) || (lower && height < -0.035)))
      continue;
    const tangent = Math.abs(V.dot(v, panel.axis));
    const d =
      radial -
      (panel.tip
        ? (1.25 - 0.33 * panel.front) * Math.max(0, tangent - r - 0.039 - 0.02 * panel.front)
        : 0.92 * Math.max(0, tangent - r - 0.042));
    if (lower && height < 0 && d < 0) continue;
    const h = Math.max(0.015, height);
    const opening =
      Math.atan2(d, h) +
      Math.asin(Math.min(0.97, (r + (panel.tip ? 0.023 + 0.011 * panel.front : 0.017)) / Math.hypot(h, d))) -
      (panel.tip ? 0.04 : 0.022);
    angle = Math.max(angle, panel.tip ? Math.min(1.31 + 0.35 * Math.max(0, panel.dir[2]), opening) : opening);
  }
  return angle;
}

export class WizardWool {
  constructor(rig, pelvisHead) {
    this.pelvisHead = pelvisHead;
    this.panels = rig
      .filter((b) => b.hem >= 0)
      .sort((a, b) => a.hem - b.hem)
      .map((b) => {
        const angle = (TURN * b.hem) / 16,
          x = Math.sin(angle),
          z = Math.cos(angle);
        return {
          name: b.name,
          rest: V.sub(b.head, pelvisHead),
          ray: V.sub(b.tail, b.head),
          dir: [x, 0, z],
          axis: [-z, 0, x],
          pivot: [0.151 * x, 1.054, 0.108 * z],
          bottom: 0.29 + 0.07 * Math.max(0, z) - 0.13 * Math.max(0, -z),
          offset: [...zero],
          velocity: [...zero],
        };
      });
    for (const b of rig.filter((b) => b.tip >= 0)) {
      const p = this.panels[b.tip];
      p.tip = {
        name: b.name,
        rest: V.sub(b.head, V.add(pelvisHead, p.rest)),
        ray: V.sub(b.tail, b.head),
        offset: [...zero],
        velocity: [...zero],
      };
      p.front = smoothstep(0.12, 0.62, p.dir[2]);
      p.span = V.dist(b.head, p.pivot) + 0.34 * p.front;
      p.knee = V.sub(b.head, p.pivot);
      p.bottom = 0.27 + 0.074 * Math.max(0, p.dir[2]) - 0.12 * Math.max(0, -p.dir[2]);
    }
    for (const b of rig.filter((b) => b.chart >= 0)) {
      const p = this.panels[b.chart];
      const knee = V.add(V.add(pelvisHead, p.rest), p.tip.rest);
      p.chart = { name: b.name, rest: V.sub(b.head, knee), curl: 0, velocity: 0 };
    }
  }

  reset() {
    this.last = null;
    for (const p of this.panels) {
      p.offset = [...zero];
      p.velocity = [...zero];
      p.clearance = 0;
      if (p.tip) {
        p.tip.lastRay = null;
        p.tip.clearance = 0;
        p.tip.offset = [...zero];
        p.tip.velocity = [...zero];
      }
      if (p.chart) {
        p.chart.curl = 0;
        p.chart.velocity = 0;
      }
    }
  }

  update(gait, w, B, air, dt) {
    const pelvis = B[0];
    const panels = this.panels,
      frames = Math.max(1, Math.ceil(dt * 120)),
      h = dt / frames;
    const heading = w.heading,
      c = Math.cos(heading),
      s = Math.sin(heading);
    const vx = w.vx ?? Math.sin(heading) * w.speed,
      vz = w.vz ?? -Math.cos(heading) * w.speed;
    const acceleration =
      dt && this.last
        ? limited(
            [
              (c * (vx - this.last.vx) + s * (vz - this.last.vz)) / dt,
              0,
              (-s * (vx - this.last.vx) + c * (vz - this.last.vz)) / dt,
            ],
            36
          )
        : zero;
    const turn =
      dt && this.last
        ? clamp(Math.atan2(Math.sin(heading - this.last.heading), Math.cos(heading - this.last.heading)) / dt, -6, 6)
        : 0;
    this.acceleration = acceleration;
    this.turn = turn;
    if (dt || !this.last) this.last = { vx, vz, heading };
    this.time = (this.time || 0) + dt;
    const forms = fittingForms(B, this.pelvisHead);
    const invPelvis = pelvis.q.map((n, i) => (i < 3 ? -n : n));
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i],
        key = gait.sample(p.name);
      const q = key ? Q.slerp(identity, key.q, gait.weight) : identity;
      const opening = 2 * Math.atan2(V.dot(q, p.axis), q[3]);
      let bound = Math.max(opening, contactAngle(p, forms));
      if (p.tip && p.dir[2] < -0.25) {
        // A lifted heel carries the knee course first; the weighted border can
        // hang from that raised seam rather than turning up like a stiff brim.
        for (let j = 0; j < 8 && bound < 1.16; j++) {
          const hinge = V.add(p.pivot, Q.rotate(Q.axis(p.axis, bound), p.knee));
          const spare = contactAngle(p, forms, hinge, true) - 0.53;
          if (spare <= 0.018) break;
          bound += Math.min(0.09, 0.33 * spare);
        }
      }
      const extra = Math.max(0, bound - opening);
      p.opening = opening + extra;
      p.clearance = Math.max(extra, (p.clearance || 0) * Math.exp(-15 * dt));
      const correction = Q.axis(p.axis, p.clearance);
      const localPin = V.sub(p.pivot, this.pelvisHead);
      const localHead = key ? V.mad(p.rest, key.t, gait.weight) : p.rest;
      p.pin = V.add(pelvis.t, Q.rotate(pelvis.q, localPin));
      p.q = Q.mul(pelvis.q, Q.mul(correction, q));
      p.t = V.add(p.pin, Q.rotate(Q.mul(pelvis.q, correction), V.sub(localHead, localPin)));
      p.tangent = [p.dir[2], 0, -p.dir[0]];
      const force = V.add(V.scale(air, 0.94), V.scale(acceleration, 0.52));
      // The body shelters the windward side. Pressure catches a passing fold
      // and pulls the adjoining wool around the leg without collapsing the panel.
      const outward = Math.max(0, V.dot(force, p.dir));
      const ripple = Math.sin(this.time * 4.3 + (i * TURN) / panels.length - w.phase * TURN * 0.13);
      p.force = V.add(
        V.scale(p.dir, outward + 0.22 * turn * turn),
        V.scale(p.tangent, 0.54 * V.dot(force, p.tangent) - 1.3 * turn)
      );
      p.force[1] = 0.8 * outward + 0.65 * Math.abs(turn) + ripple * (0.16 + 0.2 * outward);
      if (p.tip) {
        const tip = p.tip,
          key = gait.sample(tip.name);
        tip.localQ = key ? Q.slerp(identity, key.q, gait.weight) : identity;
        tip.localT = key ? V.mad(tip.rest, key.t, gait.weight) : tip.rest;
        const ray = Q.rotate(p.q, Q.rotate(tip.localQ, tip.ray));
        const sweep = dt && tip.lastRay ? limited(V.scale(V.sub(ray, tip.lastRay), -2.2 / dt), 9) : zero;
        if (dt || !tip.lastRay) tip.lastRay = ray;
        // The lower wool and weighted chart hang from the moving seam. Their
        // inertia delays reversal as the raised rear gores fall back down.
        tip.force = V.add(V.scale(p.force, 0.68), sweep);
        tip.force[1] -= 3.4;
        if (p.chart) {
          const chart = p.chart,
            key = gait.sample(chart.name);
          chart.localQ = key ? Q.slerp(identity, key.q, gait.weight) : identity;
          chart.localT = key ? V.mad(chart.rest, key.t, gait.weight) : chart.rest;
          chart.load = 0.48 * V.dot(force, p.dir) + 0.32 * Math.abs(turn) - 0.9;
        }
      }
    }
    for (let step = 0; step < frames; step++) {
      for (let i = 0; i < panels.length; i++) {
        const p = panels[i],
          left = panels[(i + panels.length - 1) % panels.length],
          right = panels[(i + 1) % panels.length];
        const adjacent = V.sub(V.add(left.offset, right.offset), V.scale(p.offset, 2));
        const push = V.add(p.force, V.add(V.scale(adjacent, 58), V.scale(p.offset, -76)));
        p.velocity = V.mad(V.scale(p.velocity, Math.exp(-7.6 * h)), push, h);
        if (p.tip) {
          const tip = p.tip;
          const sewn = V.sub(V.add(left.tip.offset, right.tip.offset), V.scale(tip.offset, 2));
          const pull = V.add(tip.force, V.add(V.scale(sewn, 34), V.scale(tip.offset, -54)));
          tip.velocity = V.mad(V.scale(tip.velocity, Math.exp(-6.6 * h)), pull, h);
        }
      }
      for (const p of panels) {
        p.offset = limited(V.mad(p.offset, p.velocity, h), 0.12);
        const inward = V.dot(p.offset, p.dir);
        if (inward < -0.003) p.offset = V.mad(p.offset, p.dir, -0.003 - inward);
        if (p.tip) p.tip.offset = limited(V.mad(p.tip.offset, p.tip.velocity, h), 0.1);
        if (p.chart) {
          const chart = p.chart;
          chart.velocity = chart.velocity * Math.exp(-6.8 * h) + (chart.load - 55 * chart.curl) * h;
          chart.curl = clamp(chart.curl + chart.velocity * h, -0.1, 0.24);
        }
      }
    }
    for (const p of panels) {
      const ray = V.sub(V.add(p.t, Q.rotate(p.q, p.ray)), p.pin);
      const offset = [...p.offset];
      const tip = V.add(V.add(p.pin, ray), offset);
      if (w.groundAt && tip[1] < 0.4) {
        const ground = w.groundAt(w.x - c * tip[0] + s * tip[2], w.z - s * tip[0] - c * tip[2]) - w.y;
        offset[1] += clamp(ground + 0.065 - tip[1], 0, 0.12);
      }
      const a = V.norm(ray),
        b = V.norm(V.add(ray, offset));
      const rotation = Q.norm([...V.cross(a, b), 1 + V.dot(a, b)]);
      p.q = Q.mul(rotation, p.q);
      p.t = V.add(p.pin, Q.rotate(rotation, V.sub(p.t, p.pin)));
      if (p.tip) {
        const tip = p.tip;
        tip.t = V.add(p.t, Q.rotate(p.q, tip.localT));
        const base = Q.mul(p.q, tip.localQ),
          ray = Q.rotate(base, tip.ray);
        const offset = [...tip.offset];
        const end = V.add(V.add(tip.t, ray), offset);
        if (w.groundAt && end[1] < 0.4) {
          const floor = w.groundAt(w.x - c * end[0] + s * end[2], w.z - s * end[0] - c * end[2]) - w.y;
          offset[1] += clamp(floor + 0.045 - end[1], 0, 0.16);
        }
        const a = V.norm(ray),
          b = V.norm(V.add(ray, offset));
        const bend = Q.norm([...V.cross(a, b), 1 + V.dot(a, b)]);
        tip.q = Q.mul(bend, base);
        const hinge = V.add(this.pelvisHead, Q.rotate(invPelvis, V.sub(tip.t, pelvis.t)));
        const down = Q.rotate(Q.mul(invPelvis, tip.q), [0, -1, 0]);
        const opening = Math.atan2(V.dot(down, p.dir), -down[1]);
        const lowerLimit = Math.max(
          contactAngle(p, forms, hinge, true),
          p.opening - 0.8 + 0.84 * smoothstep(0.16, 0.64, p.dir[2])
        );
        const extra = Math.max(0, lowerLimit - opening);
        tip.clearance = Math.max(extra, (tip.clearance || 0) * Math.exp(-18 * dt));
        tip.q = Q.mul(Q.axis(Q.rotate(pelvis.q, p.axis), tip.clearance), tip.q);
        if (p.chart) {
          const chart = p.chart,
            native = 2 * Math.atan2(V.dot(chart.localQ, p.axis), chart.localQ[3]);
          const curl = Math.max(0.012 - native, chart.curl);
          chart.t = V.add(tip.t, Q.rotate(tip.q, chart.localT));
          chart.q = Q.mul(tip.q, Q.mul(Q.axis(p.axis, curl), chart.localQ));
        }
      }
    }
  }
}
