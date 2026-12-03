# The living world

Goal: a world that goes on without you, so that landing anywhere starts a story nobody
scripted: watching, being hunted, suspecting something is watching back.

## Targets (written before any results; do not move them)

Chosen with David on 2 Dec: rung 2 of the ambition ladder, and "wake elsewhere" when
caught (a frightening moment, then you wake as a bird somewhere else; nothing is lost).

| Claim | Bar | Judge | Control that must fail |
|---|---|---|---|
| The food web holds | In 20 simulated minutes, every species that starts with 6 or more stays within 0.4×–2.5× of its starting count and never reaches zero; species that start with fewer are pooled as "great hunters" under the same band; each run also shows at least 25 kills and 25 births | `tools/life.mjs` in a closed arena (no director, no spawning or despawning at the edge), tuned on worlds 1–3, judged on held-out worlds 101–105 | predators removed: grazers must increase; grazers removed: predators must decline |
| Stories nobody scripted | At least 12 distinct chain kinds across 10 worlds. A chain is 3 or more events, each caused by the one before, involving at least two systems (two species, or a creature and weather, fire or the unearthly). Events the director fires never count by themselves | the story sifter, tuned on worlds 1–5, judged on held-out worlds 101–110 | creature-to-creature interaction off: zero chains |
| Still smooth | Median frame at most 16.7 ms at 2429×1366 with life active | `tools/bench.mjs` | – |
| Nothing regressed | The earlier behaviour checks still pass | `tools/check.mjs` | each has its own |
| Beauty and dread | No tool can score them | a fresh reviewer describes unlabeled frames; David decides | – |

Held-out worlds are not run until judging. The bars above were tightened once, on 2 Dec,
before anything had been run.

## Results (3 December 2026)

**First held-out run** (food web on worlds 101–105, stories on 101–110):

- Food web **failed**: 2 of 5 worlds passed. Stampeding horned beasts wiped out whole wolf
  packs, and in two worlds flamingos or dolphins fell under the band.
- Stories passed: 20 distinct kinds; the control found none.

The simulation was then changed (hunters dodge stampedes, packs grow wary of horns, herds
only charge wolves that mean harm, nobody waits on meat they cannot reach, waders look for
shallows, pods follow schools). It was tuned on worlds 1–3 and 101–105, which are therefore
no longer held out.

**Second held-out run** (new worlds 201–205 and 201–210, run once):

| Claim | Result |
|---|---|
| Food web | passed 5 of 5; 254–327 kills and 432–518 births a run. Without hunters grazers rose 112 → about 211; without grazers hunters fell 17 → 8 or 9 |
| Stories | passed: 20 distinct kinds across 10 worlds; control found 0 |

Never seen on those worlds: What the fire gave, Ahead of the flames, The orphan, Two packs,
Led to the table, Twice hunted. Hunters trim the grazers by only a few percent; the grazing
land does most of the regulating.

`tools/check.mjs` passed 7 of 7. Exercised headlessly through the real inputs and events:
setting down, walking, taking wing, being caught and waking elsewhere, being taken by the eye
while running, and surviving it by standing still. Median frame cost at 2429×1366 measured
5.1–13.2 ms before the last lightning and pine changes, in scenes whose storm held no fire and
whose herd was small. Nothing has been judged in a visible window or by ear.

## Shape

- `src/life/` is the simulation: plain JavaScript with no DOM or GL, seeded, fixed step.
  It thinks on a coarse land map read back from the GPU (`habitat`), because precise CPU
  heights only reach about 128 m from the player. Rendering grounds land animals in the
  vertex shader from the height textures, so they never float.
