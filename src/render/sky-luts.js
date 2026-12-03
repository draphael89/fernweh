// Builds the atmosphere lookup tables: two once, two each frame.
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { TRANSMITTANCE_FS, MULTISCATTER_FS, SKYVIEW_FS, AMBIENT_FS } from '../shaders/atmosphere.js';

export class SkyTables {
  constructor(gl) {
    this.gl = gl;
    const make = (w, h) => {
      const tex = texture(gl, { w, h, format: 'rgba16f' });
      return { tex, target: target(gl, [tex]) };
    };
    this.trans = make(256, 64);
    this.multi = make(32, 32);
    this.view = make(192, 128);
    this.ambient = make(4, 1);
    this.programs = {
      trans: program(gl, 'transmittance', null, TRANSMITTANCE_FS),
      multi: program(gl, 'multiscatter', null, MULTISCATTER_FS),
      view: program(gl, 'skyview', null, SKYVIEW_FS),
      ambient: program(gl, 'ambient', null, AMBIENT_FS),
    };
    this.mie = null;
  }

  get uniforms() {
    return {
      uTransmittance: this.trans.tex,
      uMultiScatter: this.multi.tex,
      uSkyView: this.view.tex,
      uAmbient: this.ambient.tex,
    };
  }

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
}
