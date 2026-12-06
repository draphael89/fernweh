// What one traveller tells another, fifteen times a second, packed small: where its body is and
// how it is posed, some of the animals its game is keeping, and now and then a few words (the
// sky, a bolt, a cry, which land it holds).
//
//   0 u8  kind (1)            1 u8  seat, written by the relay
//   2 u32 time, ms of the sender's own simulation
//   6 u8  form                7 u8  flags
//   8 f32 × 16  the pose, by form (POSE below)
//  72 [u16 count, count × 29 bytes]  animals, if flagged
//   … [u16 length, UTF-8 JSON]       words, if flagged
import { SPECIES_NAMES } from '../life/species.js';
import { TAU } from '../core/math.js';

export const FORMS = ['bird', 'human', 'dolphin'];
const ANIMS = ['idle', 'graze', 'move', 'stalk', 'attack', 'eat', 'rest', 'dead', 'alert', 'rear', 'threat', 'sing', 'jump', 'fall', 'swim', 'creep', 'stand', 'walk'];
const GAITS = ['stand', 'walk', 'trot', 'canter', 'gallop'];

// Phases grow without end where they are made. They are sent within these spans, and the
// difference between two tellings is taken the short way round.
export const TURNS = 40 * TAU;      // radians: wingbeats and fluke strokes
export const STRIDES = 64;          // strides of a horse
const PACES = 256;                  // strides of an animal

const PRESENT = 1, CROUCH = 2, SWIMMING = 4, ANIMALS = 8, ROSTER = 16, WORDS = 32;
const HEAD = 8, SLOTS = 16, ANIMAL = 29;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const mod = (v, n) => ((v % n) + n) % n;
const text = new TextEncoder(), untext = new TextDecoder();

// Which pose numbers are what, by form. Angles are blended the short way; phases are unwrapped
// as they arrive (coop.js).
export const POSE = {
  bird: { names: ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'flapPhase', 'flapAmp', 'tuck', 'sprint', 'speed', 'agl', 'trim'], angles: [3, 5], phase: [6, TURNS] },
  human: { names: ['x', 'y', 'z', 'heading', 'speed', 'phase', 'lean', 'turn', 'vy', 'slope', 'skid', 't', 'appear', 'gait', 'anim'], angles: [3], phase: [5, STRIDES], held: [13, 14] },
  dolphin: { names: ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'bank', 'speed', 'swimPhase', 'effort', 'turn'], angles: [3, 5], phase: [8, TURNS] },
};

// The traveller's body as numbers for the wire.
export function poseSlots(form, p, out = new Float32Array(SLOTS)) {
  out.fill(0);
  if (form === 'human') {
    out.set([p.x, p.y, p.z, p.heading, p.speed, mod(p.phase, STRIDES), p.lean, p.turn, p.vy, p.slope, Number(p.skid) || 0, p.t, p.appear ?? 1,
      Math.max(0, GAITS.indexOf(p.gait)), Math.max(0, ANIMS.indexOf(p.anim))]);
  } else if (form === 'dolphin') {
    out.set([p.pos[0], p.pos[1], p.pos[2], p.yaw, p.pitch, p.roll, p.bank, p.speed, mod(p.swimPhase, TURNS), p.effort, p.turn]);
  } else {
    out.set([p.pos[0], p.pos[1], p.pos[2], p.yaw, p.pitch, p.roll, mod(p.flapPhase, TURNS), p.flapAmp, p.tuck, p.sprint || 0, p.speed, p.agl, p.trim]);
  }
  return out;
}

export const gaitName = (i) => GAITS[Math.round(i)] || 'stand';
export const animName = (i) => ANIMS[Math.round(i)] || 'idle';

