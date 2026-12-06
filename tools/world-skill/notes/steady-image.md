# A steady image

From HDR scene light to the screen: the temporal filter, bloom, sun shafts, exposure and
the display transform. Several earlier passes are only affordable because this stage
exists.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. Why the temporal filter is part of the design
2. Jitter
3. The filter
4. What is drawn after it
5. Bloom
6. Sun shafts
7. Exposure
8. The display transform and grade
9. Traps

## 1. Why the temporal filter is part of the design

Haze, cloud, reflections and soft shadows each take a handful of samples along a ray. A
handful is not enough for a smooth answer, so each offsets its samples by a small
pseudo-random amount that differs per pixel and per frame. The picture that reaches this
stage is deliberately a little noisy, and the filter averages it over ten frames or so.

**Verbatim.** The dither. It repeats every 64 frames.

```glsl
@@ src/shaders/common.js 68-71
```

If you remove the filter, expect to need several times as many samples in each march.

## 2. Jitter

Each frame the whole picture is shifted by a fraction of a pixel, cycling through eight
positions. Averaged over time, each pixel has been sampled at eight places within it,
which is what smooths edges.

**Verbatim.**

```js
@@ src/render/renderer.js 24-32
```

```js
@@ src/render/renderer.js 81-91
```

The shift is put in the projection matrix, so every rasterised surface gets it for free.
Full-screen passes that build view rays subtract the same `uJitter` so that their rays
land on the same sub-pixel position. Two matrices are kept: the jittered one for drawing,
and a steady one for culling and for next frame's reprojection.

## 3. The filter

**Verbatim.** A script template string holding the shader.

```js
@@ src/shaders/post.js 4-75
```

Step by step:

1. **Tone-compress before filtering** (`squash`, undone by `unsquash`). In HDR one very
   bright pixel outweighs all its neighbours and flickers. Compressing first makes the
   average behave.
2. **Work in YCoCg.** Luma and two chroma axes are closer to independent than RGB, so the
   clamp below is tighter.
3. **Gather the 3×3 neighbourhood:** mean, variance, and the nearest distance. Using the
   nearest of nine distances keeps the edges of near objects from dragging background
   history with them.
4. **Reproject.** There are no motion vectors. The world is static, so a pixel's previous
   position follows from its distance, its view ray and how far the camera moved:
   `rel = rd * distance + uCamDelta`, pushed through last frame's matrix.
5. **The player is the exception.** It moves with the camera, so it gets no camera delta.
   The opaque pass marked it with a negative distance for exactly this. Without it the
   player's own body ghosts.
6. **Sample history sharply.** A five-tap Catmull-Rom lookup; plain bilinear history
   blurs a little more every frame.
7. **Clip history to the neighbourhood.** If the old colour lies outside the mean ± one to
   one and a half standard deviations, pull it back along the line to the mean. This is what removes
   ghosts where reprojection was wrong (anything that actually moved). The window narrows
   when the pixel is moving fast.
8. **Blend.** About 7.5 percent of the new frame when still, 22 percent in fast motion, 30
   percent on the player.

History is reset (the new frame taken whole) on a resize, on entering or leaving water,
whenever the game asks for it, and per pixel where the reprojected position falls off
screen. Ask for it after any camera cut or teleport.

Things that genuinely move across a static background (animals, swaying trees) are
handled only by the clip in step 7. That is adequate for small things. A game with large
fast objects needs real motion vectors for them.

## 4. What is drawn after it

Small fast particles (rain streaks, drifting leaves, sparks) smear under the filter. They
are drawn onto a copy of the steadied frame, with the unjittered matrix, and never enter
the history.

## 5. Bloom

Six successive halvings of the steadied picture with a wide 13-tap kernel, then back up,
each level averaged half and half with the upsampled coarser result through a small tent
filter.

**Verbatim.** The first halving limits what any one pixel can contribute.

```glsl
@@ src/shaders/post.js 82-86
```

That line is a clamp and a brightness-weighted average. Without it, a single very bright
pixel (the sun's reflection on water) becomes a flickering blob. The result is mixed in
at about 5 percent: bloom here is a soft veil around bright things, not a glow effect.

The smallest bloom level is kept for the next section.

## 6. Sun shafts

Separate from the haze shafts of light-and-air.md, and cheaper: a screen-space streak
radiating from the sun's position on screen.

**Verbatim.** Find the sun on screen and decide how strong the shafts are.

```js
@@ src/render/renderer.js 292-299
```

**Verbatim.** Keep only sky near the sun, at quarter resolution, then smear it away from
the sun twice.

```js
@@ src/shaders/post.js 108-141
```

The mask uses the distance target to find sky pixels. Whatever stands in front of the sun
(a peak, a tree) is black in the mask, so the smear draws its shadow as dark rays between
bright ones. Two passes at different lengths give a smooth streak from 36 samples.

## 7. Exposure

Scene light spans a huge range between noon and a moonlit night. Two layers bring it to
the screen: the hand-set curve of sun elevation (light-and-air.md), and a small automatic
correction for what is actually on screen.

**Verbatim.**

```js
@@ src/shaders/post.js 143-160
```

Fifteen samples of the smallest bloom level give an average log luminance for the frame.
The correction aims the frame's average at a fixed grey and is clamped to a narrow range,
so it can lift a dark forest or tame a snowfield but cannot flatten day and night into
the same picture.

It is computed in the **vertex** shader of the final full-screen triangle and passed down
as a flat value. Three evaluations per frame, not one per pixel.

## 8. The display transform and grade

**Verbatim.** The source names this as the AgX display transform, with its own
adjustments after the curve.

```glsl
@@ src/shaders/post.js 186-202
```

Why a transform like this and not a per-channel curve: a very bright saturated colour (a
sunset, fire) must move toward white as it brightens. Clamping or curving each channel
alone leaves it a flat, garish primary. The inset matrix mixes a little of each channel
into the others before the curve so that bright colours desaturate smoothly, and the
outset matrix restores saturation in the midrange afterwards.

After it come small, fixed adjustments, each one line: a little saturation for dull
colours, a touch of contrast, lifted deep shadows so that forest floors are not black,
cool shadows and warm highlights, and grain. Before it come a vignette and a gentle
sharpen that restores some of what the temporal filter softened:

**Verbatim.**

```glsl
@@ src/shaders/post.js 248-253
```

Grain is the same dither as the marches, about one and a half 8-bit steps. It also hides
banding in smooth sky gradients.

## 9. Traps

- **Full-screen passes that ignore the jitter.** Their output shimmers against the
  rasterised geometry, and the filter blurs the mismatch into soft edges.
- **Filtering in linear HDR without compression.** Fireflies that never settle.
- **No distance for a pixel.** Sky is cleared to a large distance and reprojects as if
  infinitely far, which is right. A see-through layer that writes no distance reprojects
  with whatever is behind it.
- **Resizing.** Changing the render resolution invalidates the history. Reset it.
- **Tone mapping twice.** If an engine applies its own, switch that off.
- **Exposure that adapts too far.** Night scenes become grey day scenes. Keep the clamp.
- **Judging colour before this stage exists.** Lighting tuned on a clamped linear image
  will be retuned when the display transform arrives. Build this early (step 8 of the
  build order), before material work.
