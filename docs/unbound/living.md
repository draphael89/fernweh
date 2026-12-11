# Unbound, track 7: the living world

Under `?unbound=1` the world does things of its own and answers what the player does. Without the
flag none of this is loaded and the calm game is what it was (`tools/hunt-parity.mjs` says so).

Code: `src/unbound/living/`. Check: `tools/unbound/living.mjs` (`npm run check:unbound -- --only living`).

## What it does

**Storms that travel.** A storm is a place, not a state of the whole sky: a cell with a middle, a
reach and a way it is going, carried on the world's one wind (to the south-east). Far off it is a
tower of cloud with fire inside it (`skymass.js`, a veil marched at half size like the game's own
clouds and joined to the picture by distance; see "What the cloud costs" below). As it
comes over, the sky darkens and the rain comes by how deep under it the player stands
(`src/world/weather.js`, `ruled`). Its bolts fall on the land under it: high ground and standing
timber for choice, and now and then a player who stands out in the open or flies under it.

**Every bolt is warned of.** A bolt is handed to `hazards.warn()` and lands when its warning is
over; there is no other way here to land a blow. The mark is two rings on the ground (or about the
bird) and a rising light for 1.8 s, and a line and a sound when it is meant for the player. It
then lands through `S.blast()`: it hurts, throws, fells trees, blackens the ground, can set fire
and sends every animal within 120 m running. It reaches 9 m. A wizard who runs is 12 to 13 m off
by then and takes nothing; one who only walks is about 5 m off and still takes some 55 of the 85.

**What a bolt is made of.** The line itself is the storm's own (`weather.bolts`, drawn by
`src/render/elements.js`): fine, broken finely within 700 m, and 0.9 m wide near growing to 2.7 m
from 1.4 km off so that it is seen from there. The rest is track 4's: thunder in `S.audio.thunder`
(late by its distance, written to `S.audio.log`), the black mark (`S.fx.scorch` through the blast,
a scar that needs no fire map), flames under their own smoke where the ground caught (`S.fx.fire`)
and smoke alone where it did not (`S.fx.column`). Only a bolt within 400 m of the player leaves
the mark (`STORM.bolt.near`): track 4 keeps 64 scars for the whole world and saves them with it,
and a storm left to itself threw 58 dry bolts farther off than that in 450 s, which would have
pushed the black of the player's own craters out of the list unseen. Track 4's `S.fx.arc` was run in the bolt's place
on 2026-12-11 and looked at from 110 m and 1.4 km: far off it is the stronger, a broad bright
band; near, the band is some 3 m wide and shows the joints of its ribbon as dark notches. So the
storm kept its own line. Track 4's thunder sounds four at once and no more, so bolts that are
only seen to fall beyond the known land are heard once in 7 s at most, and a bolt within 2.6 km
that finds no voice free is heard in the living world's own thunder instead.

