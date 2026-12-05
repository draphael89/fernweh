// Isolate the two Blender wet-film fields at the same paused pose in the actual game shader.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function measureFilm() {
  const game = window.__fernweh;
  const { renderer } = game.debug;
  const { gl, width, height } = renderer;
  gl.bindVertexArray(renderer.dolphin.mesh.vao);
  const buffer = gl.getVertexAttrib(3, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const original = new Uint8Array(gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE));
  gl.getBufferSubData(gl.ARRAY_BUFFER, 0, original);
  const n = width * height;
  const field = new Float32Array(n);
  function render(data) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    renderer.frameCount = 39;
    renderer.resetHistory();
    game.capture(1);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.post.opaque.target.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, width, height, gl.RED, gl.FLOAT, field);
    const rgb = new Float32Array(n * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, rgb);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return rgb;
  }

  try {
    const reference = render(original);
    const changed = [];
    // Change only coverage, then only roughness. Both tests keep the mapped shader active.
    for (const [channel, value] of [[2, 0], [3, 190]]) {
      const data = original.slice();
      for (let j = channel; j < data.length; j += 4) data[j] = value;
      const rgb = render(data);
      let count = 0;
      for (let j = 0; j < n; j++) {
        if (field[j] >= 0 || field[j] < -20) continue;
        const k = j * 4;
        const red = Math.abs(reference[k] - rgb[k]);
        const green = Math.abs(reference[k + 1] - rgb[k + 1]);
        const blue = Math.abs(reference[k + 2] - rgb[k + 2]);
        if (Math.max(red, green, blue) > .004) count++;
      }
      changed.push(count);
    }
    return { changed, error: gl.getError() };
  } finally {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, original);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?seed=42&mode=title&paused=1&quality=1&time=14' });
    await waitFor('window.__fernweh?.ready', 'title');
    await evaluate("document.getElementById('sea').click(); __fernweh.step(140); true");
    async function checkFilm(label) {
      const { changed, error } = await evaluate('(' + measureFilm.toString() + ')()');
      assert.equal(error, 0);
      for (const count of changed) assert.ok(count > 50, label + ' film input did not affect the dolphin: ' + changed);
      console.log(label + ' wet-film coverage and roughness changed ' + changed.join(' and ') + ' dolphin pixels in the chase view.');
    }
    await checkFilm('Reef');
    const inAir = await evaluate(`(() => {
      const game=__fernweh, { traveller, camera }=game.debug;
      game.input.tap('transform',1);
      for (let i=0; i<600 && traveller.body().y<5; i++) game.tick(1);
      return traveller.form==='dolphin' && traveller.body().y>=5 && camera.sample(1).pos[1]>0;
    })()`);
    assert.ok(inAir, 'sample the airborne dolphin from the air side of the interface');
    await checkFilm('Breach');
    assert.deepEqual(logs.filter(line => /^(error|exception):/.test(line)), []);
  });
} finally {
  await server.close();
}
