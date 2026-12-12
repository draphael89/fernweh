// Same positions sampled in the overhead and underwater glacier review.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

async function swimTrip() {
  const f = __fernweh,
    d = f.debug,
    land = d.land,
    gl = d.renderer.gl;
  const { openLead, openWaterAt } = await import('/src/world/ice-map.js');
  const x = 7200.916,
    floe = 7468.351,
    lead = 7453.351;
  f.setMode('fly');
  f.teleport({ x, y: 25, z: floe });
  f.setTime(14);
  const ice = land.iceDraftAt(x, floe),
    open = land.iceDraftAt(x, lead);
  const reads = gl.readPixels.bind(gl);
  let repeatedReads = 0;
  gl.readPixels = (...args) => {
    repeatedReads++;
    return reads(...args);
  };
  for (let k = 0; k < 360; k++) land.iceDraftAt(x, floe + ((lead - floe) * k) / 359);
  gl.readPixels = reads;
  const goal = openLead(land, x, floe, 0);
  const rejected = !d.traveller.dive({ x, z: floe, quiet: true });
  function sample() {
    const me = d.traveller.body();
    return { pos: me.pos, form: me.form, open: openWaterAt(land, me.x, me.z) };
  }
  function flight(x, z, yaw, y = 3) {
    f.teleport({ x, z, y, yaw, pitch: -1.05, speed: 25 });
    f.input.hold('dive');
    f.input.hold('down');
  }
  function release() {
    f.input.release('down');
    f.input.release('dive');
  }
  function ticks(n, stop = () => false) {
    for (let i = 0; i < n; i++) {
      f.tick(1);
      if (stop()) return i + 1;
    }
    return n;
  }
  // Strike the middle of a floe while aiming almost straight down.
  flight(x, floe, Math.PI, 2.4);
  let crossed = false,
    closest = 99;
  ticks(24, () => {
    const me = d.traveller.body();
    if (land.iceDraftAt(me.x, me.z) > 0) {
      if (me.form === 'dolphin') crossed = true;
      closest = Math.min(closest, me.y);
    }
    return false;
  });
  release();
  const overIce = sample();
  f.walk({ x, z: floe, heading: 0 });
  ticks(35);
  const onIce = {
    form: d.traveller.form,
    ground: d.traveller.walker.state.onGround,
    surface: d.traveller.walker.state.surface,
  };
  // Press F under solid ice while facing away from the neighbouring lead.
  d.traveller.dive({ x, y: -8, z: floe, yaw: Math.PI, pitch: 0, speed: 9, quiet: true });
  d.camera.snap();
  f.input.tap('transform', 1);
  let violation = 0,
    eyeViolation = 0;
  let last = d.traveller.body().pos, emerged = false;
  const underTicks = ticks(1200, () => {
    const me = d.traveller.body(),
      at = me.pos;
    const draft = land.iceDraftAt(at[0], at[2]);
    if (last[1] < 0 && at[1] >= 0) {
      const u = -last[1] / (at[1] - last[1]);
      emerged = openWaterAt(land, last[0] + (at[0] - last[0]) * u, last[2] + (at[2] - last[2]) * u);
    }
    last = at;
    if (me.form === 'dolphin' && draft > 0) violation = Math.max(violation, at[1] + draft + 0.26);
    const eye = d.camera.sample(1).pos;
    const eyeDraft = land.iceDraftAt(eye[0], eye[2]);
    if (me.form === 'dolphin' && (!me.airborne || eyeDraft > 0))
      eyeViolation = Math.max(eyeViolation, eye[1] + eyeDraft + 0.09);
    return me.form === 'bird';
  });
  const breach = sample();
  // F from the air plans its landing in open water even when the spot ahead is ice.
  f.teleport({ x, y: 11, z: floe + 22.7, yaw: 0, pitch: 0, speed: 23 });
  f.input.tap('transform', 1);
  ticks(1300, () => d.traveller.form === 'dolphin');
  const guided = sample();
  // Enter through the open lead on the wing, dive, then surface again.
  flight(x, lead, 0, 2.1);
  ticks(240, () => d.traveller.form === 'dolphin');
  const entry = sample();
  release();
  f.input.hold('down');
  ticks(170);
  f.input.release('down');
  const depth = d.traveller.body().depth;
  f.input.tap('transform', 1);
  ticks(1600, () => d.traveller.form === 'bird');
  const trip = sample();
  return {
    ice,
    open,
    repeatedReads,
    goal,
    rejected,
    crossed,
    closest,
    overIce,
    onIce,
    underTicks,
    emerged,
    violation,
    eyeViolation,
    breach,
    guided,
    entry,
    depth,
    trip,
    gl: gl.getError(),
  };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 820, height: 460 }, async ({ send, waitFor, evaluate, logs }) => {
    await send('Page.navigate', { url: server.url + '?roam=1&seed=217&mode=title&paused=1&quality=.7&calm=1' });
    await waitFor('window.__fernweh?.ready', 'polar coast');
    const model = await evaluate(`(${swimTrip})()`);

    assert.ok(model.ice > 0.8 && model.open === 0 && model.goal);
    assert.equal(model.repeatedReads, 0);
    assert.ok(model.rejected && !model.crossed && model.closest >= 0 && model.overIce.form === 'bird');
    assert.deepEqual(model.onIce, { form: 'human', ground: true, surface: 'snow' });
    assert.ok(model.underTicks < 1200 && model.emerged && model.breach.form === 'bird' && model.breach.pos[1] > 0, JSON.stringify(model));
    assert.ok(model.violation < 0.02 && model.eyeViolation < 0.1);
    assert.ok(model.guided.form === 'dolphin' && model.guided.open);
    assert.ok(model.entry.form === 'dolphin' && model.entry.open && model.depth > 5);
    assert.ok(model.trip.form === 'bird' && model.trip.open);
    assert.equal(model.gl, 0);
    console.log(
      `Polar floe draft ${model.ice.toFixed(2)} m, adjacent lead open; cached reads ${model.repeatedReads}.`,
    );
    console.log(
      `F found an open lead in ${(model.underTicks / 120).toFixed(2)} s. Flew in, dove to ${Math.round(model.depth)} m and breached again.`,
    );
    assert.deepEqual(
      logs.filter((l) => /^(exception|error):/.test(l)),
      [],
    );
  });
} finally {
  await server.close();
}
