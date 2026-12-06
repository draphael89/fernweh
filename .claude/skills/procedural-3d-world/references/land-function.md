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
#define PI 3.14159265359
#define TAU 6.28318530718

uniform uint uSeed;

float saturate1(float x) { return clamp(x, 0.0, 1.0); }

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
uint cellHash(ivec2 c, uint salt) {
  return pcg(uint(c.x) * 0x8da6b343u ^ pcg(uint(c.y) * 0xd8163841u ^ salt ^ uSeed));
}
float hash12(ivec2 c, uint salt) { return float(cellHash(c, salt)) * (1.0 / 4294967295.0); }
vec2 hash22(ivec2 c, uint salt) {
  uint a = cellHash(c, salt);
  uint b = pcg(a);
  return vec2(float(a), float(b)) * (1.0 / 4294967295.0);
}
vec4 hash42(ivec2 c, uint salt) {
  uint a = cellHash(c, salt);
  uint b = pcg(a);
  uint d = pcg(b);
  uint e = pcg(d);
  return vec4(float(a), float(b), float(d), float(e)) * (1.0 / 4294967295.0);
}

vec2 gradDir(ivec2 c) {
  float a = hash12(c, 7u) * TAU;
  return vec2(cos(a), sin(a));
}

// Gradient noise in about [-1, 1] with analytic derivative: (value, d/dx, d/dy).
vec3 noised(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  ivec2 c = ivec2(i);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = gradDir(c), gb = gradDir(c + ivec2(1, 0));
  vec2 gc = gradDir(c + ivec2(0, 1)), gd = gradDir(c + ivec2(1, 1));
  float va = dot(ga, f), vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0)), vd = dot(gd, f - vec2(1.0, 1.0));
  float k = va - vb - vc + vd;
  float value = va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k;
  vec2 deriv = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd)
             + du * (u.yx * k + vec2(vb, vc) - va);
  return vec3(value, deriv) * 1.41;
}
float gnoise(vec2 p) { return noised(p).x; }

const mat2 OCT = mat2(1.6, 1.2, -1.2, 1.6);

float fbm(vec2 p, int octaves) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < octaves; i++) {
    s += a * gnoise(p);
    p = OCT * p + vec2(3.17, 1.73);
    a *= 0.5;
  }
  return s;
}

float ign(vec2 px, float frame) {
  px += 5.588238 * mod(frame, 64.0);
  return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
}
```

`noised` returns `(value, d/dx, d/dy)`. The derivative is what makes the eroded stack below
possible without extra samples. `OCT` rotates and scales by 2 between octaves, which hides
the lattice's axis alignment.

## 2. Two ways to stack octaves

Plain `fbm` gives rolling ground that looks the same at every slope. Two variants give
mountains their character.

**Verbatim.**

```glsl
// Octaves damped where the slope has already built up: sharp crests, calm valley floors.
float erodedFbm(vec2 x, int octaves) {
  float a = 0.0, b = 1.0;
  vec2 d = vec2(0.0);
  for (int i = 0; i < octaves; i++) {
    vec3 n = noised(x);
    d += n.yz;
    a += b * n.x / (1.0 + dot(d, d));
    b *= 0.5;
    x = OCT * x + vec2(5.31, 1.97);
  }
  return a;
}

