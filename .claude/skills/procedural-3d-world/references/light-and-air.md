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
#define RG 6360.0
#define RT 6460.0
const vec3 BETA_R = vec3(5.802e-3, 13.558e-3, 33.1e-3);
const float BETA_MS = 3.996e-3;
const float BETA_MA = 4.40e-3;
const vec3 BETA_O = vec3(0.650e-3, 1.881e-3, 0.085e-3);
uniform float uMie;           // haze multiplier

void medium(float r, out vec3 scatR, out float scatM, out vec3 ext) {
  float alt = max(r - RG, 0.0);
  float dr = exp(-alt / 8.0);
  float dm = exp(-alt / 1.2) * uMie;
  float oz = max(0.0, 1.0 - abs(alt - 25.0) / 15.0);
  scatR = BETA_R * dr;
  scatM = BETA_MS * dm;
  ext = scatR + scatM + BETA_MA * dm + BETA_O * oz;
}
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
update(frame) {
  const { gl, programs } = this;
  const draw = (slot, prog, uniforms) => {
    bindTarget(gl, slot.target);
    prog.use(uniforms);
    fullscreen(gl);
  };
  // Rebuild the base tables only when the haze changes noticeably.
  if (this.mie === null || Math.abs(this.mie - frame.uMie) > 0.04) {
    this.mie = frame.uMie;
    draw(this.trans, programs.trans, { uMie: frame.uMie });
    draw(this.multi, programs.multi, { uMie: frame.uMie, uTransmittance: this.trans.tex });
  }
  const base = { uMie: this.mie, uTransmittance: this.trans.tex, uMultiScatter: this.multi.tex, uSunDir: frame.uSunDir, uCamPos: frame.uCamPos };
  draw(this.view, programs.view, base);
  draw(this.ambient, programs.ambient, { ...base, uSkyView: this.view.tex });
}
```

The sky-view table is a 40-step march per texel through the medium, using the first two
tables for the sun's colour at each step and for the multiply scattered light. It is
mapped so that rows crowd toward the horizon, where the sky changes fastest, and columns
crowd toward the sun.

**Verbatim.**

```glsl
float camRadius() { return RG + max(uCamPos.y, 2.0) * 0.001 + 0.12; }

vec3 transmittance(float r, float mu) { return textureLod(uTransmittance, transUv(r, mu), 0.0).rgb; }
vec3 lightTransmittance(float r, float mu) {
  float horizon = -sqrt(max(1.0 - (RG * RG) / (r * r), 0.0));
  return transmittance(r, mu) * smoothstep(horizon - 0.012, horizon + 0.022, mu);
}
vec3 multiScatter(float r, float muS) {
  vec2 uv = vec2(muS * 0.5 + 0.5, (r - RG) / (RT - RG));
  return textureLod(uMultiScatter, clamp(uv, 0.0, 1.0) * (31.0 / 32.0) + 0.5 / 32.0, 0.0).rgb;
}

