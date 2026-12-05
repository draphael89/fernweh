// Preserve an individual fish's escape side and timing across camera changes and
// streaming boundaries. Offshore and migrating schools share the same response.
import assert from 'node:assert/strict';
import { createRng } from '../src/core/rng.js';
import { plantShoal, updateSchools } from '../src/render/shoals.js';

function crossing(speed, { x = 0, y = -40, kind = 'trevally', migrates = false, night = 0 } = {}) {
  function group() {
    return {
      n: 0, max: 79, model: { update() {} },
      place: new Float32Array(316), shape: new Float32Array(316), strokes: new Float32Array(316),
    };
  }
  const near = group(), far = group();
  const sea = {
    schools: [], groups: { [kind]: near, [kind + 'Far']: far }, schoolGroups: [near, far],
    previousSchoolLod: new Map(), viewPlanes: [], land: { heightAt: () => -250 },
  };
  const plant = () => {
    sea.schools.length = 0;
    plantShoal(sea, kind, 0, migrates ? -160 : -40, 0, 1, 0, createRng(42), 79, { milling: true, migrates });
    return sea.schools[0];
  };
  let school = plant();
  const frame = { uTime: 0, uNight: night, uCamPos: [0, y, 0] };
  const swimmer = { pos: [x, y, speed * 0.90], yaw: 0, pitch: 0, speed };
  updateSchools(sea, frame, true, swimmer);
  const strokes = school.strokes;
  if (!strokes) return null;

  let left = 0, right = 0, first = Infinity, last = -Infinity;
  for (let i = 0; i < strokes.length; i += 4) {
    const [dx, dy, dz, start] = strokes.subarray(i, i + 4);
    const amount = Math.hypot(dx, dy, dz);
    assert.ok(amount <= 4.201, 'a sidestep must stay within its displacement budget');
    if (!amount) continue;
    assert.ok(dz === 0, 'a level northbound pass parts the shoal across the track');
    if (dx < 0) left++;
    else right++;
    first = Math.min(start, first);
    last = Math.max(start, last);
  }
  assert.ok(left > 5 && right > 5, 'the shoal must peel to both sides');
  assert.ok(last > first + 0.03, 'members at the rear must have time to follow the front ranks');

  frame.uTime = 0.25;
  frame.uCamPos = [100, y, 0];
  swimmer.pos[2] -= speed * 0.25;
  updateSchools(sea, frame, false, swimmer);
  assert.equal(far.n, 79);
  assert.deepEqual(far.strokes, strokes, 'distance LOD must preserve the same ongoing response');
  school = plant();
  updateSchools(sea, frame, true, swimmer);
  assert.equal(school.strokes, strokes, 'replanting a patch must preserve its in-flight sidesteps');

  swimmer.pos[2] = -120;
  frame.uTime = last + 1.5;
  updateSchools(sea, frame, false, swimmer);
  assert.equal(school.strokes, strokes, 'recovery must continue after the dolphin has cleared the school');
  frame.uTime = last + 2.6;
  updateSchools(sea, frame, false, swimmer);
  assert.equal(school.strokes, null);
  assert.ok(far.strokes.every(x => x === 0), 'the finished stroke must clear from the renderer');
  return { left, right };
}

assert.ok(crossing(13));
assert.ok(crossing(75));
assert.equal(crossing(75, { x: 34 }), null, 'a distant parallel track must leave the school undisturbed');
assert.equal(crossing(75, { y: -14, kind: 'lanternfish', migrates: true }), null);
assert.ok(crossing(75, { y: -14, kind: 'lanternfish', migrates: true, night: 1 }));
console.log('Shoal escape passes for cruise, sprint, wide miss, near/far LOD, patch reload and lanternfish migration.');
