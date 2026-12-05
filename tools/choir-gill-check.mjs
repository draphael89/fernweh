// From the public title, turn down the luminous fork, coast under its arches,
// get pushed backwards by the exhale, then swim out through the second mouth.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';
import { swimToChoir } from './choir-route.mjs';

function surveyGill() {
  const { traveller, camera, abyssalEye, renderer } = window.__fernweh.debug;
  const body = traveller.body(), field = abyssalEye.view.choirRidge.gill;
  return { pos: [...body.pos], depth: -body.y, bed: body.agl, speed: body.speed,
    form: body.form, heading: body.yaw, along: field.along, flow: field.flow,
    travel: renderer.undersea.oculus.reef.gill.uniforms.uTravel,
    roof: camera.swimReef?.raycast(body.pos,[0,1,0],100), fold: abyssalEye.view.folding };
}

// Isolate the vault in actual opaque depth, then the passing particles in the
// final composite. Every sample reuses this exact player position and clock.
function inspectVault() {
  const game = window.__fernweh, {renderer} = game.debug;
  const {gl,width,height} = renderer, gill = renderer.undersea.oculus.reef.gill;
  const draw = gill.draw, shadow = gill.drawShadow, current = gill.drawCurrent;
  let pose = 'live', motes = 'live';

  function sculpt(original,frame) {
    if (pose === 'absent' || !gill.shown) return;
    const state = gill.uniforms.uGillState;
    if (pose === 'intake') gill.uniforms.uGillState = [state[0],5,0,state[3]];
    try { original.call(gill,frame); }
    finally { gill.uniforms.uGillState = state; }
  }
  function frame() {
    renderer.resetHistory(); renderer.frameCount = 39;
    game.step(0);
    const depth = new Float32Array(width*height), rgb = new Uint8Array(width*height*4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,renderer.post.opaque.target.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0,0,width,height,gl.RED,gl.FLOAT,depth);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
    gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,rgb);
    return {depth,rgb};
  }
  const different = (a,b,k) => Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]))>7;
  try {
    gill.draw = f => sculpt(draw,f);
    gill.drawShadow = f => sculpt(shadow,f);
    gill.drawCurrent = function(f,water) {
      if (motes === 'absent' || !this.shown) return;
      const at = this.uniforms.uTravel;
      if (motes === 'upstream') this.uniforms.uTravel += 1.2;
      try { current.call(this,f,water); }
      finally { this.uniforms.uTravel = at; }
    };
    const live = frame();
    motes = 'upstream'; const advected = frame();
    motes = 'absent'; const bare = frame();
    pose = 'intake'; const intake = frame();
    pose = 'absent'; const removed = frame();
    let surface=0,opening=0,silhouette=0,lit=0,particles=0,drifting=0;
    for (let i=0;i<bare.depth.length;i++) {
      const here = Math.abs(bare.depth[i]-removed.depth[i])>.2;
      const was = Math.abs(intake.depth[i]-removed.depth[i])>.2;
      if (here) surface++;
      if (here!==was) silhouette++;
      if ((here||was) && Math.abs(intake.depth[i]-bare.depth[i])>.12) opening++;
      if ((here||was) && different(intake.rgb,bare.rgb,i*4)) lit++;
      if (different(live.rgb,bare.rgb,i*4)) {
        particles++;
        if (different(live.rgb,advected.rgb,i*4)) drifting++;
      }
    }
    return {surface,opening,silhouette,lit,particles,drifting,error:gl.getError()};
  } finally {
    gill.draw=draw; gill.drawShadow=shadow; gill.drawCurrent=current;
  }
}

const server = await startServer({quiet:true});
try {
  await withPage({width:960,height:540},async page => {
    const {evaluate,logs} = page, swim = await swimToChoir(server.url,page);
    const state = () => evaluate(`(${surveyGill.toString()})()`);
    await swim(620,'KeyW'); await swim(320); await swim(42,'KeyC','KeyA','KeyS'); await swim(89,'KeyC','KeyA');
    await swim(430,'KeyC'); await swim(101,'KeyA'); await swim(105,'ShiftLeft','KeyS');
    await swim(50,'ShiftLeft'); await swim(60,'KeyS'); await swim(100);
    await swim(50,'KeyA','ShiftLeft'); await swim(55,'ShiftLeft'); await swim(34,'ShiftLeft','KeyS');
    assert.ok(await evaluate('d.renderer.undersea.oculus.reef.gill.ready'));
    assert.ok(await evaluate('d.renderer.undersea.oculus.reef.gill.contactData?.index.length>100'));
    await swim(1,'KeyV','KeyS'); await swim(10,'KeyA','KeyS'); await swim(145,'KeyS');
    await swim(305); await swim(48,'KeyS');
    const inside = await state();
    // Look up the nave over the dolphin’s shoulder while its hull keeps coasting.
    await swim(65,'KeyC','KeyW','KeyA'); const intake = await state();
    await swim(51,'KeyC','KeyA');
    await swim(143,'KeyC'); const held = await state();
    const pixels = await evaluate(`(${inspectVault.toString()})()`);
    await swim(226,'KeyC'); const carried = await state();
    await swim(30,'ShiftLeft'); await swim(31,'ShiftLeft','KeyA'); await swim(63,'ShiftLeft');
    await swim(24,'ShiftLeft','KeyA'); await swim(25,'ShiftLeft','KeyD','KeyW');
    await swim(65,'KeyD','KeyW'); const clear = await state();
    const turns = await evaluate("calls.filter(c=>c.action==='gillTurn')");
    console.log('Public gill passage:',JSON.stringify({inside,held,carried,clear,pixels,turns}));
    assert.ok(inside.form==='dolphin' && inside.flow>4 && inside.along>7 && inside.along<23 &&
      inside.roof>3 && inside.roof<60 && inside.bed>150,JSON.stringify(inside));
    assert.ok(intake.flow>0 && intake.travel>inside.travel+1 && carried.travel<held.travel-20,
      'The rendered current must advance into the chamber, then carry motes back through it');
    assert.ok(held.flow< -18 && held.along>42 && held.roof>3 && !held.fold,JSON.stringify(held));
    assert.ok(carried.along<held.along-2 && carried.speed>14 && carried.flow< -18 &&
      Math.abs(held.heading-carried.heading)<.01,JSON.stringify({held,carried}));
    assert.ok(clear.along<0 && clear.roof==null && clear.pos[2]>-267 && clear.form==='dolphin',JSON.stringify(clear));
    assert.ok(turns.length===1 && Number.isFinite(turns[0].pan) && turns[0].range<28,JSON.stringify(turns));
    assert.ok(pixels.surface>10000 && pixels.opening>2400 && pixels.silhouette>600 && pixels.lit>1200,JSON.stringify(pixels));
    assert.ok(pixels.particles>300 && pixels.drifting>170 && pixels.error===0,JSON.stringify(pixels));
    assert.deepEqual(logs.filter(l=>/^(error|exception):/.test(l)),[]);
  });
} finally { await server.close(); }
