# Planting

Trees, grass and small clutter are placed by the GPU, from the same land cache and forest
density as the ground they stand on, then read back and drawn as instances. Nothing is
stored: the forest is a function of position and seed.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. The shape of it
2. The planting pass
3. Reading it back without stalling
4. Rings of detail
5. Agreeing with the painted forest
6. Wind
7. Lighting and shadows
8. Traps

## 1. The shape of it

The ground is divided into square tiles of cells. A full-screen pass over a small target
decides, for each cell, whether a plant grows there and what it is, and writes a record of
a few floats. The records are read back asynchronously, the empty ones dropped, and the
rest kept on the tile as instance data. Tiles in view are drawn with one instanced call
per kind of plant.

It is done on the GPU because the decision needs the land's height, slope, climate and
forest density at every cell, and all of that already lives in textures there. Doing it
on the CPU would mean reading back the terrain at grass resolution, or evaluating a second
copy of the forest function that would drift from the first.

## 2. The planting pass

**Verbatim.** What a record holds.

```js
@@ src/shaders/plants.js 15-16
```

**Verbatim.** Each output texel is one cell. Its index gives the tile (looked up in a
one-row texture of tile origins) and the cell within it.

```glsl
@@ src/shaders/plants.js 38-57
```

- `groveAt`, `cutStroke` and `cutReach` belong to two of Fernweh's authored features (a
  hand-planted grove and a trench the player can carve). A new world leaves those lines
  out.
- The random numbers come from the integer hash of the **cell's world coordinates**, so a
  cell gives the same plant whenever and in whatever batch it is planted.
- The position is the cell's corner plus a random offset inside it. Trees use only the
  middle of the cell (`0.12 + 0.76 * r`), which keeps a gap between trunks in neighbouring
  cells; grass uses the whole cell.
- Height, climate and the ground normal come from the land cache. The record stores the
  height, so the vertex shader does not need the cache to place the plant.
- `oA = … = vec4(0.0)` first: an early `return` leaves scale at zero, and the CPU drops
  any record whose scale is zero.

**Verbatim.** The tree branch: species from biome weights, then the density test.

```glsl
@@ src/shaders/plants.js 63-78
```

`r.z > density` is the whole placement rule: one uniform random number per cell against
the forest density there. Because the density function has structure at several scales
(see section 5), the result has clearings, stands and ragged edges with no further logic.
Where no tree takes, a small share of cells get a bush or a boulder so that open ground is
not empty.

## 3. Reading it back without stalling

**Verbatim.** One batch out, and whatever has come back in. `this.sow` is the planting
program; `fullscreen` draws it over `rows` rows of the batch target.

```js
@@ src/render/vegetation.js 161-213
```

The pattern is the same as the terrain probes (land-cache.md): `readPixels` into a pixel
buffer, a fence, and a poll each frame with a zero timeout. Three buffers allow three
batches in flight. At most one finished batch is taken in per frame, so the cost of
unpacking stays even.

**Verbatim.** Which ring gets to plant this frame.

```js
@@ src/render/vegetation.js 390-407
```

One batch per frame. The ring whose missing tiles are nearest and most numerous usually
goes, but every other frame a fixed rotation gives each ring a turn so none starves.
Within the ring, nearest tiles first. `immediate` plants everything synchronously, for
captures and tests.

Tiles are cached while in reach and dropped after a few seconds out of it. A tile that
comes back into reach is planted again and comes out identical.

## 4. Rings of detail

**Verbatim.** `n` is cells per tile side, `cell` the cell size in metres, `inner` and
`outer` the distances the ring covers, `lod` the coarsest cache level it reads.

```js
@@ src/render/vegetation.js 12-22
```

| Ring | Cell | Covers | Drawn as |
|---|---|---|---|
| trees, near | 10.5 m | 0 to 210 m | full trees with leaf cards to 50 m, lighter crowns beyond |
| trees, mid | 10.5 m | 210 to 600 m | simpler trees |
| trees, far | 10.5 m | 600 to 2350 m | a handful of triangles each |
| clutter | 2.1 m | 0 to 46 m | stones, flowers, mushrooms and the like |
| grass, fine | 0.46 m | 0 to 18 m | clumps of two-segment blades |
| grass, coarse | 1.42 m | 9 to 88 m | clumps of single-triangle blades |

Rings hide entirely when the camera is far above the ground (grass above 40 m and 115 m,
clutter above 70 m).

**Verbatim.** In the vertex shader, each plant decides whether it belongs to this ring.

```glsl
@@ src/shaders/plants.js 289-301
```

