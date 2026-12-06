// Measure the mantle from the player's chase camera using the opaque pass's signed distance.
// Run with node tools/wizard-performance-check.mjs.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

function comparePoses() {
  const game = window.__fernweh;
  game.setTime(15);
  game.walk({ x: 3500, z: 1500, heading: 0.4 });
  game.hunt.w.become('person');
  Object.assign(game.hunt.rules, { plain: 'person', wearing: null, shift: null, raw: null });
  game.tick(120);
  const renderer = game.debug.renderer;
  const wizard = renderer.solids.find(s => s.wanderer).wanderer;
  const { gl, post } = renderer;
  const notes = [];
  const sound = game.debug.audio.event.bind(game.debug.audio);
  game.debug.audio.event = (name, data) => {
    if (name === 'song') notes.push(data.on);
    return sound(name, data);
  };

  function silhouette(skinOnly = false) {
    // The loose silk is a separate draw and can sail sideways long after the
    // shoulder folds. Read the skinned costume alone when measuring the mantle.
    const draw = wizard.draw;
    if (skinOnly) wizard.draw = function(...args) {
      const vertices = this.count;
      this.count = 0;
      try { return draw.apply(this,args); } finally { this.count = vertices; }
    };
    try { game.capture(5); } finally { wizard.draw = draw; }
    const previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, post.opaque.target.fb);
    const attachment = gl.getParameter(gl.READ_BUFFER);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    const distances = new Float32Array(post.width * post.height);
    gl.readPixels(0, 0, post.width, post.height, gl.RED, gl.FLOAT, distances);
    gl.readBuffer(attachment);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
    let left = post.width, right = -1, bottom = post.height, top = -1;
    for (let i = 0; i < distances.length; i++) {
      // The traveller writes negative distance. Discard distant actors and the landscape.
      if (distances[i] >= 0 || distances[i] <= -32) continue;
      const x = i % post.width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      const y = Math.floor(i / post.width);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
    // The loose pennants can keep sailing after the casting shoulder has folded.
    let upperLeft = post.width, upperRight = -1;
    for (let y = Math.floor((top + bottom) / 2); y <= top; y++) {
      for (let x = left; x <= right; x++) {
        const d = distances[y * post.width + x];
        if (d < 0 && d > -32) {
          upperLeft = Math.min(upperLeft, x);
          upperRight = Math.max(upperRight, x);
        }
      }
    }
    return { width: right - left + 1, upperWidth: upperRight - upperLeft + 1, frame: wizard.clipFrame };
  }

  const folded = silhouette();
  folded.upperWidth = silhouette(true).upperWidth;
  game.input.hold('sing');
  for (let i = 0; i < 112; i++) game.frame();
  const open = silhouette();
  open.upperWidth = silhouette(true).upperWidth;
  game.input.releaseAll();
  for (let i = 0; i < 124; i++) game.frame();
  const settled = silhouette();
  settled.upperWidth = silhouette(true).upperWidth;
  const clip = wizard.hero.header.performance;
  return { folded, open, settled, frames: clip.frames, body: Object.keys(clip.body), notes, error: gl.getError() };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 640 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?mode=fly&hunt&paused=1&quality=1&calm=1&seed=42' });
    await waitFor('window.__fernweh?.ready', 'boot', 240000);
    const result = await evaluate(`(${comparePoses.toString()})()`);
    const { folded, open, settled, frames, body, notes, error } = result;
    assert.deepEqual(body.sort(), ['chest', 'fore.L', 'fore.R', 'head', 'upper.L', 'upper.R']);
    assert.equal(folded.frame, 0);
    assert.equal(open.frame, frames - 1);
    assert.equal(settled.frame, 0);
    assert.deepEqual(notes, [true, false]);
    assert.ok(Math.min(folded.width, settled.width) > 0, 'wizard must be visible at both ends');
    assert.ok(open.width >= folded.width * 1.25, JSON.stringify(result));
    assert.ok(open.upperWidth >= Math.max(folded.upperWidth, settled.upperWidth) * 1.25, JSON.stringify(result));
    assert.equal(error, 0);
    assert.deepEqual(logs.filter(line => /^(error|exception)/.test(line)), []);
    console.log(`Chase silhouette in pixels: folded ${folded.width}, cast ${open.width}, settled ${settled.width}.`);
  });
} finally {
  await server.close();
}
