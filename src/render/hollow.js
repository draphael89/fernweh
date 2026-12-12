import { mesh, program } from '../gl/gl.js';
import { V, clamp, smoothstep } from '../core/math.js';
import { HOLLOW_VS, HOLLOW_FS, ECHO_VS, ECHO_FS } from '../shaders/hollow.js';
import { hollowForm } from './hollow-form.js';

const basis = (face, roll) => {
  const right = V.norm(V.cross([0, 1, 0], face));
  const up = V.cross(face, right);
  const wing = V.add(V.scale(right, Math.cos(roll)), V.scale(up, Math.sin(roll)));
  return [...wing, ...V.cross(face, wing), ...face];
};

export class HollowView {
  constructor(gl) {
    this.gl = gl;
    this.empty = gl.createVertexArray();
    this.echo = program(gl, 'crossing-echo', ECHO_VS, ECHO_FS);
    this.body = program(gl, 'hollow', HOLLOW_VS, HOLLOW_FS);
    const { position, uv, index } = hollowForm();
    this.form = mesh(gl, [{ loc: 0, size: 3, data: position }, { loc: 1, size: 4, data: uv }], index);
  }

  draw(frame, view) {
    const c = view.crossing;
    if (c?.sentry) {
      const w = c.sentry;
      const pos = V.sub(w.pos, view.camera.pos);
      pos[1] += (w.kind === 'isles' ? 167 : 288) + Math.sin(view.time) * 8;
      const size = 1.4 * smoothstep(28, 94, V.len(pos)) * smoothstep(2300, 1600, V.len(pos));
      if (size < 0.001) return;
      this.body.use(frame, {
        uOffset: pos, uBasis: basis(V.norm(V.scale(pos, -1)), Math.sin(view.time * 0.55) * 0.12),
        uMotion: [view.time, 0.9, 0.42, 0],
        uShape: [size, 1, 0, 0], uLock: 0, uExposure: view.sky.exposure,
      });
      this.form.draw();
      return;
    }
    if (c?.watch && c.mark) {
      // The canopy can hide the sky completely. A second, smaller eye opens
      // immediately above the stone and turns with the horse.
      const rise = smoothstep(0, 0.88, c.watch) * smoothstep(4.6, 4.32, c.watch);
      const pos = V.sub(c.mark.pos, view.camera.pos);
      pos[1] += 3.7 + 1.85 * rise + 0.25 * Math.sin(3 * c.watch);
      const size = Math.min(0.49, 0.042 * V.len(pos)) * rise;
      if (size < 0.001) return;
      this.body.use(frame, {
        uOffset: pos, uBasis: basis(V.norm(V.scale(pos, -1)), Math.sin(c.watch * 2) * 0.09),
        uMotion: [c.watch * 2.1, 1, rise, c.tired],
        uShape: [size, 0, 0, 0], uLock: 0, uExposure: view.sky.exposure,
      });
      this.form.draw();
      return;
    }
    const h = c?.fight;
    if (!h) return;
    const pos = V.sub(h.pos, view.camera.pos);
    const near = smoothstep(6, 37, V.len(pos));
    const size = (h.elder ? 1.48 : 1.08) * near * smoothstep(0, 0.84, h.age);
    if (size < 0.001) return;
    this.body.use(frame, {
      uOffset: pos, uBasis: basis(h.facing, h.bank),
      uMotion: [h.wing, h.red, h.open, h.hit],
      uShape: [size, h.elder ? 1 : 0, h.phase === 'scatter' ? clamp(h.time / 1.8) : 0, 0],
      uLock: h.ready && h.aimed ? 1 : 0, uExposure: view.sky.exposure,
    });
    this.form.draw();
  }

  overlay() {
    return { draw: (frame, view, dist) => this.drawLight(frame, view, dist) };
  }

