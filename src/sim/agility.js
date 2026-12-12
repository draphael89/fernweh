// Locomotion shared by the Keeper and the Unbound wizard. Metres, radians, seconds.
export const HORSE = {
  gather: 1.7,                  // times the calm horse's pick-up
  rein: 1.8, wheel: 2.4,        // and its pulling up, and its pulling up to turn right round
  wheelAt: 14,                  // m/s under which it wheels on the spot instead of pulling up first (calm: 12)
  turn: 1.45,                   // times the calm horse's turn
  airTurn: 0.75,                // in the air it still answers the rein, by this share of that
  airRein: 14, airGather: 9, airPace: 6,
  leap: 1.32,                   // times the calm leap's spring: 1.7 m and more instead of 1
  bold: true,                   // it does not step round the animals it is ridden at
  // The spring aside (X): a hop off all four, about 4.5 m to one hand.
  spring: 15, springFor: 0.36, springUp: 3.4,
  // Bolting (Z): at a gallop at once, and not again for a moment.
  boltKick: 9, boltTo: 19, boltEvery: 2.2,
};

export const WIZARD = {
  walk: 3.6, run: 9.2,          // the calm traveller walks at 3.1 and runs at 7.6
  grip: 16, turn: 16,           // how fast the feet take a new pace and the body a new facing
  early: 0.15, late: 0.12,      // a leap asked this long before the ground, or after the edge, still takes
  leap: 1.12, held: 0.72, cut: 2.3,   // its spring, and gravity on the way up with the leap held, or let go
  airAccel: 22, airTop: 7.5, airDrag: 0.6,   // a hand on the air: pace found, up to this, and lost with none asked
  fall: 34,                     // the fastest it falls
  // The glide (the leap held while falling, this far above the ground or already gliding).
  glideOver: 2.6, sink: 3.6, flare: 30, glideSpeed: 13, glideShed: 3, glideGrip: 2.4,
  slide: 16, slideSteer: 14,    // brought down faster than a run: what the slide sheds, and how far it bends
  // The roll (X): about 4.4 m, the way the keys ask or backward with none.
  dodgeSpeed: 15.5, dodgeFor: 0.34, dodgeEvery: 0.5, dodgeUp: 2.5,
  // The blink (Z): gone from here and there at once, as far as the way is open.
  blinkFar: 13, blinkOut: 6, blinkEvery: 1.1,
  thud: 9, kneel: 0.26,         // down faster than this it lands on one knee, for this long
};
