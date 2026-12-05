// The sentinel follows the home descent. In distant basins the same animals
// keep loose territories; a choir needs enough open water for all three mantles.
import { createRng, hashInts } from '../core/rng.js';
import { TAU, V } from '../core/math.js';
import { DOLPHIN_SECTIONS } from './sea-sites.js';
import { RIDGE_BOUNDS } from './choir-ridge.js';

const HOME = [
  { id: 'oculus-home', onRidge: true, x: -68, y: -285, z: -313, phase: 0.65, choir: false },
  { id: 'oculus-choir', x: -112, y: -373, z: -508, phase: 2.14, choir: true, surveyedFork: true },
];
// The cantor sits in front. Staggering the sisters in depth and height keeps
// their long arms clear of the first iris on the descent from the garden.
const CHOIR_STATIONS = [[0, 0, 0, 1.03], [-35, 16, -17, .78], [29, -7, -19, .87]];
const homeBeds = new WeakMap();

// The pressure chambers turn down the western fork of the surveyed home canyon.
// Origin and extent are in the same basin-local metres as the Blender export.
export function choirRidgeDistance(site, pos) {
  const x = pos[0]-site.x, y = pos[1]-site.y, z = pos[2]-site.z;
  let nearest = Infinity;
  for (const {min,max} of RIDGE_BOUNDS) {
    nearest = Math.min(nearest, Math.hypot(Math.max(0,min[0]-x,x-max[0]),
      Math.max(0,min[1]-y,y-max[1]),Math.max(0,min[2]-z,z-max[2])));
  }
  return nearest;
}
// The buried western flank continues over 300 m from the eye stations.
// Stream the extended body by its occupied volume, including the full inhale.
export function choirReefDistance(site, pos) {
  const x = pos[0]-site.x, y = pos[1]-site.y, z = pos[2]-site.z;
  return Math.hypot(Math.max(0,-232-x,x-125), Math.max(0,-206-y,y-30), Math.max(0,-148-z,z-53));
}
export function nearbyAbyssalTerritories(seed, body, land) {
  if (body.y > -115) return [];
  const sites = [];
  function consider(site) {
    const flat = Math.hypot(body.x - site.x, body.z - site.z);
    const pos = [body.x,body.y,body.z];
    const homeRidge = seed === 42 && site.surveyedFork;
    // Allow for the wide camera and movement between territory surveys.
    const nearFork = homeRidge && body.y < -231 && choirRidgeDistance(site,pos) < 558;
    if (!nearFork && flat > (site.choir ? 445 : 236)) return;
    // Sample the bed beneath the arms as well as the hovering bell.
    const span = site.choir ? 40 : 23;
    let bed = homeRidge ? homeBeds.get(land) : undefined;
    if (bed === undefined) {
      // Keep the far ridge anchored as the swimmer's fine terrain window moves.
      const height = homeRidge && land.readBedPatch ? land.readBedPatch(site.x,site.z) : (x,z) => land.heightAt(x,z);
      bed = Math.max(height(site.x,site.z), height(site.x+span,site.z), height(site.x-span,site.z),
        height(site.x,site.z+span), height(site.x,site.z-span));
      if (homeRidge) homeBeds.set(land,bed);
    }
    if (bed > (site.choir ? -322 : -235)) return;
    const y = Math.max(site.y, bed + 36);
    const distance = Math.hypot(flat, body.y - y);
    const territory = { ...site, y, distance, canyonRidge: nearFork };
    if (nearFork || distance < 236 || (site.choir && choirReefDistance(territory,pos) < 165)) sites.push(territory);
  }
  HOME.forEach(consider);
  const span = 440,
    col = Math.round(body.x / span),
    row = Math.round(body.z / span);
  for (let j = row - 1; j <= row + 1; j++)
    for (let i = col - 1; i <= col + 1; i++) {
      const rng = createRng(hashInts(seed, i, j, 0xc701));
      if (rng() > 0.5) continue;
      const x = (i + rng.range(-0.28, 0.28)) * span,
        z = (j + rng.range(-0.28, 0.28)) * span;
      if (Math.hypot(x + 86, z + 380) < 350) continue;
      const choir = rng() < 0.32;
      consider({
        id: 'oculus-' + i + '.' + j,
        x,
        z,
        y: -rng.range(choir ? 355 : 255, choir ? 536 : 446),
        phase: rng() * TAU,
        choir,
      });
    }
  return sites.sort((a, b) => a.distance - b.distance);
}

