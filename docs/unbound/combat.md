# Unbound: combat (track 2)

Who fights, how they hit, and what the player sees of it. The code is `src/unbound/combat/**`
and `src/unbound/services/combat.js`; every number is in `src/unbound/combat/tune.js`; the check
is `tools/unbound/combat.mjs`.

## The three bodies

The left button attacks, **G** is the heavy move and **Y** the special one. What each is depends
on the body. Changing body in a fight is part of it: the first blow inside 0.75 s of a change is
half as hard again, and the run of hits (each hit in a run makes the next 3.5 % harder, to 25 %)
is kept across bodies.

| Body | Left button | G | Y |
|---|---|---|---|
| **Bird** (1) | **Talons.** Near (16 m), a rake of everything ahead of the beak. Farther (to 46 m), a stoop of the talons at the one foe nearest the line of flight, below and ahead, so that a level pass flown by hand lands. Harder the faster the bird (23 + 0.42 a m/s, 62 at most). The third in a row lifts and throws. | In level flight the **Gale**: the wings beaten down, 12 to everything in a cone 38 m long, thrown 18 m/s. In a dive (nose under about 14 degrees down) the **Dive-bomb** is armed and goes off where the bird meets the ground or a foe: 22 + 0.55 a m/s, 78 at most, 15 m wide, and the bird is thrown back up off it. | **Feather storm**: six feathers of 8 that find their own marks to 85 m. 5.5 s. |
| **Horse** (2) | **Hooves**: 27 to everything in a round 4.6 m just ahead. The third in a row is the whole horse, a rearing slam 6.8 m wide of 46, and the world is held still for it. | **Charge**: 3.4 s flat out whatever the reins say. It takes 40 % of a blow, cannot be staggered, and whatever it meets takes 12 + 0.8 a m/s (40 at most) and is thrown aside. 5.5 s. At a gallop with no key at all it rides down what it meets (6 + 0.5 a m/s, 26 at most). | **Rear kick**: both hind hooves, 34 to what is behind, thrown 24 m/s. Wolves flank; this is for them. 2.2 s. |
| **Wizard** (3) | **Bolt**: 13 along the way the eye looks, bent toward what is nearest the middle of the picture, and found for you in the sky over it. Every third is a lance of 22 that goes through all it meets. **Held**, an **Arc orb** gathers (0.3 s to 1.15 s) and bursts where it lands: 22 to 54, 5 to 9.5 m wide. | On the ground the **Shock nova**: 18 to everything within 6.2 m, thrown up 13 m/s. 2.6 s. In the air (a jump, or a fall after leaving the bird) the **Meteor slam**: the fall is made a blow, 26 + 2.2 a metre fallen, 90 at most, to 17 m wide. | **Ward**, held (1.8 s of it, coming back at half that). It takes three quarters of a blow and all of a bolt. Raised inside 0.24 s of the blow it turns the blow on whoever struck (1.5 times) and a bolt back at whoever threw it. |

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
| **Eagle** | 80 | It climbs over the player, hangs there, cries, and stoops at 72 m/s, leading its mark (18). Against the bird: a roll (Q) or a hard turn leaves it going past. Against what walks it wheels lower and closer. On the wing it is hard to catch: until its stoop is spent it takes 40 % of a blow. | 0.9 s | Spent, it is slow, straight and low for 2.0 s (3.2 s and all but on the ground after striking at something that walks) and takes 1.5 times. |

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
it takes wing after you (2.6 s), and rakes and throws feathers there, each shown first. It is
the director's third fight.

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
heavy blow (9 ticks) and for the death of something big (150 health or more: 5 ticks). It was
"heavy or any kill" in the foundation; killing wolves froze the picture too often to read a
pack fight. Foes do not mend during a fight (the living world mends its animals slowly; a bear
of 400 got back 1.7 a second and a horse that dealt 454 to it still lost).

## How the numbers were arrived at

`tools/unbound/combat.mjs` has a hand that fights (section `table`). It reads where things are
and touches nothing but keys and the mouse button: A and D to turn, W and Shift to ride, W and S
on the wing, and the three moves when they would reach. Each body fights a wolf, a pack of
three, a bear and an eagle, once by a plain hand and once by a hand that also wards (wizard) and
rolls (bird). The first table had wolves dying in 0.7 s and a bear in 1.7 s to a wizard dealing
93 a second; the horse dealing 454 to a bear and losing; the wizard and the horse falling to a
lone eagle they could not reach; the bird taking nothing from anything. The numbers in `tune.js`
are what came of fighting those until the table read as below.

Seconds are from the first blow or wind-up to the end. "Taken" is of the player's 100.

