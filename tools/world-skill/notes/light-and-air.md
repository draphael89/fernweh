# Light and air

Where the light comes from, what stands in its way, and what the air does to it over
distance. This is the part that makes separately written shaders look like one world.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled. Lengths inside the
atmosphere code are kilometres; everywhere else they are metres.

## Contents

1. The sky tables
2. Sun, sky and one lighting function
3. Mountain shadows: a bake, not a shadow map
4. Shadow maps for things on the ground
5. Cloud shadows
6. Aerial perspective and shafts
7. Valley mist
8. Time of day as art direction
9. Traps

## 1. The sky tables

The atmosphere is a physically based model in the manner of Hillaire (2020), which the
source names: a medium of air molecules, haze and ozone, precomputed into small textures.

**Verbatim.** The medium at a radius `r` from the planet's centre.

```glsl
@@ src/shaders/atmosphere.js 6-22
```

Four textures, all 16-bit float:

| Table | Size | Holds | Rebuilt |
|---|---|---|---|
| transmittance | 256×64 | how much light survives from a height, in a direction, to the top of the air | when haze changes by more than 0.04 |
| multiple scattering | 32×32 | light scattered more than once, by height and sun angle | with the above |
| sky view | 192×128 | the sky's radiance in every direction from the camera, for one unit of sunlight | every frame |
| ambient | 4×1 | sky light arriving on four faces: up, toward the sun, away from it, and bounced from the ground | every frame |

**Verbatim.**

```js
@@ src/render/sky-luts.js 34-50
```

The sky-view table is a 40-step march per texel through the medium, using the first two
tables for the sun's colour at each step and for the multiply scattered light. It is
mapped so that rows crowd toward the horizon, where the sky changes fastest, and columns
crowd toward the sun.

**Verbatim.**

```glsl
@@ src/shaders/atmosphere.js 50-74
```

`uMie` is the one free dial: a multiplier on haze. Raising it at low sun is most of what
makes a golden hour.

## 2. Sun, sky and one lighting function

Every lit surface in the world calls these. There are no light colours set by hand per
hour: the sun's colour is the transmittance table read at the surface's height, and the
sky's is the ambient probe.

**Verbatim.** `uSunE` is the sun's strength (20 in Fernweh; exposure brings it back down).

```glsl
@@ src/shaders/world.js 247-273
```

- `sunLight(y)` reddens and dims by itself as the sun sinks, and a peak stays lit after
  the valley has gone dark, because `y` is in the lookup.
- `skyLight(n)` blends the four ambient texels by the normal. A face turned toward the sun
  gets the bright sky near it; a face turned down gets the ground's bounce.
- `litSurface` is the whole lighting model: Lambert sun, Lambert moon, sky light times
  occlusion. `shadow` applies to whichever body is up. Surfaces add their own extras
  (gloss, translucency) afterwards.

Because terrain, trees, creatures, foam and ice all call the same function with the same
tables, nothing has to be matched by eye. To make a new kind of object belong in the
world, call `litSurface` and feed it the shadow terms below.

## 3. Mountain shadows: a bake, not a shadow map

A shadow map that covered a mountain range would have texels tens of metres across. So the
terrain carries its own shadow, computed from the height cache into a second texture array
of the same shape.

**Verbatim.** A script template string holding the bake shader.

```js
@@ src/world/terrain-map.js 17-53
```

**First loop: how far below the light.** From each texel, walk toward the sun across the
height cache. At each step compare the terrain there with the height of a ray that left
this texel at the sun's elevation. `best` ends as the largest amount by which any terrain
on the way rises above that ray, in metres. Positive means in shadow, and by how much;
negative means lit, with that much clearance. Steps grow with distance (out to 24 km) and
read coarser levels as they go.

Storing a height, not a yes or no, is what makes this useful beyond the ground:

**Verbatim.**

```glsl
@@ src/shaders/world.js 64-67
```

Anything at height `y` above a point whose ground is at `ground` asks
`horizonLight(y, ground, shadeAt(p).r)`. A treetop 30 m up comes out of the shadow before
the grass at its foot. A point in the air a kilometre up can ask too, which is how the
haze gets its shafts (section 6). The 12 m smoothstep is the penumbra.

**Second loop: sky visibility.** Eight directions, three distances each, find the
steepest horizon around the texel. A point deep in a gorge sees little sky; a summit sees
all of it. This goes in the second channel and becomes the ambient occlusion for
everything standing there.

**Verbatim.** Reading the bake, with the same edge blending as the heights.

```glsl
@@ src/shaders/world.js 47-62
```

**Refreshing it.** The bake depends on the sun's direction, and the sun moves. One level is
checked each frame and rebaked only if the direction has changed by more than a small
angle since that level was last done.

**Verbatim.**

```js
@@ src/world/terrain-map.js 244-257
```

