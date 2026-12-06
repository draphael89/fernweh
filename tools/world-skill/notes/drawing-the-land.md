# Drawing the land

How the cached heights become a mesh from your feet to the horizon, how depth survives
that range, and how the ground gets its material.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. One patch, drawn many times
2. Choosing patches
3. The vertex shader: height and morphing
4. Depth over 260 km
5. The opaque targets
6. Material: which level to read
7. Material: detail in distance bands
8. Material: close-up pictures baked at start
9. Lighting the ground
10. Traps

## 1. One patch, drawn many times

The whole terrain is one small grid mesh, 32 by 32 cells, drawn once per quadtree leaf by
instancing. Each instance is four floats: origin x, origin z, size, level. The vertex
shader places the grid and reads the height from the cache. There are no terrain vertex
buffers to stream.

**Verbatim.**

```js
@@ src/render/ground.js 30-34
```

A leaf at level 0 is 64 m across, so its cells are 2 m, the same as the finest cache
texel. Each level up doubles both.

## 2. Choosing patches

A quadtree walk each frame from roots 16 km across. A node splits when the camera is
within `REACH` times its child's size; otherwise it is drawn as a leaf.

**Verbatim.**

```js
@@ src/render/ground.js 63-104
```

- Distance is measured on the ground plane to the node's nearest edge, so the pattern is
  the same whatever the camera's height.
- Culling uses a box of fixed vertical extent (-320 m to 2900 m). That is cheaper than
  knowing each node's true height range and is right for this world; a taller world needs
  a taller box.
- Leaves are sorted nearest first so the depth test rejects hidden ground before its
  costly fragment shader runs.
- The record arrays are reused across frames. A walk that allocates per node makes
  garbage every frame.

The cap is 2048 leaves of 2048 triangles each. Fernweh reports the live count through its
debug handle as `nodes`; watch it when changing `REACH`.

## 3. The vertex shader: height and morphing

Where a fine leaf meets a coarse one, the fine leaf has vertices the coarse one lacks, and
unless they agree there is a crack. The fix is to slide every odd vertex of a patch onto
its even neighbour as the patch nears the distance where it will be replaced by its
parent. At the far edge of its range a patch has exactly the shape of the next level, so
the join is exact.

**Verbatim.** A script template string; the `${…}` lines splice in shared GLSL.

```js
@@ src/shaders/terrain.js 13-38
```

Read it line by line:

- `range` is the distance at which this level hands over to the next:
  `uRange0 * 2^level`, with `uRange0 = LEAF * REACH`, matching the split rule above.
- `morph` rises from 0 to 1 over the last 12 percent of that range.
- `mod(aGrid, 2.0) * cell * morph` moves odd grid vertices by one cell toward the even
  vertex before them. Even vertices do not move.
- The height is read at level `aNode.w + morph`. The fractional level makes `terrainAt`
  blend toward the coarser cache level by the same amount (see land-cache.md), so the
  height morphs together with the position.
- `max(…, finestLod(wp))` handles a patch that reaches outside the fine cache windows.

The patch has no skirts and needs none.

## 4. Depth over 260 km

Two separate problems, two fixes.

**Precision of position.** Subtract the camera position on the CPU side of the maths: the
view-projection matrix has no translation, and every vertex shader passes `world - uCamPos`.
Large world coordinates never meet the projection.

**Precision of depth.** With a 0.6 m near plane and a 260 km far plane, ordinary depth puts
nearly all its resolution in the first few metres. Writing a logarithm of the distance
instead spreads it evenly in ratio.

**Verbatim.**

```glsl
@@ src/shaders/world.js 276-287
```

```js
@@ src/render/renderer.js 99-101
```

`c.w` is the view-space distance along the camera's forward axis. The expression maps
`log2(1 + w)` from `[0, log2(FAR + 1)]` to clip `[-1, 1]` and multiplies by `w` so the
perspective divide gives it back. Every shader that writes depth must call the same
`project()`, or surfaces drawn by different shaders will not sort against each other.

Two costs to know about. Depth is no longer linear across a triangle, so a very large
triangle close to the camera can sort wrongly against small ones; keep near geometry
finely divided, as the terrain is. And the hardware near plane still clips: under water,
where walls come within centimetres of the eye, Fernweh switches this off and uses a
plain projection with a short far plane.

The `uOrtho` branch is for shadow maps: casters beyond the near face toward the sun are
pressed onto it and still cast.

