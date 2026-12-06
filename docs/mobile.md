# In the hand: phones and tablets

An engineering log of making Fernweh play on a phone (iOS Safari, Android Chrome) without
changing what a desk sees. Worked as a loop: audit, analysis, one hypothesis, one change, the same
measurement again, a verdict. 4 and 5 December 2026.

**What this could and could not measure.** No real phone was in reach. Everything was measured in
Playwright's headless Chromium shaped like a phone (852×393 at 3×, touch on, processor slowed
four times), with real touches sent through the browser, and checked once in Safari on a simulated
iPhone 17 (iOS 27). The Mac is shared with other work and was busy throughout (load 10 to 110), so
times are given as before and after taken in turn, or as shares, never as promises of a frame
rate. Counts (triangles, bytes, draw calls, rebuilds) and pictures are exact. The overlay shows
the 99th frame of a hundred and counts hitches, for a real device; they are not tabled here,
because on this machine the slowest frames belong to whatever else was running. Section 4 lists
what only a real device can say.

## 1. System map and baseline

**The game.** Plain ES modules, no build, no libraries. A WebGL2 renderer of its own
(`src/render/`, `src/gl/gl.js`): the land is rendered into nested float textures and drawn from
them; trees and grass are planted on the GPU and drawn instanced from cached records; three sun
shadow maps; volumetric clouds; a float colour buffer, temporal anti-aliasing and a composite pass.
85 shader programs. The simulation steps at a fixed 120 Hz (`src/core/loop.js`) and drawing
interpolates. Input (`src/core/input.js`) turns keys, mouse and gamepad into intentions (`x`, `y`,
`flap`, `dive`, `transform`, ...) that flight and the horse read; nothing downstream knows what
device they came from.

**Telemetry added for this work** (nothing runs until asked for):

- `?perf=1` or `__fernweh.probe` (`src/core/probe.js`): frames a second, frame gap at the middle,
  95th and 99th of a hundred, hitches, time in ticks and in drawing, GPU time where the browser has a
  timer, draw calls, triangles, graphics memory and texture count (`gl.tally`), and thumb to
  frame: from a touch to the frame that shows it, and the page's own share of that.
- `node tools/mobile-cost.mjs`: opens the game as a phone and reports opening time, memory,
  triangles and calls by pass, frame cost against picture size, script cost by phase with the
  processor slowed, and what is allocated each frame, by function.
- `node tools/touch.mjs`, `node tools/pace.mjs`, `node tools/away.mjs`: judges with claims and
  controls, described under the iterations they belong to.

**Baseline** (phone shape, before any change):

| | |
|---|---|
| Opens | 6.5 to 6.9 s with the processor at a quarter |
| Picture | 2556×1179 = 3.01 MP (every device pixel) |
| Graphics memory | 438 MB in 57 textures |
| Script memory | 10 MB live and 72 MB of typed arrays, after a collection, in flight |
| Touch | none: keys, mouse and pointer lock only. The README said "Desktop only" |
| Safe areas, turning, hiding | `viewport-fit=cover` present, nothing using it; a lost WebGL context ended the page |

| Scene | Triangles a frame (calls) | of which plants | Frame cost, this GPU | Script, drawing: median / 95th | Allocated a frame |
|---|---|---|---|---|---|
| low over meadow | 3.7M (139) | 2.3M | 1.1 to 2.0 ms per MP | 11.1 / 14.8 ms | 1.73 MB |
| on foot in the meadow | 5.79M (134) | 4.70M | 1.5 to 2.4 ms per MP | 9.7 / 11.5 ms | 1.61 MB |
| forest from 120 m | 3.31M (127) | 2.30M | 1.4 to 2.2 ms per MP | 8.9 / 11.8 ms | 1.16 MB |
| inside the cloud layer | 1.11M (74) | 0 | 1.6 to 2.2 ms per MP | 5.2 / 7.0 ms | 0.83 MB |

Triangles are counted once the ground in reach has been planted (the first view after opening
still reads 3.6 to 3.7M from run to run; the others are exact). Frame cost is the slope over three
picture sizes in four runs, and its spread is this machine's load. Script times and
allocation are with the processor slowed four times, the middle of three rounds, as the tree
stood before I4 (the first reading on the untouched tree, one run on a busier machine, was 10 to
13 ms and 1.1 to 1.8 MB). Desktop baseline: `npm run bench`, eleven
scenes at 2429×1366, medians 9.7 to 17.0 ms over five runs.

## 2. What was in the way, in order

