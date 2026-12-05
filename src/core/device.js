// Device capability detection and adaptive quality tier configuration.
// Desktop remains strictly on the 'desktop' tier with full ultra settings.
// Mobile devices select 'mobile' tier (~1.0 MP pixel budget, 1.5x DPR cap,
// scaled clipmaps/shadows/clouds/grass). Supports ?tier=mobile|desktop.

export function isLikelyMobile(params = new URLSearchParams(location.search)) {
  const override = params.get('tier');
  if (override === 'mobile') return true;
  if (override === 'desktop') return false;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const hasTouch = (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0) || 'ontouchstart' in window;
  const minDim = Math.min(innerWidth || 1280, innerHeight || 720);
  const maxDim = Math.max(innerWidth || 1280, innerHeight || 720);
  const mobileViewport = minDim <= 600 && maxDim <= 1024;
  const uaMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return !!(coarse || uaMobile || (hasTouch && mobileViewport));
}

export function detectDevice(gl, params = new URLSearchParams(location.search)) {
  const override = params.get('tier');
  const maxTex = gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : 16384;
  let mobile = isLikelyMobile(params);
  if (override !== 'desktop' && override !== 'mobile' && maxTex > 0 && maxTex <= 4096) {
    mobile = true;
  }

  if (mobile) {
    return Object.freeze({
      tier: 'mobile',
      isMobile: true,
      maxTextureSize: maxTex,
      pixelBudget: 1000000,
      dprCap: 1.5,
      terrainSize: 512,
      terrainTexel0: 4,
      terrainSnap: 32,
      shadowSize: 1024,
      shadowCascades: 2,
      shadowFormat: 'depth24',
      cloudScale: 4,
      grassFineOuter: 14,
      grassCoarseInner: 10,
      grassCoarseOuter: 68,
      grassCoarseMargin: 28,
      grassFineCap: 8192,
      grassCoarseCap: 20480,
      farTreeCap: 24576,
      smoothPlant: false,
      sleeperStep: 7.4,
      sleeperTrees: 900,
    });
  }

  return Object.freeze({
    tier: 'desktop',
    isMobile: false,
    maxTextureSize: maxTex,
    pixelBudget: 2560 * 1440 * 0.9,
    dprCap: Infinity,
    terrainSize: 1024,
    terrainTexel0: 2,
    terrainSnap: 64,
    shadowSize: 2048,
    shadowCascades: 3,
    shadowFormat: 'depth32f',
    cloudScale: 2,
    grassFineOuter: 20,
    grassCoarseInner: 14,
    grassCoarseOuter: 130,
    grassCoarseMargin: 50,
    grassFineCap: 16384,
    grassCoarseCap: 56000,
    farTreeCap: 40000,
    smoothPlant: false,
    sleeperStep: 4.4,
    sleeperTrees: 1500,
  });
}

export function computeCanvasSize(device, cssW, cssH, dpr, quality) {
  const w = Math.max(cssW, 16);
  const h = Math.max(cssH, 16);
  const cappedDpr = Math.min(dpr || 1, device.dprCap);
  const ratio = Math.min(cappedDpr, Math.sqrt(device.pixelBudget / (w * h))) * quality;
  return [Math.max(16, Math.round(w * ratio)), Math.max(16, Math.round(h * ratio))];
}
