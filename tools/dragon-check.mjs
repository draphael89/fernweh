// Judges assets/dragon.hero in Node, with the game's own loader and clip player.
//   node tools/dragon-check.mjs [--hero PATH] [--proof PATH]
// --proof takes the skinning matrices Blender itself evaluated on a few frames of every clip
// (tools/blender/dragon.py -- --proof PATH): the player must land on the same matrices, which a
// mirrored axis, a conjugated turn or a wrong parent order would not.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseHero, MAX_BONES } from '../src/render/hero-mesh.js';
import { compileRig, makePose, makeSolved, sampleClip, mixPoses, solve, boneReach } from '../src/render/hero-clips.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const path = arg('--hero', join(root, 'assets', 'dragon.hero'));
const proofPath = arg('--proof', null);

const NEEDED = ['glide', 'flap', 'hover', 'stoop', 'dive', 'fire', 'bite', 'tailswipe', 'hit', 'death', 'fall', 'crash', 'land', 'stand'];
const rows = [];
const claim = (name, ok, detail = '') => { rows.push({ name, ok, detail }); };

const file = readFileSync(path);
const hero = parseHero(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const { header, bytes, base } = hero;
const rig = compileRig(header);
const stream = (key, Type, size) => {
  const a = header.attributes[key];
  return new Type(bytes.buffer.slice(bytes.byteOffset + base + a.offset, bytes.byteOffset + base + a.offset + header.vertices * size * Type.BYTES_PER_ELEMENT));
};

// The file itself.
claim('bones fit the engine', header.bones.length <= MAX_BONES, `${header.bones.length} bones`);
const joints = stream('joints', Uint8Array, 4), weights = stream('weights', Uint8Array, 4);
let badJoint = 0, badSum = 0;
for (let i = 0; i < header.vertices; i++) {
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    sum += weights[i * 4 + k];
    if (weights[i * 4 + k] > 0 && joints[i * 4 + k] >= header.bones.length) badJoint++;
  }
  if (sum !== 255) badSum++;
}
claim('every vertex is wholly bound to real bones', badJoint === 0 && badSum === 0, `${header.vertices} vertices, ${badJoint} bad joints, ${badSum} bad sums`);
const position = stream('position', Float32Array, 3);
let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (let i = 0; i < header.vertices; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], position[i * 3 + k]); hi[k] = Math.max(hi[k], position[i * 3 + k]); }
const span = hi[0] - lo[0], length = hi[2] - lo[2];
claim('it is a giant', span > 55 && length > 40, `wingspan ${span.toFixed(1)} m, snout to tail ${length.toFixed(1)} m`);
claim('it is evenly made, left and right', Math.abs(lo[0] + hi[0]) < 0.05 * span, `x from ${lo[0].toFixed(2)} to ${hi[0].toFixed(2)}`);

// What a fight needs from it.
const missing = NEEDED.filter((n) => !rig.clips[n]);
claim('every clip a fight plays is there', missing.length === 0, missing.length ? `missing ${missing.join(', ')}` : Object.values(rig.clips).map((c) => `${c.name} ${c.seconds.toFixed(2)}s${c.loop ? ' loop' : ''}`).join(', '));
const mouth = rig.byName[rig.sockets.mouth];
let mouthSkin = 0;
for (let i = 0; i < header.vertices * 4; i++) if (weights[i] > 0 && joints[i] === mouth) mouthSkin++;
claim('the mouth socket is a bone that carries no skin', mouth !== undefined && mouthSkin === 0, `bone ${mouth}, ${mouthSkin} weights`);
const lostBox = rig.hurtboxes.filter((h) => rig.byName[h.bone] === undefined);
claim('every hurtbox names a bone', rig.hurtboxes.length >= 8 && lostBox.length === 0, `${rig.hurtboxes.length} capsules`);

