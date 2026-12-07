// A thin layer over WebGL2: programs that bind uniforms by name, textures, targets, meshes.
// filter: false stands in for a GPU that will not blend whole-float texels, for judging.
export function createContext(canvas, { filter = true } = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('This world needs WebGL2.');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This browser is missing EXT_color_buffer_float.');
  gl.getExtension('EXT_float_blend');
  gl.emptyVao = gl.createVertexArray();
  // What has been asked of the graphics memory so far, for judging (src/core/probe.js).
  gl.tally = { bytes: 0, textures: 0, buffers: 0, programs: 0 };
  installStateCache(gl);
  // Whole-float texels are blended by the GPU only where it says it can and is then seen to: most
  // phones do not say so, and some have said so and not done it. Elsewhere the land keeps its
  // clipmaps in half floats, which every WebGL2 GPU blends (src/world/terrain-map.js).
  gl.floatLinear = filter && !!gl.getExtension('OES_texture_float_linear');
  if (gl.floatLinear) gl.floatLinear = blendsFloats(gl);
  return gl;
}

// Track hot GL bindings directly on the context so every module benefits without desyncing.
function installStateCache(gl) {
  const maxUnits = Math.min(32, Math.max(16, gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) || 16));
  const units2d = new Array(maxUnits).fill(null);
  const units3d = new Array(maxUnits).fill(null);
  const unitsArr = new Array(maxUnits).fill(null);
  const unitsCube = new Array(maxUnits).fill(null);
  const st = {
    prog: null, vao: null, drawFb: null, readFb: null,
    vpX: 0, vpY: 0, vpW: -1, vpH: -1,
    activeUnit: 0, cull: false,
    units2d, units3d, unitsArr, unitsCube,
  };
  gl._state = st;

  const _useProgram = gl.useProgram.bind(gl);
  const _delProgram = gl.deleteProgram.bind(gl);
  const _bindVao = gl.bindVertexArray.bind(gl);
  const _delVao = gl.deleteVertexArray.bind(gl);
  const _bindFb = gl.bindFramebuffer.bind(gl);
  const _delFb = gl.deleteFramebuffer.bind(gl);
  const _viewport = gl.viewport.bind(gl);
  const _activeTex = gl.activeTexture.bind(gl);
  const _bindTex = gl.bindTexture.bind(gl);
  const _delTex = gl.deleteTexture.bind(gl);
  const _enable = gl.enable.bind(gl);
  const _disable = gl.disable.bind(gl);

  gl.useProgram = (p) => {
    if (st.prog === p) return;
    st.prog = p;
    _useProgram(p);
  };
  gl.deleteProgram = (p) => {
    if (st.prog === p) st.prog = null;
    _delProgram(p);
  };
  gl.enable = (cap) => {
    if (cap === gl.CULL_FACE) {
      if (st.cull) return;
      st.cull = true;
    }
    _enable(cap);
  };
  gl.disable = (cap) => {
    if (cap === gl.CULL_FACE) {
      if (!st.cull) return;
      st.cull = false;
    }
    _disable(cap);
  };
  gl.bindVertexArray = (vao) => {
    if (st.vao === vao) return;
    st.vao = vao;
    _bindVao(vao);
  };
  gl.deleteVertexArray = (vao) => {
    if (st.vao === vao) st.vao = null;
    _delVao(vao);
  };
  gl.bindFramebuffer = (target, fb) => {
    if (target === gl.FRAMEBUFFER) {
      if (st.drawFb === fb && st.readFb === fb) return;
      st.drawFb = fb;
      st.readFb = fb;
    } else if (target === gl.DRAW_FRAMEBUFFER) {
      if (st.drawFb === fb) return;
      st.drawFb = fb;
    } else if (target === gl.READ_FRAMEBUFFER) {
      if (st.readFb === fb) return;
      st.readFb = fb;
    }
    _bindFb(target, fb);
  };
  gl.deleteFramebuffer = (fb) => {
    if (st.drawFb === fb) st.drawFb = null;
    if (st.readFb === fb) st.readFb = null;
    _delFb(fb);
  };
  gl.viewport = (x, y, w, h) => {
    if (st.vpX === x && st.vpY === y && st.vpW === w && st.vpH === h) return;
    st.vpX = x; st.vpY = y; st.vpW = w; st.vpH = h;
    _viewport(x, y, w, h);
  };
  gl.activeTexture = (u) => {
    const idx = u - gl.TEXTURE0;
    if (st.activeUnit === idx) return;
    st.activeUnit = idx;
    _activeTex(u);
  };
  const slotOf = (target) => (
    target === gl.TEXTURE_2D ? units2d :
    target === gl.TEXTURE_2D_ARRAY ? unitsArr :
    target === gl.TEXTURE_3D ? units3d :
    target === gl.TEXTURE_CUBE_MAP ? unitsCube : null
  );
  gl.bindTexture = (target, tex) => {
    const slot = slotOf(target);
    if (slot && st.activeUnit >= 0 && st.activeUnit < maxUnits) {
      if (slot[st.activeUnit] === tex) return;
      slot[st.activeUnit] = tex;
    }
    _bindTex(target, tex);
  };
  gl.deleteTexture = (tex) => {
    for (let i = 0; i < maxUnits; i++) {
      if (units2d[i] === tex) units2d[i] = null;
      if (units3d[i] === tex) units3d[i] = null;
      if (unitsArr[i] === tex) unitsArr[i] = null;
      if (unitsCube[i] === tex) unitsCube[i] = null;
    }
    _delTex(tex);
  };
}

