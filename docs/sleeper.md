# The Sleeper

Chosen on 3 December: rung 2 of the ladder. Really for: wanting the far thing, going, and
finding it was worth going. "Before" is `origin/main` at `5149e92`.

## Why

Two 30-minute games by the exploring bot (worlds 42 and 7; it flies straight at things, so a
person is slower; "new" counts kinds of thing, not places):

- All three constellations were full by 4.8 and 3.1 minutes. The 100-odd first visits after
  that build toward nothing, and a full constellation brings nothing down.
- New things per five minutes: 14, 9, 2, 8, 4, 3 and 26, 3, 7, 0, 1, 1.
- The lore promises something taller than the mountains and something under the deep water.
  Both are only glimpsed.

The live build on the judging worlds, before building (`tools/novelty.mjs`, 30 minutes):

| World | First visits | Constellations full (min) | Creatures seen | New per 5 min |
|---|---|---|---|---|
| 707 | 121 | 1.2, 2.1, 3.0 | none | 20, 11, 2, 0, 3, 2 |
| 808 | 120 | 1.1, 3.3, 4.9 | none | 15, 8, 8, 0, 2, 6 |
| 909 | 124 | 2.1, 3.7, 4.8 | none | 12, 16, 4, 2, 2, 0 |

## Targets (written before building; do not move them)

Judged on worlds 707, 808 and 909, with the live build measured on them first. They replace
404, 505 and 606: a helper ran wake tests and placement tuning on those while building, before
the reservation reached it (changed before any judging run).

| Claim | Bar | Judge | Control that must fail |
|---|---|---|---|
| It reads as a living giant | shown it awake from 3 km and asked only "what is this?", at least 2 of 3 fresh reviewers say a living creature of great size | fresh-context subagents, images only | the same view with the giant hidden: nobody says so |
| It can be woken by what the land tells | a bot that learns the way only from the hill figures wakes it on 3 of 3 worlds within 15 minutes | `tools/wake.mjs` | a bot that never learns from the figures: 0 of 3 in the same time |
| Constellations last | the bot's third constellation comes no sooner than minute 15 | `tools/novelty.mjs` | the live build (3 to 5 minutes) |
| A full constellation pays | its creature comes down and can be flown beside for at least 40 s | `tools/novelty.mjs`, frames | the live build |
| Old finds count | a save made by the live build adds its finds to the stars | `tools/wake.mjs --old-save` | – |
| The three eyesores are gone | a fresh reviewer, shown the same kind of frames as last time, no longer names the gold rings, the thin sky lines or the light trail as glitches | fresh-context subagent | the live frames are still faulted |
| It stays affordable | with the giant filling much of the view, at most 2 ms median at 2429×1366 | `tools/giant-cost.mjs` | – |
| Nothing regressed | `check` 7/7, journey 11/11, smooth, flow, gait, speed, wind; exploring: in view at least 80%, median gap at most 20 s | existing judges | |

**Kill rule.** If after two art passes fewer than 2 of 3 reviewers see a creature, the giant
does not ship. Rung 1 (the payoffs and eyesores) is offered alone.

Fresh reviewers are the same model family as the builders. Five unfamiliar players
(`docs/playtest.md`) remain the only judge of wanderlust.

## Design

### The giant

The tall one of the lore, the same figure the sky already shows as a silhouette
(`theTall` in `src/shaders/sky.js`): a hunched mass heavier behind, four legs like river
reeds, a neck that rises, arches over and hangs a long head to look at the ground, threads
hanging from its belly, a faint green light at the face.

- **Asleep** it lies folded and reads as a hill that is slightly wrong: rock, moss and trees
  on its back (top about 220 m, footprint about 700 m long), the neck curled along the ground,
  the head an outcrop. It breathes every 12 s or so: a slow swell, mist from its nostrils,
  birds lifting off its back.
- **Awake** it stands 800 to 1100 m at the head (below the cloud base at 1500 m), on legs
  about 600 m long, and walks slowly on a loop over low ground and shallow water, a footfall
  every 6 to 9 s with dust or spray, a tremor and a very deep sound.
- It never harms. Flying between its legs is safe and joyful: air rises under its belly and
  near passes feed the tailwind.
- It lies 2 to 4 km from the waking place, in view from it if the land allows, at least 800 m
  from the journey's path on seed 42 (bay, arch, gorge wall, ford, grove).

### Waking it

Two figures cut into hills near it tell how, and nothing else does. They are understood from
above, like the other figures.

1. **The one who goes round** (a mountain with a bird circling it): fly once all the way
   round it, as the sun goes (clockwise seen from above), no higher than 150 m above its back,
   within 90 s. Its breathing quickens with every quarter, so you can feel it counting.
