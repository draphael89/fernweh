// Frustum-aligned 32x32x32 aerial perspective froxel LUT, updated in two tiny 256x128 passes/frame.
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { FROXEL_W, FROXEL_H, FROXEL_SCATTER_FS, FROXEL_INTEGRATE_FS } from '../shaders/froxels.js';

export class Froxels {
  constructor(gl) {
    this.gl = gl;
    this.scatterProg = program(gl, 'froxel-scatter', null, FROXEL_SCATTER_FS);
    this.integrateProg = program(gl, 'froxel-integrate', null, FROXEL_INTEGRATE_FS);
    this.sliceScatter = texture(gl, { w: FROXEL_W, h: FROXEL_H, format: 'rgba16f', filter: 'nearest' });
    this.sliceTrans = texture(gl, { w: FROXEL_W, h: FROXEL_H, format: 'rgba16f', filter: 'nearest' });
    this.sliceTarget = target(gl, [this.sliceScatter, this.sliceTrans]);
    this.scatter = texture(gl, { w: FROXEL_W, h: FROXEL_H, format: 'rgba16f', filter: 'linear' });
    this.trans = texture(gl, { w: FROXEL_W, h: FROXEL_H, format: 'rgba16f', filter: 'linear' });
    this.outTarget = target(gl, [this.scatter, this.trans]);
    this.uniforms = { uFroxelScatter: this.scatter, uFroxelTrans: this.trans };
  }

  render(frame) {
    const { gl } = this;
    bindTarget(gl, this.sliceTarget);
    this.scatterProg.use(frame);
    fullscreen(gl);
    bindTarget(gl, this.outTarget);
    this.integrateProg.use({ uSliceScatter: this.sliceScatter, uSliceTrans: this.sliceTrans });
    fullscreen(gl);
  }
}