| Body | Foe | Plain hand | Wards / rolls |
|---|---|---|---|
| Wizard | wolf | 2.3 s, 0 taken | 2.3 s, 0 |
| Wizard | three wolves | 4.4 s, 13 taken | 4.9 s, 0 |
| Wizard | bear | 8.4 s, 60 taken | 8.3 s, 32 |
| Wizard | eagle | 3.3 s, 18 taken | 2.7 s, 0 |
| Wizard | rival wizard | 43.5 s, 117 taken | 8.1 s, 62 |
| Horse | wolf | 2.6 s, 0 taken | (the same hand again) 1.6 s, 0 |
| Horse | three wolves | 0.3 s, 0 taken | 13.3 s, 51 |
| Horse | bear | 26.6 s, 94 taken | 29.1 s, 94 |
| Horse | eagle | 2.0 s, 18 taken | 15.6 s, 54 |
| Horse | rival wizard | | fell in 43.7 s, 163 dealt of 170 |
| Bird | wolf | one pass, 0 taken | one pass, 0 |
| Bird | three wolves | 19.1 s, 18 taken | 7.4 s, 0 |
| Bird | bear | 30.0 s, 18 taken | 29.3 s, 0 |
| Bird | eagle | 6.9 s, 36 taken | 9.6 s, 0 |
| Bird | rival wizard | | 5.9 s, 0 |

Read plainly:

- **The wizard is the strongest body.** It breaks a pack in under 5 s and a bear in 8, and the
  bear is the only thing that costs it much (60 by a plain hand, 32 with the ward). If one body
  is too good, it is this one.
- **The horse is uneven.** It has no ward, so its second column is the same hand again, and the
  two columns show its spread: a pack ridden through at a gallop is broken in 0.3 s, and the same
  pack met standing takes 13 s and 51 health. Against a bear it wins, barely (94 of 100 taken).
  It loses to the rival wizard, who will not stand to be struck: that one is for another body.
- **The bird** kills a lone wolf in one pass that spends its feather storm (48) and one rake
  (22), so its time reads as nothing. Everything bigger takes it 20 to 40 s, because the sky
  answers. Across tunings its fight with a bear has run from 16 s to 96 s.
- **The rival** is a fight for the ward: the hand that wards wins in 8 s and takes 62; the plain
  hand wins too, but in 43 s, taking 117. That is more than a whole bar: health comes back at 2.5
  a second once nothing has hurt the player for 7 s (`FLOW.mend`), and the rival's rests are long
  enough for it. The hardest single touch in either was 30. The horse's and the bird's rows with
  it are printed only when asked for, and they depend on what was fought before them on the same
  page (the check is stepped and seeded, so the same run always gives the same rows): with only
  the wizard's duel before them the horse fell in 24 s having dealt 76 and the bird won in 38 s;
  with the plain-hand duel added before them the horse fell in 44 s having dealt 163 and the
  bird won in 6 s. Read them as "the horse loses, the bird wins", not as times.
- A pack counts as beaten when it breaks (two of three dead, the last running).
- In all 24 fights nothing hurt the player that had not warned at least 0.4 s before.

**What the hand is, and is not.** On foot and on hooves A and D turn the eye, and the body
follows the eye only when it moves. The wizard's hand aims by the eye (a bolt goes where the eye
looks). The horse's hand steers by where the body points and stands to trade blows once it is
close. Two things were learned late and are worth knowing:

- Until late in the work the wizard's hand measured its aim against its body, which does not turn
  while it stands, so it threw most bolts wide. Those tables (wizard against a pack: 19 s and 99
  taken) were what the wizard's numbers were tuned from. With the eye aimed the same numbers give
  the wizard column above. Nothing was retuned after: the wizard may now be a notch too strong.
- A horse's hand that steers by the eye and never stands rides through and round instead: the
  bear then takes 95 to 128 s and the horse takes almost nothing. Most of that is the Charge,
  which runs on for 3.4 s whatever the reins say and carries the horse 60 m and more past what
  it struck (the horse reaches 40 m/s downhill).
- A player has a mouse, which turns the eye far faster than A and D. The hand has only the keys.

## What is proved, and how

`node tools/unbound-check.mjs --only combat --out <dir>` (sections can be picked with
`COMBAT_ONLY=smoke,wizard,horse,bird,wolves,bear,eagle,sky,table,hud,director,rival`). Real keys
and mouse, a control for every claim.

- **smoke**: every move of every body, pressed.
- **wizard, horse, bird**: each of a body's three moves does what the table above says, each
  with a control (the same scene with the key not pressed). The bird's talons land from a level
  pass flown by hand; the dive-bomb from a dive the script flies.
- **wolves, bear, eagle**: each warns for at least its wind-up before it lands, lands only on a
  player still there, a pack rings and takes turns, the bear is open after its slam, the eagle's
  stoop strikes a bird that flies straight and misses one that rolls.
