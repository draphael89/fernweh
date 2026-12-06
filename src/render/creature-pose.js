// Posing: from a creature record to the joint angles the vertex shader applies.
// Pure JavaScript (no GL), deterministic in its inputs, so it can be tested in Node.
//
// Instance record, 32 floats:
//   0 x  1 z  2 y  3 heading | 4 scale  5 tint  6 coat  7 hash
//   8 pitch  9 roll  10 lift  11 flex                      (torso, body space)
//   12..15 thigh, shin of LF, RF | 16..19 thigh, shin of LH, RH   (quadrupeds; radians)
//   20 neck pitch  21 neck yaw  22 head pitch  23 jaw | 24 tail pitch  25 tail yaw  26 ears  27 breath
//   28 grounded  29 antlers  30 wave phase / wing lift  31 wave amplitude / wing fold
// Birds: 12 wing lift, 13 fold, 14 hand bend, 15 tail spread; legs use 16..19 as LF/RF.
import { SPECIES } from '../life/species.js';
import { QUADRUPEDS, BIRDS, hips } from './creature-mesh.js';

export const STRIDE = 32;
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);
export const hashId = (id) => fract(Math.sin((id + 1) * 12.9898 + 4.1414) * 43758.5453);

// Footfall timing from locomotion studies (fraction of a stride at which each foot lands),
// duty factor (fraction of the stride a foot is on the ground), swing lift and stance
// sweep (both in leg lengths), and body motion.
//   walk: lateral sequence, LH LF RH RF evenly spaced, three feet down most of the time.
//   trot: diagonal pairs together.  amble (bear): lateral pairs close together, faster.
//   transverse gallop (deer, aurochs): hinds then fores, same lead, gathered suspension.
//   rotary gallop (wolf, bear): lead changes side between hind and fore pairs.
//   bound (hare): forefeet one after the other, then both hinds together ahead of them.
export const GAITS = {
  walk: { off: { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 }, duty: 0.68, lift: 0.12, sweep: 0.62, bob: 0.012, bobFreq: 2, nod: 0.06, flex: 0, rock: 0 },
  amble: { off: { LH: 0, LF: 0.18, RH: 0.5, RF: 0.68 }, duty: 0.5, lift: 0.16, sweep: 0.72, bob: 0.02, bobFreq: 2, nod: 0.08, flex: 0, rock: 0.02, roll: 0.04 },
  trot: { off: { LF: 0, RH: 0.02, RF: 0.5, LH: 0.52 }, duty: 0.42, lift: 0.22, sweep: 0.78, bob: 0.03, bobFreq: 2, nod: 0.03, flex: 0, rock: 0 },
  gallop: { off: { LH: 0, RH: 0.1, LF: 0.38, RF: 0.5 }, duty: 0.3, lift: 0.34, sweep: 1.15, bob: 0.06, bobFreq: 1, nod: 0.12, flex: 0.22, rock: 0.07 },
  rotary: { off: { LH: 0, RH: 0.08, RF: 0.44, LF: 0.54 }, duty: 0.27, lift: 0.36, sweep: 1.2, bob: 0.05, bobFreq: 1, nod: 0.1, flex: 0.38, rock: 0.06 },
  bound: { off: { LF: 0.42, RF: 0.54, LH: 0.0, RH: 0.03 }, duty: 0.24, lift: 0.4, sweep: 1.15, bob: 0.08, bobFreq: 1, nod: 0.1, flex: 0.6, rock: 0.12 },
  hop: { off: { LF: 0.5, RF: 0.56, LH: 0.0, RH: 0.02 }, duty: 0.45, lift: 0.3, sweep: 0.8, bob: 0.05, bobFreq: 1, nod: 0.05, flex: 0.3, rock: 0.08 },
};
const SPECIES_GAITS = {
  hare: ['hop', 'hop', 'bound'],
  deer: ['walk', 'trot', 'gallop'],
  aurochs: ['walk', 'trot', 'gallop'],
  wolf: ['walk', 'trot', 'rotary'],
  bear: ['walk', 'amble', 'rotary'],
};

