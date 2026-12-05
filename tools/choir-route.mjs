// Reproduce the wide-camera approach from the title to the first three-eye encounter.
import assert from 'node:assert/strict';

export async function swimToChoir(url, { send, evaluate, waitFor }) {
  await send('Page.navigate', { url: url+'?mode=title&seed=42&time=16&paused=1&quality=1' });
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
  return swim;
}
