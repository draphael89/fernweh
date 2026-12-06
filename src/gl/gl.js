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
  // Whole-float texels are blended by the GPU only where it says it can and is then seen to: most
  // phones do not say so, and some have said so and not done it. Elsewhere the land keeps its
  // clipmaps in half floats, which every WebGL2 GPU blends (src/world/terrain-map.js).
  gl.floatLinear = filter && !!gl.getExtension('OES_texture_float_linear');
  if (gl.floatLinear) gl.floatLinear = blendsFloats(gl);
  return gl;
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
  let unit = 0;
  gl.useProgram(p);
  const samplerTargets = {
    [gl.SAMPLER_2D]: gl.TEXTURE_2D,
    [gl.SAMPLER_3D]: gl.TEXTURE_3D,
    [gl.SAMPLER_2D_ARRAY]: gl.TEXTURE_2D_ARRAY,
    [gl.SAMPLER_2D_ARRAY_SHADOW]: gl.TEXTURE_2D_ARRAY,
  };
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

  return {
    name,
    use(...sets) {
      gl.useProgram(p);
      for (const set of sets) {
        for (const key in set) {
          const u = uniforms.get(key);
          if (u) setOne(u, set[key]);
        }
      }
      return this;
    },
  };
}

const BYTES = { rgba8: 4, r8: 1, r32f: 4, rg32f: 8, rg16f: 4, rgba16f: 8, rgba32f: 16, depth32f: 4 };
const FORMATS = (gl) => ({
  rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
  r32f: [gl.R32F, gl.RED, gl.FLOAT],
  rg32f: [gl.RG32F, gl.RG, gl.FLOAT],
  rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT],
  rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
  rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
  depth32f: [gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT],
});

export function texture(gl, { w, h, d = 0, format = 'rgba8', array = false, filter = 'linear', wrap = 'clamp', mips = false, data = null }) {
  const [internal, fmt, type] = FORMATS(gl)[format];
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
  const mag = filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
  const min = mips ? gl.LINEAR_MIPMAP_LINEAR : mag;
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
  const wm = wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wm);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wm);
  if (d && !array) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wm);
  // Depth maps are read by comparing, four texels at a time.
  if (format === 'depth32f') {
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  const bytes = w * h * Math.max(d, 1) * BYTES[format] * (mips ? 4 / 3 : 1);
  gl.tally.bytes += bytes;
  gl.tally.textures++;
  return { tex, target, w, h, d, format, mips, bytes };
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

export function bindTarget(gl, t) {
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
