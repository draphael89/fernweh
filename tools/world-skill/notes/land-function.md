# The land function

One GLSL function, `land(p, texel)`, defines the whole terrain. `p` is a world position in
metres on the ground plane and `texel` is the spacing of the grid it is being sampled on.
It returns height, a ridge-or-gully value, temperature and moisture. Nothing else in the
world decides where the ground is.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. The noise basis
2. Two ways to stack octaves
3. The recipe, in order
4. Band-limiting
5. Biomes as soft weights
6. Authored places
7. What comes out, and the two ways to ask
8. Traps

## 1. The noise basis

Everything is built on an integer hash and one gradient noise that also returns its
derivative. Integer hashing is exact in GLSL ES 3.00, so a seed means the same lattice
everywhere; the usual `fract(sin(x) * 43758.5)` hash is neither seedable nor exact. The
seed enters once, inside `cellHash`, so every noise call in every shader is salted by it.

**Verbatim.** The whole shared block. Later excerpts call it `COMMON` and splice it in as
`${COMMON}`. Every shader is compiled under `#version 300 es` with `precision highp float;`
and `precision highp int;`, which the integer hash needs.

```glsl
@@ src/shaders/common.js 3-71
```

`noised` returns `(value, d/dx, d/dy)`. The derivative is what makes the eroded stack below
possible without extra samples. `OCT` rotates and scales by 2 between octaves, which hides
the lattice's axis alignment.

## 2. Two ways to stack octaves

Plain `fbm` gives rolling ground that looks the same at every slope. Two variants give
mountains their character.

**Verbatim.**

```glsl
@@ src/shaders/terrain-gen.js 8-33
```

- `erodedFbm` sums the slope as it goes and divides each octave by `1 + |slope|²`. Where
  the ground is already steep, fine octaves are suppressed, so crests stay sharp and valley
  floors stay calm. It costs nothing beyond the derivative already returned.
- `ridged` folds noise into creases and lets each octave be weighted by the one before, so
  detail gathers on ridges and fades in the hollows between them.

## 3. The recipe, in order

`land()` is a sequence of layers. Each one is gated by a mask so it only runs where it
matters. The order is the technique: broad shape first, then features that depend on the
broad shape's slope, then reshaping by biome, then detail down to the sampling limit.

**Step 1: how many octaves this grid can hold, the broad shape, and its slope.**

**Verbatim.**

```glsl
@@ src/shaders/terrain-gen.js 122-131
```

The slope is taken from a fixed 4-octave copy of the broad shape over a 70 m step. Using a
fixed octave count here matters: it makes `slope` the same number at every level of
detail, so everything gated by slope (gullies, cliffs, roughness) appears in the same place
whichever level asks.

**The broad shape** itself: a domain-warped continent field, a land mask, low eroded hills
everywhere, tall ridged ranges where a range mask allows, and long channels cut down to
below sea level for fjords and passes.

**Verbatim.** The "home" lines pin one authored bay at the origin; drop them for a world
with no fixed start. Note the local variable called `land`: it compiles only because
`broadShape` is declared before the function `land()`. Rename one if you reorder.

```glsl
@@ src/shaders/terrain-gen.js 35-57
```

**Step 2: gullies.** Drainage is carved along the slope of the broad shape: cells of
oriented cosine waves whose direction follows the gradient, with each octave bent by the
one before so the channels branch.

**Verbatim.**

```glsl
@@ src/shaders/terrain-gen.js 59-92
```

```glsl
@@ src/shaders/terrain-gen.js 133-139
```

The gully value is kept as `ridge` and returned. The material uses it to put snow in
hollows and warm rim light on crests, and the forest uses it to thin trees on dry spurs.

**Step 3: reshape by biome.** Each biome that has weight here blends the height toward its
own landform: lagoons flatten into atolls, desert turns hills into stepped mesas with dunes
on the flats, karst raises scattered stone pillars from low wet ground, and frost lifts the
land a little.

**Verbatim.** Two helpers, declared before `land()`.

```glsl
@@ src/shaders/terrain-gen.js 94-120
```

**Verbatim.** The four reshapes, inside `land()`.

```glsl
@@ src/shaders/terrain-gen.js 141-162
```

Every one is `h = mix(h, itsOwnShape, weight)`, so biomes meet in a blend and never along
a line.

**Step 4: cliffs.** Where the broad slope is steep, faces break into ribs and ledges that
later catch light, grass and snow.

**Verbatim.**

```glsl
@@ src/shaders/terrain-gen.js 164-171
```

**Step 5: soft shores, then fine relief down to the sampling limit.**

**Verbatim.**

```glsl
@@ src/shaders/terrain-gen.js 173-186
```

The shore line compresses heights within 26 m of sea level with a power curve. Beaches and
shallows become broad and gently sloped, which is what gives the water its long gradient of
colour over the bed. The fine relief is also scaled down near sea level by the same idea.

**What follows, and the last line.** After the fine relief the function continues in this
order:

1. Where the ground is more than 8 m under the sea: about a hundred lines of reefs,
   canyons, shelves and one authored bay. They are specific to Fernweh's sea and are not
   reproduced here. They live in the same function so that the seabed a swimmer collides
   with and the seabed that is drawn are one thing.
2. `limestoneWell`, a helper from another module that sinks blue holes into warm shallow
   seabed (not reproduced).
3. Authored places (section 6).
4. The return.

**Verbatim.**

```glsl
@@ src/shaders/terrain-gen.js 306-307
```

A new world can go straight from the fine relief to that line.

## 4. Band-limiting, and its limits

A grid with spacing `texel` cannot hold a wavelength much shorter than two texels. Detail
finer than that costs time, turns into noise that changes when the grid moves, and makes
two levels of the cache disagree about the same place.

