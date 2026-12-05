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
  minClosing: -0.5,    // m/s: reject diverging passes while allowing side-by-side wing-slashes
  energyTie: 0.015,    // >1.5% energy+altitude diff lets dominant striker win simultaneous swings cleanly
  stagger: 0.45,       // seconds a clean blow staggers the loser with knockback & scrub
  deflectMinClosing: 15, // m/s closing speed required for a timed roll to trigger Perfect Deflect (slow taps still glance)
  deflectSurge: 35,    // +m/s golden counter-surge granted on Perfect Deflect
  deflectStagger: 0.55,// seconds attacker is staggered after being deflected
  deflectStop: 0.065,  // seconds crisp parry hitstop on Perfect Deflect
  deflectFlash: 0.055, // golden flash lift on Perfect Deflect
  tell: 0.7,           // how long a bot shows its stoop before it may strike
  spawn: { ahead: 400, above: 60, bearing: 0.6 },
  leash: 1200,         // beyond this the rival is put back,
  replace: 400,        // this far off
  floorFar: 25,        // the least height over ground the rival only knows coarsely
  orbit: { radius: 150, above: 140 },
  // Grounded-player harassment passes: swoop overhead with tells while staying safely above 60 m AGL.
  harass: { radius: 112, high: 102, low: 68, floor: 66, circleFor: 3.2, passFor: 2.8 },
  // What the rival's feathers are multiplied by, and what the long ones turn to at their tips.
  coat: { body: [0.06, 0.058, 0.075], tip: [0.95, 0.20, 0.12] },

  // How a blow lands (feel.js, `blow`). Its weight is its damage over `max`: the thump, the shake and
  // the flash go by that, and so does everything in `spark` that is given as a pair, lightest then heaviest.
  heavy: 28,           // damage from which the world stops; under it a blow has its spark, its sound and its shake, and no stop
  stop: [0.05, 0.1],   // how long it stops, at `heavy` and at `max`, in a straight line between; a glance never stops it
  flash: [0.012, 0.085],   // how far the whole picture is lifted toward white, for no weight and for full weight
  calm: 0.5,           // what calm mode leaves of that
  thump: [0.3, 1],     // how hard the thump sounds, for no weight and for full weight: the lightest touch is still heard
  cry: 300,            // metres off the cry of the one struck seems to come from for a blow of no weight; the hardest is at your ear
  // The light where it landed, in the colour of the one struck: a hot point and a star of thin rays
  // thrown out from it, there the tick it lands and going on through the stop. What was knocked
  // loose flies when the world moves again.
  spark: {
    on: true,                  // false leaves the light out of the picture and changes nothing else: the judges' control
    off: 1.2,                  // metres from the one struck, toward the one striking, where the light is: never past half way between them
    rays: [1.4, 4.2],          // metres the longest ray reaches at last,
    start: 0.6,                // and how much of that it has the tick it lands
    life: [0.18, 0.26],
    power: [0.8, 1.2],
    core: [[0.35, 0.6], 1.6],  // the hot point: metres across its middle at first, and how many times that as it dies
    coreLife: [0.14, 0.22],
    corePower: [1.0, 1.4],
    heat: [2.6, 12],           // how hot the heart of a ray is, and of the point: hot enough to bloom
    motes: [5, 18],            // points of light thrown off: how fast by weight, how big and how long-lived by luck,
    mote: { speed: [7, 13], size: [0.09, 0.21], life: [0.3, 0.7], drag: 1.2, fall: 1.5, glow: 2.6 },
    flecks: [10, 44],          // and bits of the one struck: how big for you and for the rival (half to half as much again, by luck)
    fleck: { speed: [3, 7], size: [0.07, 0.2], life: [0.45, 1.15], grow: 1.1 },
    carry: 0.85,               // how much of the struck one's speed all of it keeps
  },

  // The rival's marks (feel.js, `wake`, `coming` and `striking`), in the red of its feather tips.
  trailMax: 96,        // the most points its two wingtip threads may hold between them
  trail: {
    every: 2,                  // ticks between one point and the next: sixty a second from each wingtip
    life: 0.6,                 // seconds a point lasts,
    reach: 26,                 // and metres back from the wingtip past which none is drawn, however fast it flies
    width: [0.1, 0.4],         // metres, half the breadth of its glow, new and old,
    far: 0.003,                // and more for each metre from the eye, or far off it thins to nothing
    glow: [0.55, 1.0],         // how bright: flying, and stooping,
    ease: 8,                   // and how fast it goes from one to the other, per second
    heat: 2.4,                 // how hot the heart of the thread is
  },
  ring: {
    // It is coming: a wide ring closes on the rival for as long as its tell lasts. The tell falls
    // 150 to 500 m off, so the ring is sized by how far off you are, and never smaller than `least`.
    // (`band`: how broad its wave is to either side, as a share of its radius.)
    tell: { from: 0.1, least: 11, to: 2.5, band: 0.22, power: 1.0, heat: 1.8 },
    // It strikes now: a small bright ring thrown out from it the tick its swing opens.
    swing: { from: 1.0, to: 4.2, life: 0.28, band: 0.3, power: 1.1, heat: 2.2 },
  },
};
