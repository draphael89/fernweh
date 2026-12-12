// Exercise the title entry, a continuous dive and the way back using the game's actual keys.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?roam=1&paused=1&mode=title&calm=1&seed=42' });
    await waitFor('window.__fernweh?.ready', 'title');
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code });
    const tap = async (code) => {
      await key(code, true);
      await key(code, false);
    };
    const step = async (ticks) => evaluate(`(__fernweh.step(${ticks}), __fernweh.info())`);
    const clearance = () => evaluate(`(() => {
      const { camera, traveller, land, renderer } = __fernweh.debug;
      const b = traveller.body(), eye = camera.sample(1).pos;
      return { body: b.y - land.heightAt(b.x,b.z), eye: eye[1] - land.heightAt(eye[0],eye[2]),
        eyeDepth: -eye[1], graphics: renderer.gl.getError() };
    })()`);
    // From free flight, enter the water over the bay with F.
    await evaluate("document.getElementById('begin').focus()");
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 36, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
    assert.equal((await step(120)).form, 'bird');
    await tap('KeyF');
    assert.equal((await step(520)).form, 'dolphin');
    console.log('Entered the sea from flight with the keyboard');

    // The fixed reef route still tests its original depth, geometry and audio.
    await send('Page.reload');
    await waitFor('window.__fernweh?.ready', 'reef');
    await evaluate('__fernweh.begin(true)', { userGesture: true });
    let b = await step(3);
    assert.equal(b.form, 'dolphin');
    assert.ok(b.depth >= 5 && b.depth <= 25);
    const entry = await clearance();
    assert.ok(entry.eyeDepth > 0 && entry.eye > 0);
    assert.equal(entry.graphics, 0);
    console.log('Started the reef route at', b.depth, 'm');

    await key('KeyR', true);
    await step(1);
    await key('KeyR', false);
    await step(120);
    assert.match(await evaluate("document.getElementById('toast').textContent"), /hollow arch/i);
    b = await step(304);
    assert.ok(b.found.includes('sea-0.0'), 'swimming up to the reef arch writes it in the journal');
    await key('ShiftLeft', true);
    b = await step(92);
    assert.ok(b.speed > 55, 'the dolphin accelerates from cruising speed');
    await key('KeyS', true);
    let deepest = 0;
    for (let i = 0; i < 15; i++) {
      b = await step(80);
      deepest = Math.max(deepest, b.depth);
      const gap = await clearance();
      assert.equal(b.form, 'dolphin');
      assert.ok(gap.body >= 0.4 && gap.eye >= 0.12 && gap.eyeDepth > 0, JSON.stringify(gap));
      assert.equal(gap.graphics, 0);
    }
    assert.ok(deepest >= 190, `the dive reached ${deepest} m`);
    await key('KeyS', false);
    await key('ShiftLeft', false);
    await tap('KeyJ');
    const journal = await evaluate("document.getElementById('journal').innerText");
    assert.match(journal, /Gorgonian Gate/);
    assert.match(journal, /deepest dive/);
    await tap('KeyJ');
    console.log('Swam through the gate and reached', deepest, 'm');

    await tap('KeyF');
    for (let i = 0; i < 25 && b.form === 'dolphin'; i++) b = await step(80);
    assert.equal(b.form, 'bird', 'F brings a swimmer back through the waterline');
    assert.equal(await evaluate('__fernweh.debug.renderer.gl.getError()'), 0);
    console.log('Breached into flight');
    // Starting again over the home reef tests ordinary bird entry without the title shortcut.
    await evaluate('__fernweh.teleport({x:10,y:30,z:48,yaw:-0.21,pitch:-0.48,speed:38})');
    await key('ShiftLeft', true);
    await key('KeyS', true);
    b = await step(175);
    await key('KeyS', false);
    await key('ShiftLeft', false);
    assert.equal(b.form, 'dolphin', 'a diving bird changes shape at the waterline');
    assert.ok(b.depth > 1);
    assert.deepEqual(logs.filter((line) => /^(exception|error):/.test(line)), []);
    console.log('Re-entered from flight without page errors');

    // The steep shelf at the Ribbed Vault blocks the ordinary chase arm almost at the shoulder.
    const shelf = await evaluate(`(async () => {
      const { camera, traveller, land } = __fernweh.debug;
      const { seaObstacleAt } = await import('/src/world/sea-sites.js');
      const x = -51, z = -58;
      __fernweh.teleport({ x, y: 30, z });
      traveller.dive({ x, y: land.heightAt(x,z) + 5, z, yaw: 0.47, pitch: -0.06, speed: 8, quiet: true });
      const body = traveller.body().pos;
      return ['chase', 'wide'].map(mode => {
        camera.mode = mode;
        camera.snap();
        for (let i = 0; i < 70; i++) traveller.aim(1/30);
        const arm = camera.sample(1).pos.map((v,i) => v - body[i]);
        let clear = true;
        for (let k = 1; k <= 64; k++) {
          const p = body.map((v,i) => v + arm[i] * k / 64);
          clear &&= p[1] > land.heightAt(p[0],p[2]) + 0.12 && !seaObstacleAt(land.seed, ...p, land);
        }
        return { mode, clear, distance: Math.hypot(...arm) };
      });
    })()`);
    for (const eye of shelf) {
      assert.ok(eye.clear && eye.distance > (eye.mode === 'chase' ? 6 : 14), JSON.stringify(eye));
    }
    console.log('Framed the dolphin beside the vault shelf in chase and wide views');

    // A full-speed swimmer rounds two close-set pillars at the offshore Liomir Spires.
    const sprint = await evaluate(`(async () => {
      const { land } = __fernweh.debug;
      const { createCamera } = await import('/src/sim/camera.js');
      const { createSwimmer } = await import('/src/sim/swimming.js');
      const { seaObstacleAt } = await import('/src/world/sea-sites.js');
      const { V } = await import('/src/core/math.js');
      const at = {x:-372.376354, y:-23.835520, z:-811.871302, yaw:-1.011278, pitch:0, speed:75};
      __fernweh.teleport({x:at.x, y:25, z:at.z});
      const swimmer = createSwimmer(land), chase = createCamera(land);
      swimmer.place(at);
      let distance = Infinity, framing = 0, obstruction = 0;
      for (let i = 0; i < 150; i++) {
        const pose = swimmer.pose(1);
        chase.swim(1/120, pose);
        const view = chase.sample(1), delta = V.sub(pose.pos, view.pos);
        const halfHeight = V.dot(delta, view.forward) * Math.tan(view.fov / 2);
        distance = Math.min(distance, V.len(delta));
        framing = Math.max(framing, Math.abs(V.dot(delta, view.up) / halfHeight),
          Math.abs(V.dot(delta, view.right) / (halfHeight * 16/9)));
        const body = swimmer.pose(0.5).pos, eye = chase.sample(0.5).pos;
        for (let j = 1; j <= 32; j++) {
          const p = V.lerp(body, eye, j/32);
          obstruction = Math.max(obstruction, seaObstacleAt(land.seed, ...p, land)?.depth || 0);
        }
        swimmer.update(1/120, {dive:true});
      }
      return { distance, framing, obstruction };
    })()`);
    assert.ok(sprint.distance > 3.5 && sprint.framing < 0.8 && sprint.obstruction < 0.05, JSON.stringify(sprint));
    console.log('Held the dolphin in frame during a sprint between offshore pillars');

    // A level sprint approaches the spires from 77 m down, meeting a 70° shelf.
    await evaluate(`(() => {
      const at = { x: -342.320343, y: -76.890221, z: -793.047856, yaw: -1.011278, pitch: 0, speed: 75 };
      __fernweh.teleport({ ...at, y: 30 });
      __fernweh.debug.traveller.dive({ ...at, quiet: true });
    })()`);
    await key('ShiftLeft', true);
    const climb = await evaluate(`(() => {
      const { traveller, land } = __fernweh.debug;
      let prev = traveller.pose(1).pos, speed = 0, clearance = Infinity, command = 0, error = 0;
      for (let t = 1; t <= 260; t++) {
        __fernweh.tick(1);
        const { pos, pitch } = traveller.pose(1);
        const rise = pos[1] - prev[1], run = Math.hypot(pos[0] - prev[0], pos[2] - prev[2]);
        if (t >= 30 && t <= 85) error = Math.max(error, Math.abs(pitch - Math.atan2(rise, run)));
        speed = Math.max(speed, Math.hypot(rise, run) * 120);
        clearance = Math.min(clearance, pos[1] - land.heightAt(pos[0], pos[2]));
        command = Math.max(command, Math.abs(traveller.body().pitch));
        prev = pos;
      }
      return { y: prev[1], settled: traveller.pose(1).pitch, speed, clearance, command, error };
    })()`);
    await key('ShiftLeft', false);
    assert.ok(climb.y > -26 && climb.clearance > .84 && climb.speed <= 75.1, JSON.stringify(climb));
    assert.ok(climb.error < .09 && Math.abs(climb.settled) < .02 && climb.command < .001, JSON.stringify(climb));
    console.log('Followed the offshore shelf at swimming speed and leveled beyond its crest');
  });
} finally {
  await server.close();
}
