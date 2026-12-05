// Approach the same shoulder from the public reef. An eastward pass sees a
// closed animal, its eye opening and a moving lens; the westward route stays quiet.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

function measureEncounter(sleeping) {
  const game = window.__fernweh, { renderer } = game.debug, animal = renderer.undersea.oculus;
  const { gl, width, height } = renderer;
  const { draw, drawWebs, refract } = animal;
  function picture() {
    renderer.resetHistory();
    renderer.frameCount = 39;
    game.step(0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return rgba;
  }
  function changes(a, b, threshold) {
    let n = 0;
    for (let i = 0; i < a.length; i += 4) {
      const delta = Math.max(Math.abs(a[i]-b[i]), Math.abs(a[i+1]-b[i+1]), Math.abs(a[i+2]-b[i+2]));
      if (delta > threshold) n++;
    }
    return n;
  }
  try {
    const actual = picture();
    if (sleeping) {
      // Remove only the native rest-position and rest-normal attributes.
      // Keep the closed lids, sleep pigment and actual camera constant.
      const visibleShapes = [...new Set(animal.visible.map(item => item.form.model.vao))];
      const restAttributes = [];
      for (const vao of visibleShapes) {
        gl.bindVertexArray(vao);
        for (const loc of [4,5]) {
          if (gl.getVertexAttrib(loc, gl.VERTEX_ATTRIB_ARRAY_ENABLED)) {
            restAttributes.push([vao,loc]);
            gl.disableVertexAttribArray(loc);
          }
        }
      }
      let unmorphed;
      try {
        unmorphed = picture();
      } finally {
        for (const [vao,loc] of restAttributes) {
          gl.bindVertexArray(vao);
          gl.enableVertexAttribArray(loc);
        }
        gl.bindVertexArray(null);
      }
      animal.draw = animal.drawWebs = () => {};
      return { body: changes(actual, picture(), 9), rest: changes(actual, unmorphed, 7), error: gl.getError() };
    }
    // Leave the ordinary gaze and its uniforms untouched. Suppress only the
    // final shader's turning force, so this comparison cannot count the stare.
    animal.refract = function (...args) {
      const bend = this.sweep[3];
      this.sweep[3] = 0;
      try { return refract.apply(this, args); } finally { this.sweep[3] = bend; }
    };
    return { bent: changes(actual, picture(), 4), error: gl.getError() };
  } finally {
    Object.assign(animal, { draw, drawWebs, refract });
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code });
    let held = [];
    async function swim(ticks, ...keys) {
      for (const code of new Set([...keys, ...held]))
        if (held.includes(code) !== keys.includes(code)) await key(code, keys.includes(code));
      held = keys;
      await evaluate(`game.step(${ticks});true`);
    }
    const state = () => evaluate(`(()=>{const s=d.abyssalEye.view, art=d.renderer.undersea.oculus;
      return {p:[...d.traveller.body().pos],wake:s.wake,turn:s.turn,shut:s.shut,gaze:s.gaze,
        visible:s.visible,distance:s.distance,drawn:art.visible.length,turnBend:art.turnBend,fold:s.folding}})()`);
    async function garden(calm = false) {
      held = [];
      await send('Page.navigate', { url: server.url + '?mode=title&seed=42&time=16&quality=1&paused=1&calm='+Number(calm) });
      await waitFor("window.__fernweh?.ready && __fernweh.info().mode==='title'", 'public title coast');
      const xy = await evaluate(`window.game=__fernweh;window.d=game.debug;window.eyeAudio=[];
        const original=d.audio.event.bind(d.audio);d.audio.event=(n,data)=>{
          if(n==='abyssalEye') eyeAudio.push(data);return original(n,data)};
        const rect=document.getElementById('sea').getBoundingClientRect();({x:rect.x+rect.width/2,y:rect.y+rect.height/2})`);
      for (const type of ['mousePressed','mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, ...xy, button: 'left', clickCount: 1 });
      await swim(1);
      await evaluate('d.renderer.undersea.kelp.ready');
      await swim(600); await swim(85,'ShiftLeft'); await swim(35);
      await swim(90,'KeyS'); await swim(22,'KeyA','KeyS'); await swim(160,'KeyS');
      await swim(140,'ShiftLeft','KeyS'); await swim(86);
      assert.ok(await evaluate('d.renderer.undersea.garden.ready'));
      await swim(165,'KeyS');
      assert.ok(await evaluate('d.renderer.undersea.oculus.ready'));
      await swim(62);
      await swim(2,'KeyD','KeyR'); await swim(30,'KeyD'); await swim(108);
      assert.ok(await evaluate("game.info().found.includes('sea-glass-home')"));
    }
    async function enterGallery() {
      await swim(135,'KeyS'); await swim(18,'KeyS','KeyD');
      const sleeping = await state();
      assert.ok(sleeping.visible && sleeping.drawn > 0 && sleeping.wake === 0 && sleeping.shut > .98, JSON.stringify(sleeping));
      return sleeping;
    }
    async function turn() {
      await swim(213,'KeyS');
      const opening = await state();
      assert.ok(opening.wake > .1 && opening.wake < .8 && opening.shut < .9);
      // Track the moving face with the normal C free-look while swimming past.
      await swim(74,'KeyC','KeyS','KeyD'); await swim(24,'KeyC','KeyD');
      const eye = await state();
      assert.ok(eye.turn > opening.turn && eye.distance < 29 && eye.drawn > 0 && eye.shut < .06, JSON.stringify(eye));
      return eye;
    }
    await garden(); await enterGallery();
    const before = await evaluate(`(${measureEncounter.toString()})(true)`);
    assert.ok(before.body > 500 && before.rest > 400 && before.error === 0, JSON.stringify(before));
    const viewing = await turn();
    assert.ok(viewing.turnBend > .3 && viewing.gaze < .05, JSON.stringify(viewing));
    const bending = await evaluate(`(${measureEncounter.toString()})(false)`);
    assert.ok(bending.bent > 300 && bending.error === 0, JSON.stringify(bending));
    await swim(31,'KeyC','KeyD'); await swim(80,'KeyC'); await swim(32,'KeyC','KeyW');
    await swim(60,'KeyC','KeyD'); await swim(70,'KeyC'); await swim(85,'ShiftLeft');
    await swim(90);
    const escaped = await state(), heard = await evaluate('eyeAudio');
    assert.equal(heard.filter(e => e.action === 'stir').length,1);
    assert.ok(!heard.some(e => e.action === 'fold') && !escaped.fold && escaped.turnBend < .01 &&
      escaped.wake === 1 && escaped.distance > viewing.distance + 25, JSON.stringify(escaped));

    await garden();
    const west = [];
    for (const [ticks,keys] of [[140,['KeyS']],[60,['KeyA','KeyS']],[76,[]],[94,['KeyC','KeyS']],
      [115,['KeyC','KeyA']],[136,['KeyC']]]) {
      await swim(ticks,...keys);
      west.push(await state());
    }
    assert.ok(west.every(s => s.wake === 0 && s.turnBend === 0 && s.gaze === 0));
    assert.deepEqual(await evaluate('eyeAudio'),[]);

    await garden(true); await enterGallery();
    const gentle = await turn();
    assert.equal(gentle.turnBend,0);
    assert.deepEqual(logs.filter(line => /^(exception|error):/.test(line)), []);
    console.log('Garden to Oculus:', { sleepingPixels: before.body, restShapePixels: before.rest, turningPixels: bending.bent,
      turnAt: viewing.distance.toFixed(1), gaze: viewing.gaze, escaped: escaped.distance.toFixed(1),
      westWake: west.at(-1).wake, reducedMotionBend: gentle.turnBend });
  });
} finally {
  await server.close();
}
