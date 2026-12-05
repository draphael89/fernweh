// A solitary oarfish follows the lip of the home canyon. The model, the journal
// and an echolocation return all follow this same animal through the water.
import { seaSitePingedUntil } from './sea-sites.js';

export const OARFISH_SONAR_REACH = 240;

export function silverOar(time, land, x, z) {
  // Oarfish orbits ~36 m around (-29, -139), so stay in range out to 240 m sonar reach.
  if (Math.hypot(x + 29, z + 135) > OARFISH_SONAR_REACH + 45) return null;
  const t = time * 0.057 + 0.82;
  const px = -29 + 24 * Math.sin(t),
    pz = -139 + 39 * Math.sin(t * 2) * 0.64;
  const bed = land.heightAt(px, pz);
  if (bed > -60) return null;
  const py = Math.min(-48, Math.max(-103 + Math.sin(t - 0.72) * 32, bed + 11));
  return {
    id: 'sea-silver-oar',
    name: 'The Silver Oar',
    kind: 'oarfish',
    line: 'A ribbon of silver folded through the canyon. The red comb along its back kept moving after it turned.',
    x: px,
    y: py,
    z: pz,
    heading: Math.atan2(24 * Math.cos(t), 49.92 * Math.cos(t * 2)),
    rise: py > bed + 11.01 ? 32 * Math.cos(t - 0.72) : 0,
    run: Math.hypot(24 * Math.cos(t), 49.92 * Math.cos(t * 2)),
    pingedUntil: seaSitePingedUntil('sea-silver-oar'),
  };
}