float ridged(vec2 p, int octaves) {
  float a = 0.5, s = 0.0, prev = 1.0;
  for (int i = 0; i < octaves; i++) {
    float n = 1.0 - abs(gnoise(p));
    n *= n;
    s += n * a * prev;
    prev = saturate1(n * 1.5);
    p = OCT * p + vec2(1.7, 9.2);
    a *= 0.52;
  }
  return s;
}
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
vec4 land(vec2 p, float texel) {
  vec2 clim = climateAt(p);
  Biome b = biomeAt(clim);
  int octaves = int(clamp(floor(log2(2900.0 / (texel * 2.0))) + 1.0, 3.0, 9.0));

  float h = broadShape(p, octaves);
  float e = 70.0;
  float h0 = broadShape(p, 4);
  vec2 grad = vec2(broadShape(p + vec2(e, 0.0), 4) - h0, broadShape(p + vec2(0.0, e), 4) - h0) / e;
  float slope = length(grad);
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
float broadShape(vec2 p, int octaves) {
  vec2 wp = p + vec2(fbm(p / 4300.0, 3), fbm(p / 4300.0 + 7.7, 3)) * 1250.0;
  float cont = fbm(wp / 14000.0 + vec2(0.37, 1.91), 4);
  // Home: a broad bay ringed by peaks, with gaps that lead out into the world.
  float homeDist = length(wp);
  float bay = exp(-dot(wp, wp) / (2.0 * 2500.0 * 2500.0));
  float ring = exp(-pow((homeDist - 5600.0) / 2100.0, 2.0)) * smoothstep(-0.2, 0.34, gnoise(wp / 3100.0 + 4.4) + 0.4 * gnoise(wp / 1500.0 + 1.0));
  cont = mix(cont, -0.27, smoothstep(0.08, 0.72, bay)) + ring * 0.2;
  float land = smoothstep(-0.20, 0.14, cont);
  float h = mix(-210.0, 48.0, land) + cont * 150.0;
  float range = smoothstep(-0.14, 0.30, fbm(wp / 7600.0 + vec2(17.1, 5.3), 3));
  range = max(range * (1.0 - bay), ring * 0.8) * smoothstep(-0.24, 0.02, cont);
  h += erodedFbm(wp / 1650.0 + 3.0, min(octaves, 4)) * 105.0 * mix(0.35, 1.0, land) * (1.0 - 0.7 * smoothstep(0.2, 0.8, bay));
  if (range > 0.001) {
    float r = ridged(wp / 4700.0 + 2.3, octaves);
    float m = erodedFbm(wp / 3200.0 + 9.0, octaves);
    h += range * (r * r * 1560.0 + r * 300.0 + m * 400.0);
  }
  // Long inlets cut the land into fjords and passes.
  float channel = 1.0 - smoothstep(0.015, 0.26, abs(gnoise(wp / 5600.0 + 8.3) + 0.3 * gnoise(wp / 1900.0 + 2.2)));
  h = mix(h, min(h, -34.0), channel * channel * (1.0 - 0.35 * smoothstep(0.2, 0.6, gnoise(wp / 7400.0 + 3.0))));
  return h;
}
```

**Step 2: gullies.** Drainage is carved along the slope of the broad shape: cells of
oriented cosine waves whose direction follows the gradient, with each octave bent by the
one before so the channels branch.

**Verbatim.**

```glsl
vec3 gullyCells(vec2 p, vec2 dir) {
  vec2 ip = floor(p), fp = p - ip;
  vec3 acc = vec3(0.0);
  float total = 0.0;
  for (int j = -2; j <= 1; j++) {
    for (int i = -2; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 jitter = hash22(ivec2(ip - o), 91u) * 0.5;
      vec2 pp = fp + o - jitter;
      float w = exp(-dot(pp, pp) * 2.0);
      float mag = dot(pp, dir) * TAU;
      acc += vec3(cos(mag), -sin(mag) * dir) * w;
      total += w;
    }
  }
  return acc / total;
}

// Branching drainage carved along the slope of the broad shape.
float gullies(vec2 p, vec2 grad, float texel) {
  vec2 dir = vec2(grad.y, -grad.x) * 2.1;
  float len = length(dir);
  if (len > 2.0) dir *= 2.0 / len;
  vec3 h = vec3(0.0);
  float a = 0.5, f = 1.0;
  for (int i = 0; i < 5; i++) {
    float fade = smoothstep(texel * 2.4, texel * 6.0, 900.0 / f);
    if (fade <= 0.0) break;
    h += gullyCells(p / 900.0 * f, dir + vec2(h.z, -h.y) * 0.55) * vec3(1.0, f, f) * a * fade;
    a *= 0.5;
    f *= 2.0;
  }
  return h.x;
}
```

```glsl
float ridge = 0.0;
float carve = smoothstep(0.03, 0.40, slope) * smoothstep(8.0, 260.0, h) * (1.0 - b.lagoon) * (1.0 - b.karst);
if (carve > 0.001) {
  float g = gullies(p, grad, texel);
  ridge = g * carve;
  h += (g - 0.38) * 108.0 * carve * (1.0 - 0.45 * b.desert);
}
```

The gully value is kept as `ridge` and returned. The material uses it to put snow in
hollows and warm rim light on crests, and the forest uses it to thin trees on dry spurs.

**Step 3: reshape by biome.** Each biome that has weight here blends the height toward its
own landform: lagoons flatten into atolls, desert turns hills into stepped mesas with dunes
on the flats, karst raises scattered stone pillars from low wet ground, and frost lifts the
land a little.

**Verbatim.** Two helpers, declared before `land()`.

```glsl
float karstPillars(vec2 p) {
  vec2 g = p / 240.0;
  ivec2 base = ivec2(floor(g));
  vec2 f = fract(g);
  float wobble = gnoise(p / 61.0) * 0.085 + gnoise(p / 21.0) * 0.032;
  float h = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 c = base + ivec2(x, y);
      vec4 r = hash42(c, 31u);
      if (r.w < 0.3) continue;
      vec2 center = vec2(float(x), float(y)) + 0.2 + 0.6 * r.xy;
      float radius = 0.15 + 0.27 * r.z * r.z;
      float d = length(f - center) + wobble;
      float tall = 80.0 + 400.0 * pow(hash12(c, 57u), 1.7);
      float side = smoothstep(radius * 1.12, radius * 0.76, d);
      float crown = 1.0 - 0.16 * smoothstep(0.0, radius, d);
      h = max(h, side * crown * tall);
    }
  }
  return h;
}

