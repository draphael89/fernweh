// Start from free flight in two worlds. At 120 Hz, compare the swimmer,
// its chase eye, the drawn medium and the sound of each surface crossing.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function observe() {
  const game = window.__fernweh, { traveller, camera, renderer, audio } = game.debug;
  const report = { rows: [], pictures: [], events: [] };
  let tick = 0;
  const play = audio.event.bind(audio);
  audio.event = (name, data) => {
    if (name === 'splash' || name === 'transform') report.events.push({ tick, name, ...data });
    return play(name, data);
  };
  const draw = renderer.render.bind(renderer), listen = audio.update.bind(audio);
  renderer.render = frame => {
    report.pictures.push({ tick, y: frame.camera.pos[1], wet: frame.submerged,
      crossings: frame.crossings.map(({ kind }) => kind) });
    const result = draw(frame);
    if (!report.baseMeshes && renderer.undersea) {
      // The lanternfish can stream a Blender replacement after this turn of
      // the event loop. Compare what each path draws on its first wet frame.
      report.baseMeshes = Object.fromEntries(Object.entries(renderer.undersea.groups)
        .map(([name, group]) => [name, group.model.count]));
    }
    return result;
  };
  audio.update = (state, dt) => {
    report.pictures.at(-1).listener = state.submerged;
    return listen(state, dt);
  };
  window.sample = () => {
    const b = traveller.body(), c = camera.sample(1);
    report.rows.push({ tick, form: b.form, pos: [...b.pos], speed: b.speed,
      yaw: b.yaw, pitch: b.pitch, eye: c.pos, forward: c.forward, airborne: !!b.airborne });
  };
  window.advance = (count, until) => {
    for (let i = 0; i < count; i++) {
      tick++;
      game.tick(1);
      sample();
      const b = report.rows.at(-1);
      if (tick % 6 === 0 && Math.min(Math.abs(b.pos[1]), Math.abs(b.eye[1])) < 26) game.step(0);
      if (until && b.form === until) break;
    }
    game.step(0);
    return report.rows.at(-1);
  };
  window.report = report;
}

