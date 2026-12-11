# Unbound: combat (track 2)

Who fights, how they hit, and what the player sees of it. The code is `src/unbound/combat/**`
and `src/unbound/services/combat.js`; every number is in `src/unbound/combat/tune.js`; the check
is `tools/unbound/combat.mjs`.

## The three bodies

The left button attacks, **G** is the heavy move and **Y** the special one. What each is depends
on the body. (The dodge on **X** and the second move on **Z** are the controls track's:
`docs/unbound/controls.md`. Combat's part in them is under "The dodge" below.) Changing body in a
fight is part of it: the first blow inside 0.75 s of a change is
half as hard again, and the run of hits (each hit in a run makes the next 3.5 % harder, to 25 %)
is kept across bodies.

| Body | Left button | G | Y |
|---|---|---|---|
| **Bird** (1) | **Talons.** Near (16 m), a rake of everything ahead of the beak. Farther (to 46 m), a stoop of the talons at the one foe nearest the line of flight, below and ahead, so that a level pass flown by hand lands. Harder the faster the bird (23 + 0.42 a m/s, 62 at most). The third in a row lifts and throws. | In level flight the **Gale**: the wings beaten down, 12 to everything in a cone 38 m long, thrown 18 m/s. In a dive (nose under about 14 degrees down) the **Dive-bomb** is armed and goes off where the bird meets the ground or a foe: 22 + 0.55 a m/s, 78 at most, 15 m wide, and the bird is thrown back up off it. | **Feather storm**: six feathers of 8 that find their own marks to 85 m. 5.5 s. |
| **Horse** (2) | **Hooves**: 27 to everything in a round 4.6 m just ahead. The third in a row is the whole horse, a rearing slam 6.8 m wide of 46, and the world is held still for it. | **Charge**: 3.4 s flat out whatever the reins say. It takes 40 % of a blow, cannot be staggered, and whatever it meets takes 12 + 0.8 a m/s (40 at most) and is thrown aside. 5.5 s. At a gallop with no key at all it rides down what it meets (6 + 0.5 a m/s, 26 at most). | **Rear kick**: both hind hooves, 34 to what is behind, thrown 24 m/s. Wolves flank; this is for them. 2.2 s. |
| **Wizard** (3) | **Bolt**: 13 along the way the eye looks, bent toward what is nearest the middle of the picture, and found for you in the sky over it. Where a swell of the ground hides a foe's middle the bolt is sent at what can be seen of it. Every third is a lance of 22 that goes through all it meets. **Held**, an **Arc orb** gathers (0.3 s to 1.15 s) and bursts where it lands: 22 to 54, 5 to 9.5 m wide. | On the ground the **Shock nova**: 18 to everything within 6.2 m, thrown up 13 m/s. 2.6 s. In the air (a jump, or a fall after leaving the bird) the **Meteor slam**: the fall is made a blow, 26 + 2.2 a metre fallen, 90 at most, to 17 m wide. | **Ward**, held (1.8 s of it, coming back at half that). It takes three quarters of a blow and all of a bolt. Raised inside 0.24 s of the blow it turns the blow on whoever struck (1.5 times) and a bolt back at whoever threw it. |

The reason to change body is in the kits, not in a rule: the bird's storm and dive-bomb open a
fight and the Meteor slam ends the dive (Digit3 in the air, then G); the horse breaks a ring of
wolves that the wizard cannot outrun; the wizard's ward is the only thing that turns a bear's
slam; nothing on the ground catches an eagle on the wheel, and the bird does.

## The enemies

They are the living world's own wolves, bears and eagles. Once one is the player's foe it is
driven every tick from `foes.js` (not five times a second by the life sim), so a wind-up is a
length of time that can be read. **Every strike is warned**: a crouch or a rear, a red ring
closing on the ground under it (or about the player, for an eagle), its voice, the HUD's
ABOUT TO STRIKE and an arrow at the edge of the picture if it is out of sight. A strike lands
only on a player still in its way when the warning runs out. No more than two wind up at once.

| Foe | Health | What it does | Warned | When to hit it |
|---|---|---|---|---|
| **Wolf** | 70 | Alone it comes straight in and bites (13). In a pack they stand off in a ring 8.5 m out and come in by turns, the one most behind you first; from the ring one may leap (17). A pack struck turns together (all within 45 m). When half of it is dead, or its leader, the rest break and run. | bite 0.7 s, leap 0.85 s | After its bite it is spent for 0.95 s (1.35 s after a leap) and takes 1.2 times. |
| **Bear** | 400 | Two swipes (28) and then both paws brought down on all the ground before it (38, 6.4 m). From 15 to 48 m off, a charge in a straight line that cannot turn (32). It is not staggered by light blows, and once staggered not again for 4 s. | swipe 1.0 s, slam 1.35 s, charge 1.0 s | It is slow to rise from each (1.45 s, 2.2 s after the slam, 2.0 s after a charge that missed) and takes 1.5 times while it does. |
| **Eagle** | 80 | It climbs over the player, hangs there, cries, and stoops at 72 m/s, leading its mark (18). Against the bird: a roll (X) made as the stoop arrives, or a hard turn, leaves it going past. Against what walks it wheels lower and closer. On the wing it is hard to catch: until its stoop is spent it takes 40 % of a blow. | 0.9 s | Spent, it is slow, straight and low for 2.0 s (3.2 s and all but on the ground after striking at something that walks) and takes 1.5 times. |

**The dodge.** Every blow of a foe's is dealt through `combat.damage()`, which gives nothing to
a body in the safe moment the controls track's dodge has paid for (`combat.shield`: 0.42 s of
the bird's roll, 0.34 s of the horse's spring, 0.3 s of the wizard's roll). So X pressed as a
blow comes down turns it to nothing, the screen says SLIPPED, and the foe is spent and open as
after any blow. X pressed too soon is only a step away: the safe moment is over before the blow.
Nothing here reads the roll or the body any more; the paid safe time is the whole rule. The
`windup` an eagle sends carries an estimate of when its blow will arrive (the end of its warning
and the way it has to come at its stoop's pace), since that is what a dodge is timed against. It
is an estimate: in two sorties measured by a probe the blow came 0.33 s sooner and 0.35 s later
than said, because the mark flies on meanwhile.

**The sky answers.** A bird that strikes a wolf or a bear from out of their reach (4.5 m up) is
hunted in its turn: an eagle is sent from 130 m off, said ("The sky answers.") and heard before
it is near, no more often than every 25 s and one at a time. Without it the bird took nothing
from any fight on the ground.

**The calm game's hunters are held.** Outside a fight the base game's own minds would "seize" a
player they caught, which Unbound turns into a wound of 26 with no warning. So in Unbound a wolf
or bear within 28 m that is not a foe stands and watches instead, and an eagle the base game has
sent stooping at the player bird is made a foe, which warns.

**A rival wizard** (`rivals.js`, drawn by `rival-view.js`) is another wizard on the player's own
body code, command interface and moves, at half their power and with 170 health. On foot it
keeps 12 to 21 m and is never still; it shows every cast for 0.55 s or more before letting it go
(bolts in twos and threes, an orb, a nova if you close on it); it wards three in ten of the bolts
it sees coming, and a bolt it wards comes back at you (never in under half a second, never for
more than 30); after each cast it is spent for a second or so and takes 1.3 times. Take wing and
it takes wing after you (2.6 s), and rakes and throws feathers there, each shown first. Each cast
is also told as every foe's blow is (`windup` when it is shown, `strike` when it is let go), and
`combat.of()` answers for a rival's body, so the controls track's eye reads a rival as it reads
a wolf. That is shown by a probe, not by a claim of the check: `combat.of(rival) === rival`, and
the controls' eye named the rival as winding up from the tick its first cast was shown. It is the director's third fight.

## The director

On a played page there is always a fight worth having near by: calm for 14 to 26 s (16 s at
first), then an omen (said in words, heard, lit and ringed at the place it will come from, 3.2 s
before anything stands there), then the fight. Won, it mends 22 health and the next is a step
harder: three wolves; a bear; another wizard; a pack of four and its leader; a bear and wolves;
eagles; two bears; everything at once; and round again with more health. For one high on the wing, eagles.
A fight left 420 m behind is taken away and not counted. Nothing is sent while the world's own
hunters already have the player.

`?fights=0` turns it off. On a stepped page (`?paused=1`, the checks) it is off unless the page
asks with `?fights=1`, so a check finds only what it put there.

## The HUD

Top left: the player's health, the body and its three moves with what each is waiting on. Top:
the fight the director sent and how many are left, and the foe last struck or about to strike
with its health and what it is doing (ABOUT TO STRIKE, OPEN, REELING). Right: the run of hits.
In the world: a small bar over each foe near by, a mark when it is about to strike, a number
where each blow lands.

## Feel

Every hit throws a spark and a sound (in `combat.damage()`). The world is held still only for a
heavy blow (9 ticks) and for the death of something big (150 health or more: 5 ticks), and only
where the player is there to feel it: a blow the player dealt or took, or one that fell within
60 m of them. A bear killed a kilometre off by a hit dealt through `combat.damage()` no longer
stops the player's game. That is this service's hold only: a heavy blast through `S.blast()`
still holds the world 8 ticks and strikes its frame wherever it falls (`services/blast.js`, under
"Asked of others"). It was
"heavy or any kill" in the foundation; killing wolves froze the picture too often to read a
pack fight. The moves use the effects track's verbs as they turned out: a wall of dust
(`fx.wave`) and thrown stones (`fx.debris`) under the nova, the dive-bomb, the slam and a bear's
paws, a standing column (`fx.column`) over a slam and an omen, a whirl (`fx.vortex`) in the gale,
and lightning (`fx.arc`, under the power at which it thunders) from an orb, a nova or a slam to
each thing it struck. The stones of moves made at the player's own feet are small: at the size
first guessed they crossed the picture as boulders. Foes do not mend during a fight (the living world mends its animals slowly; a bear
of 400 got back 1.7 a second and a horse that dealt 454 to it still lost).

## How the numbers were arrived at

`tools/unbound/combat.mjs` has a hand that fights (section `table`). It reads where things are,
as eyes do, and touches nothing but the keys and the mouse. Each body fights a wolf, a pack of
three, a bear and an eagle, once by a plain hand and once by a hand that also wards (wizard) and
rolls (bird). The first table had wolves dying in 0.7 s and a bear in 1.7 s to a wizard dealing
93 a second; the horse dealing 454 to a bear and losing; the wizard and the horse falling to a
lone eagle they could not reach; the bird taking nothing from anything. The numbers in `tune.js`
are what came of fighting those until the table read as below. They were not changed for the
merged controls: the table was fought again on them with the same numbers.

Seconds are from the first blow or wind-up to the end. "Taken" is of the player's 100.

| Body | Foe | Plain hand | Wards / rolls |
|---|---|---|---|
| Wizard | wolf | 2.3 s, 0 taken | 2.3 s, 0 |
| Wizard | three wolves | 4.6 s, 0 taken | 5.8 s, 0 |
| Wizard | bear | 8.9 s, 32 taken | 8.9 s, 32 |
| Wizard | eagle | 3.3 s, 18 taken | 3.7 s, 0 |
| Wizard | rival wizard | 15.5 s, 54 taken | 8.4 s, 33 |
| Horse | wolf | 4.5 s, 0 taken | (the same hand again) 6.0 s, 0 |
| Horse | three wolves | 10.4 s, 0 taken | 6.8 s, 0 |
| Horse | bear | 8.5 s, 28 taken | 8.5 s, 28 |
| Horse | eagle | 2.6 s, 18 taken | 4.1 s, 18 |
| Horse | rival wizard | | fell in 57.9 s, 146 dealt of 170 |
| Bird | wolf | one pass, 0 taken | one pass, 0 |
| Bird | three wolves | 1.0 s, 0 taken | 6.8 s, 0 |
| Bird | bear | 24.0 s, 36 taken | 19.6 s, 0 |
| Bird | eagle | 4.6 s, 18 taken | 8.5 s, 0 |
| Bird | rival wizard | | 6.5 s, 0 |

Read plainly:

- **The wizard** breaks a pack in under 6 s without being touched and a bear in 9 s, taking one
  charge (32) that its hand does not ward: it wards a paw coming down, not a bear arriving. The
  ward costs it nothing against an eagle.
- **The horse** is now as quick against a bear as the wizard (8.5 s, one swipe taken), since its
  hand stands to trade hooves. It is slower against wolves (4.5 to 10 s): each has to be ridden
  to, stopped at and struck, and a pack will not stand still for it.
- **The bird** kills a lone wolf in one pass that spends its feather storm (48) and one rake
  (22), so its time reads as nothing, and breaks a pack in 1 to 7 s. A bear takes it 20 s and
  more, because the sky answers: the plain hand took 36 from the eagles sent, the hand that
  rolls took nothing.
- **The rival** is a fight for the ward: the hand that wards wins in 8.4 s and takes 33, the
  hardest single touch 27. The plain hand wins too, in 15.5 s, taking 54. The horse loses to it
  (it fell in 58 s having dealt 146 of the rival's 170, worn down by many small touches, the
  hardest 11): the rival will not stand to be struck, and that fight is for another body. The
  bird wins in 6.5 s untouched. Those three rows are printed only when asked for
  (`COMBAT_RIVAL_FIGHTS=1`) and depend on what was fought before them on the same page: read
  them as "the horse loses, the bird wins", not as times.
- A pack counts as beaten when it breaks (two of three dead, the last running).
- In all 24 fights nothing hurt the player that had not warned at least 0.4 s before. The table
  counts what foes dealt; a wound from the calm game ("seized") is not a foe's blow.
- The check is stepped and seeded, so the same run always gives the same table; a change to the
  code or to the order of its scenes gives another.

**What the hand is, and is not.** It was taught the merged controls, and what it can do decides
what the table means:

- **The wizard** turns its eyes with the mouse, and A and D only step aside. A headless browser
  will not hold the pointer, so the hand turns the eyes the way `tools/unbound/controls.mjs`
  does: the left button pressed, drawn across and let go. That is also a press of the attack, so
  the hand turns while its bolt is still coming back to it when it can, and throws only when the
  mark is in the middle of the picture. A player with a held pointer turns without pressing.
- **The horse** is asked a way with the keys, relative to the eyes, and the eyes come round
  behind the run. A horse that is asked to go only goes faster (the run has no top), so the hand
  lets go of the keys in time to be standing when it gets there, and stands to strike. A first
  hand that held a rein the whole time ran away from its bear at 190 m/s and took 70 to 126 s to
  kill it; the reined-in hand takes under 9 s. Fighting close on hooves is a matter of letting
  go, and nothing on the screen says so.
- **The bird** banks with A and D and pitches with W and S, and rolls with X as a stoop arrives.
- The second hand wards (wizard) and rolls (bird). It does not use X on the ground, turn bolts
  back, blink, or change body. For the horse the two columns are the same hand twice, and show
  its spread.

## What is proved, and how

`node tools/unbound-check.mjs --only combat --out <dir>` (sections can be picked with
`COMBAT_ONLY=smoke,wizard,horse,bird,wolves,bear,eagle,sky,table,hold,hud,director,rival`). Real
keys and mouse, a control for every claim. On the merged game the
combat section holds 90 claims of 90, and the whole `npm run check:unbound` 403 of 403.

- **smoke**: every move of every body, pressed.
- **wizard, horse, bird**: each of a body's three moves does what the table above says, each
  with a control (the same scene with the key not pressed). The bird's talons land from a level
  pass flown by hand; the dive-bomb from a dive the script flies. The Meteor slam is flown once
  alone to learn where the wizard comes down (it keeps the bird's pace now, some 30 m on), and
  the pack is stood there for the fall without G (nothing hurt) and with it (all three killed).
- **wolves, bear, eagle**: each warns for at least its wind-up before it lands, lands only on a
  player still there, a pack rings and takes turns.
- **the dodge against a foe that strikes** (in `bear` and `eagle`): X pressed as the bear's paw
  comes down, by the wizard and by the horse: the blow is dealt, turned to nothing by the dodge
  (one dodge paid for, nothing taken), and the control is the same bear's next blow with no key,
  which lands for 28. The bird rolls (X) as an eagle's stoop arrives and takes nothing; the
  control is the same roll pressed when the stoop is still 46 m off, whose 0.42 s is spent before
  the blow, and the eagle strikes for 18. A bolt at the bear, spent by the blow it has just
  struck, takes half as much again (20 for 13).
- **sky**: a rake from out of reach is answered, and the same pass without the button is not.
- **table**: the fights above; each body kills a wolf, a pack and a bear, and each is hurt by its
  foes (their blows alone are counted, not the calm game's wounds); the bird kills an eagle and
  is hurt by it; nothing unwarned.
- **hold**: a bear killed 300 m off by no one does not hold the world; the same death 30 m off
  does, and so does the same death 300 m off by the player's own blow. No key makes a storm, so
  this section deals its deaths by calling `combat.damage()` from the page. It proves the death
  of something big; the same rule for a heavy blow is the same line of code and is not proved
  apart.
- **hud**: the player's health and the foe's are on the screen and move.
- **director**: calm, an omen before anything stands there, a fight won by the hand, calm again;
  and the third fight, another wizard, is sent the same way.
- **rival**: it shows each cast before it lets it go (0.9 s was the soonest), its casts hurt,
  nothing of it takes more than a third of the player's health in one touch (27 the hardest),
  the wizard's hand that wards beats it and is hurt doing it, and it takes wing after a bird and
  shows its casts there too (two shown, two let go, the sooner 0.6 s after; six feathers landed
  on the bird for 4 each). `COMBAT_RIVAL_FIGHTS=1` also prints the wizard's plain hand, the
  horse's and the bird's fights with it.

**Kills by real keys against a foe that fights back.** All three bodies: in the table every
kill is made by the hand on the keys and the mouse, against foes that are winding up and
striking the whole time. The wizard and the horse each kill a bear that lands a blow on them and
an eagle that lands its stoop; the bird kills an eagle that has struck it, and kills a bear
while the eagles sent in answer strike it. The packs strike too, but in this run the hands got
through them untouched; that a wolf's bite lands is proved in `wolves` and `wizard`.

**What can hurt the bird.** Eagles (the calm game's own stoop made a warned foe, the sky's
answer to a bird that strikes from out of reach, and the director's eagles for one high on the
wing), and a rival wizard that has taken wing after it: in the final run six of its feathers landed on
the bird for 4 each; its talons were shown and let go there but did not land.

## What does not work, or was left out

- **One rival, one way.** There is one rival wizard in the waves, not the two, the wizard with
  wolves, or the wizard in the sky that the builder's table had: only the single fight on foot is
  proved won, by one hand (the wizard's that wards), and it is the third fight every player
  meets. The horse loses to it (above). When a horse does
  connect it can kill it inside a second: the charge throws it (25), and a rival in the air (1.5
  times) that is also spent (1.3 times) takes 51 from the hooves and 66 from the rear kick. The
  two multipliers together want a cap. A rival wards 3 bolts in 10 (it was 5, and bolting it cost
  the thrower more than the rival).
- **Nothing was retuned for the merged controls.** The numbers are those found before the dodge,
  the blink and the mouse-turned eye existed. With them the wizard breaks a pack and a bear in
  under 9 s and the horse now does the same; if a body is too strong it is the wizard, and the
  dodge makes every body safer than the table (whose hand does not use X on the ground) shows.
  A change wants its own round of fights.
- **The horse's Charge runs on** for 3.4 s whatever the reins say, and the run itself only ever
  gains, so a horse fights close only by letting go of the keys (see "What the hand is").
- **Bird against bear is long** (20 s and more), because the sky answers. It is the wrong body
  for it by design, but nothing tells the player so.
- **X on the ground is proved, not fought with.** The dodge turning a bear's blow is proved for
  the wizard and the horse in scenes of their own; the table's hands do not use it, nor the
  blink, nor a change of body. The bonus for changing body and the Meteor slam out of a dive are
  each proved alone (sections `wizard`, `bird`), not as a fight won that way.
- **A rival's casts are not blows a dodge is timed against.** They are told as `windup` and
  `strike` so the eye frames a rival, but the time given is when the cast is let go, not when a
  bolt arrives; a bolt in the air is dodged by eye, or warded.
- **The eagle's warning has lost its line.** The thin line from a hanging eagle to its mark was
  drawn with `fx.arc`, which is now a lightning bolt with thunder and a kick of the eye, so it
  was taken out. The ring and the light on the eagle, its cry, the HUD and the arrow at the edge
  of the picture remain.
- **Heavy blows are impact frames now.** A blast marked heavy (the slam, the dive-bomb, the
  third hoof) goes through the foundation's `S.blast()`, which strikes the frame to black and
  white for 5 ticks. It is the effects track's; it was seen here only in the check's stills
  ("lands"), where it is all that can be seen, and not judged in motion.
- **The horse has no rearing pose.** The third hoof blow and the rear kick are shown by dust,
  ring, light and the freeze, not by the horse's body.
- **Wolves live by where a page opens** (seed 42): a wizard who only stands there is found
  (they notice at 95 m) and killed in about 23 s. That is the living world's pack and it warns,
  but it is the first thing a new player meets.
- No combos beyond the third-in-a-row, and no PvP.

## Asked of others

Nothing here blocked the work; each was worked around inside the track's own files.

| File | What | Why |
|---|---|---|
| `docs/unbound.md` ("What is there now") | It says one attack each, that the talons reach 15 m and the ground only from under 8 m, that "a kill from a pass flown by hand is not proved", and that "No foe of Unbound's can reach the bird yet". | Each body now has three moves (G and Y are bound), the talons stoop to 46 m and the level pass is proved, and eagles and a rival on the wing fight the bird. |
| `docs/unbound.md` (`combat.damage`) | "a freeze if heavy or a kill" | It is now: heavy, or the kill of something of 150 health or more, and only for a blow the player dealt or took or one within 60 m of them. |
| `docs/unbound.md` (`combat` section) | `combat.adopt(native) -> c` makes one animal a combatant at once (they were only made so at the life sim's next step, so something just spawned could not be hit). `combat.of(x)` now also answers for something that is already a combatant (a rival's body). A guard (`c.block(hit)`) may return `{ steady: true }`: the blow lands but does not stagger. `NATIVE_HP` is wolf 70, bear 400, eagle 80. New events: `combat:slipped { c, foe }` when a foe's blow comes in the safe moment of a dodge; `windup` and `strike` from a rival carry `rival` and no `foe`. | Other tracks that spawn animals to be hit, read health, or listen for blows should know. |
| `docs/unbound.md` (track table) | Track 2's row lists eagles and a landing bird attack as not done. | They are done. |
| `docs/unbound/controls.md` (track 3) | "Nothing of Unbound's can reach the bird yet", and the roll proved against a post. | Eagles and a rival on the wing strike the bird, both send `windup { c, lands }` and `strike { c }`, and the roll (X) is proved against a stooping eagle in `tools/unbound/combat.mjs` (section `eagle`), with a roll made too soon as its control. |
| `src/sim/mount.js` (the base game's horse, so a matter for track 3's `services/player.js` to answer under the flag) | The horse's run only gains while any key is held, and there is no top. | Close fighting on hooves is hard to do by hand: see "What the hand is". A rein that turns without spurring, or a top to the pace near a foe, would mend it. |
| `src/unbound/services/blast.js` (foundation) | A heavy blast holds the world 8 ticks and strikes an impact frame wherever it falls, with no test of who threw it or how far off. | The combat service's own hold is now only for what the player dealt, took or stood within 60 m of. If the living world's storms come to strike through a heavy `S.blast()`, the far freeze track 7 reported comes back by this door. |
| `src/unbound/services/player.js` | The wound for being "seized" by the calm game (26, kind `seized`) has no warning. Combat keeps its own wolves, bears and eagles from ever causing it, but the Sleeper's eye still does (`traveller.seize('eye')` in `src/app/events.js`), and so would a stampede or a fire. | "Nothing kills without a warning" holds (it never takes the last of the health), but it is the one hurt in Unbound that cannot be read. |
| `src/unbound/services/player.js` (track 3) | Combat reads `player.legs.man.state.onGround` to know the wizard is in the air. | A named `player.airborne` would be safer than reaching into the body. (The read of the bird's `spinDir` is gone: the dodge's paid safe time is the rule now.) |
| `src/unbound/fx/index.js` (track 4) | `fx.arc` cannot draw a quiet line: at any power it flashes, zaps and kicks the eye. | The eagle's warning line and the talons' line were taken out for it. A `quiet` option would bring them back. |
| The controls' line of keys at the foot of the picture (track 3) | In two of the check's pictures (`combat-bear-open`, `combat-hud-warning`) the body is the wizard and the line still reads the horse's keys ("W run, ever faster · Shift spur ..."); in others it reads the wizard's. Both scenes come to the wizard from a horse on a stepped page. | It may only be late on a stepped page, but it is worth a look: it tells a player the wrong keys. |
| The horse's drawing (track 3 or the art track) | A rearing pose and a kick pose that combat can ask for (`combat.pose` exists for animals, nothing for the player's horse). | The rearing slam and the rear kick have no body language. |