**Herds answer.** A blast frightens for itself (`S.blast` calls the life sim's `quake`). Added
here: a blow landed in a fight sends the grazing herds within 80 m of it running as one
(`animals.js`, `sim.fright()`). A blast's own blows are not heard a second time: they were, until
track 1's check showed what came of it (a cataclysm's thirty dead each sent the herds about them
bolting, and aurochs in flight gored a wolf that stood beyond the spell's reach). When the fear leaves them they drift together and graze again,
which is the life sim's own doing.

**A director.** `director.js` paces what happens as calm, omen, spectacle and aftermath, and says
each in a line (`voice.js`). It has one act so far, the storm. It never starts a second storm that
can strike while one is abroad, and it dismisses what is left of a storm when its aftermath begins,
so that a calm is a calm.

**Held ground.** No bolt is aimed at, or picked for, held ground or 54 m about it
(`S.terrain.held`): the journey's places, the wonders, the rings, the Sleeper, the sea's sites.
The wildfire is told the same and will not burn onto it (`src/life/fire.js`, `held`, set only by
this track). K under a storm on held ground is refused, and says so.

## Keys

| key | what |
|---|---|
| `K` | Call a storm down here, now: one is born over the caller, most of the way grown, and whatever storm was abroad is sent away. Under a storm that can strike, K draws its bolt down where the caller stands (marked first, like any other; once every 4 s). |
| `;` | The almanac of what is abroad (top right), shown or put away. |

## Numbers

| what | value | where |
|---|---|---|
| a storm's speed along the wind | 23 to 31 m/s | `STORM.speed` |
| its reach from its middle | 1500 to 2200 m | `STORM.radius` |
| its underside, and its height above that | 1250 m; 4600 to 6200 m | `STORM.base`, `STORM.tall` |
| gathering, full strength, blowing out | 55 s; 150 to 230 s; 80 s (22 s when sent away) | `STORM.gather`, `mature`, `fade`, `dismiss` |
| it strikes once it is this strong | 0.55 of 1 | `STORM.strikes` |
| between bolts | 2.6 to 7 s | `STORM.bolt.every` |
| a bolt's warning | 1.8 s (never under 0.9 s, whoever asks) | `STORM.bolt.warn`, `LEAST` |
| a bolt's reach, damage at its middle, fling | 9 m, 85 of the player's 100, 9 | `STORM.bolt` |
| the chance a bolt is meant for an exposed player | 0.3 (times 0.35 to 1 by how exposed) | `STORM.bolt.aimed` |
| kept clear of held ground | 45 m beyond the bolt's reach | `STORM.bolt.clear` |
| a called storm: born, grown, drawn in | 0.42 of its reach upwind; 0.72 grown; 3.5 s | `STORM.called`, `calledGrown`, `rise` |
| the first minutes' peace | nothing hurts within 320 m of the player for 180 s, unless K was pressed | `GRACE`, `hazards.js` |
| the director's calms | 38 to 56 s the first, 45 to 80 s after | `PACE` |
| a fight is heard by the herds | 80 m, once per 1.5 s per place | `ANIMALS` |
| land cut per minute | none: a bolt digs no crater | |

Measured on seed 42 by the check: left alone on the carving for 450 s the director began storms at
43 s and 367 s with 67 s of calm between, 58 bolts fell, the nearest 133 m from held ground. A
deer herd 90 m from a bolt ran to 199 m and stood together again 28 s later, all seven alive.

## For other tracks

- Bus: `living:omen { id, kind, at, radius, lands, aimed, storm }`, `living:landed { id, kind, at,
  radius, warned, aimed }`, `living:bolt { at, storm, hits, killed, felled, lit, aimed }`,
  `living:storm { id, at, r, phase }`, `living:act { act, phase, at }`, `living:fright { at, ran }`.
- To still the living world in your own check: `__fernweh.debug.unbound.tracks.living.check.hazards.rules.still = true`.
  While it is set the director starts nothing and no new bolt is marked, K's included (the check
  has a row for the first; a bolt already marked still lands).
- Under the flag no fire burns on held ground or within 12 m of it, whoever lit it: a spell's
  fire as well as a bolt's (`fire.fuel()` answers 0 there).
- Everything random is from `S.rng('living…')` and everything timed from `S.time`: with a seed,
  two loads make the same events at the same ticks (the check compares them).
- The summit numbers (lightning from 1650 m, no grazing above 1300 m, land above 900 m) were not
  raised. A storm's bolt lifts its own top to 520 m above the ground it is going to, so it can
  strike high ground without them.

## What was changed outside `src/unbound/living/`

All in files this track owns, and none of it reached without the flag:
`src/life/sim.js` `fright()`; `src/life/fire.js` `held`; `src/life/living.js` `rule()`;
`src/world/weather.js` `ruled`; `src/render/elements.js` (a bolt may say its life, power, top,
width and how finely it is broken; the calm game's bolts say none and are drawn as before, within
the room they always had).

## Known weak

- Overhead, the storm is mostly the sky's own gloom and rain; its tower reads from outside it.
  Its thin edges, seen from below, are soft and a little grainy.
