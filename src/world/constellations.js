// The three figures the found places gather into, seven stars each: shared by the sky and the
// journal. Points are on a flat square, -1..1, up positive; stars are set in this order.
export const SHAPES = [
  {
    name: 'The Heron', azimuth: 0.9, elevation: 0.6,
    stars: [[-0.85, -0.95], [-0.45, -0.4], [0.0, -0.05], [0.58, 0.02], [0.2, 0.5], [0.45, 0.95], [0.98, 0.78]],
    lines: [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5], [5, 6]],
  },
  {
    name: 'The Horse', azimuth: 2.85, elevation: 0.68,
    stars: [[-0.75, -0.85], [-0.55, 0.0], [-0.98, 0.3], [0.15, 0.08], [0.52, 0.66], [0.98, 0.4], [0.4, -0.8]],
    lines: [[0, 1], [1, 2], [1, 3], [3, 4], [4, 5], [3, 6]],
  },
  {
    name: 'The Eye', azimuth: 4.85, elevation: 0.54,
    stars: [[-1.0, 0.0], [-0.45, 0.46], [0.45, 0.46], [1.0, 0.0], [0.45, -0.46], [-0.45, -0.46], [0.0, 0.0]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]],
  },
];
export const SPREAD = 0.13;       // radians from a figure's middle to its edge

// The direction of every star in the sky.
export function skyDirections(shape) {
  const { azimuth: a, elevation: e } = shape;
  const centre = [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
  const right = [Math.cos(a), 0, Math.sin(a)];
  const up = [-Math.sin(a) * Math.sin(e), Math.cos(e), Math.cos(a) * Math.sin(e)];
  return shape.stars.map(([x, y]) => {
    const d = [0, 1, 2].map((k) => centre[k] + (right[k] * x + up[k] * y) * SPREAD);
    const n = Math.hypot(...d);
    return d.map((v) => v / n);
  });
}
