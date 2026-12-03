// Draws the signs of places and the stars they gather (docs/calling.md). None of them is a
// marker: birds, falling light, leaves, water and small lights, all soft and none of them large.
// Nothing here keeps state: the same moment always draws the same picture.
import { program, mesh } from '../gl/gl.js';
import { boxVisible, smoothstep, TAU } from '../core/math.js';
import { createRng, hashInts } from '../core/rng.js';
import { SHAPES, skyDirections } from '../world/constellations.js';
import * as S from './sign-shaders.js';

const WHITE = [[0.96, 0.98, 1.0], [0.82, 0.9, 1.0]];
const BLUE = [[0.4, 0.66, 1.0], [0.62, 0.52, 1.0]];
const WISP = [0.72, 1.0, 0.62];
const THREAD = [1.0, 0.8, 0.42];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Seven small standing stones round a ring, each a tapered, crooked six-sided block.
function choirStones(gl, seed) {
  const rng = createRng(hashInts(seed, 0xc401));
  const pos = [], nor = [], foot = [];
  const SIDES = 6;
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * TAU;
    const at = [Math.cos(a) * 16, Math.sin(a) * 16, k];
    const tall = rng.range(2.4, 4.2), wide = rng.range(0.55, 0.9);
    const lean = [rng.range(-0.35, 0.35), rng.range(-0.35, 0.35)];
    const ring = (y, r, shift) => Array.from({ length: SIDES }, (_, j) => {
      const t = (j / SIDES) * TAU + a;
      const rr = r * (0.8 + 0.4 * rng());
      return [Math.cos(t) * rr + lean[0] * shift, y, Math.sin(t) * rr + lean[1] * shift];
    });
    const rings = [ring(0, wide * 1.15, 0), ring(tall * 0.55, wide * 0.95, 0.5), ring(tall, wide * 0.6, 1)];
    const top = [lean[0], tall + rng.range(0.15, 0.5), lean[1]];
    const tri = (p, q, r) => {
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1;
      for (const point of [p, q, r]) {
        pos.push(...point);
        nor.push(n[0] / l, n[1] / l, n[2] / l);
        foot.push(...at);
      }
    };
    for (let j = 0; j < SIDES; j++) {
      const n = (j + 1) % SIDES;
      for (let h = 0; h + 1 < rings.length; h++) {
        tri(rings[h][j], rings[h + 1][j], rings[h][n]);
        tri(rings[h][n], rings[h + 1][j], rings[h + 1][n]);
      }
      tri(top, rings[2][n], rings[2][j]);
    }
  }
  return mesh(gl, [
    { loc: 0, data: new Float32Array(pos), size: 3 },
    { loc: 1, data: new Float32Array(nor), size: 3 },
    { loc: 2, data: new Float32Array(foot), size: 3 },
  ]);
}

export class Signs {
  constructor(gl, land, seed) {
    Object.assign(this, { gl, land });
    const p = (name, vs, fs = S.PUFF_FS) => program(gl, `sign-${name}`, vs, fs);
    this.programs = {
      ring: p('ring', S.RING_VS),
      breath: p('breath', S.BREATH_VS),
      haze: p('haze', S.HAZE_VS),
      spout: p('spout', S.SPOUT_VS),
      choir: p('choir', S.CHOIR_VS),
      spark: p('spark', S.SPARK_VS),
      points: p('points', S.POINTS_VS),
      ridge: p('ridge', S.RIDGE_VS),
      falling: p('falling', S.FALLING_VS),
      bird: p('bird', S.BIRD_VS, S.BIRD_FS),
      shaft: p('shaft', S.SHAFT_VS, S.SHAFT_FS),
      glow: p('glow', S.GLOW_VS, S.GLOW_FS),
      stone: p('stone', S.STONE_VS, S.STONE_FS),
      sky: p('sky', S.SKY_VS, S.SKY_FS),
    };
    this.empty = gl.createVertexArray();
    this.stones = choirStones(gl, seed);
    this.points = [new Float32Array(64 * 4), new Float32Array(64 * 4)];
    this.from = new Float32Array(21 * 4);
    this.to = new Float32Array(21 * 4);
    this.dirs = SHAPES.map(skyDirections);
    // What is to be drawn by each program, soft and still things first, then what moves.
    this.soft = ['shaft', 'haze', 'glow'];
    this.fine = ['ring', 'falling', 'choir', 'ridge', 'breath', 'spout', 'bird', 'spark', 'points'];
    this.queue = Object.fromEntries([...this.soft, ...this.fine].map((name) => [name, []]));
    this.rings = [];
    this.visible = true;
    this.without = null;      // the id of one place whose sign is left out, for judging it alone
    this.split = false;       // true once the fine things have a pass of their own
  }

