// A continental basin should have room to cross former ridge tops. The survey,
// living habitat and rendered floor must all describe the same water column.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

async function checkBasin() {
  const game = window.__fernweh;
  const { land, renderer, camera, traveller, living } = game.debug;
  const x = 15430, z = 3630, y = -230, yaw = 1.78;
  game.teleport({ x, y: 35, z });
  traveller.dive({ x, y, z, yaw, pitch: 0, quiet: true, speed: 13 });
  camera.mode = 'chase';
  camera.snap();
  for (let i = 0; i < 60; i++) traveller.aim(1 / 30);
  game.capture(3);

  const floor = land.heightAt(x, z);
  const habitat = living.habitat.height(x, z);
  const survey = land.surveySeabed(x, z, yaw);
  const col = Math.round((x - survey.left) / survey.step);
  const row = Math.round((z - survey.top) / survey.step);
  const chart = survey.elevations[row * survey.size + col];
  const along = Array.from({ length: 65 }, (_, i) => [x + 12 * i * Math.sin(yaw), z - 12 * i * Math.cos(yaw)]);
  const crest = Math.max(...land.query(along, 2).map(s => s.h));

  // Sound the bottom directly below the player through the opaque attachment.
  // Remove moving animals from the sample so a passing shoal cannot obscure it.
  const sea = renderer.undersea;
  const draw = sea.draw, sample = camera.sample, hero = renderer.dolphin.draw, solids = renderer.solids;
  sea.draw = function(frame) {
    this.floorPaint.use(frame, this.ventUniforms);
    this.floor.draw();
  };
  renderer.dolphin.draw = () => {};
  renderer.solids = [];
  camera.sample = () => ({
    pos: [x, y, z],
    forward: [0, -1, 0],
    right: [1, 0, 0],
    up: [0, 0, -1],
    fov: 0.65,
    mode: 'chase',
  });
  game.capture(2);
  const gl = renderer.gl, pixel = new Float32Array(1);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.post.opaque.target.fb);
  gl.readBuffer(gl.COLOR_ATTACHMENT1);
  gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RED, gl.FLOAT, pixel);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  sea.draw = draw;
  renderer.dolphin.draw = hero;
  renderer.solids = solids;
  camera.sample = sample;

  game.input.hold('dive');
  // Scale ticks for the 36 m/s dolphin burst speed so the test crosses the same >740 m basin distance.
  game.step(2700);
  game.input.releaseAll();
  const body = traveller.body();
  return {
    floor, habitat, chart, sounding: -survey.profile[0], rendered: y - pixel[0], crest,
    crossed: (body.x - x) * Math.sin(yaw) - (body.z - z) * Math.cos(yaw),
    depth: -body.y, form: traveller.form, gl: gl.getError(),
  };
}

function checkShelfBreak() {
  const { land } = window.__fernweh.debug;
  const x = -15924, z = 9536;
  function depths(yaw) {
    const line = Array.from({ length: 11 }, (_, i) => [x + 48 * i * Math.sin(yaw), z - 48 * i * Math.cos(yaw)]);
    return land.query(line, 2).map(s => Math.round(-s.h));
  }
  return { bank: depths(2.16), channel: depths(3.74) };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 800, height: 450 }, async ({ send, waitFor, evaluate, logs }) => {
    await send('Page.navigate', { url: server.url + '?seed=5038&mode=fly&paused=1&quality=1' });
    await waitFor('window.__fernweh?.ready', 'game');
    const result = await evaluate('(' + checkBasin.toString() + ')()');
    assert.ok(result.floor < -740 && result.crest < -360, JSON.stringify(result));
    for (const source of ['habitat', 'chart', 'sounding', 'rendered'])
      assert.ok(Math.abs(result[source] - result.floor) < 15, JSON.stringify(result));
    assert.ok(result.crossed > 740 && Math.abs(result.depth - 230) < 2, JSON.stringify(result));
    assert.equal(result.form, 'dolphin');
    assert.equal(result.gl, 0);
    console.log('Offshore basin', result);
    await send('Page.navigate', { url: server.url + '?seed=2117&mode=fly&paused=1&quality=1' });
    await waitFor('window.__fernweh?.ready && __fernweh.debug.land.seed === 2117', 'second coast');
    const rim = await evaluate('(' + checkShelfBreak.toString() + ')()');
    assert.ok(rim.bank[0] > 320 && Math.min(...rim.bank) < 45, JSON.stringify(rim));
    assert.ok(Math.min(...rim.channel) > 190, JSON.stringify(rim));
    console.log('A second basin opens beside a shallow shelf', rim);
    assert.deepEqual(logs.filter(line => /^(error|exception):/.test(line)), []);
  });
} finally {
  await server.close();
}
