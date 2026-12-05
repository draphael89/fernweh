// Swim from the public title, hear the first breath, follow its travelling
// deformation, sound the distant structure and cross over its sculpted crown.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';
import { swimToChoir } from './choir-route.mjs';

function measureSection(index) {
  const game = window.__fernweh, renderer = game.debug.renderer;
  const { gl, width, height } = renderer;
  const section = renderer.undersea.oculus.reef.sections[index];
  const methods = ['draw','drawShadow'], originals = methods.map(key => section[key]);
  let mode = 'live';

  function sample() {
    renderer.resetHistory();
    renderer.frameCount = 39;
    game.step(0);
    const depth = new Float32Array(width * height), color = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,renderer.post.opaque.target.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0,0,width,height,gl.RED,gl.FLOAT,depth);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
    gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,color);
    return {depth,color};
  }

  try {
    methods.forEach((key,i) => {
      section[key] = function(frame) {
        if (mode === 'removed' || !this.shown) return;
        const {uWaveAge,uBreath} = this.uniforms;
        if (mode === 'rest') Object.assign(this.uniforms,{uWaveAge:-1,uBreath:[0,-1]});
        try { originals[i].call(this,frame); }
        finally { Object.assign(this.uniforms,{uWaveAge,uBreath}); }
      };
    });
    const live = sample();
    mode = 'rest'; const rest = sample();
    mode = 'removed'; const removed = sample();
    let surface = 0, moved = 0, outline = 0, colorChange = 0, distantMotion = 0;
    for (let i=0;i<live.depth.length;i++) {
      const here = Math.abs(live.depth[i]-removed.depth[i])>.75;
      const was = Math.abs(rest.depth[i]-removed.depth[i])>.75;
      if (!here && !was) continue;
      if (here) surface++;
      if (here !== was) outline++;
      if (Math.abs(live.depth[i]-rest.depth[i])>.75) {
        moved++;
        if (Math.min(live.depth[i],rest.depth[i])>120) distantMotion++;
      }
      const k=i*4, a=live.color, b=rest.color;
      if (Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]))>6) colorChange++;
    }
    return { index,surface,moved,outline,colorChange,distantMotion,error:gl.getError() };
  } finally {
    methods.forEach((key,i) => { section[key] = originals[i]; });
  }
}

const server = await startServer({quiet:true});
try {
  await withPage({width:960,height:540},async ({send,evaluate,waitFor,logs}) => {
    const swim = await swimToChoir(server.url,{send,evaluate,waitFor});
    const ray = () => evaluate(`(() => {const b=d.traveller.body(),c=Math.cos(b.pitch);
      const nose=[Math.sin(b.yaw)*c,Math.sin(b.pitch),-Math.cos(b.yaw)*c];
      return {pos:b.pos,forward:d.camera.swimReef?.raycast(b.pos,nose,240),
        down:d.camera.swimReef?.raycast(b.pos,[0,-1,0],280),bed:b.agl,form:b.form,
        age:d.abyssalEye.view.choirRidge?.waveAge,fold:d.abyssalEye.view.folding};
    })()`);
    const measure = index => evaluate(`(${measureSection.toString()})(${index})`);
    await evaluate(`window.returns=[];const event=d.audio.event.bind(d.audio);
      d.audio.event=(name,data)=>{if(name==='dolphinClick'||name==='dolphinEcho')returns.push({name,data,tick:game.info().tick});return event(name,data)};true`);
    assert.ok((await evaluate('Promise.all(d.renderer.undersea.oculus.reef.sections.map(s=>s.ready))')).every(Boolean));
    await swim(620,'KeyW'); await swim(320);
    await swim(42,'KeyC','KeyA','KeyS'); await swim(89,'KeyC','KeyA');
    const quiet = await measure(2);
    await swim(430,'KeyC');
    const heel = await measure(0);
    await swim(101,'KeyA'); await swim(105,'ShiftLeft','KeyS'); await swim(50,'ShiftLeft');
    await swim(60,'KeyS'); await swim(100);
    await swim(50,'KeyA','ShiftLeft'); await swim(55,'ShiftLeft'); await swim(34,'ShiftLeft','KeyS');
    const sounding = await ray(), middle = await measure(1);
    await swim(2,'ShiftLeft','KeyR');
    // Switch back to chase as the sound travels. The dolphin provides scale at the rim.
    await swim(1,'KeyV'); await swim(47);
    await swim(24,'KeyC','KeyS'); await swim(24,'KeyC','KeyD');
    const crown = await measure(2);
    await swim(120,'KeyC'); await swim(10,'KeyC','KeyD'); await swim(65,'KeyC');
    // Coast while the far plates rise against the rock, then sprint over them.
    await swim(165,'KeyC','ShiftLeft');
    const crossing = await ray();
    await swim(75,'KeyC','ShiftLeft'); await swim(45,'KeyC','KeyD'); await swim(155,'KeyC');
    const passed = await ray();
    const sounds = await evaluate("({calls:calls.filter(c=>['reefBreath','ridgeLift'].includes(c.action)),returns})");
    console.log('Canyon route:',JSON.stringify({quiet,heel,middle,crown,sounding,crossing,passed,sounds}));
    assert.deepEqual([quiet,heel,middle,crown].map(x=>x.error),[0,0,0,0]);
    assert.ok(quiet.surface>1000 && quiet.moved===0 && quiet.colorChange===0,JSON.stringify(quiet));
    assert.ok(heel.surface>600 && heel.moved>300,JSON.stringify(heel));
    assert.ok(middle.surface>3000 && middle.moved>1500,JSON.stringify(middle));
    assert.ok(crown.moved>3000 && crown.distantMotion>2000 && crown.outline>500 && crown.colorChange>2000,JSON.stringify(crown));
    assert.ok(sounding.forward>110 && sounding.forward<190 && sounding.age>7 && sounding.age<9,JSON.stringify(sounding));
    assert.ok(crossing.form==='dolphin' && !crossing.fold && crossing.down>1 && crossing.down<45 &&
      crossing.bed>crossing.down+100 && passed.pos[2]>crossing.pos[2]+60,JSON.stringify({crossing,passed}));
    assert.deepEqual(sounds.calls.map(c=>c.action),['reefBreath','ridgeLift']);
    const [local,far] = sounds.calls;
    assert.ok(far.tick-local.tick>600 && far.tick-local.tick<900 && far.range>120);
    assert.equal(sounds.returns.length,2);
    const [click,echo] = sounds.returns;
    assert.deepEqual([click.name,echo.name],['dolphinClick','dolphinEcho']);
    assert.ok(echo.data.kind==='rockFace' && Math.abs(echo.data.range-sounding.forward)<12,JSON.stringify(echo));
    assert.deepEqual(logs.filter(l=>/^(error|exception):/.test(l)),[]);
  });
} finally { await server.close(); }
