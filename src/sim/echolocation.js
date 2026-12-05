// The first click picks up the nearest landmark. A swimmer can turn and sound
// again to separate neighboring returns, even when one is already on the chart.
import { forwardOf } from './flight.js';

const REACH = 240, SPEED = 105;
const bearings = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const voices = { reefArch: 'A hollow arch', ventField: 'A cluster of chimneys', choirPillars: 'Tall pillars', fossilReef: 'A vault of ribs', oarfish: 'A long, moving echo', blueHole: 'A deep open shaft' };

function chooseLandmark(body, sites, charted, sounded) {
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
  if (!nearest || (!sounded && !charted?.[nearest.id])) return nearest;
  return aimed || fresh || nearest;
}

export function createEcholocation() {
  let pulse = null, held = false, sounded = false;
  return {
    get pulse() { return pulse; },
    update(dt, call, body, sites, right, emit, charted) {
      if (body.form !== 'dolphin') {
        pulse = null;
        held = false;
        sounded = false;
        return;
      }
      if (call && !held && (!pulse || pulse.returned && pulse.age > 1)) {
        let target = null, range = REACH;
        const site = chooseLandmark(body, sites, charted, sounded);
        if (site) {
          const { id, kind, x, y, z } = site;
          target = { id, kind, x, y, z };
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
        const text = target.kind === 'floor' ? `Seafloor echo · ${Math.round(pulse.range)} m below your click` :
          `${label} · ${flat < 8 ? 'close by' : Math.round(flat) + ' m ' + direction} · ${level}${behind ? ' · behind you' : ''}`;
        const echo = { text, pan: (dx * right[0] + dz * right[2]) / Math.max(1,flat), range: pulse.range };
        if (target.kind !== 'floor') echo.target = target;
        emit('echo', echo);
        pulse.returned = true;
      }
      if (pulse.age > 2 * REACH / SPEED) pulse = null;
    },
  };
}
