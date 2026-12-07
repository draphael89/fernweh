// @ts-check
// Small vector, quaternion and matrix helpers. Vectors are plain arrays.
/** @typedef {import('../types/core.d.ts').Vec3} Vec3 */
/** @typedef {import('../types/core.d.ts').Quat} Quat */
/** @typedef {import('../types/core.d.ts').Plane} Plane */
/** @typedef {import('../types/core.d.ts').Mat4} Mat4 */

export const TAU = Math.PI * 2;
/** @param {number} x @param {number} [a] @param {number} [b] */
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
/** @param {number} a @param {number} b @param {number} t */
export const lerp = (a, b, t) => a + (b - a) * t;
/** @param {number} a @param {number} b @param {number} x */
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
// Frame-rate independent approach toward a target.
/** @param {number} a @param {number} b @param {number} rate @param {number} dt */
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
/** Wraps an angle in radians into [-PI, PI]. @param {number} a */
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Compass bearing (0 = -Z, +clockwise) for a displacement (dx, dz). @param {number} dx @param {number} dz */
export const bearing = (dx, dz) => Math.atan2(dx, -dz);
/** Compass bearing (0 = -Z, +clockwise) from (x, z) to (tx, tz). @param {number} x @param {number} z @param {number} tx @param {number} tz */
export const bearingTo = (x, z, tx, tz) => Math.atan2(tx - x, -(tz - z));

export const V = {
  /** @param {readonly number[]} a @param {readonly number[]} b @returns {Vec3} */
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  /** @param {readonly number[]} a @param {readonly number[]} b @returns {Vec3} */
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  /** @param {readonly number[]} a @param {number} s @returns {Vec3} */
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  /** @param {readonly number[]} a @param {readonly number[]} b @param {number} s @returns {Vec3} */
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  /** @param {readonly number[]} a @param {readonly number[]} b */
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  /** @param {readonly number[]} a @param {readonly number[]} b @returns {Vec3} */
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  /** @param {readonly number[]} a */
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  /** @param {readonly number[]} a @param {readonly number[]} b */
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  /** @param {readonly number[]} a @returns {Vec3} */
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  /** @param {readonly number[]} a @param {readonly number[]} b @param {number} t @returns {Vec3} */
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};

export const Q = {
  /** @returns {Quat} */
  identity: () => [0, 0, 0, 1],
  /** @param {readonly number[]} ax @param {number} ang @returns {Quat} */
  axis: (ax, ang) => {
    const s = Math.sin(ang / 2);
    return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)];
  },
  /** @param {readonly number[]} a @param {readonly number[]} b @returns {Quat} */
  mul: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ],
  /** @param {readonly number[]} q @param {readonly number[]} v @returns {Vec3} */
  rotate: (q, v) => {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
  },
  // Heading (yaw, 0 = -Z, positive turns right), pitch (positive up), roll (positive right wing down).
  /** @param {number} yaw @param {number} pitch @param {number} roll @returns {Quat} */
  euler: (yaw, pitch, roll) =>
    Q.mul(Q.mul(Q.axis([0, 1, 0], -yaw), Q.axis([1, 0, 0], pitch)), Q.axis([0, 0, 1], -roll)),
  /** @param {readonly number[]} q @returns {Quat} */
  norm: (q) => {
    const l = Math.hypot(...q) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  },
  /** @param {readonly number[]} a @param {readonly number[]} b @param {number} t @returns {Quat} */
  slerp: (a, b, t) => {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const s = d < 0 ? -1 : 1;
    d *= s;
    if (d > 0.9995) {
      return Q.norm([
        a[0] + (b[0] * s - a[0]) * t,
        a[1] + (b[1] * s - a[1]) * t,
        a[2] + (b[2] * s - a[2]) * t,
        a[3] + (b[3] * s - a[3]) * t,
      ]);
    }
    const th = Math.acos(d);
    const k = Math.sin(th);
    const wa = Math.sin((1 - t) * th) / k;
    const wb = (Math.sin(t * th) / k) * s;
    return [
      a[0] * wa + b[0] * wb,
      a[1] * wa + b[1] * wb,
      a[2] * wa + b[2] * wb,
      a[3] * wa + b[3] * wb,
    ];
  },
};

export const M = {
  // Column-major, right-handed, OpenGL clip space.
  /** @param {number} fovy @param {number} aspect @param {number} near @param {number} far @returns {Mat4} */
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2);
    const m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  },
  // View rotation only: the world is drawn relative to the camera to keep float precision.
  /** @param {readonly number[]} right @param {readonly number[]} up @param {readonly number[]} forward @returns {Mat4} */
  viewRotation(right, up, forward) {
    return new Float32Array([
      right[0], up[0], -forward[0], 0,
      right[1], up[1], -forward[1], 0,
      right[2], up[2], -forward[2], 0,
      0, 0, 0, 1,
    ]);
  },
  /** @param {Mat4} a @param {Mat4} b @returns {Mat4} */
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++)
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
};

// Six planes of a view-projection matrix, for culling boxes given relative to the camera.
/** @param {Mat4} m @returns {Plane[]} */
export function frustumPlanes(m) {
  /** @param {number} i @returns {Plane} */
  const row = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]];
  const w = row(3);
  /** @type {Plane[]} */
  const planes = [];
  for (let i = 0; i < 3; i++) {
    const r = row(i);
    planes.push(
      [w[0] + r[0], w[1] + r[1], w[2] + r[2], w[3] + r[3]],
      [w[0] - r[0], w[1] - r[1], w[2] - r[2], w[3] - r[3]],
    );
  }
  return planes.slice(0, 5); // the far plane is never useful here
}

/** @param {readonly Plane[]} planes @param {number} x0 @param {number} y0 @param {number} z0 @param {number} x1 @param {number} y1 @param {number} z1 */
export function boxVisible(planes, x0, y0, z0, x1, y1, z1) {
  for (const p of planes) {
    if (p[0] * (p[0] > 0 ? x1 : x0) + p[1] * (p[1] > 0 ? y1 : y0) + p[2] * (p[2] > 0 ? z1 : z0) + p[3] < 0) return false;
  }
  return true;
}
