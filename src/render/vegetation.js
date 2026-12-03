// Forests and meadows. A patch of ground is planted once, on the GPU, the first time it
// comes within range; the result is kept and only the plants that took are drawn.
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { BIOME_GLSL } from '../shaders/biome.js';
import { ATMOS_GLSL, ATMOS_LOOKUP_GLSL } from '../shaders/atmosphere.js';
import { WORLD_GLSL, WEATHER_GLSL, LIGHT_GLSL, PROJECT_GLSL } from '../shaders/world.js';
import { GROUND_GLSL } from '../shaders/terrain.js';
import { boxVisible } from '../core/math.js';
import { SPECIES, grassClump } from './plant-meshes.js';

const WIDTH = 1024, ROWS = 16;            // one planting batch: this many cells
const CELLS = WIDTH * ROWS;

const PLANT_PASS_FS = `
${COMMON}
${BIOME_GLSL}
${WORLD_GLSL}
${GROUND_GLSL}
uniform int uKind;          // 0 trees, 1 grass
uniform int uN;
uniform float uCell, uLod;
uniform sampler2D uTiles;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
layout(location = 2) out vec4 oC;
layout(location = 3) out vec4 oD;

void main() {
  int id = int(gl_FragCoord.y) * ${WIDTH} + int(gl_FragCoord.x);
  vec2 tile = texelFetch(uTiles, ivec2(id / (uN * uN), 0), 0).xy;
  int k = id % (uN * uN);
  ivec2 cell = ivec2(floor(tile + 0.5)) + ivec2(k % uN, k / uN);
  oA = oB = oC = oD = vec4(0.0);

  vec4 r = hash42(cell, uKind == 0 ? 201u : 301u);
  vec4 r2 = hash42(cell, 211u);
  vec2 wp = (vec2(cell) + (uKind == 0 ? 0.12 + 0.76 * r.xy : r.xy)) * uCell;
  float lod = max(uLod, finestLod(wp));
  vec4 t = terrainAt(wp, lod);
  vec2 clim = t.zw;
  Biome b = biomeAt(clim);
  float e = uKind == 0 ? 3.5 : 2.0;
  vec3 ground = normalize(vec3(t.x - terrainAt(wp + vec2(e, 0.0), lod).x, e, t.x - terrainAt(wp + vec2(0.0, e), lod).x));
  float steep = 1.0 - ground.y;

  if (uKind == 0) {
    float pineShare = clamp(smoothstep(0.64, 0.38, clim.x) + smoothstep(170.0, 620.0, t.x) * 0.65, 0.0, 1.0);
    pineShare *= (1.0 - b.blossom * 0.92) * (1.0 - b.steppe * 0.7) * (1.0 - b.karst * 0.85);
    pineShare = clamp(pineShare + gnoise(wp / 260.0 + 2.0) * 0.45, 0.0, 1.0);
    int species = r2.z < b.lagoon * 0.8 ? 2 : r2.z < b.lagoon * 0.8 + b.desert ? 3 : (r2.w < pineShare ? 0 : 1);
    float density = forestDensity(wp, t.x, steep, clim);
    if (species == 3) density = max(density, b.desert * 0.06 * step(steep, 0.18) * step(4.0, t.x));
    bool stray = false, boulder = false;
    if (r.z > density) {
      // Where no tree took: now and then a bush, or a rock shouldering through the turf.
      float extra = fract(r2.z * 31.7 + r.y * 11.3);
      float patchy = smoothstep(-0.15, 0.45, gnoise(wp / 74.0 + 13.0));
      stray = t.x > 3.0 && t.x < treeLine(clim.x) + 380.0 && steep < 0.33 && extra < 0.17 * patchy * (1.0 - b.frost * 0.7);
      boulder = !stray && t.x > 0.5 && steep > 0.07 && steep < 0.42 && extra > 1.0 - 0.07 * smoothstep(-0.1, 0.5, gnoise(wp / 108.0 + 29.0));
      if (!stray && !boulder) return;
      species = 3;
    }
    float line = treeLine(clim.x);
    float scale = mix(0.6, 1.32, r.w * r.w * 0.6 + r.w * 0.4) * (1.0 - 0.45 * smoothstep(line - 230.0, line + 40.0, t.x)) * mix(0.76, 1.0, smoothstep(0.1, 0.65, density));
    float mixk = r2.x;
    vec3 col;
    if (species == 0) col = mix(vec3(0.020, 0.062, 0.030), vec3(0.052, 0.100, 0.032), mixk);
    else if (species == 1) {
      col = mix(vec3(0.046, 0.112, 0.024), vec3(0.112, 0.160, 0.030), mixk * mixk);
      float hue = fract(r.x * 7.31 + gnoise(wp / 180.0) * 0.6);
      vec3 autumn = hue < 0.38 ? vec3(0.50, 0.115, 0.014) : hue < 0.72 ? vec3(0.66, 0.335, 0.020) : hue < 0.88 ? vec3(0.36, 0.045, 0.018) : vec3(0.22, 0.20, 0.025);
      col = mix(col, autumn, step(r.y, b.steppe));
      vec3 bloom = hue < 0.55 ? vec3(0.72, 0.29, 0.40) : hue < 0.8 ? vec3(0.84, 0.54, 0.58) : vec3(0.88, 0.80, 0.78);
      col = mix(col, bloom, step(r2.z, b.blossom * 0.95) * step(r.x, 0.82));
      col = mix(col, vec3(0.030, 0.118, 0.030), b.karst);
    } else if (species == 2) col = mix(vec3(0.045, 0.155, 0.030), vec3(0.140, 0.220, 0.038), mixk);
    else col = mix(vec3(0.120, 0.135, 0.055), vec3(0.215, 0.165, 0.065), mixk);
    float snow = smoothstep(0.0, 160.0, t.x - mix(-90.0, 1510.0, smoothstep(0.21, 0.62, clim.x)) + 90.0);
    snow = max(snow, b.frost * 0.8);
    if (stray) {
      scale = 0.34 + 0.62 * r.w * r.w;
      col = meadowColor(b, gnoise(wp / 290.0), gnoise(wp / 53.0 + 3.0)) * mix(0.5, 0.85, r2.x);
      col = mix(col, vec3(0.70, 0.28, 0.40), b.blossom * step(r.x, 0.4));
    }
    float sink = 0.35;
    if (boulder) {
      scale = 0.45 + 2.1 * r.w * r.w * r.w;
      col = mix(vec3(0.155, 0.145, 0.135), vec3(0.30, 0.27, 0.23), r2.x);
      col = mix(col, vec3(0.40, 0.17, 0.08), b.desert);
      sink = 0.55 * scale;
    }
    oA = vec4(wp.x, t.x - sink - uLod * 0.45, wp.y, scale);
    oB = vec4(col, float(species) + 1.0);
    oC = vec4(r2.y * TAU, 0.88 + 0.28 * r2.x, snow, r.x);
    return;
  }

  float n1 = gnoise(wp / 290.0), n2 = gnoise(wp / 53.0 + 3.0);
  float line = treeLine(clim.x);
  float snowLine = mix(-90.0, 1510.0, smoothstep(0.21, 0.62, clim.x)) + n1 * 150.0;
  float density = (1.0 - smoothstep(0.17, 0.33, steep + n2 * 0.07)) * smoothstep(3.0, 5.5, t.x + n2 * 2.0)
                * (1.0 - b.desert * 0.9) * (1.0 - b.frost * 0.75) * (1.0 - smoothstep(line, line + 330.0, t.x))
                * (1.0 - smoothstep(snowLine - 60.0, snowLine + 40.0, t.x));
  if (r.z > density) return;
  float flowers = flowerPatch(wp, b) * smoothstep(3.0, 8.0, t.x);
  float tall = mix(0.7, 1.35, r.w) * (0.8 + 0.75 * smoothstep(-0.35, 0.45, gnoise(wp / 19.0))) * (1.0 - b.desert * 0.35);
  vec3 base = meadowColor(b, n1, n2) * (0.86 + 0.32 * r.y);
  base = mix(base, base * 0.55, forestDensity(wp, t.x, steep, clim));
  oA = vec4(wp.x, t.x - 0.06, wp.y, tall);
  oB = vec4(base, 1.0);
  oC = vec4(ground.x, ground.z, r.x * 91.0, fract(r.y * 13.7) <= flowers ? 1.0 : 0.0);
  oD = vec4(flowerColor(wp, b) * 1.08, 0.035 * (1.0 - b.karst));
}`;

