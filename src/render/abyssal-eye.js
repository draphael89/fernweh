import { boxVisible, clamp, smoothstep, V } from '../core/math.js';
import { bindTarget, fullscreen, mesh, stageProgram } from '../gl/gl.js';
import { EYE_PIVOT, OCULUS_FS, OCULUS_LENS, OCULUS_VEIL, OCULUS_VS } from '../shaders/abyssal-eye.js';
import { ChoirReef } from './choir-reef.js';
import { createLazyAsset } from './lazy-asset.js';
import { reefBreath } from '../world/choir-reef-pose.js';

function upload(gl, form) {
  const attributes = [
    { loc: 0, size: 3, data: form.position }, { loc: 1, size: 3, data: form.normal },
    { loc: 2, size: 4, data: form.paint }, { loc: 3, size: 4, data: form.motion },
  ];
  if (form.sleepDelta) attributes.push(
    { loc: 4, size: 3, data: form.sleepDelta },
    { loc: 5, size: 3, data: form.sleepNormal },
  );
  const model = mesh(gl, attributes, form.index);
  // The three territories share a mantle. Keep the ordered cornea, then
  // submit only the garden's organ pipes or the choir's valves where native.
  function ranges(start, end, ornament) {
    const ranges = [];
    let first = start;
    for (let i = start; i <= end; i += 3) {
      if (i < end) {
        const branch = form.motion[form.index[i] * 4];
        if (branch < 13 || (branch < 32 ? ornament === 'garden' : ornament === 'choir')) continue;
      }
      if (first < i) ranges.push([first, i-first]);
      first = i + 3;
    }
    return ranges;
  }
  const groups = {};
  for (const ornament of ['regular','garden','choir']) {
    groups[ornament] = {
      opaque: ranges(0, form.opaqueCount, ornament),
      webs: ranges(form.opaqueCount, form.index.length, ornament),
    };
  }
  return { model, groups };
}

function globeOf(animal) {
  const [x, y, z] = animal.center, scale = animal.scale ?? 1;
  const c = Math.cos(animal.yaw), s = Math.sin(animal.yaw);
  const cp = Math.cos(animal.pitch ?? 0), sp = Math.sin(animal.pitch ?? 0);
  const forward = cp*EYE_PIVOT[2] - sp*EYE_PIVOT[1];
  return [
    x + scale*(c*EYE_PIVOT[0] + s*forward),
    y + scale*(cp*EYE_PIVOT[1] + sp*EYE_PIVOT[2]),
    z + scale*(c*forward - s*EYE_PIVOT[0]),
  ];
}

function drawRanges(gl, model, ranges) {
  gl.bindVertexArray(model.vao);
  for (const [start, count] of ranges) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, start * 4);
  gl.bindVertexArray(null);
}

export class AbyssalEye {
  constructor(gl) {
    this.gl = gl;
    this.reef = new ChoirReef(gl);
    this.visible = [];
    this.warp = 0;
    this.turnBend = 0;
    this.asset = createLazyAsset({
      label: 'the abyssal Oculus',
      retryDelay: 12,
      stage: () => {
        this.programs = {
          solid: stageProgram(gl, 'oculus-mantle', OCULUS_VS, OCULUS_FS),
          web: stageProgram(gl, 'oculus-web', OCULUS_VS, OCULUS_VEIL),
          lens: stageProgram(gl, 'oculus-lensing', null, OCULUS_LENS),
        };
      },
      load: async () => {
        const { loadOculus } = await import('./oculus-mesh.js');
        return loadOculus();
      },
      onReady: (forms) => {
        this.solid = this.programs.solid();
        this.web = this.programs.web();
        this.lens = this.programs.lens();
        this.bodies = forms.map(form => upload(gl, form));
      },
    });
  }

  get ready() { return this.asset.promise; }
  get loaded() { return this.asset.loaded; }

  prepare(time) {
    this.asset.ensure(time);
  }

