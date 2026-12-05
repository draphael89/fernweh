// Sample the real water composite during level travel. Keep its signed distances
// and native linear light so a moving animal or post-process cannot fake a layer.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function crossWater({ x, z, y, yaw }) {
  const game = window.__fernweh;
  const { camera, renderer, traveller } = game.debug;
  const { gl, post } = renderer;
  game.teleport({ x, y: 40, z });
  game.setTime(13.5);
  traveller.dive({ x, y, z, yaw, pitch: 0, speed: 13, quiet: true });
  camera.mode = 'chase';
  camera.snap();
  for (let i = 0; i < 60; i++) traveller.aim(1 / 30);
  game.capture(2);

  const { undersea } = renderer;
  const original = undersea.water.use.bind(undersea.water);
  function read(native) {
    undersea.water.use = (...sets) => native ? original(...sets) : original(...sets, { uDeepSuspension: 0 });
    renderer.resetHistory();
    renderer.frameCount = 32;
    game.capture(2);
    const { width, height } = renderer;
    const color = new Float32Array(width * height * 4);
    const depth = new Float32Array(width * height);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, post.world.target.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, color);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, width, height, gl.RED, gl.FLOAT, depth);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return { color, depth };
  }

  function measure() {
    const before = read(false), after = read(true);
    const distant = [], channels = [0, 0, 0];
    let heroPixels = 0, closeDelta = 0;
    for (let i = 0; i < after.depth.length; i++) {
      const dist = after.depth[i];
      const delta = channels.map((_, c) => after.color[i * 4 + c] - before.color[i * 4 + c]);
      const amplitude = Math.max(...delta.map(Math.abs));
      if (Math.abs(dist) < 15) {
        if (dist < 0) heroPixels++;
        closeDelta = Math.max(closeDelta, amplitude);
      }
      if (dist > 45) {
        distant.push(amplitude);
        for (let c = 0; c < 3; c++) channels[c] += delta[c];
      }
    }
    distant.sort((a, b) => a - b);
    return {
      quiet: distant[Math.floor(distant.length * 0.1)],
      bright: distant[Math.floor(distant.length * 0.95)],
      channels: channels.map(c => c / distant.length),
      closeDelta, heroPixels,
    };
  }
  const entering = measure();
  game.tick(360);
  const crossing = measure();
  undersea.water.use = original;
  const body = traveller.body();
  return { entering, crossing, travel: Math.hypot(body.x - x, body.z - z), gl: gl.getError() };
}

const scenes = [
  { name: 'open basin', seed: 5038, x: 15430, z: 3630, y: -230, yaw: 1.78 },
  { name: 'ochre canyon', seed: 386, x: -14397, z: -7084, y: -363, yaw: 5.6941 },
  { name: 'silt canyon', seed: 2405, x: -10278, z: -7055, y: -395, yaw: 3.33794 },
  { name: 'home reef', seed: 42, x: 0, z: 18, y: -12, yaw: 0 },
];
const server = await startServer({ quiet: true });
try {
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    for (const scene of scenes) {
      await send('Page.navigate', { url: server.url + '?seed=' + scene.seed + '&mode=fly&paused=1&quality=1' });
      await waitFor('window.__fernweh?.ready && __fernweh.debug.land.seed === ' + scene.seed, scene.name);
      const result = await evaluate('(' + crossWater.toString() + ')(' + JSON.stringify(scene) + ')');
      console.log(scene.name, result);
      assert.equal(result.gl, 0);
      assert.ok(result.travel > 20);
      for (const reading of [result.entering, result.crossing]) {
        assert.ok(reading.heroPixels > 100);
        assert.equal(reading.closeDelta, 0);
        if (scene.name === 'home reef') {
          assert.equal(reading.bright, 0);
        } else {
          assert.ok(reading.bright > 0.002);
          assert.ok(reading.bright > reading.quiet * 2);
        }
      }
      if (scene.name === 'ochre canyon') assert.ok(result.entering.channels[0] > result.entering.channels[1]);
      if (scene.name === 'silt canyon') assert.ok(result.entering.channels[1] > result.entering.channels[0]);
    }
    assert.deepEqual(logs.filter(line => /^(error|exception):/.test(line)), []);
  });
} finally {
  await server.close();
}
