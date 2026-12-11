# Track 1, spells: notes

What the track holds, how its parts fit, what it spends, what it proves, and what it asks of
others. The contract is `docs/unbound.md`; this page says only what that page does not.

## What is there

| Key | Spell | What it does | Its edit |
|---|---|---|---|
| `4` | Smite | As the foundation left it: 0.55 s of warning, a 26 m crater | `crater` (4) |
| `5` | Starfall | The day dims and a star stands over the place. Eight lesser stars fall round it, each with its own crater. A breath. Then the great one: a crater 300 m from lip to lip and 64 m deep with a peak in its middle, rays of thrown rock over burnt ground, a ball of fire that climbs into a column of smoke, fires round the rim, rock that glows for a minute | `impact` (5) |
| `6` | Sunder | The ground glows from under and shakes, then opens: a pit, and seven cracks that race out 420 m in six reaches, wandering and forking, fire in them, dust at their tips, the ground between them broken into tilted plates. What stands over a crack as it opens is thrown | `sunder` (6) |
| `7` | Maw | A black ball hangs 64 m over the place with the light bent round it. For 4.6 s it grows and drinks: beasts are dragged in from 300 m and lifted into it, trees go down, the land under it goes a bowlful at a time. It shuts. Then it bursts, and leaves half a sphere 230 m across taken out of the ground, the land about it wound into a spiral | `maw` (7) |
| `8` | Pyre | The ground glows and shakes, then bursts, and a mountain comes up out of it: a cone 920 m across whose lip climbs 360 m in six seconds, fire in its throat, ash going up from it. As it climbs it throws thirteen burning rocks over the country round it, each a blast where it comes down. When it stands, fire runs over the low side of its lip and down its gullies for a minute and a half | `cone` (8) |

Every cataclysm is cast at the ground the eye looks at, from any body, on the ground or on the
wing (not as the dolphin, as Smite is not). One is cast at a time: a second key while one is
still happening says `The land is still breaking`. Each gathers again for 12 to 20 s, and the
spell bar at the foot of the picture shows that draining. A cataclysm is never dropped at its
caster's feet: an eye that looks at ground nearer than the spell's `near` (260 to 600 m) casts it
that far out the same way. The caster is not hurt by their own spell, but the ground they stand
on may go.

Each warns before it hurts (`warn` in its numbers, 1.0 to 1.3 s; Starfall's great blow and the
Maw's burst come later still, at `blow`): a ring closing on the ground, the day dimmed, and its own sign (the star, the glow under
the ground, the ball). Then everything at once, once: the world held for 8 ticks and slowed, the
frame struck, the shake, one sound. The lesser parts of a cataclysm do not hold the world again.

## How it is built

| File | What it is |
|---|---|
| `src/unbound/spells/index.js` | The conductor: keys, Smite, which cataclysm is happening, the check's handles |
| `acts.js` | One cataclysm from key to last change: its moments, its changes to the land one at a time, its blows |
| `air.js` | What is in the air and on the ground that is not the land, kept by age: fireballs, flashes, shells, streaks, bolts, columns, the funnel, the Maw, warnings, fronts, hot rock, the hush |
| `view.js` | One veil, one pass, that draws all of `air.js`. Fire and smoke are walked through in 8 steps as billows cut from the cloud volume; a column in 14 |
| `bar.js` | The spell bar (`hud.panel('spells', 'bottom')`, classes `ub-spells-*`) |
| `starfall.js`, `sunder.js`, `maw.js`, `pyre.js` | One timetable each, and its numbers |
| `src/world/edits.js` | Kinds 5 to 9: GLSL shape and its script twin for each, packing, bounds, save and load |
| `src/world/cleave.js` | `planShape()`: weighs a shape against the sea and the held places |
| `src/unbound/services/terrain.js` | `plan`, `cast`, `reshape`, `stands`, `editOf`, `settled`, `wetAt`, `FULL` |
| `src/unbound/services/blast.js` | `beyond`, `upto`, `wet`, `fright`, `lift` |

A new cataclysm is a file like `starfall.js` and a row in `CATACLYSMS` in `index.js`. The check
picks it up from `check.SPELLS` with no change.

## Land edit kinds

| Number | Kind | Fields (beside `top`, `over`) | Brought on by |
|---|---|---|---|
| 5 | `impact` | `at, r, deep, rim, peak, turn, n, shown, main` | `shown` 1 to `n` (a lesser crater each), then `main` 1 |
| 6 | `sunder` | `at, r, deep, arms, turn, heave, half, grow` | `grow` 0 to 1 |
| 7 | `maw` | `at, r, deep, rim, turn, twist, arms, grow` | `grow` 0 to 1 |
| 8 | `cone` | `at, r, high, throat, turn, gullies, pit, grow` | `grow` 0 to 1 |
| 9 | `scour` | `a, b, half, deep, turn, amp, pits` | Shape and twin are there; no spell casts it yet |

All five are saved and loaded as the older kinds are. A page that goes away in the middle of a
cast finds it finished on the next load (`FINISH` in `edits.js`: every star fallen, `grow` 1),
as rock in the air is found landed.

## The 128 slots

