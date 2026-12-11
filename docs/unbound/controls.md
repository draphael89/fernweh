# Unbound: the bodies and the hands on them (track 3)

What the bird, the horse and the wizard do under `?unbound=1`, which key does it, and what is
proved. The contract is `docs/unbound.md`; this page is track 3's own. The numbers are in
`src/unbound/controls/tune.js` and `PLAYER` in `src/unbound/services/player.js`. The check is
`tools/unbound/controls.mjs` (`npm run check:unbound -- --only controls`; `UNBOUND_CONTROLS=a,c`
runs some of its four parts).

Without the flag nothing here exists. The bodies are the game's own (`src/sim/flight.js`,
`mount.js`, `wanderer.js`); they are made quick by numbers the player service puts on each
command (`cmd.agile`), and a command without them moves the calm game's body to the last digit.

## The keys

| Key | Bird | Horse | Wizard |
|---|---|---|---|
| **1 2 3** | Change body at once, on the ground or in the air. The new body keeps the old one's pace and climb and answers the hands at once. In the sea **1** leaves the water on the wing and **2**, **3** rest | the same | the same |
| **X** dodge | Rolls aside, to the hand that is steering, else away from the foe the eye keeps. Safe for 0.42 s | Springs aside off all four, about 4.4 m, across the way the keys ask, else away from the foe. Safe for 0.34 s | Rolls about 4.6 m the way the keys ask, or back from where it looks. Safe for 0.30 s, and not again for 0.5 s |
| **Z** | Held: the wings are thrown open. It sheds speed (50 to 17 m/s in 1.25 s), floats, and comes round faster | Bolts: at a gallop at once (18 m/s from a stand, 8 ticks after the press). Not again for 2.2 s. Costs no wind | Blinks: 13 m the way the keys ask, or on along the look, as far as the way is open. Safe for 0.22 s, not again for 1.1 s |
| **Space** | The game's beat. A fresh press snaps the wings: speed at once, once every 0.8 s | The leap, higher than the calm horse's | The leap. Held while falling it spreads the robes: a glide, sinking 3.6 m/s |
| **Q E** | The game's own roll. It is the same dodge as X and costs the same | E reads a nearby stone | E reads a nearby stone |
| **F** | Set down or enter the sea | Take wing as with 1 | Take wing as with 1 |
| **W A S D, Shift, the mouse** | The game's own | The game's own. In the air it still answers the rein | The mouse turns the eyes and A, D step aside. In a fight it faces where it looks |
| **`** | Shows or hides the key card | | |

The card at the bottom left names X and Z by what they are in the body you are in, and for 10.5
seconds after a change the line under the picture says that body's keys.

A press of X or Z made up to 0.18 s before the body can answer (mid-roll, still cooling) is kept
and answered as soon as it can be.

## Wind

A dodge is paid for from one breath that all three bodies share. Full is 1. A roll or a spring
costs 0.3 and a blink 0.45. Nothing comes back until 0.8 s after the last one spent, then 0.28 a
second. From full that is three dodges in a row, then about one every two seconds. A dodge that
cannot be paid for is not made: the screen says "Winded" and the bar under the health says so.
The bar is hidden while the breath is full. X held down is one dodge.

The safety of a dodge is given in the one place the wind is taken, so none is had for nothing.
The bolt and the air brake are not dodges: they give no safety and cost no wind.

## A change of body

Whatever the old body was doing, the new one goes on doing. A bird changed for the horse 70 m up
is a horse 70 m up at the bird's pace; the horse answers the rein as it falls and the wizard
answers the keys, with W held or without. The wizard falls as a body falls (up to 34 m/s), can
glide, lands on its feet unhurt, and from a fast fall on one knee for a quarter of a second. A body of the ground changed
for the bird in mid-air has its wings open at once, nose along the way it was going. From a stand
on the ground the first 0.3 s of beats are the game's, to clear the ground (the calm game: 1.8 s).

Each body goes down its own way when its health is gone: the bird folds and tumbles, the horse
sinks onto its knees with its head to the ground, the wizard's knees go and it lies in a heap
where it fell. All three rise again on the wing after 2.2 s.

## Where the eye leans

Soft framing, never a lock. On the ground, of the foes within 34 m and in front of where the
player *looks*, one is kept in the picture: the nearest, with one that is winding up to strike
counted 12 m nearer than it is and one fought in the last six seconds 6 m nearer. The picture
turns at most four tenths of the way to it, and the eye draws back and opens a little to hold
both. Nothing but the picture moves. The look, the body
and the aim are where they are with no foe, so a bolt goes where the player looks.

It is judged against the look and never against the picture, so the lean cannot hold itself up.
A hand on the view takes three quarters of it at once, and it comes back over 0.6 s as the hand
rests. A foe the player turns from is let go, and the lean eases off over about half a second.

On the wing the bird is not turned to every wolf it passes over: only what has struck it, or what
it has struck, within 320 m. That lean is the game's own for a duel (`src/sim/camera.js`), which
gives way to a hand on the view and to a turn away.

## What the check proves

`tools/unbound/controls.mjs`, 137 rows, with real keys and a real mouse, counted in ticks of the
simulation (120 a second). Most claims have a control beside them that must come out the other
way: the same measurement with the hands off, the bodies as they were, the framing off, or the
wind made free. Some have none, and are listed at the end of this section.

**Every change of body answers within a quarter of a second** (30 ticks). The keys are held
from the press of the body's key, and the answer is the first tick at which the heading has
turned 0.01 rad or the path is 0.05 m to one side of the same change without D. Each change is
asked twice: D alone against no key at all, and W and D against W alone.

| Ticks to the answer: D alone, W and D | to bird | to horse | to wizard |
|---|---|---|---|
| bird, on the ground | | 4, 4 | 1, 1 |
| horse, on the ground | 5, 5 | | 1, 1 |
| wizard, on the ground | 5, 5 | 3, 4 | |
| bird, 70 m up | | 7, 7 | 5, 6 |
| horse, 70 m up | 5, 5 | | 5, 6 |
| wizard, 70 m up | 5, 5 | 6, 6 | |

The slowest of the twenty-four is 7 ticks (0.06 s). The controls:

- The same change made twice without D shows no answer: neither the heading nor the path to one
  side differs past the thresholds in 60 ticks (24 rows). How far along its line a bird is does
  differ a little from run to run with the air, which is why the path is judged to one side.
- The horse as it was (`player.plain`), called up in the air with W and D held, answers at tick
  293 or 303, a few ticks after it lands (2.4 to 2.5 s). On the ground the same horse answers
  the same keys at tick 12, so it is the air the measure sees.
- The wizard as it was gives D alone no answer in 5 s in the air. It gave D alone none on the
  ground either: A and D turned its eyes and nothing else. With W held as well it did answer in
  the air, at tick 4, by walking after its eyes, and the check says so in a row of its own. What
  the old wizard lacked in the air was an answer to A and D and a fall of its own (it drifted
  down at 11 m/s).

Writing those rows found a fault, now mended: a wizard falling faster than a hand can add to
(called up from a bird at speed) answered D alone and gave W and D together nothing.

**The dodge.** A wolf and a bear each wind up at the wizard and at the horse. With no key the
strike lands (health 100 to 87 from the wolf, to 72 from the bear). With X in the wind-up it
finds nothing there, and the dodge's safety was already spent when the strike came, so it was
the ground covered that saved the body. The wizard's roll leaves a gap of 6.7 m to the wolf
(reach 3.4 m) and 7.7 m to the bear (reach 4.2 m). The horse's spring leaves 4.3 m to the wolf
and 4.6 m to the bear: 0.4 m to spare, the thinnest margin here. If bears come to reach
further, the spring (`HORSE.spring`, `springFor`) wants lengthening with them.
The bird's roll puts it 6.9 m aside and is safe while it rolls. X pressed twenty times a second
for five seconds is 5 dodges on each body, safe 30 to 42% of the time; with the dodge made free
the same presses are 10 to 14 dodges and safe 60 to 98% of the time. Q on the wing is held to
the same cost.

**The eye and a foe.** A foe 12 m off and 0.7 rad to the right turns the picture 0.155 rad to it,
for the wizard and the horse alike, with the look and the body 0 rad apart from the same run with
no foe. A foe 54 m off, or the framing switched off, turns nothing. A drag turns the look 0.4 rad
with a foe kept and 0.4 rad with none. Dragged round away from it, the picture is the player's
again 0.4 s after the drag. On the wing a foe that has struck the bird leans the picture 0.2 rad
and the bird flies the same line; banked away from, the lean goes.

**What else.** Pace carried across a change; the wizard's fall, glide and landing; each body
going down and rising; the quicker bird (1.17 rad in three quarters of a second of D against
0.51) and wizard (9.2 m/s against 7.6); the bolt, the blink and the air brake; the press kept a
moment; the words on the card; the lens kick.

Rows with no control row of their own. Some carry the comparison inside themselves, and the
rest are counts with nothing set against them:

- The slowest of the twenty-four (a sum of the rows above it).
- The dodge: that its safety was spent before the strike, that the one winding up is the one the
  eye keeps, that X held is one dodge, that three dodges empty the breath, that the breath comes
  back.
- The eye: "nothing but the picture" and "a drag turns the look as far" (each set against the
  run with no foe, inside the row), and the hand on the view (before and after, inside the row).
- What else: the bird's pace kept by the horse 70 m up, the glide (set against the fall let go,
  inside the row), the eye's dip and the lens kick (before, at and after, inside the row), and
  Z pressed twenty times a second.

Pictures to look at are taken as the check runs (`controls-*.png` in the check's `--out`).

## Not finished, and not proved

- **The mouse as an aim on the wing.** The numbers (`AIM.wing` and below), the bird's side of it
  (`agile.hold` in `src/sim/flight.js`), the switch in `src/core/input.js` (`mouseAim`) and the
  camera's side of it (`gaze` in `src/sim/camera.js`) are there and nothing turns them on. On the wing the mouse steers as it
  does in the calm game. It is left off because the headless browser refuses to hold the
  pointer, so a check cannot move a mouse on the wing, and a way of aiming nobody has felt or
  measured should not be the default.
- **Aim on foot** is the mouse on the eyes with the body facing them in a fight. That the wizard
  faces where it looks while it steps aside is built and not held by a row.
- **The bird's roll and the wing's lean** are proved here against a post the check stands up and
  strikes with. Since the combat merge, eagles and a rival on the wing strike the bird, and the
  roll is also proved against a stooping eagle in `tools/unbound/combat.mjs`.
- Built, and held by no row: the horse's higher leap and its wheel on the spot, the bird's
  snap and sling, the leap asked a moment early or late, the wizard's slide, the pace in the
  lens (a run, a glide, a long fall, the brake), the shake at a landing, the side a dodge takes
  when no key says (away from the foe).
- The new poses are drawn in code and were judged from the check's pictures, not by a hand in
  play: the wizard's roll, glide, knee and fall (`src/render/creature-wanderer.js`), the horse
  down (`src/render/horse-pose.js`), the bird's wings thrown open (`src/render/bird-pose.js`).
  The horse down keeps its hindquarters up; it does not lie. The horse's spring and its bolt
  are its own leap and gallop. The blink shows nothing at either end.
- Nothing for the dolphin but leaving the sea. Touch and gamepad are not part of this.
- A second wizard run from the same body code (a rival) has not been asked for and is not tried.

## Asked of others

**The lead** (`docs/unbound.md`, `tools/unbound-check.mjs`):

1. `docs/unbound.md`, "What is there now": the first bullet says a horse or a wizard called up
   in the air is not steered until it lands. It is, within 7 ticks. (Of the old wizard that
   was true of A and D alone; with W held it walked the air after its eyes.) The track table's row for
   controls lists the dodge, the answer in the air, the soft framing and the wizard's fall as not
   yet built; they are built. What is still not built is under "Not finished" above.
2. `docs/unbound.md`, the bus table: `shift` now carries `{ from, to, speed, inAir }`. New, from
   the player service: `controls:dodge { form, at, safe, wind, side? }`,
   `controls:blink { form, at, safe, wind }`, `controls:bolt { form, at, speed }`,
   `controls:leap { form, at }`, `controls:landed { form, at, fell, speed }`,
   `controls:winded { what, wind }`.
3. `docs/unbound.md`, `S.player`: add `shift(to, eyes)` (where the player looks, kept across a
   change between the bodies of the ground), `motion()`, `TUNE`, `wind`, `WIND`, `engaged`,
   `hand()`, `sinceHand`, and `plain` (for a check's control only: the bodies as they were).
4. `docs/unbound.md`, the hooks table: `aim` may also write `opts.soft`
   (`{ near, far, most, back, wide, give }`), which `src/sim/camera.js` reads beside `opts.focus`.
   "Where two tracks meet" says combat's lean stands in for the soft framing; it no longer runs
   while a foe is within 34 m.
5. `tools/unbound-check.mjs`: the kit cannot hold the pointer, because the headless browser
   refuses the lock. On the ground a check can turn the look only with a left-button drag, which
   also swings the attack; on the wing it cannot move the mouse at all. Asked: a kit call that
   feeds the mouse as a held pointer would, so the wing's aim can be built and proved.

**Track 2, combat** (`src/unbound/combat/index.js`):

1. Its `aim` hook's lean to the nearest foe within 14 m is now dead on the ground: controls is
   asked first and names a focus whenever a foe is within 34 m. It can be taken out. Nothing
   breaks if it stays.
2. The eye and the dodge's side read `windup { c, lands }` and `strike { c }` from the bus and
   find the combatant with `combat.of(c)`. Keep `c` and `lands` as they are.
3. When something can strike the bird (eagles), send the same `windup` and `strike` for it and
   the wing's view leans to it with no more work here.

**Track 4, fx**: a roll, a spring, a blink and a bolt make no sound and throw no dust of their
own, and a hard landing has only the game's own footfall (a change of body has sparks, a ring
and a light). Each sends an event with where it happened (the list in 2 above) for an effect to
hang on.
