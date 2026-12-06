// A material grid follows the fitted, bias-cut half-cloak. Its upper edge is stitched
// to the shoulder. The free corners can carry momentum independently of the coat.
import { Q, V, clamp, smoothstep } from '../core/math.js';

export const DRAPE_COLS = 5,
  DRAPE_ROWS = 7;
const id = (r, c) => r * DRAPE_COLS + c;
const conj = (q) => [-q[0], -q[1], -q[2], q[3]];
const yaw = (v, c, s) => [c * v[0] - s * v[2], v[1], s * v[0] + c * v[2]];

function orientation(points, row, col) {
  const at = (r, c) => points[id(clamp(r, 0, DRAPE_ROWS - 1), clamp(c, 0, DRAPE_COLS - 1))];
  const x = V.norm(V.sub(at(row, col + 1), at(row, col - 1)));
  const down = V.sub(at(row + 1, col), at(row - 1, col));
  const z = V.norm(V.cross(x, down)),
    y = V.cross(z, x);
  // Build a quaternion from orthonormal columns. Choosing the largest component
  // avoids loss of precision when a fold turns nearly 180 degrees.
  const d = [1 + x[0] - y[1] - z[2], 1 - x[0] + y[1] - z[2], 1 - x[0] - y[1] + z[2], 1 + x[0] + y[1] + z[2]];
  const i = d.indexOf(Math.max(...d)),
    k = 0.5 / Math.sqrt(d[i]);
  return Q.norm(
    [
      [d[0], x[1] + y[0], x[2] + z[0], y[2] - z[1]],
      [x[1] + y[0], d[1], y[2] + z[1], z[0] - x[2]],
      [x[2] + z[0], y[2] + z[1], d[2], x[1] - y[0]],
      [y[2] - z[1], z[0] - x[2], x[1] - y[0], d[3]],
    ][i].map((v) => v * k)
  );
}

