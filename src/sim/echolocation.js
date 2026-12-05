// The first click picks up the nearest landmark. A swimmer can turn and sound
// again to separate neighboring returns, even when one is already on the chart.
import { soundLanternSchool } from './shoal-echo.js';
import { forwardOf } from './flight.js';

const REACH = 240, SPEED = 105;
const bearings = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const voices = { veiledEye: 'A single low note', glassGarden: 'A hollow glass note', reefArch: 'A hollow arch', ventField: 'A cluster of chimneys', choirPillars: 'Tall pillars', fossilReef: 'A vault of ribs', oarfish: 'A long, moving echo', lanternfish: 'A shoal in midwater', abyssalEye: 'Something answers in three voices', blueHole: 'A deep open shaft' };

function chooseContact(body, sites, charted, sounded, land) {
  const nose = forwardOf(body.yaw, body.pitch);
  let nearest = null, nearestRange = Infinity, fresh = null, freshRange = Infinity;
  let aimed = null, bestAim = Infinity;
  for (const site of sites) {
    const dx = site.x - body.x, dy = site.y - body.y, dz = site.z - body.z;
    const range = Math.hypot(dx, dy, dz);
    if (range > REACH) continue;
    if (range < nearestRange) {
      nearest = site;
      nearestRange = range;
    }
    const known = !!charted?.[site.id];
    if (!known && range < freshRange) {
      fresh = site;
      freshRange = range;
    }
    const alignment = (dx * nose[0] + dy * nose[1] + dz * nose[2]) / Math.max(1, range);
    if (alignment < (known ? .84 : .70)) continue;
    // The center of the beam carries furthest. Range and chart familiarity
    // break ties between features with nearly the same bearing.
    const score = 1 - alignment + .22 * range / REACH + (known ? .11 : 0);
    if (score < bestAim) {
      aimed = site;
      bestAim = score;
    }
  }
  if (nearest && !sounded && !charted?.[nearest.id]) return nearest;
  if (aimed) return aimed;
  const ground = land?.soundSeabed(body, nose, REACH);
  if (ground && (!nearest || (ground.kind === 'rockFace' &&
      Math.hypot(ground.x - body.x, ground.y - body.y, ground.z - body.z) < nearestRange))) return ground;
  return fresh || nearest;
}

