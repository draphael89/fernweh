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
