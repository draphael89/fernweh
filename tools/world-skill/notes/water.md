# Water

The sea has no mesh. It is a plane at height zero, found per pixel in the full-screen
composite pass and shaded there, using the opaque picture and its distance target for
what lies under the surface.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. Water, land or sky: the composite's decision
2. Waves that fade with distance
3. The land in the water
4. Looking down: refraction, depth colour, caustics
5. Fresnel, glitter, foam
6. What ties the water to the rest
7. Going under
8. Traps

## 1. Water, land or sky: the composite's decision

**Verbatim.**

```glsl
@@ src/shaders/composite.js 107-110
```

```glsl
@@ src/shaders/composite.js 420-453
```

- `tw` is where the view ray meets the plane `y = 0`. If that is nearer than the opaque
  surface stored for this pixel, the pixel is water; the opaque colour there is the seabed
  seen through it.
- Whatever was chosen, the same `aerial` and `valleyMist` then apply by distance (see
  light-and-air.md), so water, land and anything drawn on them fog alike.
- The pass writes distance again. Water pixels now carry the distance to the surface, so
  later passes (clouds, the temporal filter) treat the sea as a solid at that range.
- `viewRay` removes the frame's sub-pixel jitter so that rays match the jittered
  rasterised geometry exactly.

A flat plane is enough because the waves are in the normal only. From a bird's height that
reads correctly; a game played at the waterline in a storm would want displacement.

## 2. Waves that fade with distance

Seven octaves of gradient noise, each stretched along a different direction and moving at
a speed that depends on its wavelength. The analytic derivative of the noise gives the
slope directly.

**Verbatim.** Needs `noised`.

```glsl
@@ src/shaders/composite.js 112-133
```

`footprint` is the size of this pixel on the water, in metres. Two things happen to an
octave whose wavelength is near or below it:

- `keep` fades its contribution to the normal to zero. Waves smaller than a pixel would
  otherwise turn to sparkling noise toward the horizon.
- its slope is added to `lost`, and `lost` raises the **roughness**. Detail that can no
  longer be drawn as shape is drawn as a blurrier, broader reflection.

That second step is what keeps distant water looking like water. Without it the far sea
becomes a flat mirror.

**Verbatim.** The footprint grows with distance and with how obliquely the ray strikes.

```glsl
@@ src/shaders/composite.js 175-180
```

`rough0` scales all slopes and is where local conditions enter: calmer over shallows and
in lagoons, rougher in storms and where a gust front is passing (the same `gustAt` that
moves the grass).

## 3. The land in the water

The reflection of the sky is a lookup of the sky in the mirrored direction. The reflection
of the **land** is a short ray march across the height cache: there is nothing on screen
to reflect when the mountains are behind you or out of frame, so a screen-space method
would fail exactly where reflections matter most.

**Verbatim.**

```glsl
@@ src/shaders/composite.js 135-172
```

- 22 steps growing by 29 percent each, reading coarser cache levels as it goes, then four
  bisection steps to sharpen the hit.
- A few metres are added to low ground to stand in for tree canopy, so reflected
  shorelines have the dark fringe that real ones do.
- The hit is shaded with a small material (rock or green by slope, snow by height) and the
  same `litSurface`, `horizonLight` and `cloudShadow` as the real terrain. A reflected
  mountain is therefore in shadow when the mountain is.
- The start is dithered per pixel and frame; the temporal filter smooths it.

Cloud reflections do not march either: follow the mirrored ray up to the cloud layer and
read the 2D coverage map there.

## 4. Looking down: refraction, depth colour, caustics

**Verbatim.** Bend the view by the wave normal and read the opaque picture there.

```glsl
@@ src/shaders/composite.js 257-261
```

The offset is checked against the distance target: if the offset sample turns out to be
something in front of the water (a rock breaking the surface), the unbent sample is used.
Otherwise foreground objects smear into the water around them.

**Verbatim.** Absorb by the length of water looked through, per colour channel.

```glsl
@@ src/shaders/composite.js 272-278
```

```glsl
@@ src/shaders/composite.js 289-290
```

Red is absorbed fastest, then green, then blue, which is the whole reason shallow water
over sand is turquoise and deep water is navy. `clear` is how much of the bed's colour
survives; what replaces it is the water's own scattered colour, lit by the sun and sky
from the shared tables. `bedDepth` comes from the land cache, so the colour follows the
real bathymetry, and the soft-shore curve in the land function (land-function.md) is what
gives it a long gradient to follow.

Caustics on the bed in the shallows are two warped noises turned into bright lines, faded
by depth and distance and multiplied by the same shadow term as everything else.

## 5. Fresnel, glitter, foam

**Verbatim.** Mix the body and the reflection.

```glsl
@@ src/shaders/composite.js 295-297
```

**Verbatim.** The sun's road: a microfacet highlight whose width is the roughness from
section 2.

```glsl
@@ src/shaders/composite.js 301-310
```

Because roughness rises with distance, the glitter path widens toward the horizon with no
further work. The highlight is clamped (`min(…, 38.0)`) so a single pixel cannot blow out
the bloom, and it is multiplied by `1 - mirrored.a` so the sun does not glitter through a
reflected mountain.

**Verbatim.** Surf: bands that move with bed depth, broken by noise.

```glsl
@@ src/shaders/composite.js 323-331
```

Foam needs no simulation. It is a function of the depth of the bed under the pixel:
solid at the waterline, in moving bands out to about five metres of depth. Foam is lit by
`litSurface` like any white surface.

## 6. What ties the water to the rest

Every input above is shared with something else:

| Input | Also used by |
|---|---|
| bed depth from the land cache | the terrain's underwater material, collision, planting |
| `horizonLight`, `cloudShadow`, object shadow maps | every lit surface |
| `gustAt` for cat's paws | grass, trees, flight |
| `coverageAt` for cloud reflections | the cloud volume, ground shadows |
| sky lookups for reflection and body light | all lighting |

That is why the water sits in the world. None of it was matched by hand.

## 7. Going under

This section is summarised from a reading of Fernweh's undersea code that was not
rechecked line by line. Treat it as a description of one working approach.

Under water is a second path through the frame, sharing the same targets and the same
tail (temporal filter, bloom, display). It draws its own seabed grid, 150 by 150 cells of
2 m with the outer rings stretched, reading the same height cache; reef and creatures as
instanced meshes; then a full-screen water-column pass in place of the composite, which
applies per-channel extinction by distance, a short march for suspended sediment, light
shafts, and the surface seen from below with total internal reflection. A small sky
picture rendered from just above the waterline feeds that view of the surface.

Two practical points carry over to any game that crosses the surface:

- **Compile before the dive.** Shader compilation stalls the frame. Fernweh starts
  compiling the underwater programs and building reef meshes in a worker as soon as the
  player dives toward open water.
- **At the waterline, draw both.** When the eye is within about 0.6 m of the surface, it
  renders the air view, keeps it, renders the water view, and joins them along a wavy
  line. The temporal history is reset on every crossing.

## 8. Traps

- **Screen-space reflections.** They show nothing for what is off screen or behind the
  camera, and at a bird's height that is most of the reflected land.
- **Roughness constant with distance.** The far sea turns to noise or to a mirror.
- **Refraction without the distance check.** Halos of rock colour in the water around
  rocks.
- **Foam or depth colour from a different height source.** The white line will not sit on
  the shore.
- **A plane at a hard-coded height.** Everything here assumes sea level is `y = 0`. Lakes
  at other heights need the plane's height to come from data.
- **Forgetting to rewrite distance.** Clouds and the temporal filter will then treat sea
  pixels as the seabed.
