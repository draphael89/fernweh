// Matched moving pictures for judging by eye: the same camera paths flown in any build.
//   node tools/clips.mjs --root DIR --out DIR [--hours 12.5,18.4] [--size 960x540] [--only name,name]
// Each clip is saved as frames, an mp4, and a six-frame sheet for a reviewer.
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(arg('--root', join(here, '..')));
const out = resolve(arg('--out', 'out/clips'));
const hours = arg('--hours', '12.5,18.4').split(',').map(Number);
const [width, height] = arg('--size', '960x540').split('x').map(Number);
const { startServer } = await import(pathToFileURL(join(here, 'serve.mjs')));
const { withPage } = await import(pathToFileURL(join(here, 'browser.mjs')));

// Each clip: how to set the stage, then what to hold, for how many frames of how many ticks.
const GROUND = (x, z, heading, pitch) => `__fernweh.walk({ x: ${x}, z: ${z}, heading: ${heading}, pitch: ${pitch} }), __fernweh.step(120)`;
const CLIPS = [
  ['bay-approach', "__fernweh.teleport({ x: 2080, y: 95, z: 2340, yaw: 3.52, pitch: -0.03, speed: 55 })", ['flap'], 90, 12],
  ['ridge-bank', "__fernweh.teleport({ x: 1690, y: 95, z: 5380, yaw: 3.0, pitch: 0.02, speed: 45 })", ['right'], 75, 8],
  // A meadow both builds can land on (the ford does not exist in the old one).
  ['landing', "__fernweh.teleport({ x: 3330, y: 100, z: 1470, yaw: 0.3, pitch: -0.3, speed: 30 }), __fernweh.input.tap('transform')", ['up', 'dive'], 75, 6],
  ['ground-approach', GROUND(1580, 5382, -0.77, -0.06), ['up'], 75, 8],
  ['view-back', GROUND(1553, 5356, -0.93, 0.02), [], 45, 6],
];
// Filmed only when asked for by name: setting down softly, rein held back to a halt.
const EXTRA = [
  ['quiet-landing', "__fernweh.teleport({ x: 3330, y: 96, z: 1470, yaw: 0.3, pitch: -0.28, speed: 24 }), __fernweh.input.tap('transform')", ['down'], 100, 6],
];
const only = arg('--only', null)?.split(',');
const chosen = only ? [...CLIPS, ...EXTRA].filter((c) => only.includes(c[0])) : CLIPS;

mkdirSync(out, { recursive: true });
const server = await startServer({ quiet: true, root });
try {
  await withPage({ width, height }, async ({ evaluate, waitFor, send, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&compass=0&quality=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate("__fernweh.setMode('fly'), true");
    for (const hour of hours) {
      for (const [name, stage, holds, count, ticks] of chosen) {
        const id = `${name}-${String(hour).replace('.', 'h')}`;
        const dir = join(out, id);
        mkdirSync(dir, { recursive: true });
        await evaluate(`(__fernweh.input.releaseAll(), __fernweh.setTime(${hour}), ${stage}, true)`);
        await evaluate(`(__fernweh.setTime(${hour}), __fernweh.capture(10), true)`);
        for (const a of holds) await evaluate(`__fernweh.input.hold('${a}'), true`);
        for (let i = 0; i < count; i++) {
          const url = await evaluate(`(__fernweh.step(${ticks}), document.getElementById('world').toDataURL('image/jpeg', 0.9))`);
          writeFileSync(join(dir, `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
        }
        const fps = Math.round(120 / ticks);
        spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(dir, 'f%04d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', join(out, `${id}.mp4`)]);
        const picks = [0, 1, 2, 3, 4, 5].map((k) => Math.floor((k * (count - 1)) / 5));
        spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...picks.flatMap((p) => ['-i', join(dir, `f${String(p).padStart(4, '0')}.jpg`)]),
          '-filter_complex', 'xstack=inputs=6:layout=0_0|w0_0|0_h0|w0_h0|0_h0+h0|w0_h0+h0,scale=1440:-1', '-frames:v', '1', join(out, `${id}-sheet.jpg`)]);
        console.log(`${id}: ${count} frames`);
      }
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 8).join('\n  '));
  });
} finally {
  await server.close();
}
