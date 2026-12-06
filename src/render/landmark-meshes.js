// Shapes for the wonders. Vertex: position, normal, colour, material, motion group.
// Materials: 0 rock, 1 foliage, 2 glow, 3 wood, 4 old gold, 5 masonry.
import { V, TAU, clamp, lerp, smoothstep } from '../core/math.js';
import { createRng, noise3, fbm3 } from '../core/rng.js';

export function sculptor() {
  const pos = [], nor = [], col = [], mat = [], idx = [];
  const vert = (p, n, c, m, g) => {
    pos.push(p[0], p[1], p[2]);
    nor.push(n[0], n[1], n[2]);
    col.push(c[0], c[1], c[2]);
    mat.push(m, g);
    return pos.length / 3 - 1;
  };
  // A grid surface from f(u, v) -> point; normals from neighbours. wrap closes it around v.
  function surface(nu, nv, f, { colour, material = 0, group = 0, wrap = true, flip = false } = {}) {
    const pts = [];
    for (let i = 0; i <= nu; i++) {
      pts.push([]);
      for (let j = 0; j <= nv; j++) pts[i].push(f(i / nu, wrap && j === nv ? 0 : j / nv));
    }
    const ids = [];
    for (let i = 0; i <= nu; i++) {
      ids.push([]);
      for (let j = 0; j <= nv; j++) {
        const jp = wrap ? (j + 1) % nv : Math.min(j + 1, nv), jm = wrap ? (j - 1 + nv) % nv : Math.max(j - 1, 0);
        const du = V.sub(pts[Math.min(i + 1, nu)][j], pts[Math.max(i - 1, 0)][j]);
        const dv = V.sub(pts[i][jp], pts[i][jm]);
        let n = V.norm(V.cross(du, dv));
        if (flip) n = V.scale(n, -1);
        const c = typeof colour === 'function' ? colour(pts[i][j], n, i / nu, j / nv) : colour;
        ids[i].push(vert(pts[i][j], n, c, material, group));
      }
    }
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        idx.push(ids[i][j], ids[i + 1][j], ids[i][j + 1], ids[i][j + 1], ids[i + 1][j], ids[i + 1][j + 1]);
      }
    }
  }
  // A rough ball: rocks, leaf crowns, lamps.
  function ball(centre, radius, { squash = 1, lumps = 0.35, colour, material = 0, group = 0, rings = 8, around = 11, seed = 1, heart = null } = {}) {
    const start = pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const phi = (i / rings) * Math.PI;
      for (let j = 0; j <= around; j++) {
        const th = ((j % around) / around) * TAU;
        const d = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
        const bump = 1 + fbm3(d[0] * 2.2 + seed, d[1] * 2.2, d[2] * 2.2, seed, 3) * lumps * 2;
        const p = [centre[0] + d[0] * radius * bump, centre[1] + d[1] * radius * squash * bump, centre[2] + d[2] * radius * bump];
        const n = heart ? V.norm(V.add(V.scale(d, 0.6), V.norm(V.sub(p, heart)))) : V.norm([d[0], d[1] / squash, d[2]]);
        const c = typeof colour === 'function' ? colour(p, d, bump) : colour;
        vert(p, n, c, material, group);
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < around; j++) {
        const a = start + i * (around + 1) + j, b = a + around + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  // A tube along a curve, radius from r(u).
  function limb(path, radius, { segments = 24, sides = 12, colour, material = 3, group = 0, rough = 0.12, seed = 5 } = {}) {
    const frames = [];
    let carried = null;
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const p = path(u);
      const t = V.norm(V.sub(path(Math.min(u + 0.01, 1)), path(Math.max(u - 0.01, 0))));
      // Carry the cross-section along the curve so it never twists.
      const seedAxis = carried || V.cross(Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t);
      const a = V.norm(V.mad(seedAxis, t, -V.dot(seedAxis, t)));
      carried = a;
      frames.push({ p, a, b: V.cross(t, a) });
    }
    surface(segments, sides, (u, v) => {
      const f = frames[Math.round(u * segments)];
      const th = v * TAU;
      const dir = V.add(V.scale(f.a, Math.cos(th)), V.scale(f.b, Math.sin(th)));
      const r = radius(u, th) * (1 + fbm3(f.p[0] * 0.05 + dir[0] * 2, f.p[1] * 0.07 + dir[1] * 2, f.p[2] * 0.05 + dir[2] * 2, seed, 3) * rough * 2);
      return V.mad(f.p, dir, r);
    }, { colour, material, group, flip: true });
  }
  const done = () => ({
    position: new Float32Array(pos), normal: new Float32Array(nor), colour: new Float32Array(col), info: new Float32Array(mat), index: new Uint32Array(idx),
  });
  return { surface, ball, limb, done };
}

