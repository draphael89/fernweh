// Builds the atmosphere lookup tables: transmittance, multi-scatter, sky-view, ambient, aurora, and PMREM cubemap.
import { program, texture, target, bindTarget, fullscreen } from '../gl/gl.js';
import { TRANSMITTANCE_FS, MULTISCATTER_FS, SKYVIEW_FS, AMBIENT_FS, ENV_CUBE_FS } from '../shaders/atmosphere.js';
import { AURORA_LUT_FS } from '../shaders/sky.js';

const ENV_SIZE = 64;

export class SkyTables {
  constructor(gl) {
    this.gl = gl;
    const make = (w, h, wrap = 'clamp') => {
      const tex = texture(gl, { w, h, format: 'rgba16f', wrap });
      return { tex, target: target(gl, [tex]) };
    };
    this.trans = make(256, 64);
    this.multi = make(32, 32);
    this.view = make(192, 128);
    this.ambient = make(4, 1);
    this.aurora = make(256, 128, 'repeat');
    // Clamp V on aurora hemisphere so zenith and horizon do not wrap vertically.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.aurora.tex.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // 64x64x6 mipmapped PMREM environment cubemap for dynamic PBR specular IBL.
    this.env = texture(gl, { w: ENV_SIZE, h: ENV_SIZE, cube: true, format: 'rgba16f', mips: true });
    this.envTargets = [0, 1, 2, 3, 4, 5].map((face) => {
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, this.env.tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('PMREM cubemap framebuffer incomplete');
      return { fb, w: ENV_SIZE, h: ENV_SIZE };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.programs = {
      trans: program(gl, 'transmittance', null, TRANSMITTANCE_FS),
      multi: program(gl, 'multiscatter', null, MULTISCATTER_FS),
      view: program(gl, 'skyview', null, SKYVIEW_FS),
      ambient: program(gl, 'ambient', null, AMBIENT_FS),
      aurora: program(gl, 'aurora-lut', null, AURORA_LUT_FS),
      env: program(gl, 'env-pmrem', null, ENV_CUBE_FS),
    };
    this.mie = null;
    this.auroraFrame = -1;
    this.envReady = false;
    this.envFace = 0;
  }

  get uniforms() {
    return {
      uTransmittance: this.trans.tex,
      uMultiScatter: this.multi.tex,
      uSkyView: this.view.tex,
      uAmbient: this.ambient.tex,
      uAuroraLut: this.aurora.tex,
      uEnvPMREM: this.env,
    };
  }

  update(frame, immediate = false) {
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
    const overcast = frame.uCloud ? frame.uCloud[0] : 0;
    const base = { uMie: this.mie, uTransmittance: this.trans.tex, uMultiScatter: this.multi.tex, uSunDir: frame.uSunDir, uCamPos: frame.uCamPos };
    draw(this.view, programs.view, base);
    draw(this.ambient, programs.ambient, { ...base, uSkyView: this.view.tex, uOvercast: overcast });

    // Time-slice PMREM cubemap updates (1 face/frame live, all 6 on immediate/boot) + mipmap prefilter.
    const envU = {
      ...base, uSkyView: this.view.tex, uSunE: frame.uSunE, uOvercast: overcast,
      uMoonLight: frame.uMoonLight, uNightAmbient: frame.uNightAmbient,
    };
    if (immediate || !this.envReady) {
      for (let f = 0; f < 6; f++) {
        bindTarget(gl, this.envTargets[f]);
        programs.env.use(envU, { uFace: f });
        fullscreen(gl);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.env.tex);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      this.envReady = true;
      this.envFace = 0;
    } else {
      const f = this.envFace;
      this.envFace = (f + 1) % 6;
      bindTarget(gl, this.envTargets[f]);
      programs.env.use(envU, { uFace: f });
      fullscreen(gl);
      if (f === 5) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.env.tex);
        gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      }
    }

    if (frame.uAurora >= 0.01 && (immediate || this.auroraFrame < 0 || (frame.uFrame | 0) % 2 === 0)) {
      this.auroraFrame = frame.uFrame | 0;
      draw(this.aurora, programs.aurora, { uAurora: frame.uAurora, uTime: frame.uTime });
    }
  }
}
