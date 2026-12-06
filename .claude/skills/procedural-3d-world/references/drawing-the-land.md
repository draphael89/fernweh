# Drawing the land

How the cached heights become a mesh from your feet to the horizon, how depth survives
that range, and how the ground gets its material.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. One patch, drawn many times
2. Choosing patches
3. The vertex shader: height and morphing
4. Depth over 260 km
5. The opaque targets
6. Material: which level to read
7. Material: detail in distance bands
8. Material: close-up pictures baked at start
9. Lighting the ground
10. Traps

## 1. One patch, drawn many times

The whole terrain is one small grid mesh, 32 by 32 cells, drawn once per quadtree leaf by
instancing. Each instance is four floats: origin x, origin z, size, level. The vertex
shader places the grid and reads the height from the cache. There are no terrain vertex
buffers to stream.

**Verbatim.**

```js
const GRID = 32;
const LEAF = 64;
const TOP = 8;
const REACH = 4.5;
const MAX_NODES = 2048;
```

A leaf at level 0 is 64 m across, so its cells are 2 m, the same as the finest cache
texel. Each level up doubles both.

## 2. Choosing patches

A quadtree walk each frame from roots 16 km across. A node splits when the camera is
within `REACH` times its child's size; otherwise it is drawn as a leaf.

**Verbatim.**

```js
select(cam, planes) {
  this.count = 0;
  const size = LEAF * 2 ** TOP;
  const cx = Math.floor(cam[0] / size), cz = Math.floor(cam[2] / size);
  // Filled from the front and cut to length after: emptied first, an array gives its room back.
  this.used = 0;
  for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) this.visit((cx + i) * size, (cz + j) * size, TOP, cam, planes);
  this.found.length = this.used;
  // Nearest first, so the depth test can spare the hidden ground behind.
  this.found.sort(nearer);
  this.count = Math.min(this.found.length, MAX_NODES);
  for (let k = 0; k < this.count; k++) {
    const n = this.found[k];
    this.nodes[k * 4] = n[0];
    this.nodes[k * 4 + 1] = n[1];
    this.nodes[k * 4 + 2] = n[2];
    this.nodes[k * 4 + 3] = n[3];
  }
  this.mesh.update(1, this.nodes.subarray(0, this.count * 4));
}

visit(x, z, level, cam, planes) {
  const size = LEAF * 2 ** level;
  const dx = Math.max(x - cam[0], 0, cam[0] - x - size);
  const dz = Math.max(z - cam[2], 0, cam[2] - z - size);
  const d = Math.hypot(dx, dz);
  if (d > 72000) return;
  if (!boxVisible(planes, x - cam[0], -320 - cam[1], z - cam[2], x + size - cam[0], 2900 - cam[1], z + size - cam[2])) return;
  // Round the carved trench the ground is meshed down to half a metre.
  const finer = level > 0 || (level > -2 && this.carved && nearCut(x, z, size));
  if (finer && d <= LEAF * REACH * 2 ** (level - 1)) {
    const h = size / 2;
    this.visit(x, z, level - 1, cam, planes);
    this.visit(x + h, z, level - 1, cam, planes);
    this.visit(x, z + h, level - 1, cam, planes);
    this.visit(x + h, z + h, level - 1, cam, planes);
  } else {
    const n = this.spare[this.used] ||= [0, 0, 0, 0, 0];
    n[0] = x; n[1] = z; n[2] = size; n[3] = level; n[4] = d;
    this.found[this.used++] = n;
  }
}
```

- Distance is measured on the ground plane to the node's nearest edge, so the pattern is
  the same whatever the camera's height.
- Culling uses a box of fixed vertical extent (-320 m to 2900 m). That is cheaper than
  knowing each node's true height range and is right for this world; a taller world needs
  a taller box.
- Leaves are sorted nearest first so the depth test rejects hidden ground before its
  costly fragment shader runs.
- The record arrays are reused across frames. A walk that allocates per node makes
  garbage every frame.

The cap is 2048 leaves of 2048 triangles each. Fernweh reports the live count through its
debug handle as `nodes`; watch it when changing `REACH`.