vec2 skyViewUv(vec3 dir, float r) {
  float beta = acos(sqrt(max(r * r - RG * RG, 0.0)) / r);
  float horizonZenith = PI - beta;
  float zenith = acos(clamp(dir.y, -1.0, 1.0));
  float v;
  if (zenith < horizonZenith) v = 0.5 * (1.0 - sqrt(max(1.0 - zenith / horizonZenith, 0.0)));
  else v = 0.5 + 0.5 * sqrt(clamp((zenith - horizonZenith) / beta, 0.0, 1.0));
  vec2 a = normalize(dir.xz + vec2(1e-6, 0.0)), s = normalize(uSunDir.xz + vec2(1e-6, 0.0));
  float u = sqrt(clamp(0.5 - 0.5 * dot(a, s), 0.0, 1.0));
  return vec2(u, v) * (1.0 - 1.0 / vec2(192.0, 128.0)) + 0.5 / vec2(192.0, 128.0);
}
// Radiance of the sky for one unit of sunlight.
vec3 skyRadiance(vec3 dir) { return textureLod(uSkyView, skyViewUv(dir, camRadius()), 0.0).rgb; }
```

`uMie` is the one free dial: a multiplier on haze. Raising it at low sun is most of what
makes a golden hour.

## 2. Sun, sky and one lighting function

Every lit surface in the world calls these. There are no light colours set by hand per
hour: the sun's colour is the transmittance table read at the surface's height, and the
sky's is the ambient probe.

**Verbatim.** `uSunE` is the sun's strength (20 in Fernweh; exposure brings it back down).

```glsl
vec3 sunLight(float y) {
  return uSunE * lightTransmittance(RG + max(y, 0.0) * 0.001 + 0.12, uSunDir.y);
}
vec3 skyLight(vec3 n) {
  vec3 up = texelFetch(uAmbient, ivec2(0, 0), 0).rgb;
  vec3 toward = texelFetch(uAmbient, ivec2(1, 0), 0).rgb;
  vec3 away = texelFetch(uAmbient, ivec2(2, 0), 0).rgb;
  vec3 ground = texelFetch(uAmbient, ivec2(3, 0), 0).rgb;
  vec2 s = normalize(uSunDir.xz + vec2(1e-5, 0.0));
  vec3 side = mix(away, toward, dot(n.xz, s) * 0.5 + 0.5);
  vec3 irr = n.y > 0.0 ? mix(side, up, n.y) : mix(side, ground, -n.y);
  return irr * uSunE * 1.35 + uNightAmbient * (0.65 + 0.35 * n.y);
}
float cloudShadow(vec3 wp) {
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  float rise = uCloud.y + 480.0 - wp.y;
  if (rise < 0.0) return 1.0;
  float c = coverageAt(wp.xz + key.xz * rise / max(key.y, 0.14));
  return 1.0 - 0.72 * smoothstep(0.05, 0.62, c);
}
// shadow applies to whichever body is the key light; the shadow map follows it.
vec3 litSurface(vec3 albedo, vec3 n, float y, float shadow, float ao) {
  float day = step(-0.04, uSunDir.y);
  vec3 sun = sunLight(y) * max(dot(n, uSunDir), 0.0) * mix(1.0, shadow, day);
  vec3 moon = uMoonLight * max(dot(n, uMoonDir), 0.0) * mix(shadow, 1.0, day);
  return albedo * (sun + moon + skyLight(n) * ao) / PI;
}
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
const SHADE_FS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
uniform int uLevel;
uniform vec3 uKeyDir;
out vec2 oShade;
void main() {
  float texel = uClip[uLevel].w;
  vec2 p = uClip[uLevel].xy + gl_FragCoord.xy * texel;
  float h0 = texelFetch(uHeight, ivec3(ivec2(gl_FragCoord.xy), uLevel), 0).x;
  float len = max(length(uKeyDir.xz), 1e-4);
  vec2 dir = uKeyDir.xz / len;
  float rise = max(uKeyDir.y, 0.0) / len;
  float best = -4000.0;
  float t = texel * 1.5;
  for (int i = 0; i < 48; i++) {
    float lod = max(float(uLevel), log2(max(t * 0.045, 2.0) / 2.0));
    float h = max(terrainAt(p + dir * t, lod).x, 0.0);
    best = max(best, h - t * rise - max(h0, 0.0));
    t += max(texel * 1.25, t * 0.115);
    if (t > 24000.0 || max(h0, 0.0) + t * rise > 3000.0) break;
  }
  float occ = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982 + 0.39;
    vec2 d = vec2(cos(a), sin(a));
    float m = 0.0;
    for (int k = 0; k < 3; k++) {
      float r = k == 0 ? max(texel * 2.5, 22.0) : k == 1 ? max(texel * 7.0, 95.0) : max(texel * 18.0, 430.0);
      float h = terrainAt(p + d * r, float(uLevel + k)).x;
      m = max(m, (max(h, 0.0) - max(h0, 0.0)) / r);
    }
    occ += m / sqrt(1.0 + m * m);
  }
  oShade = vec2(best, clamp(1.0 - occ / 8.0 * 1.15, 0.12, 1.0));
}`;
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
// Is a point at height y lit past the mountains? ground is the land height beneath it.
float horizonLight(float y, float ground, float below) {
  return 1.0 - smoothstep(-1.0, 11.0, ground + below - y);
}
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
vec2 shadeAt(vec2 p) {
  for (int l = 0; l < 7; l++) {
    vec2 uv = (p - uClip[l].xy) * uClip[l].z;
    float m = clipEdge(uv);
    if (m < 0.48 || l == 6) {
      vec2 a = textureLod(uShade, vec3(uv, float(l)), 0.0).rg;
      float k = smoothstep(0.42, 0.478, m);
      if (k > 0.001 && l < 6) {
        vec2 uv2 = (p - uClip[l + 1].xy) * uClip[l + 1].z;
        a = mix(a, textureLod(uShade, vec3(uv2, float(l + 1)), 0.0).rg, k);
      }
      return a;
    }
  }
  return vec2(-100.0, 1.0);
}
```