// Everything a quadruped's skeleton needs, derived once from its plan.
const SKELETONS = {};
export function skeleton(sp) {
  if (SKELETONS[sp]) return SKELETONS[sp];
  const P = QUADRUPEDS[sp];
  const h = hips(P);
  const rings = P.torso;
  const z0 = rings[0][0], z1 = rings[rings.length - 1][0];
  const mid = rings.reduce((a, r) => (r[3] > a[3] ? r : a));
  const sk = {
    P, hipF: h.F, hipH: h.H,
    upperF: P.front.upper, lowerF: P.front.lower, upperH: P.hind.upper, lowerH: P.hind.lower,
    halfLen: (z1 - z0) / 2, cz: (z0 + z1) / 2, cy: mid[1], halfW: Math.max(...rings.map((r) => r[2])), halfH: mid[3],
    neckBase: P.neck.base, joint: P.neck.joint, tailBase: P.tail.base,
    ear: [P.ears.at[0], 0, 0],
    // How far the neck must swing down to bring the mouth to the ground.
    graze: P.graze,
  };
  SKELETONS[sp] = sk;
  return sk;
}

// The small results below are written into these and handed back: each is read at once by its
// caller and may be written over by the next call.
const YZ = [0, 0], POINT = [0, 0, 0, 0], ANGLES = [0, 0], FOOT = [0, 0], MIX = [0, 0, 0];
const KEYS = ['LF', 'RF', 'LH', 'RH'];
const LEG_LEN = { F: 0, H: 0 };
const BIRD_LEGS = [0, 0, 0, 0];     // a bird's two legs, thigh and shin of each
// Where each foot is to go, (up, forward) from its place at rest; one creature's at a time.
const FEET = { LF: [0, 0], RF: [0, 0], LH: [0, 0], RH: [0, 0] };
const step = (foot, y, z) => { foot[0] = y; foot[1] = z; };
const front = (y, z) => { step(FEET.LF, y, z); step(FEET.RF, y, z); };
const hind = (y, z) => { step(FEET.LH, y, z); step(FEET.RH, y, z); };
// A twitch now and then, each creature at its own moments.
const flick = (tt, id, rate, salt) => {
  const x = fract(tt * rate + hashId(id * 7 + salt));
  return x < 0.12 ? Math.sin((x / 0.12) * Math.PI * 2) : 0;
};

// The torso transform, mirrored exactly in the vertex shader (see torsoT in creature-shaders.js).
function rotYZ(y, z, a) {
  const c = Math.cos(a), s = Math.sin(a);
  YZ[0] = c * y + s * z;
  YZ[1] = -s * y + c * z;
  return YZ;
}
export function torsoPoint(sk, p, pitch, flex, lift) {
  const zN = clamp((p[2] - sk.cz) / sk.halfLen, -1, 1);
  const a = flex * 0.5 * zN;
  rotYZ(p[1] - sk.cy, p[2] - sk.cz, a);
  rotYZ(YZ[0], YZ[1], pitch);
  POINT[0] = p[0];
  POINT[1] = YZ[0] + sk.cy + lift;
  POINT[2] = YZ[1] + sk.cz;
  POINT[3] = pitch + a;
  return POINT;
}

// Two-bone IK in the leg's plane. d: foot minus hip (y, z) in torso space. bend +1 knee forward.
function ik(dy, dz, l1, l2, bend) {
  const dist = clamp(Math.hypot(dy, dz), Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995);
  const base = Math.atan2(dz, -dy);            // angle from straight down, + toward forward
  const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const a = Math.acos(cosA);
  const thigh = base + bend * a;
  const ky = -Math.cos(thigh) * l1, kz = Math.sin(thigh) * l1;
  const s = (dist / Math.hypot(dy, dz)) || 1;
  ANGLES[0] = thigh;
  ANGLES[1] = Math.atan2(dz * s - kz, -(dy * s - ky));
  return ANGLES;
}

