// A thin layer over WebGL2: programs that bind uniforms by name, textures, targets, meshes.
export function createContext(canvas, { isMobile = false } = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: isMobile ? 'default' : 'high-performance',
  });
  if (!gl) throw new Error('This world needs WebGL2.');
  const extFloat = gl.getExtension('EXT_color_buffer_float');
  const extHalf = gl.getExtension('EXT_color_buffer_half_float');
  const extFloatLinear = gl.getExtension('OES_texture_float_linear');
  const extFloatBlend = gl.getExtension('EXT_float_blend');
  const extParallel = gl.getExtension('KHR_parallel_shader_compile');
  if (!extFloat && !extHalf) {
    throw new Error('This browser is missing EXT_color_buffer_float and EXT_color_buffer_half_float.');
  }
  if (!extFloat) console.warn('EXT_color_buffer_float unavailable; using EXT_color_buffer_half_float fallback.');
  if (!extFloatLinear) console.warn('OES_texture_float_linear unavailable; using nearest filtering on 32F textures.');
  gl._caps = {
    colorBufferFloat: !!extFloat,
    colorBufferHalfFloat: !!(extFloat || extHalf),
    floatLinear: !!extFloatLinear,
    floatBlend: !!extFloatBlend,
    parallelCompile: !!extParallel,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxSamples: gl.getParameter(gl.MAX_SAMPLES),
  };
  gl._parallel = extParallel;
  gl._lazyPrograms = [];
  gl.emptyVao = gl.createVertexArray();
  gl._activeProgram = null;
  gl._target = null;
  gl._defines = '';
  return gl;
}

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DArray;
precision highp sampler2DArrayShadow;
`;

function checkShaderError(gl, sh, source, name) {
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || '';
    const lines = source.split('\n');
    const m = log.match(/ERROR: \d+:(\d+)/);
    const at = m ? Number(m[1]) : 1;
    const excerpt = lines.slice(Math.max(0, at - 4), at + 2).map((l, i) => `${Math.max(0, at - 4) + i + 1}| ${l}`);
    throw new Error(`Shader ${name} failed:\n${log}\n${excerpt.join('\n')}`);
  }
}

const FULLSCREEN_VS = `
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Lazily compiles & links programs on first use() so unused shaders (beasts, sleeper,
// storms, signs) never stall boot. Call warmPrograms(gl) after boot to compile remaining
// programs in small non-blocking waves using KHR_parallel_shader_compile.
export function program(gl, name, vs, fs) {
  const header = HEADER + (gl._defines || '');
  const vsSrc = header + (vs || FULLSCREEN_VS);
  const fsSrc = header + fs;

  let p = null;
  let vsObj = null;
  let fsObj = null;
  let state = 0; // 0: uncompiled, 1: linking, 2: ready, 3: destroyed
  let submitMs = 0;
  const uniforms = new Map();
  const samplerTargets = {
    [gl.SAMPLER_2D]: gl.TEXTURE_2D,
    [gl.SAMPLER_3D]: gl.TEXTURE_3D,
    [gl.SAMPLER_2D_ARRAY]: gl.TEXTURE_2D_ARRAY,
    [gl.SAMPLER_2D_ARRAY_SHADOW]: gl.TEXTURE_2D_ARRAY,
  };

  const cleanupShaders = () => {
    if (p && vsObj) { gl.detachShader(p, vsObj); gl.deleteShader(vsObj); vsObj = null; }
    if (p && fsObj) { gl.detachShader(p, fsObj); gl.deleteShader(fsObj); fsObj = null; }
  };

  const startLink = () => {
    if (state !== 0) return;
    const perf = gl.__perf;
    const t0 = perf ? performance.now() : 0;
    p = gl.createProgram();
    vsObj = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vsObj, vsSrc);
    gl.compileShader(vsObj);
    fsObj = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fsObj, fsSrc);
    gl.compileShader(fsObj);
    gl.attachShader(p, vsObj);
    gl.attachShader(p, fsObj);
    gl.linkProgram(p);
    submitMs = perf ? performance.now() - t0 : 0;
    state = 1;
  };

  const isComplete = () => {
    if (state === 2 || state === 3) return true;
    if (state === 0) return false;
    const ext = gl._parallel;
    return ext ? !!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR) : true;
  };

  const finalize = () => {
    if (state === 2) return;
    if (state === 0) startLink();
    const perf = gl.__perf;
    const t0 = perf ? performance.now() : 0;
    const ok = gl.getProgramParameter(p, gl.LINK_STATUS);
    if (!ok) {
      if (vsObj) checkShaderError(gl, vsObj, vsSrc, name + '.vs');
      if (fsObj) checkShaderError(gl, fsObj, fsSrc, name + '.fs');
      const infoLog = gl.getProgramInfoLog(p);
      cleanupShaders();
      gl.deleteProgram(p);
      p = null;
      state = 3;
      throw new Error(`Program ${name}: ${infoLog}`);
    }
    cleanupShaders();
    if (perf) perf.recordProgram(name, submitMs + (performance.now() - t0));

    let unit = 0;
    if (gl._activeProgram !== p) {
      gl.useProgram(p);
      gl._activeProgram = p;
    }
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i);
      const key = info.name.replace(/\[0\]$/, '');
      const loc = gl.getUniformLocation(p, info.name);
      if (loc === null) continue;
      const u = { loc, type: info.type, size: info.size, target: samplerTargets[info.type] };
      if (u.target) {
        u.unit = unit++;
        gl.uniform1i(loc, u.unit);
      }
      uniforms.set(key, u);
    }
    state = 2;
  };

  const setOne = (u, v) => {
    switch (u.type) {
      case gl.FLOAT: u.size > 1 || typeof v !== 'number' ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
      case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
      case gl.INT_VEC2: gl.uniform2iv(u.loc, v); break;
      case gl.UNSIGNED_INT: gl.uniform1ui(u.loc, v); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
      default:
        gl.activeTexture(gl.TEXTURE0 + u.unit);
        gl.bindTexture(u.target, v.tex);
    }
  };

  const handle = {
    name,
    _state: () => state,
    _startLink: startLink,
    _isComplete: isComplete,
    _finalize: finalize,
    use(...sets) {
      if (state !== 2) finalize();
      if (gl._activeProgram !== p) {
        gl.useProgram(p);
        gl._activeProgram = p;
      }
      for (const set of sets) {
        for (const key in set) {
          const u = uniforms.get(key);
          if (u) setOne(u, set[key]);
        }
      }
      return this;
    },
    destroy() {
      cleanupShaders();
      if (p) {
        if (gl._activeProgram === p) gl._activeProgram = null;
        gl.deleteProgram(p);
        p = null;
      }
      state = 3;
    },
  };
  gl._lazyPrograms.push(handle);
  return handle;
}

