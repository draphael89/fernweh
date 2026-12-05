// A real R press, a fixed canyon cross-section, and returns through the Web Audio bus.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

async function setCourse(course) {
  const game = __fernweh, { traveller, camera, audio, land, renderer } = game.debug;
  game.teleport({ x: course.x, y: 35, z: course.z });
  traveller.dive({ ...course, speed: 12, pitch: 0, quiet: true });
  camera.mode = 'chase';
  camera.snap();
  for (let i = 0; i < 60; i++) traveller.aim(1 / 30);
  game.step(2);
  game.capture(2);
  const events = [], event = audio.event.bind(audio);
  let from, floor, terrainRange, ticks = 0;
  audio.event = (name, data) => {
    if (name === 'dolphinClick') {
      const b = traveller.body();
      from = [...b.pos];
      floor = from[1] - land.heightAt(from[0], from[2]);
      // Sample the independent fine-grid chart section, including its second patch.
      const { profile } = land.surveySeabed(b.x, b.z, b.yaw);
      const first = profile.findIndex(h => -h >= from[1]);
      if (first > 0) {
        const a = -profile[first - 1], c = -profile[first];
        terrainRange = (first - 1 + (from[1] - a) / (c - a)) * 2;
      }
      events.push({ name, ticks });
    }
    if (name === 'dolphinEcho') events.push({ name, ticks, ...data });
    event(name, data);
  };
  function measureFront() {
    const pass = renderer.undersea.water, use = pass.use.bind(pass), gl = renderer.gl;
    const width = renderer.width, height = renderer.height, count = width * height;
    const depth = new Float32Array(count);
    function read(quiet) {
      pass.use = (...sets) => quiet ? use(...sets, { uEchoStrength: 0 }) : use(...sets);
      renderer.frameCount = 32;
      game.capture(1);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.post.world.target.fb);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.readPixels(0, 0, width, height, gl.RED, gl.FLOAT, depth);
      const color = new Float32Array(count * 4);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, color);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      return color;
    }
    const before = read(true), after = read(false);
    pass.use = use;
    let lit = 0, flooded = 0, hero = 0, leaks = 0;
    for (let i = 0; i < count; i++) {
      const green = after[4*i+1] - before[4*i+1];
      if (green > .01) lit++;
      if (green > .20) flooded++;
      if (depth[i] < 0) { hero++; if (Math.abs(green) > .001) leaks++; }
    }
    return { lit, flooded, count, hero, leaks };
  }
  window.finishSounding = () => {
    let wave;
    for (let i = 0; i < 560; i++) {
      ticks++;
      game.tick(1);
      if (course.name === 'west face' && ticks === 27) wave = measureFront();
    }
    game.capture(1);
    return { events, floor, terrainRange, wave, error: renderer.gl.getError() };
  };
}

async function measureTaps() {
  const { createAudio } = await import('/src/audio/audio.js');
  async function render(kind, pan = 0) {
    const rate = 24000, ctx = new OfflineAudioContext(2, rate, rate);
    const audio = createAudio({ context: ctx, seed: 386, solo: 'sfx', music: 'off' });
    await audio.start();
    const eventAt = ctx.suspend(.32), done = ctx.startRendering();
    await eventAt;
    const start = Math.round(ctx.currentTime * rate);
    if (kind) audio.event('dolphinEcho', { kind, pan, range: 40 });
    await ctx.resume();
    const result = await done;
    return [0,1].map(channel => result.getChannelData(channel).slice(start, start + rate / 4));
  }
  const quiet = await render(null);
  const rms = samples => Math.sqrt(samples.reduce((sum, v) => sum + v*v, 0) / samples.length);
  async function signature(kind, pan) {
    const raw = await render(kind, pan);
    const channels = raw.map((values, ch) => values.map((v, i) => v - quiet[ch][i]));
    const windows = Array.from({ length: 25 }, (_, i) => rms(channels[1].subarray(i*240, (i+1)*240)));
    const onsets = [];
    // Direct arrivals above -16 dB relative to this return's first attack.
    const threshold = Math.max(...windows) * .16;
    for (let i = 0; i < windows.length; i++)
      if (windows[i] > threshold && (i === 0 || windows[i-1] <= threshold)) onsets.push(i*10);
    return { onsets, channels: channels.map(rms) };
  }
  return { wall: await signature('rockFace', .8), floor: await signature('floor', .8),
    arch: await signature('reefArch', .8), ribs: await signature('fossilReef', .8) };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 800, height: 450 }, async ({ send, evaluate, waitFor, logs }) => {
    const canyon = { seed: 386, x: -14437, y: -479.3, z: -7044 };
    const courses = [
      { ...canyon, yaw: 1.5*Math.PI, name: 'west face', expected: 22 },
      { ...canyon, yaw: Math.PI, name: 'far south face', expected: 215 },
      { ...canyon, yaw: 15*Math.PI/8, name: 'open canyon bearing' },
      { seed: 5038, x: 15430, y: -230, z: 3630, yaw: 1.78, name: 'open basin' },
    ];
    for (const course of courses) {
      await send('Page.navigate', { url: server.url + '?paused=1&mode=title&quality=1&seed=' + course.seed });
      await waitFor('window.__fernweh?.ready && __fernweh.debug.land.seed === ' + course.seed, 'coast');
      await evaluate("document.querySelector('#sea').click()");
      await evaluate('(' + setCourse + ')(' + JSON.stringify(course) + ')');
      await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyR', key: 'r' });
      await evaluate('__fernweh.tick(1)');
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyR', key: 'r' });
      const result = await evaluate('finishSounding()');
      assert.equal(result.error, 0);
      assert.ok(result.floor > 240);
      assert.equal(result.events[0]?.name, 'dolphinClick');
      if (result.wave) {
        const { lit, flooded, count, hero, leaks } = result.wave;
        console.log('Canyon pulse', result.wave);
        assert.ok(lit > .005 * count, 'the front still picks out the rock');
        assert.ok(flooded < .02 * count, 'the pulse does not white out the wall');
        assert.ok(hero > 500 && leaks === 0, 'the animal in front of the rock keeps its own light');
      }
      const echo = result.events.find(e => e.name === 'dolphinEcho');
      if (course.expected) {
        assert.equal(echo?.kind, 'rockFace');
        assert.ok(Math.abs(echo.range - result.terrainRange) < 1);
        assert.ok(Math.abs(echo.range - course.expected) < 3);
        assert.ok(Math.abs(echo.ticks / 120 - 2 * echo.range / 105) < .02);
        assert.equal(echo.target, undefined, 'rock is not a journal landmark');
      } else {
        assert.ok(result.terrainRange === undefined || result.terrainRange > 240);
        assert.equal(echo?.kind, 'abyss');
      }
      console.log(course.name, echo?.text ?? 'no return', '· depth below swimmer', Math.round(result.floor), 'm');
    }
    const sounds = await evaluate('(' + measureTaps + ')()');
    for (const s of Object.values(sounds)) assert.ok(s.channels[1] > 2 * s.channels[0]);
    assert.equal(sounds.floor.onsets.length, 1);
    assert.equal(sounds.wall.onsets.length, 2);
    assert.equal(sounds.arch.onsets.length, 2);
    assert.ok(sounds.arch.onsets[1] - sounds.wall.onsets[1] >= 40);
    assert.ok(sounds.ribs.onsets.length >= 4);
    console.log('Rendered echo arrivals (milliseconds)', Object.fromEntries(Object.entries(sounds).map(([k,v]) => [k,v.onsets])));
    assert.deepEqual(logs.filter(l => /^(error|exception):/.test(l)), []);
  });
} finally {
  await server.close();
}
