// The three heads can swivel independently above a single hollow body. Probe
// the closed Blender shells; the gaps between arches and the soft baleen yield.
import { V, clamp } from '../core/math.js';
import { DOLPHIN_SECTIONS } from './sea-sites.js';
import { GILL_FLUTTER_BOUND } from './choir-gill-pose.js';
import { poseReefVertex, reefSocketOffsets, RIDGE_RELEASE } from './choir-reef-pose.js';

const emptyBox = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
const CAMERA = [[0, .24]];
const PARITY_RAY = V.norm([1, .01579, .00891]);

function contains(box, p, radius) {
  return p[0] >= box[0]-radius && p[0] <= box[3]+radius && p[1] >= box[1]-radius &&
    p[1] <= box[4]+radius && p[2] >= box[2]-radius && p[2] <= box[5]+radius;
}

function crosses(box, from, ray, limit) {
  let lo = 0, hi = limit;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(ray[k]) < 1e-8) {
      if (from[k] < box[k] || from[k] > box[k+3]) return false;
      continue;
    }
    const t = (box[k]-from[k])/ray[k], u = (box[k+3]-from[k])/ray[k];
    lo = Math.max(lo, Math.min(t,u)); hi = Math.min(hi, Math.max(t,u));
    if (hi < lo) return false;
  }
  return true;
}

function rayTriangle(p, ray, a, b, c) {
  const e = V.sub(b,a), f = V.sub(c,a), h = V.cross(ray,f), det = V.dot(e,h);
  if (Math.abs(det) < 1e-7) return Infinity;
  const s = V.sub(p,a), u = V.dot(s,h)/det;
  if (u < 0 || u > 1) return Infinity;
  const q = V.cross(s,e), v = V.dot(ray,q)/det;
  if (v < 0 || u+v > 1) return Infinity;
  const t = V.dot(f,q)/det;
  return t > .00001 ? t : Infinity;
}

function nearestPoint(p,a,b,c) {
  const e = V.sub(b,a), f = V.sub(c,a), s = V.sub(p,a);
  const n = V.cross(e,f), nn = V.dot(n,n);
  if (nn > 1e-10) {
    // The perpendicular lands on the triangle when both barycentric weights
    // are positive and their sum is at most one.
    const u = V.dot(V.cross(s,f),n)/nn, v = V.dot(V.cross(e,s),n)/nn;
    if (u >= 0 && v >= 0 && u+v <= 1) return V.mad(p,n,-V.dot(n,s)/nn);
  }
  let nearest = a, best = Infinity;
  for (const [start,end] of [[a,b],[b,c],[c,a]]) {
    const edge = V.sub(end,start);
    const t = clamp(V.dot(V.sub(p,start),edge)/Math.max(1e-12,V.dot(edge,edge)),0,1);
    const point = V.mad(start,edge,t), distance = V.dist(point,p);
    if (distance < best) { nearest = point; best = distance; }
  }
  return nearest;
}