float terrace(float h, float stepH, float soft) {
  float k = h / stepH;
  return (floor(k) + smoothstep(0.5 - soft, 0.5 + soft, fract(k))) * stepH;
}
```

**Verbatim.** The four reshapes, inside `land()`.

```glsl
if (b.lagoon > 0.001) {
  float isle = fbm(p / 760.0 + 4.0, 5);
  float atoll = 1.0 - abs(gnoise(p / 1900.0 + 8.0));
  float low = h * 0.13 - 17.0 + max(isle, 0.0) * 120.0 + pow(atoll, 6.0) * 24.0;
  h = mix(h, low, b.lagoon);
}
if (b.desert > 0.001) {
  float mesaBase = h * 0.72 + 45.0 + max(fbm(p / 1300.0 + 31.0, 4), 0.0) * 380.0;
  float mesa = terrace(mesaBase, 135.0, 0.11);
  mesa += (terrace(mesaBase + 30.0 * gnoise(p / 300.0), 34.0, 0.2) - mesaBase) * 0.45;
  vec2 q = vec2(p.x * 0.86 + p.y * 0.5, p.y * 0.86 - p.x * 0.5) + fbm(p / 600.0, 3) * 220.0;
  float dune = 1.0 - abs(gnoise(vec2(q.x / 150.0, q.y / 520.0)));
  mesa += dune * dune * dune * 17.0 * (1.0 - smoothstep(90.0, 220.0, mesaBase));
  h = mix(h, h < -30.0 ? h : mesa, b.desert);
}
if (b.karst > 0.001) {
  float cluster = smoothstep(-0.22, 0.12, fbm(p / 1500.0 + 61.0, 3));
  float sea = min(h * 0.22, 40.0) - 20.0 + fbm(p / 420.0, 3) * 22.0;
  float peaks = karstPillars(p) * cluster;
  h = mix(h, sea + peaks, b.karst);
}
if (b.frost > 0.001) h = mix(h, h * 1.12 + 14.0, b.frost);
```

Every one is `h = mix(h, itsOwnShape, weight)`, so biomes meet in a blend and never along
a line.

**Step 4: cliffs.** Where the broad slope is steep, faces break into ribs and ledges that
later catch light, grass and snow.

**Verbatim.**

```glsl
// Steep faces break into buttresses and ledges that catch light, grass and snow.
float wall = smoothstep(0.45, 1.05, slope) * smoothstep(12.0, 90.0, h) * (1.0 - b.karst) * (1.0 - b.lagoon);
if (wall > 0.001) {
  float rib = 1.0 - abs(gnoise(p / 165.0 + 4.0) + 0.35 * gnoise(p / 61.0));
  h += (rib * rib - 0.45) * 74.0 * wall;
  float k = h + gnoise(p / 240.0) * 80.0 + gnoise(p / 97.0 + 3.0) * 31.0;
  h += (terrace(k, 92.0, 0.34) - k) * 0.34 * wall * smoothstep(-0.2, 0.35, gnoise(p / 520.0 + 9.0));
}
```

**Step 5: soft shores, then fine relief down to the sampling limit.**

**Verbatim.**

```glsl
// Broad, soft shores.
float shore = abs(h) / 26.0;
if (shore < 1.0) h = sign(h) * pow(shore, 1.55) * 26.0;