  drawLight(frame, view, dist) {
    const c = view.crossing;
    if (!c || !view.playing) return;
    const h = c.fight, mark = c.mark;
    if (!h && (!mark || mark.kind === 'gate' || c.distance > 5400)) return;
    const { gl, echo } = this;
    const eye = view.camera.pos;
    const gold = [1.0, 0.63, 0.18], fire = [1.0, 0.039, 0.008], blue = [0.2, 0.88, 1];
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.empty);
    echo.use(frame, { uSceneDist: dist, uExposure: view.sky.exposure });
    const light = (kind, a, b, tint, progress, size, intensity, count = 1) => {
      echo.use({ uFrom: V.sub(a, eye), uTo: V.sub(b, eye), uTint: tint, uEcho: [kind, progress, size, intensity] });
      gl.drawArrays(gl.TRIANGLES, 0, kind === 0 ? 6 : count * 384);
    };
    if (h) {
      const size = h.elder ? 1.45 : 1;
      const heart = V.mad(h.pos, h.facing, 3.9 * size);
      const closing = h.phase === 'scatter';
      if (!closing && V.dist(eye, heart) > 6) {
        const pulse = 0.5 + 0.5 * Math.sin(h.age * 5.4);
        light(0, heart, heart, h.red > 0.38 ? fire : gold, 0, size * (7 + 4 * pulse),
          h.red > 0.38 ? h.red * (0.12 + 0.09 * pulse) : h.open * (h.aimed ? 0.11 : 0.04));
      }
      if (h.shot) {
        const q = h.shot, u = q.time / q.duration;
        light(1, q.start, q.end, q.power > 1 ? blue : gold, u, 1, 1.8, 4);
        const p = V.lerp(q.start, q.end, u);
        light(0, p, p, gold, 0, 6, 0.8);
      }
      if (h.dart) {
        const tint = h.phase === 'echo' ? gold : fire;
        light(4, heart, h.dart, tint, 0, 1.7, 1.6, 4);
        light(0, h.dart, h.dart, tint, 0, 7, 3.5);
        if (h.phase === 'echo') light(2, h.dart, h.dart, tint, 0.5, 13, 1.9, 2);
      }
      if (h.hit && !closing) light(2, heart, heart, gold, 1 - h.hit, 11, 1.3, 2);
      if (h.counter) light(2, view.pose.pos, view.pose.pos, blue, 1 - h.counter, 9, 1.52, 2);
      if (closing) {
        const u = clamp(h.time / 1.4);
        light(0, h.pos, h.pos, gold, 0, 20 * (1 + u), 2.8 * (1 - u));
        light(2, h.pos, h.pos, gold, u, 55, 1.4, 3);
      }
    } else {
      const base = [...mark.pos];
      const tint = c.watch || c.escape ? fire : mark.kind === 'stone' ? gold : blue;
      const d = V.dist(base, eye);
      const size = clamp(d * 0.009, 1.5, 60);
      const strength = (0.4 + 0.4 * c.listen + 0.8 * smoothstep(0, 2, c.beacon)) * smoothstep(4, 16, d);
      if (mark.kind === 'singer') {
        light(0, base, base, tint, 0, 45, smoothstep(200, 660, d) * strength);
      } else {
        if (mark.kind === 'deep') base[1] = 1;
        const high = V.add(base, [0, c.watch ? 5 : clamp(d * 0.13, 9, 270), 0]);
        if (c.escape) {
          const t = c.escape.time;
          light(2, high, high, fire, clamp(t / 2.8), 18, 1.5, 3);
          light(0, high, high, fire, 0, 9, 0.8);
        }
        light(3, base, high, tint, 0, size, strength, 4);
        const star = V.lerp(base, high, 0.7);
        light(0, star, star, tint, 0, size * 3.2, strength);
      }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  drawUnderwater(frame, view) {
    const r = view.crossing?.reply;
    if (!r) return;
    const pos = V.sub(r.pos, view.camera.pos);
    const size = Math.min(0.26, V.len(pos) * 0.028) * smoothstep(0, 0.45, r.time);
    if (size < 0.001) return;
    this.body.use(frame, {
      uOffset: pos, uBasis: basis(V.norm(V.scale(pos, -1)), Math.sin(r.time * 1.8) * 0.29),
      uMotion: [r.time * 2.4, r.open ? 0 : 1, r.open ? 1 : 0, 0],
      uShape: [size, 1, 0, 1], uLock: r.open ? 1 : 0, uExposure: view.sky.exposure * 0.42,
    });
    this.form.draw();
  }
}
