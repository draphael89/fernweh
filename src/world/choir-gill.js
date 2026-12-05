// Surveyed swim lane in the far ridge, in metres relative to the three eyes.
// The last two stations are the return to open water beyond the second mouth.
import { clamp, smoothstep, V } from '../core/math.js';

export const GILL_PATH = [
  [-140,-119,153], [-143,-125,166], [-146,-129,184], [-157,-133,203],
  [-153,-134,216], [-142,-136,228], [-130,-134,236], [-123,-128,245],
];
const runs = [0], directions = [];
for (let i=1; i<GILL_PATH.length; i++) {
  const delta = V.sub(GILL_PATH[i],GILL_PATH[i-1]);
  runs.push(runs[i-1]+V.len(delta));
  directions.push(V.norm(delta));
}
const tangents = GILL_PATH.map((_,i) => {
  const entering = directions[Math.max(0,i-1)];
  const leaving = directions[Math.min(i,directions.length-1)];
  return V.norm(V.add(entering,leaving));
});

export function gillSection(local) {
  const [x,y,z] = local;
  if (x < -176 || x > -111 || y < -152 || y > -102 || z < 138 || z > 254) return null;
  let nearest = Infinity, station = 0, fraction = 0;
  for (let i=0; i<directions.length; i++) {
    const delta = V.sub(local,GILL_PATH[i]), len = runs[i+1]-runs[i];
    const t = clamp(V.dot(delta,directions[i])/len);
    const offset = V.mad(delta,directions[i],-t*len);
    // Elliptical water cross-section, bounded inside the Blender vault.
    const radius = (offset[0]**2+offset[2]**2)/14**2 + offset[1]**2/15**2;
    if (radius < nearest) {
      nearest = radius;
      station = i;
      fraction = t;
    }
  }
  const along = runs[station]+(runs[station+1]-runs[station])*fraction;
  const strength = (1-smoothstep(.26,1,nearest))*(1-smoothstep(runs[5]-2,runs[6]+4,along));
  if (strength <= 0) return null;
  return {
    along, strength,
    direction: V.norm(V.lerp(tangents[station],tangents[station+1],fraction)),
    vaulted: along >= 19 && along <= runs[5]-13 && strength > .24,
  };
}
