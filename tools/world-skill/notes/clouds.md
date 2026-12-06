# Clouds

A layer of cloud you can fly through: a volume marched at half resolution, steadied over
time, and joined to the full-resolution picture by distance. The same coverage map also
shades the ground and appears in the water.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. Three baked noise textures
2. Where there is cloud: coverage and density
3. The march and its lighting
4. Half resolution, then steadied
5. Joining to the scene
6. Knowing when the player is inside
7. Traps

## 1. Three baked noise textures

Rendered once at start by a shader, all tiling so they can repeat across the sky:

| Texture | Size | Channels |
|---|---|---|
| weather map (2D) | 512² | broad cover, clumps, cloud kind, cells |
| body (3D) | 96³ | a Perlin field reshaped by Worley cells, plus three finer cell octaves |
| detail (3D) | 32³ | three octaves of cells for eroding edges |

**Verbatim.** The bake's `main`; `perlinFbm` and `billow` are tiling 3D noises defined
above it in the source.

```js
@@ src/render/noise-textures.js 53-72
```

Baking them is what makes the march affordable. Evaluating 3D noise per step would cost
tens of times more than one filtered texture read. The 3D textures have mipmaps, and the
march reads coarser mips at distance.

## 2. Where there is cloud: coverage and density

**Verbatim.** Coverage on the ground plane: two scales of the weather map, drifting at
different speeds, thresholded by the day's cover.

```glsl
@@ src/shaders/world.js 118-123
```

`uCloud` is (cover, base height, top height, density). Fernweh's layer runs from 1500 m
to 3500 m.

**Verbatim.** Density at a point in the layer.

```glsl
@@ src/shaders/clouds.js 11-34
```

In order, with an early exit after each:

1. height within the layer, 0 at the base and 1 at the top;
2. coverage at this spot;
3. a vertical `profile`: a firm base, and a top whose height depends on coverage and on
   the "kind" channel, so thick cover makes tall cloud and thin cover makes flat cloud;
4. the body noise, thresholded by coverage;
5. only when `fine` is set, the detail texture eats into the edges: wisps at the base,
   billows higher up.

The early exits matter. Most samples in most rays are in clear air and leave at step 2.

## 3. The march and its lighting

**Verbatim.** Inside `cloudLight(rd, scene, jitter, out mean)`. `t0`..`t1` is where the
ray is inside the layer, cut short at the scene's distance.

```glsl
@@ src/shaders/clouds.js 67-102
```

- **Step length** is 34 m near the camera and grows with distance (`t * 0.0135`). A
  sample that finds clear air takes a step 65 percent longer. Up to 128 steps; the loop
  stops when the ray is nearly opaque.
- **Dither.** The first step is offset by a per-pixel, per-frame value. The steadying pass
  averages it out.
- **Light toward the sun** is six samples at growing spacing, reading coarser mips as they
  go, and only the first two use detail.
- **Three exponentials** stand in for multiple scattering: the direct beam with the phase
  function, a softer and more even echo at about a quarter of the optical depth, and a
  faint deep one. This is what stops cloud interiors going black.
- **Phase** is a blend of a forward and a slight backward lobe plus a narrow forward peak
  that strengthens at golden hour, which gives the bright rim toward a low sun.
- **Ambient** blends sky light from below and above by height in the layer.
- `weighted` accumulates the distance at which light was gathered. The mean distance of
  the cloud in this pixel is returned with the colour, and everything in the next two
  sections depends on it.

The march also returns colour as (light, transmittance): the scene behind is multiplied by
the transmittance and the light is added.

Far cloud is faded toward the horizon sky colour by its mean distance, so the layer melts
into the sky and does not end in a line.

## 4. Half resolution, then steadied

**Verbatim.** Three half-size targets: the raw march, and two that alternate as this
frame's result and last frame's.

```js
@@ src/render/clouds.js 80-95
```

The march target stores colour and transmittance, plus two distances: the cloud's mean
distance and the scene distance the march was limited by.

**Verbatim.** The steadying pass.

```js
@@ src/shaders/clouds.js 183-221
```

- Reprojection uses the **cloud's mean distance** for this pixel, not the scene's. Cloud
  in front of a far mountain moves across the screen at its own rate when the camera
  moves; using the mountain's distance would smear it.
- The history is clamped to the range of the 3×3 neighbourhood in the current frame, with
  a little padding. That is the whole of the ghosting defence.
- The blend toward the new frame is about 9 percent for distant cloud and rises to 28
  percent for cloud close to the camera, which changes fast as you fly through it.

## 5. Joining to the scene

Half-resolution cloud laid over a full-resolution ridge line leaves a halo: half-size
texels straddle the edge and hold cloud that belongs behind the ridge.

**Verbatim.**

```js
@@ src/shaders/clouds.js 223-253
```

Each of the four half-resolution neighbours is weighted by bilinear position **and by how
close the scene distance it was marched against is to this full-resolution pixel's
distance** (compared in log space). A neighbour that was marched against the far sky
contributes little to a pixel on a near ridge. And a neighbour whose cloud is farther than
this pixel's surface is replaced by "no cloud".

Before marching, the scene distance for a half-size texel is taken as the **farthest** of
four full-resolution samples, so the march never stops short of something a covered pixel
needs.

**Verbatim.**

```js
@@ src/shaders/clouds.js 149-158
```

## 6. Knowing when the player is inside

Gameplay wants to know (for sound, for wet feathers, for losing sight of the ground). A
one-pixel target evaluates `cloudDensity` at the player's position and is read back
without blocking, the same way as the terrain probes. Outside the layer's height range
the answer is known to be zero and nothing is drawn or read.

## 7. Traps

- **Reprojecting clouds by scene depth.** Smearing whenever the camera translates.
- **Joining by plain bilinear upsampling.** Halos on every silhouette.
- **A fixed step length.** Either too slow near the camera or too coarse far away.
- **Ground shadows from a different function than the cloud volume.** Shadows that do not
  sit under their clouds. Both must read `coverageAt`.
- **Detail noise on light samples.** Six light samples per step, each with a detail read,
  doubles the cost for no visible gain. Only the nearest samples need it.
- **No history reset on a camera cut.** One frame of cloud from the old view. Reset the
  flag whenever the camera teleports or the view changes kind.
