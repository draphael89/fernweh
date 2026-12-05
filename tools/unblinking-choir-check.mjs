// Descend through the public Glass Garden and coast below the gathering.
// Compare the three eyes and their individual lighting in the moving player's view.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

function measureFaces() {
  const game = window.__fernweh, { renderer } = game.debug, art = renderer.undersea.oculus;
  const { gl, width, height } = renderer, { update } = art;
  let changedRole = -1, change = '';
  const pupils = [];
  const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  function render() {
    renderer.resetHistory();
    renderer.frameCount = 39;
    game.step(0);
    const pixels = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  }
  function difference(original, compared, eye) {
    let count = 0, sumX = 0, sumY = 0;
    for (let i = 0; i < original.length; i += 4) {
      const p = i / 4, x = p % width, y = Math.floor(p/width);
      if (eye && (x-eye.x)**2 + (y-eye.y)**2 > eye.radius**2) continue;
      const delta = Math.max(Math.abs(original[i]-compared[i]), Math.abs(original[i+1]-compared[i+1]),
        Math.abs(original[i+2]-compared[i+2]));
      if (delta > 7) {
        count++; sumX += x; sumY += y;
      }
    }
    return { count, x: sumX / Math.max(1,count) / width, y: sumY / Math.max(1,count) / height };
  }
  try {
    // Hold position, lighting and the shared gaze lens fixed. Remove one
    // eye's open posture, then one member's own light and crown response.
    art.update = function (...args) {
      update.apply(this,args);
      const [frame] = args;
      for (const item of this.visible) {
        const u = item.uniforms;
        const role = u.uChoir[0];
        if (role >= 0 && !pupils[role]) {
          const ray = u.uEyeWorld.map((n,i)=>n-frame.uCamPos[i]);
          const depth = dot(ray,frame.uCamFwd);
          pupils[role] = {
            x: (.5 + .5*dot(ray,frame.uCamRight)/(depth*frame.uTan[0]))*width,
            y: (.5 + .5*dot(ray,frame.uCamUp)/(depth*frame.uTan[1]))*height,
            radius: 1.55*height*u.uLife[0]/(depth*frame.uTan[1]),
          };
        }
        if (role !== changedRole) continue;
        if (change === 'lid') u.uShut = 1;
        if (change === 'light') u.uChoir[1] = 0;
      }
    };
    const original = render(), shut = [], dark = [];
    for (const role of [0,1,2]) {
      changedRole = role;
      change = 'lid'; shut.push(difference(original, render(), pupils[role]));
      change = 'light'; dark.push(difference(original, render()));
    }
    return { shut, dark, pupils, error: gl.getError() };
  } finally {
    art.update = update;
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ evaluate, send, waitFor, logs }) => {
    await send('Page.navigate', {url: server.url + '?mode=title&seed=42&time=16&quality=1&paused=1'});
    await waitFor("window.__fernweh?.ready && __fernweh.info().mode === 'title'", 'public coast');
    const point = await evaluate(`window.game=__fernweh;window.d=game.debug;window.heard=[];
      const audio=d.audio.event.bind(d.audio);d.audio.event=(name,data)=>{
        if(name==='abyssalEye')heard.push({...data,tick:game.info().tick});return audio(name,data)};
      const box=document.getElementById('sea').getBoundingClientRect();({x:box.x+box.width/2,y:box.y+box.height/2})`);
    for (const type of ['mousePressed','mouseReleased'])
      await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    let held = [];
    async function swim(ticks,...keys) {
      for (const code of new Set([...held,...keys])) {
        if (held.includes(code) !== keys.includes(code))
          await send('Input.dispatchKeyEvent',{type: keys.includes(code) ? 'keyDown' : 'keyUp',code});
      }
      held = keys;
      await evaluate(`game.step(${ticks});true`);
    }
    const state = () => evaluate(`(()=>{const v=d.abyssalEye.view;return {id:v.id,fold:v.folding,gaze:v.gaze,
      depth:-d.traveller.body().y,roster:[v,...v.kin].sort((a,b)=>a.choirRole-b.choirRole)
        .map(a=>({role:a.choirRole,reveal:a.choirReveal,shut:a.shut})),distance:v.distance}})()`);

    await swim(1); await evaluate('d.renderer.undersea.kelp.ready');
    await swim(600); await swim(85,'ShiftLeft'); await swim(35);
    await swim(90,'KeyS'); await swim(22,'KeyA','KeyS'); await swim(160,'KeyS');
    await swim(140,'ShiftLeft','KeyS'); await swim(86);
    assert.ok(await evaluate('d.renderer.undersea.garden.ready'));
    await swim(165,'KeyS');
    assert.ok(await evaluate('d.renderer.undersea.oculus.ready'));
    await swim(62); await swim(2,'KeyD','KeyR'); await swim(30,'KeyD'); await swim(108);
    assert.ok(await evaluate("game.info().found.includes('sea-glass-home')"));

    await swim(1340,'KeyS'); await swim(4,'KeyD'); await swim(580);
    await swim(24,'KeyC','KeyW');
    await swim(156,'KeyC');
    const approach = await state();
    assert.equal(approach.id,'oculus-choir');
    assert.ok(approach.depth > 360 && approach.depth < 390 && approach.gaze === 0, JSON.stringify(approach));
    assert.deepEqual(approach.roster.map(a=>[a.role,a.shut]),[[0,1],[1,0],[2,0]]);
    const early = await evaluate(`(${measureFaces.toString()})()`);
    assert.equal(early.pupils.length,3);
    assert.equal(early.shut[0].count,0);
    assert.ok(early.shut.slice(1).every(mask=>mask.count > 8), JSON.stringify(early));

    await swim(252,'KeyC');
    const solo = await state();
    assert.ok(solo.roster[0].reveal > .92 && solo.roster[0].shut < .08 &&
      solo.roster.slice(1).every(a=>a.reveal < .04 && a.shut === 0), JSON.stringify(solo));
    await swim(104,'KeyC');
    const raking = await state();
    assert.ok(raking.roster[1].reveal > raking.roster[2].reveal+.2 && raking.gaze === 0, JSON.stringify(raking));
    await swim(180,'KeyC');
    const chorus = await state();
    assert.ok(chorus.roster.every(a=>a.reveal > .98 && a.shut === 0) && !chorus.fold, JSON.stringify(chorus));
    const full = await evaluate(`(${measureFaces.toString()})()`);
    assert.ok(full.shut.every(mask=>mask.count > 40 && mask.x > .05 && mask.x < .95 && mask.y > .05 && mask.y < .95),
      JSON.stringify(full));
    assert.ok(full.shut[1].x+.05 < full.shut[0].x && full.shut[0].x+.05 < full.shut[2].x, JSON.stringify(full.shut));
    assert.ok(full.dark.every(mask=>mask.count > 60), JSON.stringify(full.dark));

    await swim(38,'KeyC'); await swim(90,'KeyC','ShiftLeft'); await swim(100,'KeyC','KeyA');
    await swim(85,'KeyC'); await swim(90,'KeyD');
    const notes = await evaluate("heard.filter(e=>e.action==='choirNote')");
    assert.deepEqual(notes.map(e=>e.role),[0,1,2]);
    assert.ok(notes.every(e=>Number.isFinite(e.pan)) && notes[1].pan < notes[0].pan && notes[2].pan > notes[1].pan);
    assert.ok(await evaluate("game.info().found.includes('oculus-choir') && !heard.some(e=>e.action==='fold')"));
    assert.ok((await state()).distance > chorus.distance + 25);
    assert.deepEqual([early.error,full.error], [0,0]);
    assert.deepEqual(logs.filter(line=>/^(error|exception):/.test(line)), []);
    console.log('The three eyes on the public descent:', JSON.stringify({early:early.shut,final:full.shut,
      revealedPixels:full.dark.map(mask=>mask.count),notes:notes.map(e=>[e.role,e.pan])}));
  });
} finally { await server.close(); }
