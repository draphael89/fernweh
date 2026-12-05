import { stageProgram, texture } from '../gl/gl.js';
import { WATER_COLUMN_FS } from '../shaders/undersea.js';
import { clamp, smoothstep } from '../core/math.js';
import { DROP_FS, DROP_VS, SHEET_FS, SHEET_VS, VEIL_FS, VEIL_VS } from '../shaders/crossing.js';

const LIMIT = 4, LIFE = 7;

function buffer(gl, data, target = gl.ARRAY_BUFFER) {
  const object = gl.createBuffer();
  gl.bindBuffer(target, object);
  gl.bufferData(target, data, gl.STATIC_DRAW);
  return object;
}

// Adjacent poses share vertex buffers. No shape keys are reuploaded or rebuilt
// as a crossing animates, pauses for a photograph, or runs alongside a second one.
function poses(gl, frames, paint, index) {
  const keys = frames.map(({ position, normal }) => [buffer(gl, position), buffer(gl, normal)]);
  return keys.slice(1).map((next, i) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    [...keys[i], ...next, paint].forEach((attribute, location) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, attribute);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, location === 4 ? 4 : 3, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bindVertexArray(null);
    return vao;
  });
}

export class WaterCrossing {
  constructor(gl) {
    this.gl = gl;
    this.impact = new Float32Array(4 * LIMIT);
    this.course = new Float32Array(4 * LIMIT);
    this.uniforms = { uImpact: this.impact, uCourse: this.course, uCrossingCount: 0 };
    this.retryAt = 0;
  }

  prepare(now = 0) {
    if (this.ready || now < this.retryAt) return this.ready;
    if (!this.shaders) {
      this.shaders = {
        drops: stageProgram(this.gl, 'water-crossing-drops', DROP_VS, DROP_FS),
        veil: stageProgram(this.gl, 'water-crossing-veil', VEIL_VS, VEIL_FS),
        sheet: stageProgram(this.gl, 'water-crossing-sheet', SHEET_VS, SHEET_FS),
      };
      this.waterColumn ??= stageProgram(this.gl, 'water-column', null, WATER_COLUMN_FS);
      this.gl.flush();
    }
    this.ready = import('./crossing-sheet-mesh.js').then(({ loadCrossingSheet }) => loadCrossingSheet())
      .then(({ phases, plunge, breach, paint, index }) => {
        const gl = this.gl, colors = buffer(gl, paint);
        gl.bindVertexArray(null);
        const elements = buffer(gl, index, gl.ELEMENT_ARRAY_BUFFER);
        this.model = {
          phases,
          count: index.length,
          plunge: poses(gl, plunge, colors, elements),
          breach: poses(gl, breach, colors, elements),
        };
        return true;
      }).catch((error) => {
        console.warn('Could not load the water sheet:', error.message);
        this.ready = null;
        this.retryAt = now + 4;
        return false;
      });
    return this.ready;
  }

  update(frame, crossings, calm) {
    let count = 0;
    this.uniforms.uAtCrossing = 0;
    this.calm = calm;
    for (const event of crossings || []) {
      const { pos, velocity, kind } = event, age = frame.uTime - event.time;
      if (
        age < 0 || age >= LIFE || count >= LIMIT ||
        Math.hypot(pos[0] - frame.uCamPos[0], frame.uCamPos[1], pos[2] - frame.uCamPos[2]) > 320
      ) continue;
      if (
        Math.abs(frame.uCamPos[1]) < .36 && Math.hypot(pos[0] - frame.uCamPos[0], pos[2] - frame.uCamPos[2]) < 12
      ) {
        this.uniforms.uAtCrossing = 1;
      }
      const horizontal = Math.hypot(velocity[0], velocity[2]);
      const energy = .22 + .78 * smoothstep(2, 39, Math.abs(velocity[1]) + .14 * horizontal);
      const stretch = clamp(horizontal / 60);
      this.impact.set([pos[0], pos[2], age, energy], 4 * count);
      this.course.set([
        horizontal > .05 ? velocity[0] / horizontal : 0,
        horizontal > .05 ? velocity[2] / horizontal : 1,
        stretch,
        kind === 'entry' ? 1 : -1,
      ], 4 * count);
      count++;
    }
    this.uniforms.uCrossingCount = count;
    if (count) this.prepare(frame.uTime);
    return this.uniforms;
  }

  // The camera's small sight window can straddle the water for a few frames.
  // Keep one air image and its real distances while the underwater pass draws.
  captureAir(post) {
    const gl = this.gl, w = post.width, h = post.height;
    if (this.air?.width !== w || this.air.height !== h) {
      if (this.air) {
        gl.deleteTexture(this.air.dist.tex);
      }
      this.air = {
        width: w,
        height: h,
        dist: texture(gl, { w, h, format: 'r32f', filter: 'nearest' }),
      };
    }
    const copy = (target, attachment, image) => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fb);
      gl.readBuffer(attachment);
      gl.bindTexture(gl.TEXTURE_2D, image.tex);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
    };
    // Split frames reset temporal history. Borrow its next colour target until
    // resolve; only the extra distance image needs a separate allocation.
    this.air.color = post.history[post.flip].tex;
    copy(post.scene.target, gl.COLOR_ATTACHMENT0, this.air.color);
    copy(post.world.target, gl.COLOR_ATTACHMENT1, this.air.dist);
    return this.air;
  }

  draw(frame, world) {
    const count = this.uniforms.uCrossingCount;
    if (!count) return;
    const gl = this.gl;
    const water = { uSceneDist: world.dist, uBehind: world.tex };
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (let i = 0; i < count; i++) {
      const burst = this.impact.subarray(4 * i, 4 * i + 4), flow = this.course.subarray(4 * i, 4 * i + 4);
      const age = burst[2], impact = { uBurst: burst, uFlow: flow };
      if (age < 2.25) {
        this.shaders.veil().use(frame, impact, water);
        gl.bindVertexArray(gl.emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 6 * 32 * 16);
      }
      const duration = (flow[3] > 0 ? 1.09 : 1.25) + .17 * burst[3];
      if (age < duration && this.model) {
        const { phases, plunge, breach } = this.model, keys = flow[3] > 0 ? plunge : breach;
        const t = age / duration;
        let key = 0;
        while (key < keys.length - 1 && t > phases[key + 1]) key++;
        this.shaders.sheet().use(frame, impact, water, {
          uMix: (t - phases[key]) / (phases[key + 1] - phases[key]),
          uEnvelope: smoothstep(0, .036, age) * (1 - smoothstep(.80, 1, t)),
        });
        gl.bindVertexArray(keys[key]);
        gl.drawElements(gl.TRIANGLES, this.model.count, gl.UNSIGNED_INT, 0);
      }
      if (age < 6.8) {
        this.shaders.drops().use(frame, impact, water);
        gl.bindVertexArray(gl.emptyVao);
        gl.drawArrays(gl.POINTS, 0, this.calm ? 240 : 460);
      }
    }
    gl.disable(gl.BLEND);
  }
}
