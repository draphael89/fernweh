// Reproducible mobile + desktop benchmark & screenshot harness for Fernweh.
//   node tools/mobile-bench.mjs [--profiles mobile-landscape,mobile-portrait,desktop-baseline]
//                               [--frames 60] [--json out.json] [--screenshots DIR] [--no-live]
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const hasFlag = (k) => process.argv.includes(k);

const FRAMES = Number(arg('--frames', '60'));
const JSON_OUT = arg('--json', null);
const SHOT_DIR = arg('--screenshots', null);
const SKIP_LIVE = hasFlag('--no-live');
const SHOTS_ONLY = hasFlag('--shots-only');
const SEED_QUERY = arg('--query', '');

const ALL_PROFILES = {
  'mobile-landscape': {
    label: 'mobile-landscape (844x390 @3x, 4x CPU)',
    width: 844,
    height: 390,
    deviceScaleFactor: 3,
    mobile: true,
    hasTouch: true,
    cpuThrottling: 4,
    preciseMemory: true,
  },
  'mobile-portrait': {
    label: 'mobile-portrait (390x844 @3x, 4x CPU)',
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    mobile: true,
    hasTouch: true,
    cpuThrottling: 4,
    preciseMemory: true,
  },
  'desktop-baseline': {
    label: 'desktop-baseline (1280x720 @1x, 1x CPU)',
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
    hasTouch: false,
    cpuThrottling: 1,
    preciseMemory: true,
  },
};

const selectedNames = arg('--profiles', Object.keys(ALL_PROFILES).join(',')).split(',').filter(Boolean);
for (const name of selectedNames) {
  if (!ALL_PROFILES[name]) throw new Error(`Unknown profile: ${name} (valid: ${Object.keys(ALL_PROFILES).join(', ')})`);
}

// Deterministic scene setup helpers (matched to tools/bench.mjs for comparability).
const HERD = `(() => {
  const D = __fernweh.debug, L = D.living.life, p = D.traveller.body(), H = D.living.habitat;
  let best = null;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    let q = 0;
    for (const r of [18, 30, 42, 54]) {
      const x = p.x + Math.sin(a) * r, z = p.z - Math.cos(a) * r, h = H.height(x, z);
      q += h > 3 && H.slope(x, z) < 0.4 ? 1 - H.forest(x, z) * 0.5 : 0;
    }
    if (!best || q > best.q) best = { a, q };
  }
  const x = p.x + Math.sin(best.a) * 32, z = p.z - Math.cos(best.a) * 32;
  __fernweh.walk({ x: p.x, z: p.z, heading: best.a, pitch: -0.08 });
  const cattle = L.settle('aurochs', 22, x, z, 16), deer = L.settle('deer', 16, x, z, 24);
  __fernweh.step(30);
  return 'placed ' + cattle + ' aurochs, ' + deer + ' deer';
})()`;

const FIRE = `(() => {
  const D = __fernweh.debug, w = D.living.weather, F = D.living.fire, p = D.traveller.body();
  let best = null;
  for (let r = 60; r < 360; r += 30) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, x = p.x + Math.sin(a) * r, z = p.z - Math.cos(a) * r;
      const q = F.fuel(x, z) + F.fuel(x + 18, z) + F.fuel(x - 18, z) + F.fuel(x, z + 18) + F.fuel(x, z - 18) - r / 500;
      if (!best || q > best.q) best = { x, z, q };
    }
  }
  const heading = Math.atan2(best.x - p.x, -(best.z - p.z));
  __fernweh.walk({ x: best.x - Math.sin(heading) * 46, z: best.z + Math.cos(heading) * 46, heading, pitch: -0.04 });
  D.benchWeather = w.update;
  w.update = (dt, body) => { D.benchWeather(dt, body); w.rain = Math.min(w.rain, 0.5); };
  w.brew(1, 'director'); w.t = 34.9; __fernweh.step(30); w.t = 100; w.length = 200; __fernweh.step(900);
  for (const [dx, dz] of [[0, 0], [16, 6], [-16, -4], [6, 18], [-8, -18], [26, -14]]) F.ignite(best.x + dx, best.z + dz, 0, 3);
  __fernweh.step(90);
  return w.phase + ', rain ' + w.rain.toFixed(2) + ', burning ' + F.burning.length;
})()`;

const GROVE = `(() => {
  __fernweh.setTime(12.5);
  __fernweh.walk({ x: 1566, z: 5354.4, heading: -1.45, pitch: 0 });
  __fernweh.step(60);
  return 'under the canopy';
})()`;