- A bolt beside the eye is a thin white broken line, a light on the ground and a white frame.
  It has no broad glow about the line itself (track 4's arc has, but see above).
- The game keeps one fire map 1.5 km across. A bolt within 400 m of the player moves it, so that
  it can set fire; fires far off then go out. A bolt farther off fells its trees and stands its
  smoke up (within 2.6 km) but leaves no black mark and, outside the map, sets nothing alight:
  fly to where a far bolt fell and the ground is as it was.
- Whether a near bolt's thunder is heard was read from `S.audio.log` and not listened to: in a
  stepped page the game's clock outruns the sound's, track 4's four voices fill, and `heard` is
  false for some. In play the storm's bolts leave about three ringing at once.
- `skymass.js` can also draw a column (ash, smoke); nothing raises one yet, so that half of its
  shader has never been in a picture.
- The director has one act. The falling star, the burning mountain and the herds on the move
  that the first builder's files speak of are not built.

## What the cloud costs

The bars (2026-12-11): no more than 1 ms added to a frame with only a horizon storm in view, no
more than 3 ms under a called storm or with one filling the sky, nothing measurable with none in
view. Measured by `node tools/unbound/living/cost.mjs` at 1600 by 900 in one headless page on the
build Mac, the veil on and off frame by frame in turn, 6 rounds of 60 frames an arm, the mean of
the middle half; the tool's own controls (the veil off against itself, and 1.5 ms of work added to
its draw) say what the numbers are worth. Milliseconds added to a frame:

| the eye | before | after | again | bar | the march, after |
|---|---|---|---|---|---|
| only the horizon storm, in view (3.2 km off) | 3.84 | 0.71 | 0.57 | 1 | 161k rays, 6.2M readings of the noise |
| only the horizon storm, the eye turned from it | 0.42 | -0.12 | -0.04 | 0.2 | none: no pass |
| under a called storm, looking up into it | 11.99 | 1.04 | 0.82 | 3 | 355k rays, 16.6M |
| under a called storm, on foot | 5.02 | 0.70 | 0.69 | 3 | 112k rays, 3.8M |
| a called storm filling the sky, from 3.6 km | 12.14 | 0.94 | 1.89 | 3 | 185k rays, 12.6M |
| a called storm with the eye turned from it | -0.20 | 0.15 | 0.28 | 0.2 | none: no pass |

(Controls: before, a floor of 0.09 ms and the 1.5 ms seen as 1.49; after, 0.10 and 1.79; again,
0.10 and 1.44. The plain frame beside them was 6 to 16 ms. Other sessions were benching on the
Mac throughout, its load between 7 and 32, and the tool refuses to judge when its controls do
not hold: these are the two runs of the veil as it stands that it did judge, and two more were
refused. "After" was taken at commit `3d64263`, whose `skymass.js` is the tip's, byte for byte.
With the eye turned away the veil's `draw()` returns before its first GL call (no target is
sized, cleared or joined), and the check counts no mass and no ray, so what is read there is the
machine: the 0.28 is over its bar of 0.2, the tool called that run a FAIL for it, and it is not
the veil's. With the horizon storm in view the march is asked for a quarter of the pixels it was
at full size, and in those reads the noise half as often in all: 5.0 million readings a frame
from 10.3 million, 53 to a ray from 81.)

How: a storm is held in three upright drums (its rain, its body, its crown); one with no drum in
the picture is left out, and with none left there is no pass. The march goes into a picture of
half the size and only inside the part of it the drums cover, then a join lays it over the whole
one, each texel taking most from the neighbours that were marched as far as the scene lies there
(so a ridge in front of a storm keeps its edge). A ray that meets no drum is done before anything
is fetched. The thin outskirts of a storm's bounds are held empty and the drums drawn in to match;
the empty air inside the bounds is crossed in strides as long as the cloud there falls short;
rain is crossed in a score of strides and shaded by the cloud's shape alone; there are three
strides toward the light and only the nearest reads the small heaps; steps lengthen as less shows
through. The look was held to the same eleven views at the same ticks, old against new, by eye
and by difference: the towers' lumps are a little softer than they were at full size, and the
dark slab overhead is a little paler at its upper edge. The flat disc of the base was not
softened. Lifting the underside toward its rim was tried at two strengths; both rounded a far
tower's foot and both shrank the dark slab overhead to a smaller, paler lens, so it was taken
out again and a far tower still stands on a disc.

