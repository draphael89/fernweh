# The overhaul: horse, bird, light

Chosen with David on 3 December: rung 2 of the ladder, the horse replaces the walker,
hero bodies made by scripts in Blender (no paid generation). The game keeps no libraries:
Blender runs at build time and writes `assets/*.hero`, which are committed.

Really for: flying and galloping through this world feels so physical and beautiful that
you keep going.

## Targets (written before any results; do not move them)

| Claim | Bar | Judge | Control that must fail |
|---|---|---|---|
| The new frames look better | the 11 fixed shots, before and after, unlabeled and shuffled: a fresh reviewer prefers the new one in at least 9 | fresh-context subagent | two identical pairs slipped in must be called identical |
| The gaits are right | walk, trot, canter and gallop put the feet down in the order and spacing of `src/sim/gaits.js` (each footfall within 0.07 of a stride) | `tools/gait.mjs` on the posed horse | a scrambled leg order must fail |
| Hooves hold the ground | stance slide at most 2% of stride length at each gait's nominal speed and a 17 m/s gallop, flat ground; soles measured from the bone matrices; leg bones keep length (2%) and joints stay together | `tools/gait.mjs` | planted hooves dragged along behind the body must fail |
| The heroes read | shown unlabeled frames, an outside model names a horse, its gait (walk, trot or gallop) and the bird without being told | bestiary `look` (Gemini) | – |
| Speed | standing to full gallop within 2.5 s; gallop at least 17 m/s; bird sprint reaches 90 m/s from cruise within 3 s | headless run through real inputs | no input: no speed |
| Smooth | median at most 16.7 ms at 2429×1366 in every bench scene, with a real herd and a real fire | `tools/bench.mjs` | – |
| Nothing regressed | `tools/check.mjs` all pass; ecology and story judges rerun if the simulation changes | | |

"Before" is the tree of commit `20f5c9d` plus nothing; the shot list lives with the
judging scripts.

**A change of judge, at David's request (3 December).** All model work is on Sonnet 5.5 at
extra high. "The heroes read" is therefore judged by a fresh Sonnet reviewer that sees only
unlabeled frames, not by an outside model; that is a weaker judge, being the same family as
the builders.

## The journey (adopted 3 December, after an outside review)

The overhaul is judged by one trip through seed 42, about five minutes long, that a player
may also ignore:

| Place | Where | What draws you on |
|---|---|---|
| The bay | waking place, looking south | the arch on its sand spit, and the dark mouth of a gorge beyond it |
| The ridge | the gorge's east wall, windward (about 1900, 5900) | gusts you can watch cross the water and grass, birds rising, lift under your wings; shelter behind |
| The ford | an authored sill across the gorge (about 1695, 5882) | water heard over shallows before it is seen; room to skim in at a gallop or flare to a halt |
| The stone | a grove on the crest of the headland that splits bay from gorge (about 1548, 5352; moved from 1646, 5268 once a capture showed the arch hidden there) | roots, moving canopy light, the carving; from it the arch seen from a new side, which is the way home |

The sill is the one change to the land. The "before" build (20f5c9d) has deep water there.

### Journey targets (written before building; the targets above stand unchanged)

| Claim | Bar | Judge | Control that must fail |
|---|---|---|---|
| The whole trip works through normal controls | from Take wing to the stone and back into flight using only input actions, compass hidden, within six minutes of game time: pass within 400 m of the arch; climb at least 30 m on the ridge with wings still; one second after a skim landing at the ford, still at least 12 m/s; gallop through at least 40 m of ford water; halt within 6 m of the stone at no more than 0.5 m/s; E reads and R brings the hush; a takeoff from a gallop keeps at least 80% of ground speed | `tools/journey.mjs` | with the wind off the climb must fail; with handoffs off the landing and takeoff speeds must fail |
| Smooth on the move | along that run at 2429×1366: median frame at most 16.7 ms, 95th percentile at most 22 ms, no frame during a change of shape over 50 ms | `tools/journey.mjs --time` | – |
| One wind | flight lift, grass, water ruffle, flocks and sound read one gust; the shader's and the script's values agree within 0.05 at 64 sample points | `tools/wind.mjs` | shifting one side's clock must break agreement |
| Discoveries are seen | a carving is understood only when it lies ahead of and below the bird; every journaled story keeps where it happened | `tools/journey.mjs` | a bird facing away must not understand it |
| Moving pictures | matched clips, before and after, of bay approach, ridge bank, landing, ground approach and the view back, at midday and at dusk, shuffled: a fresh reviewer says which makes them want to continue, where the eye goes and which movement looks more physical; ties and regressions reported | fresh-context subagent on frame sheets | an identical pair must be called identical |
| (added after the control) the run carries into flight | lift-off from a gallop at least 10 m/s faster than a standing start. The takeoff bar in the first row cannot fail, since a bird is always faster than a horse; its control passed, so this was added | `tools/journey.mjs` | with handoffs off it must fail |
| Wanderlust | five unfamiliar people, told only "Explore for five minutes. Go wherever interests you.", compass hidden: at least four choose a destination from something in the world and can point the way back | David, protocol in `docs/playtest.md` | stays open until people have played |

