// How the great dragon holds itself: its Blender clips (assets/dragon.hero, played by
// hero-clips.js), cross-faded, with the neck brought round to look where it is told. No GL and no
// DOM: a fight's rules can ask this for the mouth and the hurtboxes the picture will show.
//
// A dragon's state, as the picture (view.dragon) and the rules share it:
//   { pos: [x, y, z],        // metres, the middle of the body between the wing shoulders
//     quat: [x, y, z, w],    // the body's turn; none faces -Z with +Y up
//     clip: 'flap',          // one of the clips in the file
//     time: seconds,         // into that clip (loops wrap, others hold their end)
//     from: { clip, time },  // optional: the clip it is leaving
//     mix: 0..1,             // how far it has come from `from` to `clip`
//     aimAt: [x, y, z],      // optional: a world point the mouth is brought to bear on
//     aim: [x, y, z],        // or: a world direction the head turns toward
//     aimWeight: 0..1,       // how much of that turn it makes (default 1)
//     fire: 0..1,            // optional: the furnace in the throat (left out: the clip's own curve)
//     breath: 0..1, breathSince, breathEnded,   // optional: fire leaving the mouth (see dragonBreath)
//     vel: [x, y, z],        // optional: its speed, metres a second, so its fire is left behind it
//     clock: seconds,        // optional: the fire's own clock (left out: `time`)
//     hurt: 0..1, scale: 1 } // a blow's flash; its size
// Clips stay in place: the game moves `pos` and `quat`. Only a beat's bob, a lunge's reach, the
// body's own attitude (rearing to hover, settling to land), the tail swipe's whole turn, the roll
// onto its back and crash's last metres down are in the clips. stoop, fire, bite, tailswipe, hit,
// death and land all begin in the hover. stoop ends as dive begins; death ends as fall begins
// (fall loops while the game drops it); crash is for the ground, with pos.y at standing height
// over it (ground height - rig.ground), and ends still; land ends as stand begins. Each clip's
// events (seconds) are in rig.clips[name].events: stoop { windup, active }, fire { windup,
// active, recover }, bite and tailswipe { windup, active, hit, recover }, death { limp },
// crash { touch, still }, land { touch }, flap and hover { down, up }.
import { compileRig, makePose, makeSolved, sampleClip, mixPoses, solve, boneReach } from './hero-clips.js';
import { Q, V, clamp } from '../core/math.js';

const NECK = ['neck1', 'neck2', 'neck3', 'neck4', 'neck5', 'neck6', 'head'];
const SHARE = [0.08, 0.12, 0.15, 0.17, 0.17, 0.16, 0.15];     // of the turn toward the aim, root to skull
const MAX_TURN = 1.25;                                          // radians the neck will bring the head round

export function makeDragon(header) {
  const rig = compileRig(header);
  return {
    rig, a: makePose(rig), b: makePose(rig), solved: makeSolved(rig),
    lean: new Float32Array(rig.count * 4),
    neck: NECK.map((n) => rig.byName[n]), head: rig.byName.head, mouth: rig.byName[rig.sockets.mouth],
    curves: {},
  };
}

const turned = (state, v) => (state.quat ? Q.rotate(state.quat, v) : v);
const place = (state, p) => V.add(state.pos, V.scale(turned(state, p), state.scale ?? 1));

// Poses the skeleton for a state; returns what hero-clips' solve() wrote (matrices in model space).
export function poseDragon(d, state) {
  const { rig, a, b, solved, lean } = d;
  let pose = sampleClip(rig, state.clip, state.time, a);
  const mix = state.from ? clamp(state.mix ?? 1) : 1;
  if (mix < 1) pose = mixPoses(sampleClip(rig, state.from.clip, state.from.time, b), a, mix, a);
  d.curves = pose.curves;
  const weight = state.aim || state.aimAt ? clamp(state.aimWeight ?? 1) : 0;
  if (weight <= 0) return solve(rig, pose, solved);
  // Where the head points as the clip leaves it, then the least turn that brings it onto the aim.
  solve(rig, pose, solved);
  const g = solved.turns, h = d.head * 4;
  const now = V.norm(Q.rotate([g[h], g[h + 1], g[h + 2], g[h + 3]], [rig.reach[d.head * 3], rig.reach[d.head * 3 + 1], rig.reach[d.head * 3 + 2]]));
  const inward = (v) => (state.quat ? Q.rotate([-state.quat[0], -state.quat[1], -state.quat[2], state.quat[3]], v) : v);
  // A point to aim at is seen from the mouth, which the turn itself moves: look, turn, look again.
  const target = state.aimAt ? V.scale(inward(V.sub(state.aimAt, state.pos)), 1 / (state.scale ?? 1)) : null;
  for (let pass = 0; pass < (target ? 2 : 1); pass++) {
    const m = d.mouth * 3;
    const want = V.norm(target ? V.sub(target, [solved.heads[m], solved.heads[m + 1], solved.heads[m + 2]]) : inward(state.aim));
    const axis = V.cross(now, want);
    const sine = V.len(axis);
    const angle = Math.min(Math.atan2(sine, V.dot(now, want)), MAX_TURN) * weight;
    lean.fill(0);
    if (sine > 1e-5 && angle > 1e-4) {
      const n = V.scale(axis, 1 / sine);
      d.neck.forEach((bone, k) => lean.set(Q.axis(n, angle * SHARE[k]), bone * 4));
    }
    solve(rig, pose, solved, lean);
  }
  return solved;
}

