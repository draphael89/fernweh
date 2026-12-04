// The judge of the horse's legs, written before the horse: moves the posed horse over flat
// ground at each gait's nominal speed (and a gallop at 17 m/s, and past a flat gallop at 40,
// 100, 300 and 1000) and measures, from the bone matrices themselves, when the hooves land, how
// far they slide while down, whether the leg bones stay whole, and whether any joint snaps.
// The horse has no top speed, so its legs are judged at speeds where a stride covers tens or
// hundreds of metres and a hoof, to keep within a leg's reach, stands for a sliver of it.
//   node tools/gait.mjs
//
// Rig contract: each leg's bones end in ".LH", ".RH", ".LF" or ".RF"; the tail of bone
// "hoof.<LEG>" is the sole at rest, on the ground.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GAITS, LEGS, strideFor, standFor } from '../src/sim/gaits.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { poseHorse } = await import(join(root, 'src/render/horse-pose.js'));
const bytes = readFileSync(join(root, 'assets/horse.hero'));
const rig = JSON.parse(bytes.subarray(12, 12 + bytes.readUInt32LE(8)).toString('utf8').replace(/[\s\0]+$/, ''));

const CONTACT = 0.035;        // a sole this close to the ground is on it (metres)
const SAMPLES = 240;          // per stride, at the least
const SEEN = 40;              // samples that must fall within one stance, however short it is
const SNAP = 0.09;            // the most a leg joint may move between two samples (metres)
const FRAME = 2.6;            // ...and between two frames of a game: a leg's whole sweep (2.5 m), for a
                              // stance that falls between two frames has the hoof cross its reach at once
const REACHED = 1.6;          // how far from its rest place a hoof may be, on the flat (metres)
const SHORT = 0.5;            // how far a hoof may fall short of the place its gait asks for (metres)

