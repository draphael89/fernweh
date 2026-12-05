// Behaviour checks in the real renderer. Each claim has a control that must fail.
//   node tools/check.mjs [--seed 42]
import { createHash } from 'node:crypto';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const at = process.argv.indexOf('--seed');
const SEED = at > 0 ? Number(process.argv[at + 1]) : 42;
console.log(`world ${SEED}`);
const results = [];
const claim = (name, passed, control, detail) => {
  const ok = passed && !control;
  results.push(ok);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}${control ? '  (the control also passed, so this check is broken)' : ''}`);
};

const server = await startServer({ quiet: true });
async function session(seed, run) {
  return withPage({ width: 960, height: 540 }, async (page) => {
    await page.send('Page.navigate', { url: `${server.url}index.html?seed=${seed}&paused=1` });
    await page.waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    const out = await run(page);
    await page.sleep(50);
    const errors = page.logs.filter((l) => /^(exception|error)/.test(l));
    return { out, errors };
  });
}

try {
  const flightRun = async ({ evaluate }) => {
    await evaluate(`(__fernweh.input.hold('flap'), __fernweh.step(240), __fernweh.input.release('flap'), __fernweh.input.hold('right'), __fernweh.step(180), __fernweh.input.releaseAll(), true)`);
    const info = await evaluate('JSON.stringify(__fernweh.info())');
    const frame = await evaluate('__fernweh.capture(12)');
    return { info, hash: createHash('sha1').update(frame).digest('hex').slice(0, 12) };
  };
  const a = await session(SEED, flightRun), b = await session(SEED, flightRun), c = await session(SEED + 1, flightRun);
  const same = (x, y) => x.out.info === y.out.info && x.out.hash === y.out.hash;
  claim('same seed, same flight and frame', same(a, b), same(a, c), `${a.out.hash} ${b.out.hash} control ${c.out.hash}`);
  const errors = [...a.errors, ...b.errors, ...c.errors];
  const thrown = await session(SEED, async ({ evaluate, sleep }) => {
    await evaluate(`(setTimeout(() => { throw new Error('deliberate') }, 0), true)`);
    await sleep(200);
  });
  claim('boots and flies without page errors', errors.length === 0, thrown.errors.length === 0, errors.slice(0, 3).join(' | ') || 'none (a deliberate throw was caught)');

  const streamed = await session(SEED, async ({ evaluate }) => evaluate(`(() => {
    const land = __fernweh.debug.land, gl = land.gl, level = 0;
    const dest = land.heightTargets[level], size = dest.w, texel = land.clip[3];
    const actual = new Float32Array(size * size * 4), full = new Float32Array(actual.length);
    const read = (buf) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dest.fb);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, buf);
    };
    let different = 0, varied = false;
    for (const [dx, dz] of [[64, 0], [-64, 64], [0, -64], [64, 64], [-64, -64]]) {
      const [cx, cz] = land.centers[level];
      const x = cx + dx * texel, z = cz + dz * texel;
      const origin = [x - (size / 2 + 0.5) * texel, z - (size / 2 + 0.5) * texel];
      land.moveHeight(level, x, z, origin, texel);
      read(actual);
      land.generate(dest, origin, texel);
      read(full);
      for (let i = 0; i < full.length; i++) if (actual[i] !== full[i]) different++;
      varied ||= full[0] !== full[(size - 1) * 4];
      land.centers[level] = [x, z];
    }
    return {different, varied, error: gl.getError()};
  })()`));
  claim('streamed terrain matches a full bake', streamed.out.different === 0 && streamed.out.error === 0,
    !streamed.out.varied, `${streamed.out.different} differing channels across five clipmap moves, GL ${streamed.out.error}`);

  // Real time, not stepped: the paths that read back from the GPU a few frames late.
  const live = await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, sleep, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=${SEED}&mode=fly&quality=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');
    await evaluate(`(() => {
      const r = __fernweh.debug.renderer, gl = r.gl, draw = r.render.bind(r);
      window.__gl = { frames: 0, errors: 0, bad: false };
      r.render = (view) => { draw(view); if (__gl.bad) gl.enable(0x1234); __gl.frames++; if (gl.getError()) __gl.errors++; };
      __fernweh.input.hold('flap');
      return true;
    })()`);
    await sleep(8000);
    const clean = await evaluate('({ ...__gl, info: __fernweh.info() })');
    const flood = logs.filter((l) => /^(warning|error).*(WebGL|GL_|READ-usage)/.test(l)).length;
    await evaluate('(__gl.errors = 0, __gl.bad = true)');
    await sleep(600);
    const bad = await evaluate('__gl.errors');
    return { clean, flood, bad };
  });
  claim('live flight raises no graphics errors or warnings', live.clean.errors === 0 && live.flood === 0 && live.clean.frames > 20, live.bad === 0,
    `${live.clean.errors} errors, ${live.flood} warnings over ${live.clean.frames} frames, ${live.clean.info.trees} trees drawn; a deliberate bad call raised ${live.bad}`);

  const rough = await session(SEED, async ({ evaluate }) => {
    // Seeded rough handling: dives, hard turns and wingbeats for four minutes of flight.
    const probe = `(() => {
      const f = __fernweh.debug.flight.state, l = __fernweh.debug.land;
      return f.pos[1] - Math.max(l.query([[f.pos[0], f.pos[2]]], 2)[0].h, 0);
    })()`;
    let s = 12345;
    const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const actions = ['left', 'right', 'up', 'down', 'flap', 'dive'];
    let lowest = 1e9, touched = 0, samples = 0;
    for (let leg = 0; leg < 240; leg++) {
      const held = actions.filter(() => rand() < 0.22);
      await evaluate(`(${JSON.stringify(held)}.forEach((k) => __fernweh.input.hold(k)), __fernweh.step(60), __fernweh.input.releaseAll(), true)`);
      for (let k = 0; k < 2; k++) {
        const gap = await evaluate(probe);
        lowest = Math.min(lowest, gap);
        if (gap < 30) touched++;
        samples++;
        await evaluate('__fernweh.step(30), true');
      }
    }
    // Control: a bird buried in the ground must be caught by the same measure.
    await evaluate('(__fernweh.teleport({ y: -40 }), true)');
    const buried = await evaluate(probe);
    return { lowest, touched, samples, buried };
  });
  const r = rough.out;
  claim('rough flying never goes under the ground or sea', r.lowest > -1.5, r.buried > -1.5, `lowest ${r.lowest.toFixed(1)} m over ${r.samples} samples (${r.touched} within 30 m), buried control ${r.buried.toFixed(1)} m`);

  const find = await session(SEED, async ({ evaluate }) => {
    const before = await evaluate('__fernweh.info().found.length');
    await evaluate(`(() => {
      __fernweh.setMode('fly');
      const w = __fernweh.debug.wonders.list.find((x) => x.id === 'home-arch'), s = __fernweh.debug.wonders.spawn;
      const yaw = Math.atan2(w.pos[0] - s.x, -(w.pos[2] - s.z));
      __fernweh.teleport({ x: w.pos[0] - Math.sin(yaw) * 300, y: 95, z: w.pos[2] + Math.cos(yaw) * 300, yaw, pitch: 0 });
      return true;
    })()`);
    await evaluate('__fernweh.step(300), true');
    const found = await evaluate('__fernweh.info().found');
    const gate = await evaluate(`(() => {
      const g = __fernweh.debug.wonders.gates[0], n = g.normal;
      __fernweh.teleport({ x: g.pos[0] - n[0] * 30, y: g.pos[1] - n[1] * 30, z: g.pos[2] - n[2] * 30, yaw: Math.atan2(n[0], -n[2]), pitch: Math.asin(n[1]), speed: 45 });
      __fernweh.step(150);
      const through = __fernweh.debug.flight.state.speed;
      __fernweh.teleport({ x: g.pos[0] - n[0] * 30, y: g.pos[1] + 120, z: g.pos[2] - n[2] * 30, yaw: Math.atan2(n[0], -n[2]), pitch: 0, speed: 45 });
      __fernweh.step(150);
      return { through, past: __fernweh.debug.flight.state.speed };
    })()`);
    return { before, found, gate };
  });
  claim('flying to a wonder writes it in the journal', find.out.found.includes('home-arch'), find.out.before > 0, `found ${find.out.found.join(', ')}`);
  claim('a ring gives a gust only when flown through', find.out.gate.through > 70, find.out.gate.past > 70, `through ${find.out.gate.through.toFixed(0)} m/s, passing above ${find.out.gate.past.toFixed(0)} m/s`);

  const isle = await session(SEED, async ({ evaluate }) => {
    const fly = (height, solid = true) => evaluate(`(() => {
      const D = __fernweh.debug, W = D.wonders, w = W.list.find((x) => x.id === 'home-isles');
      __fernweh.setMode('fly');
      __fernweh.teleport({ x: w.pos[0], y: w.pos[1], z: w.pos[2] + 600 });
      __fernweh.step(2);
      const o = w.solids[0], c = [w.pos[0] + o.c[0], w.pos[1] + o.c[1], w.pos[2] + o.c[2]];
      const y = ${height === 'over' ? 'c[1] + o.ry + 9' : 'c[1]'};
      if (!W.real) W.real = W.obstacles.bind(W);
      W.obstacles = ${solid ? 'W.real' : '() => []'};
      __fernweh.teleport({ x: c[0], y, z: c[2] + o.r + 70, yaw: 0, pitch: 0, speed: 45 });
      let deepest = 9, slowest = 999;
      for (let i = 0; i < 30; i++) {
        __fernweh.step(10);
        const p = D.flight.state.pos;
        deepest = Math.min(deepest, Math.hypot(p[0] - c[0], (p[1] - c[1]) * o.r / o.ry, p[2] - c[2]) / o.r);
        slowest = Math.min(slowest, D.flight.state.speed);
      }
      return { deepest, slowest };
    })()`);
    return { over: await fly('over'), into: await fly('into'), ghost: await fly('into', false) };
  });
  const i = isle.out;
  claim('floating isles can be skimmed but not flown through', i.over.slowest > 38 && i.into.deepest > 0.95 && i.into.slowest < 38, i.ghost.deepest > 0.95,
    `over the meadow slowest ${i.over.slowest.toFixed(0)} m/s; into the rock reached ${i.into.deepest.toFixed(2)} of the surface; with collision off ${i.ghost.deepest.toFixed(2)}`);
} finally {
  await server.close();
}
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
if (results.some((ok) => !ok)) process.exitCode = 1;