## 3. The vertex shader: height and morphing

Where a fine leaf meets a coarse one, the fine leaf has vertices the coarse one lacks, and
unless they agree there is a crack. The fix is to slide every odd vertex of a patch onto
its even neighbour as the patch nears the distance where it will be replaced by its
parent. At the far edge of its range a patch has exactly the shape of the next level, so
the join is exact.

**Verbatim.** A script template string; the `${…}` lines splice in shared GLSL.

```js
export const TERRAIN_VS = `
${COMMON}
${CUT_GLSL}
${BIOME_GLSL}
${WORLD_GLSL}
${PROJECT_GLSL}
${GUST_GLSL}
uniform vec3 uCamPos;
uniform float uRange0;
layout(location = 0) in vec2 aGrid;
layout(location = 1) in vec4 aNode;   // origin x, origin z, size, level
out vec3 vWorld;
out float vLee;                       // how far this ground is sheltered from the wind
void main() {
  float cell = aNode.z / 32.0;
  vec2 wp = aNode.xy + aGrid * cell;
  float range = uRange0 * exp2(aNode.w);
  float morph = clamp((distance(wp, uCamPos.xz) - range * 0.87) / (range * 0.12), 0.0, 1.0);
  wp -= mod(aGrid, 2.0) * cell * morph;
  float h = terrainAt(wp, max(aNode.w + morph, finestLod(wp))).x;
  h -= cutDrop(wp) * (1.0 - smoothstep(200.0, 300.0, distance(wp, uCamPos.xz)));
  vWorld = vec3(wp.x, h, wp.y);
  // Only where the gusts are still drawn on the grass: it costs three more looks at the land.
  vLee = aNode.w < 3.5 && h > -1.0 && distance(vWorld, uCamPos) < 2400.0 ? shelterAt(vec3(wp.x, h + 0.4, wp.y)) : 0.0;
  gl_Position = project(vWorld - uCamPos);
}`;
```

Read it line by line:

- `range` is the distance at which this level hands over to the next:
  `uRange0 * 2^level`, with `uRange0 = LEAF * REACH`, matching the split rule above.
- `morph` rises from 0 to 1 over the last 12 percent of that range.
- `mod(aGrid, 2.0) * cell * morph` moves odd grid vertices by one cell toward the even
  vertex before them. Even vertices do not move.
- The height is read at level `aNode.w + morph`. The fractional level makes `terrainAt`
  blend toward the coarser cache level by the same amount (see land-cache.md), so the
  height morphs together with the position.
- `max(…, finestLod(wp))` handles a patch that reaches outside the fine cache windows.

The patch has no skirts and needs none.

## 4. Depth over 260 km

Two separate problems, two fixes.

**Precision of position.** Subtract the camera position on the CPU side of the maths: the
view-projection matrix has no translation, and every vertex shader passes `world - uCamPos`.
Large world coordinates never meet the projection.

**Precision of depth.** With a 0.6 m near plane and a 260 km far plane, ordinary depth puts
nearly all its resolution in the first few metres. Writing a logarithm of the distance
instead spreads it evenly in ratio.

**Verbatim.**

```glsl
export const PROJECT_GLSL = `
uniform mat4 uViewProj;       // camera at the origin
uniform float uLogDepth;
uniform float uOrtho;         // 1 while drawing a shadow map: the light's flat, straight view
vec4 project(vec3 rel) {
  vec4 c = uViewProj * vec4(rel, 1.0);
  // In a shadow map, casters far up toward the sun are pressed onto the near face, not clipped.
  if (uOrtho > 0.5) { c.z = max(c.z, -0.9999 * c.w); return c; }
  if (uLogDepth > 0.0) c.z = (log2(max(1e-6, 1.0 + c.w)) * uLogDepth - 1.0) * c.w;
  return c;
}
`;
```

```js
uPixelAngle: (2 * tan) / this.height,
uViewProj: M.mul(jittered, rot),
uLogDepth: view.submerged ? 0 : 2 / Math.log2(FAR + 1),
```