const ROCKS = {
  verdant: [0.20, 0.18, 0.155], steppe: [0.30, 0.215, 0.13], desert: [0.46, 0.17, 0.075], karst: [0.20, 0.21, 0.18],
  frost: [0.17, 0.21, 0.28], lagoon: [0.34, 0.28, 0.19], blossom: [0.28, 0.22, 0.21],
};
const LEAVES = {
  verdant: [[0.055, 0.14, 0.025], [0.19, 0.25, 0.03]], steppe: [[0.52, 0.10, 0.012], [0.78, 0.42, 0.025]],
  desert: [[0.16, 0.19, 0.06], [0.34, 0.30, 0.08]], karst: [[0.025, 0.13, 0.05], [0.07, 0.24, 0.07]],
  frost: [[0.30, 0.46, 0.62], [0.72, 0.84, 0.95]], lagoon: [[0.02, 0.17, 0.09], [0.12, 0.32, 0.07]],
  blossom: [[0.70, 0.24, 0.36], [0.90, 0.60, 0.64]],
};
// Three unified emissive registers for wonder lamps & crystals:
const GOLD_GLOW = [0.98, 0.82, 0.44];     // Warm sunlit gold (Mother Trees)
const HEARTH_GLOW = [1.0, 0.74, 0.34];    // Warm sunlit amber hearth (Beacon Spires)
const MOON_GLOW = [0.56, 0.84, 0.96];     // Cool moon/sea luminescence (Floating Isles & Sky Whale)
const mix3 = (a, b, t) => V.lerp(a, b, t);

function stone(biome, p, n) {
  const base = ROCKS[biome];
  const band = noise3(p[0] * 0.012, p[1] * 0.11, p[2] * 0.012, 4);
  let c = V.scale(base, 0.82 + band * 0.42);
  const moss = smoothstep(0.5, 0.82, n[1] + noise3(p[0] * 0.07, p[1] * 0.07, p[2] * 0.07, 8) * 0.3);
  const green = biome === 'desert' ? [0.5, 0.25, 0.1] : biome === 'frost' ? [0.82, 0.88, 0.95] : biome === 'steppe' ? [0.38, 0.25, 0.05] : [0.075, 0.15, 0.03];
  return mix3(c, green, moss);
}

export function buildArch(rng, biome) {
  const s = sculptor();
  const half = rng.range(105, 160), high = rng.range(150, 235), lean = rng.range(-28, 28), seed = rng.int(1000);
  const path = (u) => {
    const a = Math.PI * u;
    return [-Math.cos(a) * half * (1 + 0.1 * Math.sin(a * 2.2 + seed)), Math.pow(Math.max(Math.sin(a), 0), 0.9) * high - 40, Math.sin(a * 2) * lean];
  };
  const thick = (u) => lerp(19, 52, Math.pow(Math.abs(u - 0.52) * 2, 1.7)) * (1 + 0.2 * Math.sin(u * 17 + seed));
  s.limb(path, (u, th) => thick(u) * (1 + 0.16 * Math.sin(th * 3 + u * 9 + seed)), { segments: 96, sides: 40, material: 0, rough: 0.27, seed, colour: (p, n) => stone(biome, p, n) });
  const leaves = LEAVES[biome];
  for (let i = 0; i < 70; i++) {
    const u = rng.range(0.14, 0.86), p = path(u), r = thick(u);
    if (biome === 'desert') break;
    s.ball([p[0] + rng.range(-r, r) * 0.6, p[1] + r * rng.range(0.8, 1.02), p[2] + rng.range(-r, r) * 0.6], rng.range(2.4, 6.5), { squash: 0.7, lumps: 0.4, rings: 5, around: 7, seed: i, material: 1, colour: mix3(leaves[0], leaves[1], rng()) });
  }
  const solids = [];
  for (let u = 0.03; u <= 0.98; u += 0.045) solids.push({ c: path(u), r: thick(u) * 0.98 });
  const spine = [];
  for (let i = 0; i <= 36; i++) {
    const u = lerp(0.08, 0.92, i / 36);
    const p = path(u);
    spine.push({ x: p[0], y: p[1], z: p[2], r: thick(u) });
  }
  return {
    geo: s.done(), solids, decks: [{ type: 'arch', spine }],
    arch: { half, high, lean }, reach: 330, focus: [0, high * 0.45, 0], top: high + 20, falls: [],
  };
}

