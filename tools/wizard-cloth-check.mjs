// Run with node tools/wizard-cloth-check.mjs. Replays the fitted cloak under
// an identical body pose, so any motion after a stop comes from the fabric.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHero } from '../src/render/hero-mesh.js';
import { WizardDrape, DRAPE_COLS } from '../src/render/wizard-drape.js';
import { V } from '../src/core/math.js';

const file = readFileSync(process.argv[2] ?? new URL('../assets/wizard.hero', import.meta.url));
const { header } = parseHero(file);
const body = Object.fromEntries(header.bones.map((b) => [b.name, [-b.head[0], b.head[1], -b.head[2]]]));
const rest = Object.keys(body)
  .filter((n) => n.startsWith('drape.'))
  .sort()
  .map((n) => body[n]);
assert.equal(rest.length, 35);
const bone = (n) => ({ t: body[n], q: [0, 0, 0, 1] });
const frame = { pelvis: bone('pelvis'), chest: bone('chest') };
for (const [set, prefix] of Object.entries({
  thighs: 'thigh',
  shins: 'shin',
  feet: 'foot',
  uppers: 'upper',
  forearms: 'fore',
})) {
  frame[set] = ['L', 'R'].map((side) => bone(prefix + '.' + side));
}

function measure(fps) {
  const cloth = new WizardDrape(rest, { pelvis: body.pelvis, chest: body.chest });
  let peakStretch = 0,
    pinError = 0,
    minHeight = Infinity;
  let atBrake, afterBrake, settled, final, crosswind, relax;
  const outer = rest.length - 1,
    dt = 1 / fps;
  for (let i = 0; i <= 10 * fps; i++) {
    const t = i * dt;
    // Evaluate the same analytic trajectory at each sampling rate. The constant-
    // speed arc covers 60 degrees and braking begins on its straight exit.
    const distance =
      t < 1
        ? 0
        : t < 1.4
          ? 9.5 * (t - 1) ** 2
          : t < 3.2
            ? 1.52 + 7.6 * (t - 1.4)
            : 15.2 + 7.6 * Math.min(t - 3.2, 0.3) - (7.6 / 0.6) * Math.min(t - 3.2, 0.3) ** 2;
    const turnRate = Math.PI / 3 / 0.65;
    const heading = Math.min(0.65, Math.max(0, t - 2)) * turnRate;
    const radius = 7.6 / turnRate,
      exit = Math.max(0, distance - 11.02);
    const root = [
      radius * (Math.cos(heading) - 1) - exit * Math.sin(heading),
      0,
      Math.min(distance, 6.08) + radius * Math.sin(heading) + exit * Math.cos(heading),
    ];
    const wind = t >= 6 && t < 7.35 ? [-7, 0, 1.5] : [0, 0, 0];
    const pose = cloth.update(dt, frame, root, heading, wind, () => 0);
    assert.ok(pose.every((n) => [...n.t, ...n.q].every(Number.isFinite)));
    for (let j = 0; j < DRAPE_COLS; j++)
      pinError = Math.max(pinError, V.dist(cloth.points[j], cloth.guides[j]));
    for (const p of cloth.points) minHeight = Math.min(minHeight, p[1]);
    for (const e of cloth.links.filter((e) => e.compliance < 0.00001)) {
      peakStretch = Math.max(peakStretch, V.dist(cloth.points[e.a], cloth.points[e.b]) / e.length - 1);
    }
    if (i === Math.round(3.5 * fps)) atBrake = pose[outer].t;
    if (i === Math.round(3.75 * fps)) afterBrake = pose[outer].t;
    if (i === 5.5 * fps) settled = pose[outer].t;
    if (i === Math.round(7.3 * fps)) crosswind = pose[outer].t;
    if (i === 9.5 * fps) relax = pose[outer].t;
    if (i === 10 * fps) final = pose[outer].t;
  }
  const carry = V.dist(atBrake, afterBrake),
    windThrow = V.dist(settled, crosswind),
    settling = V.dist(relax, final);
  console.log(
    `${fps} fps: shoulder error ${(pinError * 1000).toFixed(3)} mm, tip after braking ${(carry * 100).toFixed(1)} cm, crosswind deflection ${(windThrow * 100).toFixed(1)} cm, residual travel ${(settling * 1000).toFixed(2)} mm, peak structural stretch ${(peakStretch * 100).toFixed(1)}%, minimum ground clearance ${(minHeight * 100).toFixed(1)} cm`
  );
  assert.ok(pinError < 1e-5 && minHeight >= 0);
  assert.ok(carry > 0.025 && windThrow > 0.025 && settling < 0.018);
  assert.ok(peakStretch < 0.2);
  return final;
}
const a = measure(30),
  b = measure(60),
  c = measure(120);
assert.ok(Math.max(V.dist(a, b), V.dist(b, c)) < 0.015);
