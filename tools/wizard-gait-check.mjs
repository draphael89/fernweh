// Measure the exported soles, with the same pose matrices Hunt uploads to WebGL.
// Run node tools/wizard-gait-check.mjs [path/to/wizard.hero].
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLegs } from '../src/hunt/legs.js';
import { PERSON_STRIDES } from '../src/sim/wanderer.js';
import { Wanderer } from '../src/render/creature-wanderer.js';

const file = readFileSync(process.argv[2] ?? new URL('../assets/wizard.hero', import.meta.url));
const header = JSON.parse(file.subarray(12, 12 + file.readUInt32LE(8)));
const { gaits, sole } = header.performance;
for (const gait of ['walk', 'run']) assert.equal(gaits[gait].stride, PERSON_STRIDES[gait]);

// The terrain, controller, exported contour and skeletal pose are real. Buffer uploads are inert.
const gl = new Proxy(
  { LINK_STATUS: 1, ACTIVE_UNIFORMS: 2, getProgramParameter: (_, key) => key === 1 },
  {
    get: (obj, key) => obj[key] ?? (() => {}),
  }
);
const byName = Object.fromEntries(header.bones.map((b, i) => [b.name, i]));
const hero = { header, byName, setBones() {} };
const gaitSampler = new Wanderer(gl, hero).gait;
for (const [name, clip] of Object.entries(gaits)) {
  const phaseDelta = 0.0001;
  let distance = 0, rotation = 0;
  gaitSampler.runWeight = name === 'run' ? 1 : 0;
  for (const joint of Object.keys(clip.tracks)) {
    gaitSampler.phase = 1-phaseDelta;
    const before = gaitSampler.sample(joint);
    gaitSampler.phase = phaseDelta;
    const after = gaitSampler.sample(joint);
    distance = Math.max(distance,Math.hypot(...before.t.map((v,i)=>v-after.t[i])));
    const cosine = Math.abs(before.q.reduce((sum,v,i)=>sum+v*after.q[i],0));
    rotation = Math.max(rotation,2*Math.acos(Math.min(1,cosine)));
  }
  console.log(`${name} across phase 0.9999→0.0001: max joint translation ${(distance*1000).toFixed(3)} mm, rotation ${(rotation*180/Math.PI).toFixed(3)}°.`);
  assert.ok(distance < 0.002 && rotation < 0.012);
}
const feet = ['foot.L', 'foot.R'].map((name, side) => {
  const index = byName[name],
    head = header.bones[index].head;
  return { index, points: sole.map(([x, y, z]) => [head[0] - (side ? x : -x), head[1] + y, head[2] - z]) };
});

function worldPoints(wizard, w, foot) {
  const m = wizard.matrices,
    i = foot.index * 16,
    c = Math.cos(w.heading),
    s = Math.sin(w.heading);
  return foot.points.map(([x, y, z]) => {
    const bx = m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12];
    const by = m[i + 1] * x + m[i + 5] * y + m[i + 9] * z + m[i + 13];
    const bz = m[i + 2] * x + m[i + 6] * y + m[i + 10] * z + m[i + 14];
    return [w.x - c * bx + s * bz, w.y + by, w.z - s * bx - c * bz];
  });
}

function measure(name, heightAt, run) {
  const land = { heightAt, infoAt: () => ({ temp: 0.5, moist: 0.5 }) };
  const legs = createLegs(land, 'person', { x: 0, z: 0 }),
    wizard = new Wanderer(gl, hero);
  const previous = [{}, {}],
    slide = [],
    contact = [];
  let sounds = 0,
    expectedSounds = 0,
    phase = 0,
    swing = 0,
    floor = 0;
  for (let tick = 0; tick < 300; tick++) {
    legs.update(1 / 60, { y: 1, run }, 0, []);
    const w = legs.man.pose(1);
    wizard.prepare(w, 1 / 60, tick / 60);
    const steps = legs.man.drain().filter(([name]) => name === 'step');
    if (tick >= 60) {
      sounds += steps.length;
      expectedSounds += Math.floor(w.phase * 2) - Math.floor(phase * 2);
    }
    phase = w.phase;
    for (let i = 0; i < 2; i++) {
      const points = worldPoints(wizard, w, feet[i]);
      const heights = points.map(([x, y, z]) => y - heightAt(x, z));
      const distance = Math.min(...heights),
        point = heights.indexOf(distance);
      const state = wizard.gait.feet[i],
        last = previous[i];
      if (tick >= 60) {
        floor = Math.min(floor, distance);
        if (state.stance) {
          contact.push(Math.abs(distance));
          if (last.stance && last.cycle === state.cycle) {
            const a = points[point],
              b = last.points[point];
            slide.push(Math.hypot(a[0] - b[0], a[2] - b[2]));
          }
        } else swing = Math.max(swing, distance);
      }
      previous[i] = { points, stance: state.stance, cycle: state.cycle };
    }
  }
  const maxSlide = Math.max(...slide),
    maxHeight = Math.max(...contact);
  console.log(
    `${name} ${run ? 'run' : 'walk'}: ${sounds} footfalls, max planted slip ${(1000 * maxSlide).toFixed(2)} mm/frame, support height error ${(1000 * maxHeight).toFixed(2)} mm, minimum clearance ${(1000 * floor).toFixed(2)} mm, swing up to ${(100 * swing).toFixed(1)} cm`
  );
  assert.equal(sounds, expectedSounds);
  assert.ok(slide.length > 80 && swing > 0.05);
  assert.ok(maxSlide < 0.002 && maxHeight < 0.002 && floor > -0.003);
}