const point = (m, i, p) => [0, 1, 2].map((r) => m[i * 16 + r] * p[0] + m[i * 16 + 4 + r] * p[1] + m[i * 16 + 8 + r] * p[2] + m[i * 16 + 12 + r]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const boneIndex = Object.fromEntries(rig.bones.map((b, i) => [b.name, i]));
for (const leg of LEGS) if (!(`hoof.${leg}` in boneIndex)) throw new Error(`rig has no bone hoof.${leg}`);
const legBones = rig.bones.map((b, i) => [b, i]).filter(([b]) => /\.(LH|RH|LF|RF)$/.test(b.name));

// What a pose gives: the hooves as the bones put them, the leg joints in the body's own frame,
// and how far the hooves reported differ from the bones, a leg bone changes length, a joint
// comes apart, how far a hoof falls short of its place, and whether anything is not a number.
function look(out, origin) {
  const hooves = {};
  let report = 0, length = 0, joint = 0;
  for (const leg of LEGS) {
    const hoof = boneIndex[`hoof.${leg}`];
    hooves[leg] = point(out.matrices, hoof, rig.bones[hoof].tail).map((v, k) => v + origin[k]);
    report = Math.max(report, dist(hooves[leg], out.hooves[leg]));
  }
  for (const [b, k] of legBones) {
    const rest = dist(b.head, b.tail);
    if (rest > 0.03) length = Math.max(length, Math.abs(dist(point(out.matrices, k, b.head), point(out.matrices, k, b.tail)) - rest) / rest);
    if (b.parent >= 0) joint = Math.max(joint, dist(point(out.matrices, k, b.head), point(out.matrices, b.parent, b.head)));
  }
  const nan = !out.matrices.every(Number.isFinite) || !LEGS.every((l) => out.hooves[l].every(Number.isFinite) && Number.isFinite(out.short[l]));
  const short = Math.max(...LEGS.map((l) => out.short[l]));
  return { hooves, joints: legBones.map(([b, k]) => point(out.matrices, k, b.head)), report, length, joint, short, nan };
}

// Runs the horse at a steady speed over flat ground, `samples` to a stride: two strides to
// settle, two to measure. The body's z follows the phase by the stride, so the mount is honest
// whatever the speed.
function walkThrough(name, speed) {
  const stride = strideFor(name, speed);
  const samples = Math.max(SAMPLES, Math.ceil(SEEN / (GAITS[name].duty * standFor(name, speed))));
  const faults = { report: 0, length: 0, joint: 0, short: 0, nan: 0, snap: 0 };
  const memory = {};
  const track = [];
  for (let i = 0; i <= samples * 4; i++) {
    const phase = i / samples;
    const t = (phase * stride) / speed;
    const mount = {
      x: 0, y: 0, z: -phase * stride, heading: 0, speed, gait: name, phase, lean: 0, turn: 0,
      anim: 'move', t, vy: 0, breeze: [0, 0], appear: 1,
    };
    const seen = look(poseHorse(mount, () => 0, rig, memory), [mount.x, mount.y, mount.z]);
    if (seen.nan) faults.nan++;
    if (i > samples) for (const k of ['report', 'length', 'joint', 'short']) faults[k] = Math.max(faults[k], seen[k]);
    track.push({ phase, hooves: seen.hooves, joints: seen.joints });
  }
  faults.snap = snapOf(track, samples);
  return { name, speed, stride, samples, track, faults };
}

// The most any leg joint moves between two samples after the first `from`; `kick` throws one
// joint of one leg off by that many metres for a single sample.
function snapOf(track, from, kick = 0) {
  const at = from + 7, q = 3;
  let snap = 0;
  const joint = (i, k) => (kick && i === at && k === q ? track[i].joints[k].map((v) => v + kick) : track[i].joints[k]);
  for (let i = from + 1; i < track.length; i++) for (let k = 0; k < track[i].joints.length; k++) snap = Math.max(snap, dist(joint(i, k), joint(i - 1, k)));
  return snap;
}

// The hooves of a run, as the judge reads them. The controls bend them on purpose: the scramble
// swaps the forefeet, the drag pulls every hoof back along the line of travel, the kick sends
// one joint off for a single sample, and the unreach leaves a hoof that far from its place.
function measure(run, { drag = 0, scramble = false, kick = 0, unreach = 0 } = {}) {
  const { name, speed, stride, samples, faults } = run;
  const track = run.track.map(({ phase, hooves }) => {
    const h = Object.fromEntries(LEGS.map((l) => [l, [...hooves[l]]]));
    if (scramble) [h.LF, h.RF] = [h.RF, h.LF];
    if (drag) for (const leg of LEGS) h[leg][2] -= phase * stride * drag;
    return { phase, hooves: h };
  });
  const from = samples * 2;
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
    // A slide is judged against the ground a stance can cover: a stride, or as much of a long
    // one as a leg can reach.
    result[leg] = { lands, slide: slide / (stride * standFor(name, speed)), duty: downs / n };
  }
  const snap = kick ? snapOf(run.track, samples, kick) : faults.snap;
  return { name, speed, stride, legs: result, faults: { ...faults, snap, short: faults.short + unreach } };
}

const apart = (a, b) => { const d = Math.abs(a - b) % 1; return Math.min(d, 1 - d); };

function judge(r) {
  const g = GAITS[r.name];
  const problems = [];
  const base = r.legs.LH.lands[0];
  const stand = standFor(r.name, r.speed);
  // Sound and hoof prints are driven by phase, so the near hind must land when phase says.
  if (base !== undefined && apart(base, g.feet.LH) > 0.07) problems.push(`LH lands at phase ${base.toFixed(2)}, wanted ${g.feet.LH}`);
  if (r.faults.report > 0.01) problems.push(`reported hooves differ from the posed bones by ${(r.faults.report * 100).toFixed(1)} cm`);
  if (r.faults.length > 0.02) problems.push(`a leg bone changes length by ${(r.faults.length * 100).toFixed(1)}%`);
  if (r.faults.joint > 0.025) problems.push(`a leg joint comes apart by ${(r.faults.joint * 100).toFixed(1)} cm`);
  if (r.faults.nan) problems.push(`${r.faults.nan} poses have a value that is not a number`);
  if (r.faults.short > SHORT) problems.push(`a hoof falls ${r.faults.short.toFixed(2)} m short of the place its stride asks for`);
  if (r.faults.snap > SNAP) problems.push(`a leg joint snaps ${(r.faults.snap * 100).toFixed(1)} cm between two samples`);
  for (const leg of LEGS) {
    const { lands, slide, duty } = r.legs[leg];
    if (lands.length < 1 || lands.length > 3) { problems.push(`${leg} lands ${lands.length} times in two strides`); continue; }
    const offset = ((lands[0] - base) % 1 + 1) % 1;
    if (base === undefined || apart(offset, g.feet[leg]) > 0.07) problems.push(`${leg} lands at ${offset.toFixed(2)}, wanted ${g.feet[leg]}`);
    if (slide > 0.02) problems.push(`${leg} slides ${(slide * 100).toFixed(1)}% of a stride`);
    // The hoof stands for the gait's share of the stride, less as the stride outgrows the leg. The
    // pose keeps a hoof down a touch under the table's share (its heel lifts at the end), so the
    // share measured runs about three quarters of it: not under three fifths, nor, when the
    // stride is long, over a tenth above it (which is what ignoring the reach would give).
    const wanted = g.duty * stand;
    if (Math.abs(duty - g.duty) > 0.12 && stand >= 1) problems.push(`${leg} is down ${duty.toFixed(2)} of the stride, wanted about ${g.duty}`);
    else if (stand < 1 && (duty < wanted * 0.6 || duty > wanted * 1.1)) problems.push(`${leg} is down ${duty.toFixed(4)} of the stride, wanted ${wanted.toFixed(4)} (${g.duty} of a stride, as long as a leg reaches)`);
  }
  return problems;
}

