# The land cache

The land function is too costly to run for every pixel of every frame, and gameplay code
on the CPU cannot run it at all. So it is evaluated once per texel into textures that stay
centred on the camera, and everything reads those.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled. The helpers `texture`,
`target`, `bindTarget`, `fullscreen` and `program(...).use(uniforms)` are a thin layer over
WebGL2: make a texture, make a framebuffer, bind it and set the viewport, draw one
screen-covering triangle, and bind a program with a bag of uniforms.

## Contents

1. Shape of the cache
2. Keeping it centred without hitches
3. Sliding a level
4. Reading it in a shader
5. Heights for gameplay
6. Exact answers at a few points
7. Traps

## 1. Shape of the cache

Nested square windows around the camera, all the same size in texels, each with twice the
texel spacing of the one inside it. They are layers of one float texture array.

**Verbatim.**

```js
@@ src/world/terrain-map.js 11-15
```

Seven levels of 1024² at 2 m to 128 m cover about 2 km across at the finest and 131 km at
the coarsest. A second array of the same shape holds the baked mountain shadow and sky
visibility (see light-and-air.md). Each level's placement goes to shaders as one `vec4`:
origin x, origin z, one over the extent, texel size.

Memory: 7 × 1024² × 4 floats is about 112 MB at 32 bits a channel, or half that at 16,
and the two-channel shade array adds half as much again. Fernweh uses 32-bit where the
device can filter it and 16-bit otherwise. If that is too
much, 512² levels with one more level cover the same ground at a quarter of the memory;
the finest window just becomes 1 km across.

## 2. Keeping it centred without hitches

Each level snaps its centre to a multiple of 64 of its own texels and is only recentred
when the camera has moved most of a snap away. When more than one level is stale, only one
is redone this frame, the finest first.

**Verbatim.**

```js
@@ src/world/terrain-map.js 219-262
```

Things to notice:

- `stale` is built coarsest to finest and `slice(-1)` takes the last, so the finest stale
  level wins. The ground under the player is what must be right; a far level one frame late
  is invisible.
- The first call and `all` rebuild everything at once. Tools that capture a frame after a
  teleport pass `all` or `immediate`, or the picture shows a world still streaming in.
- The origin is offset by half a texel so that texel centres land on whole multiples of the
  texel size. Snapping to a multiple of the texel is what makes the next section possible.
- The shadow bake follows: any level whose land changed is rebaked now, and otherwise one
  level per frame is checked against the sun's direction and rebaked if it has moved.

## 3. Sliding a level

Moving a 1024-texel window by 64 texels exposes a strip one sixteenth of its area. The
rest holds exactly the same world samples, because the function is pure and the grid is
aligned to the texel. So copy the overlap and generate only the strip.

**Verbatim.**

```js
@@ src/world/terrain-map.js 161-193
```

The order of operations is the important part. The new layer is assembled in a separate
texture and copied into the array in one step at the end. If the strips were generated
straight into the live layer, anything sampling it mid-update would read a texture whose
texels are partly in the old placement and partly in the new, and you would see a band of
terrain from somewhere else for a frame.

`copyTexSubImage2D` copies from the currently bound read framebuffer, which is why the
live layer is bound as a target first. When the move is so large that less than half
survives, the level is simply regenerated.

This only works if the land function has no time or state in it. Anything that changes
(digging, burning) must live in its own small map.

## 4. Reading it in a shader

**Verbatim.** `uHeight` is the array, `uClip` the seven placements.

```glsl
@@ src/shaders/world.js 14-45
```

- `finestLod(p)` is the finest level whose window contains `p` with a margin.
- `terrainAt(p, lod)` starts at `lod` and walks outward until a window contains the point.
  It blends toward the next coarser level in two cases: by the fractional part of `lod`,
  which is how the mesh morphs smoothly between levels, and across the outer few percent of
  a window (`smoothstep(0.455, 0.49, m)`), which hides the edge of each window on the
  ground.
- Callers pass `max(wanted, finestLod(p))`, where `wanted` is chosen from the pixel or
  sample footprint. Asking for a finer level than you need costs nothing extra in time but
  brings back the aliasing that band-limiting removed.

Normals come from four more reads at a spacing of one texel of the level asked for:

**Verbatim.**

```glsl
@@ src/shaders/world.js 69-74
```

## 5. Heights for gameplay

Collision, camera, creatures and placement need the ground on the CPU. They get it from
the same generator shader, rendered into two small float textures and read back.

- a fine probe, 128² at 2 m, for the ground the player is touching;
- a wide probe, 192² at 48 m, for anything further off.

The readback must not stall the frame. `readPixels` into ordinary memory waits for the GPU
to finish everything queued. Reading into a pixel buffer object returns at once, and a
fence tells you later when the data is ready.

**Verbatim.** `owner.generate` draws the land function into the probe's target.

```js
@@ src/world/terrain-map.js 70-120
```

- The probe keeps serving its old window until the new one arrives, a few frames later.
  It recentres in steps of an eighth of its width, so the player is never near its edge.
- `immediate` takes the blocking path. It is for tools and for the first frame only.
- `bufferData` is called again before each read to give the buffer fresh storage.
  Fernweh's source notes that this keeps the browser on its fast path.
- `sample` is a plain bilinear lookup. The probe's texel matches the finest drawn level,
  so feet land on the drawn ground to within the mesh's own interpolation.

**Verbatim.**

```js
@@ src/world/terrain-map.js 264-268
```

`cutAt` subtracts the carving map, the one piece of ground state that is not in the pure
function. The mesh subtracts the same map in its vertex shader.

Anything drawn on the GPU that must stand on the ground (animals, plants, rain splashes)
should not use the CPU height at all. Have its vertex shader read `terrainAt` directly; it
can never float.

## 6. Exact answers at a few points

For placing things once (a camp, a landmark, a spawn search over hundreds of candidates),
upload the points as a one-row texture, run the generator in point mode, and read the row
back synchronously.

**Verbatim.**

```js
@@ src/world/terrain-map.js 195-217
```

This blocks, so it belongs in loading and tools, not in the frame.

## 7. Traps

- **A level read while half-updated.** See section 3. Assemble off to the side.
- **`readPixels` without a pixel buffer in the frame loop.** One call can cost more than
  the whole rest of the frame.
- **Gameplay heights from a different resolution than the drawn mesh.** The player then
  hovers or sinks by the height of whatever detail the coarser one lacks.
- **Filtering float textures.** Linear filtering of 32-bit float textures is an optional
  capability. Test for it and fall back to 16-bit, or filter by hand.
- **Coordinates far from the origin.** Level origins are large numbers. Keep the
  subtraction `p - uClip[l].xy` in the shader as written, and keep world positions in
  metres small enough that a float still resolves centimetres (a few tens of kilometres),
  or move to a camera-relative origin for the cache as well.
- **The first frame.** Before any probe has arrived `heightAt` has nothing. Fernweh takes
  the blocking path once at start for that reason.
