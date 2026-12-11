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
//     aim: [x, y, z],        // optional: a world direction the head turns toward
//     aimWeight: 0..1,       // how much of that turn it makes (default 1)
//     fire: 0..1, hurt: 0..1, scale: 1 }   // for the shader: the furnace lit, a blow's flash
// Clips stay in place: the game moves `pos` and `quat`. Only vertical bob, the body's own
// attitude (rearing to hover, crouching to land) and the death fall's tumble are in the clips.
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
  const weight = state.aim ? clamp(state.aimWeight ?? 1) : 0;
  if (weight <= 0) return solve(rig, pose, solved);
  // Where the head points as the clip leaves it, then the least turn that brings it onto the aim.
  solve(rig, pose, solved);
  const g = solved.turns, h = d.head * 4;
  const now = V.norm(Q.rotate([g[h], g[h + 1], g[h + 2], g[h + 3]], [rig.reach[d.head * 3], rig.reach[d.head * 3 + 1], rig.reach[d.head * 3 + 2]]));
  const want = V.norm(state.quat ? Q.rotate([-state.quat[0], -state.quat[1], -state.quat[2], state.quat[3]], state.aim) : state.aim);
  const axis = V.cross(now, want);
  const sine = V.len(axis);
  const angle = Math.min(Math.atan2(sine, V.dot(now, want)), MAX_TURN) * weight;
  lean.fill(0);
  if (sine > 1e-5 && angle > 1e-4) {
    const n = V.scale(axis, 1 / sine);
    d.neck.forEach((bone, k) => {
      const q = Q.axis(n, angle * SHARE[k]);
      lean.set(q, bone * 4);
    });
  }
  return solve(rig, pose, solved, lean);
}

// Where fire leaves and the way it goes, in the world. Call after poseDragon for the same state.
export function dragonMouth(d, state) {
  const at = [d.solved.heads[d.mouth * 3], d.solved.heads[d.mouth * 3 + 1], d.solved.heads[d.mouth * 3 + 2]];
  const tip = boneReach(d.rig, d.solved, d.mouth);
  return { pos: place(state, at), dir: V.norm(turned(state, V.sub(tip, at))) };
}

// The capsules a blow can land on, in the world: { bone, a, b, ra, rb }. Call after poseDragon.
export function dragonHurtboxes(d, state) {
  const s = state.scale ?? 1;
  return d.rig.hurtboxes.map((box) => {
    const i = d.rig.byName[box.bone];
    const a = [d.solved.heads[i * 3], d.solved.heads[i * 3 + 1], d.solved.heads[i * 3 + 2]];
    return { bone: box.bone, a: place(state, a), b: place(state, boneReach(d.rig, d.solved, i)), ra: box.radius[0] * s, rb: box.radius[1] * s };
  });
}