// Frame by frame, as a game runs it: sixty (and thirty, and a hundred and forty-four) poses a
// second of a horse at a steady speed, where a stance can fall between two frames and a stride
// is crossed in a dozen of them. Judges whole legs, hooves in reach and no joint thrown about.
function frames(name, speed, fps, { kick = 0, grow = 0, unreach = 0, hills = 0 } = {}) {
  const faults = { report: 0, length: 0, joint: 0, short: 0, nan: 0 };
  const memory = {};
  // Hills of the given gradient, one every two seconds of running (so far apart at speed), well
  // above the sea; the body follows the ground as the sim would have it.
  const lambda = 2 * speed, rise = (hills * lambda) / (2 * Math.PI);
  const ground = hills ? (x, z) => rise + 2 + rise * Math.sin((2 * Math.PI * z) / lambda) : () => 0;
  const dt = 1 / fps;
  let phase = 0.37, t = 0, z = 0, before = null, step = 0, reach = 0;
  for (let i = 0; i < fps * 8; i++) {
    // As the sim moves a horse: the speed it has now carries it this far and turns its legs this much.
    const now = speed * Math.exp(grow * t);
    phase += (now * dt) / strideFor(name, now); z -= now * dt; t += dt;
    const mount = { x: 0, y: ground(0, z), z, heading: 0, speed: now, gait: name, phase, lean: 0, turn: 0, anim: 'move', t, time: t, vy: 0, breeze: [0, 0], appear: 1 };
    const out = poseHorse(mount, ground, rig, memory);
    const seen = look(out, [0, mount.y, z]);
    if (seen.nan) faults.nan++;
    if (i <= fps * 2) continue;
    for (const k of ['report', 'length', 'joint', 'short']) faults[k] = Math.max(faults[k], seen[k] + unreach);
    if (kick && i === fps * 4) seen.joints[3] = seen.joints[3].map((v) => v + kick);
    if (before) seen.joints.forEach((j, k) => { step = Math.max(step, dist(j, before[k])); });
    before = seen.joints;
    for (const leg of LEGS) {
      const hoof = boneIndex[`hoof.${leg}`], rest = rig.bones[hoof].tail, now = point(out.matrices, hoof, rest);
      reach = Math.max(reach, Math.hypot(now[0] - rest[0], now[2] - rest[2]));
    }
  }
  return { name, speed, fps, faults, step, reach };
}

function judgeFrames(r) {
  const problems = [];
  if (r.faults.report > 0.01) problems.push(`reported hooves differ from the posed bones by ${(r.faults.report * 100).toFixed(1)} cm`);
  if (r.faults.length > 0.02) problems.push(`a leg bone changes length by ${(r.faults.length * 100).toFixed(1)}%`);
  if (r.faults.joint > 0.025) problems.push(`a leg joint comes apart by ${(r.faults.joint * 100).toFixed(1)} cm`);
  if (r.faults.nan) problems.push(`${r.faults.nan} poses have a value that is not a number`);
  if (r.faults.short > SHORT) problems.push(`a hoof falls ${r.faults.short.toFixed(2)} m short of the place its stride asks for`);
  if (r.step > FRAME) problems.push(`a leg joint moves ${r.step.toFixed(2)} m between two frames`);
  if (r.reach > REACHED) problems.push(`a hoof is ${r.reach.toFixed(2)} m from its rest place`);
  return problems;
}