### The mark you can stand in (added 3 December, from a playtest note; written before measuring)

A player flew the gorge, saw the coil carved on the western bank, landed for it, and lost it
at ground level in even yellow grass and pale rocks. So one turn of that coil (figure `f0,4`,
`src/world/carving.js`) becomes real: a trench in weathered stone that the horse steps down
into, whose curve brings the rider's eyes back to the notch across the water. The skyline
stays as it is.

| Claim | Bar | Judge | Control that must fail |
|---|---|---|---|
| The cut is ground, not paint | walking across it, the horse's ground drops at least 0.3 m between lip and floor at every one of 24 places along it | `tools/carving.mjs` | with the cut off, the drop is under 0.1 m |
| Grass thins at the lip | in a straight-down frame of one stretch, no blades on the floor and visibly bare ground within a metre of each lip | fresh-context subagent | a stretch of the same hillside away from the cut must not be described as having a bare channel |
| The shadow moves with the sun | from one camera, the shaded wall at 10:00 is the lit wall at 16:00 | `tools/carving.mjs` on wall brightness | with the cut's shadow term off the difference between walls must shrink by half |
| The curve turns the eyes | on foot in the cut, holding only forward and never touching the view, it comes within 15° of the notch and stays within 20° for at least 4 s | `tools/journey.mjs` | with `traveller.guide = false` it must fail |
| "I am standing in the mark" | shown a frame from horse height in the cut and two aerial frames of different carvings, a fresh reviewer picks the right one and says why | fresh-context subagent | a ground frame from away from any carving must be matched to neither |
| (added after the control) the shadow itself crosses the floor | the floor at the foot of the two walls swaps brighter side between 10:00 and 16:00, by at least 10 levels of difference | `tools/carving.mjs` | with the cut's shadow term off the swing is under 3. The written wall bar above passes, but its control does not: walls turned from the sun are dark from their own tilt, with or without a cast shadow |

The journey also lands in the mark: after the arch, set down by the carving, ride into the
cut, hold only forward until the view finds the notch, stop, and stay one breath (3.5 s or
more at a standstill, in the cut, within 20° of the notch) before taking off.

**Results (3 December, with the horse and new lighting merged).**

- The cut is ground: drops 0.32 to 0.64 m at all 24 places. Its control misses by a hair: with
  the cut off, the natural hillside reads up to 0.102 m at one place, not "under 0.1".
- The curve turns the eyes: 4 of 4 starts come within 15° of the notch in 1 to 7 s and hold it
  8 to 13 s while still in the cut; with guidance off, 0 of 4. The first try passed only 1 of 4
  (at a canter the horse overshot), so the horse now picks its way at a trot on the flags
  unless urged, and keeps to the curve while the eyes settle on the notch.
- Shadow: the shaded wall at 10:00 is the lit wall at 16:00 (outer minus inner 30, then −83).
  The written control fails (the swing is the same without the cast shadow, so walls are dark
  mostly from their own tilt). The added floor measure passes: 24 with the shadow, 2.8 without
  (limit 3; 0.3 before the horse, which now sits near the sampled floor).
- Grass: a fresh Sonnet reviewer saw no blades on the floor or rim and mostly bare soil within
  about a metre; the control patch read as ordinary grass. It also called the walls "extruded
  ribbons" and the width very even; the edge, lichen and soil were reworked afterwards and not
  re-reviewed.
- "I am standing in the mark": see the table below.
- Journey: all ten bars pass, with 4.7 s of standstill in the mark facing the notch.

## Results (3 December, horse, bird and lighting merged)

Reviewers were fresh Sonnet 5.5 subagents, the same model as the builders: weaker than an
outside eye. The shot reviewer noted that its session context hinted at which side was newer.

