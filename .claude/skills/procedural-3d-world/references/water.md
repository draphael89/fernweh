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
vec3 viewRay(vec2 uv) {
  vec2 ndc = uv * 2.0 - 1.0 - uJitter;
  return normalize(uCamFwd + uCamRight * ndc.x * uTan.x + uCamUp * ndc.y * uTan.y);
}
```

```glsl
void main() {
  vec3 rd = viewRay(vUv);
  float tSigned = texture(uDist, vUv).r;     // negative marks the traveller
  float tScene = abs(tSigned);
  float jitter = ign(gl_FragCoord.xy, uFrame);
  float tw = rd.y < -0.0002 ? -uCamPos.y / rd.y : 1e9;
  tw = crossingHit(uCamPos,rd,tw);
  vec3 col;
  float dist;
  if (tw < tScene && tw < 140000.0) {
    col = water(rd, tw, tScene, jitter);
    dist = tw;
  } else if (tScene < 150000.0) {
    col = texture(uColor, vUv).rgb;
    dist = tScene;
  } else {
    // Sky, including the thin band under the horizon where the sea runs out of draw distance.
    vec3 d = rd.y < 0.0 && tw < 1e8 ? normalize(vec3(rd.x, 0.002, rd.z)) : rd;
    col = skyColor(d, true);
    col = valleyMist(col, rd, 60000.0);
    col += rainbow(rd);
    oColor = vec4(col, 1.0);
    oDist = 200000.0;
    return;
  }
  col = aerial(col, rd, dist, jitter);
  col = valleyMist(col, rd, dist);
  col += rainbow(rd) * smoothstep(250.0, 1800.0, dist);
  // Melt the far edge of the world into the horizon sky.
  float far = smoothstep(46000.0, 72000.0, dist);
  if (far > 0.0) col = mix(col, skyColor(normalize(vec3(rd.x, 0.004, rd.z)), false), far);
  oColor = vec4(col, 1.0);
  oDist = dist == tScene && tSigned < 0.0 ? tSigned : dist;
}`;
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
vec3 waveNormal(vec2 p, float footprint, float rough0, out float roughness) {
  vec2 grad = vec2(0.0);
  float lost = 0.0;
  float wl = 61.0;
  vec2 dir = vec2(0.86, 0.5);
  for (int i = 0; i < 7; i++) {
    float slope = (i == 0 ? 0.022 : i < 3 ? 0.031 : 0.027) * rough0;
    float keep = smoothstep(footprint * 1.3, footprint * 4.5, wl);
    if (keep > 0.0) {
      vec2 side = vec2(-dir.y, dir.x);
      vec2 q = vec2(dot(p, dir), dot(p, side) * 0.52) / wl;
      q.x -= uTime * 1.25 / sqrt(wl) ;
      vec3 n = noised(q + float(i) * 7.31);
      grad += (dir * n.y + side * n.z * 0.52) * slope * keep;
    }
    lost += (1.0 - keep) * slope * slope * 2.4;
    dir = mat2(0.54, 0.84, -0.84, 0.54) * dir;
    wl *= 0.47;
  }
  roughness = clamp(0.035 + sqrt(lost) * 0.9 + 0.02 * rough0, 0.035, 0.45);
  return normalize(vec3(-grad.x, 1.0, -grad.y));
}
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
vec3 p = uCamPos + rd * tw;
p.y = 0.0;
vec4 land = terrainAt(p.xz, finestLod(p.xz));
Biome b = biomeAt(land.zw);
float bedDepth = max(-land.x, 0.0);
float footprint = tw * uPixelAngle / max(sqrt(abs(rd.y)), 0.12);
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
// What the land looks like mirrored in the water.
vec4 reflectedLand(vec3 p, vec3 r, float footprint, float jitter) {
  if (r.y > 0.55) return vec4(0.0);
  float t = 5.0 + jitter * 8.0;
  float prev = 0.0;
  for (int i = 0; i < 22; i++) {
    vec3 q = p + r * t;
    if (q.y > 2700.0 || t > 26000.0) break;
    float lod = clamp(log2(max(t * 0.012, 2.0) / 2.0), 0.0, 6.0);
    vec4 s = terrainAt(q.xz, max(lod, finestLod(q.xz)));
    float canopy = 6.0 * smoothstep(3.0, 14.0, s.x) * (1.0 - smoothstep(700.0, 1000.0, s.x));
    if (q.y < s.x + canopy) {
      float lo = prev, hi = t;
      for (int j = 0; j < 4; j++) {
        float mid = 0.5 * (lo + hi);
        vec3 m = p + r * mid;
        if (m.y < terrainAt(m.xz, lod).x + canopy) hi = mid; else lo = mid;
      }
      vec3 h = p + r * hi;
      vec4 hs = terrainAt(h.xz, max(lod, 1.0));
      vec3 n = terrainNormal(h.xz, max(lod, 2.0));
      Biome b = biomeAt(hs.zw);
      vec3 rock = mix(vec3(0.12, 0.11, 0.10), vec3(0.34, 0.13, 0.065), b.desert);
      vec3 green = mix(vec3(0.045, 0.085, 0.025), vec3(0.22, 0.13, 0.035), b.steppe);
      vec3 albedo = mix(rock, green, smoothstep(0.68, 0.86, n.y));
      float snow = smoothstep(0.0, 120.0, hs.x - mix(-90.0, 1510.0, smoothstep(0.21, 0.62, hs.z)));
      albedo = mix(albedo, vec3(0.75, 0.8, 0.88), snow * smoothstep(0.55, 0.8, n.y));
      vec2 sh = shadeAt(h.xz);
      vec3 col = litSurface(albedo, n, hs.x, horizonLight(h.y, hs.x, sh.r) * cloudShadow(h), sh.g);
      float haze = 1.0 - exp(-hi / 17000.0);
      col = mix(col, skyRadiance(normalize(vec3(r.x, 0.03, r.z))) * uSunE, haze);
      return vec4(col, 1.0);
    }
    prev = t;
    t += max(9.0, t * 0.29);
  }
  return vec4(0.0);
}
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
// Looking down through the water to the bed.
float path = clamp(tScene - tw, 0.0, 900.0);
vec2 off = n.xz * 0.035 * clamp(path / 7.0, 0.0, 1.0) / (1.0 + tw * 0.003);
float behind = abs(textureLod(uDist, vUv + off, 0.0).r);
vec3 bed = behind > tw ? textureLod(uColor, vUv + off, 0.0).rgb : textureLod(uColor, vUv, 0.0).rgb;
```