// Where fire leaves and the way it goes, in the world. Call after poseDragon for the same state.
export function dragonMouth(d, state) {
  const at = [d.solved.heads[d.mouth * 3], d.solved.heads[d.mouth * 3 + 1], d.solved.heads[d.mouth * 3 + 2]];
  const tip = boneReach(d.rig, d.solved, d.mouth);
  return { pos: place(state, at), dir: V.norm(turned(state, V.sub(tip, at))) };
}

// The lower limbs, radius in metres at the bone's head and tail. The file's own list stops at the
// thigh and the upper arm, and what stands on the ground beside it can reach nothing higher.
const LOWER = [['shin', 1.1, 0.85], ['hock', 0.85, 0.75], ['foot', 0.8, 0.95], ['forearm', 1.0, 0.75], ['paw', 0.8, 0.95]];
function hurtboxesOf(d) {
  if (d.hurt) return d.hurt;
  d.hurt = [...d.rig.hurtboxes];
  for (const [bone, r0, r1] of LOWER) for (const side of ['L', 'R']) {
    const name = `${bone}.${side}`;
    if (d.rig.byName[name] !== undefined && !d.hurt.some((h) => h.bone === name)) d.hurt.push({ bone: name, radius: [r0, r1] });
  }
  return d.hurt;
}

// The capsules a blow can land on, in the world: { bone, a, b, ra, rb }. Call after poseDragon.
export function dragonHurtboxes(d, state) {
  const s = state.scale ?? 1;
  return hurtboxesOf(d).map((box) => {
    const i = d.rig.byName[box.bone];
    const a = [d.solved.heads[i * 3], d.solved.heads[i * 3 + 1], d.solved.heads[i * 3 + 2]];
    return { bone: box.bone, a: place(state, a), b: place(state, boneReach(d.rig, d.solved, i)), ra: box.radius[0] * s, rb: box.radius[1] * s };
  });
}

// The breath's measures at scale 1: how far the fire reaches (metres), its radius at the mouth
// and how much wider it grows a metre out, how long a puff of it lives (seconds), and how long
// the last of it hangs in the air once the breath has stopped.
export const BREATH = { reach: 96, mouth: 0.9, spread: 0.105, life: 1.25, linger: 1.6 };

const reached = (seconds) => 1 - (1 - clamp(seconds / BREATH.life)) ** 2.4;

// The fire at this moment, or null when there is none. Call after poseDragon for the same state.
//   state.breath       0..1, how hard it breathes. Left out: the clip's own `breath` curve (the
//                      fire clip breathes between its `active` and `recover` events).
//   state.breathSince  seconds since this breath began, and
//   state.breathEnded  seconds since it stopped (below zero while it still breathes). Left out,
//                      the clip's events give them; with neither, it has breathed a long while.
// Returns { pos, dir, power, since, ended, reach, front, cone: { a, b, ra, rb } }. The fire's
// front runs out from the mouth as a breath begins and its tail leaves the mouth as it ends: the
// cone (a capsule whose radius grows from ra at a to rb at b, in the world) is what burns now.
export function dragonBreath(d, state) {
  const clip = d.rig.clips[state.clip], scale = state.scale ?? 1;
  const timed = clip?.curves.breath && clip.events.active !== undefined && state.breath === undefined;
  const power = clamp(state.breath ?? d.curves.breath ?? 0);
  const since = state.breathSince ?? (timed ? state.time - clip.events.active : power > 0 ? 60 : 0);
  const ended = state.breathEnded ?? (timed && state.time > clip.events.recover ? state.time - clip.events.recover : power > 0 ? -1 : 60);
  if (since <= 0 || ended > BREATH.linger || (ended < 0 && power <= 0)) return null;
  const { pos, dir } = dragonMouth(d, state);
  const reach = BREATH.reach * scale;
  const front = reach * reached(since), tail = ended > 0 ? reach * reached(ended) : 0;
  return {
    pos, dir, power, since, ended, reach, front,
    cone: {
      a: V.add(pos, V.scale(dir, tail)), b: V.add(pos, V.scale(dir, front)),
      ra: BREATH.mouth * scale + BREATH.spread * tail, rb: BREATH.mouth * scale + BREATH.spread * front,
    },
  };
}
