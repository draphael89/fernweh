// One frame, start to finish.
import { program, texture, bindTarget, fullscreen } from '../gl/gl.js';
import { M, frustumPlanes, clamp, smoothstep } from '../core/math.js';
import { TerrainMap } from '../world/terrain-map.js';
import { openWaterAt } from '../world/ice-map.js';
import { nearbyGiantKelp } from '../world/kelp-groves.js';
import { SkyTables } from './sky-luts.js';
import { Ground } from './ground.js';
import { Post } from './post.js';
import { bakeNoise } from './noise-textures.js';
import { COMPOSITE_FS } from '../shaders/composite.js';
import { Clouds } from './clouds.js';
import { Gtao } from './gtao.js';
import { Froxels } from './froxels.js';
import { bakeWaterWaves } from './water-waves.js';
import { Shadows } from './shadows.js';
import { WaterCrossing } from './water-crossing.js';
import { Undersea, prepareReef, waterKey } from './undersea.js';
import { EDITS_ON, UNBOUND } from '../world/edits.js';
import { shock, markedGust } from '../world/shock.js';
import { seaRend, markedSeaRend } from '../world/sea-rend.js';
import { skyRend, markedSkyRend } from '../world/sky-rend.js';
import { TREE_FADE } from './vegetation.js';

const BLANK = new Float32Array(16);
// Under ?unbound=1 (docs/unbound.md) a picture may carry lights that fall on the world
// (view.lights: { count, at, hue }, read by the shared light function in src/shaders/world-lights.js),
// rings that bend the last pass and a frame of two tones (view.distort: { rings, push },
// view.impact: { amount, split, flip, ink, paper }; src/shaders/post.js). A track that adds a
// uniform to a shader of its own sends its value the same way, with no change here: view.uniforms
// goes to every shader of the world with the frame's own, view.final to the last pass (a name a
// shader does not have is passed over). Without the flag none of it is in any shader, and
// nothing here is sent.
const NO_LIGHTS = { uLightCount: 0, uLightAt: new Float32Array(32), uLightHue: new Float32Array(32) };
const NO_RINGS = new Float32Array(16), NO_PUSH = [0, 0, 0, 0], INK = [0.02, 0.02, 0.03], PAPER = [1, 0.98, 0.94];
function unboundFrame(view) {
  const l = view.lights;
  const lights = l && l.count > 0 ? { uLightCount: l.count, uLightAt: l.at, uLightHue: l.hue } : NO_LIGHTS;
  return view.uniforms ? { ...lights, ...view.uniforms } : lights;
}
function unboundFinal(view) {
  const d = view.distort, k = view.impact;
  return {
    uShockRing: d?.rings || NO_RINGS, uShockPush: d?.push || NO_PUSH,
    uImpact: k && k.amount > 0 ? [k.amount, k.split ?? 0.42, k.flip ? 1 : 0, 0] : NO_PUSH,
    uImpactInk: k?.ink || INK, uImpactPaper: k?.paper || PAPER,
    ...view.final,
  };
}
const DRY_KEY = [0, 1, 0, 0];
const FAR = 260000;
const NEAR = 0.6;
export const CLOUD_BASE = 1500;
export const CLOUD_TOP = 3500;

const halton = (i, b) => {
  let f = 1, r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
};

const NO_HOOVES = new Float32Array(16);

export class Renderer {
  // shadows: texels across each sun shadow map (src/render/shadows.js); its own size if not given.
  constructor(gl, seed, { shadows } = {}) {
    this.gl = gl;
    this.seed = seed >>> 0;
    this.land = new TerrainMap(gl, seed);
    this.sky = new SkyTables(gl);
    this.ground = new Ground(gl, this.seed);
    this.ground.carved = this.seed === 42;
    this.post = new Post(gl);
    this.crossing = new WaterCrossing(gl);
    this.noise = bakeNoise(gl, this.seed);
    this.unburnt = texture(gl, { w: 1, h: 1, data: new Uint8Array(4) });
    this.composite = program(gl, 'composite', null, COMPOSITE_FS);
    this.compositeAir = EDITS_ON ? program(gl, 'composite-air', null, markedSkyRend(markedGust(COMPOSITE_FS))) : null;
    this.compositeMarked = EDITS_ON ? program(gl, 'composite-marked', null, markedSkyRend(markedSeaRend(markedGust(COMPOSITE_FS)))) : null;
    this.solids = [];     // drawn into the opaque pass
    this.veils = [];      // drawn over the finished scene, then filtered with it
    this.overlays = [];   // drawn after filtering: small fast things
    this.clouds = new Clouds(gl);
    this.gtao = new Gtao(gl);
    this.froxels = new Froxels(gl);
    this.waveNorm = bakeWaterWaves(gl, this.seed);
    this.shadows = new Shadows(gl, shadows);
    this.frameCount = 0;
    this.prevViewProj = null;
    this.prevCam = null;
    this.maxWidth = 0;
    this.maxHeight = 0;
    this.width = 0;
    this.height = 0;
    this.scale = 1;
    this.stats = { nodes: 0 };
    this.skip = {};       // passes left out, for measuring
    this.probe = null;    // src/core/probe.js, told where each pass begins
  }

