// The camera can follow a passing animal while the dolphin holds its course.
// Exercise the game's input collector, traveller and collision-aware camera together.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width:800, height:450 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?mode=fly&seed=5038&paused=1&calm=1' });
    await waitFor('window.__fernweh?.ready', 'ocean');
    await evaluate(`(() => {
      const f = __fernweh, { camera, traveller, land } = f.debug;
      const x = 15430, z = 3630, yaw = 1.78;
      f.teleport({ x,z,y:40 });
      window.startSwim = mode => {
        traveller.dive({ x,z,y:-26,yaw,pitch:0,speed:13,quiet:true });
        camera.mode = mode;
        camera.snap();
        for (let i=0; i<45; i++) traveller.aim(1/30);
        f.step(2);
      };
      window.eye = () => {
        const v = camera.sample(1), p = traveller.body();
        return { forward:v.forward, pos:p.pos, yaw:p.yaw, y:v.pos[1], floor:land.heightAt(v.pos[0],v.pos[2]) };
      };
    })()`);
    const key = (code, down) => send('Input.dispatchKeyEvent', { type:down ? 'keyDown' : 'keyUp', code });
    const tick = n => evaluate(`__fernweh.step(${n});eye()`);
    const angle = (a,b) => Math.acos(Math.max(-1,Math.min(1,a.forward.reduce((v,k,i) => v + k*b.forward[i],0))));
    for (const mode of ['chase','wide','eyes']) {
      const start = () => evaluate(`startSwim('${mode}');eye()`);
      await start();
      const straight = await tick(126);
      await start();
      await key('KeyC',true);
      await key('KeyD',true);
      const abroad = await tick(126);
      await key('KeyD',false);
      const held = await tick(36);
      await key('KeyC',false);
      const centred = await tick(245);
      assert.ok(Math.hypot(...straight.pos.map((x,i)=>x-abroad.pos[i])) < .01);
      assert.ok(angle(straight,abroad) > 1.85, mode+' should look past the shoulder');
      assert.ok(angle(abroad,held) < .03 && angle(centred,straight) < .03);
      assert.ok(abroad.y < -.15 && abroad.floor < abroad.y);
      console.log(mode+' turned '+Math.round(angle(straight,abroad)*180/Math.PI)+'° without changing the path');
    }
    await evaluate(`(()=> {
      const buttons = Array.from({ length:17 },()=>({ pressed:false, value:0 }));
      window.pad = { connected:true, buttons, axes:[0,0,0,0] };
      Object.defineProperty(navigator,'getGamepads',{ configurable:true, value:()=>[pad] });
      startSwim('eyes');
    })()`);
    const straight = await evaluate('eye()');
    await evaluate('pad.buttons[11].pressed=true;pad.axes[2]=-0.8;pad.axes[3]=-0.4');
    const side = await tick(100);
    assert.ok(angle(straight,side)>1.35 && Math.abs(side.yaw-straight.yaw)<.001 && side.forward[1]>.25);
    await evaluate('pad.buttons[11].pressed=false;pad.axes[2]=0;pad.axes[3]=0');
    assert.ok(angle(straight,await tick(250))<.03);
    await evaluate('pad.axes[2]=.8');
    assert.ok(Math.abs((await tick(50)).yaw-straight.yaw)>.1, 'the same stick steers normally after release');
    await evaluate('pad.axes[2]=0;startSwim("eyes")');
    await send('Input.dispatchMouseEvent',{ type:'mouseMoved',x:180,y:335 });
    await key('KeyC',true);
    await send('Input.dispatchMouseEvent',{ type:'mouseMoved',x:640,y:225 });
    const mouse = await tick(30);
    await key('KeyC',false);
    assert.ok(angle(straight,mouse)>.9 && Math.abs(mouse.yaw-straight.yaw)<.001);
    assert.ok(angle(straight,await tick(230))<.03);
    await send('Page.navigate', { url: server.url + '?mode=fly&seed=42&paused=1&calm=1' });
    await waitFor('window.__fernweh?.ready && __fernweh.debug.land.seed===42','reef');
    const clearance = await evaluate(`(async () => {
      const f = __fernweh, { land, traveller, camera } = f.debug;
      const { seaObstacleAt } = await import('/src/world/sea-sites.js');
      const x=-51,z=-58;
      f.teleport({ x,y:30,z });
      traveller.dive({ x,y:land.heightAt(x,z)+5,z,yaw:.47,pitch:-.06,speed:8,quiet:true });
      camera.mode='chase';
      camera.snap();
      for(let i=0;i<60;i++) traveller.aim(1/30);
      f.input.hold('crouch');
      f.input.hold('right');
      let bedRoom=Infinity, penetration=0;
      for(let i=0;i<270;i++) {
        if(i===150) f.input.releaseAll();
        f.tick(1);
        const eye=camera.sample(.5).pos;
        bedRoom=Math.min(bedRoom,eye[1]-land.heightAt(eye[0],eye[2]));
        penetration=Math.max(penetration,seaObstacleAt(land.seed,...eye,land)?.depth||0);
      }
      return { bedRoom,penetration };
    })()`);
    assert.ok(clearance.bedRoom>.10 && clearance.penetration<.05,JSON.stringify(clearance));
    assert.deepEqual(logs.filter(s => /^(error|exception):/.test(s)), []);
    console.log('Right-stick and mouse glances returned to the heading. A sweeping and recentering camera cleared the vault shelf.');
  });
} finally { await server.close(); }