export function setCull(gl, on) {
  if (gl._state.cull === on) return;
  if (on) {
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
  } else {
    gl.disable(gl.CULL_FACE);
  }
}

export function ubo(gl, binding, floatCount) {
  const buf = gl.createBuffer();
  const data = new Float32Array(floatCount);
  gl.bindBuffer(gl.UNIFORM_BUFFER, buf);
  gl.bufferData(gl.UNIFORM_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, binding, buf);
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  gl.tally.bytes += data.byteLength;
  gl.tally.buffers++;
  return {
    buf,
    data,
    binding,
    upload(length = data.length) {
      gl.bindBuffer(gl.UNIFORM_BUFFER, buf);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data, 0, length);
      gl.bindBuffer(gl.UNIFORM_BUFFER, null);
    },
  };
}

// Halfway between a texel of 0 and a texel of 1 there is a half, if the GPU blends them.
function blendsFloats(gl) {
  const source = texture(gl, { w: 2, h: 1, format: 'r32f', data: new Float32Array([0, 1]) });
  const out = texture(gl, { w: 1, h: 1 });
  const to = target(gl, [out]);
  bindTarget(gl, to);
  program(gl, 'blend-test', null, 'uniform sampler2D uSource; out vec4 oColor; void main() { oColor = vec4(texture(uSource, vec2(0.5)).r); }').use({ uSource: source });
  fullscreen(gl);
  const px = new Uint8Array(4);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  bindTarget(gl, null);
  destroyTarget(gl, to);
  destroyTexture(gl, out);
  destroyTexture(gl, source);
  return px[0] > 96 && px[0] < 160;
}

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DArray;
precision highp sampler2DArrayShadow;
precision highp samplerCube;
`;

function compile(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  return sh;
}

function checkShader(gl, sh, source, name) {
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

// Submit compilation/linking together. A scene that knows its next shaders can
// let the driver build them while play continues, then obtain the normal wrapper
// on first use. WebGL status and reflection queries would otherwise block here.
export function stageProgram(gl, name, vs, fs) {
  const vertex = HEADER + (vs || FULLSCREEN_VS), fragment = HEADER + fs;
  const vert = compile(gl, gl.VERTEX_SHADER, vertex), frag = compile(gl, gl.FRAGMENT_SHADER, fragment);
  const p = gl.createProgram();
  gl.attachShader(p, vert);
  gl.attachShader(p, frag);
  gl.linkProgram(p);
  gl.tally.programs++;
  let result;
  return () => {
    if (!result) {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        checkShader(gl, vert, vertex, name + '.vs');
        checkShader(gl, frag, fragment, name + '.fs');
        throw new Error(`Program ${name}: ${gl.getProgramInfoLog(p)}`);
      }
      result = bindProgram(gl, p, name);
      gl.deleteShader(vert);
      gl.deleteShader(frag);
    }
    return result;
  };
}

export function program(gl, name, vs, fs) {
  return stageProgram(gl, name, vs, fs)();
}

function bindProgram(gl, p, name) {
  const uniforms = new Map();
  gl.useProgram(p);
  const block = gl.getUniformBlockIndex(p, 'FrameBlock');
  if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
  const samplerTargets = {
    [gl.SAMPLER_2D]: gl.TEXTURE_2D,
    [gl.SAMPLER_3D]: gl.TEXTURE_3D,
    [gl.SAMPLER_2D_ARRAY]: gl.TEXTURE_2D_ARRAY,
    [gl.SAMPLER_2D_ARRAY_SHADOW]: gl.TEXTURE_2D_ARRAY,
    [gl.SAMPLER_CUBE]: gl.TEXTURE_CUBE_MAP,
  };
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  const samplers = [];
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(p, i);
    const key = info.name.replace(/\[0\]$/, '');
    const loc = gl.getUniformLocation(p, info.name);
    if (loc === null) continue;
    const u = { loc, type: info.type, size: info.size, target: samplerTargets[info.type], last: undefined };
    if (u.target) samplers.push([key, u]);
    uniforms.set(key, u);
  }
  // Canonical sampler ordering keeps shared textures on identical units across shaders.
  samplers.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (let i = 0; i < samplers.length; i++) {
    const u = samplers[i][1];
    u.unit = i;
    gl.uniform1i(u.loc, i);
  }

  const setOne = (u, v) => {
    switch (u.type) {
      case gl.FLOAT:
        if (u.size > 1 || typeof v !== 'number') gl.uniform1fv(u.loc, v);
        else if (u.last !== v) { u.last = v; gl.uniform1f(u.loc, v); }
        break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
      case gl.INT: case gl.BOOL:
        if (u.size > 1 || typeof v !== 'number') gl.uniform1iv(u.loc, v);
        else if (u.last !== v) { u.last = v; gl.uniform1i(u.loc, v); }
        break;
      case gl.INT_VEC2: gl.uniform2iv(u.loc, v); break;
      case gl.UNSIGNED_INT:
        if (u.last !== v) { u.last = v; gl.uniform1ui(u.loc, v); }
        break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
      default:
        gl.activeTexture(gl.TEXTURE0 + u.unit);
        gl.bindTexture(u.target, v.tex);
    }
  };

  return {
    name,
    prog: p,
    use(...sets) {
      gl.useProgram(p);
      for (const set of sets) {
        if (!set) continue;
        for (const key in set) {
          const u = uniforms.get(key);
          if (u) setOne(u, set[key]);
        }
      }
      return this;
    },
    destroy() {
      if (gl._state?.prog === p) gl._state.prog = null;
      gl.deleteProgram(p);
    },
  };
}

const BYTES = { rgba8: 4, r8: 1, r16f: 2, r32f: 4, rg32f: 8, rg16f: 4, rgba16f: 8, rgba32f: 16, depth32f: 4 };
const FORMATS = (gl) => ({
  rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
  r16f: [gl.R16F, gl.RED, gl.HALF_FLOAT],
  r32f: [gl.R32F, gl.RED, gl.FLOAT],
  rg32f: [gl.RG32F, gl.RG, gl.FLOAT],
  rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT],
  rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
  rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
  depth32f: [gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT],
});

export function texture(gl, { w, h, d = 0, format = 'rgba8', array = false, cube = false, filter = 'linear', wrap = 'clamp', mips = false, data = null }) {
  const [internal, fmt, type] = FORMATS(gl)[format];
  const target = cube ? gl.TEXTURE_CUBE_MAP : d ? (array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_3D) : gl.TEXTURE_2D;
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(target, tex);
  const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
  if (cube) {
    gl.texStorage2D(target, levels, internal, w, h);
  } else if (d) {
    gl.texStorage3D(target, levels, internal, w, h, d);
    if (data) gl.texSubImage3D(target, 0, 0, 0, 0, w, h, d, fmt, type, data);
  } else {
    gl.texStorage2D(target, levels, internal, w, h);
    if (data) gl.texSubImage2D(target, 0, 0, 0, w, h, fmt, type, data);
  }
  const mag = filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
  const min = mips ? gl.LINEAR_MIPMAP_LINEAR : mag;
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
  const wm = wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wm);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wm);
  if ((d && !array) || cube) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wm);
  // Depth maps are read by comparing, four texels at a time.
  if (format === 'depth32f') {
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  const faces = cube ? 6 : Math.max(d, 1);
  const bytes = w * h * faces * BYTES[format] * (mips ? 4 / 3 : 1);
  gl.tally.bytes += bytes;
  gl.tally.textures++;
  return { tex, target, w, h, d: cube ? 6 : d, cube, format, mips, bytes };
}

export function destroyTexture(gl, t) {
  gl.deleteTexture(t.tex);
  gl.tally.bytes -= t.bytes;
  gl.tally.textures--;
}

export function generateMips(gl, t) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(t.target, t.tex);
  gl.generateMipmap(t.target);
}

// colors: textures, or [texture, layer] pairs. depth: true for a private depth buffer.
export function target(gl, colors, { depth = false, first = 0, optional = false } = {}) {
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  let w = 0, h = 0;
  const bufs = Array(first).fill(gl.NONE);
  colors.forEach((c, i) => {
    const [t, layer] = Array.isArray(c) ? c : [c, null];
    w = t.w;
    h = t.h;
    const at = gl.COLOR_ATTACHMENT0 + first + i;
    if (layer === null) gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t.tex, 0);
    else if (t.cube) gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_CUBE_MAP_POSITIVE_X + layer, t.tex, 0);
    else gl.framebufferTextureLayer(gl.FRAMEBUFFER, at, t.tex, 0, layer);
    bufs.push(at);
  });
  gl.drawBuffers(bufs);
  if (first) gl.readBuffer(gl.COLOR_ATTACHMENT0 + first);
  let rb = null;
  if (depth) {
    rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  }
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fb);
    if (rb) gl.deleteRenderbuffer(rb);
    if (optional && status === gl.FRAMEBUFFER_UNSUPPORTED) return null;
    // Said in full: on a phone there is no console to look in, only this line on the glass.
    const made = colors.map((c) => (Array.isArray(c) ? `${c[0].format} layer ${c[1]} of ${c[0].d}` : c.format)).join(' + ');
    throw new Error(`Framebuffer incomplete: 0x${status.toString(16)} (${made}${depth ? ' + depth' : ''}, ${w}×${h})`);
  }
  if (rb) {
    gl.tally.bytes += w * h * 4;
    gl.tally.buffers++;
  }
  return { fb, w, h, rb };
}

export function destroyTarget(gl, t) {
  gl.deleteFramebuffer(t.fb);
  if (!t.rb) return;
  gl.deleteRenderbuffer(t.rb);
  gl.tally.bytes -= t.w * t.h * 4;
  gl.tally.buffers--;
}

export function bindTarget(gl, t, w = t ? (t.vw ?? t.w) : gl.drawingBufferWidth, h = t ? (t.vh ?? t.h) : gl.drawingBufferHeight) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
  gl.viewport(0, 0, w, h);
}

export function fullscreen(gl) {
  gl.bindVertexArray(gl.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// Deduplicates identical flat vertices into an indexed buffer without changing source arrays.
export function weldMesh(flat, stride) {
  const n = Math.floor(flat.length / stride);
  const src = flat instanceof Float32Array ? flat : new Float32Array(flat);
  const words = new Uint32Array(src.buffer, src.byteOffset, src.length);
  const map = new Map();
  const out = [];
  const rawIdx = new Uint32Array(n);
  let unique = 0;
  for (let i = 0; i < n; i++) {
    const base = i * stride;
    let key = '';
    for (let k = 0; k < stride; k++) key += (k ? ',' : '') + words[base + k];
    let id = map.get(key);
    if (id === undefined) {
      id = unique++;
      map.set(key, id);
      for (let k = 0; k < stride; k++) out.push(src[base + k]);
    }
    rawIdx[i] = id;
  }
  const indices = unique <= 65535 ? new Uint16Array(rawIdx) : rawIdx;
  return { data: new Float32Array(out), indices, count: n };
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
  let indexType = gl.UNSIGNED_INT;
  if (indices) {
    ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    if (indices instanceof Uint16Array) indexType = gl.UNSIGNED_SHORT;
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
        if (ib) gl.drawElements(mode, n, indexType, 0);
        else gl.drawArrays(mode, 0, n);
      } else if (instances > 0) {
        if (ib) gl.drawElementsInstanced(mode, n, indexType, 0, instances);
        else gl.drawArraysInstanced(mode, 0, n, instances);
      }
    },
    destroy() {
      gl.deleteVertexArray(vao);
      buffers.forEach((b) => gl.deleteBuffer(b));
      if (ib) gl.deleteBuffer(ib);
    },
  };
}