// The clips, posed.
const pose = makePose(rig), other = makePose(rig), solved = makeSolved(rig);
const restLength = header.bones.map((b) => Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]));
let worstStretch = 0, worstSeam = 0, seamAt = '', nan = 0, worstStep = 0, stepAt = '';
// On the ground no part of a wing may be under it: the arm, the hand and every finger joint.
const WING = /^(humerus|radius|hand|thumb|f\d[abc])\./;
const wingBones = header.bones.map((b, i) => (WING.test(b.name) ? i : -1)).filter((i) => i >= 0);
let lowestWing = Infinity, lowestAt = '';
for (const clip of Object.values(rig.clips)) {
  let before = null;
  const steps = [];
  for (let f = 0; f <= clip.frames; f++) {
    sampleClip(rig, clip.name, f / clip.fps, pose);
    solve(rig, pose, solved);
    for (const v of solved.matrices) if (!Number.isFinite(v)) nan++;
    // Children keep their distance from their parents: nothing stretches.
    header.bones.forEach((b, i) => {
      if (b.parent < 0) return;
      const p = header.bones[b.parent];
      const rest = Math.hypot(b.head[0] - p.head[0], b.head[1] - p.head[1], b.head[2] - p.head[2]);
      const now = Math.hypot(solved.heads[i * 3] - solved.heads[b.parent * 3], solved.heads[i * 3 + 1] - solved.heads[b.parent * 3 + 1], solved.heads[i * 3 + 2] - solved.heads[b.parent * 3 + 2]);
      worstStretch = Math.max(worstStretch, Math.abs(now - rest));
      const tip = boneReach(rig, solved, i);
      const len = Math.hypot(tip[0] - solved.heads[i * 3], tip[1] - solved.heads[i * 3 + 1], tip[2] - solved.heads[i * 3 + 2]);
      worstStretch = Math.max(worstStretch, Math.abs(len - restLength[i]));
    });
    if (clip.name === 'land' || clip.name === 'stand') {
      for (const i of wingBones) {
        const low = Math.min(solved.heads[i * 3 + 1], boneReach(rig, solved, i)[1]);
        if (low < lowestWing) { lowestWing = low; lowestAt = `${header.bones[i].name} in ${clip.name} at ${(f / clip.fps).toFixed(2)}s`; }
      }
    }
    const heads = Float32Array.from(solved.heads);
    if (before) {
      let step = 0;
      for (let i = 0; i < heads.length; i++) step = Math.max(step, Math.abs(heads[i] - before[i]));
      steps.push(step);
    }
    before = heads;
  }
  // No joint leaps between frames; and a loop's last step (back to its start) is a step like the others.
  const body = clip.loop ? steps.slice(0, -1) : steps.slice(0, -1);
  const typical = [...body].sort((a, b) => a - b)[Math.floor(body.length * 0.9)] || 0;
  const biggest = Math.max(...steps.slice(0, clip.loop ? steps.length : steps.length - 1));
  if (biggest > worstStep) { worstStep = biggest; stepAt = clip.name; }
  if (clip.loop) {
    const seam = steps[steps.length - 1] / Math.max(typical, 0.02);
    if (seam > worstSeam) { worstSeam = seam; seamAt = clip.name; }
  }
}
claim('poses are finite', nan === 0, `${nan} bad numbers`);
claim('no bone stretches in any clip', worstStretch < 0.02, `worst ${(worstStretch * 1000).toFixed(1)} mm`);
claim('loops close without a jump', worstSeam < 1.6, `worst seam ${worstSeam.toFixed(2)}x a usual step (${seamAt})`);
claim('landing and standing, no wing joint is under the ground', wingBones.length >= 30 && lowestWing > rig.ground, `lowest ${(lowestWing - rig.ground).toFixed(2)} m over the ground (${lowestAt})`);
claim('nothing leaps between frames', worstStep < 12, `fastest joint ${worstStep.toFixed(2)} m a frame (${stepAt})`);

