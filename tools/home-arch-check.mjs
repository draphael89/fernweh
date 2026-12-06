// The current departure and its sightline, independent of the historical start in journey.mjs.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor }) => {
    await send('Page.navigate', { url: server.url + '?seed=42&paused=1&quality=1' });
    await waitFor('window.__fernweh?.ready', 'seed 42 title', 150000);
    const contactAtTitle = await evaluate(`(() => {
      const world = __fernweh.debug.wonders, arch = world.list.find(w => w.id === 'home-arch');
      const p = [arch.pos[0] - 147*Math.cos(arch.yaw), arch.pos[1] + 35, arch.pos[2] + 147*Math.sin(arch.yaw)];
      return world.obstacles(p).some(o => Math.hypot(p[0]-o.c[0], p[1]-o.c[1], p[2]-o.c[2]) < o.r);
    })()`);
    assert.ok(contactAtTitle, 'the pier already obstructs flight before the first playable tick');
    await evaluate("document.getElementById('begin').click()");
    await waitFor("__fernweh.info().mode === 'fly'", 'Take wing');
    const result = await evaluate(`(async () => {
      const F = __fernweh, D = F.debug, w = D.wonders.list.find(w => w.id === 'home-arch');
      const { GROVE_STONE, groveSightline, gapMiss } = await import('/src/shaders/grove.js');
      const sight = groveSightline(w.pos);
      const [sx, sz] = GROVE_STONE;
      const blockedView = D.plants.grove.trees.filter(tree => gapMiss(tree.x, tree.z, sight) < 0);
      const bearing = D.wonders.departure.bearing;
      F.teleport({ x: w.pos[0] - Math.sin(bearing) * 140, y: 70, z: w.pos[2] + Math.cos(bearing) * 140,
        yaw: bearing, pitch: 0, speed: 60 });
      F.tick(1);
      const cos = Math.cos(w.yaw), sin = Math.sin(w.yaw);
      const blocks = (x, y, z) => {
        const p = [w.pos[0] + x*cos + z*sin, w.pos[1] + y, w.pos[2] - x*sin + z*cos];
        return D.wonders.obstacles(p).some(o => Math.hypot(p[0]-o.c[0], (p[1]-o.c[1])*o.r/o.ry, p[2]-o.c[2]) < o.r);
      };
      const solid = [[-147,35,0],[117,35,0],[-200,15,0],[0,144,0]].map(p => blocks(...p));
      const clear = [[-40,35],[0,68],[40,76]].map(([x, y]) =>
        [-65,-40,-20,0,20,40,65].every(z => !blocks(x, y, z)));
      F.tick(570);
      const p = D.flight.state.pos, dx = p[0]-w.pos[0], dz = p[2]-w.pos[2];
      return { model: Boolean(w.solidTiles), solid, clear, groundSight: D.renderer.ground.groveGap,
        plantSight: D.plants.groveGap, sight, blockedTrees: blockedView.length,
        sourceRange: Math.hypot(w.pos[0]-sx,w.pos[2]-sz),
        metresBeyond: dx*Math.sin(bearing)-dz*Math.cos(bearing), form: F.info().form };
    })()`);
    assert.ok(result.model, 'the authored model and its fitted collision loaded');
    assert.deepEqual(result.solid, [true, true, true, true], 'both piers, the outer buttress and the vault obstruct flight');
    assert.deepEqual(result.clear, [true, true, true], 'the opening remains passable across its centre');
    assert.equal(result.form, 'bird');
    assert.ok(result.metresBeyond > 90, 'the bird flies through the aperture');
    assert.deepEqual(result.groundSight, result.sight);
    assert.deepEqual(result.plantSight, result.sight);
    assert.equal(result.blockedTrees, 0, 'the authored canopy respects the sightline');
    assert.ok(result.sourceRange > 0);
    console.log('Home arch: pierced vault, clear flight, fitted buttresses and a clear grove sightline.');
  });
} finally {
  await server.close();
}