function footTarget(gait, key, gp, legLen, avgLen) {
  const g = GAITS[gait];
  const phi = fract(gp - g.off[key]);
  const sweep = g.sweep * avgLen;      // the same ground speed under every foot
  if (phi < g.duty) {
    FOOT[0] = 0;
    FOOT[1] = sweep * (0.5 - phi / g.duty);
    return FOOT;
  }
  const s = (phi - g.duty) / (1 - g.duty);
  const e = s * s * (3 - 2 * s);
  FOOT[0] = g.lift * legLen * Math.sin(Math.PI * s) ** 1.2;
  FOOT[1] = sweep * (-0.5 + e);
  return FOOT;
}

// Gait cycles per simulation cycle: chosen so stance sweep (duty x stride) is the sweep above.
export function gaitK(sp, gait) {
  const S = SPECIES[sp], g = GAITS[gait], sk = skeleton(sp);
  const legLen = (sk.upperF + sk.lowerF + sk.upperH + sk.lowerH) / 2;
  const cycle = (g.sweep * legLen) / g.duty;   // metres of travel per gait cycle at size 1
  return (1.4 * S.length) / cycle;
}

// Weights of the species' three gaits at a speed.
function gaitMix(sp, v) {
  const S = SPECIES[sp];
  const t1 = (S.walk + S.trot) / 2, t2 = (S.trot + S.run) / 2;
  const a = sstep(t1 * 0.85, t1 * 1.15, v), b = sstep(t2 * 0.85, t2 * 1.15, v);
  MIX[0] = 1 - a;
  MIX[1] = a * (1 - b);
  MIX[2] = b;
  return MIX;
}

// Per-creature memory: integrated gait phase, smoothed speed, turning for banking.
export class PoseState {
  constructor() { this.map = new Map(); this.frame = 0; }
  get(c, time) {
    let s = this.map.get(c.id);
    if (!s || s.sp !== c.sp) {
      s = { sp: c.sp, gp: 0, last: c.phase, v: c.speed, heading: c.heading, turn: 0, time, init: true };
      this.map.set(c.id, s);
    }
    s.seen = this.frame;
    return s;
  }
  sweep() {
    if (++this.frame % 120) return;
    for (const [k, s] of this.map) if (this.frame - s.seen > 240) this.map.delete(k);
  }
}

// ---------------------------------------------------------------------------------------

const ANIM = { idle: 0, graze: 1, move: 2, stalk: 3, attack: 4, eat: 5, rest: 6, dead: 7, alert: 8, rear: 9 };

