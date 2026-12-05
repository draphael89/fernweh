// Follow two generated mineral currents on the same steering controls as live
// play. The knots must stay above the bed and bring the swimmer to the discovery.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

const approaches = [
  {
    seed: 386,
    id: 'sea--53.-32',
    name: 'Saeris Vents',
    origin: [-15069.84, -316.48, -9176.46],
    yaw: -2.557,
    pitch: -0.615,
  },
  {
    seed: 2405,
    id: 'sea--35.-22',
    name: 'Taldra Vents',
    origin: [-9969.544, -550.796, -6337.106],
    yaw: 1.1781,
    pitch: -0.0222,
    crossChannel: true,
  },
  {
    seed: 386,
    id: 'sea--51.-29',
    name: 'Eloven Vents',
    origin: [-14417.26, -617.05, -8310.92],
    yaw: -2.749,
    pitch: -0.511,
    unmarked: true,
  },
];

async function follow({ seed, id, origin: [x, y, z], yaw, pitch, crossChannel }) {
  const f = window.__fernweh,
    { land, renderer, traveller, wonders, camera } = f.debug;
  const { nearbySeaSites } = await import('/src/world/sea-sites.js');
  const site = nearbySeaSites(seed, x, z, land).find((s) => s.id === id);
  const knots = site.current?.knots;
  f.teleport({ x, y: 30, z });
  f.setTime(12);
  traveller.dive({ x, y, z, yaw, pitch, speed: 11, quiet: true });
  camera.mode = 'chase';
  camera.snap();
  for (let i = 0; i < 70; i++) traveller.aim(1 / 30);

  // Hold the clock and AA sequence still, so the matched pixels test the cue.
  f.capture(2);
  function photograph() {
    renderer.resetHistory();
    renderer.frameCount = 64;
    return f.capture(6);
  }
  const sea = renderer.undersea;
  const normal = photograph(),
    visible = sea.visibleCurrents.length;
  const currents = sea.currents;
  sea.currents = [];
  const withoutCurrent = photograph();
  sea.currents = currents;
  if (!knots) return { visible, same: normal === withoutCurrent, name: site.name };

  const eye = camera.sample(1);
  const towardMouth = [site.x - eye.pos[0], site.floor + site.scale * 17 - eye.pos[1], site.z - eye.pos[2]];
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const inFront = dot(towardMouth, eye.forward);
  const halfWidth = Math.tan(eye.fov / 2) * (renderer.gl.drawingBufferWidth / renderer.gl.drawingBufferHeight);
  const mouthOutsideView = inFront <= 0 || Math.abs(dot(towardMouth, eye.right)) > inFront * halfWidth;

  const width = 280,
    height = 158,
    canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  async function pixels(uri) {
    const image = new Image();
    image.src = uri;
    await image.decode();
    ctx.drawImage(image, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  }
  const on = await pixels(normal),
    off = await pixels(withoutCurrent);
  let changed = 0;
  for (let i = 0; i < on.length; i += 4)
    if (Math.max(...[0, 1, 2].map((c) => Math.abs(on[i + c] - off[i + c]))) > 8) changed++;

  let clearance = Infinity;
  const points = [];
  for (let i = 0; i < knots.length; i += 3) points.push(knots.slice(i, i + 3));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    for (let j = 0; j <= 8; j++) {
      const [px, py, pz] = a.map((v, axis) => v + ((b[axis] - v) * j) / 8);
      clearance = Math.min(clearance, py - land.heightAt(px, pz));
    }
  }
  const first = points[0],
    last = points.at(-1);
  const range = Math.hypot(last[0] - first[0], last[2] - first[2]);
  const upstream = crossChannel ? [6, 5, 4, 2, 0] : [8, 6, 4, 2, 0];
  for (const target of [...upstream.map((i) => points[i]), [site.x, site.y + 2, site.z]]) {
    for (let step = 0; step < 55; step++) {
      const body = traveller.body();
      const dx = target[0] - body.x,
        dz = target[2] - body.z,
        dy = target[1] - body.y;
      if (Math.hypot(dx, dy, dz) < 7) break;
      f.input.releaseAll();
      const turn = Math.atan2(dx, -dz) - body.heading;
      const wrapped = Math.atan2(Math.sin(turn), Math.cos(turn));
      if (Math.abs(wrapped) > 0.06) f.input.hold(wrapped > 0 ? 'right' : 'left');
      const pitchError = Math.atan2(dy, Math.hypot(dx, dz)) - body.pitch;
      if (Math.abs(dy) > 1 && Math.hypot(dx, dz) > 2 && Math.abs(pitchError) > 0.06)
        f.input.hold(pitchError > 0 ? 'up' : 'down');
      f.step(8);
    }
  }
  f.input.releaseAll();
  return {
    range,
    clearance,
    visible,
    changed,
    mouthOutsideView,
    found: wonders.found[id]?.name,
    gl: renderer.gl.getError(),
  };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 720, height: 405 }, async ({ send, evaluate, waitFor, logs }) => {
    for (const trip of approaches) {
      await send('Page.navigate', { url: server.url + '?paused=1&mode=fly&quality=1&seed=' + trip.seed });
      await waitFor('window.__fernweh?.ready && __fernweh.debug.land.seed === ' + trip.seed, 'seed ' + trip.seed);
      const result = await evaluate('(' + follow.toString() + ')(' + JSON.stringify(trip) + ')');
      if (trip.unmarked) {
        assert.deepEqual(result, { visible: 0, same: true, name: trip.name });
      } else {
        assert.equal(result.found, trip.name, JSON.stringify(result));
        if (trip.crossChannel) assert.ok(result.mouthOutsideView, 'The cross-channel control faces away from the vent');
        assert.ok(result.visible === 1 && result.changed > 80, JSON.stringify(result));
        assert.ok(result.range > 110 && result.range < 115 && result.clearance > 3, JSON.stringify(result));
        assert.equal(result.gl, 0);
      }
      console.log(trip.name, result);
    }
    assert.deepEqual(
      logs.filter((line) => /^(error|exception):/.test(line)),
      []
    );
  });
} finally {
  await server.close();
}
