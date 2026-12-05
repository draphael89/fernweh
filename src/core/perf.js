// Zero-overhead performance telemetry, WebGL2 call counters, boot timings,
// touch-to-frame latency, and optional corner dev overlay (?perf=1).
// When disabled, no GL methods are wrapped, no listeners are registered,
// no DOM nodes are created, and no per-frame work or allocations occur.

const FRAME_WINDOW = 240;
const INPUT_WINDOW = 64;
const OVERLAY_INTERVAL_MS = 250;

function round(v, d = 2) {
  const m = 10 ** d;
  return Math.round(v * m) / m;
}

function summarizeRing(ring, count, scratch) {
  if (count === 0) {
    return { count: 0, mean: 0, min: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  }
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const v = ring[i];
    scratch[i] = v;
    sum += v;
  }
  const view = scratch.subarray(0, count);
  view.sort();
  const at = (q) => view[Math.min(count - 1, Math.floor(count * q))];
  return {
    count,
    mean: round(sum / count),
    min: round(view[0]),
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    p99: round(at(0.99)),
    max: round(view[count - 1]),
  };
}

export function createPerfMonitor({ enabled: startEnabled = false, overlay: startOverlay = false } = {}) {
  let enabled = false;
  let overlayOn = false;
  let overlayEl = null;
  let lastOverlayAt = 0;

  let glRef = null;
  let glWrapped = false;
  let originals = null;
  let canvasReader = null;

  // Boot phase timestamps (recorded once during boot, zero per-frame cost).
  const bootStart = performance.now();
  let lastMarkAt = bootStart;
  const bootPhases = {};
  let bootTotalMs = 0;

  // Pre-allocated frame timing ring buffers (used only when enabled).
  const frameRing = new Float64Array(FRAME_WINDOW);
  const frameScratch = new Float64Array(FRAME_WINDOW);
  let frameHead = 0;
  let frameCount = 0;
  let totalFrames = 0;
  let jank20 = 0;
  let jank33 = 0;

  // Pre-allocated touch/pointer-to-frame latency ring buffer.
  const inputRing = new Float64Array(INPUT_WINDOW);
  const inputScratch = new Float64Array(INPUT_WINDOW);
  let inputHead = 0;
  let inputCount = 0;
  let inputTotal = 0;
  let pendingInputAt = 0;
  let lastInputMs = 0;
  let inputListening = false;

  // Live GL resource sets & cumulative shader compile stats.
  const textures = new Set();
  const buffers = new Set();
  const programs = new Set();
  const programTimings = [];
  let shaderCompiles = 0;
  let programLinks = 0;
  let shaderCompileMs = 0;

  // Current WebGL state for switch detection.
  let curProgram = null;
  let curDrawFb = null;
  let curReadFb = null;

  // Active frame counters (reset in beginRender, latched in endRender).
  let curDrawCalls = 0;
  let curInstancedDraws = 0;
  let curTriangles = 0;
  let curProgramSwitches = 0;
  let curProgramBinds = 0;
  let curFboBinds = 0;
  let curFboSwitches = 0;
  let curReadPixels = 0;

  // Latched most-recent frame GL stats (mutated in place, zero allocation).
  const lastGL = {
    drawCalls: 0,
    instancedDraws: 0,
    triangles: 0,
    programSwitches: 0,
    programBinds: 0,
    fboBinds: 0,
    fboSwitches: 0,
    readPixels: 0,
  };

  // Running sums across rendered frames since last reset.
  const sumGL = {
    frames: 0,
    drawCalls: 0,
    instancedDraws: 0,
    triangles: 0,
    programSwitches: 0,
    fboBinds: 0,
    readPixels: 0,
  };

  const onInputDown = () => {
    if (pendingInputAt === 0) pendingInputAt = performance.now();
  };

  function startInputListeners() {
    if (inputListening || typeof addEventListener !== 'function') return;
    addEventListener('pointerdown', onInputDown, { passive: true, capture: true });
    addEventListener('touchstart', onInputDown, { passive: true, capture: true });
    inputListening = true;
  }

  function stopInputListeners() {
    if (!inputListening || typeof removeEventListener !== 'function') return;
    removeEventListener('pointerdown', onInputDown, { capture: true });
    removeEventListener('touchstart', onInputDown, { capture: true });
    inputListening = false;
    pendingInputAt = 0;
  }

  function wrapGL(gl) {
    if (!gl || glWrapped) return;
    const proto = Object.getPrototypeOf(gl);
    const TRIANGLES = gl.TRIANGLES;
    const TRIANGLE_STRIP = gl.TRIANGLE_STRIP;
    const TRIANGLE_FAN = gl.TRIANGLE_FAN;
    const FRAMEBUFFER = gl.FRAMEBUFFER;
    const DRAW_FRAMEBUFFER = gl.DRAW_FRAMEBUFFER;
    const READ_FRAMEBUFFER = gl.READ_FRAMEBUFFER;
    const COMPILE_STATUS = gl.COMPILE_STATUS;
    const LINK_STATUS = gl.LINK_STATUS;

    const orig = {
      drawArrays: proto.drawArrays,
      drawElements: proto.drawElements,
      drawArraysInstanced: proto.drawArraysInstanced,
      drawElementsInstanced: proto.drawElementsInstanced,
      drawRangeElements: proto.drawRangeElements,
      useProgram: proto.useProgram,
      bindFramebuffer: proto.bindFramebuffer,
      deleteFramebuffer: proto.deleteFramebuffer,
      createTexture: proto.createTexture,
      deleteTexture: proto.deleteTexture,
      createBuffer: proto.createBuffer,
      deleteBuffer: proto.deleteBuffer,
      createProgram: proto.createProgram,
      deleteProgram: proto.deleteProgram,
      compileShader: proto.compileShader,
      getShaderParameter: proto.getShaderParameter,
      linkProgram: proto.linkProgram,
      getProgramParameter: proto.getProgramParameter,
      readPixels: proto.readPixels,
    };
    originals = orig;

    const addTriangles = (mode, count, instances) => {
      if (count <= 0 || instances <= 0) return;
      if (mode === TRIANGLES) curTriangles += ((count / 3) | 0) * instances;
      else if (mode === TRIANGLE_STRIP || mode === TRIANGLE_FAN) curTriangles += (count > 2 ? count - 2 : 0) * instances;
    };

    gl.drawArrays = function drawArrays(mode, first, count) {
      curDrawCalls++;
      addTriangles(mode, count, 1);
      return orig.drawArrays.call(this, mode, first, count);
    };
    gl.drawElements = function drawElements(mode, count, type, offset) {
      curDrawCalls++;
      addTriangles(mode, count, 1);
      return orig.drawElements.call(this, mode, count, type, offset);
    };
    gl.drawArraysInstanced = function drawArraysInstanced(mode, first, count, instanceCount) {
      curDrawCalls++;
      curInstancedDraws++;
      addTriangles(mode, count, instanceCount);
      return orig.drawArraysInstanced.call(this, mode, first, count, instanceCount);
    };
    gl.drawElementsInstanced = function drawElementsInstanced(mode, count, type, offset, instanceCount) {
      curDrawCalls++;
      curInstancedDraws++;
      addTriangles(mode, count, instanceCount);
      return orig.drawElementsInstanced.call(this, mode, count, type, offset, instanceCount);
    };
    if (orig.drawRangeElements) {
      gl.drawRangeElements = function drawRangeElements(mode, start, end, count, type, offset) {
        curDrawCalls++;
        addTriangles(mode, count, 1);
        return orig.drawRangeElements.call(this, mode, start, end, count, type, offset);
      };
    }
    gl.useProgram = function useProgram(p) {
      curProgramBinds++;
      if (p !== curProgram) {
        curProgram = p;
        curProgramSwitches++;
      }
      return orig.useProgram.call(this, p);
    };
    gl.bindFramebuffer = function bindFramebuffer(target, fb) {
      curFboBinds++;
      if (target === FRAMEBUFFER) {
        if (curDrawFb !== fb || curReadFb !== fb) curFboSwitches++;
        curDrawFb = fb;
        curReadFb = fb;
      } else if (target === DRAW_FRAMEBUFFER) {
        if (curDrawFb !== fb) curFboSwitches++;
        curDrawFb = fb;
      } else if (target === READ_FRAMEBUFFER) {
        if (curReadFb !== fb) curFboSwitches++;
        curReadFb = fb;
      }
      return orig.bindFramebuffer.call(this, target, fb);
    };
    gl.deleteFramebuffer = function deleteFramebuffer(fb) {
      if (fb) {
        if (curDrawFb === fb) curDrawFb = null;
        if (curReadFb === fb) curReadFb = null;
      }
      return orig.deleteFramebuffer.call(this, fb);
    };
    gl.createTexture = function createTexture() {
      const t = orig.createTexture.call(this);
      if (t) textures.add(t);
      return t;
    };
    gl.deleteTexture = function deleteTexture(t) {
      if (t) textures.delete(t);
      return orig.deleteTexture.call(this, t);
    };
    gl.createBuffer = function createBuffer() {
      const b = orig.createBuffer.call(this);
      if (b) buffers.add(b);
      return b;
    };
    gl.deleteBuffer = function deleteBuffer(b) {
      if (b) buffers.delete(b);
      return orig.deleteBuffer.call(this, b);
    };
    gl.createProgram = function createProgram() {
      const p = orig.createProgram.call(this);
      if (p) programs.add(p);
      return p;
    };
    gl.deleteProgram = function deleteProgram(p) {
      if (p) {
        programs.delete(p);
        if (curProgram === p) curProgram = null;
      }
      return orig.deleteProgram.call(this, p);
    };
    gl.compileShader = function compileShader(sh) {
      shaderCompiles++;
      const t0 = performance.now();
      const res = orig.compileShader.call(this, sh);
      shaderCompileMs += performance.now() - t0;
      return res;
    };
    gl.getShaderParameter = function getShaderParameter(sh, pname) {
      if (pname === COMPILE_STATUS) {
        const t0 = performance.now();
        const res = orig.getShaderParameter.call(this, sh, pname);
        shaderCompileMs += performance.now() - t0;
        return res;
      }
      return orig.getShaderParameter.call(this, sh, pname);
    };
    gl.linkProgram = function linkProgram(p) {
      programLinks++;
      const t0 = performance.now();
      const res = orig.linkProgram.call(this, p);
      shaderCompileMs += performance.now() - t0;
      return res;
    };
    gl.getProgramParameter = function getProgramParameter(p, pname) {
      if (pname === LINK_STATUS) {
        const t0 = performance.now();
        const res = orig.getProgramParameter.call(this, p, pname);
        shaderCompileMs += performance.now() - t0;
        return res;
      }
      return orig.getProgramParameter.call(this, p, pname);
    };
    gl.readPixels = function readPixels(x, y, w, h, fmt, type, dst) {
      curReadPixels++;
      if (arguments.length === 7) return orig.readPixels.call(this, x, y, w, h, fmt, type, dst);
      return orig.readPixels.apply(this, arguments);
    };

    gl.__perf = api;
    glWrapped = true;
  }

  function unwrapGL() {
    if (!glRef || !glWrapped) return;
    if (originals) {
      for (const key of Object.keys(originals)) delete glRef[key];
    }
    delete glRef.__perf;
    originals = null;
    glWrapped = false;
  }

  function mountOverlay() {
    if (overlayEl || typeof document === 'undefined' || !document.body) return;
    const el = document.createElement('pre');
    el.id = 'perf-overlay';
    el.style.cssText = [
      'position:fixed',
      'top:max(8px,env(safe-area-inset-top,0px))',
      'left:max(8px,env(safe-area-inset-left,0px))',
      'z-index:9999',
      'margin:0',
      'padding:5px 7px',
      'pointer-events:none',
      'user-select:none',
      '-webkit-user-select:none',
      'background:rgba(10,15,24,0.74)',
      'border:1px solid rgba(255,244,224,0.2)',
      'border-radius:6px',
      'color:#e8edf5',
      'font:10px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
      'white-space:pre',
      'font-variant-numeric:tabular-nums',
      'text-shadow:0 1px 2px rgba(0,0,0,0.8)',
    ].join(';');
    document.body.appendChild(el);
    overlayEl = el;
    renderOverlay(true);
  }

  function unmountOverlay() {
    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
  }

  function readMemory() {
    const m = performance.memory;
    if (!m) return null;
    const mb = 1048576;
    return {
      usedMB: round(m.usedJSHeapSize / mb, 1),
      totalMB: round(m.totalJSHeapSize / mb, 1),
      limitMB: round(m.jsHeapSizeLimit / mb, 1),
    };
  }

  function readCanvas() {
    if (canvasReader) return canvasReader();
    return null;
  }

  function renderOverlay(force = false) {
    if (!overlayOn) return;
    if (!overlayEl) mountOverlay();
    if (!overlayEl) return;
    const now = performance.now();
    if (!force && now - lastOverlayAt < OVERLAY_INTERVAL_MS) return;
    lastOverlayAt = now;

    const f = summarizeRing(frameRing, frameCount, frameScratch);
    const fps = f.mean > 0 ? round(1000 / f.mean, 1) : 0;
    const inp = summarizeRing(inputRing, inputCount, inputScratch);
    const mem = readMemory();
    const cv = readCanvas();
    const triK = (lastGL.triangles / 1000).toFixed(1);
    const inpStr = inp.count > 0 ? `${lastInputMs.toFixed(1)} (p95 ${inp.p95}) ms` : '--';
    const memStr = mem ? `${mem.usedMB} MB` : 'n/a';
    const cvStr = cv ? `${cv.width}x${cv.height} dpr ${round(cv.dpr, 2)} q ${round(cv.quality, 2)} rsz ${cv.resizes}` : '--';

    overlayEl.textContent =
      `FPS ${fps.toFixed(1)} | p50 ${f.p50} p95 ${f.p95} p99 ${f.p99} max ${f.max} ms\n` +
      `Jank >20ms:${jank20} >33ms:${jank33} | Inp ${inpStr}\n` +
      `GL dc ${lastGL.drawCalls} (inst ${lastGL.instancedDraws}) tri ${triK}k | prog ${lastGL.programSwitches} fbo ${lastGL.fboBinds}\n` +
      `Res tex ${textures.size} buf ${buffers.size} prog ${programs.size} | shdr ${shaderCompiles} (${Math.round(shaderCompileMs)}ms)\n` +
      `Buf ${cvStr} | Heap ${memStr} | Boot ${Math.round(bootTotalMs)}ms`;
  }

  function resetRenderStats() {
    sumGL.frames = 0;
    sumGL.drawCalls = 0;
    sumGL.instancedDraws = 0;
    sumGL.triangles = 0;
    sumGL.programSwitches = 0;
    sumGL.fboBinds = 0;
    sumGL.readPixels = 0;
  }

  function reset() {
    frameHead = 0;
    frameCount = 0;
    totalFrames = 0;
    jank20 = 0;
    jank33 = 0;
    inputHead = 0;
    inputCount = 0;
    inputTotal = 0;
    pendingInputAt = 0;
    lastInputMs = 0;
    resetRenderStats();
  }

  const api = {
    get enabled() { return enabled; },
    get overlay() { return overlayOn; },

    mark(phase) {
      const now = performance.now();
      const atMs = round(now - bootStart, 1);
      const durMs = round(now - lastMarkAt, 1);
      lastMarkAt = now;
      bootPhases[phase] = { atMs, durMs };
      bootTotalMs = atMs;
      if (enabled && overlayOn && phase === 'ready') renderOverlay(true);
    },

    attachGL(gl) {
      glRef = gl;
      if (enabled) wrapGL(gl);
    },

    bindCanvas(reader) {
      canvasReader = reader;
    },

    enable({ overlay } = {}) {
      enabled = true;
      if (glRef) wrapGL(glRef);
      startInputListeners();
      if (overlay !== undefined) overlayOn = !!overlay;
      if (overlayOn) mountOverlay();
      return api;
    },

    disable() {
      enabled = false;
      overlayOn = false;
      unwrapGL();
      stopInputListeners();
      unmountOverlay();
      return api;
    },

    setOverlay(on) {
      overlayOn = !!on;
      if (overlayOn && enabled) mountOverlay();
      else unmountOverlay();
      return api;
    },

    reset,
    resetRenderStats,

    recordProgram(name, ms) {
      programTimings.push({ name, ms: round(ms, 2) });
    },

    beginRender() {
      curDrawCalls = 0;
      curInstancedDraws = 0;
      curTriangles = 0;
      curProgramSwitches = 0;
      curProgramBinds = 0;
      curFboBinds = 0;
      curFboSwitches = 0;
      curReadPixels = 0;
    },

    endRender() {
      lastGL.drawCalls = curDrawCalls;
      lastGL.instancedDraws = curInstancedDraws;
      lastGL.triangles = curTriangles;
      lastGL.programSwitches = curProgramSwitches;
      lastGL.programBinds = curProgramBinds;
      lastGL.fboBinds = curFboBinds;
      lastGL.fboSwitches = curFboSwitches;
      lastGL.readPixels = curReadPixels;

      sumGL.frames++;
      sumGL.drawCalls += curDrawCalls;
      sumGL.instancedDraws += curInstancedDraws;
      sumGL.triangles += curTriangles;
      sumGL.programSwitches += curProgramSwitches;
      sumGL.fboBinds += curFboBinds;
      sumGL.readPixels += curReadPixels;
    },

    onFrameEnd(now, rawMs) {
      if (rawMs > 0) {
        frameRing[frameHead] = rawMs;
        frameHead = (frameHead + 1) % FRAME_WINDOW;
        if (frameCount < FRAME_WINDOW) frameCount++;
        totalFrames++;
        if (rawMs > 20) jank20++;
        if (rawMs > 33.333) jank33++;
      }
      if (pendingInputAt > 0) {
        const lat = performance.now() - pendingInputAt;
        pendingInputAt = 0;
        if (lat >= 0 && lat < 2000) {
          lastInputMs = lat;
          inputRing[inputHead] = lat;
          inputHead = (inputHead + 1) % INPUT_WINDOW;
          if (inputCount < INPUT_WINDOW) inputCount++;
          inputTotal++;
        }
      }
      if (overlayOn) renderOverlay(false);
    },

    snapshot() {
      const f = summarizeRing(frameRing, frameCount, frameScratch);
      const inp = summarizeRing(inputRing, inputCount, inputScratch);
      const n = sumGL.frames;
      const slowestPrograms = programTimings
        .slice()
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 10);
      return {
        enabled,
        overlay: overlayOn,
        fps: f.mean > 0 ? round(1000 / f.mean, 1) : 0,
        frames: {
          total: totalFrames,
          window: f.count,
          mean: f.mean,
          min: f.min,
          p50: f.p50,
          p95: f.p95,
          p99: f.p99,
          max: f.max,
          jank20,
          jank33,
        },
        gl: {
          drawCalls: lastGL.drawCalls,
          instancedDraws: lastGL.instancedDraws,
          triangles: lastGL.triangles,
          programSwitches: lastGL.programSwitches,
          programBinds: lastGL.programBinds,
          fboBinds: lastGL.fboBinds,
          fboSwitches: lastGL.fboSwitches,
          readPixels: lastGL.readPixels,
          avg: n > 0 ? {
            frames: n,
            drawCalls: round(sumGL.drawCalls / n, 1),
            instancedDraws: round(sumGL.instancedDraws / n, 1),
            triangles: Math.round(sumGL.triangles / n),
            programSwitches: round(sumGL.programSwitches / n, 1),
            fboBinds: round(sumGL.fboBinds / n, 1),
            readPixels: round(sumGL.readPixels / n, 2),
          } : null,
          activeTextures: textures.size,
          activeBuffers: buffers.size,
          activePrograms: programs.size,
          shaderCompiles,
          programLinks,
          shaderCompileMs: round(shaderCompileMs, 1),
          slowestPrograms,
        },
        boot: {
          totalMs: bootTotalMs,
          phases: { ...bootPhases },
        },
        memory: readMemory(),
        canvas: readCanvas(),
        input: {
          total: inputTotal,
          lastMs: round(lastInputMs, 2),
          p50: inp.p50,
          p95: inp.p95,
          max: inp.max,
        },
      };
    },
  };

  if (startEnabled) api.enable({ overlay: startOverlay });
  return api;
}
