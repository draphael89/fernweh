import { boxVisible, clamp, smoothstep } from '../core/math.js';
import { bindTarget, fullscreen, mesh, stageProgram } from '../gl/gl.js';
import { EYE_PIVOT, OCULUS_FS, OCULUS_LENS, OCULUS_VEIL, OCULUS_VS } from '../shaders/abyssal-eye.js';

function upload(gl, form) {
  const model = mesh(gl, [
    { loc: 0, size: 3, data: form.position }, { loc: 1, size: 3, data: form.normal },
    { loc: 2, size: 4, data: form.paint }, { loc: 3, size: 4, data: form.motion },
  ], form.index);
  return { model, opaqueCount: form.opaqueCount };
}

export class AbyssalEye {
  constructor(gl) {
    this.gl = gl;
    this.visible = [];
    this.warp = 0;
    this.loaded = false;
    this.retryAt = 0;
  }

  prepare(time) {
    if (this.ready || time < this.retryAt) return;
    const gl = this.gl;
    this.programs ??= {
      solid: stageProgram(gl, 'oculus-mantle', OCULUS_VS, OCULUS_FS),
      web: stageProgram(gl, 'oculus-web', OCULUS_VS, OCULUS_VEIL),
      lens: stageProgram(gl, 'oculus-lensing', null, OCULUS_LENS),
    };
    this.ready = import('./oculus-mesh.js').then(async ({ loadOculus }) => {
      const forms = await loadOculus();
      this.solid = this.programs.solid();
      this.web = this.programs.web();
      this.lens = this.programs.lens();
      this.bodies = forms.map(form => upload(gl, form));
      this.loaded = true;
      return true;
    }).catch(error => {
      console.warn('Could not load the abyssal Oculus:', error.message);
      this.retryAt = time + 12;
      this.ready = null;
      return false;
    });
  }

  update(frame, view, planes) {
    const state = view.abyssalEye;
    this.visible.length = 0;
    this.warp = 0;
    if (!state) return;
    this.prepare(frame.uTime);
    if (!this.loaded) return;
    for (const animal of [state, ...(state.kin ?? []), ...(state.neighbours ?? [])]) {
      const [x, y, z] = animal.center;
      const dx = x - frame.uCamPos[0], dy = y - frame.uCamPos[1], dz = z - frame.uCamPos[2];
      const scale = animal.scale ?? 1, yaw = animal.yaw, r = 38 * scale;
      if (!boxVisible(planes, dx-r, dy-r, dz-r, dx+r, dy+r, dz+r)) continue;
      const distance = Math.hypot(dx, dy, dz);
      const presence = 1 - smoothstep(125, 185, distance);
      if (!presence) continue;
      const eyePixels = 4 * scale / (frame.uPixelAngle * Math.max(2, distance - 8 * scale));
      const form = this.bodies[eyePixels > 28 ? 0 : 1];
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const pitch = animal.pitch ?? 0, cp = Math.cos(pitch), sp = Math.sin(pitch);
      const eyeY = cp*EYE_PIVOT[1] + sp*EYE_PIVOT[2], eyeZ = cp*EYE_PIVOT[2] - sp*EYE_PIVOT[1];
      const gx = x + scale*(c*EYE_PIVOT[0] + s*eyeZ);
      const gy = y + scale*eyeY;
      const gz = z + scale*(c*eyeZ - s*EYE_PIVOT[0]);
      const focus = animal.focus ?? view.pose.pos;
      const tx = focus[0] - gx, ty = focus[1] - gy, tz = focus[2] - gz;
      const span = Math.max(.01, Math.hypot(tx, ty, tz));
      const forward = s*tx+c*tz;
      const shut = clamp(animal.shut ?? 0, 0, 1);
      const uniforms = {
        uAnimal: [x, y, z, yaw],
        uPitch: pitch, uPresence: presence, uEyeWorld: [gx, gy, gz], uShut: shut,
        uLife: [scale, animal.phase ?? 0, clamp(animal.gaze ?? 0, 0, 1), clamp(animal.pupil ?? .5, 0, 1)],
        uLook: [(c*tx-s*tz)/span, (cp*ty-sp*forward)/span, (sp*ty+cp*forward)/span, animal.choir ? 1 : 0],
      };
      this.visible.push({ form, uniforms, distance });
      if (animal === state && !view.calm && state.warp > .002) {
        this.warp = clamp(state.warp, 0, 1)*(1-smoothstep(.2, .98, shut));
        this.field = [gx-frame.uCamPos[0], gy-frame.uCamPos[1], gz-frame.uCamPos[2], 19*scale];
        this.phase = animal.phase ?? 0;
      }
    }
    this.visible.sort((a, b) => b.distance - a.distance);
  }

  draw(frame, light) {
    for (const { form, uniforms } of this.visible) {
      this.solid.use(frame, light, uniforms);
      form.model.draw(null, this.gl.TRIANGLES, form.opaqueCount);
    }
  }

  refract(frame, post) {
    if (!this.warp) return false;
    const gl = this.gl;
    bindTarget(gl, post.scene.target);
    this.lens.use(frame, {
      uScene: post.world.tex, uSceneDist: post.world.dist,
      uLens: this.field, uWarp: this.warp, uLensPhase: this.phase,
    });
    fullscreen(gl);
    return true;
  }

  drawWebs(frame, light, water) {
    const gl = this.gl;
    for (const { form, uniforms } of this.visible) {
      const count = form.model.count - form.opaqueCount;
      if (!count) continue;
      this.web.use(frame, light, uniforms, { uScene: water.tex, uSceneDist: water.dist });
      gl.bindVertexArray(form.model.vao);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 4 * form.opaqueCount);
      gl.bindVertexArray(null);
    }
  }
}