export function buildTree(rng, biome) {
  const s = sculptor();
  const high = rng.range(190, 250), seed = rng.int(1000);
  const bark = biome === 'frost' ? [0.30, 0.33, 0.38] : [0.115, 0.068, 0.04];
  const barkAt = (p) => V.scale(bark, 0.75 + noise3(p[0] * 0.18, p[1] * 0.025, p[2] * 0.18, 3) * 0.55);
  const trunk = (u) => [Math.sin(u * 2.4 + seed) * 11 * u, u * high * 0.84 - 18, Math.cos(u * 1.9 + seed) * 9 * u];
  s.limb(trunk, (u, th) => lerp(21, 7, u) + Math.pow(1 - u, 7) * (30 + 22 * Math.pow(Math.abs(Math.sin(th * 3.5)), 3)), { segments: 40, sides: 30, rough: 0.1, seed, colour: barkAt });
  const crowns = [];
  const count = 11;
  for (let k = 0; k < count; k++) {
    const from = trunk(rng.range(0.52, 0.96));
    const a = (k / count) * TAU + rng.range(-0.25, 0.25), out = rng.range(60, 128), up = rng.range(18, 82);
    const end = [from[0] + Math.cos(a) * out, from[1] + up, from[2] + Math.sin(a) * out];
    const bend = [from[0] + Math.cos(a) * out * 0.42, from[1] + up * 0.92, from[2] + Math.sin(a) * out * 0.42];
    const curve = (u) => V.lerp(V.lerp(from, bend, u), V.lerp(bend, end, u), u);
    s.limb(curve, (u) => lerp(8.5, 1.6, u), { segments: 16, sides: 10, rough: 0.14, seed: seed + k, colour: barkAt });
    crowns.push(end, curve(0.66));
  }
  crowns.push(trunk(1), V.add(trunk(1), [0, 34, 0]), V.add(trunk(1), [30, 18, -26]), V.add(trunk(1), [-32, 14, 24]));
  const [dark, bright] = LEAVES[biome];
  const heart = [0, high * 0.8, 0];
  const glow = GOLD_GLOW;
  crowns.forEach((c, i) => {
    for (let j = 0; j < 9; j++) {
      const off = [rng.range(-34, 34), rng.range(-9, 24), rng.range(-34, 34)];
      const p = V.add(c, off);
      const tone = clamp(0.5 + off[1] / 40 + rng.range(-0.25, 0.25));
      s.ball(p, rng.range(10, 21), { squash: 0.66, lumps: 0.44, rings: 7, around: 10, seed: seed + i * 11 + j, material: 1, group: 1, heart, colour: (q, d) => V.scale(mix3(dark, bright, clamp(tone + d[1] * 0.35)), 1) });
    }
    // Lanterns of seed light hanging beneath.
    for (let j = 0; j < 2; j++) {
      const p = V.add(c, [rng.range(-30, 30), rng.range(-46, -16), rng.range(-30, 30)]);
      s.ball(p, rng.range(0.9, 1.9), { lumps: 0.05, rings: 4, around: 6, material: 2, group: 1, colour: glow });
    }
  });
  const solids = [{ c: [0, high * 0.18, 0], r: 31 }, { c: [0, high * 0.42, 0], r: 22 }, { c: [0, high * 0.64, 0], r: 18 }];
  return { geo: s.done(), solids, decks: [], reach: 300, focus: [0, high * 0.75, 0], top: high + 90, falls: [] };
}