Each tree has its own random `jitter`, which shifts both ends of its ring's range. So the
boundary between two rings is not a circle on the ground that sweeps through the forest as
you move; trees change over one at a time. At the outermost edge the range is pulled in by
up to 650 m per tree, so the forest thins out toward its limit and does not end in a line.
The first branch is for the clutter at the player's feet: each piece shrinks
to nothing over the last third of the ring's reach. Grass does the same in its own
shader.

There is no alpha blending anywhere: leaves are cut out with a hard test, and the temporal
filter smooths the edges.

## 5. Agreeing with the painted forest

Beyond the last ring there are no tree meshes. The ground material paints a dark, lumpy
canopy where the forest is, and under the near trees it paints a mossy floor. For this to
work the paint and the planting must agree exactly about where the forest is.

They do because both call one function:

**Verbatim.**

```glsl
@@ src/shaders/world.js 76-110
```

`woodland` is biome cover, three scales of clumping noise, a tree line that depends on
temperature, a cut-off on steep ground and another just above the shore. The planting pass tests its random number
against `treeStands(...)`; the ground shader multiplies its forest floor and canopy by the
same value. Grass takes its colour from the same `meadowColor` function the turf uses, so
blades grow out of ground of their own colour.

The same density is evaluated at different cache levels by different rings and by the
ground, and height and slope are inputs to it. Keep the inputs smooth enough (they are
band-limited) that this does not move the edge of a stand between rings.

## 6. Wind

One wind for the world: a steady direction, with gust fronts that travel along it. It is
needed in script (flight, sound, creatures) and in shaders (grass, trees, water).

**Verbatim.** The script side.

```js
@@ src/world/gust.js 22-53
```

**Verbatim.** The shader side, built as a string in the same file. The constants are
spliced in from the script's own, so the two cannot be given different speeds or spacing.

```js
@@ src/world/gust.js 71-100
```

- Fronts are places along the wind axis, one possible per 140 m, each present or absent
  by a hash of its index (six in ten are present), sliding at 15 m/s. A front is 9 m wide
  on one side and 38 m on the other, so it arrives sharply and trails away.
- Shelter looks upwind at three distances and asks how steeply the ground rises above the
  point. In the lee of a hill the wind drops. In the shader the ground comes from the
  land cache; in script, from the height probes.
- The bodies of the two functions are still written twice. Fernweh has a tool that
  evaluates both at sample points and compares them, with a control that shifts one
  clock and must then disagree. Run it after touching either.

The plant vertex shaders, the meadow's ground colour and the sea surface all call the
shader `gustAt`; flight calls the script one. A player sees the gust cross the meadow and
the water, then is pushed by it.

## 7. Lighting and shadows

Plants call the same `litSurface`, `horizonLight`, `cloudShadow` and sky lookups as the
ground (light-and-air.md), plus light passing through leaves toward the viewer.

Only the near tree ring and the clutter ring are drawn into the object shadow maps. Grass
never is. In the widest map, near trees cast with their lighter mesh and clutter is left
out; flowers and mushrooms cast only into the nearest map. Plants that are not lit per
pixel read the object shadow once per vertex with the single-tap lookup.

Each kind of plant has a fixed capacity of instances (Fernweh: 150 000 far trees per
species, 40 000 nearer, 24 000 coarse grass clumps, 12 000 fine, 60 000 far tussocks,
14 000 of each understory kind). Tiles that would exceed it are skipped, and counted:
`plants.dropped` is the number of plants left out of the last frame for want of room.

## 8. Traps

- **Hashing by batch position and not by world cell.** Plants change whenever the batch
  layout does, and a replanted tile comes back different.
- **A second density function for the far forest.** The canopy edge will not match the
  trees, and it shows at every forest margin. Fernweh's own remaining mismatches here are
  listed in fernweh-map.md.
- **Each ring replants the same cells at its own cache level.** In Fernweh the near and
  mid rings read different levels, so a cell's height, and in marginal cases whether it
  holds a tree, can differ slightly between them. If trees visibly change at a ring
  boundary, make the rings read the same level for the decision.
- **Capacity overflow draws nothing and says nothing on screen.** A dense forest seen from
  a height can lose whole tiles of trees. Read `plants.dropped` while tuning; it should be 0.
- **Editing instance data in place** (burning a tree, cutting one) without marking the
  tile as changed leaves stale records on the GPU if uploads are skipped for unchanged
  tiles.
- **Fewer float outputs than records.** The planting pass writes three or four 32-bit
  float outputs at once. The source notes that some phone GPUs accept two such outputs
  per pass but reject four. Test the target for completeness at start-up and, where it
  fails, run the pass once per group of outputs. Fernweh keeps a check that imposes those
  limits on a desktop GPU and requires the same plants to come out.