| # | Finding | Evidence | Answered by |
|---|---|---|---|
| 1 | It could not be played: no way to steer, beat, land or open anything without keys and a locked mouse | reading `input.js`, `main.js`, `ui.js` | I2 |
| 2 | It would not draw on most phones: the land's whole-float textures were read with the GPU's own blending, which needs `OES_texture_float_linear`; without it those textures are incomplete and read as black | `gl.js`, `world.js`; `?filter=0` reproduces it | I1 |
| 3 | It would not open in Safari on the simulated iPhone: "Framebuffer incomplete: 0x8cdd", the planting pass's four RGBA32F targets (512 bits to a pixel) refused | seen on the glass in the simulator | I7 |
| 4 | Three megapixels at 1.1 to 2.4 ms each on a fast desk GPU; a phone has a fraction of that fill rate, and the old pacing started at every pixel and gave up at 50% | fill cost table above; `tools/pace.mjs` models | I3 |
| 5 | The old pacing judged by the middle frame of eighty, which calls a mix of 16.7 and 33.3 ms frames "fine" (it settles at about 42 a second), and read a screen held to 30 Hz (Low Power Mode) as a slow GPU, shrinking the picture to its floor for nothing | `tools/pace.mjs`, the old controller run as the control | I3 |
| 6 | Drawing cost 9 to 11 ms of script a frame near the ground at phone processor speed and threw away 0.8 to 1.7 MB a frame, most of it re-gathering and re-uploading plant records that had not changed | `mobile-cost.mjs` phases and allocation profile | I4 |
| 7 | A hidden page that the phone throws out, or a lost context, lost the journey | reading `main.js` | I6 |
| 8 | 438 MB of graphics memory; 50 MB of it three 2048² shadow maps sized for a desk's picture | `gl.tally` | I3, I5 |
| 9 | On foot, 3.7M of the 5.8M triangles a frame are grass. Shrinking the picture cannot shed them | counts below | I8 (not shipped) |
| 10 | Notch, home bar, browser bars sliding, turning the phone, portrait | reading `ui.css`, `main.js` | I2 |

Controls were designed around what this game asks of hands, not copied from a template: flight is
one continuous steer plus two things held (beat, fold) and one tapped (change shape); the horse adds
looking, three held things and a toggle. So: one floating stick, and few large pads named for what
they do.

## 3. Iterations

### I1. A land that draws without float blending — Validated, then replaced by main's (section 6)

> **Since 2026-12-05 the hand blend below is gone.** Main brought its own answer to the same
> finding: where the GPU cannot blend whole floats, the land's textures are made as half floats,
> which every WebGL2 GPU blends (`src/world/terrain-map.js`). The merge keeps main's and removes
> `LAND_BLEND` and `landTexel`. What is kept from here: the test that the extension really works,
> and `?filter=0`, which now forces main's half floats. Section 6 has the measurements.

- **Bottleneck:** finding 2. **Hypothesis:** if whole-float textures are read texel by texel and
  the land's shaders blend the four neighbours by hand wherever the GPU cannot, the game draws
  the same picture on a phone. **Target:** boots with blending forced off, no GL errors, picture
  within a few levels of the blended one. **Risk:** four reads for one in the land's shaders; a
  visible seam if the hand blend differs.
- **Change:** `gl.js` asks for the extension and then tests that it works (a 2×1 texture must
  read a half between its texels; some drivers claim it and do not do it). Without it, float
  textures are set to nearest and shaders are compiled with `LAND_BLEND` (`landTexel` in
  `src/shaders/world.js`, also `sleeper-shaders.js`, `composite.js`). `?filter=0` forces the path.
