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
export const LEVELS = 7;
const SIZE = 1024;
const TEXEL0 = 2;
const SNAP = 64;
const QUERY_MAX = 1024;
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
// Keep the nested squares centred. `all` rebuilds everything that is stale at once.
update(x, z, keyDir, { all = false, immediate = false } = {}) {
  const { gl } = this;
  const stale = [];
  for (let l = LEVELS - 1; l >= 0; l--) {
    const texel = TEXEL0 * 2 ** l;
    const snap = texel * SNAP;
    const c = this.centers[l];
    if (!c || Math.abs(x - c[0]) > snap * 0.8 || Math.abs(z - c[1]) > snap * 0.8) stale.push(l);
  }
  const first = this.centers.some((c) => !c);
  const doing = all || first ? stale : stale.slice(-1); // finest first when rationed
  this.regens = (this.regens || 0) + doing.length;
  for (const l of doing) {
    const texel = TEXEL0 * 2 ** l;
    const snap = texel * SNAP;
    const cx = Math.round(x / snap) * snap;
    const cz = Math.round(z / snap) * snap;
    const origin = [cx - (SIZE / 2 + 0.5) * texel, cz - (SIZE / 2 + 0.5) * texel];
    this.moveHeight(l, cx, cz, origin, texel);
    this.clip.set([origin[0], origin[1], 1 / (SIZE * texel), texel], l * 4);
    this.centers[l] = [cx, cz];
    this.shadeDir[l] = null;
  }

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

  this.fine.update(x, z, immediate);
  this.wide.update(x, z, immediate);
  return doing.length;
}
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
// Recentring by one snap exposes a 64-texel strip in a 1024-texel layer. The rest
// contains exactly the same world samples. Assemble the new layer offscreen so nobody
// reads an atlas with half its texels in the old coordinate system.
moveHeight(level, cx, cz, origin, texel) {
  const { gl } = this;
  const previous = this.centers[level];
  const dx = previous ? Math.round((cx - previous[0]) / texel) : SIZE;
  const dz = previous ? Math.round((cz - previous[1]) / texel) : SIZE;
  const w = SIZE - Math.abs(dx), h = SIZE - Math.abs(dz);
  const dest = this.heightTargets[level];
  if (w * h < SIZE * SIZE / 2 || w <= 0 || h <= 0) {
    this.generate(dest, origin, texel);
    return;
  }
  const x = Math.max(-dx, 0), z = Math.max(-dz, 0);
  bindTarget(gl, dest);
  gl.bindTexture(gl.TEXTURE_2D, this.nextHeight.tex);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x, z, Math.max(dx, 0), Math.max(dz, 0), w, h);
  bindTarget(gl, this.nextHeightTarget);
  this.gen.use({ uSeed: this.seed, uMode: 0, uOrigin: origin, uTexel: texel, uPoints: this.points });
  gl.enable(gl.SCISSOR_TEST);
  if (dx) {
    gl.scissor(dx > 0 ? w : 0, 0, Math.abs(dx), SIZE);
    fullscreen(gl);
  }
  if (dz) {
    gl.scissor(x, dz > 0 ? h : 0, w, Math.abs(dz));
    fullscreen(gl);
  }
  gl.disable(gl.SCISSOR_TEST);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.height.tex);
  gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, level, 0, 0, SIZE, SIZE);
}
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
uniform sampler2DArray uHeight;
uniform sampler2DArray uShade;    // r: how far below the light line, g: sky visibility
uniform vec4 uClip[7];            // origin x, origin z, 1 / extent, texel

float clipEdge(vec2 uv) { vec2 e = abs(uv - 0.5); return max(e.x, e.y); }

float finestLod(vec2 p) {
  for (int l = 0; l < 6; l++) {
    if (clipEdge((p - uClip[l].xy) * uClip[l].z) < 0.46) return float(l);
  }
  return 6.0;
}