export function abyssalPod(site, time) {
  const t = time * 0.12 + site.phase;
  function position(index) {
    const phase = t + index * 2.47;
    const [x, y, z, scale] = CHOIR_STATIONS[index];
    const sway = Math.sign(x) * 2 * Math.cos(t * .55);
    return {
      center: [
        site.x + 4.2 * Math.sin(phase) + (x + sway),
        site.y + 2.8 * Math.cos(phase * 0.74) + y,
        site.z + 4.6 * Math.sin(phase * 0.71) + z,
      ],
      phase: site.phase + index * 2.47,
      scale: site.choir ? scale : 1,
    };
  }
  return site.choir ? [position(0), position(1), position(2)] : [position(0)];
}

// Hard body beneath the veil. The flexible trailing arms yield to the swimmer.
export function mantleContact(pod, x, y, z, margin = 0) {
  if (!pod || pod.distance > 100) return null;
  for (const animal of [pod, ...pod.kin]) {
    const [cx, cy, cz] = animal.center,
      c = Math.cos(animal.yaw),
      s = Math.sin(animal.yaw);
    const dx = x - cx,
      dz = z - cz,
      scale = animal.scale;
    if (Math.abs(dx) > 24 * scale || Math.abs(dz) > 24 * scale || Math.abs(y - cy) > 24 * scale) continue;
    const cp = Math.cos(animal.pitch || 0),
      sp = Math.sin(animal.pitch || 0);
    const fwd = dx * s + dz * c,
      dy = y - cy;
    const lx = dx * c - dz * s,
      ly = dy * cp - fwd * sp,
      lz = dy * sp + fwd * cp;
    const ex = lx,
      ey = ly - scale,
      ez = lz - 5 * scale;
    const eyeDistance = Math.hypot(ex, ey, ez),
      radius = 3.02 * scale + margin;
    let gx, gy, gz, depth;
    if (eyeDistance < 1e-6) return { nx: s * cp, ny: sp, nz: c * cp, depth: radius };
    if (eyeDistance < radius) {
      gx = ex;
      gy = ey;
      gz = ez;
      depth = radius - eyeDistance;
    } else {
      const width = 7.5 * scale + margin, height = 6.7 * scale + margin, lengthwise = 13 * scale + margin;
      const rx = lx / width,
        ry = (ly - 1.4 * scale) / height;
      const rz = (lz + 6 * scale) / lengthwise;
      const length = Math.hypot(rx, ry, rz);
      if (length >= 1) continue;
      gx = rx / width;
      gy = ry / height;
      gz = rz / lengthwise;
      depth = ((1 - length) * length) / Math.max(1e-8, Math.hypot(gx, gy, gz));
    }
    const normal = Math.hypot(gx, gy, gz);
    if (normal < 1e-5) return { nx: 0, ny: 1, nz: 0, depth: 6.2 * scale };
    const pitchedZ = -gy * sp + gz * cp;
    return {
      nx: (gx * c + pitchedZ * s) / normal,
      ny: (gy * cp + gz * sp) / normal,
      nz: (-gx * s + pitchedZ * c) / normal,
      depth,
    };
  }
  return null;
}

export function swimmerMantleContact(pod, position, axis) {
  if (!pod || pod.distance > 100) return null;
  let deepest = null;
  for (const [along, radius] of DOLPHIN_SECTIONS) {
    const point = V.mad(position, axis, along);
    const hit = mantleContact(pod, ...point, radius);
    if (hit && (!deepest || hit.depth > deepest.depth)) deepest = hit;
  }
  return deepest;
}
