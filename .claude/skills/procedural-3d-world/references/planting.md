# Planting

Trees, grass and small clutter are placed by the GPU, from the same land cache and forest
density as the ground they stand on, then read back and drawn as instances. Nothing is
stored: the forest is a function of position and seed.

Code marked **Verbatim** is copied unchanged from Fernweh at commit `8cf5ad2`. Code marked
**Sketch** was written for this note and has not been compiled.

## Contents

1. The shape of it
2. The planting pass
3. Reading it back without stalling
4. Rings of detail
5. Agreeing with the painted forest
6. Wind
7. Lighting and shadows
8. Traps

## 1. The shape of it

The ground is divided into square tiles of cells. A full-screen pass over a small target
decides, for each cell, whether a plant grows there and what it is, and writes a record of
a few floats. The records are read back asynchronously, the empty ones dropped, and the
rest kept on the tile as instance data. Tiles in view are drawn with one instanced call
per kind of plant.

It is done on the GPU because the decision needs the land's height, slope, climate and
forest density at every cell, and all of that already lives in textures there. Doing it
on the CPU would mean reading back the terrain at grass resolution, or evaluating a second
copy of the forest function that would drift from the first.

## 2. The planting pass

**Verbatim.** What a record holds.

```js
// Records: A position and scale; B colour, and species + 1 + shelter from the wind (0..0.49
// over the whole number); C turn, aspect, snow, random (grass: ground normal, random, flower).
```

**Verbatim.** Each output texel is one cell. Its index gives the tile (looked up in a
one-row texture of tile origins) and the cell within it.

```glsl
void main() {
  int id = int(gl_FragCoord.y) * ${BATCH_WIDTH} + int(gl_FragCoord.x);
  vec2 tile = texelFetch(uTiles, ivec2(id / (uN * uN), 0), 0).xy;
  int k = id % (uN * uN);
  ivec2 cell = ivec2(floor(tile + 0.5)) + ivec2(k % uN, k / uN);
  oA = oB = oC = oD = vec4(0.0);

  vec4 r = hash42(cell, uKind == 0 ? 201u : uKind == 1 ? 301u : 401u);
  vec4 r2 = hash42(cell, uKind == 2 ? 411u : 211u);
  vec2 wp = (vec2(cell) + (uKind == 0 ? 0.12 + 0.76 * r.xy : r.xy)) * uCell;
  float lod = max(uLod, finestLod(wp));
  vec4 t = terrainAt(wp, lod);
  vec2 clim = t.zw;
  Biome b = biomeAt(clim);
  float e = uKind == 0 ? 3.5 : 2.0;
  vec3 ground = normalize(vec3(t.x - terrainAt(wp + vec2(e, 0.0), lod).x, e, t.x - terrainAt(wp + vec2(0.0, e), lod).x));
  float steep = 1.0 - ground.y;
  vec4 grove = groveAt(wp);
  vec3 cut = cutStroke(wp);
  float cutFrom = cut.y > 0.0 ? cutReach(cut.x, cut.z) : 1000.0;
```

- `groveAt`, `cutStroke` and `cutReach` belong to two of Fernweh's authored features (a
  hand-planted grove and a trench the player can carve). A new world leaves those lines
  out.
- The random numbers come from the integer hash of the **cell's world coordinates**, so a
  cell gives the same plant whenever and in whatever batch it is planted.
- The position is the cell's corner plus a random offset inside it. Trees use only the
  middle of the cell (`0.12 + 0.76 * r`), which keeps a gap between trunks in neighbouring
  cells; grass uses the whole cell.
- Height, climate and the ground normal come from the land cache. The record stores the
  height, so the vertex shader does not need the cache to place the plant.
- `oA = … = vec4(0.0)` first: an early `return` leaves scale at zero, and the CPU drops
  any record whose scale is zero.

**Verbatim.** The tree branch: species from biome weights, then the density test.

