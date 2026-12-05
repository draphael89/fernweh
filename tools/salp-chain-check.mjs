// Seeded colonies stay anchored across streaming and leave space between sightings.
// The second test measures the transparent pass in the actual dolphin chase camera.
import assert from 'node:assert/strict';
import { salpColony, SalpChains } from '../src/render/salps.js';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

let populated = 0, sectors = 0;
for (const seed of [42, 2117, 5038]) {
  for (let z = -15; z <= 15; z++) for (let x = -15; x <= 15; x++) {
    const colony = salpColony(seed, x, z);
    sectors++;
    if (!colony) continue;
    populated++;
    assert.deepEqual(salpColony(seed, x, z), colony);
    assert.ok(colony.shape[3] >= 22 && colony.shape[3] <= 38);
    assert.ok(colony.origin[1] <= -52 && colony.origin[1] >= -320);
  }
}
assert.ok(populated / sectors > 0.19 && populated / sectors < 0.28);
const colony = salpColony(5038, 69, 16);
const water = new SalpChains(null, 5038, { heightAt: () => -800 });
const frame = { uCamPos: colony.origin.slice(0, 3) };
water.update(frame, []);
assert.deepEqual(water.visible, [colony]);
water.update({ uCamPos: [0, -10, 0] }, []);
assert.equal(water.visible.length, 0);
water.update(frame, []);
assert.deepEqual(water.visible, [colony]);
water.update(frame, [[1, 0, 0, -100]]);
assert.equal(water.visible.length, 0, 'a colony outside the frustum must cost no draw call');
water.land = { heightAt: () => colony.origin[1] - 12 };
water.update(frame, []);
assert.equal(water.visible.length, 0, 'shallow banks must reject even a seeded candidate');
console.log('Potential salp sectors', populated, 'of', sectors, 'before bathymetry');

async function measurePass() {
  const game = window.__fernweh;
  const { renderer, land, traveller, camera } = game.debug;
  const gl = renderer.gl;
  const { salpColony } = await import('/src/render/salps.js');
  const chain = salpColony(5038, 69, 16), [cx, cy, cz] = chain.origin;
  game.teleport({ x: cx, y: 45, z: cz });
  game.setTime(12.3);
  traveller.dive({ x: 15239.2353, y: -242.9542, z: 3608.7946, yaw: 1.36, pitch: 0, speed: 13, quiet: true });
  camera.mode = 'chase';
  camera.snap();
  for (let i = 0; i < 70; i++) traveller.aim(1 / 30);
  game.capture(2);

  const pass = renderer.undersea.salps, draw = pass.draw, render = renderer.render;
  const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
  const before = new Float32Array(width * height * 4), after = new Float32Array(before.length);
  const later = new Float32Array(before.length);
  const read = out => gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, out);
  const frameNumber = renderer.frameCount;
  pass.draw = function(frame, water) {
    read(before);
    draw.call(this, frame, water);
    read(after);
  };
  game.capture(1);
  // Only advance the animal's phase; compare through the exact same jitter sample.
  renderer.frameCount = frameNumber;
  pass.draw = function(frame, water) {
    draw.call(this, { ...frame, uTime: frame.uTime + 2.7 }, water);
    read(later);
  };
  game.capture(1);
  pass.draw = draw;
  let changedPixels = 0, movingPixels = 0, left = width, right = -1;
  for (let k = 0; k < before.length; k += 4) {
    let paint = 0, motion = 0;
    for (let c = 0; c < 3; c++) {
      paint = Math.max(paint, Math.abs(after[k+c] - before[k+c]));
      motion = Math.max(motion, Math.abs(later[k+c] - after[k+c]));
    }
    if (paint < 0.004) continue;
    changedPixels++;
    if (motion > 0.004) movingPixels++;
    const x = (k / 4) % width;
    left = Math.min(left, x);
    right = Math.max(right, x);
  }

  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const queries = { pass: [], withColony: [], withoutColony: [] };
  const medianGpuMs = {};
  if (ext) {
    const timed = (group, fn) => {
      const query = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      fn();
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      group.push(query);
    };
    pass.draw = function(frame, water) {
      timed(queries.pass, () => draw.call(this, frame, water));
    };
    game.capture(12);
    let trial = 0;
    const skip = () => {};
    renderer.render = function(view) {
      const phase = trial++ % 4;
      const active = phase === 0 || phase === 3; // alternate AB, BA pairs
      pass.draw = active ? draw : skip;
      timed(active ? queries.withColony : queries.withoutColony, () => render.call(this, view));
    };
    game.capture(24);
    renderer.render = render;
    pass.draw = draw;
    const last = queries.withColony.at(-1);
    for (let i = 0; i < 60 && !gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE); i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    for (const [name, group] of Object.entries(queries)) {
      if (!disjoint && gl.getQueryParameter(group.at(-1), gl.QUERY_RESULT_AVAILABLE)) {
        const ms = group.map(q => gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6).sort((a, b) => a - b);
        const middle = Math.floor(ms.length / 2);
        medianGpuMs[name] = +((ms[middle - 1] + ms[middle]) / 2).toFixed(3);
      }
      group.forEach(q => gl.deleteQuery(q));
    }
  }
  const zooids = 2 * chain.shape[3];
  return { zooids, triangles: pass.model.count / 3 * zooids, draws: pass.visible.length, changedPixels,
    movingPixels, span: right - left + 1, width, height, medianGpuMs,
    clearance: Math.round(cy - land.heightAt(cx, cz)), gl: gl.getError() };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 1100, height: 628 }, async ({ send, waitFor, evaluate, logs }) => {
    await send('Page.navigate', { url: server.url + '?seed=5038&mode=fly&paused=1&quality=1' });
    await waitFor('window.__fernweh?.ready', 'world');
    const r = await evaluate('(' + measurePass.toString() + ')()');
    assert.equal(r.draws, 1);
    assert.equal(r.zooids, 46);
    assert.equal(r.triangles, 92);
    assert.ok(r.changedPixels > 700 && r.span > r.width * 0.27, JSON.stringify(r));
    assert.ok(r.movingPixels > r.changedPixels * 0.25, JSON.stringify(r));
    assert.ok(r.clearance > 400);
    assert.equal(r.gl, 0);
    assert.deepEqual(logs.filter(l => /^(error|exception):/.test(l)), []);
    console.log('Real chase-camera pass', r);
  });
} finally {
  await server.close();
}