const SHARED = `
${COMMON}
${BIOME_GLSL}
${ATMOS_GLSL}
${ATMOS_LOOKUP_GLSL}
${WORLD_GLSL}
${WEATHER_GLSL}
${LIGHT_GLSL}
`;

const HEAD = `
${SHARED}
${PROJECT_GLSL}
uniform float uTime, uOuter, uInner;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aExtra;    // shade, leaf kind
layout(location = 3) in vec4 aA;
layout(location = 4) in vec4 aB;
layout(location = 5) in vec4 aC;
layout(location = 6) in vec4 aD;
out vec3 vRel;
out vec3 vNormal;
out vec3 vColor;
out vec3 vLight;                        // shadow, sky visibility, shade
out float vLeaf;
out vec3 vFoliage;                      // a point fixed in the crown, for leaf grain
void skip() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
`;

const TREE_VS = `
${HEAD}
void main() {
  vec2 wp = aA.xz;
  float d = distance(wp, uCamPos.xz);
  // Neighbouring rings hand over tree by tree.
  float jitter = fract(aC.w * 17.3);
  float from = uInner > 1.0 ? uInner + jitter * 45.0 : 0.0;
  float to = uOuter > 1000.0 ? uOuter - jitter * 650.0 : uOuter + jitter * 45.0;
  if (d < from || d >= to) { skip(); return; }
  float turn = aC.x;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 p = aPos, n = aNormal;
  p.xz = spin * p.xz; n.xz = spin * n.xz;
  p *= aA.w * vec3(aC.y, 1.0, aC.y);
  vFoliage = aPos * aA.w + aC.w * 37.0;
  float sway = sin(uTime * 1.35 + wp.x * 0.047 + wp.y * 0.031) + 0.45 * sin(uTime * 2.8 + aC.w * 17.0);
  int species = int(aB.w) - 1;
  p.xz += vec2(0.83, 0.56) * sway * p.y * abs(p.y) * (species == 2 ? 0.0042 : 0.0019);
  vec3 world = aA.xyz + p;
  // The wake of a low pass shakes the crowns.
  float brush = exp(-dot(world - uBirdPos, world - uBirdPos) / 90.0);
  world.xz += vec2(sin(uTime * 17.0 + aC.w * 9.0), cos(uTime * 15.0 + aC.w * 29.0)) * brush * 0.45 * aExtra.y;
  vec3 col = aExtra.y < 0.5 ? vec3(0.090, 0.056, 0.032) : aB.rgb;
  col = mix(col, vec3(0.78, 0.84, 0.92), aC.z * aExtra.y * smoothstep(0.15, 0.75, aNormal.y + aExtra.x * 0.4 - 0.2));
  vec2 sh = shadeAt(wp);
  vLight = vec3(horizonLight(world.y, aA.y, sh.r) * cloudShadow(world) * birdShadow(world), sh.g, aExtra.x);
  vColor = col;
  vNormal = n;
  vLeaf = aExtra.y;
  vRel = world - uCamPos;
  gl_Position = project(vRel);
}`;

