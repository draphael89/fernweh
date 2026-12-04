// Where the animals really are at this tick, and what a swept body touches.
export function shown(w, c) {
  const a = ((w.ticks % 8)) / 8;
  return { x: c.px + (c.x - c.px) * a, y: c.py + (c.y - c.py) * a, z: c.pz + (c.z - c.pz) * a };
}
// Nearest approach of a point moving p0 -> p1 to a creature's middle, in three dimensions.
export function swept(w, p0, p1, c) {
  const q = shown(w, c);
  q.y += c.S.height * c.size * 0.55;
  const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], f = [q.x - p0[0], q.y - p0[1], q.z - p0[2]];
  const l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  const u = l > 1e-9 ? Math.max(0, Math.min(1, (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / l)) : 0;
  return Math.hypot(f[0] - d[0] * u, f[1] - d[1] * u, f[2] - d[2] * u);
}
// The flier's reach: a wing's width to either side, and as far down as it pulls out by itself.
// (Near the ground the bird eases its own nose up, 4 m over it at 75 m/s.) Infinity is a miss.
export function talons(w, p0, p1, c, side = 2.6, below = 6.5) {
  const q = shown(w, c);
  q.y += c.S.height * c.size * 0.55;
  const dx = p1[0] - p0[0], dz = p1[2] - p0[2], l = dx * dx + dz * dz;
  const u = l > 1e-9 ? Math.max(0, Math.min(1, ((q.x - p0[0]) * dx + (q.z - p0[2]) * dz) / l)) : 0;
  const y = p0[1] + (p1[1] - p0[1]) * u;
  const gap = y - q.y;
  const d = Math.hypot(q.x - p0[0] - dx * u, q.z - p0[2] - dz * u) - c.S.length * c.size * 0.35;
  return gap > below || gap < -2.5 || d > side ? Infinity : Math.max(0, d);
}
