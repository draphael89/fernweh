// The same joint frames as the Hart. Every section pivots about its tangent.
// The clapper stays suspended when the ten leaves swing away.
import { Q, V, TAU, smoothstep } from '../core/math.js';

const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const transform = (m, p) => V.add(m.offset, Q.rotate(m.q, p));

export function poseBell(h, bones, out) {
  const t = h.age;
  const fall = h.phase === 'fall' ? smoothstep(0.1, 2.36, h.time) : 0;
  const ring = h.wave ? Math.sin(h.time * 19) * Math.exp(-h.time * 3) : 0;
  const recoil = h.flash ** 2;
  const tilt = 0.047 * Math.sin(t * 2.26) + ring * 0.18;
  const high = .27 + 1.46 * h.rise + .163 * Math.sin(t * 2.05) + recoil * .21;
  const local = {
    mask: Q.euler(0.182 * Math.sin(t * 1.34), -0.29 * h.open + 0.15 * h.red, tilt + recoil * .37),
    wheel: Q.axis(Z, h.dial),
    sun: Q.euler(.26 * Math.sin(t * 5.42), .11 * Math.cos(t * 4), .31 * Math.sin(t * 1.77)),
  };
  for (let i = 0; i < 10; i++) {
    const a = TAU * (i + 0.5) / 10;
    const angle = (.18 + h.open) * (1 + 0.107 * Math.sin(4.38 * t + i * 2.7)) + 0.174 * ring;
    local['leaf.' + i] = Q.axis([Math.cos(a), 0, Math.sin(a)], angle - .14 + .52 * fall);
  }
  for (const side of ['.L', '.R']) {
    const s = side === '.L' ? -1 : 1;
    const lift = h.hand === s ? h.reach : -h.reach * .15;
    const sway = Math.sin(t * 3.32 + s) * .1;
    local['arm' + side] = Q.euler(s * (-.18 - .42 * lift), -h.open * .15, -s * (.97 * lift + .64 * h.rise + sway + .44 * h.open));
    local['sleeve' + side] = Q.euler(s * .31 * h.red, -.27 * Math.cos(t * 1.42), -s * (sway + .41 * lift + .23 * h.rise));
    local['hand' + side] = Q.euler(-s * .37 * lift, -.36 * lift - tilt - .16, s * .47 * Math.sin(t * 3.13));
    for (let j = 0; j < 2; j++) {
      const w = Math.sin(t * 3.14 + s + j) * .36;
      local['silk' + j + side] = Q.euler(-s * .12, tilt, s * (w + .38 * h.open - lift * .69));
      local['end' + j + side] = Q.euler(s * w, .34 * Math.cos(t * 3.14 + j), s * (w - .46));
    }
  }
  const matrices = [], root = Q.euler(h.yaw + fall * 2.4, tilt * .31 + recoil * .21, tilt);
  const f = Q.rotate(root, [0, 0, -1]);
  const center = V.mad(bones[0].head, f, -.41 * recoil + .15 * Math.sin(t * 1.7));
  center[1] += high + fall * (4.2 - fall * 11.6);
  for (const [i, b] of bones.entries()) {
    const parent = matrices[b.parent];
    const q = i ? Q.mul(parent.q, local[b.name]) : root;
    const pos = i ? transform(parent, b.head) : center;
    matrices.push({ q, offset: V.sub(pos, Q.rotate(q, b.head)) });
    out.set([...Q.rotate(q, X), 0, ...Q.rotate(q, Y), 0, ...Q.rotate(q, Z), 0, ...matrices[i].offset, 1], i * 16);
  }
  return transform(matrices[bones.findIndex(b => b.name === 'sun')], [0, 2.06, -.94]);
}