// Fine relief down to the sampling limit.
float wl = 230.0, amp = 9.0;
float rough = 0.35 + saturate1(slope * 1.8);
for (int i = 0; i < 7; i++) {
  float fade = smoothstep(texel * 2.2, texel * 5.0, wl);
  if (fade <= 0.0) break;
  h += gnoise(p / wl + float(i) * 13.17) * amp * fade * rough * smoothstep(-2.0, 14.0, abs(h));
  wl *= 0.5;
  amp *= 0.54;
}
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
  return vec4(h, ridge, clim);
}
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
vec2 climateAt(vec2 p) {
  vec2 q = p / 17500.0;
  vec2 w = vec2(fbm(q * 1.9 + 3.1, 3), fbm(q * 1.9 + 19.7, 3)) * 0.55;
  vec2 c = vec2(fbm(q + w + vec2(11.3, 4.7), 3), fbm(q * 1.17 - w + vec2(41.9, 23.1), 3));
  c = clamp(c * 1.55 + 0.5, 0.0, 1.0);
  // The first land you wake over is gentle and green.
  float home = 1.0 - smoothstep(4500.0, 10500.0, length(p));
  return mix(c, vec2(0.51, 0.555), home);
}

struct Biome { float frost; float desert; float lagoon; float karst; float steppe; float blossom; };

Biome biomeAt(vec2 c) {
  float t = c.x, m = c.y;
  float frost = 1.0 - smoothstep(0.25, 0.35, t);
  float hot = smoothstep(0.62, 0.71, t);
  float dry = 1.0 - smoothstep(0.36, 0.45, m);
  float wet = smoothstep(0.64, 0.73, m);
  float mild = (1.0 - frost) * (1.0 - hot);
  Biome b;
  b.frost = frost;
  b.desert = hot * (1.0 - smoothstep(0.45, 0.55, m));
  b.lagoon = hot * smoothstep(0.45, 0.55, m);
  b.karst = wet * mild;
  b.steppe = dry * mild;
  b.blossom = mild * (1.0 - dry) * (1.0 - wet) * smoothstep(0.55, 0.59, m) * (1.0 - smoothstep(0.43, 0.48, t));
  return b;
}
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
// One authored place in the home world: a sill of sand and gravel across the mouth of
// the gorge past the arch, shallow enough to run through.
if (uSeed == 42u) {
  vec2 a = vec2(1606.0, 5890.0), ab = vec2(180.0, -17.0);
  float s = clamp(dot(p - a, ab) / dot(ab, ab), -0.2, 1.2);
  float across = length(p - a - ab * s) + gnoise(p / 23.0) * 9.0 + gnoise(p / 61.0 + 7.0) * 18.0;
  float bar = 1.0 - smoothstep(62.0, 116.0, across);
  // The river braids over it: channels drawn out along the flow, gravel banks between them,
  // some of them dry. Never deep enough to set a horse swimming.
  vec2 run = vec2(dot(p - a, normalize(ab)), dot(p - a, normalize(vec2(ab.y, -ab.x))));
  float braid = gnoise(vec2(run.x / 15.0 + gnoise(run / 40.0) * 0.9, run.y / 58.0)) + 0.45 * gnoise(vec2(run.x / 6.5 + 3.1, run.y / 21.0));
  float bed = -0.6 + gnoise(p / 11.0) * 0.13 + gnoise(p / 3.7) * 0.06
            - 0.52 * smoothstep(0.08, 0.46, braid) + 0.66 * smoothstep(0.14, 0.52, -braid);
  h = mix(h, max(h, clamp(bed, -1.18, 0.14)), bar);
}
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
export const TERRAIN_GEN_FS = `
${COMMON}
${BIOME_GLSL}

uniform int uMode;            // 0: grid, 1: list of points
uniform vec2 uOrigin;
uniform float uTexel;
uniform sampler2D uPoints;
out vec4 oData;               // height, gully/ridge, temperature, moisture

${LAND_GLSL}
void main() {
  vec2 p;
  float texel = uTexel;
  if (uMode == 0) {
    p = uOrigin + gl_FragCoord.xy * texel;
  } else {
    p = texelFetch(uPoints, ivec2(int(gl_FragCoord.x), 0), 0).xy;
  }
  oData = land(p, texel);
}
`;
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
