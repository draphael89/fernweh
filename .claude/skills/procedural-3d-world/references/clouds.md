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
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  if (uKind == 0) {
    vec3 p = vec3(uv, 0.37);
    float broad = perlinFbm(p * 5.0, 5, 6, 3u) * 0.95 + 0.5;
    float clumps = perlinFbm(p * 8.0 + 2.0, 8, 5, 41u) * 0.7 + 0.5;
    float cells = billow(vec3(uv * 9.0, 0.5), 9, 77u);
    float kind = perlinFbm(p * 3.0, 3, 4, 119u) + 0.5;
    oColor = vec4(broad, clamp(clumps * 0.62 + cells * 0.55 - 0.08, 0.0, 1.0), kind, cells);
  } else if (uKind == 1) {
    vec3 p = vec3(uv, uSlice);
    float pf = clamp(perlinFbm(p * 4.0, 4, 5, 5u) * 0.9 + 0.5, 0.0, 1.0);
    float w = billow(p * 4.0, 4, 23u);
    float body = clamp(remap(pf, 0.0, 1.0, w, 1.0), 0.0, 1.0);
    oColor = vec4(body, billow(p * 6.0, 6, 51u), billow(p * 12.0, 12, 61u), billow(p * 22.0, 22, 71u));
  } else {
    vec3 p = vec3(uv, uSlice);
    oColor = vec4(billow(p * 3.0, 3, 83u), billow(p * 6.0, 6, 91u), billow(p * 11.0, 11, 97u), 1.0);
  }
}`;
```

Baking them is what makes the march affordable. Evaluating 3D noise per step would cost
tens of times more than one filtered texture read. The 3D textures have mipmaps, and the
march reads coarser mips at distance.

## 2. Where there is cloud: coverage and density

**Verbatim.** Coverage on the ground plane: two scales of the weather map, drifting at
different speeds, thresholded by the day's cover.

```glsl
float coverageAt(vec2 p) {
  float a = textureLod(uWeather, (p + uWind) / 52000.0, 0.0).r;
  float b = textureLod(uWeather, (p + uWind * 1.35) / 14500.0 + vec2(0.37, 0.61), 0.0).g;
  float c = a * 0.72 + b * 0.58 - 0.15;
  return clamp((c - (1.0 - uCloud.x)) * 2.5, 0.0, 1.0);
}
```

`uCloud` is (cover, base height, top height, density). Fernweh's layer runs from 1500 m
to 3500 m.

**Verbatim.** Density at a point in the layer.

```glsl
float cloudDensity(vec3 p, float lod, bool fine) {
  float h = (p.y - uCloud.y) / (uCloud.z - uCloud.y);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  float cov = coverageAt(p.xz);
  if (cov <= 0.002) return 0.0;
  float kind = textureLod(uWeather, (p.xz + uWind) / 67000.0 + 0.5, 0.0).b;
  float crown = clamp(0.2 + cov * 0.62 + (kind - 0.5) * 1.5, 0.17, 0.98);
  float profile = smoothstep(0.0, 0.075, h) * (1.0 - smoothstep(crown * 0.45, crown, h));
  if (profile <= 0.0) return 0.0;
  vec3 drift = vec3(uWind.x * 1.2, -uTime * 2.2, uWind.y * 1.2);
  vec4 n = textureLod(uCloudBody, (p + drift) / 4700.0, lod);
  float shape = n.r * 0.72 + (n.g * 0.55 + n.b * 0.3 + n.a * 0.15) * 0.48;
  float d = (shape * mix(0.62, 1.0, profile) - (1.0 - cov * 0.62 - 0.07)) / 0.34;
  d *= profile;
  if (d <= 0.0) return 0.0;
  if (fine) {
    vec3 q = (p + drift * 1.7) / 690.0;
    vec3 f = textureLod(uCloudDetail, q + n.gbr * 0.23, max(lod - 0.3, 0.0)).rgb;
    float erode = f.r * 0.6 + f.g * 0.28 + f.b * 0.12;
    erode = mix(1.0 - erode, erode, clamp(h * 5.0, 0.0, 1.0));
    d = (d - erode * 0.42) / (1.0 - erode * 0.42);
  }
  return clamp(d, 0.0, 1.0) * mix(0.55, 1.0, smoothstep(0.0, 0.5, h));
}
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
if (t1 > t0) {
  float t = t0;
  float dt = max(34.0, t * 0.0135);
  t += dt * jitter;
  for (int i = 0; i < 128; i++) {
    if (t >= t1 || through < 0.012) break;
    vec3 p = uCamPos + rd * t;
    float lod = clamp(log2(max(t, 1.0) / 2600.0), 0.0, 4.0);
    float d = cloudDensity(p, lod, t < 13000.0);
    dt = max(34.0, t * 0.0135);
    if (d > 0.0005) {
      float tau = 0.0;
      float reach = 38.0, at = 0.0;
      for (int k = 0; k < 6; k++) {
        at += reach;
        tau += cloudDensity(p + key * (at - reach * 0.5), lod + float(k) * 0.35, k < 2) * reach;
        reach *= 1.75;
      }
      tau *= SIGMA * 0.72;
      float h = clamp((p.y - uCloud.y) / (uCloud.z - uCloud.y), 0.0, 1.0);
      // Direct light plus cheaper, softer echoes standing in for many bounces.
      float sun = exp(-tau) * phase + exp(-tau * 0.27) * mix(phase, 1.0 / (4.0 * PI), 0.62) * 0.46 + exp(-tau * 0.07) * 0.028;
      float powder = 1.0 - 0.55 * exp(-d * 5.0) * clamp(0.6 - nu, 0.0, 1.0);
      vec3 amb = mix(skyDown * 0.85 + skyUp * 0.18, skyUp * 1.18, pow(h, 0.75)) * (1.0 - d * 0.35);
      vec3 s = keyLight * sun * powder * 2.35 + amb * 0.9;
      float ext = d * SIGMA;
      float step_ = exp(-ext * dt);
      light += through * s * (1.0 - step_);
      weighted += through * (1.0 - step_) * t;
      through *= step_;
    } else {
      dt *= 1.65;
    }
    t += dt;
  }
}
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
render(frame, view, post) {
  const { gl, slots } = this;
  const raw = slots[2];
  const next = slots[this.flip], past = slots[1 - this.flip];
  bindTarget(gl, raw.target);
  this.march.use(frame, { uSceneDist: post.world.dist });
  fullscreen(gl);
  bindTarget(gl, next.target);
  this.steady.use(frame, { uRaw: raw.color, uRawDist: raw.dist, uPast: past.color, uReset: this.reset ? 1 : 0 });
  fullscreen(gl);
  bindTarget(gl, post.scene.target);
  this.join.use({ uColor: post.world.tex, uDist: post.world.dist, uCloudColor: next.color, uCloudDist: next.dist });
  fullscreen(gl);
  this.flip = 1 - this.flip;
  this.reset = false;
}
```

