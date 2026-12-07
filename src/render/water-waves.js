// Boot-baked 256x256x2 seamless tiling ocean wave normal, crest-foam and height maps.
// Layer 0: broad ocean swell & directional wind waves. Layer 1: medium chop & crisp capillary ripples.
// Channels: rg = slope normal.xz * 0.5 + 0.5, b = crest whitecap foam mask, a = normalized height.
import { program, texture, target, destroyTarget, bindTarget, fullscreen, generateMips } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';

const SIZE = 256;

const WAVE_BAKE_FS = `
${COMMON}
uniform int uLayer;
out vec4 oColor;

// Sum of periodic integer-frequency Gerstner-like directional waves so the tile wraps with zero seam.
void evalWaves(vec2 uv, out float h, out vec2 grad, out float crest) {
  h = 0.0;
  grad = vec2(0.0);
  crest = 0.0;
  // 14 directional wave components with integer (kx, ky) wave numbers on [0, 1]^2.
  const vec2 K0[14] = vec2[14](
    vec2(1.0, 0.0), vec2(1.0, 1.0), vec2(2.0, -1.0), vec2(2.0, 1.0),
    vec2(3.0, 0.0), vec2(3.0, -2.0), vec2(1.0, 3.0), vec2(4.0, 1.0),
    vec2(4.0, -3.0), vec2(2.0, 5.0), vec2(5.0, 2.0), vec2(6.0, -1.0),
    vec2(3.0, 6.0), vec2(7.0, -4.0)
  );
  const vec2 K1[14] = vec2[14](
    vec2(2.0, 1.0), vec2(3.0, -2.0), vec2(4.0, 1.0), vec2(3.0, 4.0),
    vec2(5.0, -3.0), vec2(6.0, 2.0), vec2(2.0, 7.0), vec2(7.0, -4.0),
    vec2(8.0, 3.0), vec2(5.0, 8.0), vec2(9.0, -5.0), vec2(11.0, 4.0),
    vec2(7.0, 11.0), vec2(13.0, -6.0)
  );
  for (int i = 0; i < 14; i++) {
    vec2 k = uLayer == 0 ? K0[i] : K1[i];
    float kLen = length(k);
    float phase = hash12(ivec2(i * 13 + uLayer * 53, i * 7 + 19), 901u) * TAU;
    float amp = (uLayer == 0 ? 0.24 : 0.16) / pow(kLen, 1.15);
    float ang = dot(k, uv) * TAU + phase;
    // Slight trochoidal sharpening toward wave crests.
    float s = sin(ang);
    float c = cos(ang);
    float sharp = 0.28 * s;
    float w = s + 0.22 * sin(ang * 2.0 - 0.3);
    h += amp * w;
    vec2 dAng = k * TAU;
    grad += dAng * amp * (c + 0.44 * cos(ang * 2.0 - 0.3)) * 0.015;
    crest += max(sharp, 0.0) * amp * kLen;
  }
}

void main() {
  vec2 uv = gl_FragCoord.xy / ${SIZE}.0;
  float h, crest;
  vec2 grad;
  evalWaves(uv, h, grad, crest);
  vec2 encN = clamp(grad * 0.5 + 0.5, 0.0, 1.0);
  float foam = smoothstep(0.18, 0.52, crest);
  oColor = vec4(encN, foam, clamp(h * 0.5 + 0.5, 0.0, 1.0));
}`;

export function bakeWaterWaves(gl, seed) {
  const prog = program(gl, 'wave-bake', null, WAVE_BAKE_FS);
  const tex = texture(gl, { w: SIZE, h: SIZE, d: 2, array: true, format: 'rgba8', wrap: 'repeat', mips: true });
  for (let layer = 0; layer < 2; layer++) {
    const t = target(gl, [[tex, layer]]);
    bindTarget(gl, t);
    prog.use({ uSeed: seed >>> 0, uLayer: layer });
    fullscreen(gl);
    destroyTarget(gl, t);
  }
  prog.destroy();
  generateMips(gl, tex);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) {
    gl.bindTexture(tex.target, tex.tex);
    gl.texParameterf(tex.target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
  return tex;
}
