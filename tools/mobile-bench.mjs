// Phone-shaped, fixed-path GPU-completion test. Run from the repo, optionally with
// --root /path/to/baseline or --quality 1 to override the opening render scale.
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

const { values } = parseArgs({ options: {
  root: { type: 'string' }, quality: { type: 'string' }, desktop: { type: 'boolean' },
} });
const server = await startServer({ quiet: true, root: values.root && resolve(values.root) });
const [width, height] = values.desktop ? [1600, 900] : [844, 390];
try {
  await withPage({ width, height }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: values.desktop ? 1 : 3, mobile: !values.desktop });
    if (!values.desktop) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const url = new URL(server.url);
    url.search = 'seed=42&time=12.5&paused=1';
    if (values.quality !== undefined) url.searchParams.set('quality', values.quality);
    await send('Page.navigate', { url: url.href });
    await waitFor('window.__fernweh?.ready', 'world ready', 150000);
    const results = [];
    for (const scene of ['bay', 'grove', 'cloud']) {
      if (scene === 'grove') await evaluate('__fernweh.walk({ x:1566, z:5354.4, heading:-1.45, pitch:0 }); __fernweh.step(60)');
      if (scene === 'cloud') await evaluate('__fernweh.teleport({ x:-2000, y:2200, z:-1300, yaw:0.6 }); __fernweh.step(60)');
      // Keep the same settling, sampling and percentile conventions even against older checkouts.
      const row = await evaluate(`(() => {
        const game = __fernweh, gl = game.debug.renderer.gl, px = new Uint8Array(4), costs = [];
        game.capture(16);
        for (let i = 0; i < 140; i++) {
          const start = performance.now();
          game.frame();
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          if (i >= 20) costs.push(performance.now() - start);
        }
        costs.sort((a, b) => a - b);
        const at = p => +costs[Math.ceil(costs.length * p) - 1].toFixed(2);
        const info = game.info();
        return { samples: costs.length, size: info.size, p50: at(.5), p95: at(.95), p99: at(.99),
          trees: info.trees, grass: info.grass, error: gl.getError() };
      })()`);
      results.push({ scene, ...row });
    }
    console.log(JSON.stringify(results, null, 2));
    const errors = logs.filter((s) => /^(exception|error)/.test(s));
    if (errors.length || results.some((row) => row.error)) throw new Error('Game reported errors. ' + errors.join('\n'));
  });
} finally {
  await server.close();
}