// Exact analytical height of a Floating Isle meadow top in wonder-local coordinates, or null outside rim.
export function isleDeckHeight(deck, lx, lz) {
  const rx = lx - deck.cx, rz = lz - deck.cz;
  const d = Math.hypot(rx, rz);
  if (d > deck.R * 1.75) return null;
  const th = Math.atan2(rz, rx);
  const edge = deck.R * (1 + fbm3(Math.cos(th) * 1.7, Math.sin(th) * 1.7, deck.k, deck.seed, 4) * 0.7);
  const u = d / Math.max(edge, 1);
  if (u > 0.96) return null;
  const r = d;
  return deck.cy + (1 - u * u) * deck.R * 0.12 + fbm3(Math.cos(th) * r * 0.03, Math.sin(th) * r * 0.03, 7, deck.seed, 3) * deck.R * 0.14 * (1 - u ** 3);
}

export function buildIsles(rng, biome) {
  const s = sculptor();
  const [dark, bright] = LEAVES[biome];
  const falls = [], solids = [], decks = [];
  const count = 7;
  for (let k = 0; k < count; k++) {
    const main = k === 0;
    const a = (k / count) * TAU * 1.31 + rng(), out = main ? 0 : rng.range(120, 330);
    const centre = [Math.cos(a) * out, main ? 0 : rng.range(-110, 120), Math.sin(a) * out];
    const R = main ? rng.range(96, 125) : rng.range(24, 66);
    const deep = R * rng.range(1.2, 1.75), seed = rng.int(1000);
    const group = main ? 0 : k + 2;
    const edge = (th) => R * (1 + fbm3(Math.cos(th) * 1.7, Math.sin(th) * 1.7, k, seed, 4) * 0.7);
    if (main) decks.push({ type: 'isle', cx: centre[0], cy: centre[1], cz: centre[2], R, k, seed });
    // The meadow on top.
    s.surface(14, 44, (u, v) => {
      const th = v * TAU, r = edge(th) * u;
      const y = (1 - u * u) * R * 0.12 + fbm3(Math.cos(th) * r * 0.03, Math.sin(th) * r * 0.03, 7, seed, 3) * R * 0.14 * (1 - u ** 3);
      return V.add(centre, [Math.cos(th) * r, y, Math.sin(th) * r]);
    }, { material: 0, group, flip: true, colour: (p, n) => stone(biome, p, [0, n[1] > 0 ? 1 : 0.9, 0]) });
    // The torn root of rock beneath.
    s.surface(24, 44, (u, v) => {
      const th = v * TAU;
      const crag = 1 + fbm3(Math.cos(th) * 3.1, u * 5, Math.sin(th) * 3.1, seed + 3, 4) * 0.85 * Math.sin(u * Math.PI);
      const r = edge(th) * Math.pow(1 - u, 0.78) * crag + 0.4;
      return V.add(centre, [Math.cos(th) * r, -u * deep * (1 + 0.28 * noise3(Math.cos(th) * 4, Math.sin(th) * 4, 2, seed) * u), Math.sin(th) * r]);
    }, { material: 0, group, flip: true, colour: (p) => V.scale(ROCKS[biome], 0.62 + noise3(p[0] * 0.02, p[1] * 0.13, p[2] * 0.02, 6) * 0.38) });
    const trees = Math.round(R * (biome === 'desert' ? 0.07 : 0.34));
    for (let i = 0; i < trees; i++) {
      const th = rng() * TAU, r = Math.sqrt(rng()) * R * 0.78;
      const base = V.add(centre, [Math.cos(th) * r, R * 0.1, Math.sin(th) * r]);
      const size = rng.range(3.2, 8.5);
      s.limb((u) => V.add(base, [0, u * size * 1.3 - 2, 0]), (u) => lerp(size * 0.14, size * 0.07, u), { segments: 3, sides: 5, group, colour: [0.1, 0.06, 0.035] });
      s.ball(V.add(base, [0, size * 1.7, 0]), size, { squash: 0.85, rings: 6, around: 9, seed: seed + i, material: 1, group, colour: mix3(dark, bright, rng()) });
    }
    for (let i = 0; i < (main ? 18 : 4); i++) {
      const th = rng() * TAU, u = rng.range(0.18, 0.72), r = edge(th) * Math.pow(1 - u, 0.8) * 0.98;
      s.ball(V.add(centre, [Math.cos(th) * r, -u * deep, Math.sin(th) * r]), rng.range(1.3, 4.2), { squash: 2.3, lumps: 0.2, rings: 4, around: 5, material: 2, group, seed: i, colour: MOON_GLOW });
    }
    if (main || (k % 2 === 1 && R > 34)) {
      const th = rng() * TAU, r = edge(th) * 0.97;
      falls.push({ from: V.add(centre, [Math.cos(th) * r, 2, Math.sin(th) * r]), out: [Math.cos(th), 0, Math.sin(th)], width: main ? 17 : 8, drop: rng.range(250, 430), group });
    }
    solids.push(
      { c: V.add(centre, [0, -deep * 0.2, 0]), r: R * 1.02, ry: main ? deep * 0.2 - R * 0.025 : deep * 0.2 + R * 0.06 },
      { c: V.add(centre, [0, -deep * 0.56, 0]), r: R * 0.36, ry: deep * 0.3 },
    );
  }
  return { geo: s.done(), solids, decks, reach: 420, focus: [0, 0, 0], top: 160, falls };
}

