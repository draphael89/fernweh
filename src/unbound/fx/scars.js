// What a blast leaves on the land (docs/unbound/fx.md): ground burnt black from its middle out,
// thrown soot in rays beyond that, and cracks that glow for a while and go dark. Kept with the
// world: a scar is there when you come back, in this visit and the next.
//
// Laid over the finished scene where the land is, before the picture is steadied. The land's own
// scorch map (S.fx.scorch, the living world's fire) is coarse and reaches a little way; this is
// the fine mark over it. Only the nearest dozen are drawn, and with none near there is no pass.
import { program, fullscreen } from '../../gl/gl.js';
import { readJson, writeJson } from '../../core/storage.js';

const SHOWN = 12, KEPT = 64;

const FS = `
uniform sampler2D uSceneDist;
uniform sampler3D uCloudDetail;
uniform vec3 uCamPos, uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform float uFxDim;
uniform int uFxScars;
uniform vec4 uFxScarA[${SHOWN}];   // x, the height of the ground at its middle, z, how far it reaches
uniform vec4 uFxScarB[${SHOWN}];   // how black, how hot still, its own luck, unused
in vec2 vUv;
out vec4 oColor;
void main() {
  float d = texelFetch(uSceneDist, ivec2(gl_FragCoord.xy), 0).r;
  // Not the sky, and not a body moving by itself (whose distance is marked negative).
  if (d <= 0.0 || d > 6000.0) discard;
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 p = uCamPos + normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y) * d;
  float black = 0.0;
  vec3 glow = vec3(0.0);
  for (int i = 0; i < ${SHOWN}; i++) {
    if (i >= uFxScars) break;
    vec4 s = uFxScarA[i];
    vec2 o = p.xz - s.xz;
    float r = s.w, x = length(o) / r;
    if (x > 1.6 || abs(p.y - s.y) > r * 0.7 + 5.0) continue;
    float luck = uFxScarB[i].z, a = atan(o.y, o.x);
    // Its edge is thrown further some ways than others, and is blotched.
    float rays = sin(a * 7.0 + luck * 40.0) * sin(a * 13.0 + luck * 17.0);
    float blot = textureLod(uCloudDetail, vec3(p.xz / max(r * 0.42, 4.0), luck), 0.0).r;
    float fine = textureLod(uCloudDetail, vec3(p.xz / 3.1, luck + 0.37), 0.0).g;
    float edge = 0.68 + 0.26 * rays;
    float burnt = 1.0 - smoothstep(edge * 0.45, edge, x + (0.5 - blot) * 0.4 + (0.5 - fine) * 0.12);
    float soot = (1.0 - smoothstep(edge * 0.8, edge * 1.55, x)) * pow(max(sin(a * 19.0 + luck * 9.0) * 0.5 + 0.5, 0.0), 5.0) * (0.35 + 0.4 * fine);
    black = max(black, uFxScarB[i].x * max(burnt * (0.78 + 0.22 * fine), soot));
    float crack = smoothstep(0.5, 0.56, fine) * (1.0 - smoothstep(0.58, 0.68, fine));
    glow += vec3(1.0, 0.33, 0.05) * uFxScarB[i].y * (crack * 5.0 + 0.25) * (1.0 - smoothstep(0.1, 0.7, x)) * burnt;
  }
  // Fainter far off, where it would only flicker.
  black *= 1.0 - smoothstep(2200.0, 6000.0, d);
  if (black < 0.004 && glow.r < 0.002) discard;
  oColor = vec4(glow * uFxDim, min(black, 0.9));
}`;

