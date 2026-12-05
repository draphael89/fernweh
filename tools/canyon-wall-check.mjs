// Compare the opaque depth attachment to the physical floor from recorded chase
// camera poses. A log-depth triangle straddling the eye used to open a window
// through both of the offshore walls, even several metres in front of the camera.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

const routes = [
  {
    seed: 386,
    body: [-14397.09, -565.79, -7083.67],
    eye: [-14399.452, -568.65, -7083.786],
    aim: [0.451262, 0.877512, 0.162285],
  },
  {
    seed: 2405,
    body: [-10278.15, -583.1, -7054.77],
    eye: [-10280.949, -585.605, -7055.406],
    aim: [0.557495, 0.775975, 0.295063],
  },
  {
    seed: 2405,
    body: [-10857.28, -19.32, -7754.19],
    eye: [-10864.951, -14.169, -7757.924],
    aim: [0.737664, -0.480127, 0.474688],
  },
];

async function checkFloor({ body: [x, y, z], eye, aim }) {
  const f = globalThis.__fernweh;
  const { land, camera, traveller, renderer } = f.debug;
  const { V } = await import('/src/core/math.js');
  f.teleport({ x, y: 65, z });
  traveller.dive({ x, y, z, yaw: 2.45, speed: 40, quiet: true });
  const forward = V.norm(aim),
    right = V.norm(V.cross(forward, [0, 1, 0])),
    up = V.cross(right, forward);
  camera.sample = () => ({ pos: eye, forward, right, up, fov: 1.18, mode: 'chase' });
  f.capture(2);

  // Other opaque objects can legitimately hide rock. Isolate the live game's
  // seafloor draw and sample the exact first-hit distances written by its shader.
  const sea = renderer.undersea;
  sea.draw = function (frame) {
    this.floorPaint.use(frame, this.ventUniforms);
    this.floor.draw();
  };
  renderer.dolphin.draw = () => {};
  f.capture(2);
  const gl = renderer.gl,
    width = gl.drawingBufferWidth,
    height = gl.drawingBufferHeight;
  const depth = new Float32Array(width * height);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.post.opaque.target.fb);
  gl.readBuffer(gl.COLOR_ATTACHMENT1);
  gl.readPixels(0, 0, width, height, gl.RED, gl.FLOAT, depth);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);

  // Within 66 m of the eye, the renderer triangulates two-metre floor samples.
  const grid = 25,
    origin = [eye[0], eye[2]].map((v) => Math.floor(v / 2) * 2 - grid + 1);
  const bed = Float32Array.from({ length: grid * grid }, (_, i) =>
    land.heightAt(origin[0] + (i % grid) * 2, origin[1] + Math.floor(i / grid) * 2)
  );
  function floorAt(x, z) {
    const fx = (x - origin[0]) / 2,
      fz = (z - origin[1]) / 2;
    const i = Math.floor(fx),
      j = Math.floor(fz),
      at = j * grid + i;
    const u = fx - i,
      v = fz - j;
    const a = bed[at],
      b = bed[at + 1],
      c = bed[at + grid],
      d = bed[at + grid + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  let hits = 0,
    holes = 0;
  const tan = Math.tan(1.18 / 2);
  for (let row = 9; row < height; row += 15) {
    for (let col = 11; col < width; col += 16) {
      const dx = ((((col + 0.5) / width) * 2 - 1) * tan * width) / height;
      const dy = (((row + 0.5) / height) * 2 - 1) * tan;
      const dir = V.norm(V.add(forward, V.add(V.scale(right, dx), V.scale(up, dy))));
      for (let t = 0.06; t <= 18; t += 0.09) {
        const p = V.mad(eye, dir, t);
        if (p[1] >= floorAt(p[0], p[2])) continue;
        hits++;
        if (depth[row * width + col] > t * 1.15 + 0.3) holes++;
        break;
      }
    }
  }
  return { hits, holes, eyeRoom: eye[1] - land.heightAt(eye[0], eye[2]), gl: gl.getError() };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    for (const route of routes) {
      await send('Page.navigate', { url: server.url + '?paused=1&mode=fly&quality=1&seed=' + route.seed });
      await waitFor('window.__fernweh?.ready', 'game');
      const result = await evaluate('(' + checkFloor.toString() + ')(' + JSON.stringify(route) + ')');
      assert.ok(result.eyeRoom >= 0.18 && result.hits > 75, JSON.stringify(result));
      assert.equal(result.holes, 0, JSON.stringify(result));
      assert.equal(result.gl, 0);
      console.log(
        `Seed ${route.seed} at ${Math.round(-route.body[1])} m: ${result.hits} floor rays agree with collision.`
      );
    }
    assert.deepEqual(
      logs.filter((s) => /^(exception|error):/.test(s)),
      []
    );
  });
} finally {
  await server.close();
}