- `src/render/creatures.js` draws creatures and the wanderer (the player's human form).
- `src/world/weather.js`, `src/life/fire.js`, `src/life/director.js`: storms, lightning,
  spreading fire, migrations and pacing.
- `src/life/sifter.js`: watches the event log for chains and writes them in the journal.
- `src/mystery/`: stones, glyphs readable on foot, ground figures readable from the air,
  omens and the arrival.

## Contracts

Species names, sizes and speeds live in `src/life/species.js`. `src/life/zoo.js` (open with
`?zoo=1`) lines up every species in every animation, and the wanderer, for building and
judging how they look.

Rules for anyone adding code:
- Shader programs bind uniforms by name from a shared `frame` object. Never declare a new
  uniform with the name of a frame uniform (see `Renderer.uniforms`) for another purpose.
- Any new asynchronous readback must orphan its buffer with `bufferData` before
  `readPixels`; `tools/check.mjs` fails on the browser's READ-usage warning.
- Nothing in the simulation may read the wall clock or `Math.random`.

### Creature records (simulation → creature view), `view.creatures`

```
{ id, sp,                 // sp: a key of SPECIES
  x, z,                   // metres
  y,                      // world height; used for air, water and leaping creatures
  grounded,               // true: the shader plants the feet on the terrain at x,z and ignores y
  heading,                // radians, 0 = toward -Z, positive turns right (same as flight yaw)
  pitch,                  // radians, positive nose up
  speed,                  // m/s
  phase,                  // gait or stroke phase in cycles, advances with movement, wraps freely
  anim,                   // 'idle' 'graze' 'move' 'stalk' 'attack' 'eat' 'rest' 'dead' 'alert' 'rear'
  t,                      // seconds in this anim
  size,                   // 0.45 (young) .. 1.2
  tint,                   // 0..1 individual colour variation
  coat }                  // 0 temperate, 1 frost, 2 desert, 3 autumn
```

### The wanderer (player in human form), `view.wanderer` (null in bird form)

```
{ x, y, z,                // y: world height of the feet
  heading, speed, phase, lean,      // lean -1..1 while turning
  anim,                   // 'idle' 'walk' 'run' 'jump' 'fall' 'swim' 'read' 'sing' 'hurt'
  t, wind: [x, z], appear }         // appear 0..1: materialising during a transformation
```

### World state every shader may read (declared in `shaders/world.js`)

- `scorchAt(p)` → `vec2(burnt, burning)`, both 0..1.
- `uWet` (rain wetness 0..1), `uStorm` (wind and storm strength 0..1).
- `uBirdPos` is the player's body in either form; grass and crowns bend away from it.
- `applyGroundMarks(albedo, p, dist)` in `shaders/marks.js`: carved figures on the land.
  Terrain shading calls it on the final ground colour.

### Sound (`src/audio/`)

`audio.update(state)` gains: `form` ('bird' | 'human'), `rain`, `storm`, `fire` (nearness of
flames), `dread` (something unearthly close), `hush` (the world gone silent), all 0..1, and
`surface` ('grass' | 'rock' | 'sand' | 'water' | 'snow' | 'forest') under the wanderer.

New `audio.event(name, data)` names. `distance` is metres, `pan` is -1 (left) .. 1 (right):
`howl` {distance, pan, pack}, `growl` {distance, pan}, `roar` {distance, pan} (bear),
`alarm` {distance, pan, sp} (deer bark, flamingo or raven alarm), `caw` {distance, pan},
`cry` {distance, pan} (eagle), `stampede` {distance, pan, size 0..1}, `kill` {distance, pan},
`chitter` {distance, pan} (dolphin), `serpent` {distance, pan}, `breach` {distance, pan},
`thunder` {distance, pan} (the caller has not delayed it; delay by distance / 343 s),
`transform` {to: 'bird' | 'human'}, `step` {surface, speed}, `jump`, `land` {surface, strength},
`glyph` {index} (a carved stone read), `figure` (a ground figure understood from the air),
`omen` {stage 0..3}, `arrival`, `gaze` (it is looking for you), `caught` {by},
`wake`, `song` {on} (the wanderer singing), `answer` (something vast answers), `meteor`.

### Walking collision

`Vegetation.trunksNear(x, z, radius)` → `[{ x, z, r }]` for tree trunks and boulders.