- **sky**: a rake from out of reach is answered, and the same pass without the button is not.
- **table**: the fights above; each body kills a wolf, a pack and a bear and is hurt; the bird
  kills an eagle and is hurt by it; nothing unwarned.
- **hud**: the player's health and the foe's are on the screen and move.
- **director**: calm, an omen before anything stands there, a fight won by the hand, calm again;
  and the third fight, another wizard, is sent the same way.
- **rival**: it shows each cast before it lets it go (0.9 s was the soonest), its casts hurt,
  nothing of it takes more than a third of the player's health in one touch (27 the hardest
  against a wizard who stands, 30 in the duel), the wizard's hand that wards beats it and is
  hurt doing it, and it takes wing after a bird and shows its casts there too (two shown, two
  let go, the sooner 0.6 s after; a rake landed for 25). `COMBAT_RIVAL_FIGHTS=1` also prints the
  wizard's plain hand, the horse's and the bird's fights with it.

## What does not work, or was left out

- **One rival, one way.** There is one rival wizard in the waves, not the two, the wizard with
  wolves, or the wizard in the sky that the builder's table had: only the single fight on foot is
  proved won, by one hand (the wizard's that wards), and it is the third fight every player
  meets. The horse loses to it (above). When a horse does
  connect it can kill it inside a second: the charge throws it (25), and a rival in the air (1.5
  times) that is also spent (1.3 times) takes 51 from the hooves and 66 from the rear kick. The
  two multipliers together want a cap. A rival wards 3 bolts in 10 (it was 5, and bolting it cost
  the thrower more than the rival).
- **The wizard may be a notch too strong**, and the horse's Charge runs on too long to be a
  fluid move (both under "What the hand is", above). Neither was changed: they were found after
  the last tuning pass, and a change wants its own round of fights.
- **Bird against bear is long and uneven** (see the table's notes). It is the wrong body for it
  by design, but nothing tells the player so.
- **The table's ward/roll hand is a simple one.** It wards a blow about to land and rolls out of
  a stoop; it does not turn bolts back, dodge (the dodge is track 3's), or change body.
- **Changing body mid-fight is not in the table.** The bonus for it and the Meteor slam out of a
  dive are each proved alone (sections `wizard`, `bird`), not as a fight won that way.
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
| `docs/unbound.md` ("What is there now", about lines 43 to 52) | It says one attack each, that the talons reach 15 m and the ground only from under 8 m, that "a kill from a pass flown by hand is not proved", and that "No foe of Unbound's can reach the bird yet". | Each body now has three moves (G and Y are bound), the talons stoop to 46 m and the level pass is proved, and eagles fight the bird. |
| `docs/unbound.md` (`combat.damage`, about line 290) | "a freeze if heavy or a kill" | It is now: heavy, or the kill of something of 150 health or more. |
| `docs/unbound.md` (`combat` section) | `combat.adopt(native) -> c` is new: it makes one animal a combatant at once (they were only made so at the life sim's next step, so something just spawned could not be hit). A guard (`c.block(hit)`) may now return `{ steady: true }`: the blow lands but does not stagger. `NATIVE_HP` is now wolf 70, bear 400, eagle 80. | Other tracks that spawn animals to be hit, or read health, should know. |
| `docs/unbound.md` (track table, about line 717) | Track 2's row lists eagles and a landing bird attack as not done. | They are done. |
| `src/unbound/services/fx.js` | `fx.wave`, `fx.debris`, `fx.column`, `fx.arc`, `fx.vortex` are called if they exist (`fx.column?.()`); none does. | The orb, the nova, the slam and the omen would use them. They fall back to rings, particles and lights. |
| `src/unbound/services/player.js` | The wound for being "seized" by the calm game (26, kind `seized`) has no warning. Combat now keeps its own wolves, bears and eagles from ever causing it, but the Sleeper's eye still does (`traveller.seize('eye')` in `src/app/events.js`; it struck once in a table fight), and so would a stampede or a fire. | "Nothing kills without a warning" holds (it never takes the last of the health), but it is the one hurt in Unbound that cannot be read. |
| `src/unbound/services/player.js` (track 3) | Combat reads `S.game.flight.state.spinDir` to know the bird is rolling (a roll slips an eagle's stoop), and `player.legs.man.state.onGround` to know the wizard is in the air. | A named `player.rolling` / `player.airborne` would be safer than reaching into the bodies. |
| The horse's drawing (track 3 or the art track) | A rearing pose and a kick pose that combat can ask for (`combat.pose` exists for animals, nothing for the player's horse). | The rearing slam and the rear kick have no body language. |