  // The small moving things, drawn after the picture is steadied so that it does not smear
  // them. Without this pass they are drawn with the rest.
  overlay() {
    this.split = true;
    return { draw: (frame, view, distTex, planes) => this.pass(frame, view, distTex, planes, false, true) };
  }

  draw(frame, view, distTex, planes) {
    this.pass(frame, view, distTex, planes, true, !this.split);
  }

  pass(frame, view, distTex, planes, soft, fine) {
    if (!this.visible || !view.signs) return;
    const { gl } = this;
    const common = { uSceneDist: distTex, uExposure: view.sky.exposure };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (soft) this.stars(frame, view, common);
    this.gather(view, planes, soft, fine);
    // A program at a time, so the frame's uniforms and textures are set only once for each.
    for (const name of this.soft) this.drain(name, frame, common);
    if (this.rings.length) this.stoneRings(frame, common);
    for (const name of this.fine) this.drain(name, frame, common);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  drain(name, frame, common) {
    const list = this.queue[name];
    if (!list.length) return;
    const { gl } = this;
    const program = this.programs[name];
    program.use(frame, common);
    gl.bindVertexArray(this.empty);
    for (const item of list) {
      program.use(item.uniforms);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, item.count);
    }
    list.length = 0;
  }

  stoneRings(frame, common) {
    const { gl } = this;
    const program = this.programs.stone;
    program.use(frame, common);
    gl.enable(gl.CULL_FACE);
    for (const s of this.rings) {
      program.use({ uBase: [s.x, s.y, s.z], uAmount: 1, uRung: s.rung });
      this.stones.draw();
    }
    gl.disable(gl.CULL_FACE);
    this.rings.length = 0;
  }