const GRASS_VS = `
${HEAD}
void main() {
  vec2 wp = aA.xz;
  float d = distance(wp, uCamPos.xz);
  float fade = 1.0 - smoothstep(uOuter * 0.55, uOuter, d + fract(aC.z) * 20.0);
  bool bloom = aExtra.y > 1.5;
  if (fade < 0.04 || (bloom && aC.w < 0.5)) { skip(); return; }
  float tall = aA.w * fade;
  float turn = aC.z;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 p = aPos;
  p.xz = spin * p.xz;
  vec3 n = aNormal; n.xz = spin * n.xz;
  float up = aPos.y / 0.84;
  p *= vec3(1.15, tall * 1.15, 1.15);
  vec2 wind = vec2(0.83, 0.56);
  float gust = gnoise((wp - wind * uTime * 11.0) / 27.0);
  vec2 bend = wind * (0.1 + 0.12 * sin(dot(wp, wind) * 0.16 - uTime * 2.7 + aC.z) + gust * 0.34);
  vec2 away = wp - uBirdPos.xz;
  float pass = exp(-dot(away, away) / 46.0) * (1.0 - smoothstep(3.0, 17.0, uBirdPos.y - aA.y));
  bend += normalize(away + vec2(0.001)) * pass * 1.1;
  p.xz += bend * up * up * tall * 0.75;
  p.y *= 1.0 - clamp(pass * 0.5 + abs(gust) * 0.08, 0.0, 0.6) * up;
  vec3 world = aA.xyz + p;
  vec3 col = aB.rgb * mix(0.62, 1.38, aExtra.x) + vec3(2.1, 1.65, 0.17) * aD.w * aExtra.x * aExtra.x;
  if (bloom) col = aD.rgb;
  vec2 sh = shadeAt(wp);
  vLight = vec3(horizonLight(aA.y + 0.4, aA.y, sh.r) * cloudShadow(world) * birdShadow(world), sh.g, 0.35 + 0.65 * aExtra.x);
  vColor = col;
  vec3 ground = vec3(aC.x, sqrt(max(1.0 - dot(aC.xy, aC.xy), 0.0)), aC.y);
  vNormal = normalize(mix(ground, n, 0.35));
  vLeaf = 1.0;
  vFoliage = vec3(0.0);
  vRel = world - uCamPos;
  gl_Position = project(vRel);
}`;

