// The judge of the horse's legs, written before the horse: moves the posed horse over flat
// ground at each gait's nominal speed (and a gallop at 17 m/s) and measures, from the bone
// matrices themselves, when the hooves land, how far they slide while down, and whether the
// leg bones stay whole.   node tools/gait.mjs
//
// Rig contract: each leg's bones end in ".LH", ".RH", ".LF" or ".RF"; the tail of bone
// "hoof.<LEG>" is the sole at rest, on the ground.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GAITS, LEGS, strideFor } from '../src/sim/gaits.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { poseHorse } = await import(join(root, 'src/render/horse-pose.js'));
const bytes = readFileSync(join(root, 'assets/horse.hero'));
const rig = JSON.parse(bytes.subarray(12, 12 + bytes.readUInt32LE(8)).toString('utf8').replace(/[\s\0]+$/, ''));

const CONTACT = 0.035;        // a sole this close to the ground is on it (metres)
const SAMPLES = 240;          // per stride

const point = (m, i, p) => [0, 1, 2].map((r) => m[i * 16 + r] * p[0] + m[i * 16 + 4 + r] * p[1] + m[i * 16 + 8 + r] * p[2] + m[i * 16 + 12 + r]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const boneIndex = Object.fromEntries(rig.bones.map((b, i) => [b.name, i]));
for (const leg of LEGS) if (!(`hoof.${leg}` in boneIndex)) throw new Error(`rig has no bone hoof.${leg}`);

function walkThrough(name, { drag = 0, scramble = false, speed = GAITS[name].nominal } = {}) {
  const g = GAITS[name];
  const stride = strideFor(name, speed);
  const faults = { report: 0, length: 0, joint: 0 };
  const memory = {};
  const flat = () => 0;
  const track = [];
  // Two strides to settle, two to measure.
  for (let i = 0; i <= SAMPLES * 4; i++) {
    const phase = i / SAMPLES;
    const t = (phase * stride) / speed;
    const mount = {
      x: 0, y: 0, z: -phase * stride, heading: 0, speed, gait: name, phase, lean: 0, turn: 0,
      anim: 'move', t, vy: 0, wind: 1, breeze: [0, 0], appear: 1,
    };
    const out = poseHorse(mount, flat, rig, memory);
    const origin = [mount.x, mount.y, mount.z];
    const hooves = {};
    for (const leg of LEGS) {
      const hoof = boneIndex[`hoof.${leg}`];
      const sole = point(out.matrices, hoof, rig.bones[hoof].tail).map((v, k) => v + origin[k]);
      hooves[leg] = sole;
      if (i > SAMPLES) faults.report = Math.max(faults.report, dist(sole, out.hooves[leg]));
    }
    if (i > SAMPLES) {
      rig.bones.forEach((b, k) => {
        if (!/\.(LH|RH|LF|RF)$/.test(b.name)) return;
        const rest = dist(b.head, b.tail);
        if (rest > 0.03) faults.length = Math.max(faults.length, Math.abs(dist(point(out.matrices, k, b.head), point(out.matrices, k, b.tail)) - rest) / rest);
        if (b.parent >= 0) faults.joint = Math.max(faults.joint, dist(point(out.matrices, k, b.head), point(out.matrices, b.parent, b.head)));
      });
    }
    if (scramble) [hooves.LF, hooves.RF] = [hooves.RF, hooves.LF];
    // The control: planted hooves dragged along behind the body.
    if (drag) for (const leg of LEGS) hooves[leg][2] -= phase * stride * drag;
    track.push({ phase, hooves });
  }
  const from = SAMPLES * 2;
  const result = {};
  for (const leg of LEGS) {
    const down = track.map((s) => s.hooves[leg][1] < CONTACT);
    const lands = [];
    let slide = 0, anchor = null, downs = 0, n = 0;
    for (let i = from; i < track.length; i++) {
      n++;
      if (down[i]) downs++;
      if (down[i] && !down[i - 1]) lands.push(track[i].phase % 1);
      if (!down[i]) { anchor = null; continue; }
      const p = track[i].hooves[leg];
      anchor ||= p;
      slide = Math.max(slide, Math.hypot(p[0] - anchor[0], p[2] - anchor[2]));
    }
    result[leg] = { lands, slide: slide / stride, duty: downs / n };
  }
  return { name, speed, stride, legs: result, faults };
}

const apart = (a, b) => { const d = Math.abs(a - b) % 1; return Math.min(d, 1 - d); };

function judge(r) {
  const g = GAITS[r.name];
  const problems = [];
  const base = r.legs.LH.lands[0];
  // Sound and hoof prints are driven by phase, so the near hind must land when phase says.
  if (base !== undefined && apart(base, g.feet.LH) > 0.07) problems.push(`LH lands at phase ${base.toFixed(2)}, wanted ${g.feet.LH}`);
  if (r.faults.report > 0.01) problems.push(`reported hooves differ from the posed bones by ${(r.faults.report * 100).toFixed(1)} cm`);
  if (r.faults.length > 0.02) problems.push(`a leg bone changes length by ${(r.faults.length * 100).toFixed(1)}%`);
  if (r.faults.joint > 0.025) problems.push(`a leg joint comes apart by ${(r.faults.joint * 100).toFixed(1)} cm`);
  for (const leg of LEGS) {
    const { lands, slide, duty } = r.legs[leg];
    if (lands.length < 1 || lands.length > 3) { problems.push(`${leg} lands ${lands.length} times in two strides`); continue; }
    const offset = ((lands[0] - base) % 1 + 1) % 1;
    if (base === undefined || apart(offset, g.feet[leg]) > 0.07) problems.push(`${leg} lands at ${offset.toFixed(2)}, wanted ${g.feet[leg]}`);
    if (slide > 0.02) problems.push(`${leg} slides ${(slide * 100).toFixed(1)}% of a stride`);
    if (Math.abs(duty - g.duty) > 0.12) problems.push(`${leg} is down ${duty.toFixed(2)} of the stride, wanted about ${g.duty}`);
  }
  return problems;
}

let failed = 0;
const runs = [...Object.keys(GAITS).map((name) => [name, GAITS[name].nominal]), ['gallop', 17]];
for (const [name, speed] of runs) {
  const r = walkThrough(name, { speed });
  const problems = judge(r);
  const slides = LEGS.map((l) => (r.legs[l].slide * 100).toFixed(1)).join(' ');
  console.log(`${problems.length ? 'FAIL' : 'pass'}  ${name.padEnd(7)} ${r.speed} m/s, stride ${r.stride.toFixed(2)} m, slide % (LH RH LF RF) ${slides}`);
  for (const p of problems) console.log('        ' + p);
  const scrambled = judge(walkThrough(name, { scramble: true, speed }));
  const skating = judge(walkThrough(name, { drag: 0.35, speed }));
  if (!scrambled.some((p) => p.includes('lands at'))) { console.log(`FAIL  ${name}: the scrambled-legs control passed, so this judge is broken`); failed++; }
  if (!skating.some((p) => p.includes('slides'))) { console.log(`FAIL  ${name}: the skating control passed, so this judge is broken`); failed++; }
  if (problems.length) failed++;
}
process.exitCode = failed ? 1 : 0;