for (const run of [false, true]) {
  measure('level', () => 25, run);
  measure('uphill and cross-slope', (x, z) => 25 + 0.17 * x - 0.26 * z, run);
  measure('downhill and cross-slope', (x, z) => 25 - 0.12 * x + 0.23 * z, run);
}

// Replay a turn and a hard stop, then expose the resting wizard to a crosswind.
// Sampling the physical offsets isolates wind and inertia from the moving rig.
function measureCloth(fps) {
  const wizard = new Wanderer(gl, hero),
    dt = 1 / fps;
  const groundAt = (x, z) => 50 - 0.28 * z - 0.15 * x;
  let x = 0,
    z = 0,
    heading = 0,
    phase = 0,
    stretch = 0;
  const snapshots = new Map();
  for (let tick = 0; tick <= 9 * fps; tick++) {
    const time = tick * dt;
    const speed =
      time < 1
        ? 0
        : time < 1.4
          ? (7.6 * (time - 1)) / 0.4
          : time < 3.2
            ? 7.6
            : time < 3.5
              ? (7.6 * (3.5 - time)) / 0.3
              : 0;
    if (time > 2 && time < 2.65) heading += (1.3 * dt) / 0.65;
    const vx = Math.sin(heading) * speed,
      vz = -Math.cos(heading) * speed;
    x += vx * dt;
    z += vz * dt;
    phase += (speed * dt) / (speed > 4.6 ? PERSON_STRIDES.run : PERSON_STRIDES.walk);
    const w = {
      x,
      z,
      y: groundAt(x, z),
      heading,
      vx,
      vz,
      vy: 0,
      phase,
      speed,
      groundAt,
      wind: time >= 6 && time < 7.3 ? [-6, 1.5] : [0, 0],
      anim: speed > 4.6 ? 'run' : speed > 0.25 ? 'walk' : 'idle',
    };
    wizard.prepare(w, dt, time);
    if (time > 0.5)
      for (const [side, chain] of wizard.scarf.entries()) {
        const length = side ? 0.085 : 0.09;
        for (let i = 1; i < chain.length; i++) {
          const a = chain[i - 1].p,
            b = chain[i].p;
          stretch = Math.max(stretch, Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / length - 1));
        }
      }
    for (const sample of [3.5, 3.75, 5.5, 7.3, 8.5, 9])
      if (tick === Math.round(sample * fps)) {
        snapshots.set(
          sample,
          wizard.wool.panels.map((p) => [...p.offset])
        );
      }
  }
  const travel = (a, b) =>
    Math.max(...snapshots.get(a).map((p, i) => Math.hypot(...p.map((v, k) => v - snapshots.get(b)[i][k]))));
  const brake = travel(3.5, 3.75),
    wind = travel(5.5, 7.3),
    settled = travel(8.5, 9);
  console.log(
    `${fps} fps wool motion, braking ${(brake * 100).toFixed(1)} cm, crosswind ${(wind * 100).toFixed(1)} cm, settled ${(settled * 1000).toFixed(1)} mm. Peak silk segment strain ${(stretch * 100).toFixed(2)}%.`
  );
  assert.ok(brake > 0.03 && wind > 0.04 && settled < 0.012);
  assert.ok(stretch < 0.03);
}
for (const fps of [30, 60, 120]) measureCloth(fps);