// Kicks off parallel compilation/linking for a small group of boot-critical programs
// without blocking on LINK_STATUS (utilizing KHR_parallel_shader_compile across CPU cores).
export function prelink(gl, list) {
  if (!gl._parallel) return;
  for (const h of list) if (h && h._state() === 0) h._startLink();
}

// Progressively compiles & links remaining lazy programs one at a time during idle gaps
// using KHR_parallel_shader_compile so background warmup never stalls a live frame.
export function warmPrograms(gl) {
  const queue = gl._lazyPrograms;
  if (!queue || !queue.length) return;
  let active = null;
  const schedule = (fn) => setTimeout(() => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 500 });
    else fn();
  }, 180);

  const step = () => {
    if (gl.isContextLost()) return;
    if (active) {
      if (active._state() >= 2) {
        active = null;
      } else if (active._isComplete()) {
        try { active._finalize(); } catch { /* surfaced if program is used */ }
        active = null;
      }
    }
    if (!active) {
      while (queue.length) {
        const h = queue.shift();
        if (h._state() === 0) {
          h._startLink();
          active = h;
          break;
        }
      }
    }
    if (queue.length || active) schedule(step);
  };
  schedule(step);
}

const FORMATS = (gl) => ({
  rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
  r16f: [gl.R16F, gl.RED, gl.HALF_FLOAT],
  r32f: [gl.R32F, gl.RED, gl.FLOAT],
  rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT],
  rg32f: [gl.RG32F, gl.RG, gl.FLOAT],
  rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
  rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
  depth24: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT],
  depth32f: [gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT],
});

