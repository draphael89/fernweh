// Regional silhouettes and clearings on the same production planting path used by flight and riding.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';
import { FLOATS, SPECIES } from '../src/render/plant-meshes.js';

const server = await startServer({ quiet: true, root: process.argv[2] });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, waitFor, evaluate, logs }) => {
    await send('Page.navigate', { url: server.url + '?seed=42&mode=fly&quality=1&paused=1' });
    await waitFor('window.__fernweh?.ready', 'world');
    const places = await evaluate(`(() => {
      const game = __fernweh, { plants, land } = game.debug;
      const census = (x, z) => {
        game.teleport({ x, z, y: 250, yaw: 0 });
        game.capture(3);
        const counts = Array(${SPECIES.length}).fill(0);
        let empty = 0, dense = 0, plantedTiles = 0, upright = 0, leeward = 0, veteran;
        for (const tile of plants.rings[0].cache.values()) {
          if (!tile.data || Math.hypot(tile.x + tile.size / 2 - x, tile.z + tile.size / 2 - z) > 315) continue;
          // Exclude open water when measuring gaps between the stands.
          if (land.heightAt(tile.x + tile.size / 2, tile.z + tile.size / 2) < 4) continue;
          let canopy = 0;
          for (const [species, records] of tile.data.entries()) {
            if (!records || species === 3 || species === 4) continue;
            for (let i = 0; i < records.length; i += 12) {
              if (records[i+3] <= 0) continue;
              counts[species]++;
              canopy++;
              if (species === 0) { if (records[i+8] < 0) leeward++; else upright++; }
              if (species === 5) veteran = [records[i], records[i+2]];
            }
          }
          if (canopy <= 4) empty++;
          if (canopy >= 20) dense++;
          plantedTiles++;
        }
        let fell;
        if (veteran) {
          const trunk = () => plants.trunksNear(...veteran, 0.2).some(t => t.x === veteran[0] && t.z === veteran[1] && t.what === 'tree');
          const before = trunk();
          plants.fell(...veteran);
          fell = before && !trunk();
        }
        return { counts, upright, leeward, plantedTiles, empty, dense, fell };
      };
      return { coast: census(-29, 5862), blossom: census(16800, -800), steppe: census(-8800, -13600),
        gl: game.debug.renderer.gl.getError() };
    })()`);
    console.log(JSON.stringify(places, null, 2));
    const { coast, blossom, steppe } = places;
    for (const { counts } of [coast, blossom, steppe]) {
      assert.ok(counts.length === SPECIES.length && counts.every(Number.isInteger), 'each species has a valid count');
    }
    assert.ok(coast.upright > 0 && coast.leeward > 0 && coast.counts[5] > 0, 'exposed and sheltered pine silhouettes');
    assert.equal(coast.fell, true, 'a veteran trunk blocks the rider and can fall');
    assert.ok(coast.counts[7] > 0 && coast.counts[8] > 0, 'the coast has both oak and birch stands');
    assert.ok(blossom.counts[6] > 20 && blossom.counts[6] > coast.counts[6], 'flowering stands have their own crowns');
    assert.ok(steppe.counts[1] > 20 && steppe.counts[6] === 0, 'dry broadleaf country retains autumn canopies');
    for (const [name, place] of [['blossom', blossom], ['steppe', steppe]]) {
      assert.ok(place.empty > 1 && place.dense > 1, name + ' has both stands and open rideable ground');
    }
    for (const species of [5, 6, 7, 8]) {
      const levels = SPECIES[species];
      const triangles = detail => levels[detail]().length / (3 * FLOATS);
      assert.ok(triangles('far') <= 60 && triangles('mid') < triangles('close') && triangles('close') < triangles('near'), 'regional silhouette LODs');
    }
    assert.deepEqual(logs.filter(line => /^(exception|error):/.test(line)), []);
    assert.equal(places.gl, 0);
    console.log('Passed the coastal, blossom and steppe planting, silhouette and collision checks.');
  });
} finally {
  await server.close();
}