/** @param {WebGL2RenderingContext} gl @param {any} S */
export function createScars(gl, S) {
  const prog = program(gl, 'unbound-scars', null, FS);
  const { game } = S;
  // A stepped page keeps nothing, as nothing else in it does.
  const key = game.stepped || game.params?.get('paused') === '1' ? null : `fernweh:unbound:${game.seed}:scars`;
  /** @type {{ x: number, y: number, z: number, r: number, black: number, luck: number, born: number }[]} */
  const scars = [];
  if (key) {
    for (const s of readJson(key, [])) {
      if (Array.isArray(s) && s.length >= 6 && s.every(Number.isFinite)) scars.push({ x: s[0], y: s[1], z: s[2], r: s[3], black: s[4], luck: s[5], born: -1e6 });
    }
  }
  const chance = S.rng('fx-scars');
  const A = new Float32Array(SHOWN * 4), B = new Float32Array(SHOWN * 4);
  const stats = { passes: 0, kept: scars.length, share: 0 };
  let dirty = 0;

  const out = {
    stats,
    get all() { return scars; },
    get kept() { return key; },
    /**
     * Ground marked. `hot`: it glows in its cracks at first.
     * @param {number} x @param {number} z @param {number} r @param {{ black?: number, hot?: boolean }} [how]
     */
    add(x, z, r, { black = 0.85, hot = true } = {}) {
      const y = Math.max(S.terrain.height(x, z), 0);
      // One made where one lies already only deepens it.
      for (const s of scars) {
        if (Math.hypot(s.x - x, s.z - z) < Math.min(s.r, r) * 0.5 && Math.abs(s.r - r) < r * 0.4) {
          s.black = Math.min(0.9, s.black + 0.1);
          s.y = y;
          if (hot) s.born = S.time.now;
          return s;
        }
      }
      const s = { x, y, z, r, black, luck: chance(), born: hot ? S.time.now : -1e6 };
      scars.push(s);
      if (scars.length > KEPT) scars.shift();
      dirty = S.time.now + 1.5;
      return s;
    },
    step() {
      if (!dirty || S.time.now < dirty) return;
      dirty = 0;
      stats.kept = scars.length;
      if (key) writeJson(key, scars.map((s) => [Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10, Math.round(s.z * 10) / 10, Math.round(s.r * 10) / 10, Math.round(s.black * 100) / 100, Math.round(s.luck * 1000) / 1000]));
    },

    // A veil: over the finished scene, before it is steadied.
    draw(frame, view, dist) {
      if (!scars.length) return;
      const eye = view.camera.pos, now = S.time.now;
      const fwd = frame.uCamFwd, right = frame.uCamRight, up = frame.uCamUp, tan = frame.uTan;
      // Only the scars the eye can see, and only the patch of the picture they lie in: a scar
      // behind you, or over the hill of the screen's edge, costs nothing at all.
      const near = [];
      let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
      for (const s of scars) {
        const rx = s.x - eye[0], ry = s.y - eye[1], rz = s.z - eye[2], d = Math.hypot(rx, ry, rz), b = s.r * 1.7 + 6;
        if (d > 5000 + s.r) continue;
        const zf = rx * fwd[0] + ry * fwd[1] + rz * fwd[2];
        if (zf + b < 0.2) continue;
        let ax = -1, ay = -1, bx = 1, by = 1;
        if (zf > b * 1.25) {
          const cx = (rx * right[0] + ry * right[1] + rz * right[2]) / (zf * tan[0]), cy = (rx * up[0] + ry * up[1] + rz * up[2]) / (zf * tan[1]);
          const hx = b / ((zf - b) * tan[0]), hy = b / ((zf - b) * tan[1]);
          ax = cx - hx; bx = cx + hx; ay = cy - hy; by = cy + hy;
          if (bx < -1 || ax > 1 || by < -1 || ay > 1) continue;
        }
        x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, bx); y1 = Math.max(y1, by);
        near.push([d - s.r, s]);
      }
      if (!near.length) return;
      near.sort((a, b) => a[0] - b[0]);
      const n = Math.min(near.length, SHOWN);
      for (let i = 0; i < n; i++) {
        const s = near[i][1], o = i * 4, age = now - s.born;
        A[o] = s.x; A[o + 1] = s.y; A[o + 2] = s.z; A[o + 3] = s.r;
        B[o] = s.black; B[o + 1] = age < 30 ? Math.exp(-age / 7) : 0; B[o + 2] = s.luck; B[o + 3] = 0;
      }
      const scene = game.renderer.post.scene.target, vw = scene.vw ?? scene.w, vh = scene.vh ?? scene.h;
      const px0 = Math.max(0, Math.floor((x0 * 0.5 + 0.5) * vw) - 2), py0 = Math.max(0, Math.floor((y0 * 0.5 + 0.5) * vh) - 2);
      const px1 = Math.min(vw, Math.ceil((x1 * 0.5 + 0.5) * vw) + 2), py1 = Math.min(vh, Math.ceil((y1 * 0.5 + 0.5) * vh) + 2);
      if (px1 <= px0 || py1 <= py0) return;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(px0, py0, px1 - px0, py1 - py0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      prog.use({
        uSceneDist: dist, uCloudDetail: frame.uCloudDetail, uCamPos: frame.uCamPos, uCamRight: frame.uCamRight, uCamUp: frame.uCamUp, uCamFwd: frame.uCamFwd,
        uTan: frame.uTan, uJitter: frame.uJitter, uFxDim: Math.min(1.6, 0.62 / (view.sky?.exposure || 0.62)) ** 0.8,
        uFxScars: n, uFxScarA: A, uFxScarB: B,
      });
      fullscreen(gl);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      stats.passes++;
      stats.share = (px1 - px0) * (py1 - py0) / (vw * vh);
    },
    /** Every scar forgotten, here and where they are kept. */
    forget() {
      scars.length = 0;
      if (key) writeJson(key, []);
    },
  };
  return out;
}