export function texture(gl, { w, h, d = 0, format = 'rgba8', array = false, filter = 'linear', wrap = 'clamp', mips = false, data = null }) {
  const caps = gl._caps;
  let fmtKey = format;
  if (caps && !caps.colorBufferFloat && caps.colorBufferHalfFloat) {
    if (fmtKey === 'rg32f') fmtKey = 'rg16f';
    else if (fmtKey === 'r32f') fmtKey = 'r16f';
  }
  const [internal, fmt, type] = FORMATS(gl)[fmtKey];
  const target = d ? (array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_3D) : gl.TEXTURE_2D;
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(target, tex);
  const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
  if (d) {
    gl.texStorage3D(target, levels, internal, w, h, d);
    if (data) gl.texSubImage3D(target, 0, 0, 0, 0, w, h, d, fmt, type, data);
  } else {
    gl.texStorage2D(target, levels, internal, w, h);
    if (data) gl.texSubImage2D(target, 0, 0, 0, w, h, fmt, type, data);
  }
  let effFilter = filter;
  if (caps && !caps.floatLinear && (fmtKey === 'r32f' || fmtKey === 'rg32f' || fmtKey === 'rgba32f')) {
    effFilter = 'nearest';
  }
  const mag = effFilter === 'nearest' ? gl.NEAREST : gl.LINEAR;
  const min = mips ? gl.LINEAR_MIPMAP_LINEAR : mag;
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
  const wm = wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wm);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wm);
  if (d && !array) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wm);
  // Depth maps are read by comparing, four texels at a time.
  if (fmtKey === 'depth32f' || fmtKey === 'depth24') {
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  return { tex, target, w, h, d, format: fmtKey, mips };
}

export function generateMips(gl, t) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(t.target, t.tex);
  gl.generateMipmap(t.target);
}

// colors: textures, or [texture, layer] pairs. depth: true for a private depth buffer.
export function target(gl, colors, { depth = false } = {}) {
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  let w = 0, h = 0;
  const bufs = [];
  colors.forEach((c, i) => {
    const [t, layer] = Array.isArray(c) ? c : [c, null];
    w = t.w;
    h = t.h;
    const at = gl.COLOR_ATTACHMENT0 + i;
    if (layer === null) gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t.tex, 0);
    else gl.framebufferTextureLayer(gl.FRAMEBUFFER, at, t.tex, 0, layer);
    bufs.push(at);
  });
  gl.drawBuffers(bufs);
  let rb = null;
  if (depth) {
    rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  }
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`Framebuffer incomplete: 0x${status.toString(16)}`);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl._target = null;
  return { fb, w, h, rb };
}

export function destroyTarget(gl, t) {
  if (gl._target === t) gl._target = null;
  gl.deleteFramebuffer(t.fb);
  if (t.rb) gl.deleteRenderbuffer(t.rb);
}

export function bindTarget(gl, t) {
  gl._target = t || null;
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
  if (t) gl.viewport(0, 0, t.w, t.h);
  else gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
}

export function fullscreen(gl) {
  gl.bindVertexArray(gl.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// attributes: [{ loc, data, size, divisor?, dynamic? }] with Float32Array data.
export function mesh(gl, attributes, indices = null) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = attributes.map(({ loc, data, size, divisor = 0, dynamic = false }) => {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    if (divisor) gl.vertexAttribDivisor(loc, divisor);
    return buf;
  });
  let ib = null;
  if (indices) {
    ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  }
  gl.bindVertexArray(null);
  const count = indices ? indices.length : attributes[0].data.length / attributes[0].size;
  return {
    vao,
    count,
    update(i, data) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    },
    draw(instances = null, mode = gl.TRIANGLES, n = count) {
      gl.bindVertexArray(vao);
      if (instances === null) {
        if (ib) gl.drawElements(mode, n, gl.UNSIGNED_INT, 0);
        else gl.drawArrays(mode, 0, n);
      } else if (instances > 0) {
        if (ib) gl.drawElementsInstanced(mode, n, gl.UNSIGNED_INT, 0, instances);
        else gl.drawArraysInstanced(mode, 0, n, instances);
      }
      gl.bindVertexArray(null);
    },
    destroy() {
      gl.deleteVertexArray(vao);
      buffers.forEach((b) => gl.deleteBuffer(b));
      if (ib) gl.deleteBuffer(ib);
    },
  };
}
