// Boot-baked 512x512x6 foliage cutout atlas replacing per-fragment procedural loops.
// Each layer packs 4 spray variations in a 2x2 quadrant layout (256x256 each with 2% border padding).
// Channels: r = anti-aliased alpha, g = encoded vein (0 = twig/midrib, 0.15..1.0 = blade vein),
// b = tangent normal X, a = tangent normal Y. Includes silhouette edge dilation & coverage-preserving mips.
import { program, texture, target, destroyTarget, destroyTexture, bindTarget, fullscreen } from '../gl/gl.js';
import { COMMON } from '../shaders/common.js';
import { CUTS_GLSL } from '../shaders/plants.js';

const ATLAS_SIZE = 512;
const LAYERS = 6; // 0: leafSpray, 1: needleSpray, 2: frondCut, 3: fernCut, 4: petalCut, 5: seedCut
const MAX_MIP = 4; // 512 -> 256 -> 128 -> 64 -> 32 (16px/quadrant min prevents cross-quadrant bleed)

const BAKE_FS = `
${COMMON}
${CUTS_GLSL}
uniform int uLayer;
out vec4 oColor;

float evalShape(vec2 uv, out float vein) {
  vein = 0.5;
  if (uLayer == 0) return leafSpray(uv, vein);
  if (uLayer == 1) return needleSpray(uv, vein);
  if (uLayer == 2) return frondCut(uv, vein);
  if (uLayer == 3) return fernCut(uv, vein);
  if (uLayer == 4) { vein = uv.y; return petalCut(uv); }
  vein = uv.y;
  return seedCut(uv);
}

// Convert local quadrant UV [0,1] into padded card UV so shapes stay clear of quadrant borders.
bool toCardUv(vec2 qUv, float varId, out vec2 cardUv) {
  vec2 c = (qUv - 0.02) / 0.96;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0) {
    cardUv = vec2(0.0);
    return false;
  }
  cardUv = vec2(varId + clamp(c.x, 0.0, 0.9999), c.y);
  return true;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 quad = floor(px / 256.0);
  float varId = quad.x + quad.y * 2.0;
  vec2 localPx = mod(px, 256.0);

  // 2x2 rotated-grid supersampling for silky anti-aliased silhouettes and needles.
  const vec2 OFF[4] = vec2[4](
    vec2(-0.375, -0.125), vec2(0.125, -0.375),
    vec2(0.375,  0.125),  vec2(-0.125, 0.375)
  );
  float alphaSum = 0.0, veinSum = 0.0, twigSum = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 qUv = (localPx + OFF[i]) / 256.0;
    vec2 cardUv;
    if (!toCardUv(qUv, varId, cardUv)) continue;
    float v;
    float a = evalShape(cardUv, v);
    if (a > 0.5) {
      alphaSum += 1.0;
      if (v < 0.0) twigSum += 1.0;
      else veinSum += clamp(v, 0.0, 1.2);
    }
  }
  float alpha = alphaSum * 0.25;
  if (alpha <= 0.001) {
    oColor = vec4(0.0, 0.5, 0.5, 0.5);
    return;
  }
  float twigFrac = twigSum / alphaSum;
  float avgVein = alphaSum > twigSum ? veinSum / (alphaSum - twigSum) : 0.0;
  float encVein = mix(clamp(0.15 + avgVein * 0.7, 0.15, 1.0), 0.0, smoothstep(0.3, 0.7, twigFrac));

  // Analytical tangent normal from vein height slope inside the quadrant.
  float e = 1.5 / 256.0;
  vec2 cUv, xUv, yUv;
  float vc = avgVein, vx = avgVein, vy = avgVein;
  if (toCardUv(localPx / 256.0, varId, cUv)) { float t; evalShape(cUv, t); vc = max(t, 0.0); }
  if (toCardUv(localPx / 256.0 + vec2(e, 0.0), varId, xUv)) { float t; if (evalShape(xUv, t) > 0.5) vx = max(t, 0.0); }
  if (toCardUv(localPx / 256.0 + vec2(0.0, e), varId, yUv)) { float t; if (evalShape(yUv, t) > 0.5) vy = max(t, 0.0); }
  vec2 nrm = clamp(0.5 + vec2(vc - vx, vc - vy) * 1.4, 0.0, 1.0);
  oColor = vec4(alpha, encVein, nrm.x, nrm.y);
}`;

// Two-pass silhouette dilation: copies vein & tangent normal into transparent neighbors so bilinear
// filtering never pulls false dark/twig fringes along needle or leaf boundaries.
const DILATE_FS = `
uniform sampler2D uSrc;
out vec4 oColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uSrc, p, 0);
  if (c.r > 0.01) { oColor = c; return; }
  ivec2 qMin = (p / 256) * 256;
  ivec2 qMax = qMin + ivec2(255);
  vec3 acc = vec3(0.0);
  float w = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    ivec2 np = clamp(p + ivec2(i, j), qMin, qMax);
    vec4 s = texelFetch(uSrc, np, 0);
    if (s.r > 0.05) {
      float wt = (i == 0 || j == 0) ? 1.0 : 0.707;
      acc += s.gba * wt;
      w += wt;
    }
  }
  oColor = w > 0.0 ? vec4(0.0, acc / w) : c;
}`;

