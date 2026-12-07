// @ts-check
// Underwater site discovery, abyssal encounters, sonar responses, and depth-zone naming.
import { V } from '../core/math.js';
import { nearbyBlueHole } from '../world/blue-holes.js';
import { silverOar } from '../world/oarfish.js';
import { nearbySeaSites, seaObstacleAt } from '../world/sea-sites.js';

const DEPTH_ZONES = /** @type {const} */ (['Sunlit Reef', 'Twilight Waters', 'Midnight Trench']);

/**
 * @param {{
 *   seed: number,
 *   land: any,
 *   camera: any,
 *   traveller: any,
 *   wonders: any,
 *   living: any,
 *   abyssalEye: any,
 *   glassGarden: any,
 *   renderer: any,
 *   audio: any,
 *   ui: any,
 *   log: { deepest: number },
 *   getSheet: () => string | null,
 *   getSimTime: () => number,
 * }} deps
 */
export function createSeaExploration({
  seed, land, camera, traveller, wonders, living, abyssalEye, glassGarden,
  renderer, audio, ui, log, getSheet, getSimTime,
}) {
  /** @type {any[]} */
  let seaSites = [];
  let soundingAt = -Infinity;
  let seaZone = '';
  /** @type {0 | 1 | 2} */
  let seaLayer = 0;
  /** @type {any} */
  let nearestVent = null;
  /** @type {any} */
  let lastSeaEcho = null;

  /** @param {string} action @param {any} creature */
  function hearAbyss(action, creature) {
    const me = traveller.body();
    const delta = V.sub(action === 'reefBreath' ? creature.choirReef.center : creature.center, me.pos);
    const pan = V.dot(delta, camera.right) / Math.max(1, V.len(delta));
    audio.event('abyssalEye', { action, pan, range: creature.range, choir: creature.choir, role: creature.choirRole, ridge: creature.wake !== undefined });
    if (action === 'stir' || action === 'choirNote' || action === 'reefBreath' || action === 'ridgeLift' || action === 'gillTurn') return;
    if (action === 'sighting') {
      if (wonders.found[creature.id]) return;
      wonders.discover({
        id: creature.id, name: creature.name, kind: creature.kind,
        line: creature.choir ? 'One eye opened. In its light I could see two more. Neither had needed to blink.' :
          creature.wake !== undefined ? 'I took its folded crown for another glass sponge. It lifted off the ridge and the water curved around its eye.' :
          'A folded mantle in the dark. The great eye opened, and the water seemed to remember my way here.',
        pos: creature.center, depth: Math.round(-creature.center[1]), quiet: creature.choir,
      });
    } else if (!getSheet()) {
      /** @type {Record<string, string>} */
      const messages = {
        watch: 'It sees you · turn away or sound R',
        fold: 'The water carries you back',
        break: creature.choir ? 'One eye closes. The others keep watching.' : 'The eye closes',
      };
      if (messages[action]) ui.toast(messages[action]);
    }
  }

  /** @param {'click' | 'echo' | string} name @param {any} data */
  function hearSounding(name, data) {
    audio.event(name === 'click' ? 'dolphinClick' : 'dolphinEcho', data);
    if (name === 'click') {
      living.life.answerPodCall(traveller.body());
      abyssalEye.blink(hearAbyss);
    }
    if (name === 'echo') lastSeaEcho = data.target ? { ...data.target, heardAt: getSimTime() } : null;
    if (data.text && !getSheet()) ui.toast(data.text);
  }

  /** @param {any} me @param {{ temp: number, moist: number }} climate */
  function explore(me, climate) {
    const simTime = getSimTime();
    log.deepest = Math.max(log.deepest, me.depth);
    if (simTime - soundingAt > 0.5) {
      seaSites = nearbySeaSites(seed, me.x, me.z, land);
      wonders.alignSeaChart(seaSites);
      nearestVent = null;
      let nearestDistance = Infinity;
      for (const site of seaSites) {
        if (site.kind !== 'ventField') continue;
        const distance = Math.hypot(site.x - me.x, site.y - me.y, site.z - me.z);
        if (distance < nearestDistance) {
          nearestVent = site;
          nearestDistance = distance;
        }
      }
      const well = nearbyBlueHole(seed, me.x, me.z, land);
      if (well) seaSites.push(well);
      const ribbon = silverOar(simTime, land, me.x, me.z);
      if (ribbon && Math.hypot(ribbon.x - me.x, ribbon.y - me.y, ribbon.z - me.z) < 74) seaSites.push(ribbon);
      if (renderer.undersea?.garden.ribs && glassGarden.roots.length) {
        const eye = camera.sample(1);
        const sight = glassGarden.landmark(eye.pos, eye.forward, 35, 0.52, wonders.found);
        if (sight && Math.hypot(sight.x - me.x, sight.y - me.y, sight.z - me.z) < 27) {
          wonders.discover({ ...sight, pos: [sight.x, sight.y, sight.z], depth: Math.round(-sight.y) });
        }
      }
      soundingAt = simTime;
    }
    for (const site of seaSites) {
      if (wonders.found[site.id] || Math.hypot(me.x - site.x, me.y - site.y, me.z - site.z) > 18) continue;
      if (site.kind === 'oarfish') {
        const eye = camera.sample(1);
        /** @type {[number, number, number]} */
        const target = [site.x, site.y, site.z];
        if (V.dot(V.norm(V.sub(target, eye.pos)), eye.forward) < 0.45) continue;
        // An echo can travel around a shoulder. A sighting in the journal needs an open view.
        const hidden = [0.2, 0.4, 0.6, 0.8].some((t) => {
          const [x, y, z] = V.lerp(eye.pos, target, t);
          return land.heightAt(x, z) > y || !!seaObstacleAt(seed, x, y, z, land);
        });
        if (hidden) continue;
      }
      wonders.discover({ ...site, pos: [site.x, site.y, site.z], depth: Math.round(-site.y) });
    }
    // A little overlap at the boundaries keeps a level swim from renaming the water repeatedly.
    const depth = me.depth;
    seaLayer = depth > (seaLayer === 2 ? 184 : 190) ? 2 : depth > (seaLayer >= 1 ? 51 : 55) ? 1 : 0;
    let zone = /** @type {string} */ (DEPTH_ZONES[seaLayer]);
    const { temp, moist } = climate;
    if (seaLayer === 0 && temp < (seaZone === 'Polar Shelf' ? 0.33 : 0.29)) zone = 'Polar Shelf';
    if (seaLayer === 2) {
      // Name the exposed mineral beds only where their material dominates the wall.
      const ochre = seaZone === 'Ochre Canyon', silt = seaZone === 'Siltstone Channel';
      if (temp > (ochre ? 0.65 : 0.665) && moist < (ochre ? 0.47 : 0.43)) zone = 'Ochre Canyon';
      else if (temp > (silt ? 0.43 : 0.46) && temp < (silt ? 0.635 : 0.615) &&
        moist < (silt ? 0.47 : 0.43)) zone = 'Siltstone Channel';
    }
    if (zone !== seaZone) {
      seaZone = zone;
      if (!getSheet()) ui.region(zone);
    }
  }

  /** @param {any} me */
  function marks(me) {
    return seaSites.map((s) => ({
      ...s,
      found: !!wonders.found[s.id],
      distance: Math.hypot(s.x - me.x, s.z - me.z),
      bearing: Math.atan2(s.x - me.x, me.z - s.z),
    }));
  }

  /** @param {any} me @param {readonly number[]} eyeRight */
  function ventSound(me, eyeRight) {
    if (!nearestVent) return { ventDistance: 1000, ventPan: 0 };
    const dx = nearestVent.x - me.x, dy = nearestVent.y - me.y, dz = nearestVent.z - me.z;
    const ventDistance = Math.hypot(dx, dy, dz);
    const ventPan = (dx * eyeRight[0] + dy * eyeRight[1] + dz * eyeRight[2]) / Math.max(ventDistance, 1);
    return { ventDistance, ventPan };
  }

  function clearEcho() {
    lastSeaEcho = null;
  }

  /** Clears sea-zone tracking when leaving the water. Returns true if an active sea zone was cleared. */
  function resetOnSurface() {
    lastSeaEcho = null;
    if (!seaZone) return false;
    seaZone = '';
    seaLayer = 0;
    seaSites = [];
    soundingAt = -Infinity;
    return true;
  }

  /** @param {number} simTime */
  function recentEcho(simTime) {
    return lastSeaEcho && simTime - lastSeaEcho.heardAt < (lastSeaEcho.kind === 'lanternfish' ? 15 : 90) ? lastSeaEcho : null;
  }

  return {
    get sites() { return seaSites; },
    explore,
    hearAbyss,
    hearSounding,
    marks,
    ventSound,
    clearEcho,
    resetOnSurface,
    recentEcho,
  };
}
