// Every number of a fight, in one place (docs/unbound/combat.md says how each was arrived at).
// Lengths in metres, times in seconds, angles in radians, speeds in metres a second, damage in
// health: the player has 100, a wolf of the living world 70, a bear 400, an eagle 80
// (services/combat.js NATIVE_HP). docs/unbound/combat.md has the fights these were tuned from.
//
// The numbers at the top of each body's row are its left-button attack, and those the
// foundation's check reads by name (range, cool, ahead, radius). The moves under it are its others.

export const ATTACKS = {
  // On the wing. Talons at whatever is ahead: at arm's length a rake of everything in front of
  // the beak, and beyond that a stoop of the talons at the one foe nearest the line of flight,
  // below and ahead, so that a level pass flown by hand lands. The faster the bird, the harder.
  bird: {
    name: 'Talons', cool: 0.45, range: 46, near: 16, half: 0.62, wide: 1.0, drop: 0.55, far: 0.85,
    base: 23, perSpeed: 0.42, most: 62, knock: 7, lift: 3, stagger: 0.35,
    combo: [1, 1.15, 1.7], gap: 1.3, third: { lift: 9, knock: 10, stagger: 0.8 },
    // G in level flight: the wings beaten down at the ground, and a gale of it that throws a pack about.
    gale: { name: 'Gale', cool: 3, range: 38, half: 0.8, drop: 0.6, damage: 12, knock: 18, lift: 7, stagger: 1.1 },
    // G in a dive: the stoop is armed, and goes off where the bird meets the ground or a foe.
    bomb: { name: 'Dive-bomb', cool: 2.2, pitch: -0.24, speed: 48, armed: 3.5, low: 11, near: 8, radius: 15, base: 22, perSpeed: 0.55, most: 78, fling: 9, lift: 15, bounce: { ticks: 10, up: 8, on: 15 } },
    // Y: a storm of feathers that find their own marks.
    volley: { name: 'Feather storm', cool: 5.5, darts: 6, range: 85, half: 0.95, drop: 0.3, damage: 8, speed: 62, turn: 9, radius: 1.5, knock: 4, stagger: 0.3 },
  },
  // On hooves. The forehooves brought down just ahead; the third of three is the whole horse.
  horse: {
    name: 'Hooves', cool: 0.5, ahead: 2.6, radius: 4.6, damage: 27, knock: 12, lift: 5, stagger: 0.6,
    combo: [1, 1.1, 1.7], gap: 1.3, third: { radius: 6.8, lift: 12, knock: 14, stagger: 1.1, heavy: true },
    // G: the charge. For a few seconds it runs flat out whatever the reins say, is hard to hurt
    // and cannot be staggered, and whatever it meets is thrown aside.
    charge: { name: 'Charge', cool: 5.5, time: 3.4, soak: 0.4, ahead: 2.0, radius: 3.6, base: 12, perSpeed: 0.8, most: 40, knock: 16, lift: 9, stagger: 1.0, again: 0.9 },
    // At a gallop, with no key at all, what is ridden through is ridden down.
    trample: { speed: 13, ahead: 1.6, radius: 2.3, base: 6, perSpeed: 0.5, most: 26, knock: 9, lift: 4, stagger: 0.5, again: 1.1 },
    // Y: both hind hooves at whatever is behind. Wolves flank; this is for them.
    kick: { name: 'Rear kick', cool: 2.2, behind: 2.6, radius: 4.4, damage: 34, knock: 24, lift: 10, stagger: 1.2 },
  },
  // On foot. A bolt along the way the eye looks; every third is a lance that goes through all it meets.
  wizard: {
    name: 'Bolt', cool: 0.5, range: 70, radius: 1.5, assist: 0.12, assistNear: 2.4, assistSky: 0.22, damage: 13, knock: 6, lift: 2, stagger: 0.3, speed: 125, turn: 2.2,
    combo: [1, 1, 1.7], gap: 1.0, third: { pierce: true, knock: 10, stagger: 0.55 },
    // The button held: an orb gathers at the hand, and bursts where it lands.
    orb: { name: 'Arc orb', hold: 0.3, full: 1.15, most: 2.6, speed: 52, radius: [5, 9.5], damage: [22, 54], fling: 11, lift: 11, cool: 0.45 },
    // G on the ground: a ring of force about the wizard that throws up whatever stands in it.
    nova: { name: 'Shock nova', cool: 2.6, radius: 6.2, damage: 18, knock: 6, lift: 13, stagger: 0.9 },
    // G in the air: the fall is made a blow. The farther fallen, the wider and the harder.
    slam: { name: 'Meteor slam', least: 2.2, radius: 8, perMetre: 0.3, wide: 17, base: 26, perFall: 2.2, most: 90, fling: 13, lift: 10, spike: 1.7 },
    // Y held: a ward. It takes most of a blow and all of a bolt; raised in the moment before a
    // blow lands it turns the blow on whoever struck it, and a bolt back at whoever threw it.
    ward: { name: 'Ward', most: 1.8, regain: 0.5, rest: 0.6, perfect: 0.24, soak: 0.25, bolt: 0.35, parry: 1.5, least: 0.25 },
  },
};

// What carries from blow to blow and from body to body.
export const FLOW = {
  chain: { window: 2.8, per: 0.035, most: 0.25 },   // every hit in a run makes the next a little harder
  shift: { window: 0.75, bonus: 1.5 },              // the first blow after changing body is half as hard again
  mend: { after: 7, rate: 2.5 },                    // health comes back slowly once nothing has hurt you a while
  won: 22,                                          // and some at once when a fight is won
};