```glsl
float pineShare = clamp(smoothstep(0.64, 0.38, clim.x) + smoothstep(170.0, 620.0, t.x) * 0.65, 0.0, 1.0);
pineShare *= (1.0 - b.blossom * 0.92) * (1.0 - b.steppe * 0.7) * (1.0 - b.karst * 0.85);
pineShare = clamp(pineShare + gnoise(wp / 260.0 + 2.0) * 0.45, 0.0, 1.0);
int species = r2.z < b.lagoon * 0.8 ? 2 : r2.z < b.lagoon * 0.8 + b.desert ? 3 : (r2.w < pineShare ? 0 : 1);
float density = treeStands(wp, t, steep, b);
if (species == 3) density = max(density, b.desert * 0.06 * step(steep, 0.18) * step(4.0, t.x));
bool stray = false, boulder = false;
if (r.z > density) {
  // Where no tree took: now and then a bush, or a rock shouldering through the turf.
  float extra = fract(r2.z * 31.7 + r.y * 11.3);
  float patchy = smoothstep(-0.15, 0.45, gnoise(wp / 74.0 + 13.0));
  stray = t.x > 3.0 && t.x < treeLine(clim.x) + 380.0 && steep < 0.33 && extra < 0.17 * patchy * (1.0 - b.frost * 0.7);
  boulder = !stray && t.x > 0.5 && steep > 0.07 && steep < 0.42 && extra > 1.0 - 0.07 * smoothstep(-0.1, 0.5, gnoise(wp / 108.0 + 29.0));
  if (!stray && !boulder) return;
  species = boulder ? 4 : 3;
}
```

`r.z > density` is the whole placement rule: one uniform random number per cell against
the forest density there. Because the density function has structure at several scales
(see section 5), the result has clearings, stands and ragged edges with no further logic.
Where no tree takes, a small share of cells get a bush or a boulder so that open ground is
not empty.

## 3. Reading it back without stalling

**Verbatim.** One batch out, and whatever has come back in. `this.sow` is the planting
program; `fullscreen` draws it over `rows` rows of the batch target.

```js
// Run the planting pass over a batch of tiles from one ring.
plant(ring, tiles, slot) {
  const { gl } = this;
  const list = new Float32Array(tiles.length * 2);
  tiles.forEach((t, i) => list.set([t.tx * ring.n, t.tz * ring.n], i * 2));
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, this.tileTex.tex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tiles.length, 1, gl.RG, gl.FLOAT, list);
  const rows = Math.ceil((tiles.length * ring.n * ring.n) / WIDTH);
  this.sow.use(this.frame, { uKind: ring.grass ? 1 : ring.clutter ? 2 : 0, uN: ring.n, uCell: ring.cell, uLod: ring.lod, uTiles: this.tileTex });
  const attachments = ring.grass ? 4 : 3;
  if (slot) {
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, CELLS * 16 * 4, gl.STREAM_READ);
  }
  for (let first = 0; first < attachments; first += this.outputsPerPass) {
    bindTarget(gl, this.outTargets[first / this.outputsPerPass]);
    gl.viewport(0, 0, WIDTH, rows);
    fullscreen(gl);
    for (let a = first; a < Math.min(first + this.outputsPerPass, attachments); a++) {
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + a);
      gl.readPixels(0, 0, WIDTH, rows, gl.RGBA, gl.FLOAT, slot ? a * CELLS * 16 : this.read[a]);
    }
  }
  if (!slot) {
    this.harvest(ring, tiles);
    return;
  }
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  for (const t of tiles) t.asked = true;
  slot.job = { ring, tiles, rows, attachments, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
  gl.flush();
}

// Take in whatever has come back; at most one batch a frame to keep the cost even.
collect(all) {
  const { gl } = this;
  for (const slot of this.slots) {
    const job = slot.job;
    if (!job) continue;
    const s = gl.clientWaitSync(job.sync, 0, 0);
    if (!all && s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) continue;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
    for (let a = 0; a < job.attachments; a++) {
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, a * CELLS * 16, this.read[a], 0, WIDTH * job.rows * 4);
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteSync(job.sync);
    slot.job = null;
    this.harvest(job.ring, job.tiles);
    if (!all) break;
  }
}
```

The pattern is the same as the terrain probes (land-cache.md): `readPixels` into a pixel
buffer, a fence, and a poll each frame with a zero timeout. Three buffers allow three
batches in flight. At most one finished batch is taken in per frame, so the cost of
unpacking stays even.

**Verbatim.** Which ring gets to plant this frame.

```js
if (view.immediate) {
  for (const ring of rings) {
    const missing = ring.missing.sort(byNear), batch = Math.floor(CELLS / (ring.n * ring.n));
    for (let at = 0; at < missing.length; at += batch) this.plant(ring, missing.slice(at, at + batch), null);
  }
} else {
  let slot = null;
  for (const s of this.slots) if (!s.job) { slot = s; break; }
  // Each ring gets a turn now and then, so none can crowd out the others.
  const turn = rings[this.clock % rings.length];
  let pick = turn;
  if (!(this.clock % 2 && turn.missing.length)) {
    pick = rings[0];
    for (const ring of rings) if (ring.urgency > pick.urgency) pick = ring;
  }
  // Nearest first; only the ring that plants has to be put in order.
  if (slot && pick.missing.length) this.plant(pick, pick.missing.sort(byNear).slice(0, Math.floor(CELLS / (pick.n * pick.n))), slot);
}
```

