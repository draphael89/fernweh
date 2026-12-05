// A public keyboard dive through the choir and a single look back from the other side.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

function readWitness() {
  const { abyssalEye, traveller } = window.__fernweh.debug;
  const eye = abyssalEye.view, body = traveller.body().pos;
  const pointing = [eye,...eye.kin].map(animal => {
    const [x,y] = animal.eyeAim, length = Math.hypot(x,y,1);
    const cp = Math.cos(animal.pitch), sp = Math.sin(animal.pitch);
    const cy = Math.cos(animal.yaw), sy = Math.sin(animal.yaw);
    const forward = cp-y*sp;
    const axis = [x*cy+forward*sy,y*cp+sp,forward*cy-x*sy];
    const toward = body.map((v,i)=>v-animal.eyePosition[i]);
    return axis.reduce((sum,v,i)=>sum+v*toward[i],0)/(length*Math.hypot(...toward));
  });
  return { reef: eye.choirReef, body, fold: eye.folding, pointing };
}

function measureReef() {
  const game = window.__fernweh;
  const { renderer } = game.debug;
  const { gl, width, height } = renderer;
  const choir = renderer.undersea.oculus, reef = choir.reef;
  const originalDraw = reef.draw, originalShadow = reef.drawShadow, originalUpdate = choir.update;
  const eyes = [];
  let pose = 'live', closeEyes = false;

  function drawPose(draw, frame) {
    if (pose === 'removed' || !reef.shown) return;
    const original = reef.uniforms.uBreath;
    if (pose === 'rest') reef.uniforms.uBreath = [0, -1];
    try { draw.call(reef, frame); } finally { reef.uniforms.uBreath = original; }
  }

  function sample() {
    renderer.resetHistory();
    renderer.frameCount = 39;
    game.step(0);
    const depth = new Float32Array(width * height), rgb = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.post.opaque.target.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, width, height, gl.RED, gl.FLOAT, depth);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgb);
    return { depth, rgb };
  }
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const delta = (a,b,k) => Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]));
  try {
    reef.draw = frame => drawPose(originalDraw, frame);
    reef.drawShadow = frame => drawPose(originalShadow, frame);
    choir.update = function (...args) {
      originalUpdate.apply(this, args);
      const [frame] = args;
      for (const { uniforms } of this.visible) {
        const role = uniforms.uChoir[0];
        if (role < 0) continue;
        const direction = uniforms.uEyeWorld.map((x,i) => x-frame.uCamPos[i]);
        const z = dot(direction, frame.uCamFwd);
        eyes[role] = {
          x: (.5 + .5*dot(direction,frame.uCamRight)/(z*frame.uTan[0]))*width,
          y: (.5 + .5*dot(direction,frame.uCamUp)/(z*frame.uTan[1]))*height,
          radius: 1.55*height*uniforms.uLife[0]/(z*frame.uTan[1]),
        };
        if (closeEyes) uniforms.uShut = 1;
      }
    };
    const live = sample();
    closeEyes = true;
    const shut = sample();
    closeEyes = false;
    pose = 'rest';
    const rest = sample();
    pose = 'removed';
    const removed = sample();
    let coverage = 0, displacement = 0, contour = 0, visibleChange = 0;
    const pupils = [0,0,0];
    for (let i = 0; i < live.depth.length; i++) {
      const k = i*4, x = i%width, y = Math.floor(i/width);
      const here = Math.abs(live.depth[i]-removed.depth[i]) > .75;
      const was = Math.abs(rest.depth[i]-removed.depth[i]) > .75;
      if (here) coverage++;
      if ((here || was) && Math.abs(live.depth[i]-rest.depth[i]) > .75) displacement++;
      if (here !== was) contour++;
      if ((here || was) && delta(live.rgb,rest.rgb,k) > 8) visibleChange++;
      if (delta(live.rgb,shut.rgb,k) > 8) eyes.forEach((eye,role) => {
        if ((x-eye.x)**2 + (y-eye.y)**2 < eye.radius**2) pupils[role]++;
      });
    }
    return { coverage, displacement, contour, visibleChange, pupils, error: gl.getError() };
  } finally {
    reef.draw = originalDraw;
    reef.drawShadow = originalShadow;
    choir.update = originalUpdate;
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ evaluate, send, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url+'?mode=title&seed=42&time=16&paused=1&quality=1' });
    await waitFor('window.__fernweh?.ready', 'public title');
    const point = await evaluate(`window.game=__fernweh;window.d=game.debug;window.calls=[];
      const live=d.audio.event.bind(d.audio);d.audio.event=(name,data)=>{
        if(name==='abyssalEye')calls.push({...data,tick:game.info().tick});return live(name,data)};
      const box=document.querySelector('#sea').getBoundingClientRect();({x:box.x+box.width/2,y:box.y+box.height/2})`);
    for (const type of ['mousePressed','mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    let held = [];
    async function swim(ticks, ...keys) {
      for (const code of new Set([...held,...keys])) {
        if (held.includes(code) !== keys.includes(code))
          await send('Input.dispatchKeyEvent', { type: keys.includes(code) ? 'keyDown' : 'keyUp', code });
      }
      held = keys;
      await evaluate(`game.step(${ticks});true`);
    }
    const state = () => evaluate(`(${readWitness.toString()})()`);
    await swim(1); await evaluate('d.renderer.undersea.kelp.ready');
    // Use the public wide camera. The dolphin provides a constant scale reference.
    await swim(163); await swim(1,'KeyV'); await swim(1); await swim(1,'KeyV'); await swim(434);
    await swim(85,'ShiftLeft'); await swim(35); await swim(90,'KeyS');
    await swim(22,'KeyA','KeyS'); await swim(160,'KeyS'); await swim(140,'ShiftLeft','KeyS'); await swim(86);
    assert.ok(await evaluate('d.renderer.undersea.garden.ready'));
    await swim(165,'KeyS'); assert.ok(await evaluate('d.renderer.undersea.oculus.ready'));
    await swim(62); await swim(2,'KeyD','KeyR'); await swim(30,'KeyD'); await swim(108);
    await swim(1340,'KeyS'); await swim(4,'KeyD'); await swim(580);
    assert.ok(await evaluate('d.renderer.undersea.oculus.reef.ready'));
    await swim(24,'KeyC','KeyW'); await swim(692,'KeyC');
    assert.ok(await evaluate("game.info().found.includes('oculus-choir')"));
    assert.equal((await state()).reef.phase, -1);
    // Go over the heads, coast through, then look over the left shoulder.
    // After C is down the hull continues on the same bearing for the entire breath.
    await swim(620,'KeyW');
    await swim(320);
    const passed = await state();
    assert.ok(passed.body[2] < passed.reef.center[2]-14 && passed.reef.phase < 0, JSON.stringify(passed));
    await swim(42,'KeyC','KeyA','KeyS');
    await swim(89,'KeyC','KeyA');
    let peak, late, first = null, last = null, leastAlignment = 1;
    for (let i = 0; i < 32; i++) {
      await swim(55,'KeyC');
      const s = await state();
      assert.equal(s.reef.id,'oculus-choir');
      if (s.reef.phase < 0) continue;
      first ??= s;
      assert.ok(!s.fold && s.reef.phase >= (last?.reef.phase ?? 0), JSON.stringify(s));
      leastAlignment = Math.min(leastAlignment,...s.pointing);
      if (!peak && s.reef.phase >= .42 && s.reef.phase < .53) {
        peak = await evaluate(`(${measureReef.toString()})()`);
      }
      if (s.reef.phase >= .85 && (!late || late.pupils.some(n=>n<=8))) {
        late = await evaluate(`(${measureReef.toString()})()`);
      }
      last = s;
      if (s.reef.phase === 1) break;
    }
    assert.ok(first && peak && late && last?.reef.phase === 1 && last.reef.breath === 0);
    assert.ok(leastAlignment > .997, 'All three pupils track the passing swimmer: '+leastAlignment);
    assert.ok(last.body[2] < first.body[2]-105, JSON.stringify({first,last}));
    // The same live player frame, with this single mesh removed or its actual
    // inhalation turned off. Closing the three eyes tests their own pixels.
    assert.ok(peak.pupils.every(pixels => pixels > 12), JSON.stringify(peak));
    assert.ok(late.pupils.every(pixels => pixels > 8), JSON.stringify(late));
    assert.ok(peak.coverage > 55000 && peak.displacement > 13000 && peak.contour > 850 &&
      peak.visibleChange > 2500, JSON.stringify(peak));
    assert.deepEqual([peak.error,late.error],[0,0]);
    const envelopes = await evaluate("calls.filter(call=>call.action==='reefBreath')");
    assert.ok(envelopes.length === 1 && Number.isFinite(envelopes[0].pan), JSON.stringify(envelopes));
    assert.deepEqual(logs.filter(line=>/^(error|exception):/.test(line)), []);
    console.log('One physical breath on the public look-back route:', JSON.stringify({
      peak,latePupils:late.pupils,leastAlignment,call:envelopes[0],
    }));
  });
} finally {
  await server.close();
}