`c.w` is the view-space distance along the camera's forward axis. The expression maps
`log2(1 + w)` from `[0, log2(FAR + 1)]` to clip `[-1, 1]` and multiplies by `w` so the
perspective divide gives it back. Every shader that writes depth must call the same
`project()`, or surfaces drawn by different shaders will not sort against each other.

Two costs to know about. Depth is no longer linear across a triangle, so a very large
triangle close to the camera can sort wrongly against small ones; keep near geometry
finely divided, as the terrain is. And the hardware near plane still clips: under water,
where walls come within centimetres of the eye, Fernweh switches this off and uses a
plain projection with a short far plane.

The `uOrtho` branch is for shadow maps: casters beyond the near face toward the sun are
pressed onto it and still cast.

## 5. The opaque targets

The opaque pass writes two colour targets and depth:

**Verbatim.**

```js
// The opaque world: colour, distance and depth.
const color = texture(gl, { w, h, format: 'rgba16f' });
const dist = texture(gl, { w, h, format: 'r32f', filter: 'nearest' });
this.opaque = { tex: color, dist, target: target(gl, [color, dist], { depth: true }) };
```

HDR colour in 16-bit float, and **distance from the eye in metres** in a 32-bit float
channel, cleared to 200 000 for sky. Every later pass reads that distance: the composite
to decide water or land and to fog by, the cloud pass to stop its march, the temporal
filter to reproject, the shaft mask to find sky. Fragment shaders write it as
`oDist = length(world - uCamPos)`.

Distance is used and not depth because it is the same quantity whatever projection drew
the surface, it is what the ray-based passes need, and its sign is spare. Fernweh writes a
negative distance for the player's body so later passes can tell it apart.

## 6. Material: which level to read

The fragment shader reads the cache again for its own height data and normal, at a level
chosen by how big the pixel is on the ground.

**Verbatim.**

```glsl
vec2 p = vWorld.xz;
float lod = clamp(log2(max(dist * uPixelAngle * 1.5, 2.0) / 2.0), 0.0, 6.0);
lod = max(lod, finestLod(p));
vec4 t = terrainAt(p, lod);
vec3 n = terrainNormal(p, lod);
```

`uPixelAngle` is the angle one pixel subtends (`2 * tan(fov / 2) / height`), so
`dist * uPixelAngle` is the pixel's footprint in metres. The level is the one whose texel
is about that size. Normals therefore come from terrain features no smaller than a pixel,
and distant slopes do not sparkle. The normal is taken per pixel from the cache and not
interpolated from vertices, which is why far ground shows relief the coarse mesh lacks.

## 7. Material: detail in distance bands

The material is fully procedural: rock strata, turf, soil on gentle slopes, scree, sand,
wet sand, a seabed under the shallows, snow above a climate-dependent line, and painted
forest. Each ingredient is switched by slope, height, climate and noise.

The pattern that keeps this fast and steady is the same throughout. Every layer of detail
has a factor that fades to zero at the distance where the detail would be smaller than a
pixel, and the shader skips the lookups when the factor is zero.

**Verbatim.**

```glsl
float n1 = gnoise(p / 290.0), n2 = gnoise(p / 53.0 + 3.0);
float near = 1.0 - smoothstep(260.0, 1300.0, dist);
float close = 1.0 - smoothstep(40.0, 240.0, dist);
vec3 d8 = near > 0.0 ? noised(p / 8.5) : vec3(0.0);
vec3 d2 = close > 0.0 ? noised(p / 1.9 + 11.0) : vec3(0.0);
float mid = 1.0 - smoothstep(900.0, 3200.0, dist);
float n3 = mid > 0.0 ? gnoise(p / 17.0 + 21.0) * mid : 0.0;
float grit = mid > 0.0 ? gnoise(p / 4.3 + 17.0) * (1.0 - smoothstep(500.0, 1500.0, dist)) : 0.0;
float slant = steep + n2 * 0.065 + n3 * 0.06 + grit * 0.055 + d8.x * 0.05 * near + smoothstep(700.0, 1700.0, h) * 0.09;
```