// How each hunter comes for the player. Distances are the gap between the two bodies.
// The top of a row is its plain strike, which the foundation's check holds it to (hit, windup).
// poise: a blow must stagger for at least this long to stagger it at all. firm: once staggered,
// nothing staggers it again until this long after it has its feet back (and the heavy are then
// hardly moved either), so nothing can be held reeling for ever. open: what it takes of a blow
// while it is spent after a blow of its own.
export const FOES = {
  wolf: {
    notice: 95, lose: 150, close: 2.4, windup: 0.7, recover: 0.95, lunge: 9, reach: 3.4, arc: 1.15, hit: 13, knock: 5, stagger: 0,
    poise: 0.25, firm: 1.5, voice: 'growl', ring: 3.2, open: 1.2,
    // A pack: they stand off in a ring about you and come in by turns, the one behind you first.
    stand: 8.5, turn: [0.35, 0.9], drift: 0.22, breaks: 0.5, fled: 45,
    // From the ring, a leap: longer warned, harder, and it carries the wolf past you if you step aside.
    pounce: { from: [5.5, 10.5], windup: 0.85, leap: 17, reach: 3.3, arc: 0.85, hit: 17, knock: 9, stagger: 0.3, recover: 1.35, chance: 0.4 },
  },
  bear: {
    notice: 70, lose: 120, close: 3.2, windup: 1.0, recover: 1.45, lunge: 7, reach: 4.2, arc: 1.25, hit: 28, knock: 11, stagger: 0.3,
    poise: 0.5, firm: 4, heavy: true, voice: 'roar', ring: 4.6, open: 1.5,
    order: ['swipe', 'swipe', 'slam'],
    // Both paws brought down: all the ground about its front. Slow to come and slow to rise from.
    slam: { windup: 1.35, ahead: 2.8, radius: 6.4, hit: 38, knock: 15, lift: 6, stagger: 0.45, recover: 2.2, commit: 0.6 },
    // From a way off it comes in a straight line and cannot turn: step aside and it is spent.
    charge: { from: [15, 48], windup: 1.0, speed: 19, time: 1.8, reach: 1.1, hit: 32, knock: 17, lift: 6, stagger: 0.4, recover: 2.0, again: 9 },
  },
  eagle: {
    notice: 320, lose: 560, windup: 0.9, recover: 2.0, recoverLow: 3.2, wheel: 0.4, reach: 4.4, hit: 18, knock: 15, stagger: 0.2,
    poise: 0.2, firm: 1.5, voice: 'cry', ring: 5, open: 1.5,
    above: 38, off: 70, aboveLow: 24, offLow: 42, climb: 20, sink: 26, stoop: 72, bend: 1.15, time: 2.1, away: 34, awayLow: 3, again: 1.4, most: 3,
  },
};
export const TOKENS = 2;         // no more than this many wind up at once: the rest hold off and circle
export const HIGH = 4.5;         // a player this far off the ground is out of reach of what walks
export const PEACE = 5;          // seconds after rising again before anything comes for the player

// Wizards who are not the player. Their bodies and their moves are the player's own
// (ATTACKS above, through the same code); these are what is theirs alone.
export const RIVAL = {
  hp: 170, power: 0.5, most: 2,
  tell: 0.55,                  // how long a rival shows a cast before it is let go
  keep: [12, 21],              // the range it likes on foot
  rest: [0.9, 1.6],            // between casts: when to hit it
  wards: 0.3,                  // how often it wards a bolt it sees coming
  near: 6,                     // nearer than this it answers with the nova
  wing: { after: 2.5, clear: 12, far: 95, land: 3 },   // when it takes wing after you, and when it comes down
  names: ['Ember adept', 'Ash wizard', 'Cinder magus', 'The Burnt King'],
  coat: { body: [0.07, 0.05, 0.06], tip: [1.0, 0.26, 0.1] },
};

// The encounter director: a fight worth having near by, harder each time, with calm between.
export const DIRECTOR = {
  first: 16, calm: [14, 26], omen: 3.2, far: [78, 120], aside: 0.9,
  leave: 420, left: 7, stale: 150,
  // What comes, by how many fights have been won. `air` is what comes for one on the wing.
  waves: [
    { say: 'Wolves on the wind.', wolf: 3 },
    { say: 'Something heavy is coming through the grass.', bear: 1 },
    { say: 'Another wizard has found you.', rival: 1 },
    { say: 'A pack, and its leader.', wolf: 4, alpha: 1 },
    { say: 'A bear, and wolves at its heels.', bear: 1, wolf: 3 },
    { say: 'Eagles, high and coming down.', eagle: 3 },
    { say: 'Two bears.', bear: 2 },
    { say: 'Everything at once.', bear: 1, wolf: 4, eagle: 2, alpha: 1 },
  ],
  air: [
    { say: 'Eagles, high and coming down.', eagle: 2 },
    { say: 'Eagles, high and coming down.', eagle: 3 },
  ],
  // A bird that strikes what walks from out of its reach is answered: an eagle, so often, so many.
  sky: { every: 25, most: 1, far: 130, above: 40, stay: 50 },
  grow: 0.08, growMost: 0.5,       // past the last wave, each round's foes have this much more health
};