function poseQuadruped(c, st, dt, time, out, o) {
  const sp = c.sp, sk = skeleton(sp), S = SPECIES[sp];
  const h = hashId(c.look ?? c.id);
  const t = c.t || 0;
  const anim = ANIM[c.anim] ?? 0;
  const moving = c.speed > S.walk * 0.12 && anim !== ANIM.rest && anim !== ANIM.dead && anim !== ANIM.eat && anim !== ANIM.graze;
  // Integrate gait phase so changing gait never makes the feet jump.
  st.v = st.init ? c.speed : lerp(st.v, c.speed, 1 - Math.exp(-6 * dt));
  const mix = gaitMix(sp, st.v);
  const names = SPECIES_GAITS[sp];
  let k = 0;
  for (let i = 0; i < names.length; i++) k = k + gaitK(sp, names[i]) * mix[i];
  let d = c.phase - st.last;
  d -= Math.round(d);
  st.last = c.phase;
  if (st.init) st.gp = c.phase * k;
  else st.gp += d * k;
  st.init = false;
  const gp = st.gp;
  const walkAmt = moving ? clamp(c.speed / (S.walk * 0.5)) : 0;

  let pitch = 0, flex = 0, lift = 0, roll = 0;
  let neckP = 0, neckY = 0, headP = 0, jaw = 0, tailP = 0, tailY = 0, ear = 0, breath = 0;
  const legLen = LEG_LEN, feet = FEET;
  legLen.F = sk.upperF + sk.lowerF;
  legLen.H = sk.upperH + sk.lowerH;
  for (let leg = 0; leg < 4; leg++) {
    const key = KEYS[leg], L = legLen[key[1]];
    let y = 0, z = 0;
    if (walkAmt > 0) {
      for (let i = 0; i < 3; i++) {
        if (mix[i] < 1e-3) continue;
        const f = footTarget(names[i], key, gp, L, (legLen.F + legLen.H) / 2);
        y += f[0] * mix[i];
        z += f[1] * mix[i];
      }
      y *= walkAmt;
      z *= walkAmt;
    }
    step(feet[key], y, z);
  }
  // Body motion of the gait.
  if (walkAmt > 0) {
    for (let i = 0; i < 3; i++) {
      const g = GAITS[names[i]], w = mix[i] * walkAmt;
      if (w < 1e-3) continue;
      const L = legLen.F;
      // Fast gaits sweep the feet far fore and aft: the body comes down so they still reach.
      const half = g.sweep * (legLen.F + legLen.H) / 4;
      lift += w * Math.min(0, Math.sqrt(Math.max((0.97 * L) ** 2 - half * half, 0.01)) - L);
      lift += w * g.bob * L * (g.bobFreq === 2 ? -Math.cos(TAU * 2 * gp) : Math.sin(TAU * (gp - 0.62)));
      flex += w * g.flex * Math.sin(TAU * (gp - 0.15));
      pitch += w * g.rock * Math.sin(TAU * (gp - 0.4));
      neckP += w * g.nod * Math.sin(TAU * (g.bobFreq * gp + 0.2));
      roll += w * (g.roll || 0) * Math.sin(TAU * gp);
    }
    tailP += walkAmt * mix[2] * 0.5;
  }

  // Life when standing still: breathing, a shift of weight, ears and tail.
  const tt = time + h * 50;
  breath = anim === ANIM.dead ? 0 : Math.sin(tt * (sp === 'hare' ? 6 : 1.6 + h * 0.4) * (anim === ANIM.rest ? 0.7 : 1));
  if (anim !== ANIM.dead) {
    tailY += 0.35 * flick(tt, c.look ?? c.id, 0.23, 1) + (sp === 'aurochs' ? 0.5 * Math.sin(tt * 1.3) * (anim === ANIM.graze ? 1 : 0.3) : 0);
    ear += 0.4 * flick(tt, c.look ?? c.id, 0.31, 2);
    if (!moving) {
      lift += 0.004 * Math.sin(tt * 0.37) * legLen.F;
      roll += 0.015 * Math.sin(tt * 0.29);
      neckY += 0.25 * Math.sin(tt * 0.21) * Math.sin(tt * 0.13 + 1);
    }
  }

  switch (anim) {
    case ANIM.graze: {
      // Head to the ground; a slow step now and then.
      neckP = -sk.graze;
      headP = -0.25 + 0.05 * Math.sin(tt * 3);
      jaw = 0.08 * Math.max(Math.sin(tt * 5), 0);
      ear -= 0.2;
      step(feet.LF, 0, 0.08 * legLen.F);
      break;
    }
    case ANIM.alert: {
      neckP = 0.35 + 0.03 * Math.sin(tt * 0.8);
      headP = 0.15;
      ear += 0.6;
      neckY = 0.35 * Math.sin(tt * 0.6) * Math.sin(tt * 0.23);
      tailP += sp === 'deer' ? 1.3 : sp === 'wolf' ? 0.6 : 0.2;
      breath *= 1.6;
      break;
    }
    case ANIM.stalk: {
      lift -= 0.22 * legLen.F;
      neckP = -0.45;
      headP = 0.35;
      ear += 0.5;
      tailP -= 0.3;
      break;
    }
    case ANIM.attack: {
      const predator = sp === 'wolf' || sp === 'bear';
      if (predator) {
        const bite = Math.sin(t * 9);
        jaw = 0.35 + 0.35 * bite;
        neckP = -0.15 + (moving ? 0 : 0.1 * bite);
        headP = 0.25;
        ear -= 0.7;
        if (!moving) {
          // Lunge and snap: weight thrown forward over the forelegs.
          const lunge = Math.max(Math.sin(t * 3), 0);
          pitch -= 0.12 * lunge;
          lift -= 0.08 * legLen.F * (1 - lunge);
          front(0, 0.3 * legLen.F * lunge);
          hind(0, -0.2 * legLen.H);
        }
      } else {
        // Horns and antlers down, charging or butting.
        neckP = -0.55 - (moving ? 0 : 0.25 * Math.max(Math.sin(t * 2.5), 0));
        headP = -0.3;
        tailP += 0.6;
        if (!moving) { front(0, -0.12 * legLen.F); hind(0, -0.15 * legLen.H); lift -= 0.06 * legLen.F; }
      }
      break;
    }
    case ANIM.eat: {
      // Tearing at a carcass: head low, jerking back and aside.
      neckP = -sk.graze * 0.9;
      const tear = Math.max(Math.sin(t * 3.2), 0) ** 3;
      headP = -0.2 + 0.4 * tear;
      neckY = 0.35 * tear * Math.sin(t * 1.1);
      jaw = 0.25 + 0.2 * Math.sin(t * 6.4);
      pitch -= 0.06 * tear;
      hind(0, -0.15 * legLen.H * tear);
      lift -= 0.08 * legLen.F;
      break;
    }
    case ANIM.rest: {
      // Lying with legs folded under; predators lay the chin down.
      lift = -(sk.cy - sk.halfH * 0.95);
      front(-0.0, 0.25 * legLen.F);
      hind(0, -0.05 * legLen.H);
      if (sp === 'wolf' || sp === 'bear') { neckP = -0.55; headP = 0.45; } else { neckP = -0.15; headP = 0.1; }
      if (sp === 'hare') { front(0, 0.35 * legLen.F); }
      ear -= 0.3;
      break;
    }
    case ANIM.dead: {
      // On its side, still: legs stiff, head thrown back.
      roll = h < 0.5 ? Math.PI / 2 : -Math.PI / 2;
      lift = -(sk.cy - sk.halfW * 0.92);
      neckP = -0.1;
      headP = 0.35;
      jaw = 0.15;
      tailY = 0;
      ear = -0.5;
      break;
    }
    case ANIM.rear: {
      // The bear stands; others rear and strike.
      const up = sp === 'bear' ? 1.15 : sp === 'aurochs' ? 0.3 : sp === 'hare' ? 0.7 : 0.75;
      const sway = Math.sin(t * 1.4) * 0.05;
      pitch = up + sway;
      const hz = sk.hipH[2] - sk.cz;
      // Keep the hind hips over the hind feet as the body tips up about them.
      rotYZ(sk.hipH[1] - sk.cy, hz, pitch);
      const hy2 = YZ[0], hz2 = YZ[1];
      lift = (sk.hipH[1] - sk.cy) - hy2 - 0.05 * legLen.H;
      const shiftZ = hz2 - hz;
      hind(0, shiftZ);
      neckP = -up * 0.75 + 0.15;
      headP = -0.1;
      jaw = sp === 'bear' ? 0.3 + 0.25 * Math.sin(t * 2) : 0.1;
      ear -= 0.4;
      step(feet.LF, legLen.F * 0.5 + 0.1 * Math.sin(t * 3), legLen.F * 0.2);
      step(feet.RF, legLen.F * 0.55 + 0.1 * Math.sin(t * 3 + 2), legLen.F * 0.25);
      break;
    }
    default: break;
  }

  // Legs by IK, in torso space.
  for (let leg = 0; leg < 4; leg++) {
    const key = KEYS[leg], idx = 12 + leg * 2;
    const fr = key[1] === 'F';
    const hip = fr ? sk.hipF : sk.hipH;
    const l1 = fr ? sk.upperF : sk.upperH, l2 = fr ? sk.lowerF : sk.lowerH;
    if (anim === ANIM.dead) {
      const kick = fr ? 0.5 : -0.35;
      out[o + idx] = kick + (key[0] === 'L' ? 0.12 : -0.08);
      out[o + idx + 1] = kick * 0.6;
      continue;
    }
    const ht = torsoPoint(sk, hip, pitch, flex, lift);
    const f = feet[key];
    const fz = hip[2] + f[1] + (fr ? 0.03 : 0) * legLen.F;
    let dy = f[0] - ht[1], dz = fz - ht[2];
    rotYZ(dy, dz, -ht[3]);
    dy = YZ[0];
    dz = YZ[1];
    let bend = fr ? 1 : -1;
    
    ik(dy, dz, l1, l2, bend);
    out[o + idx] = ANGLES[0];
    out[o + idx + 1] = ANGLES[1];
  }
  out[o + 8] = pitch; out[o + 9] = roll; out[o + 10] = lift; out[o + 11] = flex;
  out[o + 20] = neckP; out[o + 21] = neckY; out[o + 22] = headP; out[o + 23] = jaw;
  out[o + 24] = tailP; out[o + 25] = tailY; out[o + 26] = ear; out[o + 27] = breath;
  out[o + 28] = c.grounded === false ? 0 : 1;
  out[o + 29] = sp === 'deer' && c.size >= 0.95 && c.tint > 0.5 ? 1 : 0;
  out[o + 30] = 0; out[o + 31] = 0;
}