One batch per frame. The ring whose missing tiles are nearest and most numerous usually
goes, but every other frame a fixed rotation gives each ring a turn so none starves.
Within the ring, nearest tiles first. `immediate` plants everything synchronously, for
captures and tests.

Tiles are cached while in reach and dropped after a few seconds out of it. A tile that
comes back into reach is planted again and comes out identical.

## 4. Rings of detail

**Verbatim.** `n` is cells per tile side, `cell` the cell size in metres, `inner` and
`outer` the distances the ring covers, `lod` the coarsest cache level it reads.

```js
const TREE_RINGS = [
  // Within `split` metres trees are cut from leaf cards; beyond, the lighter crowns.
  { n: 8, cell: 10.5, inner: 0, outer: 210, lod: 0, detail: 'near', alt: 'close', split: 50 },
  { n: 8, cell: 10.5, inner: 210, outer: 600, lod: 0.6, detail: 'mid' },
  { n: 16, cell: 10.5, inner: 600, outer: 2350, lod: 2, detail: 'far' },
];
const CLUTTER_RING = { n: 12, cell: 2.1, inner: 0, outer: 46, lod: 0, clutter: true, margin: 8, ceiling: 70 };
const GRASS_RINGS = [
  { n: 16, cell: 0.46, inner: 0, outer: 18, lod: 0, grass: true, fine: true, margin: 6, ceiling: 40 },
  { n: 10, cell: 1.42, inner: 9, outer: 88, lod: 0, grass: true, margin: 20, ceiling: 115 },
];
```

| Ring | Cell | Covers | Drawn as |
|---|---|---|---|
| trees, near | 10.5 m | 0 to 210 m | full trees with leaf cards to 50 m, lighter crowns beyond |
| trees, mid | 10.5 m | 210 to 600 m | simpler trees |
| trees, far | 10.5 m | 600 to 2350 m | a handful of triangles each |
| clutter | 2.1 m | 0 to 46 m | stones, flowers, mushrooms and the like |
| grass, fine | 0.46 m | 0 to 18 m | clumps of two-segment blades |
| grass, coarse | 1.42 m | 9 to 88 m | clumps of single-triangle blades |

Rings hide entirely when the camera is far above the ground (grass above 40 m and 115 m,
clutter above 70 m).

**Verbatim.** In the vertex shader, each plant decides whether it belongs to this ring.

```glsl
float jitter = fract(aC.w * 17.3);
float fade = 1.0;
if (uGroup > 0.5) {
  float d = distance(vec3(wp.x, aA.y, wp.y), uCamPos);
  fade = 1.0 - smoothstep(uOuter * 0.65, uOuter, d + jitter * 4.0);
  if (fade < 0.02) return false;
} else {
  // Neighbouring rings hand over tree by tree.
  float d = distance(wp, uCamPos.xz);
  float from = uInner > 1.0 ? uInner + jitter * uBlend : 0.0;
  float to = uOuter > 1000.0 ? uOuter - jitter * 650.0 : uOuter + jitter * uBlend;
  if (d < from || d >= to) return false;
}
```

Each tree has its own random `jitter`, which shifts both ends of its ring's range. So the
boundary between two rings is not a circle on the ground that sweeps through the forest as
you move; trees change over one at a time. At the outermost edge the range is pulled in by
up to 650 m per tree, so the forest thins out toward its limit and does not end in a line.
The first branch is for the clutter at the player's feet: each piece shrinks
to nothing over the last third of the ring's reach. Grass does the same in its own
shader.

There is no alpha blending anywhere: leaves are cut out with a hard test, and the temporal
filter smooths the edges.

## 5. Agreeing with the painted forest

Beyond the last ring there are no tree meshes. The ground material paints a dark, lumpy
canopy where the forest is, and under the near trees it paints a mossy floor. For this to
work the paint and the planting must agree exactly about where the forest is.

They do because both call one function:

**Verbatim.**

