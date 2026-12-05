// Builds the atmosphere lookup tables: two once, two each frame.
import { program, prelink, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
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
    prelink(gl, [this.programs.trans, this.programs.multi, this.programs.view, this.programs.ambient]);
    this.mie = null;
    this.lastSunY = null;
    this.lastAlt = null;
    this.lastSun = null;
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
    let rebuilt = false;
    // Rebuild the base tables only when the haze changes noticeably.
    if (this.mie === null || Math.abs(this.mie - frame.uMie) > 0.04) {
      this.mie = frame.uMie;
      draw(this.trans, programs.trans, { uMie: frame.uMie });
      draw(this.multi, programs.multi, { uMie: frame.uMie, uTransmittance: this.trans.tex });
      rebuilt = true;
    }
    const alt = Math.max(frame.uCamPos[1], 2);
    const sun = frame.uSunDir;
    const viewDirty = rebuilt || this.lastSunY === null
      || Math.abs(sun[1] - this.lastSunY) > 2e-4
      || Math.abs(alt - this.lastAlt) > Math.max(2, alt * 0.01);
    const base = { uMie: this.mie, uTransmittance: this.trans.tex, uMultiScatter: this.multi.tex, uSunDir: sun, uCamPos: frame.uCamPos };
    if (viewDirty) {
      this.lastSunY = sun[1];
      this.lastAlt = alt;
      draw(this.view, programs.view, base);
    }
    const sunDot = this.lastSun ? sun[0] * this.lastSun[0] + sun[1] * this.lastSun[1] + sun[2] * this.lastSun[2] : -1;
    if (viewDirty || sunDot < 0.999999) {
      this.lastSun = [sun[0], sun[1], sun[2]];
      draw(this.ambient, programs.ambient, { ...base, uSkyView: this.view.tex });
    }
  }
}