A whole level is a 1024² pass with 48 + 24 height reads per texel, so this is rationed
with care. If the clock can jump (a time-lapse, a debug `setTime`), expect up to seven
frames before all levels agree, or force them all.

## 4. Shadow maps for things on the ground

Trees, rocks, creatures and the player cast by ordinary depth maps: three nested
orthographic views along the light, in one depth texture array.

**Verbatim.**

```js
@@ src/render/shadows.js 7-11
```

```js
@@ src/render/shadows.js 52-65
```

- Each map is pushed ahead of the camera along its heading, since what is behind you does
  not need shadows.
- Its centre moves only in whole texels of the map. Without that, shadow edges crawl as
  the camera moves.
- The near map is redrawn every frame, the middle every second, the far every fourth.
- **The terrain is not drawn into them.** It casts by the bake. That keeps the maps cheap
  and their depth range short.
- Above 900 m over the ground they are skipped altogether; under heavy cloud they fade.

Each object draws itself into the maps through one method it implements, using the same
vertex code as its visible pass with the light's matrix swapped in. Reading them:

**Verbatim.** The hard-edged version, safe to call from a vertex shader.

```glsl
@@ src/shaders/world.js 138-165
```

Fragment shaders use a softer version that takes five taps on a spiral, rotated per pixel
and per frame by a dither value, and blends between maps where they meet. The temporal
filter averages the rotation into a smooth penumbra.

## 5. Cloud shadows

The ground does not march the cloud volume. It follows the light up to the cloud layer and
reads the 2D coverage map there, the same map the clouds are carved from.

**Verbatim.**

```glsl
@@ src/shaders/world.js 260-266
```

## 6. Aerial perspective and shafts

Distance turns things blue and pale because the air between scatters sunlight into the
view and absorbs what came from the surface. A full-screen pass does this for every pixel
from its stored distance.

**Verbatim.** Needs the medium, the lookups and `horizonLight`/`shadeAt` from above.

```glsl
@@ src/shaders/composite.js 16-54
```

- Nine samples only, spaced by `pow(k, 1.7)` so they crowd near the camera, each offset by
  `jitter`, a per-pixel dither that changes every frame. The temporal filter turns the
  noise into a smooth result. Without the dither nine samples would band.
- At each sample the sunlight is tested against the **mountain shadow**: `vis` is
  `horizonLight` at the sample's height. Air in the shadow of a ridge scatters much less,
  and the lit air beyond shows as shafts. This costs only a few texture reads per sample
  because the shadow is already baked.
- The single-scattered term is shadowed; the multiply scattered term is not. Shadowed air
  therefore still glows a little, as it should.
- `uAirScale` multiplies the whole medium. Real air over 20 km is subtler than most
  people's memory of a mountain view; Fernweh runs it at about 2.4.

After this the composite fades anything beyond 46 km into the horizon sky, reaching full
sky at 72 km, which hides the end of the terrain.

## 7. Valley mist

A thin layer of fog whose density falls off exponentially with height. For such a layer
the amount of fog along a straight ray has an exact formula, so it costs no march.

**Verbatim.**

```glsl
@@ src/shaders/composite.js 56-73
```

The fog's colour is the sky light plus a forward-scattering lobe toward the sun, both from
the same tables as everything else. A noise read where the ray passes through the layer
makes it patchy.

## 8. Time of day as art direction

Much of the look is decided by a few numbers that follow the sun.

**Verbatim.** The clock runs slowest when the sun is near the horizon and hurries through
the night.

```js
@@ src/world/clock.js 36-42
```

**Verbatim.** What the sky state holds. `low` peaks when the sun is a few degrees up,
`dawn` around six in the morning, `L` holds the local biome weights.

```js
@@ src/world/clock.js 62-63
```

```js
@@ src/world/clock.js 80-88
```

- Haze (`mie`) more than doubles at low sun. Mist is strongest at dawn.
- `exposure` is a hand-set curve of the sun's elevation. On top of it the final pass
  adapts a little to what is on screen (see steady-image.md), but the curve sets the
  mood: bright dusk, deep night.
- Fernweh starts its clock at 17.9 hours. The first thing a player sees is the world at
  its best hour.

## 9. Traps

- **A fog or sky colour typed in by hand.** It will be wrong at every hour but one. Take
  it from `skyLight`, `sunLight` or `skyRadiance`.
- **Terrain in the shadow maps.** Enormous depth range, acne on slopes, and it still will
  not reach across a valley.
- **An object that ignores `horizonLight`.** It glows at dusk in a valley that is already
  dark. Multiply its shadow term by `horizonLight(y, ground, shadeAt(p).r)`.
- **The bake's sign.** `shadeAt(p).r` is metres *below* the light line. Outside all
  windows it returns -100, meaning well lit.
- **Kilometres and metres.** The atmosphere code takes radii in kilometres from the
  planet's centre: `RG + metres * 0.001`.
- **Banding in the haze.** The dither is missing, or the temporal filter is off.