```glsl
float treeLine(float temp) { return mix(160.0, 1080.0, smoothstep(0.17, 0.55, temp)); }

float woodland(vec2 p, float h, float steep, vec2 clim, Biome b, float ridge, bool stands) {
  float cover = 0.50;
  cover = mix(cover, 0.31, b.steppe);
  cover = mix(cover, 0.47, b.blossom);
  cover = mix(cover, 0.03, b.desert);
  cover = mix(cover, 0.46, b.lagoon);
  cover = mix(cover, 0.74, b.karst);
  cover = mix(cover, 0.20, b.frost);
  float grove = gnoise(p / 137.0 + 5.0);
  float clump = gnoise(p / 430.0) * 0.55 + grove * 0.32 + gnoise(p / 43.0 + 9.0) * 0.15;
  if (stands) {
    // Blossom trees gather into islands of crown. Dry uplands shed their
    // trees first; watercourses retain belts across the steppe.
    clump += b.blossom * (grove * 0.60 + 0.018);
    float lowland = 1.0 - smoothstep(14.0, 110.0, h);
    clump += b.steppe * (0.19 * lowland + 0.14 * grove - 0.015
      - 0.10 * smoothstep(0.01, 0.34, ridge));
  }
  float d = smoothstep(-0.06, 0.17, clump + (cover - 0.5) * 0.9);
  float line = treeLine(clim.x) + gnoise(p / 95.0) * 70.0;
  d *= smoothstep(2.6, 9.0, h) * (1.0 - smoothstep(line - 150.0, line + 50.0, h));
  d *= 1.0 - smoothstep(0.23, 0.43, steep);
  return d * step(0.05, cover);
}

// Habitat and saved site placement use the broad forest. Rendering shares the
// finer stand boundaries between geometry, distant canopy and the forest floor.
float forestDensity(vec2 p, float h, float steep, vec2 clim) {
  return woodland(p, h, steep, clim, biomeAt(clim), 0.0, false);
}
float treeStands(vec2 p, vec4 land, float steep, Biome b) {
  return woodland(p, land.x, steep, land.zw, b, land.y, true);
}
```

`woodland` is biome cover, three scales of clumping noise, a tree line that depends on
temperature, a cut-off on steep ground and another just above the shore. The planting pass tests its random number
against `treeStands(...)`; the ground shader multiplies its forest floor and canopy by the
same value. Grass takes its colour from the same `meadowColor` function the turf uses, so
blades grow out of ground of their own colour.

The same density is evaluated at different cache levels by different rings and by the
ground, and height and slope are inputs to it. Keep the inputs smooth enough (they are
band-limited) that this does not move the edge of a stand between rings.

## 6. Wind

One wind for the world: a steady direction, with gust fronts that travel along it. It is
needed in script (flight, sound, creatures) and in shaders (grass, trees, water).

**Verbatim.** The script side.

```js
// 0..1: how hard the passing gust blows at (x, z) at time t.
export function gustAt(x, z, t) {
  if (calm) return 0;
  const across = -x * BREEZE[1] + z * BREEZE[0];
  const s = x * BREEZE[0] + z * BREEZE[1] - t * SPEED + Math.sin(across / 97 + 1.3) * 17 + Math.sin(across / 41) * 6;
  const k = Math.floor(s / SPACING);
  let most = 0;
  for (let i = -1; i <= 1; i++) {
    const cell = k + i;
    const a = pcg((Math.imul(cell, 0x8da6b343) ^ pcg(0x9e3779b9)) >>> 0), b = pcg(a), c = pcg(b);
    if (unit(a) < 0.4) continue;
    const d = s - (cell + 0.2 + 0.6 * unit(b)) * SPACING;
    // It arrives sharply and trails away.
    const shape = Math.exp(-((d / (d > 0 ? 9 : 38)) ** 2));
    const breadth = 0.75 + 0.25 * Math.sin(across / 133 + unit(c) * 6.2831853);
    most = Math.max(most, shape * (0.5 + 0.5 * unit(c)) * breadth);
  }
  return most;
}

// 0..1: how well high ground upwind shelters a point at height y. height(x, z) is the land.
export function shelterAt(x, y, z, height) {
  let rise = 0;
  for (const d of UPWIND) rise = Math.max(rise, (height(x - BREEZE[0] * d, z - BREEZE[1] * d) - y) / d);
  return smooth(0.12, 0.45, rise);
}

export function windAt(x, y, z, t, height) {
  const gust = gustAt(x, z, t);
  const shelter = calm ? 0 : shelterAt(x, y, z, height);
  return { gust: gust * (1 - shelter), shelter, strength: calm ? 0 : (0.35 + 1.1 * gust) * (1 - 0.85 * shelter) };
}
```

**Verbatim.** The shader side, built as a string in the same file. The constants are
spliced in from the script's own, so the two cannot be given different speeds or spacing.