  resize(w, h) {
    this.maxWidth = w;
    this.maxHeight = h;
    this.width = w;
    this.height = h;
    this.post.resize(w, h);
    this.clouds.resize(w, h);
    this.gtao.resize(w, h);
    if (this.scale < 1) this.setScale(this.scale);
  }

  // Zero-allocation dynamic resolution: adjusts active viewports without destroying FBOs or TAA history.
  setScale(scale) {
    this.scale = clamp(scale, 0.25, 1);
    if (!this.maxWidth || !this.maxHeight) return;
    this.width = Math.max(16, Math.round(this.maxWidth * this.scale));
    this.height = Math.max(16, Math.round(this.maxHeight * this.scale));
    this.post.setViewport(this.width, this.height);
    this.clouds.setViewport(this.width, this.height);
    this.gtao.setViewport(this.width, this.height);
  }

  resetHistory() {
    this.post.reset = true;
    this.post.adaptReset = true;
    this.clouds.reset = true;
  }

  uniforms(view) {
    const { camera: cam, sky } = view;
    const aspect = (this.maxWidth || this.width) / (this.maxHeight || this.height);
    const tan = Math.tan(cam.fov / 2);
    const k = (this.frameCount % 8) + 1;
    const jitter = [((halton(k, 2) - 0.5) * 2) / this.width, ((halton(k, 3) - 0.5) * 2) / this.height];
    const rot = M.viewRotation(cam.right, cam.up, cam.forward);
    // Underwater sight is short, and a steep wall can cross the eye plane just
    // centimetres away. Let hardware clip those triangles in perspective.
    const proj = M.perspective(cam.fov, aspect, view.submerged ? 0.025 : NEAR, view.submerged ? 2000 : FAR);
    const steady = M.mul(proj, rot);
    const jittered = new Float32Array(proj);
    jittered[8] = -jitter[0];
    jittered[9] = -jitter[1];
    this.steadyViewProj = steady;
    return {
      uSeed: this.seed,
      uCutPlain: this.cutPlain ? 1 : 0,
      uCamPos: cam.pos,
      uCamRight: cam.right, uCamUp: cam.up, uCamFwd: cam.forward,
      uTan: [tan * aspect, tan],
      uJitter: jitter,
      uPixelAngle: (2 * tan) / this.height,
      uViewProj: M.mul(jittered, rot),
      uSteadyViewProj: steady,
      uWaveNorm: this.waveNorm,
      uLogDepth: view.submerged ? 0 : 2 / Math.log2(FAR + 1),
      uSunDir: sky.sun, uMoonDir: sky.moon, uSunE: sky.sunE,
      uWaterKey: view.submerged || view.form === 'dolphin' ? waterKey(sky) : DRY_KEY,
      uMoonLight: sky.moonLight, uNightAmbient: sky.nightAmbient,
      uNight: sky.night, uAurora: sky.aurora, uStarRot: sky.starRot,
      uMie: sky.mie, uMist: sky.mist, uAirScale: sky.airScale,
      uHeight: this.land.height, uShade: this.land.shade, uClip: this.land.clip,
      uWeather: this.noise.weather,
      uCloudBody: this.noise.body, uCloudDetail: this.noise.detail,
      uDetail: this.ground.detail,
      uDetailNrm: this.ground.detailNrm,
      uCloud: [sky.coverage, CLOUD_BASE, CLOUD_TOP, 1],
      uWind: sky.wind,
      uTime: view.time,
      uFrame: this.frameCount % 1024,
      uUvScale: this.post.uvScale,
      uTreeFade: TREE_FADE,
      uBirdPos: view.playerPos || (view.pose && !view.hideBird ? view.pose.pos : [0, -1e5, 0]),
      // The soft mark is only for heights the maps do not reach.
      uBirdShade: view.hideBird || (view.bird?.agl ?? 999) < 30 ? 0 : 1,
      uOrtho: 0,
      uHooves: NO_HOOVES, uBelly: [0, 0, 0, 0], uBellyOn: 0,     // the horse sets these when it stands
      uScorch: view.ground?.scorch || this.unburnt,
      uScorchMap: view.ground?.scorchMap || [0, 0, 0, 0],
      uWet: view.ground?.wet || 0,
      uStorm: view.ground?.storm || 0,
      uMeteor: view.omen?.meteor || 0,
      uOmenSky: view.omen?.sky || [0, 1, 0, 0],
      uVoid: view.omen?.void || 0,
      uCalm: view.omen?.calm || 0,
      uDeep: view.omen?.deep || [0, 0, 0, 0],
      uRainbow: view.sky.rainbow || 0,
      uWalker: view.omen?.walker || [0, 0, 0, 0],
      uMarks: view.marks?.at || BLANK, uMarkSize: view.marks?.size || BLANK,
      ...this.sky.uniforms,
      ...(UNBOUND ? unboundFrame(view) : null),
    };
  }