export function buildSpire(rng, biome) {
  const s = sculptor();
  const high = rng.range(120, 170), seed = rng.int(1000);
  const pale = biome === 'desert' ? [0.58, 0.35, 0.19] : [0.52, 0.47, 0.40];
  const brick = (p) => V.scale(pale, 0.72 + noise3(p[0] * 0.21, p[1] * 0.34, p[2] * 0.21, 2) * 0.34);
  const drums = 6;
  let y = -26;
  for (let k = 0; k < drums; k++) {
    const h = (high + 26) / drums, r = lerp(15.5, 6.4, k / drums), y0 = y;
    s.limb((u) => [0, y0 + u * h, 0], (u, th) => r * (1 - u * 0.1) * (1 + 0.05 * Math.pow(Math.abs(Math.cos(th * 6)), 6)), { segments: 6, sides: 48, rough: 0.025, seed, material: 5, colour: brick });
    s.limb((u) => [0, y0 + h - 1.6 + u * 3.2, 0], (u) => r * 1.16 * (0.9 + 0.1 * Math.sin(u * Math.PI)), { segments: 3, sides: 48, rough: 0.02, material: 5, colour: V.scale(pale, 1.15) });
    y += h;
  }
  // Walkable flared stone brazier terrace crowning the spire so riders can set down and light the hearth.
  const terraceR = 16.0;
  s.limb((u) => [0, y - 6.2 + u * 6.2, 0], (u) => lerp(7.2, terraceR + 0.5, u * u * (3 - 2 * u)), { segments: 6, sides: 40, rough: 0.02, seed, material: 5, colour: brick });
  s.surface(4, 40, (u, v) => {
    const th = v * TAU, r = u * terraceR;
    return [Math.cos(th) * r, y + (u > 0.94 ? 0.32 : 0), Math.sin(th) * r];
  }, { material: 5, flip: true, colour: (p) => V.scale(brick(p), 1.08) });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    s.limb((u) => [Math.cos(a) * lerp(7.2, 3.1, u * u), y + u * 23, Math.sin(a) * lerp(7.2, 3.1, u * u)], (u) => lerp(1.05, 0.4, u), { segments: 8, sides: 8, material: 5, colour: brick });
  }
  const lamp = [0, y + 13, 0];
  s.ball(lamp, 4.4, { lumps: 0.02, rings: 12, around: 18, material: 2, colour: HEARTH_GLOW });
  s.limb((u) => [0, y + 22 + u * 16, 0], (u) => 4.2 * (1 - u) + 0.12, { segments: 8, sides: 16, material: 4, colour: [0.75, 0.45, 0.1] });
  for (let i = 0; i < 26; i++) {
    const a = rng() * TAU, r = rng.range(28, 74), h = rng.range(5, 27);
    s.limb((u) => [Math.cos(a) * r + u * rng.range(-1, 1), -12 + u * h, Math.sin(a) * r], () => 2.3, { segments: 5, sides: 10, rough: 0.12, seed: i, material: 5, colour: brick });
    if (i % 3 === 0) s.ball([Math.cos(a) * r, -12 + h, Math.sin(a) * r], 3, { squash: 0.45, material: 5, colour: V.scale(pale, 0.9), seed: i, rings: 5, around: 7 });
  }
  const solids = [{ c: [0, high * 0.2, 0], r: 15 }, { c: [0, high * 0.5, 0], r: 12 }, { c: [0, high * 0.8, 0], r: 9.5 }];
  const decks = [{ type: 'terrace', cx: 0, cy: y, cz: 0, r: terraceR }];
  return { geo: s.done(), solids, decks, reach: 260, focus: lamp, top: y + 40, falls: [], lamp };
}

