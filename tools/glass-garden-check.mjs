// Follow the western shoulder from the title reef, sound a real crown, and
// distinguish its local color response from the ocean-wide echo pass.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

function measureGarden() {
  const game = window.__fernweh, { renderer } = game.debug;
  const { gl, width, height } = renderer, garden = renderer.undersea.garden;
  const { draw } = garden;
  function picture() {
    renderer.resetHistory();
    renderer.frameCount = 39;
    game.step(0);
    const pixels = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  }
  function countChanges(a, b, threshold) {
    let count = 0;
    for (let i = 0; i < a.length; i += 4) {
      const delta = Math.max(Math.abs(a[i]-b[i]), Math.abs(a[i+1]-b[i+1]), Math.abs(a[i+2]-b[i+2]));
      if (delta > threshold) count++;
    }
    return count;
  }
  try {
    const normal = picture();
    garden.draw = function (...args) {
      const age = this.call[3];
      this.call[3] = -1;
      try { return draw.apply(this, args); } finally { this.call[3] = age; }
    };
    const quietVessels = picture();
    garden.draw = () => {};
    const noVessels = picture();
    return {
      instances: garden.forms.flatMap(form => form.lods.map(lod => lod.count)),
      visible: countChanges(quietVessels, noVessels, 10),
      responding: countChanges(normal, quietVessels, 4),
      age: garden.call[3], error: gl.getError(),
    };
  } finally {
    garden.draw = draw;
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ evaluate, send, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?seed=42&mode=title&time=16&quality=1&paused=1' });
    await waitFor("window.__fernweh?.ready && __fernweh.info().mode === 'title'", 'title coast');
    const point = await evaluate(`window.game=__fernweh;window.d=game.debug;window.events=[];
      const audio=d.audio.event.bind(d.audio);d.audio.event=(name,data)=>{
        if(name==='abyssalEye'||name==='dolphinEcho'||name==='dolphinClick')events.push({name,...data});
        return audio(name,data)};
      const r=document.getElementById('sea').getBoundingClientRect();({x:r.x+r.width/2,y:r.y+r.height/2})`);
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code });
    let held = [];
    async function swim(ticks, ...controls) {
      for (const code of new Set([...held, ...controls]))
        if (held.includes(code) !== controls.includes(code)) await key(code, controls.includes(code));
      held = controls;
      await evaluate(`game.step(${ticks});true`);
    }

    await swim(1);
    await evaluate('d.renderer.undersea.kelp.ready');
    await swim(600);
    await swim(85, 'ShiftLeft');
    await swim(35);
    await swim(90, 'KeyS');
    await swim(22, 'KeyA', 'KeyS');
    await swim(160, 'KeyS');
    await swim(140, 'ShiftLeft', 'KeyS');
    await swim(86);
    assert.ok(await evaluate('d.renderer.undersea.garden.ready'), 'the native sponge forms load before the ridge');
    await swim(165, 'KeyS');
    await swim(62);
    const idle = await evaluate(`(${measureGarden.toString()})()`);
    assert.ok(idle.instances.length === 6 && idle.visible > 1000 && idle.responding === 0 && idle.age < 0, JSON.stringify(idle));
    await swim(2, 'KeyR', 'KeyD');
    await swim(30, 'KeyD');
    await swim(36);
    const reply = await evaluate(`(${measureGarden.toString()})()`);
    assert.ok(reply.age > .3 && reply.age < 1 && reply.responding > 120 && reply.visible > 2500, JSON.stringify(reply));
    const echo = await evaluate("events.find(e => e.name==='dolphinEcho')");
    assert.equal(echo?.kind, 'glassGarden');
    assert.equal(echo.target.id, 'sea-glass-home');
    assert.ok(echo.range < 50 && Math.abs(echo.pan) <= 1, JSON.stringify(echo));

    await swim(72);
    await swim(175, 'KeyS');
    await swim(0);
    const seen = await evaluate("d.wonders.found['sea-glass-home']");
    assert.ok(seen?.kind === 'glassGarden' && seen.depth > 170 && seen.depth < 230, JSON.stringify(seen));
    assert.equal(await evaluate("events.some(e=>e.name==='abyssalEye' && ['watch','fold'].includes(e.action))"), false);
    const pos = await evaluate('[...d.traveller.body().pos]');
    await key('KeyJ', true); await key('KeyJ', false);
    await swim(60);
    const journal = await evaluate(`(()=>{const j=document.querySelector('#journal');return {
      open:!j.hidden,entries:[...j.querySelectorAll('.side>ol>li')].map(row=>row.innerText),
      chart:j.querySelector('canvas[aria-label]')?.getAttribute('aria-label')}})()`);
    assert.ok(journal.open && journal.entries.some(entry => entry.includes('The Glass Garden') && /\d+ m deep/i.test(entry)), JSON.stringify(journal));
    assert.match(journal.chart, /The Glass Garden/);
    assert.deepEqual(await evaluate('[...d.traveller.body().pos]'), pos);
    assert.deepEqual([idle.error, reply.error], [0, 0]);
    assert.deepEqual(logs.filter(line => /^(exception|error):/.test(line)), []);
    console.log('The west ridge from the public reef:', JSON.stringify({ idle, reply, range: echo.range, entry: seen.name, depth: seen.depth }));
  });
} finally {
  await server.close();
}