The time is not in the track's check, because a time on this Mac cannot be made to hold. What the
check holds instead is counted: `skymass.counting` draws one frame in which each ray writes how
often it read the noise, and `tools/unbound/living.mjs` has rows for no pass at all with no storm
in the picture and for no more than 9 readings to a pixel of the picture with a storm seen whole
and 19 from under it (6.3 to 6.4 and 12.8 to 13.2 today, a little different from run to run;
14 and 23 before the march was thinned). The cost
tool prints the same counts beside its milliseconds and takes `--times n` (the veil drawn n times
a frame, for telling two shaders apart on a busy machine) and `--part march|join` (the join is
under 0.2 ms; the rest is the march).

## Asked of others

1. **Track 2 (combat), `src/unbound/services/combat.js`**: a kill holds the world for 5 ticks
   whoever dealt it (`if (hit.heavy || (killed && target.team !== 'grazer')) time.hitstop(...)`).
   A wolf killed by lightning a kilometre off freezes the player's game for those ticks. Ask: hold
   only for kills by the player, or near the player. (The coordinator has this for the combat
   merge; nothing here works around it. Integration's log at `2d1a946` reads as if it is done,
   in `7c5c2d1` and `49b82a5`; that was not tried here. Settled at the merge: `S.blast` holds the
   world only for the player's own blast or one within `max(240 m, 4r)` of them, and the combat
   service only for a blow the player dealt or took or one within 60 m. A storm's bolt that kills
   far off was not tried against either rule.)
2. **Track 4 (fx)**, after running its path (see "What a bolt is made of"):
   - `S.fx.arc` from a cloud to the ground is as wide as it gets whatever its power (read in
     `motes.bolt`: the width goes by the bolt's length and stops at 2.4 m; with its glow it looked
     some 3 m in the picture), and from 110 m the joints of its ribbon show as dark notches. A `width` passed through `arc()` to `motes.bolt()`, and joints that
     meet, would let the storm use it.
   - `S.audio.thunder` gives up when four are sounding. A storm's bolts every few seconds, each
     ringing up to 10 s, fill that; this track rations its far thunder and falls back to its own
     voice. A voice that let the nearest win would be better than either.
   - `S.fx.fire` of radius 5 is right from 40 m; from a kilometre off its lit smoke reads as one
     yellow flame 60 m tall.
   - Scars: 64 are kept for the world, the oldest dropped first, and all are saved. A kind that
     is dropped before the others and not saved would let a far bolt mark the ground. And the
     row "a minute on nothing is left but the scar" in `tools/unbound/fx.mjs` counts every scar
     in the world (`after.scars === 1`); it failed on this branch while far bolts still left
     theirs, and would be safer counting the scars at its own blast.
3. **Track 2 (combat), `tools/unbound/combat.mjs`**, found on a scratch merge of this branch with
   integration at `2d1a946` (this branch itself holds integration only as far as `cc5f60d`): the
   row "G in a dive arms the stoop, and it goes off at the ground" stands four hungry wolves on
   a spot and dives at it. With the herds' hearing on, the herds that heard the check's earlier
   blows have run, the new pack goes after them, and the burst finds none of it within its 15 m
   (0 struck; 3 struck with the hearing turned off in a copy, and 3 on integration alone). The
   row would hold with its pack stood sated or held for the dive. Every other row of the seven
   tracks held on that merge but two of track 6's ("the wizard wounds it with the left button"
   and its control), which fail the same way on integration alone.
3. **Lead (foundation), `S.blast`**: `life.quake()` under a blast frightens wolves, bears and birds
   as well as herds, every one within 120 m, and `S.blast` skips scorch and fire only for water,
   not for rain. Both are fine for a bolt; said here in case a spell wants otherwise.
4. **Lead, the foundation check**: a fallen player rises as the bird and flies on in a straight
   line. Any long stepped stretch in which the player can die ends kilometres away; this track's
   long row stands the player on held ground for that reason.