const plantFs = (leafy) => `
${SHARED}
uniform float uSoft;      // how far light wraps around
${leafy ? 'uniform sampler3D uCloudDetail;' : ''}
in vec3 vFoliage;
in vec3 vRel;
in vec3 vNormal;
in vec3 vColor;
in vec3 vLight;
in float vLeaf;
layout(location = 0) out vec4 oColor;
layout(location = 1) out float oDist;
void main() {
  float dist = length(vRel);
  vec3 view = vRel / dist;
  vec3 n = normalize(vNormal);
  vec3 albedo = vColor;
  ${leafy ? `if (vLeaf > 0.5) {
    vec3 leaf = texture(uCloudDetail, vFoliage / 4.3).rgb;
    vec3 fine = texture(uCloudDetail, vFoliage / 1.55 + 0.31).rgb;
    float speck = leaf.g * 0.5 + fine.r * 0.5;
    float keep = 1.0 - smoothstep(120.0, 205.0, dist);
    // Ragged edges where the crown turns away.
    float facing = abs(dot(n, view));
    if (facing < 0.66 && speck < (0.75 - facing) * keep) discard;
    albedo *= mix(1.0, 0.45 + speck * speck * 1.75, keep);
    n = normalize(n + (fine - 0.42) * 0.95 * keep);
  }` : ''}
  float y = uCamPos.y + vRel.y;
  vec3 sun = sunLight(y) * vLight.x;
  float wrap = clamp((dot(n, uSunDir) + uSoft) / (1.0 + uSoft), 0.0, 1.0);
  float inner = 0.3 + 0.7 * vLight.z;
  float moon = clamp((dot(n, uMoonDir) + 0.4) / 1.4, 0.0, 1.0);
  vec3 col = albedo * (sun * wrap * inner + uMoonLight * moon * inner + skyLight(n) * vLight.y * inner) / PI;
  float back = pow(max(dot(view, uSunDir), 0.0), 4.0);
  col += albedo * vec3(1.55, 1.2, 0.42) * sun * back * 0.24 * vLeaf * vLight.z;
  oColor = vec4(col, 1.0);
  oDist = dist;
}`;

const TREE_RINGS = [
  { n: 8, cell: 10.5, inner: 0, outer: 210, lod: 0, detail: 'near' },
  { n: 8, cell: 10.5, inner: 210, outer: 600, lod: 0.6, detail: 'mid' },
  { n: 16, cell: 10.5, inner: 600, outer: 2350, lod: 2, detail: 'far' },
];
const GRASS_RING = { n: 12, cell: 1.12, inner: 0, outer: 130, lod: 0, grass: true };

export class Vegetation {
  constructor(gl, land) {
    Object.assign(this, { gl, land });
    this.sow = program(gl, 'planting', null, PLANT_PASS_FS);
    this.tree = program(gl, 'tree', TREE_VS, plantFs(false));
    this.nearTree = program(gl, 'near-tree', TREE_VS, plantFs(true));
    this.grass = program(gl, 'grass', GRASS_VS, plantFs(false));
    this.out = [0, 1, 2, 3].map(() => texture(gl, { w: WIDTH, h: ROWS, format: 'rgba32f', filter: 'nearest' }));
    this.outTarget = target(gl, this.out);
    this.tileTex = texture(gl, { w: WIDTH, h: 1, format: 'rg32f', filter: 'nearest' });
    // Several batches may be on their way back from the GPU at once.
    this.slots = [0, 1, 2].map(() => {
      const pbo = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, CELLS * 16 * 4, gl.STREAM_READ);
      return { pbo, job: null };
    });
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.read = [0, 1, 2, 3].map(() => new Float32Array(CELLS * 4));
    this.clock = 0;