let failed = 0;
const runs = [...Object.keys(GAITS).map((name) => [name, GAITS[name].nominal]), ['gallop', 17], ...[40, 100, 300, 1000].map((v) => ['gallop', v])];
for (const [name, speed] of runs) {
  const run = walkThrough(name, speed);
  const r = measure(run);
  const problems = judge(r);
  const slides = LEGS.map((l) => (r.legs[l].slide * 100).toFixed(1)).join(' ');
  console.log(`${problems.length ? 'FAIL' : 'pass'}  ${name.padEnd(7)} ${r.speed} m/s, stride ${r.stride.toFixed(2)} m, down ${(LEGS.reduce((a, l) => a + r.legs[l].duty, 0) / 4).toFixed(4)} (wanted ${(GAITS[name].duty * standFor(name, speed)).toFixed(4)}), slide % (LH RH LF RF) ${slides}, joint step ${(r.faults.snap * 100).toFixed(1)} cm`);
  for (const p of problems) console.log('        ' + p);
  const scrambled = judge(measure(run, { scramble: true }));
  const skating = judge(measure(run, { drag: 0.35 }));
  const kicked = judge(measure(run, { kick: 0.3 }));
  const lost = judge(measure(run, { unreach: 1 }));
  if (!scrambled.some((p) => p.includes('lands at'))) { console.log(`FAIL  ${name} ${speed}: the scrambled-legs control passed, so this judge is broken`); failed++; }
  if (!skating.some((p) => p.includes('slides'))) { console.log(`FAIL  ${name} ${speed}: the skating control passed, so this judge is broken`); failed++; }
  if (!kicked.some((p) => p.includes('snaps'))) { console.log(`FAIL  ${name} ${speed}: the snapped-joint control passed, so this judge is broken`); failed++; }
  if (!lost.some((p) => p.includes('short'))) { console.log(`FAIL  ${name} ${speed}: the unreached-hoof control passed, so this judge is broken`); failed++; }
  if (problems.length) failed++;
}

// A game's frames, past a flat gallop, where a stance may fall between two of them. The last two
// rows speed up, and slow down, by the half of themselves every second: the sim never holds a
// speed, and ground a stride ahead can only be guessed from the speed now.
const paces = [[17, 0, 30], [40, 0], [100, 0], [300, 0], [1000, 0], [25, 0.5], [1000, -0.35], [60, -0.12], [600, -0.45, 30], [300, 0, 30, 0.087], [1000, 0, 30, 0.087]];
for (const [speed, grow, slowest = 12, hills = 0] of paces) {
  const reports = [12, 30, 60, 144].filter((fps) => fps >= slowest).map((fps) => frames('gallop', speed, fps, { grow, hills }));
  const problems = reports.flatMap((r) => judgeFrames(r).map((p) => `at ${r.fps} frames a second: ${p}`));
  const label = (grow ? `${speed} to ${Math.round(speed * Math.exp(grow * 8))} m/s` : `${speed} m/s`) + (hills ? ` over hills of ${hills}` : '');
  console.log(`${problems.length ? 'FAIL' : 'pass'}  gallop ${label} by the frame, joint step ${reports.map((r) => `${r.step.toFixed(2)} m at ${r.fps}`).join(', ')}, hoof ${Math.max(...reports.map((r) => r.reach)).toFixed(2)} m from rest, ${Math.max(...reports.map((r) => r.faults.short)).toFixed(2)} m short`);
  for (const p of problems) console.log('        ' + p);
  const kicked = judgeFrames(frames('gallop', speed, 60, { grow, hills, kick: 3 * FRAME }));
  const lost = judgeFrames(frames('gallop', speed, 60, { grow, hills, unreach: 1 }));
  if (!kicked.some((p) => p.includes('between two frames'))) { console.log(`FAIL  gallop ${label}: the thrown-joint control passed, so this judge is broken`); failed++; }
  if (!lost.some((p) => p.includes('short'))) { console.log(`FAIL  gallop ${label}: the unreached-hoof control passed, so this judge is broken`); failed++; }
  if (problems.length) failed++;
}
process.exitCode = failed ? 1 : 0;