| Target | Result |
|---|---|
| New frames look better | **Met.** 11 of 11 shuffled shots preferred the new build; both identical controls called identical. Complaints: the horse from behind reads washed-out; hard shadow slabs on the beach |
| Gaits are right, hooves hold | **Met.** `gait.mjs` passes walk, trot, canter, gallop at 15.5 and 17 m/s; slide at most 0.5%; both controls fail |
| The heroes read | **Met** (weaker judge). From unlabeled motion sheets: walk, trot, gallop, and the bird as a gannet |
| Speed | **Met.** Standing to gallop in 1.9 s; bird 90 m/s after 2.1 s; controls pass |
| Smooth, 2429×1366 | **Missed.** Quietest bench: medians 12.6–16.4 ms in six scenes, ford 16.7, storm and over-grove 16.8, grove 18.1, opening bay 21.9 (16.3–18.3 on repeats). A later run, with other work still on the machine, read slower in every scene (opening bay 26.7, forest 19.0), including some with no shadows at all |
| Nothing regressed | **Met.** `check.mjs` 7/7; food web 10 of 10 held-out worlds (201–210); stories pass with a silent control |
| Journey through normal controls | **Bars met; the ridge falls short of the brief.** 3.8 minutes, including the stop in the mark. With handoffs off, the landing and lift-off bars fail, as they should. With the wind off, the ridge climb still reaches 30 m, so that control fails: with wind, rising air gives only 11 m of the climb and the rest is the bird nosing up over the ground and trading speed. A guard (rising air at least 8 m) is now in `journey.mjs`: 11 m with wind, 0 and a failed run without. Its figure was set after seeing those numbers, so it guards what exists; it is not a target met. |
| Smooth on the move | **Missed on the 95th.** Three runs: median 16.1–16.3 ms and worst frame while changing shape 36–46 ms meet their bars; 95th is 27.5–28.7 ms against 22. The slow stretch runs from the shore up to the stone and back into the air (medians 17–33 ms, worst after takeoff there); whether the place, the late hour or the visitation after the call costs most has not been separated. (A first run, 18.9 / 31.7 / 53.5, timed the capture path, which redraws every shadow map each frame; the timer now draws as live play does.) Lighter trees in the widest shadow map were tried and, alternated in one session, made no difference, so they were dropped |
| One wind | **Met.** Script and shader agree to 0.0000 at 64 points; a shifted clock disagrees. It compares gusts, not shelter |
| Discoveries are seen | **Met**, judged by `tools/sights.mjs` rather than the journey: understood flying toward, not facing away; 3 of 3 stories keep their place (the check found "Taken" entries had none; fixed) |
| Moving pictures | **Mostly.** "Which makes you want to continue": new in 8 of 10, old in both bay approaches. Movement: new 4, old 2, 4 tie or unclear. Both identical controls caught. Clips predate the ford braiding and the contact shade |
| Carries into flight | **Met.** Gallop lifts off at 39 m/s against 23 standing; with handoffs off the bar fails, as it should |
| Wanderlust | **Open.** `docs/playtest.md` |
| "I am standing in the mark" | **Met on the bar, only partly in spirit.** The in-trench frame was matched to the right aerial figure and the control to neither, but the reviewer said a player would only partly realise: from horse height it reads as an old paved lane, and the spiral and antlers cannot be made out |
| The horse as a hero (asked for, not a row above) | **Below premium.** Fresh reviewers scored it 3/10 on Blender renders (as before the fix pass) and 4/10 on game frames: gallop deformation at the croup, flat hair cards, smooth anatomy, a narrow rear view |

### Still wrong, found by reviewers and helpers, not fixed

- The ridge lift cue the brief asks for does not read in the filmed run: no stills from the
  ridge pass show rising birds or a gust on the water that a player could follow.
- The old build won the bay approach, the opening view, at both hours.
- The pale horse is a weaker focal point than the red cloak was, and reads washed-out from
  behind; the change of shape lost its burst of sparks.
- Hard-edged shadow slabs on the beach, dark blotches on the water, and boughs that block the
  ground approach.
- Trotting at the trench wall, a sole can sit 2 cm off the stone. Hair edges flicker a little.
  From the saddle view there is no horse.
- The ford stones are not solid, and some are about 4 m wide.
- By the stone the day has run into deep dusk on the full trip, so the grove's moving canopy
  light barely reads.

## Contracts

### Hero meshes (`assets/<name>.hero`)