  gather(view, planes, soft, fine) {
    const cam = view.camera.pos;
    const night = view.sky.night;
    const queue = this.queue;
    for (const name in queue) queue[name].length = 0;
    this.rings.length = 0;
    const sees = (s, across, low, high) => !planes || boxVisible(planes, s.x - cam[0] - across, s.y - cam[1] + low, s.z - cam[2] - across, s.x - cam[0] + across, s.y - cam[1] + high, s.z - cam[2] + across);
    const add = (name, count, uniforms) => queue[name].push({ count, uniforms });
    const glow = (here, size, least, colour, amount, core, key) => add('glow', 1, { uBase: here, uSize: size, uLeast: least, uColour: colour, uAmount: amount, uCore: core, uKey: key });

    for (const s of view.signs) {
      if (this.without !== null && s.id === this.without) continue;
      const at = { uAmount: s.amount, uKey: s.seed };
      const here = [s.x, s.y, s.z];
      if (s.type === 'wheel') {
        if (!fine || !sees(s, 190, -40, 300)) continue;
        add('bird', 31, { ...at, uBase: here, uRadius: 120, uTall: 250 });
      } else if (s.type === 'shaft') {
        if (!sees(s, 30, 0, 460)) continue;
        const colour = mix3([1.0, 0.9, 0.66], [0.56, 0.72, 1.0], night);
        if (soft) {
          add('shaft', 1, { uBase: [s.x, s.y + 1.5, s.z], uRise: 400, uWidth: 4.5, uColour: colour, uAmount: s.amount * (0.88 - 0.42 * night), uKey: s.seed });
          glow([s.x, s.y + 3, s.z], 5, 3, colour, s.amount * 0.45, 0, s.seed);
        }
        if (fine && s.d < 1100) add('falling', 26, { ...at, uBase: here, uColour: colour });
      } else if (s.type === 'motes') {
        if (!fine || !sees(s, s.radius + 20, -60, 260)) continue;
        add('ring', 190, { ...at, uBase: here, uRadius: s.radius });
      } else if (s.type === 'breath') {
        if (!sees(s, 130, -20, 400)) continue;
        const colours = { uColourA: s.colours[0], uColourB: s.colours[1] };
        if (soft) add('haze', 14, { uBase: here, ...colours, uAmount: s.amount * smoothstep(250, 900, s.d), uKey: s.seed, uTall: 320, uWide: 11 });
        if (fine) add('breath', s.d > 1500 ? 230 : 420, { ...at, ...colours, uBase: here });
      } else if (s.type === 'spout') {
        if (!sees(s, 90, -10, 230)) continue;
        if (soft) add('haze', 14, { uBase: here, uColourA: WHITE[0], uColourB: WHITE[1], uAmount: s.amount * smoothstep(200, 800, s.d) * (0.75 + 0.5 * s.level), uKey: s.seed, uTall: 170, uWide: 8 });
        if (fine) add('spout', 260, { ...at, uBase: here, uLevel: s.level });
      } else if (s.type === 'wisp') {
        if (!sees(s, 20, -20, 60)) continue;
        if (soft) glow(here, 12, 18, WISP, s.amount * 1.45, 1.3, s.seed);
        if (fine) add('spark', 54, { ...at, uBase: here, uColour: WISP, uWide: 4.2, uRising: 16 });
      } else if (s.type === 'choir') {
        if (!sees(s, 40, -20, 130)) continue;
        if (soft) {
          if (s.d < 1500) this.rings.push(s);
          add('haze', 14, { uBase: here, uColourA: BLUE[0], uColourB: BLUE[1], uAmount: s.amount * smoothstep(200, 800, s.d) * 1.4, uKey: s.seed, uTall: 105, uWide: 9 });
        }
        if (fine) add('choir', s.d > 900 ? 105 : 168, { ...at, uBase: here, uRung: s.rung });
      } else if (s.type === 'light') {
        const colour = s.wisp ? WISP : THREAD;
        if (soft) glow(here, 4.2, 7, colour, s.amount, 1, s.seed);
        if (fine) {
          add('spark', 14, { ...at, uBase: here, uColour: colour, uWide: 1.8, uRising: 0 });
          if (s.tail.length) this.dots(add, 0, s.tail, colour, s.amount * 0.9, 0.5, 0.8, 2);
        }
      } else if (s.type === 'trail') {
        if (fine) this.dots(add, 1, s.points.slice(-64), WISP, s.amount, 0.62, 2.0, 5);
      } else if (s.type === 'ridge') {
        if (!fine || !sees(s, 75, -5, 110)) continue;
        add('ridge', 28, { ...at, uBase: here, uColourA: s.colours[0], uColourB: s.colours[1] });
      }
    }
  }

  // Motes at set points, in one of the two lists kept for them.
  dots(add, which, list, colour, amount, size, scatter, each) {
    const n = Math.min(list.length, 64);
    const points = this.points[which];
    for (let i = 0; i < n; i++) points.set(list[i], i * 4);
    add('points', n * each, { uPts: points, uColour: colour, uAmount: amount, uSize: size, uScatter: scatter, uEach: each, uKey: 0.37, uBase: [0, 0, 0] });
  }

  // Found places gather into three figures, faint in the sky and clear at night.
  stars(frame, view, common) {
    const sets = view.stars?.sets;
    if (!sets || !view.stars.found) return;
    const { gl } = this;
    let dots = 0;
    const lines = [];
    sets.forEach((set, f) => {
      if (!set.filled) return;
      const whole = set.filled >= 7;
      const fresh = whole && view.stars.flare < 40 ? 1 - view.stars.flare / 40 : 0;
      for (let i = 0; i < set.filled; i++) {
        this.from.set([...this.dirs[f][i], 0.75 + (whole ? 0.2 : 0) + fresh * 1.5], dots * 4);
        this.to.set([0, 0, 0, 0], dots * 4);
        dots++;
      }
      for (const [a, b] of SHAPES[f].lines) if (a < set.filled && b < set.filled) lines.push([this.dirs[f][a], this.dirs[f][b], (whole ? 1.6 : 0.8) + fresh * 3]);
    });
    gl.bindVertexArray(this.empty);
    this.programs.sky.use(frame, common, { uFrom: this.from, uTo: this.to });
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, dots);
    lines.forEach(([a, b, k], i) => {
      this.from.set([...a, k], i * 4);
      this.to.set([...b, 1], i * 4);
    });
    if (lines.length) {
      this.programs.sky.use(frame, common, { uFrom: this.from, uTo: this.to });
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, lines.length);
    }
  }
}