**Refreshing it.** The bake depends on the sun's direction, and the sun moves. One level is
checked each frame and rebaked only if the direction has changed by more than a small
angle since that level was last done.

**Verbatim.**

```js
// Shadows: rebuilt where the land changed, and refreshed one level at a time as the light moves.
const dirty = [];
for (let l = LEVELS - 1; l >= 0; l--) if (!this.shadeDir[l]) dirty.push(l);
if (!dirty.length) {
  const l = this.shadeCursor++ % LEVELS;
  const d = this.shadeDir[l];
  if (d[0] * keyDir[0] + d[1] * keyDir[1] + d[2] * keyDir[2] < 0.99998) dirty.push(l);
}
for (const l of dirty) {
  bindTarget(gl, this.shadeTargets[l]);
  this.bake.use({ uSeed: this.seed, uHeight: this.height, uClip: this.clip, uLevel: l, uKeyDir: keyDir });
  fullscreen(gl);
  this.shadeDir[l] = [...keyDir];
}
```

A whole level is a 1024² pass with 48 + 24 height reads per texel, so this is rationed
with care. If the clock can jump (a time-lapse, a debug `setTime`), expect up to seven
frames before all levels agree, or force them all.

## 4. Shadow maps for things on the ground

Trees, rocks, creatures and the player cast by ordinary depth maps: three nested
orthographic views along the light, in one depth texture array.

**Verbatim.**

```js
export const SHADOW_SIZE = 2048;      // texels across each map, unless the maker asks for fewer
const REACH = [13, 48, 190];          // half-width of each map, metres
const AHEAD = [0.62, 0.62, 0.5];      // how far each is pushed along the view, in half-widths
const EVERY = [1, 2, 4];              // how often each is redrawn, in frames
const DEPTH = 420;                    // metres either side of the centre along the light
```