  update(frame, view, planes) {
    const state = view.abyssalEye;
    this.visible.length = 0;
    this.warp = 0;
    this.turnBend = 0;
    if (!state) { this.reef.update(frame,null,[],planes,null); return; }
    this.prepare(frame.uTime);
    const roster = [state, ...(state.kin ?? []), ...(state.neighbours ?? [])];
    this.reef.update(frame,state.choirReef,roster,planes,state.choirRidge,view.calm);
    if (!this.loaded) return;
    const singers = new Map(roster.filter(animal => animal.choirRole === 0)
      .map(animal => [animal.choirId, animal]));
    for (const animal of roster) {
      const [x, y, z] = animal.center;
      const dx = x - frame.uCamPos[0], dy = y - frame.uCamPos[1], dz = z - frame.uCamPos[2];
      const scale = animal.scale ?? 1, yaw = animal.yaw, r = 38 * scale;
      if (!boxVisible(planes, dx-r, dy-r, dz-r, dx+r, dy+r, dz+r)) continue;
      const distance = Math.hypot(dx, dy, dz);
      // A swimmer can coast over a hundred metres during a single breath.
      // Keep the three low-detail eyes with their reef through the exhale.
      const following = state.choirReef?.witnessed && animal.choirId === state.choirReef.id;
      const presence = 1 - (following ? smoothstep(192,258,distance) : smoothstep(125,185,distance));
      if (!presence) continue;
      const eyePixels = 4 * scale / (frame.uPixelAngle * Math.max(2, distance - 8 * scale));
      const form = this.bodies[eyePixels > 28 ? 0 : 1];
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const pitch = animal.pitch ?? 0, cp = Math.cos(pitch), sp = Math.sin(pitch);
      const globeWorld = globeOf(animal), [gx, gy, gz] = globeWorld;
      const focus = animal.focus ?? view.pose.pos;
      const tx = focus[0] - gx, ty = focus[1] - gy, tz = focus[2] - gz;
      const span = Math.max(.01, Math.hypot(tx, ty, tz));
      const forward = s*tx+c*tz;
      const shut = clamp(animal.shut ?? 0, 0, 1);
      const wake = animal.wake ?? -1, reveal = animal.turn ?? 0;
      const aim = animal.eyeAim;
      const role = animal.choirRole ?? -1;
      const singer = role >= 0 ? singers.get(animal.choirId) : null;
      const bloom = clamp(singer?.choirBloom ?? 0, 0, 1)*(1-smoothstep(.12,.98,singer?.shut ?? 0));
      const organ = role >= 0 && animal.choirId === state.choirReef?.id ? state.choirReef : null;
      const uniforms = {
        uAnimal: [x, y, z, yaw],
        uPitch: pitch, uPresence: presence, uEyeWorld: [gx, gy, gz], uShut: shut,
        uAwaken: [wake, reveal, animal.turnBend ?? 0],
        uChoir: [role, clamp(animal.choirReveal ?? 0,0,1), bloom, view.calm ? 1 : 0],
        uOrganBreath: organ ? reefBreath(x-organ.center[0],z-organ.center[2],organ.breath,organ.phase) : 0,
        uSinger: singer && singer !== animal ? globeOf(singer) : globeWorld,
        uEyeAim: aim ? [aim[0], aim[1], 1] : [0, 0, 0],
        uLife: [scale, animal.phase ?? 0, clamp(animal.gaze ?? 0, 0, 1), clamp(animal.pupil ?? .5, 0, 1)],
        uLook: [(c*tx-s*tz)/span, (cp*ty-sp*forward)/span, (sp*ty+cp*forward)/span, animal.choir ? 1 : 0],
      };
      const {opaque,webs} = form.groups[role >= 0 ? 'choir' : wake < 0 ? 'regular' : 'garden'];
      this.visible.push({ form, opaque, webs, uniforms, distance });
      if (animal !== state || view.calm || !state.visible) continue;
      const stare = clamp(state.warp ?? 0, 0, 1) * (1 - smoothstep(.2, .98, shut));
      const turnBend = wake >= 0 ? clamp(state.turnBend ?? 0, 0, 1) * (1 - smoothstep(.56, .98, shut)) : 0;
      if (Math.max(stare, turnBend) < .002) continue;
      const globe = [gx-frame.uCamPos[0], gy-frame.uCamPos[1], gz-frame.uCamPos[2]];
      const ahead = V.dot(globe, frame.uCamFwd);
      if (ahead <= 1) continue;
      const ndcX = V.dot(globe, frame.uCamRight) / (ahead * frame.uTan[0]);
      const ndcY = V.dot(globe, frame.uCamUp) / (ahead * frame.uTan[1]);
      const inFrame = 1 - smoothstep(.83, .997, Math.max(Math.abs(ndcX), Math.abs(ndcY)));
      if (!inFrame) continue;
      this.gazeWarp = stare * inFrame;
      this.turnBend = turnBend * inFrame;
      this.warp = Math.max(this.gazeWarp, this.turnBend);
      if (this.warp < .002) { this.warp = 0; continue; }
      this.field = [...globe, scale * (19 + 8 * this.turnBend)];
      this.phase = animal.phase ?? 0;
      // Project the actual tangent to the turning mantle into camera space.
      // This rotates the fold with the animal even while the swimmer rolls.
      const side = animal.turnSide ?? 1;
      const sweep = [side*c, .18*sp, -side*s];
      this.sweep = [V.dot(sweep, frame.uCamRight), V.dot(sweep, frame.uCamUp), reveal, this.turnBend];
      this.globe = [.5 + .5*(ndcX + frame.uJitter[0]), .5 + .5*(ndcY + frame.uJitter[1]),
                    Math.hypot(...globe), 2.8*scale];
    }
    this.visible.sort((a, b) => b.distance - a.distance);
  }

  draw(frame, light) {
    this.reef.draw(frame);
    for (const { form, opaque, uniforms } of this.visible) {
      this.solid.use(frame, light, uniforms);
      drawRanges(this.gl, form.model, opaque);
    }
  }

  refract(frame, post) {
    if (!this.warp) return false;
    const gl = this.gl;
    bindTarget(gl, post.scene.target);
    this.lens.use(frame, {
      uScene: post.world.tex, uSceneDist: post.world.dist,
      uLens: this.field, uWarp: this.gazeWarp, uLensPhase: this.phase, uTurn: this.sweep, uGlobe: this.globe,
    });
    fullscreen(gl);
    return true;
  }

  drawWebs(frame, light, water) {
    const gl = this.gl;
    for (const { form, webs, uniforms } of this.visible) {
      this.web.use(frame, light, uniforms, { uScene: water.tex, uSceneDist: water.dist });
      drawRanges(gl, form.model, webs);
    }
  }
}