// Height, gully value, temperature, moisture. Blends to the coarser level at fractions and edges.
vec4 terrainAt(vec2 p, float lod) {
  lod = clamp(lod, 0.0, 6.0);
  int first = int(lod);
  for (int l = first; l < 7; l++) {
    vec2 uv = (p - uClip[l].xy) * uClip[l].z;
    float m = clipEdge(uv);
    if (m < 0.492 || l == 6) {
      vec4 a = textureLod(uHeight, vec3(uv, float(l)), 0.0);
      float k = max(l == first ? fract(lod) : 0.0, smoothstep(0.455, 0.49, m));
      if (k > 0.001 && l < 6) {
        vec2 uv2 = (p - uClip[l + 1].xy) * uClip[l + 1].z;
        a = mix(a, textureLod(uHeight, vec3(uv2, float(l + 1)), 0.0), k);
      }
      return a;
    }
  }
  return vec4(0.0);
}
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
vec3 terrainNormal(vec2 p, float lod) {
  float e = 2.0 * exp2(clamp(lod, 0.0, 6.0));
  float l = terrainAt(p - vec2(e, 0.0), lod).x, r = terrainAt(p + vec2(e, 0.0), lod).x;
  float d = terrainAt(p - vec2(0.0, e), lod).x, u = terrainAt(p + vec2(0.0, e), lod).x;
  return normalize(vec3(l - r, 2.0 * e, d - u));
}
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
update(x, z, immediate) {
  const { gl, size, texel } = this;
  if (this.pending && !immediate) {
    const s = gl.clientWaitSync(this.pending.sync, 0, 0);
    if (s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) return;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.data);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteSync(this.pending.sync);
    this.origin = this.pending.origin;
    this.pending = null;
    this.version++;
  }
  const step = texel * Math.max(1, size >> 3);
  const cx = Math.round(x / step) * step;
  const cz = Math.round(z / step) * step;
  const origin = [cx - (size / 2 + 0.5) * texel, cz - (size / 2 + 0.5) * texel];
  if (this.origin && this.origin[0] === origin[0] && this.origin[1] === origin[1]) return;
  this.owner.generate(this.target, origin, texel);
  if (immediate || !this.origin) {
    if (this.pending) gl.deleteSync(this.pending.sync);
    this.pending = null;
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, this.data);
    this.origin = origin;
    this.version++;
  } else {
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, size * size * 16, gl.STREAM_READ);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pending = { origin, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
    gl.flush();
  }
}

// Bilinear sample of all four channels, or null outside the window.
sample(x, z) {
  if (!this.origin) return null;
  const { size, texel, data } = this;
  const fx = (x - this.origin[0]) / texel - 0.5;
  const fz = (z - this.origin[1]) / texel - 0.5;
  if (fx < 0 || fz < 0 || fx >= size - 1 || fz >= size - 1) return null;
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const out = [0, 0, 0, 0];
  const a = (j * size + i) * 4, b = a + 4, c = a + size * 4, d = c + 4;
  for (let k = 0; k < 4; k++) {
    out[k] = (data[a + k] * (1 - u) + data[b + k] * u) * (1 - v) + (data[c + k] * (1 - u) + data[d + k] * u) * v;
  }
  return out;
}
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
// Land height under a point (may be below sea level).
heightAt(x, z) {
  const s = this.fine.sample(x, z) || this.wide.sample(x, z);
  return s ? s[0] - this.cutAt(x, z) : -50;
}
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
// Synchronous height queries, for placing things. Returns [{h, ridge, temp, moist}].
query(list, texel = 8) {
  const { gl } = this;
  const out = [];
  for (let at = 0; at < list.length; at += QUERY_MAX) {
    const part = list.slice(at, at + QUERY_MAX);
    const input = new Float32Array(part.length * 2);
    part.forEach((p, i) => input.set(p, i * 2));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.points.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, part.length, 1, gl.RG, gl.FLOAT, input);
    bindTarget(gl, this.queryTarget);
    gl.viewport(0, 0, part.length, 1);
    this.gen.use({ uSeed: this.seed, uMode: 1, uOrigin: [0, 0], uTexel: texel, uPoints: this.points });
    fullscreen(gl);
    const data = new Float32Array(part.length * 4);
    gl.readPixels(0, 0, part.length, 1, gl.RGBA, gl.FLOAT, data);
    for (let i = 0; i < part.length; i++) {
      out.push({ h: data[i * 4], ridge: data[i * 4 + 1], temp: data[i * 4 + 2], moist: data[i * 4 + 3] });
    }
  }
  return out;
}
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