The offset is checked against the distance target: if the offset sample turns out to be
something in front of the water (a rock breaking the surface), the unbent sample is used.
Otherwise foreground objects smear into the water around them.

**Verbatim.** Absorb by the length of water looked through, per colour channel.

```glsl
float thick = max(min(path, bedDepth * 2.6 + 0.4), 0.0);
vec3 clear = exp(-thick * mix(vec3(0.27, 0.078, 0.055), vec3(0.21, 0.038, 0.034), max(b.lagoon, b.karst * 0.6)));
vec3 deep = vec3(0.004, 0.026, 0.044);
deep = mix(deep, vec3(0.004, 0.072, 0.074), b.lagoon);
deep = mix(deep, vec3(0.006, 0.050, 0.040), b.karst);
deep = mix(deep, vec3(0.006, 0.024, 0.048), b.frost);
vec3 shallow = deep + vec3(0.003, 0.078, 0.072) * exp(-bedDepth / 9.5);
```

```glsl
vec3 lightIn = sunLight(0.0) * max(uSunDir.y, 0.0) * shadow + skyLight(vec3(0.0, 1.0, 0.0)) + uMoonLight * 0.4;
vec3 body = bed * clear + shallow * lightIn * (1.0 - clear) * 0.95;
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
float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0) * (1.0 - roughness * 0.8);
F *= (1.0 - paw * 0.3) * (1.0 - ford * 0.28);
vec3 col = mix(body, refl, F);
```

**Verbatim.** The sun's road: a microfacet highlight whose width is the roughness from
section 2.

```glsl
// The glitter path.
vec3 key = uSunDir.y > -0.02 ? uSunDir : uMoonDir;
vec3 keyLight = uSunDir.y > -0.02 ? sunLight(0.0) : uMoonLight * 2.2;
vec3 hv = normalize(key - rd);
float ndh = max(dot(n, hv), 0.0);
float a2 = max(roughness * roughness * roughness, 0.00018);
float dd = ndh * ndh * (a2 - 1.0) + 1.0;
float D = a2 / (PI * dd * dd);
float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(hv, -rd), 0.0), 5.0);
col += keyLight * min(D * Fh / (4.0 * max(ndv, 0.12)), 38.0) * shadow * (1.0 - mirrored.a);
```

Because roughness rises with distance, the glitter path widens toward the horizon with no
further work. The highlight is clamped (`min(…, 38.0)`) so a single pixel cannot blow out
the bloom, and it is multiplied by `1 - mirrored.a` so the sun does not glitter through a
reflected mountain.

**Verbatim.** Surf: bands that move with bed depth, broken by noise.

```glsl
// Surf along the shores, and ice in the north.
float edge = 1.0 - smoothstep(0.0, 5.5, bedDepth);
float foam = 0.0;
if (edge > 0.0 && tw < 9000.0) {
  float wob = gnoise(p.xz / 23.0) * 1.1 + gnoise(p.xz / 6.0 + uTime * 0.14) * 0.4;
  float bands = smoothstep(0.62, 0.98, sin(bedDepth * 2.35 + uTime * 1.15 + wob * 2.4));
  float lace = smoothstep(-0.25, 0.35, gnoise(p.xz / 3.1 + vec2(uTime * 0.2, 0.0)) + gnoise(p.xz / 11.0) * 0.5);
  foam = edge * (bands * 0.75 + (1.0 - smoothstep(0.0, 0.9, bedDepth + wob * 0.4))) * mix(0.65, lace, 1.0 - smoothstep(1500.0, 4000.0, tw));
}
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