```js
place(k, view, light) {
  const cam = view.camera.pos, forward = view.camera.forward;
  const flat = V.norm([forward[0], 0, forward[2]]);
  const h = REACH[k];
  let centre = V.mad(cam, flat, h * AHEAD[k]);
  const right = V.norm(V.cross(Math.abs(light[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0], light));
  const up = V.cross(light, right);
  // Move only by whole texels, so shadow edges do not crawl.
  const texel = (2 * h) / this.size;
  const x = V.dot(centre, right), y = V.dot(centre, up);
  centre = V.mad(V.mad(centre, right, Math.round(x / texel) * texel - x), up, Math.round(y / texel) * texel - y);
  this.centres[k] = centre;
  this.keys[k] = { right, up, light };
}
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
// How much of the key light reaches a point past trees, bodies and stones. Safe in vertex shaders.
float sunShadow(vec3 wp) {
  if (uSunReach.w <= 0.001) return 1.0;
  vec3 rel = wp - uCamPos;
  float k = 0.0;
  vec3 q = (uSunMat0 * vec4(rel, 1.0)).xyz;
  if (max(abs(q.x), abs(q.y)) > 0.96) {
    k = 1.0;
    q = (uSunMat1 * vec4(rel, 1.0)).xyz;
    if (max(abs(q.x), abs(q.y)) > 0.96) {
      k = 2.0;
      q = (uSunMat2 * vec4(rel, 1.0)).xyz;
      if (max(abs(q.x), abs(q.y)) > 0.98) return 1.0;
    }
  }
  if (abs(q.z) > 1.0) return 1.0;
  float bias = (k < 0.5 ? 0.045 : k < 1.5 ? 0.13 : 0.5) / uSunReach.y;
  vec2 uv = q.xy * 0.5 + 0.5;
  float z = q.z * 0.5 + 0.5 - bias * 0.5;
  float step_ = 1.35 / uSunReach.z;
  float s = texture(uSunMap, vec4(uv + vec2(-0.94, -0.34) * step_, k, z))
          + texture(uSunMap, vec4(uv + vec2(0.34, -0.94) * step_, k, z))
          + texture(uSunMap, vec4(uv + vec2(0.94, 0.34) * step_, k, z))
          + texture(uSunMap, vec4(uv + vec2(-0.34, 0.94) * step_, k, z));
  s *= 0.25;
  if (k > 1.5) s = mix(s, 1.0, smoothstep(0.75, 0.98, max(abs(q.x), abs(q.y))));
  return mix(1.0, s, uSunReach.w);
}
```

Fragment shaders use a softer version that takes five taps on a spiral, rotated per pixel
and per frame by a dither value, and blends between maps where they meet. The temporal
filter averages the rotation into a smooth penumbra.

## 5. Cloud shadows

The ground does not march the cloud volume. It follows the light up to the cloud layer and
reads the 2D coverage map there, the same map the clouds are carved from.

**Verbatim.**

```glsl
float cloudShadow(vec3 wp) {
  vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
  float rise = uCloud.y + 480.0 - wp.y;
  if (rise < 0.0) return 1.0;
  float c = coverageAt(wp.xz + key.xz * rise / max(key.y, 0.14));
  return 1.0 - 0.72 * smoothstep(0.05, 0.62, c);
}
```

## 6. Aerial perspective and shafts

Distance turns things blue and pale because the air between scatters sunlight into the
view and absorbs what came from the surface. A full-screen pass does this for every pixel
from its stored distance.

**Verbatim.** Needs the medium, the lookups and `horizonLight`/`shadeAt` from above.