// Coverage-preserving mip downsample: preserves crisp pine needles and leaf fullness at 20..55 m.
const MIP_FS = `
uniform sampler2D uSrc;
out vec4 oColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  vec4 s0 = texelFetch(uSrc, p, 0);
  vec4 s1 = texelFetch(uSrc, p + ivec2(1, 0), 0);
  vec4 s2 = texelFetch(uSrc, p + ivec2(0, 1), 0);
  vec4 s3 = texelFetch(uSrc, p + ivec2(1, 1), 0);
  float aSum = s0.r + s1.r + s2.r + s3.r;
  float aMax = max(max(s0.r, s1.r), max(s2.r, s3.r));
  float aAvg = aSum * 0.25;
  float alpha = aSum > 0.001 ? clamp(aAvg * 1.18 + aMax * 0.14, 0.0, 1.0) : 0.0;
  vec3 gba = aSum > 0.001
    ? (s0.gba * s0.r + s1.gba * s1.r + s2.gba * s2.r + s3.gba * s3.r) / aSum
    : (s0.gba + s1.gba + s2.gba + s3.gba) * 0.25;
  oColor = vec4(alpha, gba);
}`;

const COPY_FS = `
uniform sampler2D uSrc;
out vec4 oColor;
void main() {
  oColor = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0);
}`;

export function bakeFoliageAtlas(gl) {
  const bakeProg = program(gl, 'foliage-bake', null, BAKE_FS);
  const dilateProg = program(gl, 'foliage-dilate', null, DILATE_FS);
  const mipProg = program(gl, 'foliage-mip', null, MIP_FS);
  const copyProg = program(gl, 'foliage-copy', null, COPY_FS);

  const atlas = texture(gl, { w: ATLAS_SIZE, h: ATLAS_SIZE, d: LAYERS, array: true, format: 'rgba8', mips: true });
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlas.tex);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, MAX_MIP);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);

  const scratchA = texture(gl, { w: ATLAS_SIZE, h: ATLAS_SIZE, format: 'rgba8', filter: 'nearest' });
  const scratchB = texture(gl, { w: ATLAS_SIZE, h: ATLAS_SIZE, format: 'rgba8', filter: 'nearest' });
  const tA = target(gl, [scratchA]);
  const tB = target(gl, [scratchB]);

  const mipScratch = [];
  for (let m = 1; m <= MAX_MIP; m++) {
    const s = ATLAS_SIZE >> m;
    const t = texture(gl, { w: s, h: s, format: 'rgba8', filter: 'nearest' });
    mipScratch.push({ size: s, tex: t, tgt: target(gl, [t]) });
  }

  const fbo = gl.createFramebuffer();
  for (let layer = 0; layer < LAYERS; layer++) {
    // 1. Supersampled procedural bake into scratchA
    bindTarget(gl, tA);
    bakeProg.use({ uLayer: layer });
    fullscreen(gl);

    // 2. Two passes of silhouette dilation (A -> B -> A)
    bindTarget(gl, tB);
    dilateProg.use({ uSrc: scratchA });
    fullscreen(gl);
    bindTarget(gl, tA);
    dilateProg.use({ uSrc: scratchB });
    fullscreen(gl);

    // 3. Copy mip 0 into atlas layer
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, atlas.tex, 0, layer);
    gl.viewport(0, 0, ATLAS_SIZE, ATLAS_SIZE);
    copyProg.use({ uSrc: scratchA });
    fullscreen(gl);

    // 4. Coverage-preserving mip chain 1..MAX_MIP
    let prev = scratchA;
    for (let m = 1; m <= MAX_MIP; m++) {
      const ms = mipScratch[m - 1];
      bindTarget(gl, ms.tgt);
      mipProg.use({ uSrc: prev });
      fullscreen(gl);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, atlas.tex, m, layer);
      gl.viewport(0, 0, ms.size, ms.size);
      copyProg.use({ uSrc: ms.tex });
      fullscreen(gl);
      prev = ms.tex;
    }
  }

  bindTarget(gl, null);
  gl.deleteFramebuffer(fbo);
  destroyTarget(gl, tA);
  destroyTarget(gl, tB);
  destroyTexture(gl, scratchA);
  destroyTexture(gl, scratchB);
  for (const ms of mipScratch) {
    destroyTarget(gl, ms.tgt);
    destroyTexture(gl, ms.tex);
  }
  bakeProg.destroy();
  dilateProg.destroy();
  mipProg.destroy();
  copyProg.destroy();
  return atlas;
}
