// Dropstones are boulders released by floating ice. Weathered, asymmetric faces
// and pale barnacles distinguish them from the limestone of a warm shelf.
export function dropstones(m, rng) {
  for (let stone = 0; stone < 5; stone++) {
    const big = stone === 0;
    const r = big ? 1.75 : rng.range(0.27, 0.8);
    const x = big ? 0 : rng.range(-2.1, 2.1),
      z = big ? 0 : rng.range(-1.8, 1.8);
    const rings = [];
    const sides = 7 + (stone % 3);
    const corners = Array.from({ length: sides }, () => rng.range(0.84, 1.17));
    for (const [height, width] of [
      [-0.65, 0.77],
      [0.17, 1],
      [0.75, 0.78],
      [0.94, 0.51],
    ]) {
      const ring = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 + height * 0.22;
        const w = r * width * corners[i];
        const top = height * r * 0.93 + r * (0.085 * Math.sin(a * 3) - 0.1 * Math.cos(a));
        const tone = 0.105 + 0.064 * height + 0.034 * Math.sin(a + stone);
        ring.push(
          m.point(
            [x + w * Math.cos(a) * 1.14, top, z + w * Math.sin(a) * 0.78],
            [tone * 0.82, tone * 1.06, tone * 1.18, 0],
          ),
        );
      }
      if (rings.length) {
        const prev = rings.at(-1);
        for (let i = 0; i < sides; i++)
          m.quad(prev[i], prev[(i + 1) % sides], ring[(i + 1) % sides], ring[i]);
      }
      rings.push(ring);
    }
    const cap = m.point([x + 0.1 * r, 0.88 * r, z], [0.2, 0.24, 0.25, 0]);
    const rim = rings.at(-1);
    for (let i = 0; i < sides; i++) m.tri(rim[i], rim[(i + 1) % sides], cap);
    if (big) {
      for (let i = 0; i < 21; i++) {
        const a = rng.range(-1.6, 1.6),
          d = Math.sqrt(rng()) * 0.56;
        const xx = x + r * (d * Math.cos(a) - 0.23),
          zz = z + r * d * Math.sin(a) * 0.79;
        const h = r * 0.85,
          w = rng.range(0.05, 0.14);
        m.tube(
          [
            [xx, h - 0.07, zz, w],
            [xx, h + w * 0.63, zz, w * 0.71],
            [xx, h + w * 0.66, zz, w * 0.31],
          ],
          5,
          (t) => (t > 0.9 ? [0.22, 0.18, 0.17, 0] : [0.55, 0.47, 0.39, 0]),
        );
      }
    }
  }
}

// A fan of ruffled brown kelp: one continuous lamina rises from each holdfast.
export function polarKelp(m, rng) {
  for (let j = 0; j < 10; j++) {
    const a = j * 2.4 + rng.range(-0.2, 0.2);
    const length = rng.range(1.95, 4.95);
    const reach = rng.range(0.94, 2.65);
    const width = rng.range(0.26, 0.58);
    const phase = rng.range(0, 6.28);
    const x = rng.range(-0.49, 0.49),
      z = rng.range(-0.46, 0.46);
    let prev;
    for (let n = 0; n <= 13; n++) {
      const t = n / 13;
      const w = width * Math.sin(t * Math.PI) ** 0.78;
      const bend = reach * (0.24 * t + 0.76 * t * t);
      const y = length * (Math.sin(t * 1.76) * 0.82 + 0.16 * t) - 0.11;
      const cx = x + Math.cos(a) * bend,
        cz = z + Math.sin(a) * bend;
      const ripple = 0.1 * Math.sin(t * 24 + phase) * Math.sin(t * Math.PI);
      const ridge = 0.16 * w;
      const tint = 0.56 + 0.44 * t;
      const blade = [0.3 * tint, 0.235 * tint, 0.053 * tint, 0];
      const rib = [0.41 * tint, 0.31 * tint, 0.075 * tint, 0];
      const twist = a + t * 0.84 + 0.16 * Math.sin(t * 7.2 + phase);
      const dx = Math.sin(twist) * w,
        dz = -Math.cos(twist) * w;
      const row = [
        m.point([cx - dx, y + ripple, cz - dz], blade),
        m.point([cx, y + ridge, cz], rib),
        m.point([cx + dx, y - ripple, cz + dz], blade),
      ];
      if (prev) for (let q = 0; q < 2; q++) m.quad(prev[q], prev[q + 1], row[q + 1], row[q]);
      prev = row;
    }
  }
}
