# The world calls you on

Chosen on 3 December: rung 2 of the ladder. Really for: seeing something from far off,
wanting it, getting there in one flowing motion, and arriving at a question that leads you
onward. "Before" is commit `001a2e9`.
Targets were written before building; what happened is in [How it came out](#how-it-came-out).

## What was measured before (10 minutes of game time, worlds 42, 7, 11)

| | wanderer (floor) | sight-led bot (nearer a newcomer) |
|---|---|---|
| payoffs | 6 | 13 |
| median gap between payoffs | 91 s | 31 s |
| longest gap | 212 s mean, 260 max | 148 s mean, 216 max |
| wonders found | 0 | 3.3 |
| something unfound in view | 22% of the time | 30% of the time |

Measured again with the final judges on the unseen worlds 101, 202, 303 (`tools/explore.mjs`,
ranges from `tools/readable.mjs`: arches, trees and isles read to 6.5 km, spires 4 km,
carvings 1.7 km, stones not even at 150 m): something in view 52% (48, 64, 45), 13 of 17
samples showing on screen, median gap 36 s (worst 44), longest 85 s, 12 to 18 payoffs. The
30% above used ranges I had guessed; wonders read far further than I assumed.

Old build on the other bars: `tools/smooth.mjs` fails every row (cliffs 35.5 m/s in a tick,
view 817°/s, rings 46 m/s, 25 of 42 requests to set down refused, calm has no effect);
`tools/journey.mjs` ridge energy gained in 12 s is 6 m, and mean luma at the stone is 52.1
(so the bar is at least 78).

Correction (found while building): the "sank 8 m into a hillside and popped out" figure
below came from my probe starting the bird inside the hill (ground 94.5 m there, start 40 m),
not from flight. The cliff, ring, refusal and horse figures stand. The regression scene in
`tools/smooth.mjs` now starts 8 m above the ground.

Motion: a cliff took 35 m/s in one tick; skimming, the bird sank 8 m into a hillside and was
put back in one tick (view turned about 30° in a frame); a ring adds 46 m/s in one tick.

## Targets (written before building; do not move them)

Judged on places and worlds not used while building: worlds 101, 202, 303 for exploring
(the old build is measured on them now; the new build touches them once, at the end); the
held-out scenes in `tools/smooth.mjs`, generated from a seed. Takeoff and landing handoffs are
excluded as exactly 90 ticks (0.75 s) after a change of shape, and nothing else.

| Claim | Bar | Judge | Control that must fail |
|---|---|---|---|
| Motion never snaps | outside takeoff and landing handoffs, no tick changes speed by more than 1.5 m/s (for the horse, which has no top speed, 1.5 m/s or 2% of the speed it has, and the tick it runs into something is its own); the view never turns faster than 360°/s; the bird is never more than 0.1 m under ground or water surface it cannot enter | `tools/smooth.mjs` | the old build |
| You can set down from anywhere | no refusal from 40 random places and heights over any world surface | `tools/smooth.mjs` | the old build |
| Skill makes flow | a bot flying low and close builds more than twice the mean flow of one flying high and straight, and at least 0.3; full flow raises the top speed of a level sprint by 10 to 35% | `tools/flow.mjs` | with flow off both bots read zero and the sprint gains nothing (this control was reworded before building: a low flier is faster from the skim itself, so "same speeds" could never hold) |
| There is something to head for | an unfound place or its sign is in view at least 80% of the time (in front, in range, not behind land). The range of each kind is measured, not chosen: the farthest clear-sight distance at which hiding it changes at least 60 pixels of a 960×540 frame, a pixel counting when a channel changes by 12 or more. At least 80% of a sample of "in view" moments must pass the same test | `tools/readable.mjs`, `tools/explore.mjs` | the same frame twice must change 0 pixels; with signs and new places off, in view under 50% |
| The world pays you | median gap between payoffs at most 20 s, longest at most 60 s, for the sight-led bot. A payoff is a first visit to a place, a ring chain, a witnessed story, a sign in the sky, the eye, or a constellation completed; never flow chimes, refusals or hints | `tools/explore.mjs` | the old build |
| One thing leads to the next | after a first visit, a light leaves toward another unfound place, and a bot that only follows that light reaches it in at least 3 of 4 tries | `tools/explore.mjs` | with the light off it does not |
| The ridge lifts you, visibly | over the first 12 s of the ridge pass with wings still, energy height (height + speed²/31) rises at least 20 m with the wind and less than 5 m without; leaves or birds rising there are visible in the approach frames | `tools/journey.mjs`, fresh reviewer | wind off |
| The opening invites | from the first view and in the first 30 s, a fresh reviewer names something they would fly toward, and prefers the new opening to the old unlabeled | fresh-context subagent | identical pair called identical |
| The grove is not dark | mean luma of the journey's frame at the stone at least 1.5× the old build's; got by a slower day, not a new start hour (the waking place depends on the starting sun) | `tools/journey.mjs` | the old build |
| Calm mode | with `?calm=1` (or the system's reduced-motion setting), measured on the camera the renderer is given: no shake (view direction free of tick-to-tick jitter over 0.05°) and no field-of-view jump over 0.01 rad in a tick, through a surge, a hit and a fast skim; and on hooves at a run the picture is not bent at all (the bend the renderer is given is exactly 0) | `tools/smooth.mjs` | without it, all three appear |
| It stays affordable | signs, juice and flow together cost at most 1.5 ms median at 2429×1366, alternated on and off in one session, in three scenes | `tools/signs-cost.mjs` | – |
| Nothing regressed | `check.mjs` 7/7 (same seed gives the same frame), `gait.mjs`, `journey.mjs` all bars, `wind.mjs`, `speed.mjs`; ecology and story judges if the simulation changes | | |

Fresh reviewers are the same model as the builders and see the session's git status, which
can hint which side is newer; they are told to read only the images. Five unfamiliar players
(`docs/playtest.md`) remain the only judge of wanderlust.

## Design

### Calls: places and their signs

Every place worth reaching casts a sign that reads from far off, and none of it is a marker:
it is weather, birds and light.

| Place | New? | Sign from far | Up close | What arriving gives |
|---|---|---|---|---|
| Wonders (arch, mother tree, drifting isles, spire) | no | a tall wheel of pale birds above | – | as now |
| Standing stones | no | a thin shaft of light falling from the sky | fades out within 120 m | as now (read it) |
| Hill carvings | no | a slow ring of gold motes rising | fades within 150 m | as now |
| **Breath** (thermal garden) | yes | a spiralling column of leaves and petals | whirl around you | rides you hundreds of metres up |
| **Spout** (geyser or sea blowhole) | yes | a white plume every few seconds | spray | flying or leaping into it throws you high |
| **Wisp** | yes | a bright wandering light | darts ahead leaving a trail of motes | following it through the trail chimes a rising scale and ends somewhere worth seeing |
| **Choir** (ring of small singing stones) | yes | soft blue motes pulsing in a ring | stones | passing fast rings each stone in turn |

New places are laid deterministically from the seed over the land, dense enough that in most
directions at least one sign is within a few kilometres, and never in the ground. Signs are
soft, move slowly, fade with nearness so the place takes over, and do not light the whole
sky: keep the big skyline quiet.

### The thread

A first visit to any place (old or new) sends a small light from it toward another unfound
place; it travels slowly enough to follow, and following it keeps your flow. Each first
visit also sets a star: found places gather into constellations of seven (a heron, a
horse, an eye), shown faintly in the sky and in the journal. When the seventh star is set,
the constellation comes down as a great luminous creature that crosses the sky for about a
minute; flying in its wake fills your flow, and it is a payoff.

### Flow (tailwind)

One number, 0..1, built by skill and lost to blunders. It rises while skimming low and fast,
on near misses, threading arches and rings, rolling close to things, riding a Breath, the
wisp's chain, and galloping flat out. It falls slowly after a few quiet seconds and sharply
on a hit. It raises top speed and wing power by up to 30%, brightens and widens the wing
trails, opens the field of view a little, and plays a rising pentatonic note for each link
in a chain. No meter on screen.

### Smooth motion

Cliffs are steered around early and glanced along when touched; nothing teleports. Speed is
lost over time, never in one tick. Ring surges ramp in. The view never jumps. F always sets
you down: from high up the bird swoops; with no dry flat ground near it lands on water and
the horse swims. The horse slides along what is too steep, and forgives a late or early jump.

### Juice

In the view only (never changes the simulation): camera trauma shake from smooth seeded
noise, short field-of-view kicks on surge, takeoff and landing, spray, dust and feather
bursts, a ring of light on a first visit, speed streaks that follow flow. On hooves, where
the run has no top speed: from about a third faster than a flat gallop the hooves, tail and
mane take fire and leave a wake of it, full by five times that gallop (gold, then white-hot,
then blue-white edged with violet past the speed of sound), and the picture bends round the
point the run is heading for, with a ring sent out through it at each doubling of the pace
and each blow. `?calm=1` or the system's reduced-motion setting turns off shake, kicks and
the bending of the picture; the fire stays.

## Contracts and ownership

One writer per file. `src/main.js`, `src/world/clock.js`, `docs/` and `tools/` are the lead's.
Calls also owns `src/ui/ui.js` and `src/ui/ui.css`. Juice also owns `src/render/effects.js`
and all of `src/audio/` (calls asks for sounds by emitting events). Motion owns
`src/sim/camera.js`, including a `camera.calm` flag that stills its own shake and kicks.

Order: motion, signs on the places that exist, and the thread light come first; measure on
worlds 42, 7, 11; add new kinds of place only as far as the bars need. The constellation
creature is the first thing to cut. Breath and Spout lift stay off the journey's path, the
trench, the ford and the grove.

### `src/world/calls.js` (owner: calls)

```
createCalls({ land, seed, wonders, sites, persist }) -> {
  places,                       // [{ id, kind, x, y, z, found, name }] near and far
  update(dt, body, time),       // streams places, detects first visits, runs wisps, light, constellation
  lift(x, y, z) -> m/s,         // extra rising air (Breath, Spout, ridge columns); pure and deterministic
  signs(camPos) -> [...],       // what the renderer should draw this frame
  stars() -> { found, figure, filled, creature },   // for sky and journal
  light,                        // the thread light in flight, or null: { x, y, z, to: placeId }
  drain() -> [[name, data]],    // events: 'visit' {kind,name}, 'chime' {step}, 'light' {to}, 'constellation' {figure}, 'launch' {strength}
  enabled                       // false turns all new places and signs off (for judging)
}
```
Wonders, stones and figures are places too (read from the existing systems; do not change
their rules). `kind`: 'arch' | 'tree' | 'isles' | 'spire' | 'stone' | 'figure' | 'breath' |
'spout' | 'wisp' | 'choir'. Uses only `createRng`/`hashInts` for chance, never Math.random.
Persist found state in localStorage under `fernweh:${seed}:calls` when `persist`.

Already wired by main: `calls.update` runs after the mystery each tick (not on the title);
events from `calls.drain()` reach `juice.event`, `audio.event` and `ui.call?.(name, data)` (add
that method in `ui.js`); `view.signs = calls.signs(cameraPos)`, `view.stars = calls.stars()`,
`view.flow`; `flight.lifts = calls.lift`. `calls` is created with `{ land, seed, wonders,
sites, mystery, persist }`.

### `src/render/signs.js` (owner: calls)

`new Signs(gl, land, seed)`, already pushed to `renderer.veils` by main; `draw(frame, view,
distTex, planes)`. If it needs the overlay pass instead, say so. Reads `view.signs` and `view.stars`. Cheap:
instanced billboards and ribbons, no per-frame allocation of GPU buffers. `visible = false`
skips drawing (for judging).

### `src/sim/flow.js` (owner: juice)

```
createFlow() -> {
  value,                        // 0..1
  update(dt, body, ctx),        // body = traveller.body(); ctx = { clearance(x,y,z) metres to land, water, events: [[name,data]] from the sim this tick }
  drain() -> [['chain', { step }], ['nearmiss', {}], ['break', {}]],
  enabled                       // false: value stays 0
}
```
Pure simulation, deterministic. `flight.state.flow` is set by main from `flow.value` before
flight updates; the flight code reads it.

### `src/view/juice.js` (owner: juice)

```
createJuice({ calm }) -> {
  event(name, data),            // sim events, as audio.event receives them
  update(dt, body, flow),       // view time
  apply(eye) -> eye,            // returns a camera sample with shake and kick applied (never mutates the sim camera)
  shake, kick,                  // current amplitudes, for judging
  warp, ripple,                 // on hooves: how far the picture bends (0..1), and the ring through it [radius, width, power]
  enabled                       // false: no effects at all (for measuring cost)
}
```
Particles and trails are in `src/render/effects.js` (`effects.juicy = false` leaves the new
ones out, for measuring cost); sounds in `src/audio/`.

### Physics (owner: motion)

`src/sim/flight.js`, `src/sim/mount.js`, `src/sim/traveller.js`, `src/sim/camera.js`.
`flight.lifts` (set by main) is `(x, y, z) => m/s` of extra rising air; add it to the
updraft. `flight.state.flow` (0..1) raises top speed and flap acceleration by up to 30%.
`flight.surge()` ramps over about half a second. Events keep their names ('thud', 'splash',
'land', 'takeoff'), with a `strength`, and add 'nearmiss' only if flow needs it from physics.

## How it came out

Written on 3 December, after building. A target keeps its wording; where the build misses it,
or the judge is too narrow to see a breach, that is said here.

### Against the targets

The unseen worlds 101, 202 and 303 and fresh motion scenes, on the finished build. (The judge's
default seed 977 had been run while building, so it does not count as held out.)

| Claim | Result | Before (`001a2e9`) | Verdict |
|---|---|---|---|
| Motion never snaps | seed 31415, unused before: at most 1.30 m/s in a tick, view 165°/s, 0 m under | 35.5 m/s, 817°/s | met as judged; see limits |
| Set down from anywhere | 42 of 42 | 25 of 42 refused | met |
| Skill makes flow | mean 0.73 skilled, 0.00 clumsy; sprint 107 → 126 m/s (+18%); off reads zero | no flow | met |
| Something to head for | in view 94% (93, 91, 98); 37 of 39 samples show on screen; same frame 0 px | 52% | met |
| ... its control, signs off | 67% as first run; after a judge fix 49% (46, 59, 42), and 63% on the tuning worlds (72, 73, 44) | – | **missed** |
| The world pays | median gap 12 s (worst world 14), longest 55 s | 36 s (44), 85 s | met here; on tuning worlds longest was 85 s |
| One thing leads to the next | follower arrives 4 of 4; ignoring the light, 1 of 4 | no light | met |
| The ridge lifts | +51 m of energy height with wind, −14 without | +6 m | met; visible but faint |
| The opening invites | preferred 2 of 2, identical pair called identical | – | met, "mildly" |
| The grove is not dark | luma 98.6 | 52.1 | met |
| Calm mode | jitter 0.033°, zoom step 0.0020 rad; control 0.081°, 0.0183 | no effect | met |
| Affordable | 0.05, 0.00 and 0.20 ms in the three scenes, which in effect measure the signs only (see below) | – | met; this is a floor |
| Nothing regressed | `check` 7/7, journey 11/11 (each control fails only its own bars), gait, speed, wind; ecology and story judges (on the build before the last drawing-only edits) | – | met, but see carving |

The first unseen-world run was stopped after printing worlds 101 and 202 (42 payoffs, median
14 s, longest 41 s, 93% in view; 47, 11 s, 52 s, 91%). Trails, rings and petals were then
softened (drawing only), and the full rerun reproduced both lines exactly.

On the tuning worlds the longest gap missed (85 s): the bot flies for a minute toward a wonder
6 km off and ignores nearer things on the way. The unseen worlds passed, but a person can do
the same.

The signs-off control is a miss. The 50% line assumed the old build showed something 30% of
the time; with measured ranges it shows 52% on these worlds. The share also swings with what
the bot happens to chase (a bot flying at one far wonder keeps it in view for a minute). The
comparison that holds is the same judge on the same unseen worlds: 52% before, 94% now.

The cost was measured while other work loaded this Mac (load 30 to 60), on and off in turn.
The signs were checked to be drawing in all three scenes. All three had no live particles and
too little time to build tailwind, so a first visit's burst and the full trails are not in the
figure; the juice work on its own measured +0.4 to 1.0 ms.

The simulation of animals changed for one reason: a bug already in `001a2e9`, where herd
mates pushing apart could fling an animal beyond reach, after which looking for its neighbours
never ended and the game hung. How far one tick can push is now capped. It was caught hanging
during this round's testing; the same code is live, but the live game has not been seen to
freeze. With only that change on `001a2e9`: `check` 7/7, ecology 10/10, stories pass.

`carving.mjs` fails two of its controls (with the cut off the ground still drops 0.10 m where
the bar is under 0.1; the wall-shadow swing does not halve), as it did before this round.

### Changes to judges after seeing results

- `smooth.mjs`: the known skim now starts above the ground (see the correction above). The
  calm control must now show both jitter and zoom, and the shake scene includes a steep sea
  dive, because the first control could pass on zoom alone.
- `journey.mjs`: the ridge pass now lasts until 12 s have been measured (the faster bird left
  the pass first), and the skim landing waits for the ford to be ahead (tailwind carried the
  bot past it).
- `readable.mjs`: stone probe heights are computed after moving there, the counters that tint
  a still frame are rewound so the same frame changes 0 pixels, and a neighbour's sign no
  longer counts for the place being judged.
- `explore.mjs --control`: found after the control failed. It read the signs-off world with the
  signed ranges, so unlit standing stones counted as visible at 1.7 km; they cannot be seen at
  150 m. It now uses the ranges of a world without signs. The fix does not rescue the control.
- `explore.mjs`: the bot now drops its goal when the eye carries it elsewhere.
- Bars were not moved. The flow control was reworded before building, as its row says.

### Known limits of what the judges can see

- **Motion.** `smooth.mjs` judges airspeed. The flight path itself can still kink by about
  23 m/s in a tick on near-vertical faces and at touchdown, which the target's wording
  ("changes speed") would arguably count. In first person with calm off, a barrel roll turns
  the view faster than 360°/s, which breaks the view bar as written; the judge does not fly it.
- **Feel.** Nobody has played this by hand, and nobody has listened to the sound. A wisp chase
  fires dozens of chime notes; they are not throttled.
- **Behaviour that changed.** A tap jump is lower (0.78 m, was 0.97) and a held one reaches
  1.31 m; a swoop from height can take 17 s and 500 m; F is ignored for about 1.2 s after
  takeoff; the horse can climb a cliff by repeated leaps; a day now lasts about 2.8 times as
  long. The eye took the exploring bot about once per ten minutes (the bot never hides).
- **Weak to the eye.** Shafts and motes are faint at noon, distant birds fade into cloud,
  near misses ignore trees, night trails look like wires, and the constellation creature
  was cut.

### Fresh reviewer, on the finished build

A fresh agent (same model family, told to read only five images; it had the repository status
in its context and says it did not use it). The identical pair was called identical. In both
real comparisons it preferred the new opening, "mildly", naming the steam column and the
light trail as things it would fly toward, and noting that by 20 to 30 seconds the extras
nearly vanish. On the ridge it rated the new rising leaf strings 4 of 10 for noticeable
(old: 0): a player would probably see them, but in stills they do not say "rising".

It also called ugly or glitchy: the gold rings (like editor gizmos), faint vertical lines in
the sky, the dotted light trail (like debug waypoints), distant bird specks (like image
noise), the steam column (stacked soft puffs), and several older things (floating isles, the
shoreline strip, flat green patches on cliffs, the bird's tail streamers).