## 5. The opaque targets

The opaque pass writes two colour targets and depth:

**Verbatim.**

```js
@@ src/render/post.js 40-43
```

HDR colour in 16-bit float, and **distance from the eye in metres** in a 32-bit float
channel, cleared to 200 000 for sky. Every later pass reads that distance: the composite
to decide water or land and to fog by, the cloud pass to stop its march, the temporal
filter to reproject, the shaft mask to find sky. Fragment shaders write it as
`oDist = length(world - uCamPos)`.

Distance is used and not depth because it is the same quantity whatever projection drew
the surface, it is what the ray-based passes need, and its sign is spare. Fernweh writes a
negative distance for the player's body so later passes can tell it apart.

## 6. Material: which level to read

The fragment shader reads the cache again for its own height data and normal, at a level
chosen by how big the pixel is on the ground.

**Verbatim.**

```glsl
@@ src/shaders/terrain.js 125-129
```

`uPixelAngle` is the angle one pixel subtends (`2 * tan(fov / 2) / height`), so
`dist * uPixelAngle` is the pixel's footprint in metres. The level is the one whose texel
is about that size. Normals therefore come from terrain features no smaller than a pixel,
and distant slopes do not sparkle. The normal is taken per pixel from the cache and not
interpolated from vertices, which is why far ground shows relief the coarse mesh lacks.

## 7. Material: detail in distance bands

The material is fully procedural: rock strata, turf, soil on gentle slopes, scree, sand,
wet sand, a seabed under the shallows, snow above a climate-dependent line, and painted
forest. Each ingredient is switched by slope, height, climate and noise.

The pattern that keeps this fast and steady is the same throughout. Every layer of detail
has a factor that fades to zero at the distance where the detail would be smaller than a
pixel, and the shader skips the lookups when the factor is zero.

**Verbatim.**

```glsl
@@ src/shaders/terrain.js 137-145
```

`near`, `close` and `mid` are three of about a dozen such factors (the source calls most
of them `somethingKeep`). When adding a layer, give it one. Work out the smallest feature
it draws, and fade it out before that feature reaches the pixel footprint.

A second pattern: one quantity drives several decisions. `slant` is the slope with a few
noises added. Both the test for exposed rock and the soil cover key off it, so the edge
between turf and rock wanders naturally and the two never disagree about where it is.

## 8. Material: close-up pictures baked at start

Within a few tens of metres, procedural noise evaluated per pixel is too costly for the
fine structure of rock and turf. So three small tiling pictures are rendered once at
start by a shader: broken rock, leaf-strewn earth and the grain of a sward. Each texel
holds the slope of a height field, the height, and a tint. They have mipmaps and a little
anisotropic filtering.

**Verbatim.**

```js
@@ src/render/ground.js 10-28
```

On cliffs they are applied from three axes and blended by the normal, so they do not
stretch. They are still made from the seed and ship as code, not as image files.

## 9. Lighting the ground

**Verbatim.**

```glsl
@@ src/shaders/terrain.js 429-439
```

Three shadow sources multiply: the baked mountain shadow (`horizonLight` of `shadeAt`),
the cloud shadow, and the object shadow maps (`keyShadow`). The map lookup is skipped
where the first two already leave the ground dark, and faded out on slopes leaning away
from the light, where one tree would otherwise stripe a hillside. Sky visibility from the
bake becomes the ambient occlusion. Then `litSurface(albedo, n, h, shadow, ao)` does what
it does for every other surface (see light-and-air.md).

A few inexpensive additions after that carry much of the look: warm light bounced from
sunlit ground into shade, a gold rim on grass seen against a low sun, and a faint warm
edge on ridge crests that separates one distant range from the next.

## 10. Traps

- **Morph range and split rule out of step.** `uRange0` must equal the split distance of
  level 0. Change `REACH` in one place only.
- **Cracks at window edges of the cache.** The mesh is fine; the cache levels disagree.
  Check band-limiting and the edge blend in `terrainAt`.
- **A custom vertex shader that forgets `project()`.** Its surfaces will z-fight with
  everything else at distance.
- **Reading the finest level in the fragment shader "for quality".** It aliases. Use the
  footprint.
- **Culling box too short.** Peaks or deep seabed vanish at the screen edge when you look
  along them.
- **More than `MAX_NODES` leaves.** The list is cut after sorting, so the farthest go
  missing. Raise the cap or lower `REACH`.