2. **The one who calls** (a horse at the foot of the mountain, mouth to its head): within
   three minutes of the circle, set down by its head and call (hold R).

The circle alone makes it stir: it opens an eye, sighs, birds leave. A call without the circle
gets one slow breath and nothing else. When both are done it rises over about 40 s, walks for
about 7 minutes, lies down again where it started and can be woken again. Being woken is
remembered and written in the journal.

### Paying off what is there

- **Constellations** take longer, each longer than the last: the Heron's seven stars take one
  first visit each, the Horse's three each, the Eye's seven each. The journal shows a star
  gathering.
- A full constellation's **creature comes down** (heron, horse, eye), crosses the sky near you
  for about a minute, and its wake fills the tailwind.
- Finds already saved count as visits when the save loads.
- Chimes are throttled.
- The wind rings lose their solid editor-gizmo look; the thin vertical lines in the sky go or
  become soft; the thread light's trail becomes a continuous streamer, not dots.

## Contracts and ownership

One writer per file. The lead owns `src/main.js`, `docs/` and `tools/`.

| Owner | Files |
|---|---|
| giant-mind | `src/world/sleeper.js` (new), `src/mystery/sites.js`, `src/mystery/mystery.js`, `src/shaders/marks.js`, `src/mystery/lore.js` |
| giant-body | `src/render/sleeper.js`, `src/render/sleeper-shaders.js`, `src/audio/giant.js` (all new) |
| payoffs | `src/world/calls.js`, `src/world/constellations.js`, `src/world/thread.js`, `src/render/signs.js`, `src/render/sign-shaders.js`, `src/render/wonders.js`, `src/ui/ui.js`, `src/ui/ui.css`, `src/audio/audio.js`, `src/audio/sfx.js` |

### `src/world/sleeper.js` (giant-mind)

```
createSleeper({ land, seed, spawn, persist }) -> {
  place,                 // { x, y, z, yaw, radius }: where it lies; y is the ground there
  state,                 // { phase, t, wake: 0..1, breath: 0..1, circle: 0..1, woken: bool }
                         //   phase: 'asleep' | 'stirring' | 'rising' | 'walking' | 'settling'
  clues,                 // [{ id, x, z, r, understood, step }]; step is null until understood, then
                         //   { verb: 'circle', centre: [x,z], radius, ceiling, clockwise: true }
                         //   { verb: 'call', at: [x,z], within }
  update(dt, body, ctx), // body = traveller.body(); ctx = { calling: bool, sunUp: number }
  skeleton(),            // see below; the only source of the giant's shape, asleep or standing
  obstacles(pos),        // [{ c:[x,y,z], r, ry }] near pos, from the skeleton
  lift(x, y, z),         // m/s of rising air (under the belly when awake)
  drain(),               // [[name, data]]: 'breath', 'circle' {quarter}, 'stir', 'wake', 'step'
                         //   {x,y,z,strength}, 'settle', 'asleep', 'clue' {title,text,label}
  force(phase, t),       // for judges and pictures: jump to a phase, t seconds into it
  enabled,               // false: no giant, no clues
}
```
Deterministic: only `createRng`/`hashInts`, no wall clock. Persist `{ woken, understood }`
under `fernweh:${seed}:sleeper` when `persist`.

`skeleton()` returns `{ joints, radii, face }`. `joints` are world positions:
`rump, back, withers, neck1, neck2, head, snout`, and for each leg `X` in `FL, FR, BL, BR`:
`hipX, kneeX, footX`. `radii` gives a radius for each of
`rump, back, withers, neck1, neck2, head, snout, hip, knee, foot`. The body is tapered
capsules along rump-back-withers, withers-neck1-neck2-head-snout and hip-knee-foot. `face` is
the unit direction the head looks. The renderer and collision use these and nothing else, so
what you see is what you meet. Return the same object, updated in place.

### `src/render/sleeper.js` (giant-body)

`new SleeperView(gl, land, seed)`, a solid for `renderer.solids`: it draws into the opaque
pass with the same atmosphere, light, fog and cloud shadows as the land and wonders, and
casts shadows if the solids' shadow path allows. It reads `view.sleeper =
{ skeleton, state, enabled }`. `visible = false` skips drawing (for judging). Texture and
detail must stay put on each segment as it moves (no swimming). Include birds around it,
breath mist, footfall dust or spray, hanging threads and the face light.

`src/audio/giant.js` exports `giantSound(graph, name, data)` for the sleeper's events:
breathing, the deep call, footfalls, the sigh.

### Lead's wiring (`src/main.js`)

Creates the sleeper and view; each tick `sleeper.update`, events to journal, UI, juice and
sound; `view.sleeper`; obstacles and lift added to flight, horse and tailwind; debug handle
`debug.sleeper`.
