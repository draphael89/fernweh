import { createContext } from './gl/gl.js';
import { Renderer } from './render/renderer.js';
import { Bird } from './render/bird.js';
import { Effects } from './render/effects.js';
import { Vegetation } from './render/vegetation.js';
import { WonderView } from './render/wonders.js';
import { createClock } from './world/clock.js';
import { findSpawn } from './world/spawn.js';
import { dominantBiome } from './world/biomes.js';
import { Wonders, landName } from './world/wonders.js';
import { createFlight } from './sim/flight.js';
import { createCamera } from './sim/camera.js';
import { createInput } from './core/input.js';
import { createLoop, STEP } from './core/loop.js';
import { createUi } from './ui/ui.js';
import { createAudio } from './audio/audio.js';
import { clamp, smoothstep, V } from './core/math.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('world');
const ui = createUi();
const breathe = () => new Promise((r) => setTimeout(r, 30));

async function boot() {
  const seed = Number(params.get('seed') ?? 42) >>> 0;
  const stepped = params.get('paused') === '1';

  ui.loading('Raising the mountains');
  await breathe();
  const gl = createContext(canvas);
  const renderer = new Renderer(gl, seed);
  const land = renderer.land;
  const clock = createClock(Number(params.get('time') ?? 17.9));

  ui.loading('Finding a place to wake');
  await breathe();
  const first = clock.state();
  land.update(0, 0, first.key, { all: true, immediate: true });
  let spawn = findSpawn(land, first.sun);
  if (params.get('at')) {
    const [x, y, z, yaw = 0] = params.get('at').split(',').map(Number);
    spawn = { x, y, z, yaw };
  }
  land.update(spawn.x, spawn.z, first.key, { all: true, immediate: true });

  ui.loading('Scattering wonders');
  await breathe();
  const flight = createFlight(land);
  flight.place(spawn);
  const camera = createCamera(land);
  const input = createInput(canvas);
  const audio = createAudio({ seed });
  const bird = new Bird(gl);
  const effects = new Effects(gl, bird, land, seed);
  const plants = new Vegetation(gl, land);
  const wonders = new Wonders(land, seed, spawn, { persist: !stepped });
  // Survey the lands around the waking place now, so nothing stalls the first flight.
  for (let i = 0; i < 25; i++) wonders.explore(spawn.x, spawn.z);
  const wonderView = new WonderView(gl, wonders, land, seed);
  renderer.solids.push(plants, wonderView, bird);
  renderer.veils.push(wonderView.veil());
  renderer.overlays.push(effects);
  wonderView.stream([spawn.x, spawn.y, spawn.z], true);

  let mode = params.get('mode') || (stepped ? 'fly' : 'title');
  let sheet = null;               // 'journal' | 'help'
  let simTime = 0;
  let fade = stepped ? 1 : 0;
  let flash = 0;
  let quality = Number(params.get('quality') ?? 1);
  let autoQuality = !params.has('quality');
  let drifting = false;
  const frameTimes = [];
  const pace = { steady: 0, ceiling: 1, since: 0, climbed: false, resizes: 0 };
  const trail = [];
  const wake = new Float32Array(24 * 4);
  let wakeTimer = 0;

  // What the journal remembers about this flight.
  const log = { flown: 0, track: [], lands: [], trackTimer: 0 };
  const region = { biome: null, name: '', candidate: null, held: 0, timer: 0 };
  const gates = { count: 0, since: 99 };

  function resize() {
    const w = Math.max(innerWidth, 16), h = Math.max(innerHeight, 16);
    const budget = 2560 * 1440 * 0.9;
    const ratio = Math.min(devicePixelRatio || 1, Math.sqrt(budget / (w * h))) * quality;
    canvas.width = Math.max(16, Math.round(w * ratio));
    canvas.height = Math.max(16, Math.round(h * ratio));
    renderer.resize(canvas.width, canvas.height);
  }

  function watchRegion(dt, climate) {
    region.timer -= dt;
    if (region.timer > 0) return;
    region.timer = 0.5;
    const biome = dominantBiome(climate.temp, climate.moist);
    if (biome === region.biome) {
      region.candidate = null;
      return;
    }
    if (biome !== region.candidate) {
      region.candidate = biome;
      region.held = 0;
    }
    region.held += 0.5;
    if (region.held < (region.biome ? 4 : 6.5)) return;
    const p = flight.state.pos;
    region.biome = biome;
    region.name = landName(biome, p[0], p[2], seed);
    if (!log.lands.includes(region.name)) log.lands.push(region.name);
    ui.region(region.name);
    audio.event('region', { biome, name: region.name });
  }

  function handle(name, data = {}) {
    if (name === 'gate') {
      flight.surge();
      gates.count = gates.since < 14 ? gates.count + 1 : 1;
      gates.since = 0;
      flash = Math.max(flash, 0.12);
      ui.gate(gates.count);
      audio.event('gate', { index: gates.count - 1 });
      return;
    }
    if (name === 'discover') {
      flash = Math.max(flash, 0.2);
      if (mode !== 'title') ui.discover(data);
    }
    audio.event(name, data);
  }

  function update(dt) {
    if (mode === 'photo') return;
    simTime += dt;
    fade = Math.min(1, fade + dt / 2.6);
    let cmd = input.sample(dt);
    const drift = mode === 'title' || sheet !== null || (!stepped && input.idle > 45);
    if (drift && !drifting && mode === 'fly' && !sheet) ui.toast('The wind takes you');
    drifting = drift;
    if (drift) cmd = { ...flight.autopilot(simTime), hurry: cmd.hurry };

    const previous = [...flight.state.pos];
    // When stepping, the collision texels are refreshed every tick so runs repeat exactly.
    if (loop.paused) {
      land.fine.update(previous[0], previous[2], true);
      land.wide.update(previous[0], previous[2], true);
    }
    flight.update(dt, cmd, wonders.obstacles(previous));
    const me = flight.state;
    const climate = land.infoAt(me.pos[0], me.pos[2]);
    clock.advance(dt, { hurry: cmd.hurry, climate });
    const sky = clock.state();
    if (mode !== 'title') {
      wonders.update(dt, me, previous);
      watchRegion(dt, climate);
      log.flown += V.dist(previous, me.pos);
      log.trackTimer -= dt;
      if (log.trackTimer <= 0) {
        log.trackTimer = 2.5;
        log.track.push([me.pos[0], me.pos[2]]);
        if (log.track.length > 900) log.track.shift();
      }
    } else {
      wonders.moveWhale(dt);
    }
    wonderView.updateFlocks(dt, me, simTime);
    effects.update(dt, flight.pose(1), me, climate, sky.night);
    gates.since += dt;

    wakeTimer -= dt;
    if (me.skim > 0.06 && wakeTimer <= 0 && land.heightAt(me.pos[0], me.pos[2]) < -0.4) {
      trail.unshift({ x: me.pos[0], z: me.pos[2], age: 0, strength: me.skim });
      trail.length = Math.min(trail.length, 24);
      wakeTimer = 0.085;
    }
    wake.fill(0);
    trail.forEach((p, i) => {
      p.age += dt;
      wake.set([p.x, p.z, p.age, p.strength * Math.max(0, 1 - p.age / 2.6)], i * 4);
    });

    camera.update(dt, flight.pose(1), me, { title: mode === 'title', sunYaw: Math.atan2(sky.sun[0], -sky.sun[2]) });
    flash = Math.max(0, flash - dt * 0.9);
    for (const [name, data] of [...flight.drain(), ...wonders.drain()]) handle(name, data);
  }

  function draw(alpha, dt, immediate = loop.paused) {
    const me = flight.state;
    const sky = clock.state();
    renderer.render({
      camera: camera.sample(alpha),
      pose: flight.pose(mode === 'photo' ? 1 : alpha),
      bird: me,
      sky,
      time: simTime,
      wake,
      immediate,
      fade: smoothstep(0, 1, fade),
      flash,
      rush: mode === 'fly' ? smoothstep(80, 172, me.speed) : 0,
    });
    if (immediate || loop.paused || stepped) return;
    audio.update({
      speed: me.speed, dive: me.tuck, flapping: me.flapEffort, agl: me.agl, height: me.pos[1],
      overWater: land.heightAt(me.pos[0], me.pos[2]) < 0, skim: me.skim, cloud: clamp((renderer.insideCloud || 0) * 1.6),
      rain: 0, bank: me.roll, timeOfDay: clock.hours, sunElevation: Math.asin(clamp(sky.sun[1], -1, 1)),
      biome: region.biome || 'verdant', title: mode === 'title',
    }, dt);
    if (mode === 'fly') hud();
    adapt(dt);
  }

  function marks() {
    const p = flight.state.pos;
    return [...wonders.list, wonders.whale]
      .map((w) => {
        const dx = w.pos[0] - p[0], dz = w.pos[2] - p[2];
        return { x: w.pos[0], z: w.pos[2], kind: w.kind, name: w.name, found: w.found, distance: Math.hypot(dx, dz), bearing: Math.atan2(dx, -dz) };
      })
      .filter((m) => m.distance < (m.kind === 'whale' && !m.found ? 6000 : 26000));
  }

  function hud() {
    const me = flight.state;
    ui.frame({ yaw: me.yaw, marks: marks(), height: me.pos[1], speed: me.speed, quiet: drifting || input.idle > 12 });
  }

  // Trade resolution for smoothness when the frame rate sags.
  function adapt(dt) {
    frameTimes.push(dt);
    if (frameTimes.length < 80) return;
    const sorted = frameTimes.splice(0).sort((a, b) => a - b);
    const typical = sorted[40];
    if (!autoQuality || document.hidden) return;
    // Each change rebuilds the picture, so drop quickly and climb back only after a steady spell.
    let next = quality;
    if (++pace.since > 45) pace.ceiling = 1;
    if (typical > 0.0215) {
      if (pace.climbed) pace.ceiling = quality * 0.96;
      next = Math.max(0.5, quality * 0.85);
      pace.steady = 0;
    } else if (typical < 0.0172 && ++pace.steady >= 5) {
      next = Math.min(pace.ceiling, quality * 1.16);
      pace.steady = 0;
    } else if (typical >= 0.0172) pace.steady = 0;
    if (Math.abs(next - quality) > 0.04) {
      pace.climbed = next > quality;
      if (!pace.climbed) pace.since = 0;
      quality = next;
      pace.resizes++;
      resize();
    }
  }

  const loop = createLoop({ update, draw });

  function lockPointer() {
    try {
      const asked = canvas.requestPointerLock?.();
      asked?.catch?.(() => {});
    } catch { /* keyboard flight still works */ }
  }

  const sound = () => audio.start().catch((e) => console.warn('No sound:', e.message));

  function begin() {
    if (mode !== 'title') return;
    mode = 'fly';
    sound();
    ui.title(false);
    ui.hud(true);
    ui.clue();
    input.wake();
    input.script.releaseAll();
    camera.snap();
    lockPointer();
  }

  function openSheet(next) {
    sheet = next;
    ui.help(next === 'help');
    ui.journal(next === 'journal' ? {
      pos: flight.state.pos, yaw: flight.state.yaw, reach: 15000, track: log.track, flown: log.flown, lands: log.lands,
      entries: Object.values(wonders.found).sort((a, b) => a.at - b.at),
      marks: marks().filter((m) => m.found || m.distance < 12000),
    } : null);
    if (next) document.exitPointerLock?.();
    input.wake();
  }

  // Photographs: the world holds still and the eye moves freely around the bird.
  const orbit = { yaw: 0, pitch: 0, distance: 14 };
  function repose() {
    camera.hold(flight.pose(1), orbit);
  }
  function setPhoto(on) {
    if (on) {
      openSheet(null);
      mode = 'photo';
      orbit.yaw = flight.state.yaw;
      orbit.pitch = clamp(flight.state.pitch - 0.12, -1.2, 1.2);
      orbit.distance = 14;
      document.exitPointerLock?.();
      repose();
    } else {
      mode = 'fly';
      camera.snap();
      renderer.resetHistory();
    }
    ui.hideAll(on);
    ui.photo(on);
    audio.setPaused(on);
    input.wake();
  }
  function shutter() {
    draw(1, STEP);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `fernweh-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
    audio.event('shutter');
    ui.toast('Photograph saved');
  }

  input.onKey((code) => {
    if (mode === 'title') {
      if (code === 'Enter' || code === 'Space') begin();
      return;
    }
    sound();
    if (mode === 'photo') {
      if (code === 'KeyP' || code === 'Escape') setPhoto(false);
      else if (code === 'Enter') shutter();
      else if (code === 'BracketLeft' || code === 'BracketRight') {
        clock.hours = (clock.hours + (code === 'BracketLeft' ? -0.25 : 0.25) + 24) % 24;
      }
      return;
    }
    if (code === 'KeyP') setPhoto(true);
    else if (code === 'KeyJ' || code === 'Tab') openSheet(sheet === 'journal' ? null : 'journal');
    else if (code === 'KeyH') openSheet(sheet === 'help' ? null : 'help');
    else if (code === 'Escape') openSheet(null);
    else if (code === 'KeyV') ui.toast({ chase: 'Following', eyes: 'Through your own eyes', wide: 'From afar' }[camera.cycle()]);
    else if (code === 'KeyM') {
      audio.setMuted(!audio.isMuted());
      ui.toast(audio.isMuted() ? 'Silence' : 'Sound returns');
    } else if (code === 'KeyI') ui.toast(input.toggleInvert() ? 'Pitch inverted' : 'Pitch restored');
    else if (code === 'Minus' || code === 'Equal') {
      autoQuality = false;
      quality = clamp(quality * (code === 'Minus' ? 0.85 : 1.18), 0.4, 1.4);
      resize();
      ui.toast(`Picture ${Math.round(quality * 100)}%`);
    }
  });

  ui.onBegin(begin);
  canvas.addEventListener('click', () => {
    if (mode === 'fly' && !sheet && document.pointerLockElement !== canvas) lockPointer();
  });
  let dragging = null;
  canvas.addEventListener('pointerdown', (e) => { if (mode === 'photo') dragging = [e.clientX, e.clientY]; });
  addEventListener('pointerup', () => { dragging = null; });
  addEventListener('pointermove', (e) => {
    if (mode !== 'photo' || !dragging) return;
    orbit.yaw += (e.clientX - dragging[0]) * 0.005;
    orbit.pitch = clamp(orbit.pitch - (e.clientY - dragging[1]) * 0.004, -1.35, 1.35);
    dragging = [e.clientX, e.clientY];
    repose();
  });
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'photo') return;
    e.preventDefault();
    orbit.distance = clamp(orbit.distance * Math.exp(e.deltaY * 0.0012), 4, 220);
    repose();
  }, { passive: false });
  addEventListener('resize', () => {
    resize();
    if (loop.paused) draw(1, STEP);
  });
  document.addEventListener('visibilitychange', () => audio.setPaused(document.hidden || mode === 'photo'));

  resize();
  camera.update(STEP, flight.pose(1), flight.state, { title: mode === 'title', sunYaw: Math.atan2(clock.state().sun[0], -clock.state().sun[2]) });
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    loop.stop();
    document.getElementById('ui').textContent = 'The picture was lost. Reload the page to fly again.';
  });

  window.__fernweh = {
    ready: false,
    info() {
      const b = flight.state;
      const here = land.infoAt(b.pos[0], b.pos[2]);
      return {
        mode, seed, tick: loop.tick, hours: Number(clock.hours.toFixed(3)),
        pos: b.pos.map((v) => Math.round(v)), yaw: Number(b.yaw.toFixed(2)), pitch: Number(b.pitch.toFixed(2)),
        speed: Math.round(b.speed), agl: Math.round(b.agl), biome: dominantBiome(here.temp, here.moist),
        found: Object.keys(wonders.found), nodes: renderer.stats.nodes, trees: plants.stats.trees, grass: plants.stats.grass,
        cloud: Number((renderer.insideCloud || 0).toFixed(2)), size: [canvas.width, canvas.height], quality: Number(quality.toFixed(2)), resizes: pace.resizes,
      };
    },
    step: (n = 1) => loop.step(n),
    pause: (on = true) => loop.pause(on),
    capture(settle = 24) {
      loop.pause(true);
      for (let i = 0; i < settle; i++) draw(1, STEP);
      if (mode === 'fly') hud();
      return canvas.toDataURL('image/png');
    },
    setTime(hours) {
      clock.hours = hours;
      land.update(flight.state.pos[0], flight.state.pos[2], clock.state().key, { all: true, immediate: true });
      renderer.resetHistory();
    },
    teleport(to) {
      const p = flight.state.pos;
      flight.place({ x: p[0], y: p[1], z: p[2], ...to });
      effects.clear();
      trail.length = 0;
      const q = flight.state.pos;
      land.update(q[0], q[2], clock.state().key, { all: true, immediate: true });
      wonderView.stream(q, true);
      camera.snap();
      for (let i = 0; i < 90; i++) camera.update(STEP * 4, flight.pose(1), flight.state, { title: mode === 'title', sunYaw: Math.atan2(clock.state().sun[0], -clock.state().sun[2]) });
      renderer.resetHistory();
    },
    setMode(next) {
      if (next === 'photo') return setPhoto(true);
      mode = next;
      ui.title(next === 'title');
      ui.hud(next === 'fly');
    },
    begin,
    openSheet,
    input: input.script,
    debug: { land, renderer, flight, clock, camera, wonders, audio, ui, plants },
    // Cost of one 60 Hz frame (two ticks and a draw), waiting for the GPU each time.
    bench(frames = 90) {
      loop.pause(true);
      const px = new Uint8Array(4);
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
      return { median: Number(times[times.length >> 1].toFixed(2)), p95: Number(times[Math.floor(times.length * 0.95)].toFixed(2)), size: [canvas.width, canvas.height] };
    },
    // Real frame intervals while the game runs live.
    perf(seconds = 3) {
      loop.pause(false);
      return new Promise((resolve) => {
        const gaps = [];
        let last = null;
        const t0 = performance.now();
        const tick = (now) => {
          if (last !== null) gaps.push(now - last);
          last = now;
          if (now - t0 < seconds * 1000) return requestAnimationFrame(tick);
          gaps.sort((a, b) => a - b);
          resolve({ frames: gaps.length, median: gaps[gaps.length >> 1], p95: gaps[Math.floor(gaps.length * 0.95)], size: [canvas.width, canvas.height], quality });
        };
        requestAnimationFrame(tick);
      });
    },
  };

  // The first picture is drawn complete, with every patch planted, before the curtain lifts.
  draw(1, STEP, true);
  if (stepped) loop.pause(true);
  if (mode === 'title') ui.title(true);
  else ui.hud(mode === 'fly');
  loop.start();
  ui.ready();
  window.__fernweh.ready = true;
}

boot().catch((e) => {
  console.error('Boot failed:', e.stack || e.message || e);
  ui.failed(String(e.message || e));
});
