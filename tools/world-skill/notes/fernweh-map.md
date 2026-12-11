# Fernweh: where each part lives

This note is only for work inside the Fernweh repository. It maps the technique onto the
source at commit `8cf5ad2`, lists the things that must be changed together, and records
what the review that produced this skill found. Line numbers drift; search for the quoted
text if a line has moved.

## Contents

1. Where each part lives
2. Commands
3. What must stay in step
4. Rough edges found in review
5. Where the excerpts in these notes came from

## 1. Where each part lives

Fernweh has no build step and no libraries. Shaders are template strings in script
modules, composed by splicing shared blocks of GLSL into each other.

| Part | Files | Note |
|---|---|---|
| The order of a frame | `src/render/renderer.js` | read this first; `surface()` is the frame |
| GL helpers | `src/gl/gl.js` | programs, textures, targets, `fullscreen` |
| Noise and hashing | `src/shaders/common.js` | land-function.md |
| The land function | `src/shaders/terrain-gen.js`, `src/shaders/biome.js` | land-function.md |
| The land cache and height probes | `src/world/terrain-map.js` | land-cache.md |
| Shared GLSL every reader includes | `src/shaders/world.js` | `terrainAt`, `shadeAt`, `woodland`, `coverageAt`, shadows, `litSurface` |
| Drawing the ground | `src/render/ground.js`, `src/shaders/terrain.js`, `src/shaders/detail.js` | drawing-the-land.md |
| Sky tables | `src/shaders/atmosphere.js`, `src/render/sky-luts.js`, `src/shaders/sky.js` | light-and-air.md |
| Object shadow maps | `src/render/shadows.js` | light-and-air.md |
| The hour and the sun | `src/world/clock.js` | light-and-air.md |
| Composite: air, sea, mist | `src/shaders/composite.js` | light-and-air.md, water.md |
| Under the sea | `src/render/undersea.js`, `src/shaders/undersea.js` | water.md, section 7 |
| Clouds and weather | `src/render/clouds.js`, `src/shaders/clouds.js`, `src/render/noise-textures.js`, `src/world/weather.js` | clouds.md |
| Temporal filter, bloom, display | `src/render/post.js`, `src/shaders/post.js` | steady-image.md |
| Planting | `src/render/vegetation.js`, `src/shaders/plants.js`, `src/render/plant-meshes.js` | planting.md |
| Wind | `src/world/gust.js` | planting.md, section 6 |
| Loop, pacing, frame probe | `src/core/loop.js`, `src/core/pace.js`, `src/core/probe.js` | proving-it.md |
| The page handle | `src/main.js`, search for `window.__fernweh` | proving-it.md |
| Biome names for script | `src/world/biomes.js` | a hand mirror of `biome.js` |

## 2. Commands

| Command | What it does |
|---|---|
| `npm run play` | serves the game locally |
| `npm run check` | `tools/check.mjs`: determinism, streamed terrain against a full bake, flight never under the ground, and more, each with a control |
| `npm run check:cinematic` | six checks of authored places and of planting under phone limits. One of them, `tools/regional-stands-check.mjs`, reads the planted records and counts them by species around chosen sites: a ready census for any change to what grows where |
| `npm run capture -- --out DIR --shots shots.json` | fixed screenshots through the real renderer. No standing shot list is committed: write one for the change and keep it with the change's notes. `tools/bench.mjs` holds named poses for the heavy scenes that can be borrowed |
| `npm run bench` | median and 95th-percentile frame time in the heavy scenes |
| `node tools/wind.mjs` | the gust in script against the gust in the shader. **Not part of `npm run check`.** |

The repository's own `verify-fernweh` skill drives the running game with real clicks and
keys and collects proof. Use it when a change has to be shown working in play; use the
commands above when a change has to be shown not to have broken the world.

The tools find a headless browser under the Playwright cache or from `CHROME_HEADLESS`.
Timings taken while other sessions are also running headless browsers are not
comparable; see proving-it.md, section 8.

## 3. What must stay in step

