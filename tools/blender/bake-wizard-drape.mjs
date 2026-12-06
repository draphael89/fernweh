// Sample the Hunt cloth solver for an editable Blender action. The pose reader
// supplies joint origins and absolute rest-to-pose rotations in body space.
import { readFileSync } from 'node:fs';
import { WizardDrape } from '../../src/render/wizard-drape.js';
const { rest, joints, frames, dt, speed, loop } = JSON.parse(readFileSync(0, 'utf8'));
const drape = new WizardDrape(rest, joints),
  result = [];
const cycles = loop ? (frames[0].speed === undefined ? 12 : 2) : 1;
const wind = [0.8, 0, -0.3];
let step = 0, travel = 0;
for (let cycle = 0; cycle < cycles; cycle++)
  for (const frame of frames) {
    const root = [0, 0, frame.speed === undefined ? speed * dt * step : travel];
    step++;
    travel += (frame.speed ?? speed) * dt;
    const pose = drape.update(dt, frame, root, 0, wind, () => 0);
    if (cycle === cycles - 1) result.push(pose);
  }
process.stdout.write(JSON.stringify(result));
