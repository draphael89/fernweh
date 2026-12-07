import { generateMips, mesh, program, stageProgram, texture } from '../gl/gl.js';
import { LANTERNFISH_FINS, LANTERNFISH_FS } from '../shaders/lanternfish.js';
import { SHOAL_VS } from '../shaders/shoals.js';
import { FEEDING_VS } from '../shaders/vent-current.js';
import { createLazyAsset } from './lazy-asset.js';

async function scaleMap(gl) {
  const response = await fetch(new URL('../../assets/lanternfish-scales.png', import.meta.url));
  if (!response.ok) throw new Error(`Could not fetch the scale map (HTTP ${response.status})`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', imageOrientation: 'flipY' });
  try {
    const map = texture(gl, { w: image.width, h: image.height, mips: true });
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
    generateMips(gl, map);
    return map;
  } finally {
    image.close();
  }
}

function replaceMesh(gl, group, form) {
  // The stream and its GPU instance attributes keep the same layout. Upload the
  // current ranks and escapes as well, in case the fetch completed mid-turn.
  return mesh(gl, [
    { loc: 0, size: 3, data: form.position },
    { loc: 1, size: 4, data: form.paint },
    { loc: 2, size: 4, data: group.place, dynamic: true, divisor: 1 },
    { loc: 3, size: 4, data: group.shape, dynamic: true, divisor: 1 },
    { loc: 4, size: 3, data: form.normal },
    { loc: 5, size: 4, data: group.strokes, dynamic: true, divisor: 1 },
  ], form.index);
}

function closeFeedingRow(knots, row, frame) {
  // FEEDING_VS staggers each of this rank's fourteen individuals over .082 of
  // the current. Its midpoint is a good LOD centre, including the wrap upstream.
  const t = row * .25 + .041 - frame.uTime * .014;
  const segment = (t - Math.floor(t)) * (knots.length / 3 - 1);
  const i = 3 * Math.floor(segment), mix = segment % 1;
  let squared = 0;
  for (let axis = 0; axis < 3; axis++) {
    const p = knots[i + axis] + (knots[i + 3 + axis] - knots[i + axis]) * mix;
    squared += (p - frame.uCamPos[axis]) ** 2;
  }
  return squared < 24 * 24;
}

export class Lanternfish {
  constructor(gl) {
    this.gl = gl;
    this.active = false;
    this.nearFeeding = [];
    this.asset = createLazyAsset({
      label: 'the lanternfish',
      retryDelay: 15,
      stage: () => {
        this.body = stageProgram(gl, 'firebrow-lanternfish', SHOAL_VS, LANTERNFISH_FS);
        this.fins = stageProgram(gl, 'firebrow-fins', SHOAL_VS, LANTERNFISH_FINS);
      },
      // If an optional material or mesh is unavailable, the procedural animals
      // continue swimming and the next request can replace them in place.
      load: async (sea) => {
        const { loadLanternfish } = await import('./lanternfish-mesh.js');
        const forms = await loadLanternfish();
        const map = await scaleMap(gl);
        return { forms, map, sea };
      },
      onReady: ({ forms, map, sea }) => {
        const { lanternfish: near, lanternfishFar: far } = sea.groups;
        const paint = this.body();
        const models = [replaceMesh(gl, near, forms[0]), replaceMesh(gl, far, forms[1])];
        [near, far].forEach((group, i) => {
          group.model.destroy();
          group.model = models[i];
          group.paint = paint;
        });
        near.opaqueCount = forms[0].opaqueCount;
        sea.shoalUniforms.uScales = map;
        this.active = true;
      },
    });
  }

  get ready() { return this.asset.promise; }

  update(frame, sea) {
    this.nearFeeding.length = 0;
    const { lanternfish: near, lanternfishFar: far } = sea.groups;
    if (!near.n && !far.n && !sea.visibleCurrents.length) return;
    this.asset.ensure(frame.uTime, sea);
  }

  drawFeeding(frame, sea, current) {
    const gl = this.gl;
    this.feeding ??= program(gl, 'firebrow-vent-school', FEEDING_VS, LANTERNFISH_FS);
    let nearMask = 0;
    for (let row = 0; row < 4; row++) if (closeFeedingRow(current.knots, row, frame)) nearMask |= 1 << row;
    let row = 0;
    while (row < 4) {
      const first = row++, near = (nearMask >> first) & 1;
      while (row < 4 && ((nearMask >> row) & 1) === near) row++;
      const count = 14 * (row - first);
      const uniforms = { uCurrent: current.knots, uFirstFish: 14 * first };
      this.feeding.use(frame, sea.ventUniforms, sea.shoalUniforms, uniforms);
      const group = near ? sea.groups.lanternfish : sea.groups.lanternfishFar;
      group.model.draw(count, gl.TRIANGLES, group.opaqueCount);
      if (near) this.nearFeeding.push({ uniforms, count });
    }
  }

  drawFins(frame, sea, water) {
    if (!this.active) return;
    const gl = this.gl, group = sea.groups.lanternfish;
    const elements = group.model.count - group.opaqueCount;
    if (!elements || (!group.n && !this.nearFeeding.length)) return;
    const material = { uKind: 21, uWaterDist: water.dist };
    gl.bindVertexArray(group.model.vao);
    if (group.n) {
      this.fins().use(frame, sea.shoalUniforms, sea.ventUniforms, material);
      gl.drawElementsInstanced(gl.TRIANGLES, elements, gl.UNSIGNED_INT, group.opaqueCount * 4, group.n);
    }
    for (const { uniforms, count } of this.nearFeeding) {
      this.feedingFins ??= program(gl, 'firebrow-vent-fins', FEEDING_VS, LANTERNFISH_FINS);
      this.feedingFins.use(frame, sea.shoalUniforms, sea.ventUniforms, material, uniforms);
      gl.drawElementsInstanced(gl.TRIANGLES, elements, gl.UNSIGNED_INT, group.opaqueCount * 4, count);
    }
    gl.bindVertexArray(null);
  }
}