The function limits what it adds in three ways, all visible above:

- **Octave count from texel:** `octaves = clamp(floor(log2(2900 / (2 * texel))) + 1, 3, 9)`.
  That gives 9 octaves at 2 m and at 4 m, then 8, 7, 6, 5 and 4 at 8, 16, 32, 64 and
  128 m. This is a cut, not a fade: between two levels a whole octave is present or absent.
- **A fade on each octave of gullies:** `smoothstep(texel * 2.4, texel * 6.0, wavelength)`.
- **A fade on each octave of fine relief:** `smoothstep(texel * 2.2, texel * 5.0, wavelength)`.

**This is not a true low-pass filter, and the levels do not agree exactly.** Three things
pass straight through it:

- Creases. `1 - abs(noise)` in `ridged`, in the cliff ribs and in the dunes makes a sharp
  fold, and a fold holds energy at every wavelength however few octaves are summed.
- Steps. `terrace` makes ledges as sharp as its `soft` argument allows.
- The octave cut itself.

So a coarse level is close to a point sample of the fine one, not a filtered copy of it.
A reader who rebuilt the function from this note's excerpts (without the lagoon, karst,
frost and undersea layers) and measured a mountainous square kilometre found:

| Compared | Result |
|---|---|
| 4 m grid against the 2 m grid sampled at the same points | 0.17 m RMS: nearly the same numbers |
| 4 m grid against the 2 m grid smoothed with a small tent | 0.82 m RMS, 19 m at the worst crease |
| 16 m grid against the 8 m grid smoothed the same way | 3.9 m RMS |

Those figures are from a reconstruction, not from the game. They agree with the octave
arithmetic above, which can be checked by hand.

What keeps this from showing in Fernweh is downstream of the function: the mesh morphs
toward the coarser level before a patch changes size, readers blend two levels across the
last few percent of each level's reach (land-cache.md), normals are taken at the level that
matches the pixel's footprint, and the temporal filter averages what is left. If your world
shows steps where levels meet in spite of those, the options are to make the cut a fade
(scale the last octave by how far `log2` is past the integer), or to soften creases by an
amount that grows with `texel`. Fernweh does neither.

**To test it**, use two legs, because either alone can be passed by a wrong function:

1. *Agreement.* Generate a region at texel `t` and at `2t`, on grids whose samples line
   up (land-cache.md, section 2, for the half-texel origin). Smooth and subsample the fine
   grid; the difference from the coarse one must be under a bar you set beforehand.
   Control: shift one grid by a texel; it must fail.
2. *Detail removed.* The coarse grid must be measurably smoother (for example by the mean
   size of its Laplacian) than the fine grid merely subsampled. Control: generate the
   coarse grid with `land(p, t)`, ignoring its real texel; it must fail.

Fernweh's own function fails leg 2 between 2 m and 4 m by construction, since both get
nine octaves. Its check "streamed terrain matches a full bake" is about something else:
that sliding a level gives the same texels as generating it afresh.

## 5. Biomes as soft weights

Climate is two low-frequency noises (temperature, moisture). Biomes are products of
smoothsteps over them, so every point has a weight for every biome and most weights are
zero.

**Verbatim.** Needs `fbm`.

```glsl
@@ src/shaders/biome.js 3-30
```

Readers multiply by weights and never branch on "which biome". That is why colours, trees,
water tint, mist and terrain shape all change together across a border tens of metres
wide. If gameplay script needs biome names, mirror `biomeAt` there and guard the mirror
with a check, or better, generate one from the other.

## 6. Authored places

A hand-designed place (a ford, a bay, a reef garden) goes **into the land function**, as a
blend toward a hand-written shape inside a mask, gated by the world seed if it belongs to
one world only.

**Verbatim.** A sand bar across one river mouth, with braided channels.

```glsl
@@ src/shaders/terrain-gen.js 291-305
```

Because it is in the function, the cache, the collision probes, the shadow bake, the water
depth and the planting all see it without being told. A place added as a separate mesh or a
height override in one reader would need every other reader patched to match.

The cost is that every texel of every level evaluates the mask. Put the cheapest rejection
first (a distance or height test) and keep the expensive shape inside the `if`.

## 7. What comes out, and the two ways to ask

`land()` returns `vec4(height, ridge, temperature, moisture)`. Carrying climate in the same
texel means any reader that has the height also has the biome, with no further noise.

The generator shader runs the function either over a grid, to fill a level of the cache or
a probe, or over a list of points, so placement code can ask for a few hundred exact
heights in one draw.

**Verbatim.** A script template string. `${COMMON}` is the block in section 1, and the
land block it splices in is the biome code of section 5 followed by everything in sections
2 and 3. The grid's origin is offset by half a texel so that sample centres land on whole
multiples of the texel at every level; land-cache.md, section 2, has the arithmetic.

```js
@@ src/shaders/terrain-gen.js 311-332
```

## 8. Traps

- **Changing `land()` moves the whole world.** Trees, saved positions, authored camera
  shots and anything placed by height all shift. Re-run determinism and placement checks
  and re-capture reference shots after any edit to it.
- **Pass the real texel.** Calling `land(p, 1.0)` from a coarse reader gives a mountain the
  cache never contains. Coarse readers should read the cache at a coarse level.
- **Slope is a finite difference of three extra `broadShape` calls.** That is the price of
  slope-aware layers. Keep it at a low fixed octave count as above.
- **Masks first.** Each layer is wrapped in `if (weight > 0.001)`. Without that, every texel
  pays for every biome.
- **Do not put time in it.** The function must be a pure function of position and seed, or
  the cache cannot slide (see land-cache.md). Things that change, such as a carved trench
  or scorched ground, are separate small maps subtracted or blended by the readers.
