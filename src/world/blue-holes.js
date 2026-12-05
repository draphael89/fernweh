// Warm limestone shelves dissolve into steep shafts. The chart and the height
// generator share the cell seed, centre and radius, so a sounding leads to the hole.
import { pcg } from '../core/rng.js';
import { seaSitePingedUntil } from './sea-sites.js';

const SPACING = 510,
  SALT = 0x31ac,
  MAX_UINT = 4294967295;
export function blueHoleCell(seed, i, j) {
  const a = pcg(Math.imul(i, 0x8da6b343) ^ pcg(Math.imul(j, 0xd8163841) ^ SALT ^ seed));
  const b = pcg(a),
    c = pcg(b),
    d = pcg(c);
  return {
    x: (i + 0.19 + (0.62 * a) / MAX_UINT) * SPACING,
    z: (j + 0.19 + (0.62 * b) / MAX_UINT) * SPACING,
    radius: 31 + (21 * c) / MAX_UINT,
    drop: 112 + (102 * d) / MAX_UINT,
  };
}

export const BLUE_HOLE_GLSL = `
float limestoneWell(vec2 p, float bed, float temp) {
  if(temp<0.56 || bed>-4.0 || bed< -240.0)return bed;
  vec2 cell=floor(p/${SPACING}.0);
  vec4 h=hash42(ivec2(cell),${SALT}u);
  vec2 centre=(cell+0.19+0.62*h.xy)*${SPACING}.0;
  vec2 delta=p-centre;
  float radius=31.0+21.0*h.z;
  if(dot(delta,delta)>radius*radius*1.8)return bed;
  float angle=atan(delta.y,delta.x);
  float weathered=1.0+0.053*sin(angle*3.0+h.z*6.0)+0.035*sin(angle*5.0+h.w*7.0);
  float edge=length(delta*vec2(0.97,1.04))/(radius*weathered)+0.023*gnoise(p/11.0);
  // A narrow upper collar and lower ledge catch the last shallow-water light.
  float upper=1.0-smoothstep(0.79,1.07,edge);
  float shaft=1.0-smoothstep(0.62,0.76,edge);
  float bowl=1.0-smoothstep(0.12,0.70,edge);
  float wet=smoothstep(4.0,20.0,-bed)*(1.0-smoothstep(94.0,240.0,-bed));
  float warm=smoothstep(0.56,0.63,temp);
  return bed-wet*warm*(upper*0.32+shaft*0.56+bowl*0.12)*(112.0+102.0*h.w);
}`;

export function nearbyBlueHole(seed, x, z, land) {
  let nearest = null,
    range = 240;
  const i = Math.floor(x / SPACING),
    j = Math.floor(z / SPACING);
  for (let b = j - 1; b <= j + 1; b++)
    for (let a = i - 1; a <= i + 1; a++) {
      const hole = blueHoleCell(seed, a, b);
      const distance = Math.hypot(hole.x - x, hole.z - z);
      if (distance >= range || land.infoAt(hole.x, hole.z).temp < 0.6) continue;
      const bottom = land.heightAt(hole.x, hole.z);
      const r = hole.radius * 1.13;
      const rim = [
        land.heightAt(hole.x + r, hole.z),
        land.heightAt(hole.x - r, hole.z),
        land.heightAt(hole.x, hole.z + r),
        land.heightAt(hole.x, hole.z - r),
      ].sort((a, b) => a - b);
      if (rim[1] - bottom < 66 || rim[2] > -2) continue;
      const names = ['Glass', 'Indigo', 'Moon', 'Still', 'Azure', 'Evening', 'Mirror', 'Blue'];
      const id = `sea-well-${a}.${b}`;
      nearest = {
        ...hole,
        id,
        kind: 'blueHole',
        name: `The ${names[pcg(seed ^ a ^ Math.imul(b, 83)) % names.length]} Well`,
        line: 'Sunlight stopped at the limestone collar. Below the second ledge, a blue shaft opened beneath the reef.',
        floor: bottom,
        y: 0.5 * (rim[1] + bottom),
        pingedUntil: seaSitePingedUntil(id),
      };
      range = distance;
    }
  return nearest;
}
