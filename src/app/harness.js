// @ts-check
// Deterministic test, capture, profiling, and inspection harness mounted at window.__fernweh.
import { STEP } from '../core/loop.js';
import { dominantBiome } from '../world/biomes.js';

/**
 * @param {{
 *   gl: WebGL2RenderingContext,
 *   canvas: HTMLCanvasElement,
 *   seed: number,
 *   loop: import('../types/core.d.ts').Loop,
 *   probe: any,
 *   land: any,
 *   renderer: any,
 *   flight: any,
 *   clock: any,
 *   wonders: any,
 *   ui: any,
 *   plants: any,
 *   living: any,
 *   traveller: any,
 *   mystery: any,
 *   input: any,
 *   pace: { resizes: number },
 *   debug: Record<string, any>,
 *   getMode: () => string,
 *   setModeRaw: (next: string) => void,
 *   getQuality: () => number,
 *   getHunt: () => any,
 *   update: (dt: number) => void,
 *   draw: (alpha: number, dt: number, immediate?: boolean) => void,
 *   hud: () => void,
 *   goTo: (to: any) => void,
 *   stand: (at?: any) => void,
 *   invite: () => Promise<any>,
 *   setPhoto: (on: boolean) => void,
 *   begin: (inSea?: boolean) => void,
 *   openSheet: (next: any, resumePointer?: boolean) => void,
 * }} deps
 */
export function createHarness({
  gl, canvas, seed, loop, probe, land, renderer, flight, clock, wonders, ui, plants,
  living, traveller, mystery, input, pace, debug, getMode, setModeRaw, getQuality,
  getHunt, update, draw, hud, goTo, stand, invite, setPhoto, begin, openSheet,
}) {
  return {
    ready: false,
    get hunt() { return getHunt()?.debug; },
    info() {
      const me = traveller.body();
      const b = me.form === 'dolphin' ? me : flight.state;
      const here = land.infoAt(me.pos[0], me.pos[2]);
      let near = 0;
      living.life.near(me.x, me.z, 400, (/** @type {any} */ c) => { if (c.alive) near++; });
      return {
        visit: mystery.phase, attention: Number(mystery.attention.toFixed(2)), read: mystery.read.length,
        form: traveller.form, depth: Math.round(me.depth || 0), body: me.pos.map((/** @type {number} */ v) => Math.round(v)), creatures: living.life.creatures.length, near,
        counts: { ...living.life.counts }, weather: living.weather.phase, fires: living.fire.burning.length, tales: living.stories.length,
        mode: getMode(), seed, tick: loop.tick, hours: Number(clock.hours.toFixed(3)),
        pos: b.pos.map((/** @type {number} */ v) => Math.round(v)), yaw: Number(b.yaw.toFixed(2)), pitch: Number(b.pitch.toFixed(2)),
        speed: Math.round(b.speed), agl: Math.round(b.agl), biome: dominantBiome(here.temp, here.moist),
        found: Object.keys(wonders.found), nodes: renderer.stats.nodes, trees: plants.stats.trees, grass: plants.stats.grass,
        cloud: Number((renderer.insideCloud || 0).toFixed(2)), size: [renderer.width, renderer.height], quality: Number(getQuality().toFixed(2)), resizes: pace.resizes,
      };
    },
    /** @param {number} [n] */
    step: (n = 1) => loop.step(n),
    // Ticks without drawing, for judges that only watch the simulation.
    /** @param {number} [n] */
    tick(n = 1) {
      loop.pause(true);
      for (let i = 0; i < n; i++) update(STEP);
    },
    // One frame as live play draws it (two ticks, then a draw that waits for nothing), for timing.
    frame() {
      loop.pause(true);
      update(STEP);
      update(STEP);
      draw(1, STEP * 2, false);
    },
    /** @param {boolean} [on] */
    pause: (on = true) => loop.pause(on),
    /** @param {number} [settle] */
    capture(settle = 24) {
      loop.pause(true);
      for (let i = 0; i < settle; i++) draw(1, STEP);
      if (getMode() === 'fly') hud();
      return canvas.toDataURL('image/png');
    },
    /** @param {number} hours */
    setTime(hours) {
      clock.hours = hours;
      land.update(traveller.body().x, traveller.body().z, clock.state().key, { all: true, immediate: true });
      renderer.resetHistory();
    },
    teleport: goTo,
    invite,
    /** @param {string} next */
    setMode(next) {
      if (next === 'photo') { setPhoto(true); return; }
      setModeRaw(next);
      ui.title(next === 'title');
      ui.hud(next === 'fly');
    },
    // Bring on a visitation, up to the given phase.
    /** @param {string} [phase] */
    visit: (phase = 'watching') => mystery.begin(traveller.body(), phase),
    // Stand somewhere at once, for pictures and tests.
    walk: stand,
    begin,
    openSheet,
    input: input.script,
    probe,
    // Where the time of a frame goes: frames of `ticks` ticks and a draw, with the page yielding between
    // them so the GPU's own timings come back. Returns the probe's report.
    /** @param {number} [frames] @param {number} [ticks] */
    async profile(frames = 60, ticks = 2) {
      loop.pause(true);
      const was = probe.on;
      probe.enable(true);
      probe.reset();
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        for (let k = 0; k < ticks; k++) update(STEP);
        const t1 = performance.now();
        draw(1, STEP * ticks, false);
        probe.frame(t0, ticks, t1 - t0, performance.now() - t1);
        await new Promise((r) => setTimeout(r, 0));
      }
      await probe.settle();
      const out = probe.report();
      probe.enable(was);
      return out;
    },
    debug,
    // Cost of one 60 Hz frame (two ticks and a draw), waiting for the GPU each time.
    /** @param {number} [frames] */
    bench(frames = 90) {
      loop.pause(true);
      const px = new Uint8Array(4);
      /** @type {number[]} */
      const times = [];
      for (let i = 0; i < frames + 20; i++) {
        const t0 = performance.now();
        update(STEP);
        update(STEP);
        draw(1, STEP * 2, false);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (i >= 20) times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      return { median: Number(times[times.length >> 1].toFixed(2)), p95: Number(times[Math.floor(times.length * 0.95)].toFixed(2)), size: [renderer.width, renderer.height] };
    },
    // Frames back to back with one wait for the GPU at the end: what a frame costs when nothing is
    // waiting on the screen, in ms. Steadier than bench(), which waits on every frame.
    /** @param {number} [frames] */
    burst(frames = 30) {
      loop.pause(true);
      const px = new Uint8Array(4);
      const wait = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
      this.frame();
      wait();
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) this.frame();
      wait();
      return (performance.now() - t0) / frames;
    },
    // Real frame intervals while the game runs live.
    /** @param {number} [seconds] */
    perf(seconds = 3) {
      loop.pause(false);
      return new Promise((resolve) => {
        /** @type {number[]} */
        const gaps = [];
        /** @type {number | null} */
        let last = null;
        const t0 = performance.now();
        /** @param {number} now */
        const tick = (now) => {
          if (last !== null) gaps.push(now - last);
          last = now;
          if (now - t0 < seconds * 1000) { requestAnimationFrame(tick); return; }
          gaps.sort((a, b) => a - b);
          resolve({ frames: gaps.length, median: gaps[gaps.length >> 1], p95: gaps[Math.floor(gaps.length * 0.95)], size: [renderer.width, renderer.height], quality: getQuality() });
        };
        requestAnimationFrame(tick);
      });
    },
  };
}