`near`, `close` and `mid` are three of about a dozen such factors (the source calls most
of them `somethingKeep`). When adding a layer, give it one. Work out the smallest feature
it draws, and fade it out before that feature reaches the pixel footprint.

A second pattern: one quantity drives several decisions. `slant` is the slope with a few
noises added. Both the test for exposed rock and the soil cover key off it, so the edge
between turf and rock wanders naturally and the two never disagree about where it is.

## 8. Material: close-up pictures baked at start

Within a few tens of metres, procedural noise evaluated per pixel is too costly for the
fine structure of rock and turf. So three small tiling pictures are rendered once at
start by a shader: broken rock, leaf-strewn earth and the grain of a sward. Each texel
holds the slope of a height field, the height, and a tint. They have mipmaps and a little
anisotropic filtering.

**Verbatim.**

```js
// The close-up pictures of rock, earth and sward, baked once.
function bakeDetail(gl, seed) {
  const bake = program(gl, 'detail-bake', null, DETAIL_BAKE_FS);
  const tex = texture(gl, { w: DETAIL, h: DETAIL, d: 3, array: true, wrap: 'repeat', mips: true });
  for (let layer = 0; layer < 3; layer++) {
    const t = target(gl, [[tex, layer]]);
    bindTarget(gl, t);
    bake.use({ uSeed: seed >>> 0, uLayer: layer, uSize: DETAIL });
    fullscreen(gl);
    destroyTarget(gl, t);
  }
  generateMips(gl, tex);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) {
    gl.bindTexture(tex.target, tex.tex);
    gl.texParameterf(tex.target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
  return tex;
}
```

On cliffs they are applied from three axes and blended by the normal, so they do not
stretch. They are still made from the seed and ship as code, not as image files.

## 9. Lighting the ground

**Verbatim.**

```glsl
vec2 sh = shadeAt(p);
float cloud = cloudShadow(vWorld);
float open_ = horizonLight(h, h, sh.r) * cloud;
// Where the ground leans away from the sun a single tree would stripe a whole hillside; those
// slopes get little direct light anyway. Level ground keeps its long evening shadows.
vec3 key = uSunDir.y > -0.04 ? uSunDir : uMoonDir;
float square = dot(face, key);
float heeding = smoothstep(0.015, 0.09, square) * smoothstep(0.2, 0.72, square / max(key.y, 0.06));
float mapped = open_ * heeding > 0.01 ? keyShadow(vWorld, vec3(0.0), 0.0, ign(gl_FragCoord.xy, uFrame) * TAU) : 1.0;
float shadow = open_ * mix(1.0, mapped, heeding);
float ao = sh.g * (1.0 - 0.34 * clamp(-ridge * 1.4, 0.0, 1.0)) * (1.0 - 0.25 * canopyAmount);
```

Three shadow sources multiply: the baked mountain shadow (`horizonLight` of `shadeAt`),
the cloud shadow, and the object shadow maps (`keyShadow`). The map lookup is skipped
where the first two already leave the ground dark, and faded out on slopes leaning away
from the light, where one tree would otherwise stripe a hillside. Sky visibility from the
bake becomes the ambient occlusion. Then `litSurface(albedo, n, h, shadow, ao)` does what
it does for every other surface (see light-and-air.md).

A few inexpensive additions after that carry much of the look: warm light bounced from
sunlit ground into shade, a gold rim on grass seen against a low sun, and a faint warm
edge on ridge crests that separates one distant range from the next.

## 10. Traps

- **Morph range and split rule out of step.** `uRange0` must equal the split distance of
  level 0. Change `REACH` in one place only.
- **Cracks at window edges of the cache.** The mesh is fine; the cache levels disagree.
  Check band-limiting and the edge blend in `terrainAt`.
- **A custom vertex shader that forgets `project()`.** Its surfaces will z-fight with
  everything else at distance.
- **Reading the finest level in the fragment shader "for quality".** It aliases. Use the
  footprint.
- **Culling box too short.** Peaks or deep seabed vanish at the screen edge when you look
  along them.
- **More than `MAX_NODES` leaves.** The list is cut after sorting, so the farthest go
  missing. Raise the cap or lower `REACH`.