The march target stores colour and transmittance, plus two distances: the cloud's mean
distance and the scene distance the march was limited by.

**Verbatim.** The steadying pass.

```js
export const CLOUD_STEADY_FS = `
uniform sampler2D uRaw;
uniform sampler2D uRawDist;
uniform sampler2D uPast;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform vec3 uCamDelta;
uniform mat4 uPrevViewProj;
uniform float uReset;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oDist;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 cur = texelFetch(uRaw, px, 0);
  vec2 dist = texelFetch(uRawDist, px, 0).rg;
  vec4 lo = cur, hi = cur, avg = vec4(0.0);
  ivec2 edge = textureSize(uRaw, 0) - 1;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec4 s = texelFetch(uRaw, clamp(px + ivec2(i, j), ivec2(0), edge), 0);
    lo = min(lo, s); hi = max(hi, s); avg += s;
  }
  avg /= 9.0;
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec3 rel = rd * dist.x + uCamDelta;
  vec4 clip = uPrevViewProj * vec4(rel, 1.0);
  vec2 prev = vUv + (clip.xy / clip.w * 0.5 + 0.5) - (vUv - uJitter * 0.5);
  oDist = dist;
  if (uReset > 0.5 || clip.w <= 0.0 || any(lessThan(prev, vec2(0.0))) || any(greaterThan(prev, vec2(1.0)))) {
    oColor = mix(cur, avg, 0.5);
    return;
  }
  vec4 past = texture(uPast, prev);
  vec4 pad = (hi - lo) * 0.3 + vec4(vec3(0.01), 0.015);
  past = clamp(past, lo - pad, hi + pad);
  float near = 1.0 - clamp((dist.x - 120.0) / 1500.0, 0.0, 1.0);
  oColor = mix(past, cur, mix(0.09, 0.28, near * step(cur.a, 0.995)));
}`;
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
export const CLOUD_JOIN_FS = `
uniform sampler2D uColor;
uniform sampler2D uDist;
uniform sampler2D uCloudColor;
uniform sampler2D uCloudDist;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec3 base = texture(uColor, vUv).rgb;
  float scene = abs(texture(uDist, vUv).r);
  ivec2 size = textureSize(uCloudColor, 0);
  vec2 p = vUv * vec2(size) - 0.5;
  ivec2 c = ivec2(floor(p));
  vec2 f = p - vec2(c);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  float want = log(clamp(scene, 1.0, 50000.0));
  for (int j = 0; j <= 1; j++) for (int i = 0; i <= 1; i++) {
    ivec2 q = clamp(c + ivec2(i, j), ivec2(0), size - 1);
    float w = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y) + 0.002;
    vec2 d = texelFetch(uCloudDist, q, 0).rg;
    w /= 0.04 + abs(log(clamp(d.y, 1.0, 50000.0)) - want);
    vec4 s = texelFetch(uCloudColor, q, 0);
    // Cloud that lies beyond this surface cannot cover it.
    if (d.x > scene * 1.08) s = vec4(0.0, 0.0, 0.0, 1.0);
    sum += s * w;
    total += w;
  }
  vec4 cloud = sum / total;
  oColor = vec4(base * cloud.a + cloud.rgb, 1.0);
}`;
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
void main() {
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  vec2 tx = 0.5 / vec2(textureSize(uSceneDist, 0));
  float scene = max(max(abs(texture(uSceneDist, vUv + tx).r), abs(texture(uSceneDist, vUv - tx).r)),
                    max(abs(texture(uSceneDist, vUv + vec2(tx.x, -tx.y)).r), abs(texture(uSceneDist, vUv - vec2(tx.x, -tx.y)).r)));
  float mean;
  oColor = cloudLight(rd, scene, ign(gl_FragCoord.xy, uFrame), mean);
  oDist = vec2(mean, scene);
}`;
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