const WORLDS = [
  {
    seed: 7,
    scenes: [
      { name: 'wake over bay', at: null },
      { name: 'low meadow flight', at: { x: -2250, y: 52, z: 2340, yaw: -1.9 } },
      { name: 'forest 120m', at: { x: -2255, y: 165, z: 2342, yaw: -1.9, pitch: -0.18 } },
      { name: 'inside cloud layer', at: { x: -2000, y: 2200, z: -1300, yaw: 0.6 } },
      { name: 'on foot among herd', at: { x: -2250, y: 52, z: 2340, yaw: -1.9 }, setup: HERD },
      { name: 'on foot in storm+fire', at: null, setup: FIRE },
    ],
  },
  {
    seed: 42,
    scenes: [
      { name: 'in the grove at noon', at: { x: 1566, y: 90, z: 5354, yaw: -1.45 }, setup: GROVE },
    ],
  },
];

const round = (v, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(d)) : null);
const fmtNum = (v, d = 1) => (v === null || v === undefined ? 'n/a' : Number(v).toFixed(d));
const fmtTri = (t) => (t >= 1000 ? `${(t / 1000).toFixed(1)}k` : String(t));

async function runProfile(server, name, profile) {
  const extra = SEED_QUERY ? `&${SEED_QUERY}` : '';
  const profileResult = {
    profile: name,
    config: {
      width: profile.width,
      height: profile.height,
      deviceScaleFactor: profile.deviceScaleFactor,
      mobile: profile.mobile,
      hasTouch: profile.hasTouch,
      cpuThrottling: profile.cpuThrottling,
    },
    boot: null,
    worlds: {},
    scenes: [],
    live: null,
    errors: [],
  };

  for (const world of WORLDS) {
    await withPage(profile, async ({ send, evaluate, waitFor, logs }) => {
      const navT0 = Date.now();
      await send('Page.navigate', { url: `${server.url}index.html?seed=${world.seed}&paused=1&perf=1${extra}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', `${name} seed ${world.seed} boot`, 120000);
      const navToReadyMs = Date.now() - navT0;

      // Turn off overlay DOM updates during headless timing loops (telemetry remains active).
      await evaluate('(__fernweh.perfMonitor.setOverlay(false), __fernweh.setMode("fly"), true)');
      const bootSnap = await evaluate('__fernweh.perfMonitor.snapshot()');

      const worldBoot = {
        seed: world.seed,
        navToReadyMs,
        bootMs: bootSnap.boot.totalMs,
        compileMs: bootSnap.gl.shaderCompileMs,
        shaderCompiles: bootSnap.gl.shaderCompiles,
        programLinks: bootSnap.gl.programLinks,
        activeTextures: bootSnap.gl.activeTextures,
        activeBuffers: bootSnap.gl.activeBuffers,
        activePrograms: bootSnap.gl.activePrograms,
        heapUsedMB: bootSnap.memory?.usedMB ?? null,
        canvas: bootSnap.canvas,
        phases: bootSnap.boot.phases,
        slowestPrograms: bootSnap.gl.slowestPrograms,
      };
      profileResult.worlds[world.seed] = worldBoot;
      if (!profileResult.boot) profileResult.boot = worldBoot;

      for (const scene of world.scenes) {
        if (scene.at) await evaluate(`__fernweh.teleport(${JSON.stringify(scene.at)}), true`);
        const note = scene.setup ? await evaluate(scene.setup) : '';
        const bench = await evaluate(`__fernweh.bench(${FRAMES})`);
        const snap = await evaluate('__fernweh.perfMonitor.snapshot()');
        const info = await evaluate('__fernweh.info()');
        const gl = snap.gl.avg || snap.gl;

        profileResult.scenes.push({
          name: scene.name,
          seed: world.seed,
          medianMs: bench.median,
          p95Ms: bench.p95,
          p99Ms: bench.p99,
          maxMs: bench.max,
          meanMs: bench.mean,
          jank20: bench.jank20,
          jank33: bench.jank33,
          drawCalls: Math.round(gl.drawCalls),
          instancedDraws: Math.round(gl.instancedDraws),
          triangles: Math.round(gl.triangles),
          programSwitches: Math.round(gl.programSwitches),
          fboBinds: Math.round(gl.fboBinds),
          readPixels: gl.readPixels,
          activeTextures: snap.gl.activeTextures,
          activeBuffers: snap.gl.activeBuffers,
          activePrograms: snap.gl.activePrograms,
          canvas: `${bench.size[0]}x${bench.size[1]}`,
          quality: info.quality,
          heapMB: snap.memory?.usedMB ?? null,
          nearCreatures: info.near,
          trees: info.trees,
          nodes: info.nodes,
          note,
        });
      }

      const problems = logs.filter((l) => /^(exception|error)/.test(l));
      if (problems.length) profileResult.errors.push(...problems);
    });
  }

  // Short live rAF + synthetic touch latency probe (checks real rAF pacing, autoQuality, and touch-to-frame latency).
  if (!SKIP_LIVE) {
    await withPage(profile, async ({ send, evaluate, waitFor, sleep, logs }) => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=7&mode=fly&perf=1${extra}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', `${name} live boot`, 120000);
      await sleep(1200);
      await evaluate('(__fernweh.perfMonitor.reset(), true)');
      const cx = Math.round(profile.width * 0.5);
      const cy = Math.round(profile.height * 0.5);
      for (let i = 0; i < 6; i++) {
        await sleep(300);
        if (profile.hasTouch) {
          await send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: cx, y: cy, id: 1 }],
          });
          await sleep(40);
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
          await sleep(40);
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 });
        }
      }
      await sleep(400);
      const snap = await evaluate('__fernweh.perfMonitor.snapshot()');
      profileResult.live = {
        fps: snap.fps,
        frames: snap.frames,
        input: snap.input,
        canvas: snap.canvas,
        heapMB: snap.memory?.usedMB ?? null,
      };
      const problems = logs.filter((l) => /^(exception|error)/.test(l));
      if (problems.length) profileResult.errors.push(...problems);
    });
  }

  return profileResult;
}

async function captureBaselineScreenshots(server, outDir) {
  mkdirSync(outDir, { recursive: true });
  const saved = [];
  const targets = ['mobile-landscape', 'mobile-portrait'].filter((n) => selectedNames.includes(n));
  for (const name of targets) {
    const profile = ALL_PROFILES[name];
    // Clean title + live flight screenshots (perf overlay OFF so we see exact unmodified mobile UX).
    await withPage({ ...profile, cpuThrottling: 1 }, async ({ send, evaluate, waitFor, sleep }) => {
      await send('Page.navigate', { url: `${server.url}index.html?seed=42&paused=1&mode=title` });
      await waitFor('window.__fernweh && window.__fernweh.ready', `${name} title screenshot`, 120000);
      await evaluate('__fernweh.capture(16), true');
      // Allow the 1.2s #loading curtain fade-out to finish cleanly.
      await sleep(1600);
      const titlePng = await send('Page.captureScreenshot', { format: 'png' });
      const titlePath = join(outDir, `baseline-${name}-title.png`);
      writeFileSync(titlePath, Buffer.from(titlePng.data, 'base64'));
      saved.push({ profile: name, kind: 'title', path: titlePath });

      // Transition to live flight HUD.
      await evaluate('(__fernweh.setMode("fly"), __fernweh.step(90), __fernweh.capture(16), true)');
      // Allow the 1.4s #title fade-out to finish cleanly.
      await sleep(1600);
      const flyPng = await send('Page.captureScreenshot', { format: 'png' });
      const flyPath = join(outDir, `baseline-${name}-flight.png`);
      writeFileSync(flyPath, Buffer.from(flyPng.data, 'base64'));
      saved.push({ profile: name, kind: 'flight', path: flyPath });
    });

    // Also capture one live flight screenshot with ?perf=1 overlay on mobile-landscape to verify overlay readability.
    if (name === 'mobile-landscape') {
      await withPage({ ...profile, cpuThrottling: 1 }, async ({ send, evaluate, waitFor, sleep }) => {
        await send('Page.navigate', { url: `${server.url}index.html?seed=42&mode=fly&perf=1` });
        await waitFor('window.__fernweh && window.__fernweh.ready', `${name} perf overlay screenshot`, 120000);
        await sleep(1800);
        const perfPng = await send('Page.captureScreenshot', { format: 'png' });
        const perfPath = join(outDir, `baseline-${name}-perf-overlay.png`);
        writeFileSync(perfPath, Buffer.from(perfPng.data, 'base64'));
        saved.push({ profile: name, kind: 'perf-overlay', path: perfPath });
      });
    }
  }
  return saved;
}

function printTable(results) {
  for (const r of results) {
    const b = r.boot;
    console.log('');
    console.log(`=== ${ALL_PROFILES[r.profile].label} ===`);
    console.log(
      `Boot (seed ${b.seed}): ${fmtNum(b.bootMs, 0)} ms (nav->ready ${b.navToReadyMs} ms) | ` +
      `Shader compile+link: ${fmtNum(b.compileMs, 1)} ms (${b.shaderCompiles} shaders, ${b.programLinks} links) | ` +
      `Res: ${b.activeTextures} tex, ${b.activeBuffers} buf, ${b.activePrograms} prog | ` +
      `Canvas: ${b.canvas.width}x${b.canvas.height} (dpr ${b.canvas.dpr}, q ${b.canvas.quality}) | ` +
      `Heap: ${fmtNum(b.heapUsedMB, 1)} MB`,
    );
    const phaseStr = Object.entries(b.phases)
      .map(([k, v]) => `${k}:${Math.round(v.durMs)}ms`)
      .join(' ');
    console.log(`Boot phases: ${phaseStr}`);
    if (b.slowestPrograms?.length) {
      const top = b.slowestPrograms.slice(0, 5).map((p) => `${p.name}:${p.ms}ms`).join(', ');
      console.log(`Slowest shaders: ${top}`);
    }
    if (r.live) {
      const lv = r.live;
      console.log(
        `Live rAF (~2.5s): ${fmtNum(lv.fps, 1)} fps (p50 ${lv.frames.p50} / p95 ${lv.frames.p95} / p99 ${lv.frames.p99} ms, ` +
        `jank20 ${lv.frames.jank20}, jank33 ${lv.frames.jank33}) | ` +
        `Input->frame: p50 ${lv.input.p50} / p95 ${lv.input.p95} ms (${lv.input.total} taps) | ` +
        `Live buf: ${lv.canvas.width}x${lv.canvas.height} q=${lv.canvas.quality} rsz=${lv.canvas.resizes}`,
      );
    }
    console.log('');
    const hdr =
      'Scene'.padEnd(24) +
      'Med'.padStart(7) +
      'p95'.padStart(7) +
      'p99'.padStart(7) +
      'DC'.padStart(5) +
      'Tri'.padStart(8) +
      'FBO'.padStart(5) +
      'Prog'.padStart(5) +
      'Canvas'.padStart(12) +
      'Qual'.padStart(6) +
      'Heap'.padStart(8);
    console.log(hdr);
    console.log('-'.repeat(hdr.length));
    for (const s of r.scenes) {
      console.log(
        s.name.padEnd(24) +
        `${fmtNum(s.medianMs, 1)}`.padStart(7) +
        `${fmtNum(s.p95Ms, 1)}`.padStart(7) +
        `${fmtNum(s.p99Ms, 1)}`.padStart(7) +
        `${s.drawCalls}`.padStart(5) +
        `${fmtTri(s.triangles)}`.padStart(8) +
        `${s.fboBinds}`.padStart(5) +
        `${s.programSwitches}`.padStart(5) +
        `${s.canvas}`.padStart(12) +
        `${fmtNum(s.quality, 2)}`.padStart(6) +
        `${fmtNum(s.heapMB, 1)}MB`.padStart(8),
      );
    }
    if (r.errors.length) {
      console.log(`  ERRORS: ${[...new Set(r.errors)].slice(0, 5).join(' | ')}`);
    }
  }
}

const server = await startServer({ quiet: true });
try {
  const results = [];
  if (!SHOTS_ONLY) {
    for (const name of selectedNames) {
      results.push(await runProfile(server, name, ALL_PROFILES[name]));
    }
  }
  const screenshots = SHOT_DIR ? await captureBaselineScreenshots(server, SHOT_DIR) : [];
  const report = {
    timestamp: new Date().toISOString(),
    framesPerScene: FRAMES,
    platform: `${process.platform}-${process.arch}`,
    profiles: results,
    screenshots,
  };

  if (results.length) printTable(results);

  if (screenshots.length) {
    console.log('\nScreenshots:');
    for (const s of screenshots) console.log(`  ${s.profile} ${s.kind}: ${s.path}`);
  }

  if (JSON_OUT) {
    writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
    console.log(`\nWrote JSON report to ${JSON_OUT}`);
  } else {
    console.log('\nJSON_REPORT_BEGIN');
    console.log(JSON.stringify(report));
    console.log('JSON_REPORT_END');
  }
} finally {
  await server.close();
}