function pushFromCapsule(p, a, b, radius) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2];
  const t = clamp(
    ((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / (x * x + y * y + z * z + 1e-8),
    0,
    1
  );
  const dx = p[0] - a[0] - t * x,
    dy = p[1] - a[1] - t * y,
    dz = p[2] - a[2] - t * z;
  const distance = Math.hypot(dx, dy, dz);
  if (distance > 1e-6 && distance < radius) {
    const f = radius / distance - 1;
    p[0] += dx * f;
    p[1] += dy * f;
    p[2] += dz * f;
  }
}

export class WizardDrape {
  constructor(rest, joints) {
    this.rest = rest;
    this.joints = joints;
    this.mass = [];
    this.basis = [];
    this.links = [];
    const link = (a, b, compliance) => {
      this.links.push({ a, b, length: V.dist(rest[a], rest[b]), compliance, lambda: 0 });
    };
    for (let r = 0; r < DRAPE_ROWS; r++)
      for (let c = 0; c < DRAPE_COLS; c++) {
        const i = id(r, c);
        // Inverse mass tapers near the cartridge pleats. The second seam has a
        // little give, while the fastened edge takes the full shoulder motion.
        this.mass[i] = r === 0 ? 0 : r === 1 ? 0.45 : 1;
        this.basis[i] = conj(orientation(rest, r, c));
        if (c) link(i - 1, i, 0.000001);
        if (r) link(i - DRAPE_COLS, i, 0.0000008);
        // Retain the woven bias and the broad hem's bending resistance. A softer
        // diagonal lets adjacent cage cells hinge through the fine cartridge folds.
        if (r && c) {
          link(id(r - 1, c - 1), i, 0.000005);
          link(id(r - 1, c), id(r, c - 1), 0.000005);
        }
        if (r > 1) link(id(r - 2, c), i, 0.000035);
        if (c > 1) link(id(r, c - 2), i, 0.000030);
      }
  }

  update(dt, frame, root, heading, wind, ground) {
    const c = Math.cos(heading),
      s = Math.sin(heading);
    const world = (p) => V.add(root, yaw(p, c, s));
    const body = (p) => yaw(V.sub(p, root), c, -s);
    const attached = (name, p) => V.add(frame[name].t, Q.rotate(frame[name].q, V.sub(p, this.joints[name])));
    const guides = this.rest.map((p) =>
      world(V.lerp(attached('pelvis', p), attached('chest', p), smoothstep(1.01, 1.44, p[1])))
    );
    const pelvis = world(frame.pelvis.t);
    if (!this.points || V.dist(root, this.root) > 3 || dt > 0.22) {
      this.points = guides.map((p) => p.slice());
      this.velocity = guides.map(() => [0, 0, 0]);
      this.guides = guides;
      this.pelvis = pelvis;
      dt = 0;
    }
    const obstacles = [];
    for (let side = 0; side < 2; side++) {
      const capsule = (a, b, r) => obstacles.push([world(a), world(b), r]);
      capsule(frame.thighs[side].t, frame.shins[side].t, 0.123);
      capsule(frame.shins[side].t, frame.feet[side].t, 0.099);
      const toe = V.add(frame.feet[side].t, Q.rotate(frame.feet[side].q, [0, -0.06, 0.14]));
      capsule(frame.feet[side].t, toe, 0.083);
      capsule(frame.uppers[side].t, frame.forearms[side].t, 0.116);
      const wrist = V.add(frame.forearms[side].t, Q.rotate(frame.forearms[side].q, [0, -0.28, 0.01]));
      capsule(frame.forearms[side].t, wrist, 0.085);
    }
    const points = this.points;
    const steps = Math.ceil(dt * 120),
      h = steps ? dt / steps : 0;
    for (let step = 1; step <= steps; step++) {
      const t = step / steps,
        previous = points.map((p) => p.slice());
      const targets = this.guides.map((p, i) => V.lerp(p, guides[i], t));
      const hip = V.lerp(this.pelvis, pelvis, t);
      const capsules = step === steps ? obstacles : obstacles.map(([a,b,r], i) => [
        V.lerp(this.obstacles[i][0], a, t), V.lerp(this.obstacles[i][1], b, t), r,
      ]);
      const backing = targets.map(p => {
        const x = p[0]-hip[0], z = p[2]-hip[2], length = Math.hypot(x,z) || 1;
        return [x/length,z/length];
      });
      for (let i = 0; i < points.length; i++) {
        if (!this.mass[i]) {
          points[i] = targets[i];
          continue;
        }
        const r = Math.floor(i / DRAPE_COLS),
          col = i % DRAPE_COLS;
        // Pressure acts on the local normal. A fold edge-on to the gust takes
        // less load; wool still feels a small tangential skin friction.
        const across = V.sub(
          previous[id(r, Math.min(col + 1, DRAPE_COLS - 1))],
          previous[id(r, Math.max(col - 1, 0))]
        );
        const down = V.sub(previous[id(Math.min(r + 1, DRAPE_ROWS - 1), col)], previous[id(r - 1, col)]);
        const normal = V.norm(V.cross(across, down)),
          velocity = this.velocity[i];
        const air = V.sub(wind, velocity),
          pressure = V.dot(normal, air);
        const drag = 0.51 * clamp(pressure, -15, 15) * Math.abs(clamp(pressure, -15, 15));
        // The shoulder gathers and the hidden inner waist stay retain their
        // pressed shape. The unsupported bias-cut ends hang under gravity.
        const stay = Math.exp(-((col - 0.65) ** 2 / 0.6 + (r - 2.5) ** 2 / 0.6));
        const elasticity = 10 + 120 * Math.exp(-r * 0.72) + 100 * stay;
        for (let k = 0; k < 3; k++) {
          const a =
            elasticity * (targets[i][k] - points[i][k]) + normal[k] * drag + 0.85 * clamp(air[k], -15, 15);
          points[i][k] += velocity[k] * h + (a - (k === 1 ? 9.81 : 0)) * h * h;
        }
      }
      for (const edge of this.links) edge.lambda = 0;
      for (let it = 0; it < 7; it++) {
        // Alternate sweeps to distribute gravity and shear toward both free points.
        for (let j = 0; j < this.links.length; j++) {
          const e = this.links[it % 2 ? this.links.length - 1 - j : j],
            a = points[e.a],
            b = points[e.b];
          const wa = this.mass[e.a],
            wb = this.mass[e.b];
          if (!(wa + wb)) continue;
          const dx = b[0] - a[0],
            dy = b[1] - a[1],
            dz = b[2] - a[2],
            d = Math.hypot(dx, dy, dz) || 1e-8;
          const alpha = e.compliance / (h * h);
          const dl = (-(d - e.length) - alpha * e.lambda) / (wa + wb + alpha);
          e.lambda += dl;
          const fa = (-wa * dl) / d,
            fb = (wb * dl) / d;
          a[0] += dx * fa;
          a[1] += dy * fa;
          a[2] += dz * fa;
          b[0] += dx * fb;
          b[1] += dy * fb;
          b[2] += dz * fb;
        }
        for (let i = DRAPE_COLS; i < points.length; i++) {
          const p = points[i],
            target = targets[i],
            r = Math.floor(i / DRAPE_COLS);
          // The undercoat forms a backing surface. Its collision normal moves
          // with the hip and shoulder. The lower corners can peel freely away.
          const [nx,nz] = backing[i];
          const depth = (p[0] - target[0]) * nx + (p[2] - target[2]) * nz;
          const allowance = 0.012 + 0.008 * r;
          if (depth < -allowance) {
            p[0] -= nx * (depth + allowance);
            p[2] -= nz * (depth + allowance);
          }
          if (it === 6 || it === 3) {
            for (const [a, b, radius] of capsules) pushFromCapsule(p, a, b, radius);
            if (ground && it === 6 && p[1] < root[1] + 0.45) p[1] = Math.max(p[1], ground(p[0], p[2]) + 0.012);
          }
        }
      }
      for (let i = 0; i < points.length; i++) {
        this.velocity[i] = V.scale(V.sub(points[i], previous[i]), Math.exp(-2.9 * h) / h);
      }
    }
    this.guides = guides;
    this.pelvis = pelvis;
    this.obstacles = obstacles;
    this.root = root.slice();
    const local = points.map(body);
    this.pose = local.map((p, i) => ({
      t: p,
      q: this.mass[i]
        ? Q.mul(orientation(local, Math.floor(i / DRAPE_COLS), i % DRAPE_COLS), this.basis[i])
        : frame.chest.q,
    }));
    return this.pose;
  }
}