// Struck, dying, falling and brought down, no part of it passes through another. A picture shows
// this from one side only, so it is measured: between the middle lines of bones, and across each
// sail from finger to finger at every joint. (The file before this one put a forepaw 2.2 m from
// the middle of its own jaw as it fell, crossed one wing through the other, and a hind leg
// through a sail: all three fail here.) Lying, its tail and legs rest on its own sails, so
// those two are not asked of the crash.
{
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
  // The least distance between two straight pieces.
  const between = (p1, q1, p2, q2) => {
    const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2);
    let s = 0, t = 0;
    if (a > 1e-9 && e > 1e-9) {
      const den = a * e - b * b;
      s = den > 1e-9 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    } else if (a > 1e-9) s = clamp01(-c / a);
    else if (e > 1e-9) t = clamp01(f / e);
    return Math.hypot(...sub([p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s], [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t]));
  };
  const has = (n) => rig.byName[n] !== undefined;
  const piece = (n) => { const i = rig.byName[n]; return [[solved.heads[i * 3], solved.heads[i * 3 + 1], solved.heads[i * 3 + 2]], boneReach(rig, solved, i)]; };
  const HEAD = ['head', 'jaw'].filter(has);
  const LIMBS = ['L', 'R'].flatMap((sd) => ['arm', 'forearm', 'paw', 'thigh', 'shin', 'hock', 'foot'].map((n) => `${n}.${sd}`)).filter(has);
  const TAIL = [3, 4, 5, 6, 7, 8, 9, 10].map((k) => `tail${k}`).filter(has);
  const wingOf = (sd) => ['radius', 'hand', 'thumb', ...[1, 2, 3, 4].flatMap((f) => ['a', 'b', 'c'].map((j) => `f${f}${j}`))].map((n) => `${n}.${sd}`).filter(has);
  const sailsOf = (sd) => [1, 2, 3].flatMap((f) => ['a', 'b', 'c'].map((j) => [`f${f}${j}.${sd}`, `f${f + 1}${j}.${sd}`])).filter(([x, y]) => has(x) && has(y)).map(([x, y]) => [piece(x)[1], piece(y)[1]]);
  // The nearest of each kind in the pose that is solved.
  const nearest = () => {
    const out = { headLimb: Infinity, wingWing: Infinity, tailWing: Infinity, limbSail: Infinity };
    const wings = { L: wingOf('L').map(piece), R: wingOf('R').map(piece) }, sails = { L: sailsOf('L'), R: sailsOf('R') };
    const head = HEAD.map(piece), limbs = LIMBS.map(piece), tail = TAIL.map(piece);
    for (const h of head) for (const l of limbs) out.headLimb = Math.min(out.headLimb, between(...h, ...l));
    for (const x of wings.L) for (const y of [...wings.R, ...sails.R]) out.wingWing = Math.min(out.wingWing, between(...x, ...y));
    for (const x of wings.R) for (const y of sails.L) out.wingWing = Math.min(out.wingWing, between(...x, ...y));
    for (const t of tail) for (const y of [...wings.L, ...wings.R, ...sails.L, ...sails.R, ...limbs]) out.tailWing = Math.min(out.tailWing, between(...t, ...y));
    for (const x of [...head, ...limbs]) for (const y of [...sails.L, ...sails.R]) out.limbSail = Math.min(out.limbSail, between(...x, ...y));
    return out;
  };
  const LEAST = { headLimb: 3.5, wingWing: 1.5, tailWing: 1.5, limbSail: 1.5 };
  const worst = { headLimb: [Infinity, ''], wingWing: [Infinity, ''], tailWing: [Infinity, ''], limbSail: [Infinity, ''] };
  for (const name of ['hit', 'death', 'fall', 'crash']) {
    const clip = rig.clips[name];
    if (!clip) continue;
    for (let f = 0; f <= clip.frames; f++) {
      sampleClip(rig, name, f / clip.fps, pose);
      solve(rig, pose, solved);
      const n = nearest();
      for (const k of name === 'crash' ? ['headLimb', 'wingWing'] : Object.keys(worst)) if (n[k] < worst[k][0]) worst[k] = [n[k], `${name} at ${(f / clip.fps).toFixed(2)}s`];
    }
  }
  const says = (k) => `${worst[k][0].toFixed(2)} m (${worst[k][1]})`;
  claim('struck, dying, falling and brought down, no limb of it comes to its own head', worst.headLimb[0] >= LEAST.headLimb, `the nearest a leg's middle line comes to the head's or the jaw's: ${says('headLimb')}; ${LEAST.headLimb} m is the least allowed`);
  claim('and neither wing crosses the other', worst.wingWing[0] >= LEAST.wingWing, `the nearest a bone of one wing comes to a bone or a sail of the other: ${says('wingWing')}; ${LEAST.wingWing} m is the least allowed`);
  claim('and in the air neither its tail nor a leg goes through a sail', worst.tailWing[0] >= LEAST.tailWing && worst.limbSail[0] >= LEAST.limbSail, `the tail's nearest to a wing or a leg ${says('tailWing')}; a leg's or the head's nearest to a sail ${says('limbSail')}; ${LEAST.tailWing} m is the least allowed`);
  // The control: one wing swung at the shoulder right over the back and through the other, a
  // little at a time, must be found crossing it on the way.
  const lean = new Float32Array(rig.count * 4), shoulder = rig.byName['humerus.R'];
  let found = Infinity, foundAt = 0;
  if (shoulder !== undefined && rig.clips.fall) {
    sampleClip(rig, 'fall', 0.5, pose);
    for (let turn = 0.02; turn < 3.1; turn += 0.02) {
      lean.set([0, 0, Math.sin(turn / 2), Math.cos(turn / 2)], shoulder * 4);
      solve(rig, pose, solved, lean);
      const d = nearest().wingWing;
      if (d < found) { found = d; foundAt = turn; }
    }
  }
  claim('control: one wing swung over the back and through the other is found crossing it', found < LEAST.wingWing * 0.5, `${found.toFixed(2)} m between them, ${Math.round(foundAt * 180 / Math.PI)} degrees round`);
}

