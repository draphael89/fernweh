// The first click picks up the nearest landmark. A swimmer can turn and sound
// again to separate neighboring returns, even when one is already on the chart.
import { forwardOf } from './flight.js';
import { markSeaSitePinged, seaSitePingedUntil } from '../world/sea-sites.js';

export const SONAR_REACH = 240;
export const PING_TTL = 28;
export const pingedUntil = (id) => (id ? seaSitePingedUntil(id) : -1);
const REACH = SONAR_REACH,
  SPEED = 105,
  EMPTY_COOLDOWN = 1.8;
const bearings = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const voices = {
  reefArch: 'A hollow arch',
  ventField: 'A cluster of chimneys',
  choirPillars: 'Tall pillars',
  fossilReef: 'A vault of ribs',
  oarfish: 'A long, moving echo',
  blueHole: 'A deep open shaft',
  deepEye: 'Something vast opens in the dark below',
  pod: 'A pod of dolphins answers',
  serpent: 'A long coiling shadow moves in the deep',
};

const AMBIENT = { pod: true, serpent: true };

function chooseContact(body, candidates, charted, sounded, land) {
  const nose = forwardOf(body.yaw, body.pitch);
  let nearest = null, nearestRange = Infinity, fresh = null, freshRange = Infinity;
  let aimed = null, bestAim = Infinity;
  let ambientNearest = null, ambientNearestRange = Infinity;
  let ambientAimed = null, ambientBestAim = Infinity;
  for (const site of candidates) {
    if (!site) continue;
    const dx = site.x - body.x, dy = site.y - body.y, dz = site.z - body.z;
    const range = Math.hypot(dx, dy, dz);
    if (range > REACH) continue;
    const alignment = (dx * nose[0] + dy * nose[1] + dz * nose[2]) / Math.max(1, range);
    if (AMBIENT[site.kind]) {
      if (range < ambientNearestRange) {
        ambientNearest = site;
        ambientNearestRange = range;
      }
      if (alignment >= 0.72) {
        const score = 1 - alignment + 0.22 * range / REACH;
        if (score < ambientBestAim) {
          ambientAimed = site;
          ambientBestAim = score;
        }
      }
      continue;
    }
    if (range < nearestRange) {
      nearest = site;
      nearestRange = range;
    }
    const known = !!(site.id && charted?.[site.id]);
    if (!known && range < freshRange) {
      fresh = site;
      freshRange = range;
    }
    // The colossal Deep Eye is wide enough to catch a slightly broader beam.
    const beamMin = site.kind === 'deepEye' ? 0.55 : known ? 0.84 : 0.70;
    if (alignment < beamMin) continue;
    // The center of the beam carries furthest. Range and chart familiarity
    // break ties between features with nearly the same bearing.
    const priority = site.kind === 'deepEye' ? -0.06 : 0;
    const score = 1 - alignment + 0.22 * range / REACH + (known ? 0.11 : 0) + priority;
    if (score < bestAim) {
      aimed = site;
      bestAim = score;
    }
  }
  // Always prioritize real sea landmarks & the Deep Eye over ambient wild pods/serpents.
  if (nearest && !sounded && !(nearest.id && charted?.[nearest.id])) return nearest;
  if (aimed) return aimed;
  const ground = land?.soundSeabed?.(body, nose, REACH);
  if (ground && (!nearest || (ground.kind === 'rockFace' &&
      Math.hypot(ground.x - body.x, ground.y - body.y, ground.z - body.z) < nearestRange))) {
    if (ground.kind === 'rockFace' || (!fresh && !nearest && !ambientAimed && !ambientNearest)) return ground;
  }
  return fresh || nearest || ambientAimed || ambientNearest || ground || null;
}

