// How a horse puts its feet down. `phase` counts strides: a leg touches the ground each
// time phase passes its offset, and stays down for `duty` of the stride. Offsets follow the
// footfall diagrams of Hildebrand's gait studies; canter and gallop lead with the right fore.
export const LEGS = ['LH', 'RH', 'LF', 'RF'];

export const GAITS = {
  walk: { from: 0.15, nominal: 1.7, stride: 1.75, duty: 0.62, feet: { LH: 0.0, LF: 0.25, RH: 0.5, RF: 0.75 } },
  trot: { from: 2.7, nominal: 4.3, stride: 2.7, duty: 0.42, feet: { LH: 0.0, RF: 0.0, RH: 0.5, LF: 0.5 } },
  canter: { from: 6.2, nominal: 8.2, stride: 3.6, duty: 0.36, feet: { LH: 0.0, RH: 0.3, LF: 0.3, RF: 0.58 } },
  gallop: { from: 11.0, nominal: 15.5, stride: 5.8, duty: 0.25, feet: { LH: 0.0, RH: 0.12, LF: 0.44, RF: 0.56 } },
};
const ORDER = ['stand', 'walk', 'trot', 'canter', 'gallop'];

// The gait for a speed, reluctant to flicker back and forth at a boundary.
export function gaitFor(speed, previous = 'stand') {
  const v = Math.abs(speed);
  let i = ORDER.indexOf(previous);
  while (i < 4 && v > GAITS[ORDER[i + 1]].from + (i ? 0.25 : 0)) i++;
  while (i > 0 && v < GAITS[ORDER[i]].from - (i > 1 ? 0.35 : 0.05)) i--;
  return ORDER[i];
}

// Metres covered by one stride at this speed: faster means longer, not only quicker.
export function strideFor(gait, speed) {
  const g = GAITS[gait] || GAITS.walk;
  return g.stride * Math.sqrt(Math.min(1.35, Math.max(0.55, Math.abs(speed) / g.nominal)));
}