export function pack({ time, form, present, crouch, swimming, slots, animals = null, roster = false, words = null }) {
  const said = words ? text.encode(JSON.stringify(words)) : null;
  const n = animals ? Math.min(animals.length, 2000) : 0;
  const size = HEAD + SLOTS * 4 + (animals ? 2 + n * ANIMAL : 0) + (said ? 2 + said.length : 0);
  const buffer = new ArrayBuffer(size), v = new DataView(buffer);
  v.setUint8(0, 1);
  v.setUint32(2, time >>> 0, true);
  v.setUint8(6, Math.max(0, FORMS.indexOf(form)));
  v.setUint8(7, (present ? PRESENT : 0) | (crouch ? CROUCH : 0) | (swimming ? SWIMMING : 0) | (animals ? ANIMALS : 0) | (roster ? ROSTER : 0) | (said ? WORDS : 0));
  let o = HEAD;
  for (let i = 0; i < SLOTS; i++, o += 4) v.setFloat32(o, slots[i], true);
  if (animals) {
    v.setUint16(o, n, true); o += 2;
    for (let i = 0; i < n; i++, o += ANIMAL) {
      const c = animals[i];
      v.setUint32(o, c.id >>> 0, true);
      v.setFloat32(o + 4, c.x, true);
      v.setFloat32(o + 8, c.z, true);
      v.setInt16(o + 12, clampInt(c.y * 10, 32767), true);
      v.setInt16(o + 14, Math.round(wrap(c.heading) * 10000), true);
      v.setInt8(o + 16, clampInt((c.pitch || 0) * 80, 127));
      v.setInt8(o + 17, clampInt((c.bank || 0) * 200, 127));
      v.setUint16(o + 18, Math.min(65535, Math.round(Math.abs(c.speed) * 100)), true);
      v.setUint16(o + 20, Math.round(mod(c.phase, PACES) * 256) & 65535, true);
      v.setUint16(o + 22, Math.min(65535, Math.round((c.t || 0) * 50)), true);
      v.setUint8(o + 24, Math.max(0, SPECIES_NAMES.indexOf(c.sp)));
      v.setUint8(o + 25, Math.max(0, ANIMS.indexOf(c.anim)));
      v.setUint8(o + 26, Math.min(255, Math.round((c.size ?? 1) * 100)));
      v.setUint8(o + 27, Math.min(255, Math.round((c.tint ?? 0.5) * 255)));
      v.setUint8(o + 28, ((c.coat || 0) & 127) | (c.grounded ? 128 : 0));
    }
  }
  if (said) {
    v.setUint16(o, said.length, true); o += 2;
    new Uint8Array(buffer, o, said.length).set(said);
  }
  return buffer;
}

const clampInt = (x, m) => Math.max(-m, Math.min(m, Math.round(x)));

// Null for anything that is not a whole frame: the relay is open to whoever has the link.
export function unpack(buffer) {
  try {
    const v = new DataView(buffer);
    if (v.byteLength < HEAD + SLOTS * 4 || v.getUint8(0) !== 1) return null;
    const flags = v.getUint8(7);
    const out = {
      seat: v.getUint8(1), time: v.getUint32(2, true), form: FORMS[v.getUint8(6)] || 'bird',
      present: !!(flags & PRESENT), crouch: !!(flags & CROUCH), swimming: !!(flags & SWIMMING),
      slots: new Float32Array(SLOTS), animals: null, roster: !!(flags & ROSTER), words: null,
    };
    let o = HEAD;
    for (let i = 0; i < SLOTS; i++, o += 4) {
      const x = v.getFloat32(o, true);
      if (!Number.isFinite(x)) return null;
      out.slots[i] = x;
    }
    if (flags & ANIMALS) {
      const n = v.getUint16(o, true); o += 2;
      out.animals = new Array(n);
      for (let i = 0; i < n; i++, o += ANIMAL) {
        const last = v.getUint8(o + 28);
        const c = {
          id: v.getUint32(o, true), x: v.getFloat32(o + 4, true), z: v.getFloat32(o + 8, true), y: v.getInt16(o + 12, true) / 10,
          heading: v.getInt16(o + 14, true) / 10000, pitch: v.getInt8(o + 16) / 80, bank: v.getInt8(o + 17) / 200,
          speed: v.getUint16(o + 18, true) / 100, phase: v.getUint16(o + 20, true) / 256, t: v.getUint16(o + 22, true) / 50,
          sp: SPECIES_NAMES[v.getUint8(o + 24)] || 'hare', anim: ANIMS[v.getUint8(o + 25)] || 'idle',
          size: v.getUint8(o + 26) / 100, tint: v.getUint8(o + 27) / 255, coat: last & 127, grounded: !!(last & 128),
        };
        if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) return null;
        out.animals[i] = c;
      }
    }
    if (flags & WORDS) {
      const n = v.getUint16(o, true); o += 2;
      out.words = JSON.parse(untext.decode(new Uint8Array(buffer, o, n)));
    }
    return out;
  } catch {
    return null;
  }
}

// The short way from one phase to the next, in the span it was sent within.
export const phaseStep = (a, b, span) => { const d = mod(b - a, span); return d > span / 2 ? d - span : d; };
export const PACE_SPAN = PACES;