function poseBird(c, st, dt, time, out, o) {
  const sp = c.sp, S = SPECIES[sp], P = BIRDS[sp];
  const h = hashId(c.look ?? c.id);
  const t = c.t || 0, tt = time + h * 40;
  const anim = ANIM[c.anim] ?? 0;
  // Banking from the rate of turn.
  let dh = c.heading - st.heading;
  dh -= Math.round(dh / TAU) * TAU;
  st.heading = c.heading;
  const turnRate = dt > 0 ? dh / dt : 0;
  st.turn = st.init ? 0 : lerp(st.turn, turnRate, 1 - Math.exp(-4 * dt));
  st.init = false;
  const wade = S.realm === 'wade';
  const perched = wade ? !(c.speed > S.run * 0.6 || (c.anim === 'move' && c.speed > S.trot * 1.6)) : (anim === ANIM.eat || anim === ANIM.rest || anim === ANIM.dead);
  let pitch = c.pitch || 0, roll = 0, lift = 0;
  let wingLift = 0, fold = 1, hand = 0, tailSpread = 0;
  let neckP = 0, neckY = 0, headP = 0, jaw = 0;
  const legs = BIRD_LEGS;
  legs[0] = legs[1] = legs[2] = legs[3] = 0;
  const by = P.standY;
  if (!perched) {
    // In the air: flap with the stroke phase, glide and soar between bouts.
    const flapRate = sp === 'raven' ? 4.2 : sp === 'flamingo' ? 3.2 : 2.6;
    const glide = anim === ANIM.idle ? 0.75 + 0.25 * Math.sin(tt * 0.3) : anim === ANIM.attack ? 0 : clamp(1.3 - c.speed / S.trot);
    const bout = sstep(0.55, 0.75, Math.sin(tt * 0.7 + h * 6));
    const flapping = clamp(1 - glide + bout * 0.5);
    const ph = tt * flapRate;
    wingLift = flapping * 0.85 * Math.sin(TAU * ph) + (1 - flapping) * 0.12;
    hand = flapping * 0.5 * Math.sin(TAU * ph - 1.2) + 0.08;
    fold = flapping * 0.25 * Math.max(-Math.sin(TAU * ph), 0);
    tailSpread = 0.4 + glide * 0.5;
    roll = clamp(st.turn * 0.6, -1.1, 1.1) + 0.06 * Math.sin(tt * 0.5);
    lift = -flapping * 0.05 * Math.sin(TAU * ph);
    legs[0] = legs[2] = -1.35;   // tucked back
    legs[1] = legs[3] = 0.4;
    neckP = sp === 'flamingo' ? -0.9 : -0.2;
    headP = sp === 'flamingo' ? 0.75 : 0.1;
    if (anim === ANIM.attack) {
      // The stoop: wings half closed, feet thrown forward at the last.
      fold = sp === 'eagle' ? 0.7 : 0.45;
      wingLift = 0.25;
      pitch -= 0.6;
      legs[0] = legs[2] = 0.7 + 0.3 * Math.sin(t * 4);
      legs[1] = legs[3] = -0.2;
      tailSpread = 0.8;
    }
  } else {
    // On the ground (or in the shallows): wings folded, legs under.
    fold = 1;
    wingLift = 0.02;
    hand = 0;
    tailSpread = 0.1;
    neckY = 0.4 * Math.sin(tt * 0.33) * Math.sin(tt * 0.17);
    if (wade) {
      if (c.speed > 0.05 && anim === ANIM.move) {
        // High-stepping walk: one foot on the ground, the other lifted and swung.
        const gp = st.gp + (st.last !== undefined ? (() => { let d = c.phase - st.last; d -= Math.round(d); return d * 1.8; })() : 0);
        st.gp = gp;
        st.last = c.phase;
        for (let i = 0; i < 4; i += 2) {
          const phi = fract(gp - i * 0.25);
          const swing = phi > 0.55 ? Math.sin(((phi - 0.55) / 0.45) * Math.PI) : 0;
          const z = phi <= 0.55 ? 0.2 * (0.5 - phi / 0.55) : 0.2 * (-0.5 + sstep(0.55, 1, phi));
          legs[i] = Math.atan2(z, by) + swing * 0.5;
          legs[i + 1] = -swing * 1.6;
        }
        neckP = 0.05 * Math.sin(TAU * 2 * gp);
      } else if (anim === ANIM.eat) {
        // Filter feeding: head upside down in the water, sweeping side to side.
        neckP = -2.2;
        headP = -0.9;
        neckY = 0.35 * Math.sin(tt * 1.4);
        pitch -= 0.15;
      } else if (anim === ANIM.rest) {
        // On one leg, the head laid along the back.
        legs[2] = 0.35; legs[3] = -2.2;
        neckP = 0.9;
        headP = -2.6;
        neckY = 2.4;
      } else if (anim === ANIM.dead) {
        roll = Math.PI / 2 * (h < 0.5 ? 1 : -1);
        lift = -by + 0.12;
        legs[0] = 0.4; legs[1] = 0.2; legs[2] = 0.7; legs[3] = 0.3;
        neckP = -1.2; headP = 0.8;
      } else if (anim === ANIM.attack) {
        // A display: wings open, the neck stretched up, the head flagging.
        fold = 0.35; wingLift = 0.35 + 0.15 * Math.sin(t * 6); hand = 0.2;
        neckP = 0.5; headP = -0.3 + 0.4 * Math.sin(t * 5);
      } else {
        neckP = 0.03 * Math.sin(tt * 0.9);
        headP = 0.05 * Math.sin(tt * 1.7);
      }
    } else {
      lift = 0;
      if (anim === ANIM.eat) {
        // Mantling over prey and tearing.
        const tear = Math.max(Math.sin(t * 3), 0) ** 3;
        neckP = -0.7 + 0.3 * tear; headP = -0.6 + 0.6 * tear;
        fold = 0.5 + 0.2 * Math.sin(t * 0.7); wingLift = 0.15; pitch -= 0.25;
        legs[0] = legs[2] = 0.2; legs[1] = legs[3] = -0.4;
      } else if (anim === ANIM.rest) {
        lift = -by * 0.45; neckP = -0.25; headP = 0.1;
        legs[0] = legs[2] = 0.9; legs[1] = legs[3] = -1.9;
      } else if (anim === ANIM.dead) {
        roll = Math.PI / 2 * (h < 0.5 ? 1 : -1);
        lift = -by + P.body * 0.6;
        fold = 0.4; wingLift = -0.3;
        legs[0] = legs[2] = 0.6; legs[1] = legs[3] = -0.9;
        neckP = -0.6; headP = 0.5;
      }
    }
  }
  out[o + 8] = pitch; out[o + 9] = roll; out[o + 10] = lift; out[o + 11] = 0;
  out[o + 12] = wingLift; out[o + 13] = fold; out[o + 14] = hand; out[o + 15] = tailSpread;
  out[o + 16] = legs[0]; out[o + 17] = legs[1]; out[o + 18] = legs[2]; out[o + 19] = legs[3];
  out[o + 20] = neckP; out[o + 21] = neckY; out[o + 22] = headP; out[o + 23] = jaw;
  out[o + 24] = 0; out[o + 25] = 0; out[o + 26] = 0; out[o + 27] = 0;
  out[o + 28] = (c.grounded ?? wade) || (!wade && perched) ? 1 : 0;
  out[o + 29] = 0; out[o + 30] = 0; out[o + 31] = 0;
}