const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const turn = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.reduce((sum, v, i) => sum + v * b[i], 0))));
function assertCrossing(report, event) {
  const after = report.rows[event.tick], before = report.rows[event.tick - 1];
  const entry = event.kind === 'entry';
  assert.equal(before.pos[1] > 0, entry);
  assert.equal(after.pos[1] >= 0, !entry);
  assert.equal(event.pos[1], 0);
  const u = -before.pos[1] / (after.pos[1] - before.pos[1]);
  const cut = before.pos.map((v, i) => v + u * (after.pos[i] - v));
  assert.ok(distance(cut, event.pos) < .01, 'splash on the traversed sea plane');
  assert.ok(event.velocity[1] * (entry ? -1 : 1) > 0);
  assert.ok(event.strength > 0 && event.strength <= 1);
  assert.ok(distance(before.pos, after.pos) * 120 < 1.12 * Math.max(before.speed, after.speed), 'no body jump');
  const around = report.rows.slice(Math.max(1, event.tick - 8), event.tick + 95);
  for (const b of around) {
    const a = report.rows[b.tick - 1];
    assert.ok(distance(a.eye, b.eye) < 1.6, 'no eye jump through the waterline');
    assert.ok(turn(a.forward, b.forward) < .065, 'bounded camera turn');
  }
  assert.ok(report.pictures.some(p => p.tick >= event.tick && p.crossings.includes(event.kind)));
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 800, height: 450 }, async ({ send, evaluate, waitFor, logs }) => {
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code });
    async function click(id) {
      const xy = await evaluate(`const box=document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
        ({x:box.left+box.width/2,y:box.top+box.height/2})`);
      for (const type of ['mousePressed','mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, ...xy, button: 'left', clickCount: 1 });
      }
    }
    const routes = [{ seed: 42 }, { seed: 913, pad: true }, { seed: 42, assist: true }, { seed: 42, reef: true }];
    let referenceMeshes;
    for (const { seed, pad, assist, reef } of routes) {
      await send('Page.navigate', { url: server.url + '?roam=1&mode=title&paused=1&quality=.8&seed=' + seed });
      await waitFor('window.__fernweh?.ready && __fernweh.debug.land.seed===' + seed, 'title');
      await evaluate('(' + observe.toString() + ')()');
      if (assist) {
        // Browser policies can disable module workers. The first immersion
        // must still draw the complete reef on the main thread.
        await evaluate(`window.reefWorkerBlocked=false;
          const NativeWorker=window.Worker;
          window.Worker=class extends NativeWorker {
            constructor(url, options) {
              if (String(url).endsWith('/reef-geometry-worker.js')) {
                window.reefWorkerBlocked=true;
                throw new DOMException('Module workers disabled', 'SecurityError');
              }
              super(url, options);
            }
          }; true`);
      }
      const advance = (n, until) => evaluate('advance(' + n + ',' + JSON.stringify(until || '') + ')');
      if (pad) {
        await evaluate(`window.pad = { connected: true, mapping: 'standard', axes: [0,0,0,0],
          buttons: Array.from({length:17}, () => ({pressed:false,value:0})) };
          Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});
          window.press = (i,on) => { pad.buttons[i] = {pressed:on,value:+on}; };
          press(0,true); __fernweh.step(1); press(0,false); __fernweh.step(1); true`);
      } else if (reef) await evaluate('__fernweh.begin(true); true', { userGesture: true });
      else await click('begin');
      await evaluate('sample()');
      if (reef) {
        assert.equal(await evaluate('__fernweh.debug.traveller.form'), 'dolphin');
        await key('KeyW', true); await advance(520); await key('KeyW', false);
        const b = await advance(110);
        assert.ok(b.pos[1] < 0 && b.pos[1] > -2 && Math.abs(b.pitch) < .12, 'slow level swimmer at the surface');
        assert.deepEqual(await evaluate('report.events'), [], 'direct reef starts quietly');
        assert.ok(await evaluate('report.pictures.every(p=>p.crossings.length===0)'));
      } else {
        await advance(72);
        if (pad) await evaluate('press(6,true); pad.axes[1]=1');
        else if (assist) { await key('KeyF', true); await advance(1); await key('KeyF', false); }
        else { await key('ShiftLeft', true); await key('KeyS', true); }
        assert.equal((await advance(500, 'dolphin')).form, 'dolphin', 'flight dive reaches water');
        if (pad) await evaluate('press(6,false)');
        else if (assist) await key('KeyS', true);
        else await key('ShiftLeft', false);
        await advance(78);
        if (pad) await evaluate('pad.axes[1]=0; press(11,true); pad.axes[2]=1');
        else { await key('KeyS', false); await key('KeyC', true); await key('KeyD', true); }
        const before = await advance(1), looking = await advance(59);
        assert.ok(Math.abs(before.yaw - looking.yaw) < .001 && turn(before.forward, looking.forward) > .3,
          'free look moves the eye while the dolphin holds its course');
        if (pad) await evaluate('press(11,false); pad.axes[2]=0');
        else { await key('KeyD', false); await key('KeyC', false); }
        await advance(90);
      }
      if (pad) await evaluate('press(1,true)');
      else await key('KeyF', true);
      await advance(1);
      if (pad) await evaluate('press(1,false)');
      else await key('KeyF', false);
      assert.equal((await advance(680, 'bird')).form, 'bird', 'returns to flight');
      await advance(110);
      if (!referenceMeshes || assist) {
        const reefMeshes = await evaluate('report.baseMeshes');
        assert.ok(reefMeshes?.lanternfish > 0 && reefMeshes?.lanternfishFar > 0);
        if (assist) {
          assert.equal(await evaluate('window.reefWorkerBlocked'), true);
          assert.deepEqual(reefMeshes, referenceMeshes, 'the worker fallback draws all original geometry');
        } else referenceMeshes = reefMeshes;
      }
      const report = await evaluate('report'), hits = report.events.filter(e => e.name === 'splash');
      assert.deepEqual(hits.map(e => e.kind), reef ? ['breach'] : ['entry', 'breach']);
      for (const hit of hits) assertCrossing(report, hit);
      const launch = hits.at(-1), { rows, pictures } = report;
      const wing = rows.find(b => b.tick > launch.tick && b.form === 'bird');
      assert.ok(wing.tick - launch.tick >= 15 && wing.pos[1] > 1, 'visible airborne dolphin before flight');
      assert.ok(rows.slice(launch.tick, wing.tick).every(b => b.airborne && b.form === 'dolphin'));
      const previous = rows[wing.tick - 1];
      assert.ok(Math.abs(wing.pitch - previous.pitch) < .05 && Math.abs(wing.yaw - previous.yaw) < .02);
      assert.ok(distance(previous.pos, wing.pos) * 120 <= previous.speed + 1, 'wings inherit the arc');
      const horizontal = previous.speed * Math.cos(previous.pitch);
      const vertical = previous.speed * Math.sin(previous.pitch) - 9.81 / 120;
      const stepXZ = Math.hypot(wing.pos[0] - previous.pos[0], wing.pos[2] - previous.pos[2]);
      const stepY = vertical / 120 + .5 * 9.81 / 120 ** 2;
      assert.ok(Math.abs(stepXZ - horizontal / 120) < 1e-6 && Math.abs(wing.pos[1] - previous.pos[1] - stepY) < 1e-6,
        'the handoff advances one more tick along the same arc');
      assert.ok(Math.abs(wing.speed - Math.hypot(horizontal, vertical)) < 1e-6, 'wings inherit ballistic speed');
      assert.ok(Math.abs(wing.pitch - Math.atan2(vertical, horizontal)) < 1e-6, 'wings inherit ballistic pitch');
      const climb = rows.slice(wing.tick + 1, wing.tick + 31);
      assert.ok(climb.every(b => Math.abs(b.speed - rows[b.tick - 1].speed) <= 1.300001), 'bounded launch acceleration');
      assert.ok(climb.at(-1).speed > wing.speed + 8, 'fast breaches gain speed over the first quarter second');
      const wrongMedium = pictures.find(p => p.wet !== (p.y < 0));
      assert.equal(wrongMedium, undefined, 'surface medium should agree with the eye: ' + JSON.stringify(wrongMedium));
      if (!reef) {
        const contact = rows[hits[0].tick];
        assert.ok(contact.eye[1] > 1 && pictures.some(p => p.tick > contact.tick && p.tick < launch.tick && p.wet),
          'chase eye follows the diving bird through the water');
      }
      assert.equal(await evaluate('__fernweh.debug.renderer.gl.getError()'), 0);
      if (!pad) assert.equal(await evaluate('__fernweh.debug.audio._debug().contextState'), 'running');
      if (reef) {
        // Interrupt a fast launch with a shallow, slow breach at the same reef.
        const [x, , z] = rows[0].pos;
        for (const speed of [20, 10]) {
          const at = { x, y: -.65, z, yaw: rows[0].yaw, pitch: 1.1, speed, quiet: true };
          assert.ok(await evaluate('__fernweh.debug.traveller.dive(' + JSON.stringify(at) + ')'));
          await key('KeyF', true); await advance(1); await key('KeyF', false);
          assert.equal((await advance(90, 'bird')).form, 'bird');
          const reserve = await evaluate('__fernweh.debug.flight.state.surge');
          if (speed === 20) {
            assert.ok(reserve > 8, 'fast breach stores momentum');
            await advance(8);
            const remaining = await evaluate('__fernweh.debug.flight.state.surge');
            assert.ok(remaining > 0 && remaining < reserve, 'momentum arrives over multiple ticks');
          } else assert.equal(reserve, 0, 'slow breach inherits no leftover launch bonus');
        }
      }
      console.log('Seed',seed,reef ? 'reef' : pad ? 'controller' : assist ? 'set-down' : 'keyboard',hits.map(h => h.kind+' at '+h.tick).join(', '),
        'with',wing.tick-launch.tick,'ticks above water before taking wing');
    }
    // The audio engine follows the listener only in the live render loop.
    await send('Page.navigate', { url: server.url + '?roam=1&mode=title&quality=.8&seed=42' });
    await waitFor('window.__fernweh?.ready && __fernweh.info().mode==="title"', 'live title');
    await evaluate('(' + observe.toString() + ')()');
    await click('begin');
    await key('ShiftLeft',true); await key('KeyS',true);
    await waitFor('report.pictures.some(p=>p.listener===true)', 'live underwater listener');
    await key('KeyS',false); await key('ShiftLeft',false);
    await key('KeyF',true); await waitFor('__fernweh.debug.traveller.body().surfacing', 'live ascent'); await key('KeyF',false);
    await waitFor('__fernweh.debug.traveller.form==="bird" && report.pictures.at(-1).listener===false', 'live flight listener');
    const heard = await evaluate('report.pictures.filter(p=>p.listener!==undefined)');
    assert.ok(heard.length > 15 && heard.every(p => p.wet === (p.y < 0) && p.wet === p.listener));
    assert.equal(await evaluate('__fernweh.debug.audio._debug().contextState'), 'running');
    assert.deepEqual(logs.filter(m => /^(exception|error):/.test(m)), []);
  });
} finally { await server.close(); }
