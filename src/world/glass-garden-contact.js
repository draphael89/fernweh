// The Blender export includes the centre lines of structural glass. Index only
// nearby skeletons, preserving the gaps in a basket and the broken bell's mouth.
import { clamp, smoothstep, V } from '../core/math.js';
import { DOLPHIN_SECTIONS } from './sea-sites.js';

const CELL = 4;
const LENS = [[0, .24]];
const key = (x,y,z) => x + ',' + y + ',' + z;

function indexSkeleton(root, spines) {
  const bins = new Map();
  const c = Math.cos(root.yaw), s = Math.sin(root.yaw);
  const ct = Math.cos(root.lean), st = Math.sin(root.lean);
  const up = root.groundNormal ?? [0,1,0], axis = [up[2],0,-up[0]];
  const place = ([x,y,z,r]) => {
    const ty = ct*y-st*z, tz = st*y+ct*z;
    let p = [c*x+s*tz,ty,c*tz-s*x];
    if (y < 2.8) {
      // Rotate the holdfast toward the bed normal, fading to upright at
      // exactly the same native height as the rendered glass.
      const spin = V.cross(axis,p);
      const turn = V.mad(spin,V.cross(axis,spin),1/(1+up[1]));
      p = V.mad(p,turn,1-smoothstep(.25,2.8,y));
    }
    return [root.x+p[0]*root.scale,root.y+p[1]*root.scale,root.z+p[2]*root.scale,r*root.scale];
  };
  for (const spine of spines) {
    const points = spine.map(place);
    for (let i = 1; i < points.length; i++) {
      const a = points[i-1], b = points[i];
      const vx = b[0]-a[0], vy = b[1]-a[1], vz = b[2]-a[2], len2 = vx*vx+vy*vy+vz*vz;
      if (len2 < .000001) continue;
      const segment = { a, vx, vy, vz, inv: 1/len2, taper: b[3]-a[3] };
      const margin = Math.max(a[3],b[3]) + .7;
      const low = [0,1,2].map(j => Math.floor((Math.min(a[j],b[j])-margin)/CELL));
      const high = [0,1,2].map(j => Math.floor((Math.max(a[j],b[j])+margin)/CELL));
      for (let x = low[0]; x <= high[0]; x++)
        for (let y = low[1]; y <= high[1]; y++)
          for (let z = low[2]; z <= high[2]; z++) {
            const k = key(x,y,z);
            if (!bins.has(k)) bins.set(k, []);
            bins.get(k).push(segment);
          }
    }
  }
  return bins;
}

export function createGardenContact() {
  const cache = new WeakMap();
  let near = [], origin = [Infinity,Infinity,Infinity], lastRoots = null, lastRibs = null;
  function probe(pos, axis) {
    let best = null;
    for (const [along,radius] of axis ? DOLPHIN_SECTIONS : LENS) {
      const x = pos[0]+along*(axis?.[0] || 0), y = pos[1]+along*(axis?.[1] || 0), z = pos[2]+along*(axis?.[2] || 0);
      const k = key(Math.floor(x/CELL),Math.floor(y/CELL),Math.floor(z/CELL));
      for (const bins of near) {
        const segments = bins.get(k);
        if (!segments) continue;
        for (const {a,vx,vy,vz,inv,taper} of segments) {
          const dx = x-a[0], dy = y-a[1], dz = z-a[2];
          const f = clamp((dx*vx+dy*vy+dz*vz)*inv,0,1);
          const nx = dx-f*vx, ny = dy-f*vy, nz = dz-f*vz;
          const distance2 = nx*nx+ny*ny+nz*nz, shell = a[3]+taper*f+radius;
          if (distance2 >= shell*shell) continue;
          const d = Math.sqrt(distance2), depth = shell-d;
          if (!best || depth > best.depth) best = d > .00001 ?
            { nx:nx/d, ny:ny/d, nz:nz/d, depth } : { nx:0, ny:1, nz:0, depth };
        }
      }
    }
    return best;
  }

  return function nearby(roots, ribs, pos) {
    if (!ribs || !roots.length) return null;
    if (lastRoots !== roots || lastRibs !== ribs || Math.hypot(pos[0]-origin[0],pos[1]-origin[1],pos[2]-origin[2]) > 4) {
      origin = [...pos];
      lastRoots = roots;
      lastRibs = ribs;
      near = [];
      for (const root of roots) {
        if (Math.hypot(root.x-pos[0],root.z-pos[2]) > 35+7*root.scale || Math.abs(root.y+5*root.scale-pos[1]) > 35+8*root.scale) continue;
        let bins = cache.get(root);
        if (!bins) {
          bins = indexSkeleton(root,ribs[root.kind]);
          cache.set(root,bins);
        }
        near.push(bins);
      }
    }
    return near.length ? probe : null;
  };
}
