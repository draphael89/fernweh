// Frame the actual eye vertices on the skinned dolphin. In the same light and
// pose disable only the aperture fields, then compare the iris against its
// painted twilight reference. The change reverses sign between day and night.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

async function measure() {
  const game = window.__fernweh,
    { renderer, traveller, camera } = game.debug;
  const { gl, width, height, dolphin } = renderer,
    { V } = await import('/src/core/math.js');
  game.capture(1);
  gl.bindVertexArray(dolphin.mesh.vao);
  function buffer(i, Type) {
    const buf = gl.getVertexAttrib(i, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const data = new Type(gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE) / Type.BYTES_PER_ELEMENT);
    gl.getBufferSubData(gl.ARRAY_BUFFER, 0, data);
    return { buf, data };
  }
  const pos = buffer(0, Float32Array).data,
    { buf, data } = buffer(3, Uint8Array);
  gl.bindVertexArray(null);
  let total = [0, 0, 0],
    count = 0;
  const fixed = data.slice();
  for (let i = 0; i < data.length / 4; i++) {
    if (data[4 * i] !== 1) continue;
    fixed[4 * i + 3] = 0;
    if (pos[3 * i] < 0 || data[4 * i + 3] < 150) continue;
    total = V.add(total, Array.from(pos.subarray(3 * i, 3 * i + 3)));
    count++;
  }
  const head = dolphin.matrices,
    p = V.scale(total, 1 / count);
  const center = V.add(
    traveller.pose(1).pos,
    [0, 1, 2].map((i) => head[i] * p[0] + head[i + 4] * p[1] + head[i + 8] * p[2] + head[i + 12]),
  );
  const side = V.norm([0, 1, 2].map((i) => head[i] + 0.13 * head[i + 4] - 0.11 * head[i + 8]));
  const forward = V.scale(side, -1),
    right = V.norm(V.cross(forward, [0, 1, 0])),
    up = V.cross(right, forward);
  const normalCamera = camera.sample;
  camera.sample = () => ({ ...normalCamera(1), pos: V.mad(center, side, 0.68), forward, right, up, fov: 0.29 });
  function paint(bytes) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, bytes);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    renderer.frameCount = 39;
    renderer.resetHistory();
    game.capture(1);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.post.opaque.target.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    const pixels = new Float32Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return pixels;
  }
  try {
    const result = [];
    for (const hour of [13, 23]) {
      game.setTime(hour);
      const reactive = paint(data),
        neutral = paint(fixed);
      let bright = 0,
        dark = 0;
      for (let j = 0; j < reactive.length; j += 4) {
        const change = reactive[j] - neutral[j];
        if (change > 0.008) bright++;
        if (change < -0.008) dark++;
      }
      result.push({ hour, bright, dark });
    }
    return { result, count, error: gl.getError() };
  } finally {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    camera.sample = normalCamera;
  }
}
const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?mode=title&quality=1&paused=1&time=13' });
    await waitFor('window.__fernweh?.ready', 'title');
    await evaluate("document.getElementById('sea').click(); __fernweh.step(24); true");
    const { result, count, error } = await evaluate('(' + measure.toString() + ')()');
    console.log('Iris field samples', count, 'WebGL light responses', result);
    assert.ok(count > 1000 && result[0].bright > 100 && result[1].dark > 100);
    assert.ok(result[0].bright > 4 * result[0].dark && result[1].dark > 4 * result[1].bright);
    assert.equal(error, 0);
    assert.deepEqual(
      logs.filter((line) => /^(exception|error):/.test(line)),
      [],
    );
  });
} finally {
  await server.close();
}
