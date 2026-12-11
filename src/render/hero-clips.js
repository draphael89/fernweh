// Plays the clips a .hero file carries in its header (performance.format 'hero-clips-1', written by
// tools/blender/dragon.py from Blender actions). No GL and no DOM, so a simulation or a Node judge
// can pose the same skeleton the picture draws.
//
// A clip holds, for each bone that moves in it, a turn a frame: relative to its parent's turn and
// given in the model's own axes at rest. So the world turn of a bone is its parent's world turn
// times its own, its head stays where its parent carries it, and its skinning matrix is that turn
// about its rest head moved to its posed head. Only the first bone (the root) also travels.
// Quaternions are x y z w; matrices are column-major, sixteen numbers a bone, as HeroMesh.setBones
// takes them.

const decode = (text) => {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Int16Array(bytes.buffer, 0, bytes.length >> 1);
};

// The skeleton and its clips, from a parsed header (hero-mesh.js parseHero().header).
export function compileRig(header) {
  const perf = header.performance;
  if (!perf || perf.format !== 'hero-clips-1') throw new Error(`${header.name}: no clips to play`);
  const count = header.bones.length;
  const parent = new Int16Array(count), head = new Float32Array(count * 3), reach = new Float32Array(count * 3);
  const offset = new Float32Array(count * 3);
  const byName = {};
  header.bones.forEach((b, i) => {
    if (b.parent >= i) throw new Error(`${header.name}: bone ${b.name} comes before its parent`);
    byName[b.name] = i;
    parent[i] = b.parent;
    for (let k = 0; k < 3; k++) {
      head[i * 3 + k] = b.head[k];
      reach[i * 3 + k] = b.tail[k] - b.head[k];
      offset[i * 3 + k] = b.parent < 0 ? b.head[k] : b.head[k] - header.bones[b.parent].head[k];
    }
  });
  const clips = {};
  for (const [name, c] of Object.entries(perf.clips)) {
    const rot = decode(c.rot);
    if (rot.length !== c.frames * c.bones.length * 4) throw new Error(`${header.name}: clip ${name} is the wrong length`);
    if (c.pos && c.pos.length !== c.frames) throw new Error(`${header.name}: clip ${name} has the wrong travel`);
    clips[name] = {
      name, frames: c.frames, fps: c.fps, loop: c.loop,
      seconds: (c.loop ? c.frames : c.frames - 1) / c.fps,
      bones: Uint16Array.from(c.bones), rot,
      pos: c.pos ? Float32Array.from(c.pos.flat()) : null,
      events: Object.fromEntries(Object.entries(c.events || {}).map(([k, f]) => [k, f / c.fps])),
      curves: c.curves || {},
    };
  }
  return {
    name: header.name, count, parent, head, reach, offset, byName, clips,
    sockets: perf.sockets || {}, hurtboxes: perf.hurtboxes || [], ground: perf.ground ?? 0,
  };
}

// A pose: a turn for every bone (x y z w), the root's travel, and the clip's numbers for the shader.
export function makePose(rig) {
  const quat = new Float32Array(rig.count * 4);
  for (let i = 0; i < rig.count; i++) quat[i * 4 + 3] = 1;
  return { quat, pos: new Float32Array(3), curves: {} };
}

// The pose `seconds` into a clip. Loops wrap; others hold their last frame.
export function sampleClip(rig, name, seconds, pose) {
  const clip = rig.clips[name];
  if (!clip) throw new Error(`${rig.name}: no clip ${name}`);
  const { frames, bones, rot, pos, loop } = clip;
  let f = seconds * clip.fps;
  if (loop) f -= Math.floor(f / frames) * frames;
  else f = Math.min(Math.max(f, 0), frames - 1);
  const a = Math.min(Math.floor(f), frames - 1), t = f - a;
  const b = loop ? (a + 1) % frames : Math.min(a + 1, frames - 1);
  const q = pose.quat;
  for (let i = 0; i < rig.count; i++) { q[i * 4] = 0; q[i * 4 + 1] = 0; q[i * 4 + 2] = 0; q[i * 4 + 3] = 1; }
  const n = bones.length;
  for (let k = 0; k < n; k++) {
    const i = bones[k] * 4, ia = (a * n + k) * 4, ib = (b * n + k) * 4;
    let dot = 0;
    for (let c = 0; c < 4; c++) dot += rot[ia + c] * rot[ib + c];
    const s = dot < 0 ? -t : t;
    let x = rot[ia] * (1 - t) + rot[ib] * s, y = rot[ia + 1] * (1 - t) + rot[ib + 1] * s;
    let z = rot[ia + 2] * (1 - t) + rot[ib + 2] * s, w = rot[ia + 3] * (1 - t) + rot[ib + 3] * s;
    const l = 1 / (Math.hypot(x, y, z, w) || 1);
    q[i] = x * l; q[i + 1] = y * l; q[i + 2] = z * l; q[i + 3] = w * l;
  }
  for (let c = 0; c < 3; c++) pose.pos[c] = pos ? pos[a * 3 + c] * (1 - t) + pos[b * 3 + c] * t : 0;
  for (const key in clip.curves) {
    const v = clip.curves[key];
    pose.curves[key] = v[a] * (1 - t) + v[b] * t;
  }
  for (const key in pose.curves) if (!(key in clip.curves)) pose.curves[key] = 0;
  return pose;
}

