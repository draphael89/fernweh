---
name: procedural-3d-world
description: Build, extend or debug a large procedural 3D outdoor world drawn from a few shared field functions. Covers GPU clipmap terrain out to tens of kilometres, a physically based sky, mountain shadows and haze shafts, an ocean that mirrors the land, volumetric clouds, planted forests and grass, temporal anti-aliasing and a filmic display transform, in WebGL2 and GLSL or any shader pipeline you control (three.js custom shaders, WebGPU, your own engine). Use this whenever someone wants an open world, a flight or exploration game, streaming or "infinite" terrain, a landscape renderer, atmospheric scattering, god rays, water, clouds or vegetation, or is fighting terrain seams, popping, shimmer, far z-fighting, objects that float or sink, flat lighting, trees that disagree with the distant forest, or hitches while moving, even if they only say "make the world look better". Also for any work on Fernweh's world rendering. Not for 2D or pixel-art games, Unity, Unreal or Godot terrain and sky systems, or indoor scenes.
---

# Procedural 3D world

This is the technique behind Fernweh, a browser game with no build step, no libraries and no
art files, whose world runs from the grass at your feet to mountains 70 km away. It was
distilled from the source at commit `8cf5ad2`. The numbers quoted here are Fernweh's worked
values (metres, a bird's flying speeds, a 60 Hz budget on a laptop GPU). They are a starting
point that is known to work together. They are not rules; change them for your own scale.

## The idea: one field, many readers

The world is a handful of pure functions of position. Each is written once and read by
everything that needs it.

| Field | What it returns | Read by |
|---|---|---|
| `land(p, texel)` | height, a ridge-or-gully value, temperature, moisture | the mesh, the ground material, the mountain shadow bake, haze shafts, water depth and shore foam, the mirrored land in the water, planting, collision on the CPU |
| `biomeAt(climate)` | six soft weights (frost, desert, lagoon, karst, steppe, blossom) | terrain shape, ground colour, which trees grow, water colour, mist, cloud cover |
| `treeStands(p, …)` | forest density 0..1 | where trees are planted near you, the dark forest floor under them, the painted canopy far away |
| `gustAt(x, z, t)` | wind strength 0..1 | grass and tree motion, cat's paws on the water, the air the flying player is pushed by |
| `coverageAt(p)` | cloud cover 0..1 | the cloud volume, cloud shadows on the ground, clouds mirrored in water |

The costly ones are cached in textures centred on the camera, so each reader pays a texture
lookup and the function runs only for newly exposed ground.

Why this matters more than any single effect: **things that disagree look fake faster than
things that lack detail.** A shadow that does not match the mountain casting it, grass a
different green from the turf under it, or a tree line that moves when the trees pop in, all
break the picture. When every reader takes the same number from the same place, they agree
without anyone tuning them to.

The working rule that follows: **when a second place needs a quantity, include the function
or read the cache. Never retype the formula.** If two languages need it (script for
gameplay, shader for drawing), build one from the other's constants and add a check that
compares both at sample points. Fernweh breaks this rule in a few places (the snow line is
typed in four shaders and twice more in script) and those are exactly where its seams are;
[`references/fernweh-map.md`](references/fernweh-map.md) lists them.

## Practice: how it was built, and how to work on one

The first commit of Fernweh already held the whole pipeline in about 9,000 lines: the land
function, the clipmap, the sky tables, the composite, clouds and the post chain, together
with a capture tool, a benchmark and a check script. Everything after was iteration against
pictures and checks. That order is the method.

1. **Build the harness before the renderer.** A fixed-step loop that can pause and
   `step(n)`, one seeded source of randomness, and a debug handle on `window` that reports
   state, teleports, sets the time of day and captures a frame. Then a headless tool that
   takes a list of named shots (place, heading, hour) and writes pictures. Without this you
   cannot see what you changed, and neither can a reviewer.
2. **Write the target before the result.** For each change: the claim, the bar it must
   meet, who or what judges it, and a control that must fail. A check that cannot fail
   proves nothing, so every check runs its control and is itself marked broken if the
   control passes.
3. **Judge pictures at fixed shots and several hours.** Always include low sun, noon,
   night, inside a cloud and standing on the ground. A renderer tuned at one hour is wrong
   at the others.
4. **Have beauty judged blind.** Shuffle before and after shots, hand them unlabelled to a
   reader who has not seen the work, and mix in identical pairs. If the reader "prefers" one
   of an identical pair, the judging is noise.
5. **Find cost by leaving things out.** Give each pass a skip flag and a GPU timer, and
   compare inside one page by alternating arms. Report shares of the frame, because totals
   move with whatever else the machine is doing.

[`references/proving-it.md`](references/proving-it.md) has the debug handle, the claim
helper, the shot list format and the timing method.

## One frame

In order, with the render target each pass writes. Sizes are Fernweh's.

1. **Land cache.** Recentre at most one stale clipmap level (7 levels, 1024² each, texels
   2 m to 128 m). Refresh one level of baked mountain shadow if the sun has moved. Start an
   asynchronous readback of the collision probes.
2. **Sky tables.** Transmittance and multiple scattering only when haze changes; the
   sky-view table (192×128) and a 4×1 ambient probe every frame.
3. **Get solids ready.** Planting batches, poses, anything that must exist before drawing.
4. **Object shadow maps.** Three nested orthographic maps (half-widths 13, 48 and 190 m),
   redrawn every 1, 2 and 4 frames. Terrain is not drawn into them.
5. **Opaque world**, forward-shaded into HDR colour plus a second target holding **linear
   distance from the camera**, plus depth: the ground as a quadtree of one instanced grid
   patch, then trees, grass, creatures and landmarks.
6. **Composite**, one full-screen pass: for each pixel choose water, the opaque colour or
   sky by comparing the analytic sea plane with the stored distance; shade water; add aerial
   perspective, valley mist and the fade into the horizon.
7. **Clouds** at half resolution: march, steady against last frame's clouds, then join to
   the full-resolution picture using distance.
8. **See-through layers** that should be steadied with the scene (glows, veils of light).
9. **Temporal filter** on the whole picture, reprojecting by distance and camera motion.
10. **Small fast things** drawn unfiltered on a copy of the steadied frame (rain, leaves,
    motes), because the filter would smear them.
11. **Present:** bloom (six halvings), radial sun shafts, exposure, display transform,
    grade, grain.

There is no G-buffer. Every lit surface calls the same small `litSurface()` with the same
sun, sky and shadow inputs, which is how separately written shaders end up lit alike.

## Build order

Start a new world in this order. Each step has something to look at before the next begins.
Do not skip ahead to clouds or water: they depend on the distance target and the sky tables.

| Step | Build | You should see |
|---|---|---|
| 1 | Harness: fixed step, debug handle, capture tool | a named shot written to disk from the command line, identical on two runs |
| 2 | Noise basis and `land(p, texel)`, drawn top-down into one float texture (512² is plenty) and shown as a height tint with sea level marked | continents, ranges and coasts; changing `texel` removes fine detail without changing the broad shape |
| 3 | Clipmap cache and the patch mesh, shaded by normal only | ground to the horizon with no cracks; fly fast and nothing pops or hitches |
| 4 | Camera-relative positions, logarithmic depth, the distance target | no z-fighting at 50 km, no jitter at 100 km from the origin |
| 5 | Sky tables; sun colour and sky light taken from them; `litSurface()` | a sunset that reddens the ground by itself when you move the clock |
| 6 | Mountain shadow and sky-visibility bake | long valley shadows at low sun that move as the clock runs |
| 7 | Composite: aerial perspective, then the sea plane | far ranges turn blue and separate into layers; a flat sea meets the shore |
| 8 | Post: temporal filter, exposure, display transform, bloom | steady edges in motion; highlights that roll off and do not clip |
| 9 | Ground material by distance bands | rock, turf, sand and snow that hold up at 1 m and at 10 km |
| 10 | Water shading: waves, mirrored land, depth colour, glitter, foam | the mountains upside down in a calm bay |
| 11 | Clouds, their ground shadows and their reflection | cloud shadows sliding over hills in step with the clouds above |
| 12 | Planting, wind, object shadow maps | trees that stand exactly where the far canopy was painted |
| 13 | Pacing: adaptive resolution and grass share | a slow machine gives up distant grass, then sharpness, before it gives up smoothness |

## Choices that matter, and why

- **Cache the land; do not evaluate it per pixel.** The function is hundreds of noise
  lookups. Generating it once per texel into nested textures makes it affordable and gives
  every reader the same answer. A reader that re-evaluated the noise at its own resolution
  would get a slightly different mountain.
- **Limit detail at generation.** Each level is told its texel size and adds no octave
  much shorter than two texels. Coarse levels stay cheap, and most shimmer at distance
  never exists. It is not a true filter: creases and terraces still alias, and neighbouring
  levels differ by a whole octave, so the levels only roughly agree. The mesh morph and a
  blend between levels at read time cover the rest.
  [land-function.md](references/land-function.md), section 4, has what was measured.
- **Store distance, not just depth.** One float per pixel of distance from the eye drives
  water, haze, cloud joining, reprojection and sun shafts. Its sign is free, so Fernweh uses
  a negative value to mark the player, who must be reprojected differently.
- **Positions relative to the camera, depth logarithmic.** A 0.6 m near plane and a 260 km
  far plane do not fit in ordinary depth. Subtracting the camera position before projecting
  keeps float precision at any distance from the origin.
- **Mountains and objects shade by different methods.** A shadow map cannot span 20 km at
  useful resolution. The land instead bakes, per texel, how far that point lies below the
  line of light grazing the terrain toward the sun. Anything at any height above that texel
  can then ask whether it is lit, including the air, which is where the haze shafts come
  from. Shadow maps are kept for trees, bodies and stones near the camera.
- **The sky tables are the only source of light.** Sun colour at an altitude, sky light on
  a normal, fog colour and reflection colour all come from the same four small textures, so
  the picture stays coherent from noon to night with no per-hour colour keys.
- **Ration everything that is not the picture.** One clipmap level a frame, finest first;
  one shadow-bake level a frame; one planting batch a frame; readbacks that never block.
  Smooth motion is worth more than instant correctness of a far level.
- **Noise now, steady later.** Marches (haze, clouds, reflections, soft shadows) take few
  samples offset by a per-pixel, per-frame dither. The temporal filter averages the result.
  Designing for the filter is what makes nine haze samples enough.
- **Detail by distance bands.** Each layer of material detail has a "keep" factor that
  falls to zero at the distance where it would go below a pixel, and the shader skips the
  work when it is zero. That saves time and prevents sparkle.
- **Light is art direction.** The clock starts late in the afternoon and runs slowest
  through the golden hours. Exposure follows a hand-set curve of sun elevation, and haze
  and mist rise at low sun and dawn. Much of what reads as beauty is this, and it costs
  nothing at run time.

## Symptoms

| Symptom | Likely cause | Where |
|---|---|---|
| Cracks or steps where terrain detail changes | mesh not blending toward the coarser level at patch edges, or levels that disagree by more than the morph and the read-time blend can hide | [drawing-the-land](references/drawing-the-land.md), [land-function](references/land-function.md) |
| Distant ground shimmers or sparkles in motion | wavelengths below the pixel still in the height or material; sampling a finer level than the pixel footprint | [land-function](references/land-function.md), [drawing-the-land](references/drawing-the-land.md) |
| Hitch every few seconds while travelling | a whole level regenerated at once, or a blocking `readPixels` | [land-cache](references/land-cache.md) |
| A band of wrong terrain for one frame after recentring | a level read while half of it is still in the old coordinates | [land-cache](references/land-cache.md) |
| Player or objects float or sink | gameplay height computed by a different function, or at a different resolution, from the drawn one | [land-cache](references/land-cache.md) |
| Z-fighting far away, or the near plane cutting the ground | linear depth over a huge range | [drawing-the-land](references/drawing-the-land.md) |
| Vertices jitter far from the origin | world-space positions sent to the GPU in 32-bit floats | [drawing-the-land](references/drawing-the-land.md) |
| Mountain shadows missing, or cut off a few hundred metres out | terrain relying on shadow maps | [light-and-air](references/light-and-air.md) |
| Shade is pure black, or the whole scene looks flat | no sky light or sky visibility term; fog colour not taken from the sky | [light-and-air](references/light-and-air.md) |
| Haze has no shafts, or shafts crawl | air samples not tested against the mountain shadow; march not dithered per frame | [light-and-air](references/light-and-air.md) |
| Water sparkles to noise at the horizon | wave detail not faded by pixel footprint; lost detail not turned into roughness | [water](references/water.md) |
| Ghost trails behind moving things | history not clamped to the neighbourhood, or the player reprojected as if it were static world | [steady-image](references/steady-image.md) |
| Bright halo where clouds meet a ridge | half-resolution clouds joined without regard to distance | [clouds](references/clouds.md) |
| Trees pop, or stand where no forest was painted | the planting pass and the far canopy using different density, or different inputs to the same density | [planting](references/planting.md) |
| Sunset looks grey; highlights clip to white | lighting not in HDR, or no display transform | [steady-image](references/steady-image.md) |

## References

Read the one that matches the work. Each holds the reasoning and code lifted from Fernweh.

Code in them is labelled. **Verbatim** blocks were cut from the source at `8cf5ad2` by a
script, with leading indentation trimmed; they compile in their original setting and name
the shared blocks they need. A verbatim block that opens with ``export const NAME = ` `` or
closes with ``}`;`` is the script template string that holds a shader, and `${…}` inside
it splices in shared GLSL. **Sketch** blocks were written for the note and have never been
compiled. Treat a sketch as a description, and a verbatim block as a worked example to
adapt, since it refers to uniforms and helpers of its own renderer.

| File | Read it when |
|---|---|
| [land-function.md](references/land-function.md) | writing or changing how the terrain is shaped, adding a biome or an authored place |
| [land-cache.md](references/land-cache.md) | building the clipmap, fixing hitches or seams in streaming, giving gameplay code heights |
| [drawing-the-land.md](references/drawing-the-land.md) | the terrain mesh, level-of-detail blending, depth precision, the ground material |
| [light-and-air.md](references/light-and-air.md) | sky, sun and ambient light, mountain shadows, object shadow maps, haze, mist, time of day |
| [water.md](references/water.md) | the sea surface, reflections, depth colour, foam; notes on going under water |
| [clouds.md](references/clouds.md) | the cloud volume, its lighting, steadying and joining to the scene |
| [steady-image.md](references/steady-image.md) | temporal anti-aliasing, bloom, sun shafts, exposure and the display transform |
| [planting.md](references/planting.md) | trees, grass and clutter placed by the GPU, level-of-detail rings, wind |
| [proving-it.md](references/proving-it.md) | setting up the harness, checks with controls, capture, benchmarks, blind review |
| [fernweh-map.md](references/fernweh-map.md) | working in the Fernweh repository: where each part lives and what must stay in step |

## Carrying it to another stack

The technique needs only: float render targets, texture arrays or an atlas, instancing,
multiple render targets, and a way to read a small texture back to the CPU without
stalling. The code here is GLSL ES 3.00, compiled with `precision highp float;` and
`precision highp int;`.

In WebGL2, rendering to float textures needs the `EXT_color_buffer_float` extension;
Fernweh refuses to start without it. Linear filtering of 32-bit float textures needs
`OES_texture_float_linear`, which many phones lack or implement badly, so Fernweh tests
it at start-up and otherwise keeps its land cache in half floats, which every WebGL2 GPU
filters.

- **three.js or similar:** keep the engine for the camera, window and loading, and own the
  frame. Use raw shader materials and your own render targets. The engine's built-in
  lights, fog, shadows and tone mapping must be off, because this pipeline replaces them
  and the two will fight.
- **WebGPU or native:** the passes map one to one. The generation, bake and planting passes
  can become compute, and readback becomes a mapped buffer.
- **Engines with their own terrain and sky** (Unity, Unreal, Godot): use theirs. The ideas
  here about shared fields and proving changes still apply; the code does not.
