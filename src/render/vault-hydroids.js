// A little living growth colonizes sheltered sides of the old skeleton.
// Place each holdfast on the native surface, keeping the swim lane open.
import { V } from '../core/math.js';
import { createRng } from '../core/rng.js';

function append(original, extra) {
  const result = new original.constructor(original.length + extra.length);
  result.set(original);
  result.set(extra, original.length);
  return result;
}

export function withHydroids(stone) {
  const rng = createRng(0x21784);
  const position = [], normal = [], paint = [], index = [];
  const attached = [];
  const vertexCount = stone.position.length / 3;
  function point(p, n, hue, free) {
    const v = vertexCount + position.length / 3;
    position.push(...p);
    normal.push(...n);
    paint.push(...hue, 3.06 + .86 * free);
    return v;
  }
  for (let trial = 0; trial < 1600 && attached.length < 58; trial++) {
    const i = rng.int(vertexCount);
    if (stone.paint[4 * i + 3] > 1) continue;
    const base = Array.from(stone.position.subarray(3 * i, 3 * i + 3));
    const n = Array.from(stone.normal.subarray(3 * i, 3 * i + 3));
    if (base[1] < 4 || base[1] > 32 || n[1] < -.25 || n[1] > .78) continue;
    if (attached.some((other) => V.dist(other, base) < 2.5)) continue;
    attached.push(base);
    const up = V.norm(V.add(V.scale(n, .92), [0, .61, 0]));
    const side = V.norm(V.cross(up, [0, 1, 0])), across = V.cross(up, side);
    const fanCount = 2 + rng.int(3), length = rng.range(.23, .55);
    const pigment = rng() > .5 ? [.74, .31, .14] : [.49, .21, .30];
    for (let f = 0; f < fanCount; f++) {
      const angle = f * 2.4 + rng.range(-.52, .52);
      const axis = V.add(V.scale(side, Math.cos(angle)), V.scale(across, Math.sin(angle)));
      const stem = V.norm(V.mad(up, axis, rng.range(.2, .78)));
      const spread = V.norm(V.cross(up, axis)), face = V.norm(V.cross(stem, spread));
      const origin = V.mad(base, n, -.025);
      const lengthHere = length * rng.range(.75, 1.22);
      const root = point(origin, face, V.scale(pigment, .47), 0);
      for (let b = 0; b < 7; b++) {
        const s = (b - 3) / 3;
        const direction = V.norm(V.mad(stem, spread, s * .92));
        const tip = V.mad(origin, direction, lengthHere * (1 - .24 * s * s));
        const joint = V.mad(V.lerp(origin, tip, .48), axis, .04 * lengthHere);
        const mid = point(joint, face, pigment, .45);
        const lip = point(V.mad(joint, spread, .027 * lengthHere), face, pigment, .45);
        const end = point(tip, face, V.lerp(pigment, [.87, .68, .47], .27), 1);
        index.push(root, mid, lip, lip, mid, end);
        for (const fraction of [.37, .62, .82]) {
          const start = V.lerp(origin, tip, fraction), amount = lengthHere * (1 - fraction * .74);
          const lo = point(start, face, pigment, fraction);
          const hi = point(V.mad(start, direction, .10 * amount), face, pigment, fraction + .035);
          for (const sign of [-1, 1]) {
            const fringe = V.mad(V.mad(start, spread, sign * .089 * amount), direction, .15 * amount);
            const edge = point(fringe, face, V.lerp(pigment, [.87, .58, .39], .23), fraction + .08);
            index.push(lo, hi, edge);
          }
        }
      }
    }
  }
  return {
    position: append(stone.position, position),
    normal: append(stone.normal, normal),
    paint: append(stone.paint, paint),
    index: append(stone.index, index),
  };
}
