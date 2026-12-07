// AAA performance, zero pop-in streaming, zero-alloc DRS, 5 km impostors, and sampler-budget checks.
// Each claim has a failing control to verify the measurement catches real regressions.
//   node tools/aaa-quality-check.mjs [--seed 42]
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const at = process.argv.indexOf('--seed');
const SEED = at > 0 ? Number(process.argv[at + 1]) : 42;
console.log(`aaa-quality-check (world ${SEED})`);

const results = [];
const claim = (name, passed, control, detail) => {
  const ok = passed && !control;
  results.push(ok);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}${control ? '  (control also passed — check broken)' : ''}`);
};

const server = await startServer({ quiet: true });

try {
  // 1. Live flight: zero sync CPU gl.readPixels + zero-alloc DRS + fast-flight streaming + 5 km impostors + sampler budget.
  const live = await withPage({ width: 1280, height: 720 }, async ({ send, evaluate, waitFor, sleep, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=${SEED}&mode=fly&quality=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'boot');

    // Hook gl.readPixels, gl.createTexture, and record per-frame streaming stats over real-time flight.
    await evaluate(`(() => {
      const D = __fernweh.debug, r = D.renderer, gl = r.gl;
      const origRead = gl.readPixels.bind(gl);
      const origCreateTex = gl.createTexture.bind(gl);
      window.__aaa = {
        frames: 0,
        syncReads: 0,
        asyncReads: 0,
        texCreated: 0,
        errors: 0,
        ringSamples: [],
        maxTrees: 0,
        speeds: [],
      };
      gl.readPixels = function(...args) {
        const pbo = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
        if (pbo) __aaa.asyncReads++;
        else __aaa.syncReads++;
        return origRead(...args);
      };
      gl.createTexture = function(...args) {
        __aaa.texCreated++;
        return origCreateTex(...args);
      };
      // Move to the coastal forest corridor BEFORE starting live flight counters so teleport setup isn't counted.
      __fernweh.teleport({ x: 800, y: 120, z: -2600, yaw: 0.35, pitch: -0.02, speed: 95 });
      __fernweh.input.hold('flap');
      window.__aaa.started = false;
      const origRender = r.render.bind(r);
      r.render = (view) => {
        origRender(view);
        __aaa.frames++;
        // Zero sync read counter after the first 5 post-teleport settle frames so only real-time flight is measured.
        if (__aaa.frames === 5) { __aaa.syncReads = 0; __aaa.asyncReads = 0; __aaa.started = true; }
        if (gl.getError()) __aaa.errors++;
        const veg = D.plants;
        if (veg) {
          __aaa.maxTrees = Math.max(__aaa.maxTrees, veg.stats.trees || 0);
          __aaa.speeds.push(D.flight.state.speed || 0);
          if (__aaa.frames >= 60) {
            __aaa.ringSamples.push(veg.rings.map((ring) => ({
              wanted: ring.wanted.length,
              missing: ring.missing.length,
            })));
          }
        }
      };
      return true;
    })()`);

    await sleep(4500);

    // Measure zero-alloc DRS scaling across 1.0 -> 0.72 -> 0.58 -> 0.84 -> 1.0 while rendering live frames at each scale.
    const drs = await evaluate(`(async () => {
      const r = __fernweh.debug.renderer, gl = r.gl;
      const cW = gl.canvas.width, cH = gl.canvas.height;
      const texBefore = __aaa.texCreated;
      const errBefore = __aaa.errors;
      const scales = [];
      const waitFrames = (n) => new Promise((resolve) => {
        const start = __aaa.frames;
        const tick = () => (__aaa.frames - start >= n ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      });
      for (const s of [0.72, 0.58, 0.84, 1.0]) {
        r.setScale(s);
        await waitFrames(2);
        scales.push({ s, uv: [...r.post.uvScale], w: r.width, h: r.height });
      }
      const texAfterDrs = __aaa.texCreated;
      const drsErrors = __aaa.errors - errBefore;
      const canvasSame = gl.canvas.width === cW && gl.canvas.height === cH;
      // Failing control: real full resize must allocate textures.
      r.resize(cW - 16, cH - 16);
      const texAfterResize = __aaa.texCreated;
      r.resize(cW, cH);
      return {
        drsAllocs: texAfterDrs - texBefore,
        drsErrors,
        resizeAllocs: texAfterResize - texAfterDrs,
        canvasSame,
        minUv: scales[1].uv[0],
        restoredUv: scales[3].uv[0],
      };
    })()`);

    // Capture live sync readPixels count before triggering the failing control.
    const flightMetrics = await evaluate(`(() => {
      __fernweh.input.releaseAll();
      const D = __fernweh.debug, r = D.renderer, land = D.land, veg = D.plants, gl = r.gl;
      const liveSyncReads = __aaa.syncReads;
      const liveAsyncReads = __aaa.asyncReads;
      const liveFrames = __aaa.frames;
      const liveErrors = __aaa.errors;
      const maxTrees = __aaa.maxTrees;

      // Failing control for sync readPixels: explicit synchronous terrain query.
      land.query([[0, 0]], 0);
      const controlSyncReads = __aaa.syncReads - liveSyncReads;

      // Aggregate fast-flight streaming missing ratios per ring.
      const n = __aaa.ringSamples.length;
      const ringMiss = [];
      if (n > 0) {
        const count = __aaa.ringSamples[0].length;
        for (let k = 0; k < count; k++) {
          let w = 0, m = 0;
          for (let i = 0; i < n; i++) { w += __aaa.ringSamples[i][k].wanted; m += __aaa.ringSamples[i][k].missing; }
          ringMiss.push({ wanted: w, missing: m, ratio: w ? m / w : 0 });
        }
      }

      // Failing control for streaming: instant 25 km teleport without letting PBO batches stream.
      __fernweh.teleport({ x: 26000, y: 120, z: 24000, yaw: 0, pitch: 0, speed: 60 });
      const cam = D.flight.state.pos;
      const beforeMiss = veg.rings.slice(0, 4).map((ring) => {
        const size = ring.n * ring.cell;
        const cx = Math.floor(cam[0] / size), cz = Math.floor(cam[2] / size);
        let uncached = 0, total = 0;
        for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
          total++;
          const row = ring.cache.rows.get(cz + dz);
          if (!row || !row.get(cx + dx)?.data) uncached++;
        }
        return uncached / total;
      });
      const teleportMiss = beforeMiss.reduce((a, b) => a + b, 0) / beforeMiss.length;

      // Terrain 24 km horizon shadow & static AO verification (measured against level-0 single-level span control).
      const topL = land.shadeTargets.length - 1;
      const l0Span = land.clip[2] > 0 ? 1 / land.clip[2] : 0;
      const shadeSpan = land.shade && land.clip[topL * 4 + 2] > 0 ? 1 / land.clip[topL * 4 + 2] : 0;
      const shadeShaders = gl.getAttachedShaders(land.bake.prog) || [];
      const shadeFsSrc = shadeShaders.map((sh) => gl.getShaderSource(sh) || '').join('\\n');
      const reachMatch = shadeFsSrc.match(/t\\s*>\\s*(\\d+(?:\\.\\d+)?)/);
      const shadeMarchReach = reachMatch ? Number(reachMatch[1]) : 0;
      const hasStaticAo = !!land.skyAo && !!land.aoBake;

      // Inspect active sampler counts across all core rendering programs (including octahedral tree impostors).
      const progs = [
        r.ground.program,
        r.composite,
        r.sky.programs.env, r.sky.programs.ambient,
        r.clouds.march, r.clouds.steady, r.clouds.join,
        r.gtao.aoProg, r.gtao.blurProg,
        r.froxels.scatterProg, r.froxels.integrateProg,
        r.post.programs.taa, r.post.programs.down, r.post.programs.up, r.post.programs.adapt, r.post.programs.final,
        veg.nearTree, veg.tree, veg.grass, veg.grassCoarse, veg.depth,
        veg.impostors?.program,
      ].filter(Boolean);
      const samplerTypes = new Set([
        gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY,
        gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY_SHADOW, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D,
      ]);
      const countSamplers = (prog) => {
        const num = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
        let count = 0;
        for (let i = 0; i < num; i++) {
          const info = gl.getActiveUniform(prog, i);
          if (info && samplerTypes.has(info.type)) count += info.size;
        }
        return count;
      };
      const samplerCounts = progs.map((p) => ({ name: p.name, samplers: countSamplers(p.prog) }));
      const impostorChecked = samplerCounts.some((s) => s.name === 'tree-impostor');
      const maxSamplers = Math.max(...samplerCounts.map((s) => s.samplers));
      const worstProg = samplerCounts.find((s) => s.samplers === maxSamplers);

      // Real failing control for sampler-budget check: compile a 16-sampler program and confirm countSamplers catches it.
      let controlSamplers = 0;
      const vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, '#version 300 es\\nvoid main(){gl_Position=vec4(0.0,0.0,0.0,1.0);}');
      gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      const decls = Array.from({ length: 16 }, (_, i) => 'uniform sampler2D uS' + i + ';').join('\\n');
      const sum = Array.from({ length: 16 }, (_, i) => 'texture(uS' + i + ', vec2(0.5)).r').join('+');
      gl.shaderSource(fs, '#version 300 es\\nprecision highp float;\\n' + decls + '\\nout vec4 o;void main(){o=vec4(' + sum + ');}');
      gl.compileShader(fs);
      const probeProg = gl.createProgram();
      gl.attachShader(probeProg, vs);
      gl.attachShader(probeProg, fs);
      gl.linkProgram(probeProg);
      if (gl.getProgramParameter(probeProg, gl.LINK_STATUS)) controlSamplers = countSamplers(probeProg);
      gl.deleteProgram(probeProg);
      gl.deleteShader(vs);
      gl.deleteShader(fs);

      const avgSpeed = __aaa.speeds.length ? __aaa.speeds.reduce((a, b) => a + b, 0) / __aaa.speeds.length : 0;
      const impOuter = Math.max(...veg.rings.filter((x) => x.impostor).map((x) => x.outer), 0);
      return {
        liveSyncReads, liveAsyncReads, liveFrames, liveErrors, controlSyncReads,
        maxTrees, avgSpeed, ringMiss, teleportMiss,
        l0Span, shadeSpan, shadeMarchReach, hasStaticAo, impOuter, hasImpostors: !!veg.impostors,
        impostorChecked, maxSamplers, worstProg, controlSamplers, samplerCounts,
        glErr: gl.getError(),
      };
    })()`);

    const warnings = logs.filter((l) => /^(warning|error).*(WebGL|GL_|READ-usage)/.test(l));
    return { drs, m: flightMetrics, warnings };
  });

  const { drs, m, warnings } = live;

  // Claim 1: Zero synchronous CPU gl.readPixels in live flight.
  claim(
    'zero live synchronous gl.readPixels calls',
    m.liveFrames >= 60 && m.liveSyncReads === 0 && m.liveErrors === 0 && warnings.length === 0,
    m.controlSyncReads === 0,
    `${m.liveSyncReads} sync / ${m.liveAsyncReads} async PBO reads over ${m.liveFrames} live frames, control caught ${m.controlSyncReads} sync read`
  );

  // Claim 2: Zero-allocation viewport-only DRS while actively rendering frames.
  claim(
    'zero-allocation dynamic resolution scaling',
    drs.drsAllocs === 0 && drs.drsErrors === 0 && drs.canvasSame && Math.abs(drs.minUv - 0.58) < 0.02 && Math.abs(drs.restoredUv - 1.0) < 0.01,
    drs.resizeAllocs === 0,
    `${drs.drsAllocs} allocs / ${drs.drsErrors} GL errs across 4 rendered DRS steps (uv ${drs.minUv.toFixed(2)} -> ${drs.restoredUv.toFixed(2)}, canvas stable), control resize allocated ${drs.resizeAllocs} textures`
  );

  // Claim 3: High-speed flight streaming continuity across all rings.
  const r01Miss = Math.max(m.ringMiss[0]?.ratio ?? 1, m.ringMiss[1]?.ratio ?? 1);
  const r23Miss = Math.max(m.ringMiss[2]?.ratio ?? 1, m.ringMiss[3]?.ratio ?? 1);
  claim(
    'fast-flight vegetation streaming continuity',
    m.avgSpeed >= 75 && r01Miss < 0.03 && r23Miss < 0.06,
    m.teleportMiss < 0.5,
    `avg ${m.avgSpeed.toFixed(0)} m/s, 3D rings miss ${(r01Miss * 100).toFixed(1)}%, impostor rings miss ${(r23Miss * 100).toFixed(1)}%; un-streamed teleport control ${(m.teleportMiss * 100).toFixed(0)}% missing`
  );

  // Claim 4: 24 km terrain horizon shadow reach + static AO split.
  const shadeOk = m.hasStaticAo && m.shadeMarchReach >= 24000 && m.shadeSpan >= 24000;
  const controlLevel0Only = m.l0Span >= 20000;
  claim(
    '24 km terrain horizon shadow reach & static AO split',
    shadeOk,
    controlLevel0Only,
    `static AO ${m.hasStaticAo}, march reach ${(m.shadeMarchReach / 1000).toFixed(1)} km over ${(m.shadeSpan / 1000).toFixed(1)} km clipmap (level-0 control ${(m.l0Span / 1000).toFixed(2)} km fails)`
  );

  // Claim 5: 5 km octahedral tree impostors + <= 15 active samplers across every program.
  const impAndBudgetOk = m.hasImpostors && m.impostorChecked && m.impOuter >= 4800 && m.maxTrees >= 6000 && m.maxSamplers <= 15 && m.glErr === 0;
  const controlOverBudget = m.controlSamplers > 0 ? m.controlSamplers <= 15 : true;
  claim(
    '5 km octahedral impostors & <= 15 active sampler budget',
    impAndBudgetOk,
    controlOverBudget,
    `impostors reach ${(m.impOuter / 1000).toFixed(1)} km (${m.maxTrees} peak trees, impostor checked=${m.impostorChecked}), max active samplers ${m.maxSamplers}/15 (${m.worstProg?.name}), 16-sampler control=${m.controlSamplers}, GL ${m.glErr}`
  );

  // Claim 6: ?sandbox=1 / ?edits=1 edited terrain & planting shaders compile, render cleanly, and stay <= 15 samplers.
  const sandbox = await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: `${server.url}index.html?seed=${SEED}&sandbox=1&paused=1` });
    await waitFor('window.__fernweh && window.__fernweh.ready', 'sandbox-boot');
    const info = await evaluate(`(() => {
      const D = __fernweh.debug, r = D.renderer, gl = r.gl;
      __fernweh.step(2);
      const markedOk = !!r.ground.programMarked && !!gl.getProgramParameter(r.ground.programMarked.prog, gl.LINK_STATUS);
      const sowOk = !!D.plants.sowMarked && !!gl.getProgramParameter(D.plants.sowMarked.prog, gl.LINK_STATUS);
      const genOk = !!D.land.genEdited && !!gl.getProgramParameter(D.land.genEdited.prog, gl.LINK_STATUS);
      const samplerTypes = new Set([
        gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY,
        gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY_SHADOW,
      ]);
      const countSamplers = (prog) => {
        const num = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
        let count = 0;
        for (let i = 0; i < num; i++) {
          const u = gl.getActiveUniform(prog, i);
          if (u && samplerTypes.has(u.type)) count += u.size;
        }
        return count;
      };
      const markedSamplers = markedOk ? countSamplers(r.ground.programMarked.prog) : 99;
      // Failing control: an undeclared identifier inside a fragment shader must fail compilation.
      const badFs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(badFs, '#version 300 es\\nprecision highp float;out vec4 o;void main(){o=vec4(strata);}');
      gl.compileShader(badFs);
      const badCompiled = !!gl.getShaderParameter(badFs, gl.COMPILE_STATUS);
      gl.deleteShader(badFs);
      return { markedOk, sowOk, genOk, markedSamplers, badCompiled, glErr: gl.getError() };
    })()`);
    const errs = logs.filter((l) => /^error\b/i.test(l));
    return { ...info, errs };
  });
  claim(
    '?sandbox & ?edits marked shaders compile and render',
    sandbox.markedOk && sandbox.sowOk && sandbox.genOk && sandbox.markedSamplers <= 15 && sandbox.glErr === 0 && sandbox.errs.length === 0,
    sandbox.badCompiled,
    `terrain-marked=${sandbox.markedOk} (${sandbox.markedSamplers}/15 samplers), planting-marked=${sandbox.sowOk}, terrain-gen-edited=${sandbox.genOk}, errs=${sandbox.errs.length}, GL ${sandbox.glErr}`
  );
} finally {
  await server.close();
}

console.log(`${results.filter(Boolean).length}/${results.length} AAA quality checks passed`);
if (results.some((ok) => !ok)) process.exitCode = 1;