Written by `tools/blender/hero_io.py`, read by `src/render/hero-mesh.js`. Engine space:
metres, +Y up, facing −Z, rest pose, feet (or belly centre for the bird) on the origin.
Model in Blender facing −Y with +Z up; the exporter converts. Up to 64 bones, four weights
a vertex. Vertex data: position, normal, colour (linear RGB; alpha is baked occlusion),
extra (material id, roughness, two free bytes), joints, weights.

### Gaits (`src/sim/gaits.js`)

The one table of footfalls. The ground controller (`src/sim/mount.js`) advances `phase` in
strides with `strideFor`; sound and hoof prints come from the same table; the posed horse
must obey it.

### The ground form keeps its old name inside

`traveller.body().form` stays `'human'` for the ground form (the simulation, the life lab and
the eye's rules key on it) and `'bird'` otherwise. The eye reads `speed`, `airborne`,
`crouch` (C: the horse creeps with its head low) and `singing` (R: a long call). Reading a
stone is anim `read`: the head goes down to it.

### The horse's rig

One owner builds the model, rig, pose and view. Leg bones end in `.LH`, `.RH`, `.LF` or
`.RF`; hind: `femur`, `tibia`, `cannon`, `pastern`, `hoof`; fore: `scapula`, `humerus`,
`radius`, `cannon`, `pastern`, `hoof`. The tail of `hoof.<LEG>` is the sole at rest, on the
ground. Withers about 1.6 m; nose to tail about 2.4 m.

### The wind (`src/world/gust.js`)

One function of place and time, in script and in GLSL: a steady breeze toward (0.83, 0.56),
broken by gust fronts that travel with it, damped in the lee of high ground. `uWind` is
already the clouds' drift, so the shared wind's uniforms are named `uGust*`. The simulation
keeps its fixed breeze, so the ecology's judged runs stand.

### Momentum between shapes

Landing keeps the ground speed it arrives with: held forward or Shift, the horse runs on (a
skim becomes a gallop); holding back flares to a halt. Taking wing keeps the horse's speed
(never less than the bird's slowest, 17 m/s) and its slope.

### The horse (`view.mount`, null in bird form)

```
{ x, y, z,            // metres; y: height of the hooves when standing
  heading,            // radians, 0 = toward -Z, positive turns right
  speed,              // m/s along heading (negative: backing)
  gait,               // 'stand' | 'walk' | 'trot' | 'canter' | 'gallop'
  phase,              // strides; keeps counting up
  lean,               // radians, positive leaning into a right turn
  turn,               // rad/s
  anim,               // 'idle' 'graze' 'move' 'jump' 'fall' 'swim' 'read' 'sing' 'hurt'
  t,                  // seconds in this anim
  vy,                 // vertical speed while airborne
  wind,               // stamina 0..1 (flanks heave as it falls)
  breeze: [x, z],     // world wind, for mane and tail
  appear }            // 0..1 while changing shape
```
`view.heightAt(x, z)` gives CPU ground height near the player, for placing hooves.

`src/render/horse-pose.js` exports `poseHorse(mount, heightAt, rig, memory)` returning
`{ matrices: Float32Array(16 * bones), hooves: { LH, RH, LF, RF } }`. The matrices are
column-major skinning matrices into a frame with world axes whose origin is the mount's
`(x, y, z)`; hooves are world points on the soles. It has no GL or DOM, so `tools/gait.mjs` can judge it in Node.
`rig` is the parsed header of `assets/horse.hero`; `memory` is an object the pose may keep
state in between calls (planted hooves, strands).

`src/render/horse.js` exports `HorseView` with `static async load(gl)`, `draw(frame, view,
planes)` and `drawShadow(frame, view, planes)`.

### The bird

`src/render/bird.js` keeps the class name `Bird` with `static async load(gl)`,
`draw(frame, view)`, `drawShadow(frame, view)` and `tip(pose, side)` (wingtip in world, for
ribbons). `view.pose` has `pos, quat, yaw, pitch, roll, flapPhase, flapAmp, tuck`; `view.bird`
has `speed, roll, pitch, boost`; new: `view.pose.sprint` 0..1.

### Light and shadow

The renderer draws sun shadow maps by calling `drawShadow(frame, view, planes)` on every
solid that has it. In that pass `frame.uViewProj` is the light's matrix for camera-relative
positions and `frame.uOrtho` is 1; shaders must place vertices with `project(rel)` from
`PROJECT_GLSL` and only `discard` in the fragment stage. Whatever is lit by the sun gets its
shadow term through `birdShadow(worldPos)`, which now includes the maps.