```js
// For shaders that already have COMMON and WORLD_GLSL. Pass the frame's uTime.
export const GUST_GLSL = `
const vec2 BREEZE = vec2(${BREEZE[0]}, ${BREEZE[1]});
float gustAt(vec2 p, float t) {
  float across = -p.x * BREEZE.y + p.y * BREEZE.x;
  float s = p.x * BREEZE.x + p.y * BREEZE.y - t * ${SPEED.toFixed(1)} + sin(across / 97.0 + 1.3) * 17.0 + sin(across / 41.0) * 6.0;
  int k = int(floor(s / ${SPACING.toFixed(1)}));
  float most = 0.0;
  for (int i = -1; i <= 1; i++) {
    int cell = k + i;
    uint a = pcg(uint(cell) * 0x8da6b343u ^ pcg(0x9e3779b9u)), b = pcg(a), c = pcg(b);
    const float U = 1.0 / 4294967295.0;
    if (float(a) * U < 0.4) continue;
    float d = s - (float(cell) + 0.2 + 0.6 * float(b) * U) * ${SPACING.toFixed(1)};
    float shape = exp(-pow(abs(d) / (d > 0.0 ? 9.0 : 38.0), 2.0));
    float breadth = 0.75 + 0.25 * sin(across / 133.0 + float(c) * U * 6.2831853);
    most = max(most, shape * (0.5 + 0.5 * float(c) * U) * breadth);
  }
  return most;
}
float shelterAt(vec3 p) {
  float rise = 0.0;
  for (int i = 0; i < 3; i++) {
    float d = i == 0 ? ${UPWIND[0].toFixed(1)} : i == 1 ? ${UPWIND[1].toFixed(1)} : ${UPWIND[2].toFixed(1)};
    vec2 q = p.xz - BREEZE * d;
    rise = max(rise, (terrainAt(q, finestLod(q)).x - p.y) / d);
  }
  return smoothstep(0.12, 0.45, rise);
}
`;
```

- Fronts are places along the wind axis, one possible per 140 m, each present or absent
  by a hash of its index (six in ten are present), sliding at 15 m/s. A front is 9 m wide
  on one side and 38 m on the other, so it arrives sharply and trails away.
- Shelter looks upwind at three distances and asks how steeply the ground rises above the
  point. In the lee of a hill the wind drops. In the shader the ground comes from the
  land cache; in script, from the height probes.
- The bodies of the two functions are still written twice. Fernweh has a tool that
  evaluates both at sample points and compares them, with a control that shifts one
  clock and must then disagree. Run it after touching either.

The plant vertex shaders, the meadow's ground colour and the sea surface all call the
shader `gustAt`; flight calls the script one. A player sees the gust cross the meadow and
the water, then is pushed by it.

## 7. Lighting and shadows

Plants call the same `litSurface`, `horizonLight`, `cloudShadow` and sky lookups as the
ground (light-and-air.md), plus light passing through leaves toward the viewer.

Only the near tree ring and the clutter ring are drawn into the object shadow maps. Grass
never is. In the widest map, near trees cast with their lighter mesh and clutter is left
out; flowers and mushrooms cast only into the nearest map. Plants that are not lit per
pixel read the object shadow once per vertex with the single-tap lookup.

Each kind of plant has a fixed capacity of instances (Fernweh: 60 000 far trees per
species, 16 000 nearer, 24 000 coarse grass clumps, 12 000 fine). Tiles that would exceed
it are skipped.

## 8. Traps

- **Hashing by batch position and not by world cell.** Plants change whenever the batch
  layout does, and a replanted tile comes back different.
- **A second density function for the far forest.** The canopy edge will not match the
  trees, and it shows at every forest margin. Fernweh's own remaining mismatches here are
  listed in fernweh-map.md.
- **Each ring replants the same cells at its own cache level.** In Fernweh the near and
  mid rings read different levels, so a cell's height, and in marginal cases whether it
  holds a tree, can differ slightly between them. If trees visibly change at a ring
  boundary, make the rings read the same level for the decision.
- **Capacity overflow is silent.** A dense forest seen from a height can lose whole tiles
  of trees. Count what was skipped while tuning.
- **Editing instance data in place** (burning a tree, cutting one) without marking the
  tile as changed leaves stale records on the GPU if uploads are skipped for unchanged
  tiles.
- **Fewer float outputs than records.** The planting pass writes three or four 32-bit
  float outputs at once. The source notes that some phone GPUs accept two such outputs
  per pass but reject four. Test the target for completeness at start-up and, where it
  fails, run the pass once per group of outputs. Fernweh keeps a check that imposes those
  limits on a desktop GPU and requires the same plants to come out.