    this.rings = [...TREE_RINGS, GRASS_RING].map((spec, index) => {
      const kinds = spec.grass
        ? [this.kind(grassClump(), 90000, 16)]
        : SPECIES.map((s) => this.kind(s[spec.detail](), spec.detail === 'far' ? 60000 : 16000, 12));
      return { ...spec, index, kinds, cache: new Map() };
    });
    this.stats = { trees: 0, grass: 0 };
  }

  // A mesh drawn many times, with its own buffer of plant records.
  kind(data, capacity, stride) {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const shape = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, shape);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 3], [2, 2, 6]].forEach(([loc, size, at]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 32, at * 4);
    });
    const records = new Float32Array(capacity * stride);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, records.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < stride / 4; i++) {
      gl.enableVertexAttribArray(3 + i);
      gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, stride * 4, i * 16);
      gl.vertexAttribDivisor(3 + i, 1);
    }
    gl.bindVertexArray(null);
    return { vao, buffer, records, capacity, stride, count: 0, vertices: data.length / 8 };
  }

  // Run the planting pass over a batch of tiles from one ring.
  plant(ring, tiles, slot) {
    const { gl } = this;
    const list = new Float32Array(tiles.length * 2);
    tiles.forEach((t, i) => list.set([t.tx * ring.n, t.tz * ring.n], i * 2));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tiles.length, 1, gl.RG, gl.FLOAT, list);
    bindTarget(gl, this.outTarget);
    const rows = Math.ceil((tiles.length * ring.n * ring.n) / WIDTH);
    gl.viewport(0, 0, WIDTH, rows);
    this.sow.use(this.frame, { uKind: ring.grass ? 1 : 0, uN: ring.n, uCell: ring.cell, uLod: ring.lod, uTiles: this.tileTex });
    fullscreen(gl);
    const attachments = ring.grass ? 4 : 3;
    if (!slot) {
      for (let a = 0; a < attachments; a++) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + a);
        gl.readPixels(0, 0, WIDTH, rows, gl.RGBA, gl.FLOAT, this.read[a]);
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      this.harvest(ring, tiles);
      return;
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, CELLS * 16 * 4, gl.STREAM_READ);
    for (let a = 0; a < attachments; a++) {
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + a);
      gl.readPixels(0, 0, WIDTH, rows, gl.RGBA, gl.FLOAT, a * CELLS * 16);
    }
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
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

  // Keep only the cells where something took.
  harvest(ring, tiles) {
    const per = ring.n * ring.n;
    const [A, B] = this.read;
    const stride = ring.grass ? 16 : 12;
    const attachments = stride / 4;
    tiles.forEach((tile, t) => {
      const counts = ring.kinds.map(() => 0);
      let lo = 1e9, hi = -1e9;
      for (let k = t * per; k < (t + 1) * per; k++) {
        if (A[k * 4 + 3] <= 0) continue;
        counts[ring.grass ? 0 : B[k * 4 + 3] - 1]++;
        lo = Math.min(lo, A[k * 4 + 1]);
        hi = Math.max(hi, A[k * 4 + 1]);
      }
      const data = counts.map((c) => (c ? new Float32Array(c * stride) : null));
      const at = ring.kinds.map(() => 0);
      for (let k = t * per; k < (t + 1) * per; k++) {
        if (A[k * 4 + 3] <= 0) continue;
        const s = ring.grass ? 0 : B[k * 4 + 3] - 1;
        for (let a = 0; a < attachments; a++) data[s].set(this.read[a].subarray(k * 4, k * 4 + 4), at[s] + a * 4);
        at[s] += stride;
      }
      tile.data = data;
      tile.lo = lo;
      tile.hi = hi;
    });
  }

  // Tiles of one ring within reach, planted or not.
  around(ring, cam) {
    const size = ring.n * ring.cell;
    const margin = 50;
    const reach = Math.ceil((ring.outer + margin) / size) + 1;
    const cx = Math.floor(cam[0] / size), cz = Math.floor(cam[2] / size);
    const wanted = [];
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const tx = cx + i, tz = cz + j;
        const x = tx * size, z = tz * size;
        const dx = Math.max(x - cam[0], 0, cam[0] - x - size), dz = Math.max(z - cam[2], 0, cam[2] - z - size);
        const near = Math.hypot(dx, dz);
        if (near > ring.outer + margin) continue;
        const far = Math.hypot(Math.max(Math.abs(x - cam[0]), Math.abs(x + size - cam[0])), Math.max(Math.abs(z - cam[2]), Math.abs(z + size - cam[2])));
        if (far < ring.inner - margin) continue;
        const key = `${tx},${tz}`;
        let tile = ring.cache.get(key);
        if (!tile) {
          tile = { tx, tz, x, z, size, data: null, asked: false };
          ring.cache.set(key, tile);
        }
        tile.seen = this.clock;
        tile.near = near;
        wanted.push(tile);
      }
    }
    return wanted;
  }

  draw(frame, view, planes) {
    const { gl } = this;
    const cam = view.camera.pos;
    this.frame = { uSeed: frame.uSeed, uHeight: frame.uHeight, uClip: frame.uClip };
    this.clock++;
    const opaque = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const viewport = gl.getParameter(gl.VIEWPORT);
    this.collect(view.immediate);
    const low = cam[1] - this.land.surfaceAt(cam[0], cam[2]) < 150;
    const visible = this.rings.map((ring) => (ring.grass && !low ? [] : this.around(ring, cam)));

    // Plant what is missing: everything at once when stepping, else one batch a frame for
    // whichever ring has the gap closest in, measured against its own reach.
    gl.disable(gl.DEPTH_TEST);
    const gaps = this.rings.map((ring, i) => {
      const missing = visible[i].filter((t) => !t.data && (view.immediate || !t.asked)).sort((a, b) => a.near - b.near);
      return { ring, missing, urgency: missing.length ? 1 - missing[0].near / (ring.outer + 60) + Math.min(missing.length, 400) / 4000 : -1 };
    });
    if (view.immediate) {
      for (const { ring, missing } of gaps) {
        const batch = Math.floor(CELLS / (ring.n * ring.n));
        for (let at = 0; at < missing.length; at += batch) this.plant(ring, missing.slice(at, at + batch), null);
      }
    } else {
      const slot = this.slots.find((s) => !s.job);
      // Each ring gets a turn now and then, so none can crowd out the others.
      const turn = gaps[this.clock % gaps.length];
      const pick = this.clock % 2 && turn.missing.length ? turn : gaps.reduce((a, b) => (b.urgency > a.urgency ? b : a));
      if (slot && pick.missing.length) this.plant(pick.ring, pick.missing.slice(0, Math.floor(CELLS / (pick.ring.n * pick.ring.n))), slot);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, opaque);
    gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    gl.enable(gl.DEPTH_TEST);

    this.stats.trees = this.stats.grass = 0;
    this.rings.forEach((ring, i) => {
      for (const kind of ring.kinds) kind.count = 0;
      for (const t of visible[i]) {
        if (!t.data || t.hi < t.lo) continue;
        if (!boxVisible(planes, t.x - cam[0] - 8, t.lo - 3 - cam[1], t.z - cam[2] - 8, t.x + t.size - cam[0] + 8, t.hi + 22 - cam[1], t.z + t.size - cam[2] + 8)) continue;
        t.data.forEach((records, s) => {
          if (!records) return;
          const kind = ring.kinds[s];
          const n = records.length / kind.stride;
          if (kind.count + n > kind.capacity) return;
          kind.records.set(records, kind.count * kind.stride);
          kind.count += n;
        });
      }
      for (const kind of ring.kinds) {
        if (!kind.count) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, kind.buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, kind.records, 0, kind.count * kind.stride);
        const prog = ring.grass ? this.grass : ring.detail === 'near' ? this.nearTree : this.tree;
        prog.use(frame, { uOuter: ring.outer, uInner: ring.inner, uSoft: ring.grass ? 0.7 : 0.45 });
        gl.bindVertexArray(kind.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, kind.vertices, kind.count);
        if (ring.grass) this.stats.grass += kind.count;
        else this.stats.trees += kind.count;
      }
      // Forget patches long out of reach.
      if (this.clock % 120 === 0) for (const [key, t] of ring.cache) if (this.clock - t.seen > 240) ring.cache.delete(key);
    });
    gl.bindVertexArray(null);
  }
}
