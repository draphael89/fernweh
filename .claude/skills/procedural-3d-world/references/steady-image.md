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
float ign(vec2 px, float frame) {
  px += 5.588238 * mod(frame, 64.0);
  return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
}
```

If you remove the filter, expect to need several times as many samples in each march.

## 2. Jitter

Each frame the whole picture is shifted by a fraction of a pixel, cycling through eight
positions. Averaged over time, each pixel has been sampled at eight places within it,
which is what smooths edges.

**Verbatim.**

```js
const halton = (i, b) => {
  let f = 1, r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
};
```

```js
const k = (this.frameCount % 8) + 1;
const jitter = [((halton(k, 2) - 0.5) * 2) / this.width, ((halton(k, 3) - 0.5) * 2) / this.height];
const rot = M.viewRotation(cam.right, cam.up, cam.forward);
// Underwater sight is short, and a steep wall can cross the eye plane just
// centimetres away. Let hardware clip those triangles in perspective.
const proj = M.perspective(cam.fov, aspect, view.submerged ? 0.025 : NEAR, view.submerged ? 2000 : FAR);
const steady = M.mul(proj, rot);
const jittered = new Float32Array(proj);
jittered[8] = -jitter[0];
jittered[9] = -jitter[1];
this.steadyViewProj = steady;
```

The shift is put in the projection matrix, so every rasterised surface gets it for free.
Full-screen passes that build view rays subtract the same `uJitter` so that their rays
land on the same sub-pixel position. Two matrices are kept: the jittered one for drawing,
and a steady one for culling and for next frame's reprojection.

## 3. The filter

**Verbatim.** A script template string holding the shader.

```js
export const TAA_FS = `
${COMMON}
uniform sampler2D uCurrent;
uniform sampler2D uDist;
uniform sampler2D uHistory;
uniform vec3 uCamRight, uCamUp, uCamFwd;
uniform vec2 uTan, uJitter;
uniform vec3 uCamDelta;        // camera motion since the last frame
uniform mat4 uPrevViewProj;
uniform float uReset;
in vec2 vUv;
out vec4 oColor;

vec3 toYCoCg(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 fromYCoCg(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
vec3 squash(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 unsquash(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }

// Sharp history lookup (Catmull-Rom with five taps).
vec3 history(vec2 uv) {
  vec2 size = vec2(textureSize(uHistory, 0));
  vec2 p = uv * size, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.0) / size, t3 = (c + 2.0) / size, t12 = (c + w2 / w12) / size;
  vec3 s = texture(uHistory, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y)
         + texture(uHistory, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y)
         + texture(uHistory, vec2(t12.x, t12.y)).rgb * (w12.x * w12.y)
         + texture(uHistory, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y)
         + texture(uHistory, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);
  float w = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(s / w, 0.0);
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec2 texel = 1.0 / vec2(textureSize(uCurrent, 0));
  vec3 cur = toYCoCg(squash(texelFetch(uCurrent, px, 0).rgb));
  vec3 m1 = vec3(0.0), m2 = vec3(0.0);
  float nearest = 1e9, signedNearest = 1e9;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 q = clamp(px + ivec2(i, j), ivec2(0), textureSize(uCurrent, 0) - 1);
      vec3 s = toYCoCg(squash(texelFetch(uCurrent, q, 0).rgb));
      m1 += s; m2 += s * s;
      float d = texelFetch(uDist, q, 0).r;
      if (abs(d) < nearest) { nearest = abs(d); signedNearest = d; }
    }
  }
  vec2 ndc = vUv * 2.0 - 1.0 - uJitter;
  vec3 rd = normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
  // A negative distance marks the traveller, who moves with the camera.
  vec3 rel = rd * nearest + (signedNearest < 0.0 ? vec3(0.0) : uCamDelta);
  vec4 clip = uPrevViewProj * vec4(rel, 1.0);
  vec2 prevUv = vUv + (clip.xy / clip.w * 0.5 + 0.5) - (vUv - uJitter * 0.5);
  if (uReset > 0.5 || clip.w <= 0.0 || any(lessThan(prevUv, texel)) || any(greaterThan(prevUv, 1.0 - texel))) {
    oColor = vec4(unsquash(fromYCoCg(cur)), 1.0);
    return;
  }
  vec3 mean = m1 / 9.0, dev = sqrt(max(m2 / 9.0 - mean * mean, 0.0));
  float motion = length((prevUv - vUv) / texel);
  float width = mix(1.5, 0.9, clamp(motion / 20.0, 0.0, 1.0));
  vec3 hist = toYCoCg(squash(history(prevUv)));
  vec3 d = hist - mean;
  vec3 extent = dev * width + 0.002;
  vec3 over = abs(d) / extent;
  float k = max(over.x, max(over.y, over.z));
  if (k > 1.0) hist = mean + d / k;
  float blend = mix(0.075, 0.22, clamp(motion / 40.0, 0.0, 1.0));
  if (signedNearest < 0.0) blend = 0.3;
  oColor = vec4(unsquash(fromYCoCg(mix(hist, cur, blend))), 1.0);
}`;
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
vec3 tap(vec2 uv) {
  vec3 c = texture(uSource, uv).rgb;
  if (uFirst > 0.5) c = min(c, vec3(260.0)) / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.06);
  return c;
}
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
// Where the key light sits on screen, for shafts.
const d = view.sky.sun;
const z = d[0] * cam.forward[0] + d[1] * cam.forward[1] + d[2] * cam.forward[2];
const x = d[0] * cam.right[0] + d[1] * cam.right[1] + d[2] * cam.right[2];
const y = d[0] * cam.up[0] + d[1] * cam.up[1] + d[2] * cam.up[2];
const sunUv = z > 0.05 ? [x / z / frame.uTan[0] / 2 + 0.5, y / z / frame.uTan[1] / 2 + 0.5] : [0.5, 0.5];
const off = Math.hypot(sunUv[0] - 0.5, sunUv[1] - 0.5);
const shaft = z > 0.05 ? clamp((1.35 - off) / 0.7) * clamp((d[1] + 0.03) / 0.08) * (0.10 + view.sky.low * 0.16) : 0;
```

**Verbatim.** Keep only sky near the sun, at quarter resolution, then smear it away from
the sun twice.

```js
export const SHAFT_MASK_FS = `
uniform sampler2D uColor;
uniform sampler2D uDist;
uniform vec2 uSunUv;
uniform float uAspect;
in vec2 vUv;
out vec4 oColor;
void main() {
  float sky = step(60000.0, abs(texture(uDist, vUv).r));
  vec2 d = (vUv - uSunUv) * vec2(uAspect, 1.0);
  float near = exp(-dot(d, d) * 5.2);
  vec3 c = min(texture(uColor, vUv).rgb, vec3(34.0));
  oColor = vec4(c * sky * near, 1.0);
}`;