export function createEcholocation(land, seed) {
  let pulse = null, held = false, sounded = false;
  return {
    get pulse() { return pulse; },
    update(dt, call, body, sites, right, emit, charted, time, night, beast, garden, reef) {
      if (body.form !== 'dolphin') {
        pulse = null;
        held = false;
        sounded = false;
        return;
      }
      if (call && !held && (!pulse || pulse.returned && pulse.age > 1)) {
        let target = null, range = REACH;
        let site = chooseContact(body, sites, charted, sounded, land);
        if (garden) {
          const crown = garden.landmark(body.pos, forwardOf(body.yaw,body.pitch), 96, .88);
          if (crown && (!site || Math.hypot(crown.x-body.x,crown.y-body.y,crown.z-body.z) <
              Math.hypot(site.x-body.x,site.y-body.y,site.z-body.z))) site = crown;
        }
        if (beast?.visible) {
          const [x,y,z]=beast.eyePosition;
          const dx=x-body.x, dy=y-body.y, dz=z-body.z;
          const distance=Math.hypot(dx,dy,dz), nose=forwardOf(body.yaw,body.pitch);
          const aimed=dx*nose[0]+dy*nose[1]+dz*nose[2]>.89*distance;
          const closer = !site || Math.hypot(site.x-body.x,site.y-body.y,site.z-body.z)>distance;
          if (aimed && closer) {
            // The folded crown rings like the glass sponges around it. The
            // living three-part return becomes audible as the mantle opens.
            let kind = (beast.turn ?? 1) < .20 ? 'glassGarden' : 'abyssalEye';
            if (beast.choir && [beast, ...(beast.kin ?? [])].some(singer => singer.choirReveal < .57)) kind = 'veiledEye';
            site = { id: beast.id, kind, x, y, z };
          }
        }
        if (seed !== undefined && time !== undefined && body.swimming !== false) {
          const nose = forwardOf(body.yaw, body.pitch);
          const shoal = soundLanternSchool(seed, body, nose, time, night, land, SPEED);
          if (shoal) {
            const dx = site ? site.x-body.x : 0, dy = site ? site.y-body.y : 0, dz = site ? site.z-body.z : 0;
            const distance = Math.hypot(dx,dy,dz);
            const aimed = dx*nose[0]+dy*nose[1]+dz*nose[2] > .955*distance;
            if (!site || !aimed || Math.hypot(shoal.x-body.x,shoal.y-body.y,shoal.z-body.z) < distance) site = shoal;
          }
        }
        if (reef) {
          const nose = forwardOf(body.yaw,body.pitch);
          const distance = reef.raycast(body.pos,nose,REACH);
          if (distance !== null && (!site || distance < Math.hypot(site.x-body.x,site.y-body.y,site.z-body.z))) {
            // Before the breath this immense surface returns the same hard
            // echo as the canyon. A sounding shouldn't give the secret away.
            site = land?.soundSeabed(body,nose,distance) ??
              {kind:'rockFace', x:body.x+nose[0]*distance, y:body.y+nose[1]*distance, z:body.z+nose[2]*distance};
          }
        }
        if (site) {
          const { id, kind, x, y, z } = site;
          target = { id, kind, x, y, z };
          if (site.taps) target.taps = site.taps;
          range = Math.hypot(x - body.x, y - body.y, z - body.z);
        } else if (body.agl <= REACH) {
          range = body.agl;
          target = { x: body.x, y: body.y - body.agl, z: body.z, kind: 'floor' };
        }
        pulse = { origin: [...body.pos], age: 0, target, range, returned: false };
        sounded = true;
        emit('click', {});
      }
      held = call;
      if (!pulse) return;
      pulse.age += dt;
      if (!pulse.returned && pulse.target && pulse.age >= Math.max(.13, 2 * pulse.range / SPEED)) {
        const { target } = pulse;
        const dx = target.x - body.x, dz = target.z - body.z, dy = target.y - body.y;
        const flat = Math.hypot(dx,dz);
        const direction = bearings[(Math.round(Math.atan2(dx,-dz) * 4 / Math.PI) + 8) % 8];
        const level = Math.abs(dy) < 6 ? 'level with you' : `${Math.round(Math.abs(dy))} m ${dy < 0 ? 'below' : 'above'}`;
        const behind = flat >= 8 && dx * Math.sin(body.yaw) - dz * Math.cos(body.yaw) < -.5 * flat;
        const label = charted?.[target.id]?.name || voices[target.kind];
        let text;
        if (target.id) {
          text = `${label} · ${flat < 8 ? 'close by' : Math.round(flat) + ' m ' + direction} · ${level}${behind ? ' · behind you' : ''}`;
        } else if (target.kind === 'floor') {
          text = `Seafloor echo · ${Math.round(pulse.range)} m below your click`;
        } else {
          const fromX = target.x - pulse.origin[0], fromZ = target.z - pulse.origin[2];
          const bearing = bearings[(Math.round(Math.atan2(fromX, -fromZ) * 4 / Math.PI) + 8) % 8];
          const place = Math.hypot(fromX, fromZ) < 2 ? 'below' : bearing;
          text = `${target.kind === 'rockFace' ? 'Rock face' : 'Seabed'} · ${Math.round(pulse.range)} m from your click · ${place}`;
        }
        const echo = { text, kind: target.kind, pan: (dx * right[0] + dz * right[2]) / Math.max(1,flat), range: pulse.range };
        if (target.id) echo.target = target;
        if (target.taps) echo.taps = target.taps;
        emit('echo', echo);
        pulse.returned = true;
      }
      if (pulse.age > 2 * REACH / SPEED) pulse = null;
    },
  };
}
