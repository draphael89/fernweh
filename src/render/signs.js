// Draws the signs of places and the stars they gather (docs/calling.md). None of them is a
// marker: birds, falling light, leaves, water and small lights, all soft and none of them large.
// Nothing here keeps state: the same moment always draws the same picture.
import { program, mesh } from '../gl/gl.js';
import { boxVisible, smoothstep, TAU } from '../core/math.js';
import { createRng, hashInts } from '../core/rng.js';
import { SHAPES, skyDirections, ARRIVE, ABIDE } from '../world/constellations.js';
import * as S from './sign-shaders.js';
import { BeastView } from './beasts.js';

// Three world-grounded emissive registers:
// 1) Warm sunlit gold/dust (Breaths, Spouts, Wisps, Thread, Arches, Spires)
// 2) Cool moon/sea luminescence (Whale, Sky Constellations, Choir resonance)
// 3) Ancient emerald/teal (Sleeper, Standing Stones, Mystery)
const WHITE = [[0.94, 0.93, 0.89], [0.80, 0.86, 0.92]];
const MOON = [[0.50, 0.76, 0.96], [0.74, 0.88, 1.0]];
const EMERALD = [[0.28, 0.78, 0.64], [0.38, 0.88, 0.74]];
const WISP = [0.98, 0.86, 0.52];
const THREAD = [0.96, 0.80, 0.44];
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
      stream: p('stream', S.STREAM_VS, S.STREAM_FS),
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
    this.thread = new Float32Array(96 * 4);
    this.beasts = new BeastView(gl);
    this.from = new Float32Array(21 * 4);
    this.to = new Float32Array(21 * 4);
    this.dirs = SHAPES.map(skyDirections);
    // What is to be drawn by each program, soft and still things first, then what moves.
    this.soft = ['shaft', 'haze', 'glow'];
    this.fine = ['ring', 'falling', 'choir', 'ridge', 'breath', 'spout', 'bird', 'stream', 'spark'];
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
    // What has come down from the stars, behind the small things.
    if (fine) this.beasts.draw(frame, view, common);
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
      if (name === 'stream') gl.drawArrays(gl.TRIANGLES, 0, item.count);
      else gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, item.count);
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
        add('bird', 31, { ...at, uBase: here, uRadius: 120, uTall: 250, uGull: [0, 0, 0] });
      } else if (s.type === 'gull') {
        if (fine && sees(s, 8, -7, 7)) add('bird', 1, { ...at, uBase: here, uRadius: 1, uTall: 0, uGull: [1, s.heading, s.bank] });
      } else if (s.type === 'shaft') {
        if (!sees(s, 55, 0, 260)) continue;
        // Ancient emerald/teal aura + subtle circling birds over unread Standing Stones (no stark laser).
        const colour = mix3(EMERALD[0], EMERALD[1], night);
        const farShaft = smoothstep(80, 240, s.d);
        if (soft) {
          if (farShaft > 0.01) {
            add('shaft', 1, { uBase: [s.x, s.y + 1.5, s.z], uRise: 105, uWidth: 32, uColour: colour, uAmount: s.amount * farShaft * 0.78 * (1.0 - 0.25 * night), uKey: s.seed });
          }
          glow([s.x, s.y + 3, s.z], 7.5, 4.5, colour, s.amount * (0.58 + 0.28 * (1 - farShaft)), 0.35 * (1 - farShaft), s.seed);
        }
        if (fine && s.d < 2000) {
          add('falling', s.d < 1100 ? 56 : 36, { ...at, uAmount: s.amount * 0.9, uBase: here, uColour: colour });
          if (!s.found) add('bird', 7, { ...at, uAmount: s.amount * farShaft * 0.9, uBase: [s.x, s.y + 18, s.z], uRadius: 32, uTall: 120, uGull: [0, 0, 0] });
        }
      } else if (s.type === 'motes') {
        if (!fine || !sees(s, s.radius + 20, -60, 260)) continue;
        add('ring', 210, { ...at, uAmount: s.amount * 1.18, uBase: here, uRadius: s.radius });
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
        if (soft) glow(here, 11, 16, WISP, s.amount * 1.35, 1.2, s.seed);
        if (fine) add('spark', 52, { ...at, uBase: here, uColour: WISP, uWide: 4.1, uRising: 15 });
      } else if (s.type === 'choir') {
        if (!sees(s, 40, -20, 130)) continue;
        if (soft) {
          if (s.d < 1500) this.rings.push(s);
          add('haze', 14, { uBase: here, uColourA: MOON[0], uColourB: MOON[1], uAmount: s.amount * smoothstep(200, 800, s.d) * 1.1, uKey: s.seed, uTall: 95, uWide: 9 });
        }
        if (fine) add('choir', s.d > 900 ? 90 : 140, { ...at, uBase: here, uRung: s.rung });
      } else if (s.type === 'light') {
        const colour = s.wisp ? WISP : THREAD;
        if (soft) glow(here, 4.2, 7, colour, s.amount, 1, s.seed);
        if (fine) add('spark', 14, { ...at, uBase: here, uColour: colour, uWide: 1.8, uRising: 0 });
      } else if (s.type === 'stream') {
        if (fine && s.points.length > 2) this.stream(add, s);
      } else if (s.type === 'ridge') {
        if (!fine || !sees(s, 75, -5, 110)) continue;
        add('ridge', 28, { ...at, uBase: here, uColourA: s.colours[0], uColourB: s.colours[1] });
      }
    }
  }

  // The streamer behind the thread light, as one strip along its points.
  stream(add, s) {
    const n = Math.min(s.points.length, 96);
    let length = 0;
    for (let i = 0; i < n; i++) {
      this.thread.set(s.points[i], i * 4);
      if (i) length += Math.hypot(s.points[i][0] - s.points[i - 1][0], s.points[i][1] - s.points[i - 1][1], s.points[i][2] - s.points[i - 1][2]);
    }
    add('stream', (n - 1) * 6, { uPts: this.thread, uCount: n, uSpacing: length / (n - 1), uColour: s.wisp ? WISP : THREAD, uAmount: s.amount, uKey: 0.37, uBase: [0, 0, 0] });
  }

  // Found places gather into three figures, faint in the sky and clear at night.
  stars(frame, view, common) {
    const stars = view.stars;
    const sets = stars?.sets;
    if (!sets || !stars.found) return;
    const { gl } = this;
    let dots = 0;
    const lines = [];
    // The figure whose creature is down has left its place.
    const b = stars.beast;
    const gone = b ? smoothstep(0, 3, b.age) * (1 - smoothstep(ARRIVE + ABIDE + 6, ARRIVE + ABIDE + 9, b.age)) : 0;
    sets.forEach((set, f) => {
      const here = 1 - (b && b.index === f ? gone * 0.9 : 0);
      const whole = set.filled >= 7;
      const fresh = whole && stars.flare < 40 ? 1 - stars.flare / 40 : 0;
      for (let i = 0; i < set.filled; i++) {
        this.from.set([...this.dirs[f][i], (0.75 + (whole ? 0.2 : 0) + fresh * 1.5) * here], dots * 4);
        this.to.set([0, 0, 0, 0], dots * 4);
        dots++;
      }
      // The next star, gathering: brighter with each find that goes into it.
      if (f === stars.active && !whole && set.have > 0) {
        this.from.set([...this.dirs[f][set.filled], 0.14 + 0.4 * (set.have / set.need)], dots * 4);
        this.to.set([0, 0, 0, 0], dots * 4);
        dots++;
      }
      for (const [a, c] of SHAPES[f].lines) if (a < set.filled && c < set.filled) lines.push([this.dirs[f][a], this.dirs[f][c], ((whole ? 1.6 : 0.8) + fresh * 3) * here]);
    });
    if (!dots) return;
    gl.bindVertexArray(this.empty);
    this.programs.sky.use(frame, common, { uFrom: this.from, uTo: this.to });
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, dots);
    lines.forEach(([a, c, k], i) => {
      this.from.set([...a, k], i * 4);
      this.to.set([...c, 1], i * 4);
    });
    if (lines.length) {
      this.programs.sky.use(frame, common, { uFrom: this.from, uTo: this.to });
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, lines.length);
    }
  }
}
