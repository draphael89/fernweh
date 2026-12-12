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
  constructor(gl, hart) {
    this.hart = hart;
    this.gl = gl;
    this.empty = gl.createVertexArray();
    this.echo = program(gl, 'crossing-echo', ECHO_VS, ECHO_FS);
    this.body = program(gl, 'hollow', HOLLOW_VS, HOLLOW_FS);
    const { position, uv, index } = hollowForm();
    this.form = mesh(gl, [{ loc: 0, size: 3, data: position }, { loc: 1, size: 4, data: uv }], index);
  }

  draw(frame, view) {
    const c = view.crossing;
    if (c?.herd?.shadow || c?.parting) {
      const h = c.herd || c.parting, pos = V.sub(h.shadow, view.camera.pos);
      const size = c.parting ? (0.53 + h.age * 0.64) * smoothstep(6.2, 5, h.age) : 0.53 * smoothstep(0, 1.24, h.time);
      this.body.use(frame, {
        uOffset: pos, uBasis: basis(V.norm(V.scale(pos, -1)), Math.cos(view.time * 0.9) * 0.43),
        uMotion: [view.time * 1.4, 0.95, h.warning ? 1 : 0.36, h.flash],
        uShape: [size, 1, 0, 0], uLock: 0, uExposure: view.sky.exposure,
      });
      this.form.draw();
      return;
    }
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
    const peak = mark?.kind === 'mountain';
    const beacon = mark && mark.kind !== 'gate' && !(peak && c.wyrm && c.distance < 125)
      && !c.hart && !c.herd && !c.bell && c.distance <= 5400;
    const grove = c.grove && c.awakened.has(c.grove.tree.id) ? c.grove : null;
    const field = c.form === 'human' || c.form === 'horse';
    if (!h && !beacon && !field && !c.parting && !grove && !c.wyrm && !c.veil && !c.ember) return;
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
    if (c.wyrm?.star) this.dragon(c.wyrm, eye, light, gold, fire);
    if (c.veil) this.veil(view.pose.pos, light, blue);
    if (c.ember) {
      const body = view.pose.pos, fade = smoothstep(0, .8, c.ember);
      light(0, body, body, gold, 0, 4.6, .34 * fade);
      light(9, body, body, fire, ((3.5 - c.ember) * 1.8) % 1, 4.5, 1.3 * fade, 7);
    }
    if (field) {
      this.field(c, light, gold, fire, blue, eye);
      if (c.hero.shift && !view.calm) {
        const p = view.pose.pos, t = 1 - c.hero.shift / .54;
        const low = V.add(p, [0, -1.17, 0]), high = V.add(p, [0, 1.4, 0]);
        const tint = c.oath === 'mercy' ? blue : gold;
        light(0, p, p, gold, 0, 2.59, .76 * (1 - t) ** 3);
        light(3, low, high, tint, t, .48 + t * .95, .77 * (1 - t), 5);
        light(9, p, p, gold, t, 3.94, 1.8, 9);
      }
      this.casts(c, view.pose.pos, view.wanderer?.palm, light, gold, blue);
    }
    if (grove && !h) {
      const mint = [0.16, 1, 0.77], base = grove.pos;
      const sky = V.add(base, [0, 21, 0]);
      const k = smoothstep(980, 420, V.dist(base, eye));
      light(5, base, base, mint, 0, 31, 0.47 * k, 2);
      light(3, base, sky, mint, 0, 2.12, 0.86 * k, 6);
      light(0, sky, sky, mint, 0, 8.2, (0.48 + 0.18 * Math.sin(view.time * 1.9)) * k);
    }
    if (c.parting) this.parting(c.parting, light, blue);
    if (h) this.sky(h, view, eye, light, gold, fire, blue);
    else if (beacon) this.beacon(c, eye, light, gold, fire, blue);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  beacon(c, eye, light, gold, fire, blue) {
    const mark = c.mark, peak = mark.kind === 'mountain';
    const base = [...mark.pos];
    const tint = c.watch || c.escape || peak ? fire : mark.kind === 'stone' ? gold : mark.kind === 'grove' ? [0.76, 0.38, 1] : blue;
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

  dragon(a, eye, light, gold, fire) {
    const star = V.mad(a.star, V.norm(V.sub(eye, a.star)), 1.2);
    if (a.phase === 'loose') {
      if (a.time < 1.6) {
        light(9, star, star, gold, a.time / 1.6, 33, 2.7, 14);
        light(2, star, star, gold, a.time / 1.6, 26, 2.1, 3);
      }
      return;
    }
    const open = a.phase === 'open', sealed = a.phase === 'bound';
    if (open || sealed) {
      const size = 2.1 + .26 * Math.sin(a.actor.clock * 5.6);
      light(0, star, star, fire, 0, 2.9 * size, .76);
      light(0, star, star, gold, 0, .78 * size, 2.1);
      light(8, star, star, open ? gold : fire, .46 * Math.sin(a.actor.clock * 1.4), size, .94, 3);
    }
    if (a.flash) {
      light(9, star, star, gold, 1 - a.flash, 9, 2.4, 9);
      light(2, star, star, fire, 1 - a.flash, 8, 2.4, 3);
    }
    if (a.mark && a.tell && a.timing < 1) {
      const { pos, radius } = a.mark;
      light(5, pos, pos, fire, 0, radius, 2.12, 3);
      light(5, pos, pos, a.window ? gold : fire, 0, radius * (1 - a.timing), 2.8, 2);
      light(0, star, star, fire, 0, 1 + 4.8 * a.timing, .65);
    }
    if (a.wave) {
      const { pos, radius } = a.wave;
      light(5, pos, pos, fire, 0, radius, 3.8, 4);
      if (a.window) light(5, pos, pos, gold, 0, radius - 1.2, 2, 2);
    }
  }

  parting({ mare, trail, age }, light, blue) {
    for (let i = 0; i < trail.length; i++) {
      const { hoof, born } = trail[i];
      const glow = smoothstep(1.24, 0, age - born);
      light(0, hoof, hoof, blue, 0, 1.15, glow * 0.8);
      if (i > 0) light(4, trail[i - 1].hoof, hoof, blue, 0, 0.32, glow, 2);
    }
    light(0, mare.pos, mare.pos, blue, 0, 4.1 + 1.4 * age, smoothstep(4.4, 3.1, age) * (0.42 + 0.21 * age));
  }

  veil(pos, light, blue) {
    light(8, pos, pos, blue, 0.15, 3.5, 1.36, 3);
    light(0, pos, pos, blue, 0, 5.8, 0.18);
  }

  sky(h, view, eye, light, gold, fire, blue) {
    if (h.ward) this.veil(view.pose.pos, light, blue);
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
    if (h.hit && !closing) {
      light(2, heart, heart, gold, 1 - h.hit, 11, 1.3, 2);
      light(9, heart, heart, gold, 1 - h.hit, 18, 2.66, 11);
    }
    if (h.counter) light(2, view.pose.pos, view.pose.pos, blue, 1 - h.counter, 9, 1.52, 2);
    if (closing) {
      const u = clamp(h.time / 1.4);
      light(0, h.pos, h.pos, gold, 0, 20 * (1 + u), 2.8 * (1 - u));
      light(2, h.pos, h.pos, gold, u, 55, 1.4, 3);
    }
  }

  bell(light, gold, fire, blue) {
    const a = this.hart.bell, sun = this.hart.sun;
    const tint = a.red > 0.47 ? fire : a.phase === 'draw' ? blue : gold;
    light(0, sun, sun, tint, 0, 2.3 + a.open, 0.125 + a.open * 0.49);
    if (a.flash) light(2, sun, sun, gold, 1 - a.flash, 2.7, 2.4, 2);
    if (a.mark) {
      const m = a.mark, side = a.hand * 2.6;
      const hand = V.add(a.pos, [Math.cos(a.yaw) * side, 4.37, Math.sin(a.yaw) * side]);
      light(5, m.pos, m.pos, fire, 0, 3.24, 1.81, 2);
      if (!m.hit) {
        light(5, m.pos, m.pos, a.window ? gold : fire, 0, (1 - a.timing) * 6.2, 1.56, 2);
        light(4, V.lerp(hand, m.pos, .18), hand, fire, 0, 0.63 * a.timing, 1.24, 4);
      } else {
        const t = clamp(m.age / .46);
        light(4, V.add(m.pos, [0, 38, 0]), m.pos, fire, 0, 2.37 * (1 - t), 2.45 * (1 - t), 5);
        light(2, m.pos, m.pos, fire, t, 5.2, 1.83, 3);
      }
    }
    if (a.wave) light(5, a.pos, a.pos, fire, 0, a.wave.radius, 2.81, 3);
    if (a.phase === 'draw') {
      light(2, sun, sun, blue, 1 - a.timing, 9, 1.73, 3);
      light(5, a.pos, a.pos, blue, 0, 18 * (1 - a.timing), 1.44);
    }
    if (a.phase === 'fall') {
      const t = clamp(a.time / 2.7);
      light(3, sun, V.add(sun, [0, 62, 0]), gold, t, 3.5 * t, 2.1 * (1 - t), 10);
      light(2, sun, sun, gold, clamp(t * 1.4), 19.5, 3.18, 3);
    }
  }

  field(c, light, gold, fire, blue, eye) {
    if (c.predator) {
      const a = c.predator, chest = V.add(a.pos, [0, a.height, 0]);
      const tint = c.hero.counter ? blue : fire;
      light(0, chest, chest, tint, 0, a.window ? 2.2 : 1.55, a.window ? .98 : .36);
      if (a.window && !c.hero.counter) light(5, a.pos, a.pos, fire, 0, 1.15, 1.68, 2);
    }
    if (this.hart.bell) this.bell(light, gold, fire, blue);
    if (c.herd) {
      const h = c.herd, m = h.mare.pos;
      const tail = V.add(m, [-Math.sin(h.mare.heading) * 7, -0.34, Math.cos(h.mare.heading) * 7]);
      light(0, m, m, blue, 0, 3.1, 0.21 + h.flash);
      if (h.active) light(4, tail, m, blue, 0, 0.39, 0.46, 3);
      else light(3, m, V.add(m, [0, 4, 0]), blue, 0, 0.31, 0.84, 4);
      const a = h.warning;
      if (a?.kind === 'star') {
        const tint = a.broken ? blue : fire;
        const size = h.distance < 24 ? 4.3 : 2.5;
        if (a.hit) light(2, m, m, tint, h.flash ? 1 - h.flash : clamp((a.age - a.time) * 1.5), 7, 1.48, 3);
        else {
          light(4, h.shadow, m, tint, 0, 0.8, 1.15, 4);
          light(0, m, m, tint, 0, size, 0.56);
          light(5, m, m, tint, 0, 8 - 6 * clamp(a.age / a.time), 1.5, 2);
        }
      } else if (a?.line) light(6, ...a.line, fire, 1, 0.89, 2.14, 3);
    }
    const a = this.hart.hart;
    if (a) {
      const sun = this.hart.sun;
      if (a === c.grace) {
        const t = clamp(a.time / 1.64), tint = a.phase === 'free' ? blue : gold;
        const clear = smoothstep(2.9, 6, V.dist(sun, eye));
        if (t < 1 && clear > 0) {
          light(0, sun, sun, tint, 0, 3.6 * (1 - t), .62 * clear);
          light(2, sun, sun, tint, t, 3.1, .82 * clear, 3);
          light(9, sun, sun, tint, t, 4.1, 1.97 * clear, 9);
        }
      } else light(0, sun, sun, a.red > 0.4 ? fire : gold, 0, 1.4 + a.red, 0.27 + 0.8 * a.red);
      if (a.active) {
        const heart = V.add(a.pos, [Math.sin(a.yaw) * 1.77, 2.18, -Math.cos(a.yaw) * 1.77]);
        if (a.exposed > 0.02) light(0, heart, heart, gold, 0, 1.57, a.exposed * 0.66);
        if (a.flash) light(2, heart, heart, gold, 1 - a.flash, 1.83, 1.4, 2);
        if (a.line) light(6, ...a.line, a.window ? gold : fire, a.timing, 1.85, 1.26, 3);
        if (a.mark) {
          const m = a.mark.pos, u = a.timing;
          const star = V.add(m, [0, 0.5 + 62 * (1 - u * u), 0]);
          light(5, m, m, fire, 0, 4.4, 1.5, 3);
          if (!a.mark.hit) {
            light(5, m, m, a.window ? gold : fire, 0, 4.4 * (1 - u), 1.9, 2);
            light(4, V.add(m, [0, 63, 0]), star, fire, 0, 0.74, 1.75, 4);
            light(0, star, star, fire, 0, 6, 2);
          } else light(0, m, m, fire, 0, 6, 1.8);
        }
        if (a.phase === 'rear') light(5, a.pos, a.pos, fire, 0, 1.5 + a.timing * 1.5, 1.7, 2);
        if (a.wave) light(5, a.pos, a.pos, fire, 0, a.wave.radius, 2.56, 3);
        if (a.phase === 'fall') {
          const t = clamp(a.time / 1.64);
          if (t < 1) light(2, sun, sun, gold, t, 6, 1.55, 3);
          light(3, sun, V.add(sun, [0, 2.4, 0]), gold, 0, 0.36, t * 1.64, 4);
        }
      }
    }
    const star = c.pursuit;
    if (star) {
      const t = clamp(star.age / 1.42);
      const size = star.radius, base = star.pos;
      const top = V.add(base, [0, 110, 0]);
      const head = V.add(base, [0, 0.72 + 78 * (1 - t * t), 0]);
      light(5, base, base, fire, 0, size, 1.36, 2);
      light(5, base, base, fire, 0, size * (1 - t), 1.43);
      light(4, top, head, fire, 0, 0.58, 1.53, 4);
      light(0, head, head, fire, 0, 5, 1.18);
      if (star.hit) light(2, head, head, fire, clamp((star.age - 1.42) * 1.6), size, 1.76, 3);
    }
  }

  strike(q, palm, light, gold, blue) {
    const t = clamp(q.age / .39);
    const size = q.riposte ? 1.72 : q.power > 1 ? 1.39 : .97;
    const colour = q.power > 1 ? blue : gold;
    const hand = palm || q.start;
    // The point of contact is the visible pupil, not the skeleton root.
    // Once the beast recoils, let the spark hang where it was struck.
    const a = this.hart.hart;
    let end = q.end;
    if (q.hit && !q.wild && this.hart.figure) {
      const heart = a && !q.blocked
        ? V.add(a.pos, [Math.sin(a.yaw) * 1.77, 2.18, -Math.cos(a.yaw) * 1.77])
        : this.hart.sun;
      end = V.lerp(heart, q.end, smoothstep(.28, 1, t));
    }
    light(7, hand, end, colour, t, size, 2.28, 3);
    light(0, hand, hand, colour, 0, size * .49, (1-t) * 1.7);
    if (q.hit || q.falling) {
      light(0, end, end, q.blocked ? gold : colour, 0, size * 1.73, (1-t) * 1.51);
      if (q.blocked) light(8, end, end, gold, t, size * 1.6, 1.5, 3);
      else light(9, end, end, colour, t, 1.62 * size, 3.2, q.power > 1 ? 13 : 7);
    }
    if (q.falling) {
      const star = [.71, .84, 1];
      light(10, V.add(end, [5, 110, -4]), end, star, t, 1.81 * (1-t), 3.04, 8);
      light(2, end, end, blue, t, 8.9, 1.86, 4);
      light(0, end, end, star, 0, 8.7, 2.37*(1-t));
      light(5, end, end, star, 0, 10 * (2*t-t*t), 2.58*(1-t), 2);
    }
  }

  casts(c, p, palm, light, gold, blue) {
    const g = c.hero;
    if (g.shot) this.strike(g.shot, palm, light, gold, blue);
    if (g.charge > 0 || g.counter > 0) {
      const ready = g.charge >= .54 || g.counter;
      const orb = palm || V.add(p, [0, .82, 0]);
      const tint = ready ? blue : gold;
      const heat = g.charge > 0 ? 1 : .58 * clamp(g.counter);
      light(8, p, orb, tint, .16, 1.12, 1.36*heat, 2);
      light(0, orb, orb, tint, 0, .6, ready ? 1.2*heat : g.charge);
      if (c.starfall && g.charge >= .9) light(0, orb, orb, [1, 1, 1], 0, 1.84, 2.37);
    }
    if (g.burst) {
      const u = clamp(g.burst.age / 0.85), base = g.burst.pos;
      light(5, base, base, gold, 0, g.burst.radius * (2 * u - u * u), 3 * (1 - u), 3);
      light(2, base, base, gold, u, 9.7, 1.87, 3);
    }
    if (g.flare > 0.01) light(8, p, p, blue, 1 - g.flare, 1.63, 3.2, 3);
    if (g.roll < 0.36) light(8, V.sub(p, [0, 0.65, 0]), p, gold, g.roll / 0.36, 0.92, 1.25, 2);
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