// Mixing two poses half and half lies between them, and mixing all the way gives the other.
sampleClip(rig, 'glide', 0.5, pose);
sampleClip(rig, 'flap', 0.5, other);
const mixed = mixPoses(pose, other, 1, makePose(rig));
let off = 0;
for (let i = 0; i < mixed.quat.length; i++) off = Math.max(off, Math.abs(Math.abs(mixed.quat[i]) - Math.abs(other.quat[i])));
claim('a full cross-fade arrives at the other clip', off < 1e-5, `off by ${off.toExponential(1)}`);

// Blender's own matrices.
if (proofPath) {
  const proof = JSON.parse(readFileSync(proofPath, 'utf8'));
  let worstTurn = 0, worstPlace = 0, frames = 0;
  for (const [name, byFrame] of Object.entries(proof)) {
    for (const [frame, bones] of Object.entries(byFrame)) {
      sampleClip(rig, name, Number(frame) / rig.clips[name].fps, pose);
      solve(rig, pose, solved);
      frames++;
      bones.forEach((want, i) => {
        const m = solved.matrices, o = i * 16;
        const got = [m[o], m[o + 4], m[o + 8], m[o + 12], m[o + 1], m[o + 5], m[o + 9], m[o + 13], m[o + 2], m[o + 6], m[o + 10], m[o + 14]];
        for (let k = 0; k < 12; k++) {
          const d = Math.abs(got[k] - want[k]);
          if (k % 4 === 3) worstPlace = Math.max(worstPlace, d); else worstTurn = Math.max(worstTurn, d);
        }
      });
    }
  }
  claim('the player lands on the matrices Blender evaluated', frames > 0 && worstTurn < 2e-3 && worstPlace < 0.05, `${frames} frames; turn off by ${worstTurn.toExponential(1)}, place by ${(worstPlace * 1000).toFixed(1)} mm`);
  // The control: the same test must fail when turns are played backwards.
  let controlOff = 0;
  const [name, byFrame] = Object.entries(proof).find(([n]) => rig.clips[n].bones.length > 8);
  const [frame, bones] = Object.entries(byFrame)[1];
  sampleClip(rig, name, Number(frame) / rig.clips[name].fps, pose);
  for (let i = 0; i < pose.quat.length; i += 4) { pose.quat[i] *= -1; pose.quat[i + 1] *= -1; pose.quat[i + 2] *= -1; }
  solve(rig, pose, solved);
  bones.forEach((want, i) => {
    const m = solved.matrices, o = i * 16;
    controlOff = Math.max(controlOff, Math.abs(m[o + 4] - want[1]), Math.abs(m[o + 8] - want[2]), Math.abs(m[o + 9] - want[6]));
  });
  claim('control: turns played backwards do not', controlOff > 0.05, `off by ${controlOff.toFixed(2)}`);
}

let failed = 0;
for (const r of rows) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.detail ? ` (${r.detail})` : ''}`);
}
console.log(`${rows.length - failed}/${rows.length} claims hold for ${path}`);
process.exit(failed ? 1 : 0);
