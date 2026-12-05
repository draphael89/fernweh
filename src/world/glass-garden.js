// Glass sponges grow along a basalt finger on the west side of the home trench.
// The breaks in the ridge planting leave water for a dolphin at each level.
import { createRng, hashInts } from '../core/rng.js';
import { TAU } from '../core/math.js';

const RIDGE = [
  // x, z, scale, specimen (whole basket, sheared bell, leaning crozier)
  [-121,-210,.84,2], [-108,-214,1.46,1], [-99,-213,.68,0],
  [-123,-218,2.08,0], [-125,-226,1.1,1], [-132,-223,.76,2],
  [-107,-227,1.63,2], [-104,-221,.8,1], [-100,-233,1.23,0],
  [-123,-237,2.37,0], [-126,-245,1.25,2], [-133,-239,.88,1],
  [-108,-239,1.91,1], [-105,-248,1.30,2], [-101,-241,.77,0],
  [-122,-254,1.53,1], [-124,-262,1.73,2], [-131,-254,.73,0],
  [-106,-260,2.18,0], [-107,-271,1.53,1], [-100,-264,.83,2],
  [-122,-275,1.84,2], [-128,-281,1.14,1],
  [-106,-282,1.76,1], [-107,-291,1.46,0], [-117,-301,2.26,2],
];

const HOME_X = -116, HOME_Z = -250, CELL = 445;
// Approximate centre of the woven lip in each native Blender specimen.
const MOUTH = [[-.14,10.12,-.43],[-1.07,7.27,.54],[1.85,10.05,-.58]];

function seedGarden(seed, col, row, body) {
  const rng = createRng(hashInts(seed, col, row, 0x67a55));
  if (rng() > .38) return null;
  const x = (col + rng.range(-.27, .27)) * CELL, z = (row + rng.range(-.27, .27)) * CELL;
  if (Math.hypot(x-HOME_X, z-HOME_Z) < 320 || Math.hypot(x-body.x, z-body.z) > 264) return null;
  const heading = rng() * TAU, dx = Math.cos(heading), dz = Math.sin(heading);
  const spots = [];
  const count = 10 + rng.int(12);
  for (let i = 0; i < count; i++) {
    const along = rng.range(-48, 48), side = rng.sign() * rng.range(8, 22) + 3 * Math.sin(along / 13);
    const px = x + dx * along - dz * side, pz = z + dz * along + dx * side;
    const scale = rng.range(.53, 1.9);
    if (spots.some(([sx, sz, size]) => Math.hypot(sx-px, sz-pz) < 3.8 * (size + scale))) continue;
    spots.push([px, pz, scale, rng.int(3)]);
  }
  return { id: 'sea-glass-' + col + '.' + row, x, z, spots };
}

function settle(site, seed, land) {
  const bed = land.readBedPatch?.(site.x, site.z) ?? ((x, z) => land.heightAt(x, z));
  const roots = [];
  for (const [i, [x, z, scale, kind]] of site.spots.entries()) {
    const floor = bed(x, z);
    if (!Number.isFinite(floor) || floor > -147) continue;
    const run = 1.2*scale;
    const dx = (bed(x+run,z)-bed(x-run,z))/(2*run);
    const dz = (bed(x,z+run)-bed(x,z-run))/(2*run);
    const length = Math.hypot(dx,1,dz);
    const groundNormal = [-dx/length,1/length,-dz/length];
    const rng = createRng(hashInts(seed, x, z, i, 0x600d));
    const yaw = rng.range(-Math.PI, Math.PI);
    const lean = rng.range(-.12,.16);
    const y = floor - .14 * scale;
    const [mx,my,mz] = MOUTH[kind];
    const cs = Math.cos(lean), sn = Math.sin(lean), c = Math.cos(yaw), s = Math.sin(yaw);
    const tiltedZ = my*sn + mz*cs;
    const outlet = [x + scale*(mx*c + tiltedZ*s), y + scale*(my*cs - mz*sn), z + scale*(tiltedZ*c - mx*s)];
    // The sounding comes from inside the vessel, above its rooted skeleton.
    roots.push({
      id: site.id + '/' + i, site: site.id, x, y, z, scale, kind, yaw, lean,
      groundNormal, phase: rng() * TAU, resident: rng() < .42 ? 0 : rng.range(.50, 1),
      outlet, crown: [x+(outlet[0]-x)*.72, y+(outlet[1]-y)*.72, z+(outlet[2]-z)*.72],
    });
  }
  return roots;
}

export function createGlassGarden(seed, land) {
  const cache = new Map();
  let roots = [], lastX = Infinity, lastZ = Infinity, active = false;
  const home = { id: 'sea-glass-home', x: HOME_X, z: HOME_Z, spots: RIDGE };
  function step(body) {
    if (body.form !== 'dolphin' || body.y > -63) {
      if (active) roots = [];
      active = false;
      return;
    }
    if (active && Math.hypot(body.x-lastX, body.z-lastZ) < 18) return;
    active = true;
    lastX = body.x;
    lastZ = body.z;
    roots = [];
    function visit(site) {
      if (!site || Math.hypot(body.x-site.x, body.z-site.z) > 264) return;
      let settled = cache.get(site.id);
      if (!settled) {
        settled = settle(site, seed, land);
        if (cache.size >= 20) cache.delete(cache.keys().next().value);
        cache.set(site.id, settled);
      }
      roots.push(...settled);
    }
    visit(home);
    const col = Math.round(body.x / CELL), row = Math.round(body.z / CELL);
    for (let j = row - 1; j <= row + 1; j++)
      for (let i = col - 1; i <= col + 1; i++) visit(seedGarden(seed, i, j, body));
  }

  // A basket can be sounded or seen across open water. The return and the
  // chart use a real crown, so neither points to the far side of a ridge.
  function landmark(origin, forward, reach, minAim, known) {
    let best = null, bestScore = Infinity;
    for (const root of roots) {
      if (known?.[root.site]) continue;
      const [x,y,z] = root.crown, dx = x-origin[0], dy = y-origin[1], dz = z-origin[2];
      const d = Math.hypot(dx,dy,dz);
      if (d > reach || d < .01) continue;
      const aim = (dx*forward[0] + dy*forward[1] + dz*forward[2])/d;
      if (aim < minAim) continue;
      const score = d * (1.32 - .32 * aim);
      if (score >= bestScore) continue;
      let clear = true;
      const samples = Math.ceil(d/2.5);
      for (let i = 1; i <= samples; i++) {
        const f = i/samples;
        if (land.heightAt(origin[0]+dx*f, origin[2]+dz*f) + .15 >= origin[1]+dy*f) { clear = false; break; }
      }
      if (clear) {
        best = { id: root.site, kind: 'glassGarden', name: 'The Glass Garden', x,y,z,
          line: 'The light caught one thread and revealed a hollow tower. Beyond it, another stood farther down the ridge.' };
        bestScore = score;
      }
    }
    return best;
  }
  return { step, landmark, get roots() { return roots; } };
}
