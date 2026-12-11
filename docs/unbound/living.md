# Unbound, track 7: the living world

Under `?unbound=1` the world does things of its own and answers what the player does. Without the
flag none of this is loaded and the calm game is what it was (`tools/hunt-parity.mjs` says so).

Code: `src/unbound/living/`. Check: `tools/unbound/living.mjs` (`npm run check:unbound -- --only living`).

## What it does

**Storms that travel.** A storm is a place, not a state of the whole sky: a cell with a middle, a
reach and a way it is going, carried on the world's one wind (to the south-east). Far off it is a
tower of cloud with fire inside it (`skymass.js`, a veil marched like the game's own clouds). As it
comes over, the sky darkens and the rain comes by how deep under it the player stands
(`src/world/weather.js`, `ruled`). Its bolts fall on the land under it: high ground and standing
timber for choice, and now and then a player who stands out in the open or flies under it.

**Every bolt is warned of.** A bolt is handed to `hazards.warn()` and lands when its warning is
over; there is no other way here to land a blow. The mark is two rings on the ground (or about the
bird) and a rising light for 1.8 s, and a line and a sound when it is meant for the player. It
then lands through `S.blast()`: it hurts, throws, fells trees, blackens the ground, can set fire
and sends every animal within 120 m running. It reaches 9 m. A wizard who runs is 12 to 13 m off
by then and takes nothing; one who only walks is about 5 m off and still takes some 55 of the 85.

**Herds answer.** A blast frightens for itself (`S.blast` calls the life sim's `quake`). Added
here: a blow landed in a fight sends the grazing herds within 80 m of it running as one
(`animals.js`, `sim.fright()`). When the fear leaves them they drift together and graze again,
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
- A bolt beside the eye is a thin white broken line and a white frame; it has no glow of its own
  until track 4's `fx.arc` is in.
- The game keeps one fire map 1.5 km across. A bolt within 400 m of the player moves it and so
  always leaves black ground; fires far off then go out. Bolts farther than that, outside the
  map, leave no mark.
- `skymass.js` can also draw a column (ash, smoke); nothing raises one yet, so that half of its
  shader has never been in a picture.
- The director has one act. The falling star, the burning mountain and the herds on the move
  that the first builder's files speak of are not built.
- The cloud veil is dear, and nothing was done about it. Measured at 1600x900 in one headless
  page on the build Mac, both arms alternately (12 rounds of 16 frames each, medians): with only
  the horizon storm in the picture 13.6 ms a frame against 9.2 ms without the veil (4.4 ms, 32% of
  the frame); looking away from it 0.8 ms; under a called storm looking into it 6.9 ms (54%); a
  called storm filling the sky ahead from 3.6 km, 12.2 ms (61%). The horizon storm is there from
  the first frame, so the first figure is paid from the start whenever the player looks north-west.
  It is marched at full size, up to 84 steps a pixel with four light samples each
  (`skymass.js`); half size, or fewer light samples far off, is the place to start.

## Asked of others

1. **Track 2 (combat), `src/unbound/services/combat.js`**: a kill holds the world for 5 ticks
   whoever dealt it (`if (hit.heavy || (killed && target.team !== 'grazer')) time.hitstop(...)`).
   A wolf killed by lightning a kilometre off freezes the player's game for those ticks. Ask: hold
   only for kills by the player, or near the player.
2. **Track 4 (fx)**: this track calls `S.fx.arc?.(from, to, { power, life, colour })`,
   `S.fx.column?.(at, { radius, height, life, kind: 'smoke', rise, cap })` and
   `S.fx.fire?.(at, { radius, life, power })`. None exists on this branch, so that path has never
   run here: with `fx.arc` present the storm draws no bolt and plays no thunder of its own, and
   expects the arc to bring both. Please check the first merge by eye. A ground mark that does not
   need the fire map (a decal) would also fix the third weakness above.
3. **Lead (foundation), `S.blast`**: `life.quake()` under a blast frightens wolves, bears and birds
   as well as herds, every one within 120 m, and `S.blast` skips scorch and fire only for water,
   not for rain. Both are fine for a bolt; said here in case a spell wants otherwise.
4. **Lead, the foundation check**: a fallen player rises as the bird and flies on in a straight
   line. Any long stepped stretch in which the player can die ends kilometres away; this track's
   long row stands the player on held ground for that reason.