function poseSwimmer(c, st, dt, time, out, o) {
  const sp = c.sp, S = SPECIES[sp];
  const t = c.t || 0;
  const anim = ANIM[c.anim] ?? 0;
  let d = c.phase - st.last;
  d -= Math.round(d);
  st.last = c.phase;
  const k = sp === 'serpent' ? 5 : 1.6;
  const idleRate = sp === 'serpent' ? 0.1 : sp === 'fish' ? 1.2 : 0.5;
  if (st.init) st.gp = c.phase * k;
  else st.gp += d * k + (anim === ANIM.dead ? 0 : dt * idleRate * (c.speed < S.walk * 0.5 ? 1 : 0));
  st.init = false;
  let amp = anim === ANIM.dead ? 0 : clamp(0.35 + c.speed / S.run, 0, 1.2);
  let pitch = c.pitch || 0, roll = 0, raise = 0, jaw = 0, lift = 0;
  if (anim === ANIM.dead) { roll = Math.PI * (sp === 'fish' ? 1 : 0.5); }
  if (anim === ANIM.attack) { amp *= 1.4; jaw = 0.5 + 0.5 * Math.sin(t * 5); }
  if (anim === ANIM.eat) jaw = 0.3 + 0.3 * Math.sin(t * 4);
  if (sp === 'serpent') {
    // The head rises from the sea to look; it strikes with jaws wide.
    raise = anim === ANIM.idle || anim === ANIM.alert ? 1 : anim === ANIM.attack ? 0.7 + 0.3 * Math.sin(t * 1.5) : anim === ANIM.eat ? 0.4 : anim === ANIM.rest ? 0 : 0.15;
    if (anim === ANIM.attack) jaw = 0.6 + 0.4 * Math.max(Math.sin(t * 2.2), 0);
    if (anim === ANIM.rest) amp = 0.2;
    if (anim === ANIM.dead) { amp = 0; roll = Math.PI * 0.8; }
  }
  if (sp === 'dolphin' && anim === ANIM.move) {
    pitch += 0.055 * amp * Math.sin(st.gp * Math.PI * 2);
    st.turn = lerp(st.turn, -(c.bank || 0), 1 - Math.exp(-4 * dt));
    roll = st.turn;
  }
  out[o + 8] = pitch; out[o + 9] = roll; out[o + 10] = lift; out[o + 11] = 0;
  for (let i = 12; i < 28; i++) out[o + i] = 0;
  out[o + 12] = raise;
  out[o + 23] = jaw;
  out[o + 28] = 0; out[o + 29] = 0; out[o + 30] = st.gp; out[o + 31] = amp;
}

export function poseCreature(c, st, dt, time, out, o) {
  out[o] = c.x; out[o + 1] = c.z; out[o + 2] = c.y ?? 0; out[o + 3] = c.heading;
  out[o + 4] = c.size ?? 1; out[o + 5] = c.tint ?? 0.5; out[o + 6] = c.coat ?? 0; out[o + 7] = hashId(c.look ?? c.id);
  if (QUADRUPEDS[c.sp]) poseQuadruped(c, st, dt, time, out, o);
  else if (BIRDS[c.sp]) poseBird(c, st, dt, time, out, o);
  else poseSwimmer(c, st, dt, time, out, o);
}
