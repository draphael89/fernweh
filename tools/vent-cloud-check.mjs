// The vault exit has a visible source in the distance. Check the column with and
// without its real scene depth and the dolphin with and without local vent light.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

async function checkVentLight() {
  const game = window.__fernweh;
  const { renderer, camera, traveller } = game.debug;
  const { gl, post, undersea, dolphin, width, height } = renderer;
  const clouds = undersea.ventClouds;
  const cloudDraw = clouds.draw, dolphinDraw = dolphin.draw;
  const { texture, target, destroyTarget } = await import('/src/gl/gl.js');
  const stop = texture(gl, { w: width, h: height, format: 'r32f', filter: 'nearest' });
  const blocker = target(gl, [stop]);
  const count = width * height;
  function pose(x, y, z, yaw, pitch = 0) {
    game.teleport({ x, y: 28, z });
    traveller.dive({ x, y, z, yaw, pitch, speed: 12, quiet: true });
    camera.snap();
    for (let i = 0; i < 60; i++) traveller.aim(1 / 30);
  }
  function picture(slot, withDepth = false) {
    renderer.frameCount = 39;
    renderer.resetHistory();
    game.capture(1);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, slot.target.fb);
    const rgb = new Float32Array(count * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, rgb);
    let depth;
    if (withDepth) {
      depth = new Float32Array(count);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.readPixels(0, 0, width, height, gl.RED, gl.FLOAT, depth);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return { rgb, depth };
  }
  function changed(a, b) {
    let pixels = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2]) > .010) pixels++;
    }
    return pixels;
  }
  try {
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, blocker.fb);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    pose(-55.4, -113.8, -132.6, .05);
    clouds.draw = () => {};
    const blank = picture(post.scene);
    clouds.draw = cloudDraw;
    const lit = picture(post.scene);
    clouds.draw = function(frame, planes, world) {
      cloudDraw.call(this, frame, planes, { ...world, dist: stop });
    };
    const occluded = picture(post.scene);
    clouds.draw = cloudDraw;
    pose(-35, -400, -207, .24);
    const near = picture(post.opaque, true);
    dolphin.draw = function(frame, view, lights) {
      dolphinDraw.call(this, frame, view, { ...lights, uVent: [0, 0, 0, 0] });
    };
    const dark = picture(post.opaque);
    let visible = 0, amber = 0;
    for (let j = 0; j < count; j++) {
      if (near.depth[j] >= 0 || near.depth[j] < -20) continue;
      visible++;
      const i = j * 4, red = near.rgb[i] - dark.rgb[i], blue = near.rgb[i+2] - dark.rgb[i+2];
      if (red > .012 && red > blue * 2) amber++;
    }
    return { plume: changed(blank.rgb, lit.rgb), leaked: changed(blank.rgb, occluded.rgb), visible, amber, error: gl.getError() };
  } finally {
    clouds.draw = cloudDraw;
    dolphin.draw = dolphinDraw;
    destroyTarget(gl, blocker);
    gl.deleteTexture(stop.tex);
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 800, height: 450 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?mode=title&seed=42&quality=1&paused=1' });
    await waitFor('window.__fernweh?.ready', 'title');
    await evaluate("document.querySelector('#sea').click(); __fernweh.setTime(14); __fernweh.step(1); true");
    const r = await evaluate('(' + checkVentLight.toString() + ')()');
    assert.ok(r.plume > 3000, JSON.stringify(r));
    assert.equal(r.leaked, 0, JSON.stringify(r));
    assert.ok(r.visible > 600 && r.amber > .15 * r.visible, JSON.stringify(r));
    assert.equal(r.error, 0);
    assert.deepEqual(logs.filter(l => /^(error|exception):/.test(l)), []);
    console.log('Mineral plume and reflected vent light', r);
  });
} finally {
  await server.close();
}
