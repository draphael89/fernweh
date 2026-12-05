// Reef organisms are built at metre scale. Branched fans, scrolls of plate coral and
// buoyant kelp have different silhouettes even when all colour is lost to distance.
import { buildManta } from './manta.js';
import { warmReef } from './warm-reef.js';
import { buildFish, pelagicKinds } from './shoals.js';
import { dropstones, polarKelp } from './polar-reef.js';
import { createRng } from '../core/rng.js';
import { seaStoneSpines } from '../world/sea-sites.js';
const TAU = Math.PI * 2;
const mix = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
const unit = (v) => {
  const n = Math.hypot(...v) || 1;
  return v.map((k) => k / n);
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z];

function sculpture() {
  const pos = [],
    paint = [],
    idx = [];
  function point(p, col) {
    pos.push(...p);
    paint.push(...col);
    return pos.length / 3 - 1;
  }
  function tri(a, b, c) {
    idx.push(a, b, c);
  }
  function quad(a, b, c, d) {
    tri(a, b, c);
    tri(a, c, d);
  }
  function tube(spine, sides, color, rough = 0) {
    const start = pos.length / 3;
    for (let j = 0; j < spine.length; j++) {
      const p = spine[j],
        before = spine[Math.max(0, j - 1)],
        after = spine[Math.min(spine.length - 1, j + 1)];
      const axis = unit([after[0] - before[0], after[1] - before[1], after[2] - before[2]]);
      const e = unit(cross(axis, Math.abs(axis[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1])),
        f = cross(axis, e);
      for (let i = 0; i < sides; i++) {
        const angle = (TAU * i) / sides,
          r = p[3] * (1 + rough * (Math.sin(angle * 3 + j * 0.65) + 0.5 * Math.sin(angle * 7 + j * 1.5)));
        const a = r * Math.cos(angle),
          b = r * Math.sin(angle);
        point(
          add(p, e[0] * a + f[0] * b, e[1] * a + f[1] * b, e[2] * a + f[2] * b),
          color(j / (spine.length - 1), i / sides)
        );
      }
      if (j > 0)
        for (let i = 0; i < sides; i++) {
          const a = start + (j - 1) * sides + i,
            b = start + (j - 1) * sides + ((i + 1) % sides);
          quad(a, b, b + sides, a + sides);
        }
    }
    const last = start + (spine.length - 1) * sides;
    for (let i = 1; i < sides - 1; i++) {
      tri(start, start + i + 1, start + i);
      tri(last, last + i, last + i + 1);
    }
  }
  function ellipsoid(center, radius, col, rings = 8, sides = 12) {
    const start = pos.length / 3;
    for (let j = 0; j <= rings; j++)
      for (let i = 0; i < sides; i++) {
        const v = Math.PI * (j / rings - 0.5),
          u = (TAU * i) / sides;
        point(
          add(
            center,
            radius[0] * Math.cos(v) * Math.cos(u),
            radius[1] * Math.sin(v),
            radius[2] * Math.cos(v) * Math.sin(u)
          ),
          col(j / rings, i / sides)
        );
        if (j) {
          const a = start + (j - 1) * sides + i,
            b = start + (j - 1) * sides + ((i + 1) % sides);
          // Outward-facing winding so smooth vertex normals face away from the center.
          quad(a, a + sides, b + sides, b);
        }
      }
  }
  return { point, tri, quad, tube, ellipsoid, pos, paint, idx };
}
function computeSmoothNormals(m) {
  const normals = new Float32Array(m.pos.length);
  for (let i = 0; i < m.idx.length; i += 3) {
    const ia = m.idx[i] * 3,
      ib = m.idx[i + 1] * 3,
      ic = m.idx[i + 2] * 3;
    const bx = m.pos[ib] - m.pos[ia],
      by = m.pos[ib + 1] - m.pos[ia + 1],
      bz = m.pos[ib + 2] - m.pos[ia + 2];
    const cx = m.pos[ic] - m.pos[ia],
      cy = m.pos[ic + 1] - m.pos[ia + 1],
      cz = m.pos[ic + 2] - m.pos[ia + 2];
    const nx = by * cz - bz * cy,
      ny = bz * cx - bx * cz,
      nz = bx * cy - by * cx;
    normals[ia] += nx;
    normals[ia + 1] += ny;
    normals[ia + 2] += nz;
    normals[ib] += nx;
    normals[ib + 1] += ny;
    normals[ib + 2] += nz;
    normals[ic] += nx;
    normals[ic + 1] += ny;
    normals[ic + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (length > 1e-7) {
      normals[i] /= length;
      normals[i + 1] /= length;
      normals[i + 2] /= length;
    } else normals[i + 1] = 1;
  }
  return normals;
}
const bark = [0.12, 0.042, 0.052, 0],
  rose = [0.9, 0.19, 0.17, 0.06],
  peach = [1, 0.48, 0.23, 0.12];
function fan(m, root, size, turn, rng) {
  const at = (x, y, z) =>
    add(
      root,
      size * (x * Math.cos(turn) - z * Math.sin(turn)),
      y * size,
      size * (x * Math.sin(turn) + z * Math.cos(turn))
    );
  const segment = (x, y, z, angle, len, thick, level) => {
    const nx = x + Math.sin(angle) * len,
      ny = y + Math.cos(angle) * len,
      nz = z + rng.range(-0.22, 0.22) * len;
    const color = mix(bark, rose, (5 - level) / 5);
    m.tube(
      [
        [...at(x, y, z), thick * size],
        [...at((x + nx) / 2 + len * 0.07, (y + ny) / 2, (z + nz) / 2), thick * size * 0.84],
        [...at(nx, ny, nz), thick * size * 0.62],
      ],
      4,
      (t) => mix(color, level < 2 ? peach : rose, t * (level < 2 ? 0.85 : 0.22))
    );
    if (!level) return;
    segment(nx, ny, nz, angle * 0.75 - rng.range(0.3, 0.81), len * rng.range(0.65, 0.83), thick * 0.66, level - 1);
    segment(nx, ny, nz, angle * 0.75 + rng.range(0.3, 0.81), len * rng.range(0.65, 0.83), thick * 0.66, level - 1);
  };
  for (const dir of [-1, 0, 1]) segment(0, 0, 0, dir * 0.76, 0.66, 0.123, 4);
}
// Broad scalloped rims curl up to catch the light, the darker underside stays visible.
function plate(m, center, radius, base, edge, rng) {
  const n = 19,
    phase = rng() * TAU,
    rings = [
      [0, -0.25],
      [0.55, -0.12],
      [0.86, 0.06],
      [1, 0.19],
      [0.98, 0.23],
      [0.74, 0.07],
      [0.32, 0.02],
      [0, 0.04],
    ];
  let prev;
  for (let j = 0; j < rings.length; j++) {
    const ring = [];
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n,
        w = Math.sin(a * 5 + phase) * 0.075 + Math.sin(a * 3 - phase) * 0.15;
      const r = radius * rings[j][0] * (1 + w);
      const shade = j === 3 || j === 4 ? edge : mix(base, edge, j === 5 ? 0.42 : 0.05);
      ring.push(
        m.point(
          add(
            center,
            Math.cos(a) * r,
            radius * rings[j][1] + r * (0.16 * Math.cos(a + phase) + 0.35 * w),
            Math.sin(a) * r * 0.8
          ),
          shade
        )
      );
    }
    if (prev) for (let i = 0; i < n; i++) m.quad(prev[i], ring[i], ring[(i + 1) % n], prev[(i + 1) % n]);
    prev = ring;
  }
}
function blades(m, rng) {
  for (let strand = 0; strand < 6; strand++) {
    const theta = strand * 2.4,
      h = rng.range(4.6, 9.5),
      xb = Math.cos(theta) * rng(),
      zb = Math.sin(theta) * rng();
    const center = (t) => [xb + Math.sin(t * 3.5 + theta) * t * 0.9, t * h, zb + t * t * 1.9];
    const stem = Array.from({ length: 9 }, (_, i) => [...center(i / 8), 0.052 * (1 - i / 11)]);
    m.tube(stem, 4, (t) => mix([0.055, 0.13, 0.034, 0], [0.37, 0.52, 0.105, 0], t));
    for (let j = 1; j < 11; j++) {
      const t = j / 12,
        base = center(t),
        yaw = j * 2.31 + theta,
        length = rng.range(0.9, 2.65) * (0.7 + 0.3 * Math.sin(t * Math.PI));
      let prev;
      for (let k = 0; k <= 8; k++) {
        const u = k / 8,
          w = 0.195 * Math.sin(Math.PI * u) ** 0.63 * (1 + 0.22 * Math.sin(u * 19)),
          along = length * (u * 0.72 + 0.15 * Math.sin(Math.PI * u));
        const p = add(
          base,
          along * Math.cos(yaw),
          length * (u * 0.4 - 0.55 * Math.sin(Math.PI * u)),
          along * Math.sin(yaw) + 0.55 * u * u
        );
        const row = [-1, 0, 1].map((side) =>
          m.point(
            add(p, -Math.sin(yaw) * w * side, w * (1 - Math.abs(side)) * 0.32, Math.cos(yaw) * w * side),
            mix([0.065, 0.19, 0.045, 0], [0.48, 0.57, 0.09, 0.016], u * 0.6 + (side ? 0 : 0.35))
          )
        );
        if (prev) {
          m.quad(prev[0], prev[1], row[1], row[0]);
          m.quad(prev[1], prev[2], row[2], row[1]);
        }
        prev = row;
      }
    }
  }
}
function animal(m, type, reduced) {
  if (type === 'ray') {
    buildManta(m, reduced);
  } else {
    const n = 32, rings = 9;
    let prev;
    // The bell has a scalloped lip. Its four reproductive rings and ruffled
    // oral arms are separate objects visible through the thin outer membrane.
    for (let j = 0; j <= rings; j++) {
      const v=j/rings, row=[];
      for (let i=0;i<n;i++) {
        const a=i*TAU/n, r=Math.sin(v*1.88)*(1+0.027*Math.cos(12*a)*v*v);
        row.push(m.point([r*Math.cos(a),0.65*Math.cos(v*1.88)+0.057*Math.cos(12*a)*v**6,r*Math.sin(a)],
          [0.32+0.41*v,0.63+0.13*v,0.88,0.12]));
      }
      if(prev) for(let i=0;i<n;i++)m.quad(prev[i],prev[(i+1)%n],row[(i+1)%n],row[i]);
      prev=row;
    }
    for(let arm=0;arm<4;arm++){
      const a=arm*TAU/4, cx=0.23*Math.cos(a), cz=0.23*Math.sin(a);
      const loop=Array.from({length:14},(_,j)=>{
        const v=a+0.73+(TAU-1.46)*j/13;
        return [cx+0.17*Math.cos(v),0.43-0.045*Math.cos(v-a),cz+0.17*Math.sin(v),0.043];
      });
      m.tube(loop,5,()=>[0.96,0.44,0.69,0.85]);
      let previous;
      for(let j=0;j<=13;j++){
        const t=j/13, yaw=a+2.85*t, r=0.17+0.28*t+0.10*Math.sin(t*9+a);
        const x=Math.cos(yaw)*r, z=Math.sin(yaw)*r, w=(0.11+0.08*Math.sin(t*36)**2)*(1-0.77*t);
        const row=[-1,0,1].map(side=>m.point([x+side*w*Math.cos(yaw+1.3),0.12-t*(1.85+0.28*Math.sin(a))-0.05*side*Math.sin(t*48),z+side*w*Math.sin(yaw+1.3)],
          [0.61,0.46+0.14*(1-t),0.84,0.44+0.10*Math.abs(side)]));
        if(previous){m.quad(previous[0],previous[1],row[1],row[0]);m.quad(previous[1],previous[2],row[2],row[1]);}
        previous=row;
      }
    }
    for(let i=0;i<12;i++) {
      const a=i*TAU/12, len=1.1+1.5*(0.5+0.5*Math.cos(i*2.41));
      const path=Array.from({length:8},(_,j)=>{
        const t=j/7;
        return [0.93*Math.cos(a)+0.16*t*Math.sin(t*5+a),-0.18-t*len,0.93*Math.sin(a)+t*t*0.33,0.018*(1.0-0.72*t)];
      });
      m.tube(path,3,()=>[0.64,0.84,0.89,0.52]);
    }
  }
}
// A spiralling, two-ranked colony, unlike the branching fans on the sunlit shelf.
function seaWhip(m, rng) {
  for (let stem = 0; stem < 5; stem++) {
    const turn = stem * 2.4,
      tall = rng.range(2.7, 6.3);
    const foot = [Math.cos(turn) * 0.72, -0.3, Math.sin(turn) * 0.72];
    const at = (t) => add(foot, Math.cos(turn) * t * 0.7, t * tall, Math.sin(turn + t * 2.1) * t);
    const axis = Array.from({ length: 14 }, (_, j) => [...at(j / 13), 0.055 + 0.043 * (1 - j / 13)]);
    m.tube(axis, 5, (t) => mix([0.2, 0.1, 0.22, 0.02], [0.53, 0.35, 0.47, 0.09], t));
    for (let j = 2; j < 18; j++) {
      const t = j / 18,
        origin = at(t),
        angle = turn + t * 3.8;
      const length = Math.sin(t * Math.PI) ** 0.65 * tall * 0.23;
      for (const side of [-1, 1]) {
        const dx = Math.cos(angle) * side * length,
          dz = Math.sin(angle) * side * length;
        const out = add(origin, dx, length * 0.53, dz);
        const base = [0.3, 0.12, 0.29, 0.06],
          tip = [0.97, 0.48, 0.33, 0.32];
        m.tube(
          [
            [...origin, 0.075],
            [...add(origin, dx * 0.53, length * 0.12, dz * 0.53), 0.12],
            [...out, 0.037],
          ],
          5,
          (u) => mix(base, tip, u)
        );
      }
    }
  }
}

// Narrow meadows of eelgrass make a continuous understory, with small bright
// leaf ends and darker blades packed together close to the bottom.
function eelgrass(m, rng) {
  for (let i = 0; i < 115; i++) {
    const angle = rng() * TAU,
      r = Math.sqrt(rng()) * 3.5;
    const base = [Math.cos(angle) * r, -0.2, Math.sin(angle) * r * 0.68];
    const tall = rng.range(0.7, 2.5),
      width = rng.range(0.035, 0.095);
    const toward = angle + rng.range(-0.6, 0.6),
      dx = Math.cos(toward),
      dz = Math.sin(toward);
    let prev;
    for (let j = 0; j <= 5; j++) {
      const t = j / 5,
        w = width * (1 - t * t),
        bend = tall * (0.16 * t + 0.54 * t * t);
      const center = add(base, dx * bend, tall * t, dz * bend);
      const color = mix([0.046, 0.1, 0.042, 0], [0.35, 0.53, 0.15, 0.007], t);
      const row = [-1, 1].map((side) => m.point(add(center, -dz * w * side, 0, dx * w * side), color));
      if (prev) m.quad(prev[0], prev[1], row[1], row[0]);
      prev = row;
    }
  }
}
// Rounded growth joints follow the same collision spine. A small lateral ripple
// breaks the cut-stone regularity of the ribs without narrowing the passage.
function ribLayers(spine) {
  const rings = [];
  for (let j = 0; j < spine.length - 1; j++) {
    const a = spine[Math.max(j - 1, 0)],
      b = spine[j],
      c = spine[j + 1],
      d = spine[Math.min(j + 2, spine.length - 1)];
    for (let k = 0; k < 6; k++) {
      const t = k / 6,
        t2 = t * t,
        t3 = t2 * t;
      const ring = b.map(
        (v, i) =>
          0.5 *
          (2 * v +
            (-a[i] + c[i]) * t +
            (2 * a[i] - 5 * v + 4 * c[i] - d[i]) * t2 +
            (-a[i] + 3 * v - 3 * c[i] + d[i]) * t3)
      );
      ring[0] += 0.12 * Math.sin(ring[1] * 0.72 + ring[2] * 0.15);
      ring[3] *= 1 + 0.094 * Math.cos(ring[1] * 1.64 + ring[2] * 0.27);
      rings.push(ring);
    }
  }
  rings.push(spine.at(-1));
  return rings;
}
export function reefSculpture(kind, reduced = false) {
  const m = sculpture(),
    rng = createRng(583);
  if (['fan', 'lantern', 'kelp', 'plate', 'sponge'].includes(kind)) {
    // Deeply tapered bedrock holdfast that embeds into steep canyon slopes instead of
    // sitting like a flat protruding oval plinth.
    const w = kind === 'plate' ? 2.15 : kind === 'kelp' ? 0.96 : 0.88;
    const rings = [
      [-1.55, 0.36],
      [-0.95, 0.78],
      [-0.42, 0.96],
      [-0.06, 0.84],
      [0.18, 0.48],
      [0.26, 0.0],
    ];
    const sides = 13;
    let prev;
    for (let j = 0; j < rings.length; j++) {
      const [ry, rf] = rings[j],
        v = j / (rings.length - 1),
        row = [];
      for (let i = 0; i < sides; i++) {
        const u = i / sides,
          a = TAU * u;
        const crag = 1 + 0.14 * Math.sin(a * 3 + j * 1.1) + 0.08 * Math.cos(a * 5 - j * 0.7);
        const rx = w * rf * crag,
          rz = w * 0.82 * rf * crag;
        row.push(
          m.point(
            [Math.cos(a) * rx, ry + (j > 0 && j < rings.length - 1 ? 0.08 * Math.sin(a * 4 + j) : 0), Math.sin(a) * rz],
            mix([0.06, 0.085, 0.082, 0], [0.27, 0.26, 0.18, 0], 0.36 + 0.22 * Math.cos(u * 29 + v * 9) + 0.32 * v)
          )
        );
      }
      if (prev) for (let i = 0; i < sides; i++) m.quad(prev[i], row[i], row[(i + 1) % sides], prev[(i + 1) % sides]);
      prev = row;
    }
  }
  if (kind === 'dropstone') dropstones(m, rng);
  else if (kind === 'polarKelp') polarKelp(m, rng);
  else if (kind === 'whip') seaWhip(m, rng);
  else if (kind === 'eelgrass') eelgrass(m, rng);
  else if (kind === 'lantern') {
    // Pale stalked sponges bear a collar of glowing pores at their tips.
    for (let i = 0; i < 15; i++) {
      const a = i * 2.4,
        r = rng.range(0.12, 1.55),
        h = rng.range(0.8, 3.3),
        lean = rng.range(0.15, 0.8);
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      const apex = [x + Math.cos(a) * lean, h, z + Math.sin(a) * lean];
      const path = [
        [x, -0.25, z, 0.21],
        [x, 0.5 * h, z, 0.13],
        [apex[0], h * 0.81, apex[2], 0.11],
        [...apex, 0.18],
      ];
      m.tube(path, 7, (t) => mix([0.052, 0.075, 0.14, 0.01], [0.15, 0.46, 0.47, 0.18], t));
      const width = rng.range(0.15, 0.29);
      m.ellipsoid(
        apex,
        [width, width * 1.42, width],
        (t, u) =>
          mix(
            [0.21, 0.16, 0.43, 0.16],
            [0.47, 1.18, 0.9, 1.18],
            (0.18 + 0.71 * Math.sin(t * Math.PI)) * (0.54 + 0.45 * Math.cos(u * TAU * 4))
          ),
        7,
        11
      );
    }
  } else if (kind === 'fan') {
    fan(m, [0, -0.12, 0], 1.55, 0, rng);
    fan(m, [0.65, -0.1, -0.35], 0.77, 0.88, rng);
  } else if (kind === 'plate') {
    const base = [0.29, 0.09, 0.13, 0],
      edge = [0.97, 0.47, 0.27, 0.085];
    for (let i = 0; i < 13; i++) {
      const a = i * 2.399,
        r = Math.sqrt(i / 13) * 2.7;
      plate(m, [Math.cos(a) * r, 0.28 + (1 - i / 13) * 0.87, Math.sin(a) * r], 1.22 - i * 0.023, base, edge, rng);
    }
  } else if (kind === 'sponge') {
    // Brown-violet tubes with an actual recessed osculum and brightly lit lip.
    for (let i = 0; i < 12; i++) {
      const theta = i * 2.4,
        r = Math.sqrt(i / 12) * 1.58;
      const x = Math.cos(theta) * r,
        z = Math.sin(theta) * r,
        h = rng.range(1.05, 2.7),
        w = rng.range(0.23, 0.42);
      const rings = [
        [0, 0.72],
        [0.43, 1.05],
        [0.77, 0.85],
        [1.0, 1.09],
        [1.01, 0.79],
        [0.79, 0.62],
        [0.43, 0.14],
      ];
      let prev;
      rings.forEach(([height, rad], j) => {
        const row = [];
        for (let k = 0; k < 12; k++) {
          const a = (k * TAU) / 12,
            crinkle = 1 + 0.065 * Math.sin(a * 3 + theta) + 0.04 * Math.sin(a * 5 + height * 6);
          const col =
            j === 3
              ? [0.64, 0.48, 0.9, 0.065]
              : j === 4
                ? [0.32, 0.17, 0.49, 0.025]
                : j > 4
                  ? [0.059, 0.035, 0.083, 0]
                  : mix([0.15, 0.098, 0.21, 0], [0.51, 0.24, 0.49, 0], height * (0.71 + 0.24 * Math.cos(a)));
          row.push(
            m.point(
              [
                x + Math.cos(theta) * height * 0.42 + w * rad * crinkle * Math.cos(a),
                height * h + height * 0.08 * Math.sin(a * 3),
                z + w * rad * crinkle * Math.sin(a),
              ],
              col
            )
          );
        }
        if (prev) for (let k = 0; k < 12; k++) m.quad(prev[k], row[k], row[(k + 1) % 12], prev[(k + 1) % 12]);
        prev = row;
      });
    }
  } else if (kind === 'kelp') blades(m, rng);
  else if (seaStoneSpines[kind]) {
    for (const spine of seaStoneSpines[kind]) {
      const layers = kind === 'fossilReef' ? ribLayers(spine) : [];
      if (kind !== 'fossilReef') {
        for (let j = 0; j < spine.length - 1; j++)
          for (let n = 0; n < 3; n++) layers.push(mix(spine[j], spine[j + 1], n / 3));
        layers.push(spine.at(-1));
      }
      m.tube(
        layers,
        kind === 'reefArch' ? 14 : 12,
        (t, u) => {
          if (kind === 'fossilReef')
            return mix(
              [0.17, 0.18, 0.19, 0],
              [0.86, 0.62, 0.37, 0.075],
              0.14 + 0.33 * t + 0.3 * Math.max(0, Math.sin(t * 39 + u * 5))
            );
          if (kind === 'ventField')
            return mix([0.07, 0.075, 0.105, 0], [0.72, 0.23, 0.055, 0.81], Math.max(0, (t - 0.73) / 0.27) ** 2);
          return mix(
            [0.105, 0.16, 0.18, 0],
            [0.39, 0.4, 0.29, 0],
            0.3 + 0.24 * Math.sin(t * 25.0 + u * 12) + 0.23 * Math.cos(t * 9.4)
          );
        },
        0.078
      );
    }
    if (kind === 'ventField') {
      // Irregular collars of precipitated mineral, and a dark throat at each mouth.
      for (const spine of seaStoneSpines.ventField) {
        const [x, y, z, r] = spine.at(-1);
        let prior;
        for (const [dy, radius, col] of [
          [-0.34, 1.16, [0.33, 0.18, 0.1, 0.06]],
          [0.03, 1.05, [1.15, 0.53, 0.16, 0.61]],
          [0.1, 0.79, [0.79, 0.24, 0.07, 0.38]],
          [0.025, 0.7, [0.044, 0.038, 0.04, 0]],
        ]) {
          const ring = [];
          for (let i = 0; i < 16; i++) {
            const a = (TAU * i) / 16,
              edge = r * radius * (1 + 0.055 * Math.sin(a * 5 + x));
            ring.push(
              m.point(
                [x + edge * Math.cos(a), y + dy + 0.11 * r * Math.sin(a * 4) * radius, z + edge * Math.sin(a)],
                col
              )
            );
          }
          if (prior)
            for (let i = 0; i < 16; i++) m.quad(prior[i], ring[i], ring[(i + 1) % 16], prior[(i + 1) % 16]);
          prior = ring;
        }
        const dark = m.point([x, y + 0.025, z], [0.023, 0.029, 0.038, 0]);
        for (let i = 0; i < 16; i++) m.tri(dark, prior[i], prior[(i + 1) % 16]);
        for (let j = 0; j < 5; j++) {
          const angle = j * 2.4,
            xo = spine[0][0] + Math.cos(angle) * spine[0][3] * 0.49;
          const zo = spine[0][2] + Math.sin(angle) * spine[0][3] * 0.49;
          m.ellipsoid(
            [xo, 1.2 + j * 0.64, zo],
            [1.3, 1.5, 1.36],
            (v, u) => mix([0.064, 0.09, 0.1, 0], [0.36, 0.24, 0.12, 0], 0.37 + 0.22 * Math.cos(v * 17 + u * 9)),
            5,
            8
          );
        }
      }
    }
    if (kind === 'fossilReef') {
      // The living mouths at the ribs' branching tips are much smaller than the stone.
      for (const [i, spine] of seaStoneSpines.fossilReef.entries()) {
        const v = spine[3],
          rad = 0.42 + rng() * 0.27;
        fan(m, [v[0] + (i % 2 ? 0.7 : -0.7), v[1] + 0.65, v[2]], rad, rng() * TAU, rng);
        for (let j = 0; j < 4; j++) {
          const k = spine[2 + (j % 3)],
            angle = j * 2.4,
            size = rng.range(0.32, 0.65);
          m.ellipsoid(
            [k[0] + k[3] * Math.cos(angle), k[1] + 0.22 * j, k[2] + k[3] * Math.sin(angle)],
            [size, size * 0.64, size],
            (v) => mix([0.2, 0.18, 0.34, 0.06], [0.66, 0.73, 0.82, 0.58], v),
            5,
            7
          );
        }
      }
    }
    if (kind === 'reefArch') {
      for (const [x, y, z, r] of [
        [-12, 6, 3.1, 1],
        [-9, 13.3, 2.1, 0.88],
        [-2, 18.6, -2.2, 0.67],
        [8, 14.7, 0.8, 0.88],
        [14, 6, 2.5, 0.94],
        [17.6, 6.9, -2.6, 0.69],
      ]) {
        fan(m, [x, y, z], r, 0.5 * x, rng);
        plate(m, [x - 0.5, y - 0.22, z], r * 1.5, [0.33, 0.13, 0.13, 0], [0.74, 0.39, 0.25, 0.02], rng);
      }
    }
  } else if (kind === 'warmReef') warmReef(m);
  else if (Object.hasOwn(pelagicKinds, kind)) buildFish(m, kind, reduced);
  else animal(m, kind, reduced);
  // Provide smooth area-weighted vertex normals for curved arches, chimneys, fossil ribs,
  // coral tubes, and sculpted reef organisms (replacing hard flat dFdx/dFdy facets).
  if (
    !m.normal &&
    (seaStoneSpines[kind] || ['sponge', 'lantern', 'fan', 'plate', 'whip'].includes(kind))
  ) {
    m.normal = computeSmoothNormals(m);
  }
  return m;
}
