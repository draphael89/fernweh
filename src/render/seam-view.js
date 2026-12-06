// The mark of a cut not yet cast: light laid on the land where the Cleave would fall, shown
// while it is aimed (src/spell/sandbox.js). It is not a shape of its own. Every point the eye
// already sees is asked what the land itself would be asked once the cut is cast (SHAPES_GLSL):
// how much rock the cleft would take from it, and how much the heap would lay on it. So the
// mark lies on the ground, the trees and the cliffs as they are drawn, and cannot say one thing
// while the cut does another. A cut that is refused shows its line in grey and nothing else.
import { program, fullscreen } from '../gl/gl.js';
import { SHAPES_GLSL, rowsOf, firstDraw } from '../world/edits.js';
import { CLEAVE } from '../world/cleave.js';

const FS = `
${SHAPES_GLSL}
uniform sampler2D uSceneDist;
uniform vec3 uCamPos, uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uPixelAngle;
uniform vec4 uLine;              // the line as it was aimed: a.xz, b.xz
uniform float uHalf;             // half the cut's width
uniform vec4 uCleftA, uCleftB;   // the cleft it would cut, as the land keeps one
uniform vec4 uHeapA, uHeapB;     // and the heap its rock would make
uniform float uWill;             // 1: it will cut. 0: it is refused
uniform float uOut;              // the end the rock leaves by: 1 for b, -1 for a
uniform float uBeat;             // how long the mark has been held, by the clock on the wall, s
uniform float uGain;             // one over the exposure the picture is shown at
uniform float uPass;             // 0: the ground lit where it lies. 1: the lines drawn over it
in vec2 vUv;
out vec4 oColor;
void main() {
  float raw = texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r;
  if (raw <= 0.0 || raw > 60000.0) discard;        // the traveller's own body; the sky
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 wp = uCamPos + rd * raw;
  vec2 ab = uLine.zw - uLine.xy;
  float len = max(length(ab), 1e-3);
  vec2 dir = ab / len, q = wp.xz - uLine.xy;
  float s = dot(q, dir), d = dot(q, vec2(-dir.y, dir.x));

  // The line itself: its two sides and its two ends, never thinner than the eye can hold.
  float w = max(1.6, 1.5 * raw * uPixelAngle);
  float within = step(0.0, s) * step(s, len);
  float side = (1.0 - smoothstep(0.5 * w, w, abs(abs(d) - uHalf))) * within;
  float end = (1.0 - smoothstep(0.5 * w, w, min(abs(s), abs(s - len)))) * step(abs(d), uHalf);
  float line = max(side, end);

  // The rock that would go, and the way it would leave.
  float take = uWill * cleftTake(wp.xz, 1.0, wp.y, uCleftA, uCleftB);
  float body = smoothstep(0.0, 3.0, take);
  float along = fract((s * uOut + abs(d) * 0.9 - uBeat * 30.0) / 44.0);
  float arrow = smoothstep(0.78, 0.84, along) * (1.0 - smoothstep(0.92, 0.98, along)) * within * step(abs(d), uHalf - w) * uWill;

  // Where it would come to lie.
  float lain = uWill * heapGive(wp.xz, 1.0, uHeapA, uHeapB) / max(uHeapB.z, 1e-3);
  float fan = smoothstep(0.01, 0.05, lain);
  float rim = fan * (1.0 - smoothstep(0.05, 0.14, lain));

  float breath = 0.92 + 0.08 * sin(uBeat * 4.0);
  vec3 hue = mix(vec3(0.62, 0.64, 0.7), vec3(1.0, 0.82, 0.5), uWill);
  if (uPass < 0.5) {
    // What would go and where it would lie are the ground's own colours made brighter, by the
    // same share at noon and by night: this is added to the picture times the picture.
    float lit = (body * 1.5 + arrow * 2.6 + fan * (0.7 + 1.6 * lain)) * breath;
    if (lit <= 0.003) discard;
    oColor = vec4(hue * lit, 0.0);
    return;
  }
  float lit = mix(line * 0.55, (line * 2.2 + rim * 0.9) * breath, uWill);
  if (lit <= 0.003) discard;
  // A little of what lies under a line is covered, so that it shows on snow and bright sand too.
  oColor = vec4(hue * lit * uGain, clamp(lit * 0.4, 0.0, 0.6));
}`;

// A mark that lights nothing: the shader's first run, before any cut is aimed.
const NONE = { line: [1e7, 1e7, 1e7 + 1, 1e7], half: 1, cleft: [[0, 0, 1, 0], [1e7, 1e7, 1, 1]], heap: [[0, 0, 1, 0], [1, 1, 0, 0]], will: 0, out: 1 };

export class SeamView {
  constructor(gl) {
    this.gl = gl;
    this.program = program(gl, 'seam', null, FS);
    this.mark = null;
    this.beat = 0;        // set by whoever holds the mark
    this.warm = false;
  }

  // line: { from, to } as the aim fitted it. plan: what the planner made of it.
  show(line, plan) {
    if (!line.from) return this.hide();
    const will = plan.ok ? 1 : 0;
    this.mark = {
      line: [...line.from, ...line.to], will,
      half: will ? plan.cleft.half : CLEAVE.half,
      cleft: will ? rowsOf(plan.cleft) : NONE.cleft,
      heap: will ? rowsOf(plan.heap) : NONE.heap,
      out: will ? plan.sign : 1,
    };
  }

  hide() { this.mark = null; }

  paint(frame, view, distTex, m) {
    const { gl } = this;
    // Lines as bright by night as by day would blind: the night's picture is a dark one.
    const gain = (1 - 0.45 * (view.sky.night || 0)) / Math.max(view.sky.exposure * (view.exposureBias ?? 1), 1e-4);
    const u = {
      uSceneDist: distTex, uLine: m.line, uHalf: m.half, uCleftA: m.cleft[0], uCleftB: m.cleft[1], uHeapA: m.heap[0], uHeapB: m.heap[1],
      uWill: m.will, uOut: m.out, uBeat: this.beat, uGain: gain,
    };
    gl.enable(gl.BLEND);
    if (m.will) {
      gl.blendFunc(gl.DST_COLOR, gl.ONE);
      this.program.use(frame, u, { uPass: 0 });
      fullscreen(gl);
    }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.program.use(frame, u, { uPass: 1 });
    fullscreen(gl);
  }

  // A veil: drawn over the finished scene and steadied with it.
  draw(frame, view, distTex) {
    if (this.mark) return this.paint(frame, view, distTex, this.mark);
    // The GPU builds a shader at its first draw. That is done here, as the game opens and on
    // one texel that lights nothing, and not in the frame a cut is first aimed.
    if (this.warm) return;
    this.warm = true;
    firstDraw(this.gl, () => this.paint(frame, view, distTex, NONE));
  }
}