These are places where one fact is written more than once. Nothing fails loudly when
they drift; the picture just stops agreeing with itself.

| Fact | Written at | Guard |
|---|---|---|
| The snow line, `mix(-90.0, 1510.0, smoothstep(0.21, 0.62, temperature))` | four shader copies: `src/shaders/terrain.js:329` (ground), `src/shaders/composite.js:160` (land mirrored in water), `src/shaders/plants.js:35` (snow on trees) and `:140` (where grass thins). Two script copies as a fixed height, `h > 1500`, for footstep sound and dust: `src/sim/wanderer.js:29`, `src/sim/mount.js:51` | none. All three shader files splice in the shared block from `src/shaders/world.js`, so one function there (beside `treeLine`) could replace the four |
| Forest colours: the far canopy against the planted trees | `src/shaders/terrain.js:316-320` against `src/shaders/plants.js:83-96` | none; judged by eye at the distance where trees give way to canopy |
| The share of conifers | three copies. `src/shaders/plants.js:63-65` (which tree is planted) and `src/shaders/terrain.js:352-354` (needle or leaf litter under it) are the same formula: temperature, height, biome and a noise. `src/shaders/terrain.js:317` (the far canopy's colour) is a different, simpler one: a smoothstep on temperature | none |
| Biome weights | `src/shaders/biome.js` against `biomeWeights` in `src/world/biomes.js` | none |
| The gust | `gustAt` and `GUST_GLSL` in `src/world/gust.js` (constants shared by splicing, bodies written twice) | `tools/wind.mjs`, for `gustAt` only; `shelterAt` is not compared |
| The wind's direction | `BREEZE` in `src/world/gust.js`, and typed again as `vec2(0.83, 0.56)` at `src/shaders/terrain.js:45` | none |
| Where trees end and painted canopy takes over | `uTreeFade: 2300` at `src/render/renderer.js:115`, and the far ring's `outer: 2350` at `src/render/vegetation.js:16` | none |

Where forest **placement** is concerned the trees, the far canopy and the forest floor
do agree by construction: all three call `treeStands` from `src/shaders/world.js`.

Changing `land()` in `src/shaders/terrain-gen.js` moves everything placed by height:
authored camera shots, the grove, saved positions, the bench scenes. Re-run
`npm run check` and `npm run check:cinematic` and re-capture after any edit to it.

## 4. Rough edges found in review

From reading the source at `8cf5ad2`. Nothing here was measured in a running build.

**Confirmed by reading**

- The duplicated facts in section 3.
- `tools/wind.mjs` is in no `npm` script, so the one guard on the wind's two copies does
  not run with the ordinary checks.
- When a tile's plants would take a kind over its instance capacity, the tile is left
  out for that kind with no warning. It is counted (`plants.dropped` in
  `src/render/vegetation.js`), but nothing reads the count outside the debug handle.
- No shot list is committed, so "the fixed shots" of one piece of work cannot be re-taken
  for the next unless its author kept them.

**Inferred, not observed**

- The three tree rings plant with different coarsest cache levels (0, 0.6 and 2). Height
  and slope feed the density test, so a cell near the edge of a stand could hold a tree
  in one ring and not in the next. Whether this is visible has not been checked.

**Reported by a reader of the code, not rechecked**

- The underwater programs and reef geometry are prepared as the camera nears the sea and
  not at boot, which makes the first approach the likeliest place for a hitch.

## 5. Where the excerpts in these notes came from

Every block marked **Verbatim** in this folder was cut from these lines at `8cf5ad2` by a
script, with common leading indentation removed.

The notes in this folder are built. Their templates are in `tools/world-skill/notes/`, where
a line such as `@@ src/core/loop.js 1-46` stands for the excerpt. To change a note, edit its
template and run `python3 tools/world-skill/build.py`. To learn whether the source has moved
under the excerpts, run `python3 tools/world-skill/build.py --check`: it fails if any built
note no longer matches what the templates and the current source would give.

| Note | Source lines |
|---|---|
<!-- PROVENANCE -->