export const SHAFT_BLUR_FS = `
uniform sampler2D uSource;
uniform vec2 uSunUv;
uniform float uSpread;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 step_ = (uSunUv - vUv) * uSpread / 18.0;
  vec3 s = vec3(0.0);
  vec2 uv = vUv;
  float w = 1.0, total = 0.0;
  for (int i = 0; i < 18; i++) {
    s += texture(uSource, uv).rgb * w;
    total += w;
    w *= 0.93;
    uv += step_;
  }
  oColor = vec4(s / total, 1.0);
}`;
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
// Exposure depends only on the coarsest bloom texture and the frame lighting.
// Evaluate it at the three screen-triangle vertices and share it with every pixel.
export const FINAL_VS = `
uniform sampler2D uGlance;
uniform float uExposure, uNight;
out vec2 vUv;
flat out float vAdapt;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  float seen = 0.0;
  for (int j = 0; j < 3; j++) for (int i = 0; i < 5; i++) {
    vec3 s = textureLod(uGlance, (vec2(float(i), float(j)) + 0.5) / vec2(5.0, 3.0), 0.0).rgb;
    seen += log(dot(s, vec3(0.2126, 0.7152, 0.0722)) + 0.002);
  }
  vAdapt = clamp(pow(0.2 / max(exp(seen / 15.0) * uExposure, 0.001), 0.42), 0.78, mix(1.9, 1.15, uNight));
}`;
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
vec3 contrast(vec3 x) {
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
// AgX display transform, with a warmer and fuller look.
vec3 display(vec3 c) {
  const mat3 inset = mat3(0.842479, 0.0423282, 0.0423757, 0.0784336, 0.878469, 0.0784336, 0.0792237, 0.0791661, 0.879143);
  const mat3 outset = mat3(1.19688, -0.052897, -0.052972, -0.098021, 1.15190, -0.098043, -0.099030, -0.098961, 1.15107);
  c = inset * max(c, 0.0);
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / (4.026069 + 12.47393), 0.0, 1.0);
  c = contrast(c);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = pow(max(c, 0.0), vec3(1.22));
  float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l2 + (c - l2) * 1.30;
  return clamp(outset * c, 0.0, 1.0);
}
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
// A gentle sharpen to win back what the steadying filter softens.
vec2 t = 1.0 / vec2(textureSize(uColor, 0));
vec3 c = texture(uColor, uv).rgb;
vec3 around = (texture(uColor, uv + vec2(t.x, 0.0)).rgb + texture(uColor, uv - vec2(t.x, 0.0)).rgb
             + texture(uColor, uv + vec2(0.0, t.y)).rgb + texture(uColor, uv - vec2(0.0, t.y)).rgb) * 0.25;
col = max(c + clamp(c - around, -c * 0.22, c * 0.22) * 0.65, 0.0);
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