**One slot to a cast, whatever it is made of.** A Starfall is nine changes to the land and one
edit; a Sunder six and one; a Maw five and one; a Pyre nine and one. The edit is cast once with what of it is there
at the outset and brought on in the same slot (`terrain.reshape()`), so a world holds 128
cataclysms and no fewer, shared with the blade and everything else. Nothing of this track cuts
the land unasked: no slot is spent without a key. With a cooldown of 12 s at the least, one
player casting without rest fills an empty world in about 26 minutes. U takes back the last,
whoever cast it, during a cast or after. When the list is full a cataclysm still falls, hurts
and is seen, says `This world can hold no more`, and cuts nothing.

## No hitches

- The cut is weighed on the tick of the key (one GPU read, 130 to 160 ms on the test Mac: this
  is the one stall, and it is under the warning's first frame), never on the tick a blow lands.
- A change to the land is made only when the land has finished the last (`terrain.settled`), so
  no tick remakes the ground twice. A change that touches part of a shape refreshes only that part.
- A great blow is dealt as a front: its middle at once, the rest as rings over about a second,
  each ring a blast that fells and hurts only its own band.
- The veil's shader is built at its first draw, on one texel, when the mode starts.
- Measured stepping 4 ticks at a time on a busy machine: a mean of 8 to 12 ms and a worst of
  42 to 84 ms through a whole cast. Other builders were running; the numbers are a bound, not a benchmark.

## Held ground and the sea

- A place held on the ground (the journey, the wonders, the Sleeper, the sea sites) refuses a
  cataclysm if its round comes within the shape's whole reach at all. Nothing is cast, nothing is
  spent, and the reason is said. This is stricter than the blade's rule, on purpose: the
  planner's samples are 20 m apart and a crack is narrower than that. A ring in the air is asked
  by height, with the ground the shape raises.
- The sea: no floor is let nearer the sea than `CRATER.dry` (1.5 m). A shape that would go lower
  is made shallower, every digging part of it together (`share`), and refused under 30% of its
  depth. The ground between the planner's samples is taken to lie as low as the lowest
  neighbouring sample less 1 m, and a sundering is taken to dig its whole depth wherever it digs
  at all. Where the ground is already at the line, nothing is dug.

## What the check proves

`node tools/unbound-check.mjs --only spells --out <dir>` (`tools/unbound/spells.mjs`), with the
keys themselves on seed 42, for every cataclysm in `check.SPELLS`:

- the spell bar is on the screen and says what is held and what is being cast;
- cast from a body of its own (Starfall from the bird 246 m up, Sunder from the horse, Maw from
  the wizard): a warning first, with nothing cut and nothing hurt until its `warn`;
- then one slot more in the list, and at 60 places the land the GPU made is the planner's own
  copy of the shape (within 0.5 m; it comes out at 0);
- no two changes to the land in one tick;
- the wolf in its middle dead. Control: a wolf 1.2 radii off lost nothing;
- a held place under its edge: refused, the reason on the screen, list and 24 heights
  unchanged, nothing spent. Control: the same cast on open ground cut;
- on ground 56 m above the sea: shallowed, and the lowest of 2401 places is over the line;
- U while Starfall is happening takes its cut back and the rest of it cuts nothing;
- loaded again: every finished cut is where it was left (60 heights each), and each one broken
  off as soon as its first change was in the land is there finished, the shape its numbers say.

## What is not there

- **Tempest** (the tornado and its lightning). Its land shape (`scour`), script twin, funnel
  and bolts are in the files and are not cast by anything. `9` and `0` do nothing.
- Pyre rises only from land. Its shape could stand in a shallow sea (the planner allows it), but
  every cataclysm refuses a look at the water, and nothing here has been tried there.
- Trees are felled only where the game keeps trunks (near the player): a cataclysm cast a
  kilometre off clears the ground it cuts but does not lay the forest round it flat.
- The Maw does not swallow rock that other spells have thrown, and does not drag the player.
- Nothing here cuts the sea or the sky.
- A full world is handled (the spell falls, nothing is cut) but the check does not fill a world
  to prove it.
- No sounds of its own: it plays the game's charge, bolt, thud and thunder.

## Asked of others

- **Lead, `docs/unbound.md`**: the land-edit table's row `5 to 9 | free` to become the five rows
  above; the key table to give `5` Starfall, `6` Sunder, `7` Maw (and leave `8` `9` `0` to
  spells); the terrain service's list to name `plan`, `cast`, `reshape`, `stands`, `editOf`,
  `settled`, `wetAt`, `FULL`, and `S.blast`'s to name `beyond`, `upto`, `wet`, `fright`, `lift`;
  the HUD panels to list `spells` at `bottom`.
- **Track 4, effects**: these are called where they exist and skipped where they do not
  (`S.fx.debris?.(…)`): `debris`, `column`, `fire`, `wave`, `vortex`, with the arguments the
  brief gave. `arc` is not called yet. A heavy blast's own flash (`fx.impact`) and its scorch
  disc are track 4's; Sunder and the Maw pass `scorch: false` because a 300 m black disc hid
  what they do to the land.
- **Track 7, living**: `plants.trunksNear()` answers only near the player, which is why a far
  cataclysm fells nothing. A way to fell by place, wherever it is, would let the forest go flat
  round a far crater.
- **Lead, `tools/unbound-check.mjs`**: nothing. The foundation's Smite claims are untouched and
  hold.