// Ethereal flowing silver-gold wind-ribbon slipstream arch (retiring the solid yellow arcade hoop).
export function buildRing() {
  const s = sculptor();
  const R = 17;
  for (const band of [-1, 1]) {
    s.surface(48, 4, (u, v) => {
      const a = lerp(-0.18 * Math.PI, 1.18 * Math.PI, u);
      const taper = Math.sin(u * Math.PI);
      const w = (0.35 + 1.15 * taper) * (v - 0.5);
      const swirl = Math.sin(u * Math.PI * 3 + band) * 1.4;
      const r = R + band * 0.9 + swirl * 0.4;
      return [Math.cos(a) * (r + w * 0.45), Math.sin(a) * (r + w * 0.45), band * 1.6 + w * 1.4 + Math.cos(u * Math.PI * 2) * 1.2];
    }, { wrap: false, material: 2, colour: (_, __, u) => mix3([0.88, 0.92, 0.98], [0.98, 0.85, 0.54], 0.35 + 0.5 * Math.sin(u * Math.PI)) });
  }
  return { geo: s.done(), radius: R };
}

export function buildWhale(seed) {
  const s = sculptor();
  const rng = createRng(seed);
  const L = 96;
  const girth = (u) => Math.pow(Math.max(Math.sin(Math.min(u * 0.9, 1) * Math.PI), 0), 0.56) * (1 - 0.45 * smoothstep(0.45, 1, u)) * 13.5 * (1 - 0.5 * smoothstep(0.82, 1, u)) + smoothstep(0, 0.04, u) * 0.5 + 0.02;
  const skin = (p, n) => {
    const belly = smoothstep(0.1, -0.6, n[1]);
    const mottled = noise3(p[0] * 0.13, p[1] * 0.13, p[2] * 0.09, 12);
    const back = V.scale([0.045, 0.082, 0.14], 1 + mottled * 0.5);
    const groove = 0.84 + 0.16 * Math.sin(p[0] * 2.3);
    return mix3(back, V.scale([0.55, 0.56, 0.55], groove), belly);
  };
  s.surface(64, 36, (u, v) => {
    const th = v * TAU, r = girth(u);
    const flat = Math.sin(th) < 0 ? 0.86 : 0.8;
    return [Math.cos(th) * r, Math.sin(th) * r * flat + Math.sin(u * 2.4) * 1.6 - smoothstep(0, 0.16, 0.16 - u) * 2, (u - 0.42) * L];
  }, { colour: skin, material: 0, group: 0, flip: true });
  const fin = (root, span, chord, sweep, droop, side) => s.surface(18, 6, (u, v) => {
    const c = chord * (1 - u * 0.82) * Math.sin(Math.min(u * 0.9 + 0.1, 1) * Math.PI) ** 0.25;
    return [root[0] + side * u * span, root[1] - u * u * droop + Math.sin(v * Math.PI) * 0.5, root[2] + u * sweep + (v - 0.25) * c];
  }, { wrap: false, material: 0, group: 1, colour: (p, n) => mix3([0.05, 0.09, 0.15], [0.5, 0.52, 0.55], smoothstep(0.4, 1, Math.abs(p[0]) / 40)) });
  for (const side of [-1, 1]) {
    fin([side * 10, -6, -12], 32, 12, 17, 9, side);
    fin([0, 0.8, L * 0.55], 22, 13, 11, -1.5, side);
  }
  for (let i = 0; i < 64; i++) {
    const side = i % 2 ? 1 : -1, u = 0.1 + (i / 64) * 0.78 + rng.range(-0.01, 0.01), th = rng.range(-0.18, 0.32);
    const r = girth(u) * 1.0;
    s.ball([side * Math.cos(th) * r, Math.sin(th) * r * 0.8 + Math.sin(u * 2.4) * 1.6, (u - 0.42) * L], rng.range(0.22, 0.62), { lumps: 0, rings: 3, around: 5, material: 2, colour: [0.52, 0.82, 0.98] });
  }
  return s.done();
}

export const BUILDERS = { arch: buildArch, tree: buildTree, isles: buildIsles, spire: buildSpire };