- **Result:** boots and flies with 0 GL errors. Against the blended picture in five scenes, each
  with its ground planted: mean difference 0.002 to 0.63 of 255, at worst 1.5% of channels more
  than 8 off (on foot; 1.7% at the phone's own 1704×786); the same build twice differs by 0. The
  target said "a few levels" and single channels miss it: the worst is 23 at the wake, 50 over
  the meadow and 134 on foot. On foot the difference is a speckle spread evenly over the grass,
  one blade edge at a time, with no patch and no seam; side by side the two pictures are not told
  apart. The verdict stands on that, and on what these GPUs drew before, which was black. What the path costs a frame could not be told here:
  six pairs in turn at 12 MP read the hand blend 6 to 15% dearer in the middle, but single pairs
  ran from 0.6 to 1.7, as far apart as one build against itself. It is four reads for one in
  the land's shaders, and it runs only where the land could not be drawn at all.
- **Desk:** untouched where the GPU blends floats (the test passes, the old path runs).

### I2. Hands on glass — Validated in Chromium, seen working in Safari

- **Bottleneck:** findings 1 and 10. **Hypothesis:** a floating stick that writes the same
  `steer` intention the keys write, and pads that press the same intentions, give touch the
  whole game with no second input path to keep in step. **Target:** `tools/touch.mjs`, every
  claim against a control: the stick turns and pitches exactly as the keys do; every pad does what
  its key did; nothing held is under 44 px, under the notch or on another; a desk is left
  exactly as it was. **Risk:** the mouse events a touch also sends; a thumb dropped by a layout
  change; latency.
- **Change:** `src/ui/touch.js` (new), `input.js`, `ui.js`, `ui.css`, `main.js`.
  - Left 45% of the glass: a stick that appears where the thumb lands (58 px reach, a dead middle
    tenth, a gentle curve, and it follows a thumb that slides past its rim).
  - Right: round pads on arcs under the thumb. On the wing **Beat** (80 px), **Dive**, **Land**;
    on hooves **Spur**, **Leap**, **Fly**, **Creep** (a toggle), **Call**, and **Read** when a
    stone is near; in the hunt **Bite**, **Skin**, **Plain**, **Back**. A thumb may slide
    from one held pad's start and stay held; pads appear and go without dropping a held thumb.
  - On hooves a drag anywhere on the right looks around (even starting on a held pad), and the
    stick turns the eyes too, so one thumb can ride. On the wing a quick sideways flick rolls.
    In photo mode one finger orbits and two pinch.
  - Three bars open a sheet for everything else (journal, help, view, photo, sound, compass,
    inverted pitch, full screen); sheets have a close button; lines that named keys name what is
    under the thumb ("Stick up to run, ever faster · Spur · Leap · Creep · Call").
  - Found by capability: `(hover: none) and (pointer: coarse)` at boot, and any real touch after;
    never a device name. A mouse after a touch is ignored for 800 ms so one tap is not two things.
  - Edges: every HUD element is inset by `env(safe-area-inset-*)`; sheets are sized in `dvh`;
    a rebuild of the picture waits 180 ms for the phone to stop turning; an upright picture is
    given a wider angle so the land does not turn into a slit; `touchcancel`, blur and hiding let
    everything go; a short buzz on a held pad where the device and the page's activation allow.
  - `index.html`, `manifest.webmanifest`: theme colour, and "add to home screen" opens with no
    browser bars, on its side. That is the only whole screen an iPhone gives a page; the menu's
    **Fill the screen** is shown only where the browser has full screen.
- **Result:** `tools/touch.mjs`, 31 claims, all hold. Stick against keys: 0.78 rad/s of turn and
  1.15 rad of pitch from both. Three fingers each keep their own. Nearest pads are 18 to 28 px
  apart in every layout, upright included, inside a 59 px notch and a 21 px home bar. One tick
  after a thumb moves, the bird has banked exactly what a key gives; the page's own share of thumb
  to frame is one frame (measured 9.7 ms of a 66.9 ms total whose remainder was the busy machine
  delivering the event). Controls: on a 1280×720 desk no touch layer exists and the lines name
  keys. In Safari on the simulated iPhone the title shows the thumb hints, the pads clear the
  Dynamic Island, and a thumb on the stick turned the bird from east to south.
- **Desk:** `npm run check` 7 of 7 with the same frame hash as before (`4bbffda3465b`).

### I3. A pixel budget, and pacing that knows what a phone is — Validated in simulation and end to end in Chromium

- **Bottleneck:** findings 4 and 5. **Hypothesis:** a phone that starts at two device pixels to
  each CSS pixel, and is paced by the mean frame time with steps as large as the slowness asks and
  a way back when shrinking bought nothing, reaches a smooth sustainable picture in seconds and
  never gives up pixels for a slowness that is not about pixels. **Target:** `tools/pace.mjs`, a
  simulation of machines (fixed cost plus cost per megapixel, pipelined or strict vsync, with
  noise), new controller against the old one run verbatim. **Risk:** oscillation and rebuild
  hitches; a softer picture at 2:1.
- **Change:** `src/core/pace.js` (new), wired in `main.js`. On a desk the old logic is kept word
  for word. In the hand: begin at `min(1, 2 / devicePixelRatio)`; floor at one device pixel per
  CSS pixel (held between 34% and 50% of full); judge the mean without the two longest frames, every 80 frames or
  1.4 s; step down by the square root of the overshoot; if the whole way down did not shorten
  frames by 8%, go back up to where it started and accept that pace (a 30 Hz screen, a wait that
  is not for pixels); a failed step up returns to the size before it and waits twice as long.
- **Result** (was → now):

| Machine | Old | New |
|---|---|---|
| Slow for its pixels (5 ms + 9.5 per MP) | 42 a second at 1.95 MP after 23 s and 5 rebuilds | 56 a second at 1.34 MP, 0 rebuilds |
| Very slow (8 ms + 30 per MP) | 31 a second; 21 s spent under thirty | 53 a second at 0.36 MP; 1.3 s under thirty |
| Screen held to 30 Hz, GPU with room | shrinks to 52% | stays at 67% |
| Slow, but not for pixels (strict vsync) | shrinks to 52% for the same 30 a second | stays at 67% |
| 30 Hz for a minute, then back | — | 100% → 100% → 100%, 60 a second after |
| An hour alone / an hour held to 30 | — | 0 rebuilds / 24 rebuilds |
| Control: eight desk machines | | paced identically to before, 0 differ |

  End to end in the phone-shaped page: boots at 1704×786 using 325 MB (was 2556×1179, 438 MB);
  with a synthetic 6 ms + 30 ms per MP GPU wait it went 67% → 40% at 1.1 s → 34% at 2.5 s and
  held a 16.8 ms median.
- **Visual cost:** 2:1 against 3:1 at the phone's own pixels: PSNR 34.7 dB, slightly softer
  ridge lines and grass blades. Adaptive: a phone that holds sixty with room climbs back to every
  pixel. `?quality=1` fixes the size.
- **Desk:** none; the control claim is that every desk is paced exactly as before.

### I4. Less script and less garbage in the draw path — Validated

- **Bottleneck:** finding 6. **Hypothesis:** plant records that have not changed need not be
  gathered and uploaded again, and the per-frame allocations in posing and gathering can be
  pooled, without changing one pixel. **Target:** script time in drawing and bytes allocated a
  frame, old tree and new taken in turn; every picture hash identical. **Risk:** a stale buffer
  (a felled tree still standing); a pooled array aliased across frames.
- **Change** (`src/render/vegetation.js`, `horse-pose.js`, `bird-pose.js`, `creature-pose.js`,
  `creatures.js`, `sleeper.js`, `wonders.js`, `ground.js`): each view of each plant ring
  remembers the stamped tiles it last took and re-sends only what follows the first change; tile
  cache keyed by whole numbers instead of strings; one ring sorted instead of all; frame uniforms
  set once per program; hair, wing and leg maths done in place or in pooled scratch.
- **Result** (processor at a quarter, three rounds in turn, median of rounds):

| Scene | Drawing, median | 95th | Allocated a frame |
|---|---|---|---|
| low over meadow | 11.1 → 8.4 ms (−24%) | 14.8 → 11.8 | 1728 → 830 KB (−52%) |
| on foot in the meadow | 9.7 → 6.3 ms (−35%) | 11.5 → 8.5 | 1609 → 636 KB (−60%) |
| forest from 120 m | 8.9 → 6.7 ms (−25%) | 11.8 → 9.7 | 1161 → 452 KB (−61%) |
| inside the cloud layer | 5.2 → 4.6 ms (−12%) | 7.0 → 6.1 | 834 → 372 KB (−55%) |

  Plant data sent to the GPU each frame: 3.6 MB → 0 standing on foot, 3.3 → 1.2 MB gliding.
- **Proof of no visual change:** thirteen scenes and journeys (fixed views, two 480-tick
  journeys with every frame hashed, felling 946 trees, 300 live frames, the grove) hash
  identically before and after, pictures and the numbers behind them. A read-back of every plant
  buffer against a plain gather over live play found 0 wrong records in about 28 million; with
  the stamp on felling removed, both checks fail, as they should.
- **Desk:** the same code path. `npm run check` 7 of 7, same frame hash; the bench in section 4
  reads most scenes a little faster and none slower beyond its noise.

### I5. Shadow maps the size of the picture they fall in — Validated for memory

- **Bottleneck:** finding 8. **Hypothesis:** at a phone's picture size, 1024² maps cast the same
  shadows as 2048² and free three quarters of their memory. **Target:** graphics memory by
  `gl.tally`; picture difference on foot in low and morning light. **Risk:** softer edges on the
  near map.
- **Change:** `Shadows` takes its size; in the hand it is 1024 (`?shadows=2048` to compare).
- **Result:** 325 → 289 MB in the phone-shaped page. Against 2048: PSNR 49 dB on foot in morning
  light with the horse's shadow across the frame, 60 dB over the meadow from the air; side by
  side the shadow's edge is not told apart. No time is claimed: on this GPU the difference was
  below the noise of the measurement.
- **Desk:** unchanged (2048).

### I6. A journey that survives the page being taken away — Validated

- **Bottleneck:** finding 7. **Hypothesis:** keeping the traveller's place whenever the page is
  hidden, and forgetting it when the page is shown again or left in the ordinary way, lets the
  next page tell "thrown out" from "reloaded" on every browser, with no flag from the browser.
  **Target:** `tools/away.mjs`. **Risk:** resuming when the player meant to start again; a
  machine that cannot hold the world reloading for ever.
- **Change:** `main.js`, `loop.js`, `ui.js`. Place, heading, hour and shape go to
  `sessionStorage` on `visibilitychange`, and are removed on return or on `pagehide`. A lost
  context stops the loop (it can be gone a frame before the event says so; the loop now asks),
  keeps the place and says so with a button; a page that has run 30 s reloads itself when the
  context returns, a younger one waits for the touch. The reloaded page starts flying where it
  was, on hooves if it was on hooves, and sound waits for the first touch as browsers require.
  Hiding already paused sound; frames stop with the browser and at most a quarter second of
  simulation is made up on return.
- **Result:** 11 claims hold, among them: the browser's own renderer process killed while hidden,
  then loaded: flying, 4 m on, same hour; control, an ordinary reload: the title, 3.7 km from
  where it was hidden; a context lost on hooves comes back on hooves at a touch, and by itself
  after a while.
- **Not done:** the hunt and the duel do not resume, only the journey; the GPU state is rebuilt
  by reloading (about the opening time), not in place.
- **Desk:** this one does change a desk, for the better: a tab the browser discards while hidden
  now comes back in flight where it was, and a lost context shows the message and the button
  where it used to leave a dead picture. A page reloaded or closed in the ordinary way is as
  before (the control claim).

### I7. Planting where four float targets at once are refused — Validated in Safari on the simulator, then replaced by main's (section 6)

> **Since 2026-12-05 the two halves below are gone.** Main plants with four, two or one output a
> pass, whichever the GPU accepts (`outputsPerPass` in `src/render/vegetation.js`, held by
> `tools/portable-planting-check.mjs`). The merge keeps main's and removes `FIRST_HALF`,
> `SECOND_HALF` and `?planting=halves`. The framebuffer error that names its formats is kept.

- **Bottleneck:** finding 3. **Hypothesis:** the failure is the 512 bits a pixel of four RGBA32F
  targets; two passes into two targets each will be accepted and plant the same plants.
  **Target:** the game opens in Safari on the simulated iPhone; pictures identical with the
  fallback forced on a desk. **Risk:** planting twice costs twice (it runs for one batch of
  tiles a frame at most, only while new ground comes into reach).
- **Change:** `vegetation.js` tries the four-way target and, if the GPU says no, builds two
  two-way targets and compiles the planting shader twice, each keeping half its outputs
  (`FIRST_HALF`, `SECOND_HALF` in `src/shaders/plants.js`). `?planting=halves` forces it. The
  framebuffer error now names its formats and size, because a phone has no console.
- **Result:** Safari on the simulated iPhone 17 goes from the error to the title at 60 a second
  and into flight. Forced on a desk, all thirteen picture and number hashes are identical to the
  one-pass path, which is itself identical to before.
- **Unknown:** whether real iPhones refuse the four-way target or only the simulator's GPU does.
  Either way the page now asks the GPU and does not assume.
- **Desk:** the four-way target is tried first and accepted, so the one pass runs as it did.

### I8. Thinner far grass — measured, not shipped

- **Bottleneck:** finding 9. On foot in the meadow the far grass ring draws 29,000 clumps of 78
  triangles (2.3M) and the near ring 10,000 of 138 (1.4M), of 5.8M in the frame. This is cost
  that shrinking the picture cannot shed, and on a phone limited by vertices it would decide the
  frame rate.
- **Why not shipped:** nothing here can say a phone needs it. On this GPU, drawing 60% of the far
  ring's blades read as anything from 13% faster to 11% slower across three scenes, against a
  same-again noise floor of −5 to +14%: no finding. A tier applied because the machine is a phone would be a guess, and a visible one.
- **What became of it:** the `?grass=0.6` hook was taken out when this work was merged with
  main (2026-12-05). Main had by then rebuilt the grass on its own: fewer, larger tiles, far
  clumps of three fans of five blades instead of ten single blades (so a prefix of the mesh is
  no longer a thinner clump), and a lever of its own in `pace.js`, `grassTarget`, that draws the
  far grass in to 65% of its reach when the desk cannot keep up. The phone pacer (`createHand`)
  does not pull that lever: main gives the grass back only at full picture size, which a phone
  seldom reaches, so on a phone it would stay cut for good.
- **Desk:** main's own grass lever, unchanged.

## 4. Where it stands, and what a real device must say

**After, in the phone-shaped page** (same tool, same scenes as the baseline):

| | Before | After |
|---|---|---|
| Touch | none | the whole game (I2) |
| Picture at opening | 2556×1179 = 3.01 MP | 1704×786 = 1.34 MP, climbing to every pixel on a phone that holds sixty with room |
| Graphics memory | 438 MB | 289 MB |
| Textures, programs | 57, 85 | 57, 86 (the blend test) |
| Script memory after a collection, in flight | 9.7 MB and 71.9 MB of typed arrays | 9.9 MB and 71.9 MB |
| Opening, processor at a quarter, three in turn | 6.5, 6.5, 6.9 s | 6.5, 6.7, 6.8 s |
| Triangles a frame | 3.7M, 5.79M, 3.31M, 1.11M | the same: nothing was taken out of the picture |
| A 12 MP frame at this GPU's quietest of six in turn (meadow, forest, cloud) | 18.6, 21.4, 21.5 ms | 18.6, 20.7, 21.5 ms |
| Script in drawing, and thrown away a frame | | 12 to 35% less, and 52 to 61% less (I4, in turn) |
| Hidden and thrown out, or the context lost | the journey is lost | picked up where it was (I6) |
| Safari on the simulated iPhone | stops at the planting framebuffer (seen before I7) | opens and flies (I7) |

What a pixel costs is unchanged, as it should be: on the ordinary path the shaders make the reads
they always made. The gain a phone's GPU sees is in how many pixels are asked of it, and that is
now the pacing's to decide.

**Desk parity.** `npm run check` 7 of 7 with frame hash `4bbffda3465b` before and after every
iteration. `npm run bench`, baseline and current taken in turn five times (twice with
the order swapped): by scene, the middle ratio of current to baseline runs from 0.76 to 1.05, and
0.96 over all eleven. The three scenes that read 1.05 or near it (the grove, the ford, over the
grove) were taken six more times with the order swapped each round and read 0.96, 0.99 and 0.94.
No scene is slower beyond what the machine does between two runs of one build (a single round
moved by as much as 0.3 to 1.4). Nine of eleven read below one, which is I4's saving at a desk's
speed; no figure is claimed for it.

**How the in-turn figures were taken.** The baseline is the commit this work began from
(`7a81ed8`) with only the telemetry added, kept in a second folder and served by the same tools:
`node tools/bench.mjs --root DIR [--seed 42]` and `node tools/mobile-cost.mjs --root DIR --only
boot,work,fill` take a `--root`. One build is run, then the other, several times, with the order
swapped between rounds; a ratio is taken within each round and the middle one reported. The 12 MP
frame is `?quality=2` in the phone-shaped page, seven `burst(30)` a scene. Script memory is read
after a forced collection (the first readings, 133 against 141 MB, were what opening had left
lying about).

**To check on real devices** (`?perf=1` shows the numbers on the glass):

1. **It opens.** iPhone (Safari) and a mid-range Android (Chrome): the title appears and the
   first line of the overlay shows a picture size. If a framebuffer error shows, its text now
   says which formats.
2. **Heat.** Ten minutes over the meadow and on foot. Watch the picture size and frames a second
   in the overlay: the size should settle, not hunt. The thresholds in `pace.js` (6% slow, 1.5%
   quick, 8% "helped") are judgement; tune them here.
3. **Low Power Mode / battery saver** (30 Hz): the picture should stay at its size, not shrink.
4. **The meadow on foot.** Compare frame time with the far grass at full reach and drawn in to
   65% (`grassTarget`, the desk's lever). If it falls clearly, let `createHand` pull it at the
   point where a way down in picture size bought nothing, with the same undo.
5. **Hands.** Reach of the pads with the phone held naturally, left-handed use, a thumb resting
   on the edge of the glass, the buzz on a held pad (Android only; iOS has no vibration).
6. **Edges.** Notch and home bar in both landscape directions; browser bars sliding on scroll
   gestures; turning mid-flight; home-screen launch (full screen, on its side).
7. **Away and back.** Switch apps for a minute and return; open several heavy tabs until the
   page is thrown out, then return: it should pick up flying where it was.
8. **Sound.** The recorded pieces are Ogg; Safari may not play them and the generated score
   carries on without them (already the fallback). Confirm, or add AAC copies.
9. **Memory.** 289 MB of graphics memory at 2:1 is still a lot for a 4 GB phone (and about 80 MB
   of script memory beside it). If contexts are
   lost in play, the next things to shrink are the land's float textures and the cloud volumes.
10. **Shader compile** on Mali and Adreno: 86 programs are compiled at opening. If opening is
    long there, compile in parallel (`KHR_parallel_shader_compile`) behind the loading words.

**Left as they are, on purpose.**

- A desk is still paced as main paces it (`decide` in `src/core/pace.js`, with its grass lever),
  including two faults of the old logic (the middle frame, and shrinking under a 30 Hz cap such
  as Chrome's Energy Saver). Moving desks to the hand's pacing would be a desk change, and was
  not asked for.
- The sheets' `backdrop-filter: blur(22px)` is expensive on some phone GPUs; it is only up while
  a sheet is open and the world behind is still, so it stays until a device says otherwise.
- Remaining allocators (about 0.4 to 0.8 MB a frame): the horse's pose outside its hair,
  `Math.hypot`, the simulation and signs. Not in the draw path's top anymore.

**Verdicts in one line.** I1 float blending: validated. I2 touch controls: validated in Chromium,
seen in Safari. I3 pixel budget and pacing: validated in simulation and end to end. I4 script and
garbage: validated, pictures identical. I5 shadow maps: validated for memory. I6 hiding and lost
context: validated. I7 planting fallback: validated in Safari on the simulator. I8 thinner grass:
not shipped; needs a device.

## 5. Merged with main (2026-12-05)

This work was merged into main as it stood after the sea, the dolphin and the new grass came in
(`claude/mobile-best-of-breed`). What the merge had to decide:

- **Pacing.** Main had moved the desk's rule into `src/core/pace.js` as `decide`, with a grass
  lever. The desk keeps main's rule word for word; the hand's pacer lives beside it as
  `createHand`. `tools/pace.mjs` now judges `createHand` against a desk built from `decide`, and
  checks that `decide`, with no meadow to cut, makes every choice the old rule made.
- **Grass.** Main's far grass is drawn only out to a reach the pacer can draw in; that reach is
  kept inside the cached gather (I4), and each grass tile's distance is measured every frame for
  it. `?grass=` is gone (I8).
- **Away and back (I6).** A page picked up after being thrown out starts where it was, instead
  of at main's departure point. A swimmer comes back as a dolphin in the sea, at least a metre
  down (`tools/away.mjs` now checks this).
- **Words.** Main's new lines go through the same rewording for thumbs: the landing line names
  Dive, the plunge line names Land, and the dolphin's line names the pads. On touch, a prompt
  waits while the words said on taking wing are up, and the passing note sits under them.
- **The sea by touch is partial.** In the sea the flight's pads still do something: Beat rises,
  Dive sprints and Land surfaces. There is nothing to sound with yet (R), and nothing is written
  for swimming on the touch help sheet. In portrait, a reef's name can sit under the stick and pads.

**Checked after the merge.**
- All 25 of main's checks pass on main and on the merge, and their output differs only in timings.
- The `npm run check` hash is identical: 1fc4e3f903d2.
- The desktop picture is identical to main in all six views, in two runs each, and also with the
  far grass drawn in to 65%.
- At one fixed phone size, with shadows made equal, the phone-shaped picture is identical to main.
- The cached gather held exactly what a plain gather would, about 16 million records in all,
  including while the reach of the grass moved.
- This work's own suites pass: touch (31/31), pace (10/10) and away (12/12). `tools/pace.mjs` from
  #18 and from the merge print the same decisions on every machine. Swimming by touch is not yet in
  `tools/touch.mjs`.
- In Safari on a simulated iPhone 17 the merged build starts, flies, and enters the sea.

**Numbers above this section were taken before the merge.** On the merge, in the same phone-shaped
page: 305 MB of graphics memory (not 288), 88 programs (not 86), and 1.1M to 2.2M triangles a frame
across the four scenes (not 3.2M to 5.9M), most of the fall being main's own lighter grass. Main itself
still opens at 3.01 MP on that page; the merge at 1.34 MP.

## 6. Merged with main again (2026-12-05, main at b96126e)

Main had moved on by four merges (the home arch, the regional stands, the kelp sea, the Wizard
Duel and, while this was being checked, the Sun-Reader on foot in the Hunt) and, among them, its
own answers to two things this work had answered. Two answers to one question is one too many,
so the merge keeps main's and removes ours.

**Taken from main, ours removed.**
- **Land without float blending (was I1).** Main makes the land's textures as half floats
  (`rgba16f`, `rg16f`) where whole floats cannot be blended. Ours read whole floats four times
  and blended by hand. `LAND_BLEND` and `landTexel` are gone from `gl.js` and the shaders.
- **Planting where four targets are refused (was I7).** Main plants with four, two or one
  output a pass (`outputsPerPass`), and `tools/portable-planting-check.mjs` holds it to that.
  `FIRST_HALF`, `SECOND_HALF` and `?planting=halves` are gone.

**Kept, because main has nothing like it.**
- The test that float blending really works before it is trusted (`blendsFloats` in `gl.js`);
  it now decides `gl.floatLinear`, which main's fallback reads. `?filter=0` forces main's path.
- `gl.tally`, `destroyTexture`, and the framebuffer error that names its formats and size.
- The cached gather (I4), now with main's plant buffers that begin small and grow: when one
  grows, the GPU's copy is made again and all of it is sent, not only what follows the unchanged.
- The tile cache keyed by row (I4). Main's tools read the cache as one flat map, so it is
  wrapped (`Tiles` in `vegetation.js`) to be read that way while lookups allocate nothing.
- Touch, the hand's pacing, away and back, the probe.

**What main's fallback costs the picture.** With blending forced off (`?filter=0`), against the
full picture on the same build: mean difference 5.5 of 255 on foot (20% of channels more than 8
off, worst 184), 2.0 over the meadow, 0.5 over the forest, 0.1 and less at the wake, in cloud
and from high up. The hand blend this replaces was 0.002 to 0.63. Seen side by side the two are
hard to tell apart: grass blades and ground detail shift a little. It is what main chose, it is
simpler, and it is one read where ours was four. Whether real phones take this path at all is
still for a real phone to say (section 4).

**Touch, with main's new things.**
- The title has another row (Hunt, Wizard Duel). On a phone on its side the name gives up some
  size so that all of it fits.
- The hunt's own notices name keys, and they are now said for fingers too, as the prompts are.
  `tools/touch.mjs` reads every prompt in the sources that names a key and fails if one would
  still name it to a thumb.
- **The Wizard Duel by touch is partial.** Bite strikes and a quick stroke to the side rolls.
  There is nothing on the glass for Skybolt, the beast's special or the challenge to the ground
  (R), for the Ward (C), or for the dash on foot (Q/E), so the lines said for fingers leave them
  out. The duel's two health bars overlap the Bite pad on a phone on its side and run off the
  glass upright.
- **The sea by touch is as it was:** steered and swum, nothing to sound with.

**Checked after this merge.**
- 55 of main's 56 checks pass on the merge and the same 55 on main, the three for the
  Sun-Reader among them; their output differs only in timings and in what follows the wall
  clock. The one that fails, `tools/trust-check.mjs`, fails the same way on main itself (its
  own test shader does not link).
- The `npm run check` hash is identical to main's: 3513b283e0bd.
- Pictures identical to main, pixel for pixel: six desk views at 1280×720; six at one fixed
  phone size with shadows made equal; six with float blending refused in both; the regional
  stands and under the sea in world 42; and six with the far grass drawn in to 65%.
- The cached gather held exactly what a plain gather would over about 22 million records, with
  the reach of the grass moving and with every buffer forced to grow. With the fix for growing
  taken out, the same test found 868 stale buffers (that control was run before main's last
  merge; `vegetation.js` has not changed since).
- This work's own suites pass: touch (36/36), pace (10/10), away (12/12).
- In Safari on a simulated iPhone 17, with all of main in: the title, flight by the stick, the
  Hunt landed in and the Sun-Reader walked out as. Seen one merge earlier (main at f78348c) and
  not again after the Sun-Reader came in: the title upright and on its side, a Wizard Duel begun
  and flown by touch, and with `?filter=0` the title and the sea as a dolphin.
- Counts on the phone-shaped page: 305 MB of graphics memory, 87 programs (main now loads the
  Sun-Reader only for the Hunt), 1.1M to 2.2M triangles a frame, opening at 1.34 MP where main
  opens at 3.01 MP.
