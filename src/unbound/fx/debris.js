// What a blast throws: chunks of rock, earth, wood and ice that tumble, fall, strike the ground,
// bounce and come to rest, and lie there a while (docs/unbound/fx.md).
//
// They are real things in the picture, not specks over it: drawn with the land's own light into
// the same pass as the land, so they are hidden by what is in front of them, haze with distance,
// take the glare of a spell, and are steadied with everything else. Each is moved on the
// processor once a tick (there are a few hundred at most, and none when nothing has blown up).
// A chunk at rest sits on the ground as the picture has it, so one that lands in a crater cut a
// moment ago lies on the crater's floor and not in the air where the ground used to be.
import { program, mesh } from '../../gl/gl.js';
import { COMMON } from '../../shaders/common.js';
import { BIOME_GLSL } from '../../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../../shaders/world.js';
import { LIT_AT } from '../../shaders/world-lights.js';
import { KIND as MOTE } from './motes.js';

const MOST = 640, GRAVITY = 17;
// How far a piece `s` metres through can be thrown at the most, m.
const FAR = (s) => 40 + 450 / Math.max(s, 0.3);
export const STUFF = Object.freeze({ rock: 0, earth: 1, wood: 2, ice: 3 });
// As dark as the land's own rock and soil (src/shaders/composite.js has its rock at 0.12): a
// stone as big as a house is seen beside the hill it came out of.
const TINT = [[0.135, 0.12, 0.105], [0.11, 0.082, 0.056], [0.17, 0.115, 0.065], [0.74, 0.86, 0.95]];

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
`;

// A broken stone: a ball of twenty faces cut once more and knocked out of true, each face flat.
function chunkMesh() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw = [[-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0], [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi], [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1]]
    .map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return v.map((c) => c / l); });
  const first = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const mids = new Map();
  const mid = (a, b) => {
    const key = a < b ? a * 1000 + b : b * 1000 + a;
    if (mids.has(key)) return mids.get(key);
    const p = raw[a], q = raw[b], v = [p[0] + q[0], p[1] + q[1], p[2] + q[2]], l = Math.hypot(v[0], v[1], v[2]) || 1;
    raw.push([v[0] / l, v[1] / l, v[2] / l]);
    mids.set(key, raw.length - 1);
    return raw.length - 1;
  };
  const faces = [];
  for (const [a, b, c] of first) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    faces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  const verts = raw.map(([x, y, z]) => {
    const j = 0.74 + 0.36 * Math.abs(Math.sin(x * 7.3 + y * 13.1 + z * 5.7)) + 0.16 * Math.cos(x * 19.3 - z * 11.7);
    return [x * j, y * j, z * j];
  });
  const pos = new Float32Array(faces.length * 9), nrm = new Float32Array(faces.length * 9);
  faces.forEach(([ia, ib, ic], f) => {
    const a = verts[ia];
    let b = verts[ib], c = verts[ic];
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (nx * (a[0] + b[0] + c[0]) + ny * (a[1] + b[1] + c[1]) + nz * (a[2] + b[2] + c[2]) < 0) { [b, c] = [c, b]; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    [a, b, c].forEach((p, k) => { pos.set(p, (f * 3 + k) * 3); nrm.set([nx / l, ny / l, nz / l], (f * 3 + k) * 3); });
  });
  return { pos, nrm };
}

const VS = `
${SHARED}
${PROJECT_GLSL}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec4 aPlace;      // where its middle is; how much of it there is (0 to 1)
layout(location = 3) in vec4 aTurn;       // how it is turned
layout(location = 4) in vec4 aShape;      // half its length each way, m; its own luck
layout(location = 5) in vec4 aState;      // how far come to rest (0 flying, 1 lying); how high its middle lies; what it is made of; how hot
layout(location = 6) in vec4 aTint;       // its colour
out vec3 vRel, vNorm, vLocal;
out vec4 vState;
out vec3 vTint;
out float vLuck, vGround;
vec3 qrot(vec4 q, vec3 v) { vec3 t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
void main() {
  vec3 wp = aPlace.xyz + qrot(aTurn, aPos * aShape.xyz * aPlace.w);
  float ground = terrainAt(aPlace.xz, finestLod(aPlace.xz)).x;
  // Lying, it lies on the ground the picture has, whatever the ground was when it fell.
  wp.y += (max(ground, -2.0) + aState.y - aPlace.y) * aState.x;
  vRel = wp - uCamPos;
  vNorm = normalize(qrot(aTurn, aNorm / max(aShape.xyz, vec3(0.05))));
  vLocal = aPos;
  vState = aState;
  vTint = aTint.rgb;
  vLuck = aShape.w;
  vGround = ground;
  gl_Position = aPlace.w > 0.01 ? project(vRel) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FS = `
${SHARED}
uniform float uFxDim;
in vec3 vRel, vNorm, vLocal;
in vec4 vState;
in vec3 vTint;
in float vLuck, vGround;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  float dist = length(vRel);
  vec3 wp = uCamPos + vRel, n = normalize(vNorm);
  float stuff = vState.z;
  // Beds in a stone, grain along a splinter, frost in ice.
  float beds = sin(vLocal.y * 12.0 + vLuck * 19.0) * 0.5 + 0.5;
  float edge = clamp(length(vLocal) - 0.82, 0.0, 0.45);
  vec3 albedo = vTint * (0.78 + 0.3 * beds * (stuff == 2.0 ? 0.5 : 1.0) + 0.5 * edge) * (0.82 + 0.36 * vLuck);
  if (stuff == 2.0) albedo *= 0.8 + 0.3 * step(0.5, fract(vLocal.x * 4.0 + vLocal.z * 3.0 + vLuck));
  if (stuff == 3.0) albedo = mix(albedo, vec3(0.92, 0.97, 1.0), 0.35 * edge + 0.25 * beds);
  float ao = mix(0.42, 0.95, smoothstep(-0.7, 0.4, n.y)) * mix(1.0, smoothstep(-0.2, 1.2, wp.y - vGround), 0.35 * vState.x);
  float shadow = horizonLight(wp.y, max(vGround, 0.0), shadeAt(wp.xz).r) * cloudShadow(wp) * sunShadow(wp);
  ${LIT_AT('wp')}
  vec3 col = litSurface(albedo, n, wp.y, shadow, ao);
  if (stuff == 3.0) col += sunLight(wp.y) * shadow * pow(max(dot(reflect(normalize(vRel), n), uSunDir), 0.0), 24.0) * 0.12;
  // Out of a fire it is still hot: it glows in its cracks, and cools.
  float heat = vState.w;
  if (heat > 0.01) {
    float vein = abs(sin(dot(vLocal, vec3(4.1, 2.3, 3.2)) + vLuck * 40.0 + 1.7 * sin(dot(vLocal, vec3(-2.7, 3.9, 1.6)) - vLuck * 17.0)));
    float crack = 1.0 - smoothstep(0.0, 0.22, vein);
    col = col * (1.0 - 0.5 * heat) + vec3(1.0, 0.33, 0.06) * heat * (0.1 + 2.2 * crack) * uFxDim * 2.0;
  }
  oColor = vec4(col, 1.0);
  // In the air it is a thing moving by itself, and is steadied as one (a negative distance).
  oDist = vState.x < 0.5 ? -dist : dist;
}`;

/** @param {WebGL2RenderingContext} gl @param {any} S @param {any} motes */
export function createDebris(gl, S, motes) {
  const prog = program(gl, 'unbound-debris', VS, FS);
  const geo = chunkMesh();
  const place = new Float32Array(MOST * 4), turn = new Float32Array(MOST * 4), shape = new Float32Array(MOST * 4), state = new Float32Array(MOST * 4), tint = new Float32Array(MOST * 4);
  const geom = mesh(gl, [
    { loc: 0, data: geo.pos, size: 3 }, { loc: 1, data: geo.nrm, size: 3 },
    { loc: 2, data: place, size: 4, divisor: 1, dynamic: true }, { loc: 3, data: turn, size: 4, divisor: 1, dynamic: true },
    { loc: 4, data: shape, size: 4, divisor: 1, dynamic: true }, { loc: 5, data: state, size: 4, divisor: 1, dynamic: true },
    { loc: 6, data: tint, size: 4, divisor: 1, dynamic: true },
  ]);
  const chance = S.rng('fx-debris');
  // One stone lighter or darker than the next, and only a little redder or greyer.
  const tinted = (base, k) => [base[0] * k * (0.95 + 0.1 * chance()), base[1] * k, base[2] * k * (0.95 + 0.1 * chance())];
  /** @type {any[]} */
  const chunks = [];
  const stats = { thrown: 0, landed: 0, draws: 0 };
  let onLand = null, puffs = 0;

  const debris = {
    stats,
    get live() { return chunks.length; },
    get flying() { let n = 0; for (const c of chunks) if (!c.rest) n++; return n; },
    get chunks() { return chunks; },
    /** Told of each first strike on the ground: (chunk, how hard). */
    set landed(fn) { onLand = fn; },

    /**
     * Chunks thrown up and out from a place.
     * @param {number[]} at @param {{ n?: number, speed?: number, size?: number, kind?: keyof typeof STUFF, up?: number, life?: number, colour?: number[] | null, heat?: number, radius?: number, push?: number[] | null }} [how]
     *   speed: how fast the fastest leave, m/s. size: the size of a middling one, m. up: how much of
     *   their going is upward (0 along the ground, 1 nearly straight up). life: seconds they lie.
     */
    throw(at, { n = 24, speed = 30, size = 0.8, kind = 'rock', up = 0.6, life = 12, colour = null, heat = 0, radius = 0, push = null } = {}) {
      const stuff = STUFF[kind] ?? 0, base = colour || TINT[stuff];
      for (let i = 0; i < n; i++) {
        if (chunks.length >= MOST) {
          // The oldest one lying still gives up its place.
          let old = -1;
          for (let j = 0; j < chunks.length; j++) if (chunks[j].rest && (old < 0 || chunks[j].age > chunks[old].age)) old = j;
          if (old < 0) return;
          chunks.splice(old, 1);
        }
        const a = chance() * 6.2831853, lift = Math.min(0.98, up * (0.45 + 0.75 * chance())), flat = Math.sqrt(1 - lift * lift);
        // A few great ones and many small: the small ones fly furthest. And however hard it is
        // thrown, a great piece does not go far: one a metre through may fly 490 m, one 5 m
        // through 130 m, one 13 m through 75 m (FAR), so that a stone the size of a house is seen
        // beside the hole it came out of and not beside whoever made the hole. (A smiting's own
        // stone is thrown at 44 m/s and is under 3 m: this takes nothing from it.)
        const big = chance() ** 2.6, s = size * (0.4 + 1.9 * big);
        const pace = Math.min(speed * (0.35 + 0.65 * chance()) * (1.1 - 0.45 * big), Math.sqrt(GRAVITY * FAR(s)));
        const rr = radius * Math.sqrt(chance()), long = stuff === 2 ? 2.4 + 2 * chance() : 1;
        const ax = [chance() - 0.5, chance() - 0.5, chance() - 0.5], al = Math.hypot(ax[0], ax[1], ax[2]) || 1;
        const q = [chance() - 0.5, chance() - 0.5, chance() - 0.5, chance() - 0.5], ql = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
        chunks.push({
          p: [at[0] + Math.cos(a) * rr, at[1] + 0.5 + s, at[2] + Math.sin(a) * rr],
          v: [Math.cos(a) * flat * pace + (push ? push[0] : 0), lift * pace + (push ? push[1] : 0), Math.sin(a) * flat * pace + (push ? push[2] : 0)],
          q: q.map((c) => c / ql), axis: ax.map((c) => c / al), spin: (2 + 9 * chance()) / Math.max(0.5, s),
          r: [s * long * (0.7 + 0.5 * chance()), s * (0.55 + 0.5 * chance()) / Math.sqrt(long), s * (0.7 + 0.5 * chance()) / Math.sqrt(long)],
          s, luck: chance(), stuff, tint: tinted(base, 0.78 + 0.44 * chance()),
          heat: heat * (0.5 + 0.5 * chance()), age: 0, life: life * (0.7 + 0.6 * chance()), rest: 0, bounces: 0, trail: s > size * 1.1 ? chance() * s : -1, gone: 0,
        });
        stats.thrown++;
      }
    },

    step(dt) {
      if (!chunks.length) return;
      const height = S.terrain.height;
      puffs = 0;
      for (let i = chunks.length - 1; i >= 0; i--) {
        const c = chunks[i];
        c.age += dt;
        c.heat *= Math.exp(-dt * 0.45);
        if (c.rest) {
          c.rest = Math.min(1, c.rest + dt * 3.2);
          if (c.age >= c.life) { c.gone += dt / 1.4; if (c.gone >= 1) chunks.splice(i, 1); }
          continue;
        }
        const { p, v } = c;
        v[1] -= GRAVITY * dt;
        const drag = Math.exp(-dt * 0.06 / Math.max(c.s, 0.3));
        v[0] *= drag; v[2] *= drag;
        p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
        // Turned about its own axis as it goes.
        const half = c.spin * dt * 0.5, sn = Math.sin(half), cs = Math.cos(half), [x, y, z, w] = c.q, ax = c.axis[0] * sn, ay = c.axis[1] * sn, az = c.axis[2] * sn;
        c.q[0] = cs * x + ax * w + ay * z - az * y; c.q[1] = cs * y + ay * w + az * x - ax * z; c.q[2] = cs * z + az * w + ax * y - ay * x; c.q[3] = cs * w - ax * x - ay * y - az * z;
        // The great ones drag smoke and dust behind them.
        // One puff for every length of itself it goes, so the trail is a trail and not a string of beads.
        if (c.trail >= 0 && c.age < 3.4 && (c.trail -= Math.hypot(v[0], v[1], v[2]) * dt) < 0) {
          c.trail = c.s * (0.9 + 0.4 * c.luck);
          const thin = 1 - c.age / 3.4;
          motes.one(MOTE.smoke, p, [v[0] * 0.1, v[1] * 0.1 + 0.6, v[2] * 0.1], { size: c.s * 1.5, grow: 2.6, life: 1.6 + c.luck, colour: c.heat > 0.2 ? [0.16, 0.145, 0.135] : [0.46, 0.4, 0.33], alpha: 0.34 * thin, drag: 1.6, fall: -0.5, heat: c.heat * 1.2 });
        }
        if (v[1] > 0 && c.age < 0.08) continue;
        const ground = height(p[0], p[2]), low = Math.min(c.r[0], c.r[1], c.r[2]) * 0.6;
        if (p[1] - low > ground) continue;
        const hard = Math.hypot(v[0], v[1], v[2]);
        if (ground < -0.4) {
          // Into the sea: a splash, and it is gone.
          if (puffs++ < 10) motes.burst(MOTE.drop, 10, [p[0], 0.3, p[2]], { spread: 5 + hard * 0.12, up: 7 + hard * 0.2, cone: 0.5, size: 0.2 + c.s * 0.25, life: 1.2, colour: [0.82, 0.9, 0.96], alpha: 0.85, drag: 0.5, fall: 14 });
          chunks.splice(i, 1);
          continue;
        }
        // The slope it struck, from two more heights.
        const nx = ground - height(p[0] + 1.5, p[2]), nz = ground - height(p[0], p[2] + 1.5), nl = Math.hypot(nx, 1.5, nz);
        const n = [nx / nl, 1.5 / nl, nz / nl], into = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
        p[1] = ground + low;
        if (into < 0) {
          const bounce = c.stuff === 1 ? 0.12 : 0.34;
          v[0] -= (1 + bounce) * into * n[0]; v[1] -= (1 + bounce) * into * n[1]; v[2] -= (1 + bounce) * into * n[2];
          v[0] *= 0.62; v[2] *= 0.62;
          c.spin *= 0.55;
          c.bounces++;
          if (c.bounces === 1) {
            stats.landed++;
            if (puffs++ < 14) motes.burst(MOTE.smoke, 3, p, { spread: 2.5 + hard * 0.08, up: 1.5, flat: true, size: 1.1 + c.s * 1.5, grow: 2.8, life: 1.5, colour: [0.33, 0.29, 0.23], alpha: 0.3, drag: 2, fall: -0.3 });
            onLand?.(c, hard);
          }
        }
        if (Math.hypot(v[0], v[1], v[2]) < 3.2 || c.bounces >= 4) {
          c.rest = 0.01;
          c.restY = low * 0.75;
          c.trail = -1;
        }
      }
    },

    // A solid (src/render/renderer.js): drawn into the land's own pass.
    draw(frame, view) {
      const n = chunks.length;
      if (!n) return;
      for (let i = 0; i < n; i++) {
        const c = chunks[i], o = i * 4;
        place[o] = c.p[0]; place[o + 1] = c.p[1]; place[o + 2] = c.p[2]; place[o + 3] = Math.min(1, c.age * 14) * (1 - c.gone);
        turn[o] = c.q[0]; turn[o + 1] = c.q[1]; turn[o + 2] = c.q[2]; turn[o + 3] = c.q[3];
        shape[o] = c.r[0]; shape[o + 1] = c.r[1]; shape[o + 2] = c.r[2]; shape[o + 3] = c.luck;
        state[o] = c.rest; state[o + 1] = c.restY || 0; state[o + 2] = c.stuff; state[o + 3] = c.heat;
        tint[o] = c.tint[0]; tint[o + 1] = c.tint[1]; tint[o + 2] = c.tint[2]; tint[o + 3] = 0;
      }
      geom.update(2, place.subarray(0, n * 4)); geom.update(3, turn.subarray(0, n * 4)); geom.update(4, shape.subarray(0, n * 4));
      geom.update(5, state.subarray(0, n * 4)); geom.update(6, tint.subarray(0, n * 4));
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      prog.use(frame, { uFxDim: Math.min(1.6, 0.62 / (view.sky?.exposure || 0.62)) ** 0.8 });
      geom.draw(n);
      stats.draws++;
    },
    clear() { chunks.length = 0; },
  };
  return debris;
}