// out = a turned toward b by t (0 keeps a, 1 gives b). out may be a or b.
export function mixPoses(a, b, t, out) {
  const qa = a.quat, qb = b.quat, q = out.quat;
  for (let i = 0; i < q.length; i += 4) {
    const dot = qa[i] * qb[i] + qa[i + 1] * qb[i + 1] + qa[i + 2] * qb[i + 2] + qa[i + 3] * qb[i + 3];
    const s = dot < 0 ? -t : t;
    const x = qa[i] * (1 - t) + qb[i] * s, y = qa[i + 1] * (1 - t) + qb[i + 1] * s;
    const z = qa[i + 2] * (1 - t) + qb[i + 2] * s, w = qa[i + 3] * (1 - t) + qb[i + 3] * s;
    const l = 1 / (Math.hypot(x, y, z, w) || 1);
    q[i] = x * l; q[i + 1] = y * l; q[i + 2] = z * l; q[i + 3] = w * l;
  }
  for (let c = 0; c < 3; c++) out.pos[c] = a.pos[c] * (1 - t) + b.pos[c] * t;
  const keys = new Set([...Object.keys(a.curves), ...Object.keys(b.curves)]);
  for (const key of keys) out.curves[key] = (a.curves[key] || 0) * (1 - t) + (b.curves[key] || 0) * t;
  return out;
}

// Where solve() writes: skinning matrices, and each bone's posed head and world turn (model space).
export function makeSolved(rig) {
  return { matrices: new Float32Array(rig.count * 16), heads: new Float32Array(rig.count * 3), turns: new Float32Array(rig.count * 4) };
}

// Turns a pose into skinning matrices. `lean`, if given, holds an extra turn in model space for
// some bones (four numbers a bone, w = 0 where there is none), laid over what the clip gives: this
// is how a head is brought round to look at something.
export function solve(rig, pose, solved, lean = null) {
  const { parent, head, offset, count } = rig;
  const { matrices: m, heads: p, turns: g } = solved;
  const q = pose.quat;
  for (let i = 0; i < count; i++) {
    const i4 = i * 4, i3 = i * 3, par = parent[i];
    let x = q[i4], y = q[i4 + 1], z = q[i4 + 2], w = q[i4 + 3];
    if (par < 0) {
      for (let c = 0; c < 3; c++) p[i3 + c] = offset[i3 + c] + pose.pos[c];
    } else {
      // The parent's world turn, times this one; and the parent's turn carries this bone's head.
      const px = g[par * 4], py = g[par * 4 + 1], pz = g[par * 4 + 2], pw = g[par * 4 + 3];
      const nx = pw * x + px * w + py * z - pz * y, ny = pw * y - px * z + py * w + pz * x;
      const nz = pw * z + px * y - py * x + pz * w, nw = pw * w - px * x - py * y - pz * z;
      x = nx; y = ny; z = nz; w = nw;
      const ox = offset[i3], oy = offset[i3 + 1], oz = offset[i3 + 2];
      const tx = 2 * (py * oz - pz * oy), ty = 2 * (pz * ox - px * oz), tz = 2 * (px * oy - py * ox);
      p[i3] = p[par * 3] + ox + pw * tx + (py * tz - pz * ty);
      p[i3 + 1] = p[par * 3 + 1] + oy + pw * ty + (pz * tx - px * tz);
      p[i3 + 2] = p[par * 3 + 2] + oz + pw * tz + (px * ty - py * tx);
    }
    if (lean && lean[i4 + 3] !== 0) {
      const lx = lean[i4], ly = lean[i4 + 1], lz = lean[i4 + 2], lw = lean[i4 + 3];
      const nx = lw * x + lx * w + ly * z - lz * y, ny = lw * y - lx * z + ly * w + lz * x;
      const nz = lw * z + lx * y - ly * x + lz * w, nw = lw * w - lx * x - ly * y - lz * z;
      x = nx; y = ny; z = nz; w = nw;
    }
    g[i4] = x; g[i4 + 1] = y; g[i4 + 2] = z; g[i4 + 3] = w;
    // The turn as a matrix, about the rest head, to the posed head.
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    const r00 = 1 - 2 * (yy + zz), r01 = 2 * (xy - wz), r02 = 2 * (xz + wy);
    const r10 = 2 * (xy + wz), r11 = 1 - 2 * (xx + zz), r12 = 2 * (yz - wx);
    const r20 = 2 * (xz - wy), r21 = 2 * (yz + wx), r22 = 1 - 2 * (xx + yy);
    const hx = head[i3], hy = head[i3 + 1], hz = head[i3 + 2];
    const o = i * 16;
    m[o] = r00; m[o + 1] = r10; m[o + 2] = r20; m[o + 3] = 0;
    m[o + 4] = r01; m[o + 5] = r11; m[o + 6] = r21; m[o + 7] = 0;
    m[o + 8] = r02; m[o + 9] = r12; m[o + 10] = r22; m[o + 11] = 0;
    m[o + 12] = p[i3] - (r00 * hx + r01 * hy + r02 * hz);
    m[o + 13] = p[i3 + 1] - (r10 * hx + r11 * hy + r12 * hz);
    m[o + 14] = p[i3 + 2] - (r20 * hx + r21 * hy + r22 * hz);
    m[o + 15] = 1;
  }
  return solved;
}

// A rest-pose point carried by a bone, in model space: its head is [0, 0, 0] along it, its tail 1.
export function boneReach(rig, solved, index, along = 1) {
  const g = solved.turns, i4 = index * 4, i3 = index * 3;
  const x = g[i4], y = g[i4 + 1], z = g[i4 + 2], w = g[i4 + 3];
  const vx = rig.reach[i3] * along, vy = rig.reach[i3 + 1] * along, vz = rig.reach[i3 + 2] * along;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [
    solved.heads[i3] + vx + w * tx + (y * tz - z * ty),
    solved.heads[i3 + 1] + vy + w * ty + (z * tx - x * tz),
    solved.heads[i3 + 2] + vz + w * tz + (x * ty - y * tx),
  ];
}
