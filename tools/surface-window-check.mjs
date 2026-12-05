// Look up with the normal chase camera. Compare the sky transmitted through the
// moving water with a diagnostic magenta sky to find exactly where it is visible.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

async function lookThrough({ x, z, yaw, polar, ascent }) {
  const f = window.__fernweh, { renderer, camera, traveller, land, clock } = f.debug;
  if (ascent) {
    document.getElementById('sea').click();
    f.step(455);
    f.input.hold('dive');
    f.step(100);
    f.input.hold('down');
    f.step(1820);
    f.input.releaseAll();
    f.input.hold('sing');
    f.step(25);
    f.input.releaseAll();
    f.input.hold('transform');
    f.step(140);
    f.input.releaseAll();
  } else {
    f.teleport({ x, z, y: 32, yaw });
    f.setTime(14);
    traveller.dive({ x, z, y: -8, yaw, pitch: 0, speed: 11, quiet: true });
    camera.mode = 'chase';
    camera.snap();
    f.input.hold('crouch');
    f.input.hold('up');
    f.tick(124);
    f.input.release('up');
    f.tick(24);
  }
  f.capture(2);
  const { post, gl, undersea } = renderer;
  const { texture } = await import('/src/gl/gl.js');
  const original = undersea.surfaceSky;
  const pink = texture(gl, { w: 1, h: 1, data: new Uint8Array([255, 0, 255, 255]) });
  const { width: w, height: h } = renderer;

  function look(sky) {
    undersea.surfaceSky = sky;
    renderer.frameCount = 39;
    renderer.resetHistory();
    f.capture(1);
    const readFb = (undersea.groups.jelly.n > 0 || undersea.salps.visible.length > 0 || !undersea.directTarget)
      ? post.world.target.fb
      : undersea.directTarget.fb;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFb);
    const color = new Float32Array(w * h * 4), depth = new Float32Array(w * h);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, color);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, w, h, gl.RED, gl.FLOAT, depth);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return { color, depth };
  }

  function skyStats() {
    const size = original.w;
    const pixels = new Float32Array(size * size * 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, undersea.skyTarget.fb);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, pixels);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
    const moon = clock.state().moon;
    const norm = moon.reduce((a, k) => a + Math.abs(k), 0);
    const px = Math.floor((0.5 + 0.5 * (moon[0] + moon[2]) / norm) * size);
    const py = Math.floor((0.5 + 0.5 * (moon[2] - moon[0]) / norm) * size);
    let moonPeak = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const at = 4 * ((py + j) * size + px + i);
      moonPeak = Math.max(moonPeak, pixels[at] + pixels[at + 1] + pixels[at + 2]);
    }
    return { mean: sum / (size * size), moonPeak };
  }

  const native = look(original), diagnostic = look(pink);
  undersea.surfaceSky = original;
  if (ascent) {
    const eye = camera.sample(1), tan = Math.tan(eye.fov * 0.5);
    const shade = undersea.water.use.bind(undersea.water);
    undersea.water.use = (...sets) => shade(...sets, { uSunDir: [0, -1, 0] });
    const withoutSun = look(original);
    undersea.water.use = shade;
    let skyPixels = 0, skyDifference = 0, daylight = 0;
    for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) {
      const i = y * w + x, dist = native.depth[i];
      const u = (2 * (x + 0.5) / w - 1) * tan * w / h;
      const v = (2 * (y + 0.5) / h - 1) * tan;
      const rayY = (eye.forward[1] + u * eye.right[1] + v * eye.up[1]) / Math.hypot(1, u, v);
      if (dist < 0 || Math.abs(eye.pos[1] + rayY * dist) > 1.4) continue;
      skyPixels++;
      for (let c = 0; c < 3; c++) {
        skyDifference = Math.max(skyDifference, Math.abs(native.color[4 * i + c] - diagnostic.color[4 * i + c]));
      }
      daylight += native.color[4 * i + 2] - withoutSun.color[4 * i + 2];
    }
    const depth = f.info().depth;
    for (let n = 0; n < 2800 && traveller.body().y < -12; n++) f.tick(1);
    const shallows = look(original), shallowPink = look(pink);
    undersea.surfaceSky = original;
    gl.deleteTexture(pink.tex);
    let clear = 0;
    for (let i = 0; i < shallows.depth.length; i += 9) {
      if (Math.abs(shallows.color[4 * i] - shallowPink.color[4 * i]) > 0.1) clear++;
    }
    f.step(160);
    return { depth, pitch: eye.forward[1], skyPixels, skyDifference, daylight: daylight / skyPixels,
      clear, form: traveller.form, error: gl.getError() };
  }
  gl.deleteTexture(pink.tex);
  let hero = 0, leaked = 0, clear = 0, ice = 0, covered = 0;
  const eye = camera.sample(1), tan = Math.tan(eye.fov * 0.5);
  for (let y = 2; y < h - 2; y += 3) for (let x = 2; x < w - 2; x += 3) {
    const i = y * w + x;
    const delta = Math.abs(native.color[4 * i] - diagnostic.color[4 * i]);
    const dist = native.depth[i];
    if (dist < 0) {
      hero++;
      if (delta > 0.001) leaked++;
      continue;
    }
    if (delta > 0.10) clear++;
    if (!polar) continue;
    const u = (2 * (x + 0.5) / w - 1) * tan * w / h;
    const v = (2 * (y + 0.5) / h - 1) * tan;
    const norm = Math.hypot(1, u, v);
    const hit = eye.pos.map((p, k) => p + dist * (eye.forward[k] + u * eye.right[k] + v * eye.up[k]) / norm);
    if (hit[1] < -0.7 && hit[1] > -3 && land.iceDraftAt(hit[0], hit[2]) > 0.9) {
      ice++;
      if (delta < 0.001) covered++;
    }
  }
  const day = skyStats();
  f.setTime(0.5);
  f.capture(2);
  const night = skyStats();
  return { hero, leaked, clear, ice, covered, day, night, pitch: eye.forward[1], error: gl.getError() };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 720, height: 405 }, async ({ send, evaluate, waitFor, logs }) => {
    for (const scene of [
      { seed: 5038, x: 15430, z: 3630, yaw: 1.78 },
      { seed: 217, x: 7200.916, z: 7468.351, yaw: Math.PI, polar: true },
      { seed: 42, ascent: true },
    ]) {
      const mode = scene.ascent ? 'title' : 'fly';
      await send('Page.navigate', { url: server.url + '?seed=' + scene.seed + '&mode=' + mode + '&paused=1&quality=1' });
      await waitFor('window.__fernweh?.ready && __fernweh.debug.land.seed === ' + scene.seed, 'shore');
      const result = await evaluate('(' + lookThrough.toString() + ')(' + JSON.stringify(scene) + ')');
      console.log(scene.seed, result);
      assert.ok(result.pitch > 0.50 && result.clear > 150);
      assert.equal(result.error, 0);
      if (scene.ascent) {
        assert.ok(result.depth > 350 && result.depth < 390 && result.skyPixels > 1000);
        assert.equal(result.skyDifference, 0, 'the surface image and fine wave edges vanish through deep water');
        assert.ok(result.daylight > 0.001, 'scattered daylight still reveals the way up');
        assert.equal(result.form, 'bird');
        continue;
      }
      assert.ok(result.hero > 100 && result.leaked === 0);
      assert.ok(result.day.mean > result.night.mean * 3);
      if (scene.polar) assert.ok(result.ice > 200 && result.covered > result.ice * 0.9);
      else assert.ok(result.night.moonPeak > result.night.mean * 4);
    }
    assert.deepEqual(logs.filter(line => /^(error|exception):/.test(line)), []);
  });
} finally {
  await server.close();
}