  clearOpaque() {
    const { gl, post } = this;
    bindTarget(gl, post.opaque.target);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.clearBufferfv(gl.COLOR, 1, [200000, 0, 0, 0]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
  }

  surface(frame, view, planes, { splitAir = false } = {}) {
    const { gl, post } = this;
    const cam = view.camera;
    const probe = this.probe?.on ? this.probe : null;
    Object.assign(frame, this.shadows.uniforms(cam.pos, 0));
    probe?.mark('sky');
    this.sky.update(frame, view.immediate);
    // Whatever has to be planted or posed is made ready once, before anything is drawn.
    probe?.mark('ready');
    for (const s of this.solids) s.makeReady?.(frame, view, planes);
    probe?.mark('shadows');
    Object.assign(frame, this.shadows.render(frame, view, this.solids, { enabled: !this.skip.shadows && !splitAir, immediate: view.immediate }));
    this.insideCloud = this.clouds.measure(frame, view.pose.pos, view.immediate);

    probe?.mark('ground');
    this.clearOpaque();
    this.ground.select(cam.pos, planes);
    this.ground.draw(frame);
    this.stats.nodes = this.ground.count;
    probe?.mark('solids');
    this.solids.forEach((s, i) => { if (!this.skip[`solid${i}`]) s.draw(frame, view, planes); });
    if (view.form === 'dolphin') {
      this.dolphin.draw(frame, view, { uVent: [0, 0, 0, 0], uSeaSparkle: 0 });
    }
    // Small glows that add to what is there, once everything solid is down.
    for (const s of this.solids) s.drawGlow?.(frame, view);
    gl.disable(gl.DEPTH_TEST);

    probe?.mark('gtao');
    const agl = cam.pos[1] - (view.floor ?? 0);
    const runAo = !this.skip.gtao && !splitAir && agl < 340;
    if (runAo) this.gtao.render(frame, post);

    probe?.mark('froxels');
    this.froxels.render(frame);

    probe?.mark('composite');
    bindTarget(gl, post.world.target);
    const useSea = !!(this.compositeMarked && seaRend.active);
    const useAir = !useSea && !!(this.compositeAir && (shock.count || skyRend.active));
    const comp = useSea ? this.compositeMarked : useAir ? this.compositeAir : this.composite;
    comp.use(frame, this.froxels.uniforms,
      useSea || useAir ? shock.uniforms : {},
      useSea ? seaRend.uniforms : {},
      useSea || useAir ? skyRend.uniforms : {},
      {
        uColor: post.opaque.tex, uDist: post.opaque.dist,
        uAoTex: this.gtao.tex, uAoScale: this.gtao.uvScale, uUseAo: runAo ? 1 : 0,
        uWake: view.wake, uWindwardBank: view.windwardBank || [0, 0, 0, 0],
      });
    if (!this.skip.composite) fullscreen(gl);

    probe?.mark('clouds');
    if (!this.skip.clouds) this.clouds.render(frame, view, post, this.froxels);

    probe?.mark('veils');
    bindTarget(gl, post.scene.target);
    if (!splitAir) for (const v of this.veils) v.draw(frame, view, post.world.dist, planes);
    gl.disable(gl.BLEND);
  }

  prepareOceanApproach(view) {
    if (this.undersea || this.reefApproach || !view.playing || view.form !== 'bird') return;
    const { pos, pitch, yaw } = view.pose;
    if (pos[1] < 0 || pos[1] > 105 || pitch > -.09) return;
    const speed = view.bird.speed, descent = -Math.sin(pitch) * speed;
    if (descent < 3 || pos[1] > descent * 2.6) return;
    const ahead = pos[1] / descent * Math.cos(pitch) * speed;
    const x = pos[0] + Math.sin(yaw) * ahead, z = pos[2] - Math.cos(yaw) * ahead;
    if (this.land.heightAt(x, z) >= -3 || !openWaterAt(this.land, x, z)) return;
    this.crossing.prepare(view.time);
    for (const solid of this.solids) solid.prepareUnderwater?.();
    const hasKelp = nearbyGiantKelp(this.seed, x, z, this.land).length > 0;
    this.reefApproach = prepareReef(this.gl, hasKelp);
  }

  sea(frame, view, planes) {
    const { gl, land, post } = this;
    if (this.probe?.on) this.probe.mark('undersea');
    frame.uSplit ??= [0, 0, 1];
    frame.uDryView ??= this.unburnt;
    frame.uDryDist ??= this.unburnt;
    if (!this.undersea) {
      this.undersea = new Undersea(gl, this.seed, land, this.crossing.waterColumn, this.reefApproach);
      this.reefApproach = null;
      this.crossing.waterColumn = () => this.undersea.water;
    }
    this.undersea.updateSurfaceSky(frame, this.sky);
    this.insideCloud = 0;
    this.clearOpaque();
    this.undersea.draw(frame, view);
    for (const solid of this.solids) solid.drawUnderwater?.(frame, view, planes, this.undersea.ventUniforms);
    frame.uSeaSparkle = this.dolphinWake.bloom.flukeLight(view.time);
    const showDolphin = !view.form || view.form === 'dolphin';
    if (showDolphin) this.dolphin.draw(frame, view, this.undersea.ventUniforms);
    gl.disable(gl.DEPTH_TEST);
    this.undersea.composite(frame, post, showDolphin ? (light) => this.dolphin.draw(light, view) : null);
    bindTarget(gl, post.scene.target);
    this.dolphinWake.draw(frame, post.world.dist);
  }

  render(view) {
    const { gl, post, land } = this;
    const cam = view.camera;
    const probe = this.probe?.on ? this.probe : null;
    probe?.mark('land');
    land.update(cam.pos[0], cam.pos[2], view.sky.key, { immediate: view.immediate });
    this.prepareOceanApproach(view);
    const frame = this.uniforms(view);
    Object.assign(frame, this.crossing.update(frame, view.crossings, view.calm));
    frame.uCamDelta = this.prevCam ? [cam.pos[0] - this.prevCam[0], cam.pos[1] - this.prevCam[1], cam.pos[2] - this.prevCam[2]] : [0, 0, 0];
    frame.uPrevViewProj = this.prevViewProj || this.steadyViewProj;
    const planes = frustumPlanes(this.steadyViewProj);
    if (this.submerged !== view.submerged) {
      this.resetHistory();
      this.submerged = view.submerged;
    }
    const eyeY = cam.pos[1];
    const approaching = view.form === 'dolphin' && view.bird?.surfacing && view.pose.pos[1] > -4.5;
    const nearImpact = view.crossings?.some(e => view.time-e.time < 1.8 &&
      Math.hypot(cam.pos[0]-e.pos[0], cam.pos[2]-e.pos[2]) < 21);
    const split = Math.abs(eyeY) < .62 && (approaching || nearImpact);
    if (split) {
      // Both passes share the eye orientation. Each origin remains just on its
      // own side of the interface, even when the pupil straddles a wave.
      const cameraIn = air => ({ ...cam, pos: [cam.pos[0],
        air ? Math.max(.016, eyeY) : Math.min(-.016, eyeY), cam.pos[2]] });
      const airView = { ...view, camera: cameraIn(true), submerged: false };
      const airFrame = { ...frame, ...this.uniforms(airView) };
      const airPlanes = frustumPlanes(this.steadyViewProj);
      this.surface(airFrame, airView, airPlanes, { splitAir: true });
      const air = this.crossing.captureAir(post);
      const wetView = { ...view, camera: cameraIn(false), submerged: true };
      const wetFrame = { ...frame, ...this.uniforms(wetView),
        uSplit: [1, eyeY, view.sky.exposure * (view.exposureBias ?? 1)],
        uDryView: air.color, uDryDist: air.dist };
      this.sea(wetFrame, wetView, planes);
      this.resetHistory();
    } else if (view.submerged) {
      this.sea(frame, view, planes);
    } else {
      this.surface(frame, view, planes);
    }

    this.crossing.draw(frame, post.world);

    probe?.mark('steady');
    post.resolve({
      uCamRight: cam.right, uCamUp: cam.up, uCamFwd: cam.forward,
      uTan: frame.uTan, uJitter: frame.uJitter,
      uCamDelta: frame.uCamDelta,
      uPrevViewProj: frame.uPrevViewProj,
    });

    probe?.mark('overlays');
    if (!view.submerged && this.overlays.length) {
      view.insideCloud = this.insideCloud;
      const still = { ...frame, uViewProj: this.steadyViewProj };
      post.overlay(() => {
        for (const o of this.overlays) o.draw(still, view, post.world.dist, planes);
        gl.disable(gl.BLEND);
      });
    }

    // Where the key light sits on screen, for shafts.
    const d = view.sky.sun;
    const z = d[0] * cam.forward[0] + d[1] * cam.forward[1] + d[2] * cam.forward[2];
    const x = d[0] * cam.right[0] + d[1] * cam.right[1] + d[2] * cam.right[2];
    const y = d[0] * cam.up[0] + d[1] * cam.up[1] + d[2] * cam.up[2];
    const sunUv = z > 0.05 ? [x / z / frame.uTan[0] / 2 + 0.5, y / z / frame.uTan[1] / 2 + 0.5] : [0.5, 0.5];
    const off = Math.hypot(sunUv[0] - 0.5, sunUv[1] - 0.5);
    const shaft = z > 0.05 ? clamp((1.35 - off) / 0.7) * clamp((d[1] + 0.03) / 0.08) * (0.10 + view.sky.low * 0.16) : 0;

    // Where a run on hooves is heading, on the screen: the picture bends round that point.
    // Heading out of the frame, the bend lets go.
    const run = view.warp;
    const bend = { warp: 0, warpAt: null, ripple: null, heat: run?.heat || 0 };
    if (run && (run.amount > 0.002 || run.ripple[2] > 0.002)) {
      const t = run.toward, rx = t[0] - cam.pos[0], ry = t[1] - cam.pos[1], rz = t[2] - cam.pos[2];
      const ahead = rx * cam.forward[0] + ry * cam.forward[1] + rz * cam.forward[2];
      if (ahead > 1) {
        const u = (rx * cam.right[0] + ry * cam.right[1] + rz * cam.right[2]) / ahead / frame.uTan[0] / 2 + 0.5;
        const v = (rx * cam.up[0] + ry * cam.up[1] + rz * cam.up[2]) / ahead / frame.uTan[1] / 2 + 0.5;
        const hold = 1 - smoothstep(0.38, 0.7, Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)));
        if (hold > 0) {
          bend.warp = run.amount * hold;
          bend.warpAt = [clamp(u, 0.12, 0.88), clamp(v, 0.12, 0.88)];
          bend.ripple = [run.ripple[0], run.ripple[1], run.ripple[2] * hold];
        }
      }
    }
    this.bend = bend;      // kept for judging

    probe?.mark('present');
    post.present({
      ...bend,
      sunUv, shaftAmount: view.submerged ? 0 : shaft,
      exposure: view.submerged || split ? 1 : view.sky.exposure * (view.exposureBias ?? 1),
      rush: view.rush ?? 0, fade: view.fade ?? 1, flash: view.flash ?? 0,
      night: view.sky.night, frame: this.frameCount % 1024, time: view.time,
      immediate: !!view.immediate,
      dread: view.omen?.dread || 0, caught: view.caught || 0,
      extra: UNBOUND ? unboundFinal(view) : null,
    });

    probe?.mark(null);
    this.prevViewProj = this.steadyViewProj;
    this.prevCam = [...cam.pos];
    this.frameCount++;
  }
}
