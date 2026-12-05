// Where a frame's time goes, for judging (docs/mobile.md). Asleep until asked for: ?perf=1, or
// __fernweh.probe.enable(). Asleep it costs the loop one test of a flag each frame and the renderer
// one for each pass; awake it times the ticks, the drawing, each pass on the GPU where the browser
// allows it, counts the draw calls and triangles, and writes the lot in a corner twice a second.
const KEEP = 600;            // frames remembered: ten seconds at sixty a second
const LONG = 50;             // a frame this long, in ms, is a hitch

const sorted = (ring, n) => Array.from(ring.subarray(0, n)).sort((a, b) => a - b);
const at = (list, q) => (list.length ? list[Math.min(list.length - 1, Math.floor(list.length * q))] : 0);
const round = (v, places = 2) => Number(v.toFixed(places));

export function createProbe(gl, canvas) {
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const gaps = new Float32Array(KEEP), ticking = new Float32Array(KEEP), drawing = new Float32Array(KEEP), lag = new Float32Array(KEEP), ours = new Float32Array(KEEP);
  let count = 0, lags = 0, ticks = 0, last = null, since = 0, hitches = 0, worst = 0;
  let calls = 0, tris = 0, frames = 0;
  let heapWas = 0, made = 0;                   // bytes the heap grew by between frames: what was allocated
  let touched = 0, heard = 0;                  // when the oldest input not yet drawn was made, and when the page was told of it
  const gpu = new Map();                       // pass -> { sum, frames } in ms
  const cpu = new Map();                       // pass -> ms of script spent submitting it
  const drawn = new Map();                     // pass -> [calls, triangles]
  const waiting = [], spare = [];
  let open = null, section = null, sectionAt = 0;
  let box = null, shown = 0;

  const real = {};
  const COUNTED = {
    drawArrays: (mode, first, n) => [n, 1],
    drawElements: (mode, n) => [n, 1],
    drawArraysInstanced: (mode, first, n, k) => [n, k],
    drawElementsInstanced: (mode, n, type, offset, k) => [n, k],
  };
  // Counting wraps the four draw calls on this one context, and unwraps them again when it stops.
  function count_(on) {
    for (const name of Object.keys(COUNTED)) {
      if (!on) { delete gl[name]; continue; }
      real[name] = gl[name];
      gl[name] = function (mode, ...rest) {
        const [n, k] = COUNTED[name](mode, ...rest);
        const t = (mode === gl.TRIANGLES ? n / 3 : mode === gl.TRIANGLE_STRIP ? Math.max(0, n - 2) : 0) * k;
        calls++;
        tris += t;
        const d = drawn.get(section) || [0, 0];
        d[0]++;
        d[1] += t;
        drawn.set(section, d);
        return real[name].call(gl, mode, ...rest);
      };
    }
  }

  function closeSection(now) {
    if (section !== null) cpu.set(section, (cpu.get(section) || 0) + now - sectionAt);
    if (open) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      open = null;
    }
  }

  // Results come back a few frames late, and only once the page has returned to the browser.
  function collect() {
    while (waiting.length) {
      const w = waiting[0];
      if (!gl.getQueryParameter(w.q, gl.QUERY_RESULT_AVAILABLE)) break;
      waiting.shift();
      const ns = gl.getQueryParameter(w.q, gl.QUERY_RESULT);
      spare.push(w.q);
      if (gl.getParameter(timer.GPU_DISJOINT_EXT)) continue;
      const g = gpu.get(w.name) || { sum: 0, n: 0, frames: new Set() };
      g.sum += ns / 1e6;
      g.frames.add(w.frame);
      gpu.set(w.name, g);
    }
  }

  function reset() {
    count = lags = ticks = since = hitches = worst = calls = tris = frames = made = 0;
    last = null;
    gpu.clear();
    cpu.clear();
    drawn.clear();
    heapWas = performance.memory?.usedJSHeapSize || 0;
  }

  function report() {
    const g = sorted(gaps, Math.min(count, KEEP)), u = sorted(ticking, Math.min(count, KEEP)), d = sorted(drawing, Math.min(count, KEEP)), l = sorted(lag, Math.min(lags, KEEP)), o = sorted(ours, Math.min(lags, KEEP));
    const passes = {};
    let total = 0;
    for (const [name, v] of gpu) {
      const ms = v.sum / Math.max(1, v.frames.size);
      passes[name] = round(ms);
      total += ms;
    }
    const script = {}, work = {};
    for (const [name, ms] of cpu) script[name] = round(ms / Math.max(1, frames), 3);
    for (const [name, [c, t]] of drawn) if (name !== null) work[name] = [Math.round(c / Math.max(1, frames)), Math.round(t / Math.max(1, frames))];
    return {
      frames: count, seconds: round(since / 1000, 1), fps: count ? round(1000 / (since / count), 1) : 0,
      gap: { p50: round(at(g, 0.5), 1), p95: round(at(g, 0.95), 1), p99: round(at(g, 0.99), 1), worst: round(worst, 1) }, hitches,
      update: { p50: round(at(u, 0.5)), p95: round(at(u, 0.95)) }, draw: { p50: round(at(d, 0.5)), p95: round(at(d, 0.95)) },
      ticks: round(ticks / Math.max(1, count), 2),
      gpu: timer && gpu.size ? { total: round(total), passes } : null, script, work,
      calls: Math.round(calls / Math.max(1, frames)), triangles: Math.round(tris / Math.max(1, frames)),
      heap: performance.memory ? round(performance.memory.usedJSHeapSize / 1048576, 1) : null,
      garbage: performance.memory && since ? round(made / 1048576 / (since / 1000), 2) : null,     // MB allocated a second
      memory: { mb: round(gl.tally.bytes / 1048576, 1), textures: gl.tally.textures, buffers: gl.tally.buffers, programs: gl.tally.programs },
      // From a finger moving to its frame handed over; `ours` is the part after the browser told the page.
      touch: lags ? { p50: round(at(l, 0.5), 1), p95: round(at(l, 0.95), 1), ours: round(at(o, 0.5), 1), n: lags } : null,
      size: [canvas.width, canvas.height],
    };
  }

  function show() {
    const r = report();
    const top = r.gpu ? Object.entries(r.gpu.passes).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${v.toFixed(1)}`).join('  ') : 'no GPU timer here';
    box.textContent = [
      `${r.fps} fps   ${r.size.join('×')}   gap ${r.gap.p50} / ${r.gap.p95} / ${r.gap.p99} ms   ${r.hitches} hitches`,
      `ticks ${r.update.p50} ms × ${r.ticks}   draw ${r.draw.p50} ms   ${r.calls} calls   ${(r.triangles / 1000).toFixed(0)}k tris`,
      `gpu ${r.gpu ? r.gpu.total.toFixed(1) : '?'} ms   ${top}`,
      `${r.memory.mb} MB in ${r.memory.textures} textures${r.heap === null ? '' : `   heap ${r.heap} MB, ${r.garbage} MB/s`}${r.touch ? `   touch to frame ${r.touch.p50} / ${r.touch.p95} ms, ${r.touch.ours} ours` : ''}`,
    ].join('\n');
    reset();
  }

  const probe = {
    on: false,
    enable(on = true, { overlay = false } = {}) {
      if (on === probe.on) return;
      probe.on = on;
      count_(on);
      reset();
      if (on && overlay && !box) {
        box = document.createElement('pre');
        box.id = 'perf';
        document.getElementById('ui').append(box);
      }
      if (!on && box) {
        box.remove();
        box = null;
      }
    },
    reset,
    report,
    // An input arrived (its event's timeStamp): how long until a frame that could show it is handed over.
    input(stamp) {
      if (!probe.on || touched) return;
      touched = stamp;
      heard = performance.now();
    },
    // Called by the loop once a frame: when it began, the ticks it ran, and the ms spent in them and in drawing.
    frame(now, n, updateMs, drawMs) {
      const i = count % KEEP;
      if (last !== null) {
        const gap = now - last;
        gaps[i] = gap;
        ticking[i] = updateMs;
        drawing[i] = drawMs;
        since += gap;
        ticks += n;
        count++;
        if (gap > LONG) hitches++;
        worst = Math.max(worst, gap);
      }
      last = now;
      const end = performance.now();
      if (touched) {
        lag[lags % KEEP] = end - touched;
        ours[lags++ % KEEP] = end - heard;
        touched = 0;
      }
      const heap = performance.memory?.usedJSHeapSize || 0;
      if (heap > heapWas) made += heap - heapWas;
      heapWas = heap;
      if (box && end - shown > 500) {
        shown = end;
        show();
      }
    },
    // The renderer names each pass as it starts it; null ends the last.
    mark(name) {
      if (!probe.on) return;
      const now = performance.now();
      closeSection(now);
      section = name;
      sectionAt = now;
      if (name === null) {
        frames++;
        if (timer) collect();
        return;
      }
      if (timer && waiting.length < 400) {
        const q = spare.pop() || gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
        open = q;
        waiting.push({ q, name, frame: frames });
      }
    },
    // Wait for the GPU's answers still outstanding (they need the page to yield first).
    async settle(ms = 400) {
      const t0 = performance.now();
      while (timer && waiting.length && performance.now() - t0 < ms) {
        await new Promise((r) => setTimeout(r, 8));
        collect();
      }
    },
  };
  return probe;
}
