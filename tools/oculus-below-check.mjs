// Meet the eye from the public reef, once by holding its gaze and once by sounding.
// The game camera, collisions, simulation clock, input and rendered passes stay live.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

function compareEyePasses() {
  const game = window.__fernweh, { renderer } = game.debug, { gl, width, height } = renderer;
  const eye = renderer.undersea.oculus;
  const { draw, drawWebs, refract } = eye;
  function picture() {
    renderer.resetHistory();
    renderer.frameCount = 39;
    game.step(0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const rgba = new Uint8Array(4 * width * height);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return rgba;
  }
  function changed(a, b, threshold) {
    let count = 0;
    for (let i = 0; i < a.length; i += 4)
      if (Math.max(Math.abs(a[i]-b[i]), Math.abs(a[i+1]-b[i+1]), Math.abs(a[i+2]-b[i+2])) > threshold) count++;
    return count;
  }
  try {
    const played = picture();
    eye.refract = () => false;
    const clear = picture();
    eye.draw = eye.drawWebs = () => {};
    const empty = picture();
    return { lensPixels: changed(played, clear, 3), bodyPixels: changed(clear, empty, 9),
      rendered: eye.visible.length, warp: eye.warp, error: gl.getError() };
  } finally {
    Object.assign(eye, { draw, drawWebs, refract });
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ evaluate, send, waitFor, logs }) => {
    const step = ticks => evaluate(`game.step(${ticks}); true`);
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code });
    async function tap(code) { await key(code, true); await key(code, false); }
    let held = new Set();
    async function release() {
      for (const code of held) await key(code,false);
      held.clear();
    }
    // Track the travelling eye with the same keys a swimmer uses. The ridge
    // reveal moves the globe several body lengths while the fan unfolds.
    async function follow(ticks, until, sprint = false) {
      for (let i=0; i<ticks; i+=6) {
        const steer = await evaluate(`(()=>{
          const b=d.traveller.body(), v=d.abyssalEye.view, s=state();
          const [x,y,z]=v.eyePosition;
          const dx=x-b.x, dy=y-b.y, dz=z-b.z;
          const yaw=Math.atan2(dx,-dz)-b.yaw, pitch=Math.atan2(dy,Math.hypot(dx,dz));
          return { ...s, yaw:Math.atan2(Math.sin(yaw),Math.cos(yaw)), dy:pitch-b.pitch };
        })()`);
        if (until(steer)) return true;
        const keys = new Set();
        if (sprint) keys.add('ShiftLeft');
        if (Math.abs(steer.yaw)>.055) keys.add(steer.yaw<0?'KeyA':'KeyD');
        if (Math.abs(steer.dy)>.12) keys.add(steer.dy<0?'KeyS':'KeyW');
        for (const code of held) if (!keys.has(code)) await key(code,false);
        for (const code of keys) if (!held.has(code)) await key(code,true);
        held=keys;
        await step(6);
      }
      return until(await evaluate('state()'));
    }
    async function prepare(calm, sprint = false) {
      await release();
      await send('Page.navigate', { url: server.url + '?mode=title&seed=42&time=19.3&quality=1&paused=1&calm=' + Number(calm) });
      await waitFor("window.__fernweh?.ready && __fernweh.info().mode === 'title'", 'title coast');
      await evaluate(`window.game=__fernweh; window.d=game.debug; window.events=[]; const audio=d.audio.event.bind(d.audio);
        d.audio.event=(name,data)=>{if(name==='abyssalEye'||name==='dolphinEcho') events.push({name,...data});return audio(name,data)};
        const past=[], advance=d.abyssalEye.step;
        d.abyssalEye.step=(dt,body,camera,time,...args)=>{
          const wasFolded=d.abyssalEye.folded;
          past.push({time,pos:[...body.pos]});
          while(past[0].time<time-3.6) past.shift();
          advance(dt,body,camera,time,...args);
          if(!wasFolded && d.abyssalEye.folded) window.foldPath={start:[...body.pos],end:past[0].pos};
        };
        window.state=()=>{const v=d.abyssalEye.view;return {pos:[...d.traveller.body().pos],gaze:v?.gaze,
          folded:!!v?.folding,grace:v?.grace,pupil:v?.pupil,mode:game.info().mode}};
        document.getElementById('sea').click(); game.step(1);d.renderer.undersea.kelp.ready.then(()=>true)`);
      await step(600);
      await key('ShiftLeft', true); await step(85); await key('ShiftLeft', false);
      await step(35); await key('KeyS', true); await step(90); await key('KeyS', false);
      await step(140);
      await key('KeyS', true); await key('ShiftLeft', true); await step(180); await key('ShiftLeft', false);
      if (sprint) await key('KeyS', false);
      await step(100);
      assert.ok(await evaluate('d.renderer.undersea.oculus.ready'), 'authored eye should load on this dive');
      // Finish the descent into the line of the sleeping ridge, then steer
      // toward its moving globe. A straight pass is now a peaceful exit.
      if (sprint) await key('KeyS',true);
      await step(240); await key('KeyS',false);
      if (sprint) {
        assert.ok(await follow(660, s=>s.gaze>.10), 'the sprint starts with an awake eye in view');
        await release();
        return;
      }
      assert.ok(await follow(660,s=>s.gaze>.29 && !s.folded),'able to hold a moving eye in view');
      await release();
      const start = await evaluate('state()');
      assert.ok(start.gaze > .25 && start.gaze < .75 && !start.folded);
      assert.ok(await evaluate("game.info().found.includes('oculus-home')"));
      return start;
    }
    await prepare(false);
    for (const code of ['KeyJ', 'KeyP']) {
      const before = await evaluate('state()');
      await tap(code); await step(210);
      const during = await evaluate('state()');
      assert.deepEqual(during.pos, before.pos);
      assert.equal(during.gaze, before.gaze);
      assert.equal(during.folded, false);
      await tap(code);
    }
    assert.ok(await follow(420,s=>s.gaze>.55));
    const view = await evaluate(`(${compareEyePasses.toString()})()`);
    assert.ok(view.rendered > 0 && view.bodyPixels > 2500 && view.warp > .1 && view.lensPixels > 100, JSON.stringify(view));
    assert.ok(await follow(440,s=>s.folded));
    await release();
    assert.ok(await evaluate('state().folded'), 'the sustained gaze should now carry the swimmer back');
    const {after,path}=await evaluate(`(()=>{
      for(let i=0; i<190 && d.abyssalEye.folded; i++) game.tick(1);
      return {after:state(),path:window.foldPath};
    })()`);
    const distance = Math.hypot(...after.pos.map((n,i) => n-path.start[i]));
    const endpointError = Math.hypot(...after.pos.map((n,i) => n-path.end[i]));
    assert.ok(distance > 20 && endpointError < .08 && !after.folded && after.grace > 5,
      JSON.stringify({path,after,distance,endpointError}));
    const actions = await evaluate("events.filter(e=>e.name==='abyssalEye').map(e=>e.action)");
    assert.ok(actions.includes('watch') && actions.includes('sighting') && actions.includes('fold'));
    await key('ShiftLeft', true); await key('KeyW', true); await step(180);
    assert.ok((await evaluate('state()')).pos[1] > after.pos[1]+28, 'normal ascent resumes');
    await key('KeyW', false); await key('ShiftLeft', false);

    await prepare(true);
    assert.ok(await follow(420,s=>s.gaze>.55));
    await release();
    const calm = await evaluate(`(${compareEyePasses.toString()})()`);
    assert.ok(calm.bodyPixels > 2500 && calm.warp === 0 && calm.lensPixels === 0, JSON.stringify(calm));
    await key('KeyR', true); await step(2); await key('KeyR', false);
    const closed = await evaluate('state()');
    assert.ok(closed.pupil < .05 && closed.grace > 4 && closed.gaze < .05);
    await key('KeyW', true); await key('ShiftLeft', true); await step(225);
    const calls = await evaluate('events');
    assert.ok(calls.some(e=>e.action==='break') && !calls.some(e=>e.action==='fold'));
    assert.ok(calls.some(e=>e.name==='dolphinEcho' && e.kind==='abyssalEye'));
    // A sprint aimed directly at the globe grazes it nose-first. A
    // center-only collider lets nearly two metres of rostrum through here.
    await prepare(false, true);
    await key('ShiftLeft',true);
    const contact = await evaluate(`(async()=>{
      const { mantleContact } = await import('/src/world/abyssal-eye.js');
      const { forwardOf } = await import('/src/sim/flight.js');
      let nose = 0, eye = 0, distance = Infinity, fullyLoaded = true, drawnAtClosest = false;
      for (let i=0; i<180; i++) {
        game.tick(1);
        const pod=d.abyssalEye.view, b=d.traveller.pose(1), axis=forwardOf(b.yaw,b.pitch);
        const tip=b.pos.map((n,k)=>n+2.28*axis[k]);
        nose=Math.max(nose,mantleContact(pod,...tip)?.depth||0);
        eye=Math.max(eye,mantleContact(pod,...d.camera.sample(1).pos)?.depth||0);
        fullyLoaded &&= d.renderer.undersea.oculusReady;
        if (pod.distance < distance) {
          distance = pod.distance;
          game.step(0);
          drawnAtClosest = d.renderer.undersea.oculus.visible.length > 0;
        }
      }
      return { nose, eye, distance, fullyLoaded, drawnAtClosest };
    })()`);
    assert.ok(contact.fullyLoaded && contact.drawnAtClosest && contact.distance < 12 && contact.nose < .08 && contact.eye < .08, JSON.stringify(contact));
    console.log('Loaded sprint contact', contact);
    assert.deepEqual([view.error, calm.error], [0,0]);
    assert.deepEqual(logs.filter(l => /^(error|exception):/.test(l)), []);
    console.log('Eye and lens pixels', view.bodyPixels, view.lensPixels, '· reduced motion', calm.bodyPixels, calm.lensPixels,
      '· return distance', distance.toFixed(1), 'm. The journal, photograph and sonar interruption passed.');
  });
} finally {
  await server.close();
}
