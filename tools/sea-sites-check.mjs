// These seeded colonies used to hang off cliffs when their distant terrain probe
// gave way to the fine probe. Check both approach orders, foot contact and discovery.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

async function approach({ seed, x, z, id }) {
  const game = window.__fernweh, { land, traveller } = game.debug;
  const distant = await import('/src/world/sea-sites.js?distant');
  const close = await import('/src/world/sea-sites.js');
  const find = module => module.nearbySeaSites(seed, x, z, land).find(s => s.id === id);
  const signature = s => [s.name, s.x, s.floor, s.z, s.yaw, s.scale];
  const before = signature(find(distant));
  game.setMode('fly');
  game.teleport({ x, y: 40, z });
  const site = find(close), c = Math.cos(site.yaw), s = Math.sin(site.yaw), k = site.scale;
  const roots = close.seaStoneSpines[site.kind].flatMap(spine => [spine[0], spine.at(-1)]).filter(p => p[1] < 0);
  const seated = roots.every(([lx, , lz]) => {
    const wx = site.x + (lx * c - lz * s) * k, wz = site.z + (lx * s + lz * c) * k;
    const h = land.heightAt(wx, wz);
    return Math.abs(h - site.floor) <= 8 && close.seaObstacleAt(seed, wx, h + 0.8, wz, land);
  });
  const passage = !close.seaObstacleAt(seed, site.x, site.y, site.z, land);
  traveller.dive({ x: site.x - 14 * s, y: site.y, z: site.z + 14 * c, yaw: site.yaw, speed: 12, quiet: true });
  game.step(270);
  const body = traveller.body(), pastCentre = (body.x - site.x) * s - (body.z - site.z) * c;
  const entry = game.debug.wonders.found[id], found = !!entry;
  if (entry) Object.assign(entry, { x, z, depth: 999, at: 12 });
  game.step(70);
  const aligned = entry?.x === Math.round(site.x) && entry?.z === Math.round(site.z) &&
    entry?.depth === Math.round(-site.y) && entry?.at === 12;
  return { before, after: signature(site), seated, passage, pastCentre, found, aligned,
    gl: game.debug.renderer.gl.getError() };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 800, height: 450 }, async ({ send, evaluate, waitFor, logs }) => {
    for (const site of [
      { seed: 913, x: -9069, z: 538, id: 'sea--32.2', name: 'Ororin Spires' },
      { seed: 1701, x: -3116, z: 9643, id: 'sea--11.34', name: 'Liodra Gate' },
      { seed: 217, x: 7193, z: 7422, id: 'sea-25.26', name: 'Orowen Gate' },
    ]) {
      await send('Page.navigate', { url: server.url + '?roam=1&mode=title&paused=1&quality=1&seed=' + site.seed });
      await waitFor('window.__fernweh?.ready && __fernweh.debug.land.seed === ' + site.seed, 'seed ' + site.seed);
      const seen = await evaluate('(' + approach.toString() + ')(' + JSON.stringify(site) + ')');
      assert.deepEqual(seen.before, seen.after, site.name + ' foundation moved on approach');
      assert.equal(seen.after[0], site.name);
      assert.ok(seen.seated && seen.passage, site.name + ' footing or opening');
      assert.ok(seen.found && seen.pastCentre > 3, site.name + ' discovery and swim-through');
      assert.ok(seen.aligned, site.name + ' old chart pin');
      assert.equal(seen.gl, 0);
      console.log(site.name, 'grounded and discovered');
    }
    assert.deepEqual(logs.filter(line => /^(error|exception):/.test(line)), []);
  });
} finally {
  await server.close();
}