export function createEcholocation(land) {
  let pulse = null, held = false, sounded = false, clock = 0;
  const pings = new Map();

  function stampPing(site, now, ttl) {
    if (!site || !site.id) return;
    const until = now + ttl;
    const prev = pings.get(site.id);
    const nextUntil = Math.max(prev ? prev.pingedUntil : -1, until);
    pings.set(site.id, { pingedAt: now, pingedUntil: nextUntil });
    markSeaSitePinged(site.id, nextUntil);
  }

  return {
    get pulse() { return pulse; },
    pingedUntil: (id) => (id ? (pings.get(id)?.pingedUntil ?? -1) : -1),
    pingedAt: (id) => (id ? (pings.get(id)?.pingedAt ?? -1) : -1),
    // `extra` accepts either an array of extraTargets (pods, serpents, deepEye)
    // or `{ extraTargets, now, pingDuration }`.
    update(dt, call, body, sites, right, emit, charted, extra = null) {
      const hasOpts = extra && !Array.isArray(extra);
      const extraTargets = Array.isArray(extra) ? extra : (hasOpts ? extra.extraTargets || [] : []);
      const pingDuration = hasOpts && extra.pingDuration !== undefined ? extra.pingDuration : PING_TTL;
      if (hasOpts && typeof extra.now === 'number') clock = extra.now;
      else clock += dt;

      if (body.form !== 'dolphin') {
        pulse = null;
        held = false;
        sounded = false;
        return;
      }

      const list = sites || [];
      const candidates = extraTargets.length ? [...list, ...extraTargets] : list;
      const cooldown = pulse && !pulse.target ? EMPTY_COOLDOWN : 1;

      if (call && !held && (!pulse || (pulse.returned && pulse.age >= cooldown))) {
        let target = null, range = REACH, source = null;
        const site = chooseContact(body, candidates, charted, sounded, land);
        if (site) {
          const { id, kind, x, y, z, name } = site;
          target = id !== undefined ? { id, kind, x, y, z } : { kind, x, y, z };
          if (name && !id) target.name = name;
          source = site;
          range = Math.hypot(x - body.x, y - body.y, z - body.z);
        } else if (body.agl <= REACH) {
          range = body.agl;
          target = { x: body.x, y: body.y - body.agl, z: body.z, kind: 'floor' };
        }
        pulse = { origin: [...body.pos], age: 0, target, source, range, returned: false, struck: new Set() };
        sounded = true;
        emit('click', {});
      }
      held = call;
      if (!pulse) return;
      pulse.age += dt;

      // As the outgoing acoustic front sweeps past landmarks and extra targets,
      // record `pingedUntil` in the internal map so undiscovered sea sites light up as decaying compass blips.
      const front = Math.min(REACH, pulse.age * SPEED);
      for (let i = 0; i < candidates.length; i++) {
        const s = candidates[i];
        if (!s || !s.id || pulse.struck.has(s.id)) continue;
        const d = Math.hypot(s.x - pulse.origin[0], s.y - pulse.origin[1], s.z - pulse.origin[2]);
        if (d <= front && d <= REACH) {
          pulse.struck.add(s.id);
          stampPing(s, clock, pingDuration);
        }
      }

      if (!pulse.returned && pulse.target && pulse.age >= Math.max(0.13, (2 * pulse.range) / SPEED)) {
        const { target, source } = pulse;
        if (source) stampPing(source, clock, pingDuration);
        const dx = target.x - body.x, dz = target.z - body.z, dy = target.y - body.y;
        const flat = Math.hypot(dx, dz);
        const direction = bearings[(Math.round((Math.atan2(dx, -dz) * 4) / Math.PI) + 8) % 8];
        const level = Math.abs(dy) < 6 ? 'level with you' : `${Math.round(Math.abs(dy))} m ${dy < 0 ? 'below' : 'above'}`;
        const behind = flat >= 8 && dx * Math.sin(body.yaw) - dz * Math.cos(body.yaw) < -0.5 * flat;
        const label = (target.id && charted?.[target.id]?.name) || target.name || voices[target.kind];
        let text;
        if (target.id || voices[target.kind]) {
          text = `${label} · ${flat < 8 ? 'close by' : Math.round(flat) + ' m ' + direction} · ${level}${behind ? ' · behind you' : ''}`;
        } else if (target.kind === 'floor') {
          text = `Seafloor echo · ${Math.round(pulse.range)} m below your click`;
        } else {
          const fromX = target.x - pulse.origin[0], fromZ = target.z - pulse.origin[2];
          const bearing = bearings[(Math.round((Math.atan2(fromX, -fromZ) * 4) / Math.PI) + 8) % 8];
          const place = Math.hypot(fromX, fromZ) < 2 ? 'below' : bearing;
          text = `${target.kind === 'rockFace' ? 'Rock face' : 'Seabed'} · ${Math.round(pulse.range)} m from your click · ${place}`;
        }
        const echo = {
          text,
          kind: target.kind,
          pan: (dx * right[0] + dz * right[2]) / Math.max(1, flat),
          range: pulse.range,
        };
        if (target.id) echo.target = target;
        else if (voices[target.kind]) echo.pos = [target.x, target.y, target.z];
        emit('echo', echo);
        pulse.returned = true;
      } else if (!pulse.returned && !pulse.target && pulse.age >= EMPTY_COOLDOWN) {
        // Nothing within 240 m: answer with a haunting empty-abyss return instead of silent lockout.
        emit('echo', {
          text: 'Only the open abyss answers',
          kind: 'abyss',
          pan: 0,
          range: REACH,
        });
        pulse.returned = true;
      }

      const maxAge = pulse.target ? (2 * REACH) / SPEED : EMPTY_COOLDOWN + 0.6;
      if (pulse.age > maxAge) pulse = null;
    },
  };
}
