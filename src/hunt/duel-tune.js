// The air duel's numbers, all of them. One object that the tuning hand and the judges change while
// the game runs; nothing else keeps a copy.
// Lengths in metres, times in seconds, angles in radians, speeds in metres a second.
export const TUNE = {
  hp: 100,
  reach: 5,            // how near the two paths must pass
  swing: 0.4,          // how long a swing stays open
  rest: 0.75,          // from one swing's start to the next
  cone: 1.05,          // how far off the nose the other may be: sixty degrees
  base: 8, perSpeed: 0.22, min: 8, max: 45,     // damage = clamp(base + perSpeed * closing speed, min, max)
  rollWindow: 0.45,    // a roll begun this long before contact turns a hit into a glance
  glance: 0.25,        // what a glance leaves of the damage
  grace: 1.0,          // after any hit, how long the one hit cannot be hit again
  tell: 0.7,           // how long a bot shows its stoop before it may strike
  spawn: { ahead: 400, above: 60, bearing: 0.6 },
  leash: 1200,         // beyond this the rival is put back,
  replace: 400,        // this far off
  floorFar: 25,        // the least height over ground the rival only knows coarsely
  orbit: { radius: 150, above: 140 },
  // What the rival's feathers are multiplied by, and what the long ones turn to at their tips.
  coat: { body: [0.06, 0.058, 0.075], tip: [0.95, 0.20, 0.12] },
};
