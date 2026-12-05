// Opt-in instrumentation (?profile=1). Normal play never imports this module.
export function createProfile(gl) {
  const limit = 1200;
  const samples = new Array(limit);
  let frames = 0, previous = null, touch = null, calls = 0, triangles = 0;
  let simulation = 0, ticks = 0;
  let textures = 0, programs = 0;
  let readyMs = null;

  function observe(name, count) {
    const original = gl[name].bind(gl);
    gl[name] = (...args) => {
      const result = original(...args);
      count(args, result);
      return result;
    };
  }
  // All world geometry and fullscreen passes in this renderer use TRIANGLES.
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    observe(name, (args) => {
      calls++;
      if (args[0] !== gl.TRIANGLES) return;
      const elements = name.startsWith('drawElements');
      const count = args[elements ? 1 : 2];
      const instances = name.endsWith('Instanced') ? args[elements ? 4 : 3] : 1;
      triangles += Math.floor(count / 3) * instances;
    });
  }
  observe('createTexture', (_, handle) => { if (handle) textures++; });
  observe('deleteTexture', ([handle]) => { if (handle) textures--; });
  observe('createProgram', (_, handle) => { if (handle) programs++; });
  observe('deleteProgram', ([handle]) => { if (handle) programs--; });

  const pointer = (e) => {
    if (e.pointerType === 'touch' && touch === null) touch = e.timeStamp;
  };
  addEventListener('pointerdown', pointer, { capture: true, passive: true });
  addEventListener('pointermove', pointer, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    previous = touch = null;
  });

  function stats(numbers) {
    if (!numbers.length) return null;
    numbers.sort((a, b) => a - b);
    const percentile = (p) => Math.round(numbers[Math.ceil(numbers.length * p) - 1] * 100) / 100;
    return { samples: numbers.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: percentile(1) };
  }

  return {
    ready() { readyMs = performance.now(); calls = triangles = 0; },
    wrapUpdate(update) {
      return dt => {
        const start = performance.now();
        update(dt);
        simulation += performance.now() - start;
        ticks++;
      };
    },
    wrapDraw(draw) {
      return (alpha, dt, immediate, rafTime) => {
        const start = performance.now();
        draw(alpha, dt, immediate);
        const end = performance.now();
        samples[frames++ % limit] = {
          gap: previous === null || rafTime === undefined ? null : rafTime - previous,
          simulation, ticks, submit: end - start, calls, triangles, touch: touch === null ? null : end - touch,
        };
        previous = rafTime ?? null;
        calls = triangles = simulation = ticks = 0;
        touch = null;
      };
    },
    reset() {
      frames = calls = triangles = simulation = ticks = 0;
      previous = touch = null;
      samples.fill(undefined);
    },
    report() {
      const rows = samples.filter(Boolean);
      const metric = (key) => stats(rows.map((r) => r[key]).filter((v) => v !== null));
      const gaps = rows.map((r) => r.gap).filter((v) => v !== null);
      const elapsed = gaps.reduce((a, b) => a + b, 0);
      return {
        readyMs, frames: rows.length, fps: elapsed > 0 ? +(gaps.length * 1000 / elapsed).toFixed(1) : null,
        frameMs: stats(gaps), simulationMs: metric('simulation'), ticksPerDraw: metric('ticks'),
        drawSubmissionMs: metric('submit'), drawCalls: metric('calls'),
        submittedTriangles: metric('triangles'), touchToSubmissionMs: metric('touch'),
        textures, programs, jsHeapBytes: performance.memory?.usedJSHeapSize ?? null,
        size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      };
    },
  };
}