```glsl
// Light scattered into the view and light lost, over dist metres along rd.
vec3 aerial(vec3 surface, vec3 rd, float dist, float jitter) {
  float len = min(dist, 70000.0) * 0.001;
  float nu = dot(rd, uSunDir);
  float pr = phaseR(nu), pm = phaseM(nu, 0.76);
  float moonNu = dot(rd, uMoonDir);
  vec3 lum = vec3(0.0), moonLum = vec3(0.0), through = vec3(1.0);
  float prev = 0.0;
  const int N = 9;
  float day = step(-0.04, uSunDir.y);
  for (int i = 0; i < N; i++) {
    float k = float(i + 1) / float(N);
    float t1 = pow(k, 1.7) * len;
    float dt = t1 - prev;
    float t = prev + dt * jitter;
    prev = t1;
    vec3 wp = uCamPos + rd * t * 1000.0;
    float r = RG + max(wp.y, 0.0) * 0.001 + 0.12;
    vec3 sr, ext; float sm;
    medium(r, sr, sm, ext);
    sr *= uAirScale; sm *= uAirScale; ext *= uAirScale;
    // Mountains shade the air behind them, which draws shafts through the haze.
    float vis = 1.0;
    if (wp.y < 2600.0) {
      float ground = textureLod(uHeight, vec3((wp.xz - uClip[4].xy) * uClip[4].z, 4.0), 0.0).x;
      vis = horizonLight(wp.y, ground, shadeAt(wp.xz).r + 25.0);
      if (clipEdge((wp.xz - uClip[4].xy) * uClip[4].z) > 0.48) vis = 1.0;
    }
    float sunVis = mix(1.0, mix(0.16, 1.0, vis), day);
    vec3 s = lightTransmittance(r, uSunDir.y) * (sr * pr + sm * pm) * sunVis + multiScatter(r, uSunDir.y) * (sr + sm);
    vec3 step_ = exp(-ext * dt);
    vec3 inv = 1.0 / max(ext, vec3(1e-7));
    lum += through * (s - s * step_) * inv;
    vec3 ms = (sr * phaseR(moonNu) + sm * phaseM(moonNu, 0.7));
    moonLum += through * (ms - ms * step_) * inv;
    through *= step_;
  }
  return surface * through + lum * uSunE + moonLum * uMoonLight;
}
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
// Low mist lying in valleys and over water: exponential in height, integrated exactly.
vec3 valleyMist(vec3 col, vec3 rd, float dist) {
  if (uMist <= 0.0001) return col;
  const float H = 95.0;
  float d = min(dist, 60000.0);
  float y0 = max(uCamPos.y, 0.0), y1 = max(uCamPos.y + rd.y * d, 0.0);
  float a = exp(-y0 / H), b = exp(-y1 / H);
  float integral = abs(y1 - y0) < 0.5 ? a * d : (a - b) * H * d / (y1 - y0);
  // Sample the patchiness where the ray runs through the mist layer.
  float reach = rd.y < -0.01 ? clamp((80.0 - uCamPos.y) / rd.y, 0.0, d) : min(d, 2600.0);
  vec2 p = uCamPos.xz + rd.xz * (rd.y < -0.01 ? mix(reach, d, 0.45) : reach);
  float patchy = clamp(fbm(p / 1350.0 + uWind / 5200.0, 4) * 1.9 + 0.62, 0.0, 1.7);
  float T = exp(-uMist * integral * patchy);
  float nu = max(dot(rd, uSunDir), 0.0);
  vec3 fog = skyLight(vec3(0.0, 1.0, 0.0)) / PI * 1.05
           + sunLight(60.0) * (0.022 + 0.19 * pow(nu, 9.0) + 0.035 * pow(nu, 2.0));
  return mix(fog, col, T);
}
```

The fog's colour is the sky light plus a forward-scattering lobe toward the sun, both from
the same tables as everything else. A noise read where the ray passes through the layer
makes it patchy.

## 8. Time of day as art direction

Much of the look is decided by a few numbers that follow the sun.

**Verbatim.** The clock runs slowest when the sun is near the horizon and hurries through
the night.

```js
// Linger through the golden hours, hurry through the dead of night. A whole journey
// should fit between the late afternoon it wakes in and dusk.
let rate = 1 / 210;
rate *= lerp(0.42, 1, smoothstep(0.08, 0.34, Math.abs(el - 0.06)));
if (el < -0.2) rate *= 3.2;
if (hurry) rate = 1.25;
c.hours = (c.hours + dt * rate + 24) % 24;
```

**Verbatim.** What the sky state holds. `low` peaks when the sun is a few degrees up,
`dawn` around six in the morning, `L` holds the local biome weights.

```js
const mist = 0.000028 + dawn * 0.00062 + low * 0.00007 + night * 0.000055
  + L.karst * 0.0002 + L.frost * 0.00004 - L.desert * 0.000025;
```

```js
sunE: 20,
moonLight: [0.36 * moonUp, 0.54 * moonUp, 0.96 * moonUp],
nightAmbient: [0.10 * night + 0.05 * twilight, 0.17 * night + 0.05 * twilight, 0.34 * night + 0.09 * twilight],
mie: 1.15 + low * 1.35 + dawn * 0.5 + L.desert * 0.5,
mist: Math.max(mist, 0),
airScale: 2.35 + low * 0.35,
coverage,
aurora: night * clamp(0.42 + L.frost * 0.75),
exposure: curve([[-1, 2.4], [-0.2, 2.4], [-0.1, 3.9], [-0.03, 3.1], [0.03, 1.7], [0.13, 1.06], [0.3, 0.66], [1, 0.47]], el),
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