function sectionContact(mesh) {
  let reef, sockets, lastAge, tick = 0;
  const points = Array.from({length: mesh.position.length/3}, () => [0,0,0]);
  const faces = Array.from({length: mesh.index.length/3}, emptyBox);
  const parts = mesh.components.map(({first,count}) => {
    const ids = [...new Set(mesh.index.subarray(first, first+count))];
    const box = emptyBox();
    for (const i of ids) {
      // Covers the full breath plus the sweep of the attachment behind the
      // eyes. This rejects whole solid shells before posing their vertices.
      const follow = mesh.motion[2*i+1];
      const margin = mesh.gill ? (mesh.motion[2*i] === 0 ? GILL_FLUTTER_BOUND * follow * follow : 0) : 19 * follow;
      for (let k=0; k<3; k++) {
        const a = mesh.position[3*i+k], b = a + mesh.breathDelta[3*i+k];
        box[k] = Math.min(box[k], a-margin, b-margin);
        box[k+3] = Math.max(box[k+3], a+margin, b+margin);
      }
    }
    return { first, end: first+count, ids, box, posedBox: emptyBox(), time: -1 };
  });

  function pose(part) {
    if (part.time === tick) return;
    const box = part.posedBox;
    for (let k=0; k<3; k++) { box[k] = Infinity; box[k+3] = -Infinity; }
    for (const i of part.ids) {
      const p = poseReefVertex(mesh,i,reef,sockets,points[i]);
      for (let k=0; k<3; k++) {
        box[k] = Math.min(box[k],p[k]); box[k+3] = Math.max(box[k+3],p[k]);
      }
    }
    for (let j=part.first; j<part.end; j+=3) {
      const box = faces[j/3], a=points[mesh.index[j]], b=points[mesh.index[j+1]], c=points[mesh.index[j+2]];
      for (let k=0; k<3; k++) {
        box[k] = Math.min(a[k],b[k],c[k]); box[k+3] = Math.max(a[k],b[k],c[k]);
      }
    }
    part.time = tick;
  }

  function sphere(world, radius) {
    const p = V.sub(world,reef.center), indices = mesh.index;
    let deepest = null;
    for (const part of parts) {
      if (!contains(part.box,p,radius)) continue;
      pose(part);
      if (!contains(part.posedBox,p,radius)) continue;
      let distance = Infinity, point, normal;
      const hits = [];
      for (let j=part.first; j<part.end; j+=3) {
        const a = points[indices[j]], b = points[indices[j+1]], c = points[indices[j+2]];
        const face = faces[j/3];
        if (crosses(face,p,PARITY_RAY,Infinity)) {
          const hit = rayTriangle(p,PARITY_RAY,a,b,c);
          if (Number.isFinite(hit) && !hits.some(t=>Math.abs(t-hit)<1e-5)) hits.push(hit);
        }
        if (!contains(face,p,distance)) continue;
        const closest = nearestPoint(p,a,b,c), d = V.dist(p,closest);
        if (d < distance) {
          distance = d; point = closest; normal = V.cross(V.sub(b,a),V.sub(c,a));
        }
      }
      const inside = hits.length%2 === 1;
      const depth = radius + (inside ? distance : -distance);
      if (depth <= (deepest?.depth ?? 0)) continue;
      const [nx,ny,nz] = V.norm(distance < 1e-7 ? normal : inside ? V.sub(point,p) : V.sub(p,point));
      deepest = {nx,ny,nz,depth};
    }
    return deepest;
  }

  function raycast(world, direction, limit) {
    const from = V.sub(world,reef.center), indices = mesh.index;
    let nearest = limit;
    for (const part of parts) {
      if (!crosses(part.box,from,direction,nearest)) continue;
      pose(part);
      if (!crosses(part.posedBox,from,direction,nearest)) continue;
      for (let j=part.first; j<part.end; j+=3) {
        if (!crosses(faces[j/3],from,direction,nearest)) continue;
        nearest = Math.min(nearest,rayTriangle(from,direction,points[indices[j]],points[indices[j+1]],points[indices[j+2]]));
      }
    }
    return nearest < limit ? nearest : null;
  }

  const collider = {
    raycast,
    between(from,to) {
      const delta = V.sub(to,from), d = V.len(delta);
      return d > .03 && raycast(from,V.scale(delta,1/d),d-.02) !== null;
    },
    probe(position,axis) {
      let best = null;
      for (const [along,radius] of axis ? DOLPHIN_SECTIONS : CAMERA) {
        const hit = sphere(along ? V.mad(position,axis,along) : position,radius);
        if (hit && (!best || hit.depth > best.depth)) best = hit;
      }
      return best;
    },
  };
  return (pose,offsets) => {
    reef = pose;
    sockets = offsets;
    // Camera, hull and sonar share these posed triangles. Once the pulse
    // passes, the long fixed sections can reuse them for the rest of the dive.
    const age = pose.waveAge >= 0 && pose.waveAge < RIDGE_RELEASE ? pose.waveAge : -1;
    if (!mesh.axial || mesh.gill || age !== lastAge) tick++;
    lastAge = age;
    return collider;
  };
}

export function createChoirReefContact() {
  const meshes = new WeakMap(), active = [];
  const fixed = [];
  function include(data,pose,offsets) {
    let section = meshes.get(data);
    if (!section) {
      section = sectionContact(data);
      meshes.set(data,section);
    }
    active.push(section(pose,offsets));
  }
  const whole = {
    between(from,to) { return active.some(section => section.between(from,to)); },
    raycast(from,ray,limit) {
      let nearest = limit;
      for (const section of active) nearest = section.raycast(from,ray,nearest) ?? nearest;
      return nearest < limit ? nearest : null;
    },
    probe(position,axis) {
      let best = null;
      for (const section of active) {
        const hit = section.probe(position,axis);
        if (hit && (!best || hit.depth > best.depth)) best = hit;
      }
      return best;
    },
  };
  return (core,view,ridgeContacts,gillContact) => {
    active.length = 0;
    if (core && view?.choirReef) {
      include(core,view.choirReef,reefSocketOffsets(view.choirReef,[view,...view.kin,...view.neighbours]));
    }
    if (view?.choirRidge && ridgeContacts) {
      for (const data of ridgeContacts) if (data) include(data,view.choirRidge,fixed);
    }
    if (view?.choirRidge && gillContact) include(gillContact,view.choirRidge,fixed);
    return active.length > 1 ? whole : active[0] ?? null;
  };
}
