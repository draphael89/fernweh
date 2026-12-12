// Track 3's numbers (docs/unbound/controls.md): how each body answers the hands in Unbound.
//
// BIRD, HORSE and WIZARD are handed to the game's own bodies as `cmd.agile` (src/sim/flight.js,
// src/sim/mount.js, src/sim/wanderer.js): with it they are the quicker bodies of this mode, and
// without it, as everywhere outside Unbound, they are the calm game's to the last digit.
// Seconds, metres, metres a second and radians throughout.

// How long a press waits for a body that cannot answer yet (mid-roll, staggered, still cooling).
export const BUFFER = 0.18;

// How long nothing can touch you from the start of each dodge.
export const SAFE = { bird: 0.42, horse: 0.34, wizard: 0.3, blink: 0.22 };

// What a dodge costs. Wind is one breath for all three bodies: each dodge spends some, a dodge
// that cannot be paid for is not made, and it comes back only after a moment with none spent.
// From full that is three dodges in a row and then about one every two seconds.
export const WIND = {
  full: 1,
  dodge: 0.3, blink: 0.45,      // the bird's roll, the horse's spring and the wizard's roll; and the blink
  after: 0.8,                   // seconds after the last one spent before any comes back
  back: 0.28,                   // and how much a second then
};

export const BIRD = {
  // Banking and coming round. The calm bird banks to 1.18 at 3.1 a second and turns 0.96 of it.
  bank: 1.34, bankRate: 6.6, bankBack: 4.4, turn: 1.5,
  pitch: 1.45,                  // times the calm bird's nose rate
  pitchCap: 7, yawCap: 4.8,     // the most the nose and the heading may change, rad/s (calm: 5 and 3.4)
  // The roll (X, and the game's Q and E): quicker round, and further aside.
  spin: 1.5, sidestep: 30,
  // Beating: the sprint comes in sooner and pulls harder, and a fresh press snaps the wings.
  sprintAfter: 0.14, sprint: 14,
  snap: 12, snapEvery: 0.8,     // m/s a fresh press of the beat is owed, and how often it may be
  // The air brake (Z held): wings thrown open. It sheds speed to a hover's worth, stops the stall
  // from dropping the nose, floats, and comes round nearly twice as fast.
  brakeDrag: 1.15, brakeFloor: 9, brakeFloat: 0.85, brakeTurn: 0.9,
  // The pull-up out of a dive: the dive's speed is banked sooner, and can be spent more often.
  sling: 0.6, slingCd: 0.8,
};

export { HORSE, WIZARD } from '../../sim/agility.js';

// A change of body keeps what the old one was doing.
export const SHIFT = {
  wingLeast: 26,                // the wings never open slower than this
  wingGain: 4,                  // m/s the first beat adds to what was carried
  lift: 0.3,                    // seconds the first beats are the game's own, off the ground (calm: 1.8)
  horseCarry: 60, wizardCarry: 28,   // the most of the old pace the new body takes
  rise: 12,                     // and the most of a climb
};

// The mouse.
export const AIM = {
  turn: 0.0024, tilt: 0.002,    // radians a pixel, across and up, on foot
  hand: 0.6,                    // seconds after the mouse last moved that the view is still the hand's
  follow: 0.9,                  // on foot with no mouse and no foe: seconds before the view follows the run
  // The mouse as an aim on the wing (put off the nose, and the bird comes round to it). These are
  // its numbers; nothing reads them yet (docs/unbound/controls.md, "Not finished").
  wing: 0.0019,                 // radians a pixel
  yawMost: 1.25, pitchMost: 1.1,     // how far off the nose the aim may be put, and how steep
  steer: 2.6, climb: 3.4,       // how hard the bird comes round to it
  let: 0.02,                    // closer than this to the aim, the bird is on it
};

// The view that keeps a foe in the picture, softly. It turns the picture, never the look.
export const SOFT = {
  near: 7, far: 34,             // m: nothing past `far`, all of it by `near`
  most: 0.4,                    // the share of the way the picture turns to the foe at most
  back: 1.6, wide: 0.07,        // how far the eye draws back, and opens, to hold both
  wing: 320,                    // m: the furthest foe the bird's view leans for
  // How far in front of the LOOK a foe must be (the cosine of the angle off it): behind the first
  // it is let go altogether, and from the second on it is kept in full. Never judged against the
  // picture, which the lean itself has turned.
  front: [0.05, 0.4],
  hand: 0.25,                   // the share of the lean left while a hand is turning the view
  keep: 6,                      // seconds something struck, or that struck, is still being fought
  out: 0.7,                     // seconds a foe let go is still named to the eye, so the lean eases off
  facing: 1.2,                  // seconds after a bolt the wizard still faces where it looks
};

// What speed and weight do to the eye. None of it under a calm setting.
export const FEEL = {
  kick: { boost: 0.055, roll: 0.07, dodge: 0.06, blink: 0.11, shift: 0.05, bolt: 0.07, leap: 0.025 },   // radians the view opens
  kickOut: 5.5,                 // and how briskly it closes again, a second
  run: 0.06, glide: 0.1, fall: 0.16,   // the wizard's own pace in the view: a run, a glide, a long fall
  brake: -0.07,                 // the bird's air brake draws the view in
  thud: [8, 34],                // m/s a landing is felt from, and is all of by
  dip: 0.55,                    // m the eye drops at the hardest landing
  dipOut: 7,
  shake: 0.6,
};
