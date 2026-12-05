import { boxVisible } from '../core/math.js';
import { mesh, program } from '../gl/gl.js';
import { HATCHETFISH_FINS, HATCHETFISH_FS, HATCHETFISH_VS } from '../shaders/hatchetfish.js';
import { SilverChannels, silverFishPose } from '../world/silver-descent.js';
import { loadHatchetfish } from './hatchetfish-mesh.js';

const CAPACITY = 1500;

function setup(gl, sculpt, lod) {
  const centre = new Float32Array(CAPACITY * 4), heading = new Float32Array(centre.length);
  const attributes = [
    { loc: 0, size: 3, data: sculpt.position },
    { loc: 1, size: 3, data: sculpt.normal },
    { loc: 2, size: 4, data: sculpt.paint },
    { loc: 3, size: 4, data: centre, divisor: 1, dynamic: true },
    { loc: 4, size: 4, data: heading, divisor: 1, dynamic: true },
  ];
  if (lod === 1) return { model: mesh(gl, attributes, sculpt.index), centre, heading, count: 0 };
  // Close, two-sided membranes are veils. Keep opaque bony rays on their own
  // face indices so the intervening water and the animal behind remain visible.
  const body = [], web = [];
  for (let i = 0; i < sculpt.index.length; i += 3) {
    const tissue = Math.floor(sculpt.paint[sculpt.index[i] * 4 + 3] + .0001);
    (tissue === 2 ? web : body).push(sculpt.index[i], sculpt.index[i + 1], sculpt.index[i + 2]);
  }
  const model = mesh(gl, attributes, new Uint32Array(body));
  const fins = mesh(gl, attributes, new Uint32Array(web));
  return { model, fins, centre, heading, count: 0 };
}

export class SilverDescent {
  constructor(gl, seed, land) {
    this.gl = gl;
    this.water = new SilverChannels(seed, land);
    this.nearby = [];
    this.visible = [];
    this.pose = new Float32Array(8);
    this.batches = [];
  }

  explore(x, y, z, sites) {
    this.nearby = this.water.around(x, y, z, sites);
  }

  update(frame, planes, dolphin) {
    for (const batch of this.batches) batch.count = 0;
    const [x, y, z] = frame.uCamPos;
    this.visible = this.nearby.filter(({ min, max }) =>
      boxVisible(planes, min[0] - x, min[1] - y, min[2] - z, max[0] - x, max[1] - y, max[2] - z)
    );
    if (!this.visible.length) return;
    if (!this.batches.length) {
      if (!this.ready && (!this.retryAt || frame.uTime >= this.retryAt)) {
        this.ready = loadHatchetfish().then((forms) => {
          this.batches = forms.map((sculpt, lod) => setup(this.gl, sculpt, lod));
          return true;
        }).catch((error) => {
          console.warn('Could not load the silver school:', error.message);
          this.ready = null;
          this.retryAt = frame.uTime + 12;
          return false;
        });
      }
      return;
    }
    const cp = Math.cos(dolphin.pitch);
    const swimmer = {
      pos: dolphin.pos,
      speed: dolphin.speed,
      forward: [
        Math.sin(dolphin.yaw) * cp,
        Math.sin(dolphin.pitch),
        -Math.cos(dolphin.yaw) * cp,
      ],
    };
    const p = this.pose;
    for (const water of this.visible) {
      for (const rank of water.ranks) {
        silverFishPose(water, rank, frame.uTime, swimmer, p);
        const dx = p[0] - x, dy = p[1] - y, dz = p[2] - z, r2 = dx * dx + dy * dy + dz * dz;
        if (
          r2 > 122 * 122 || p[3] < .04 || !boxVisible(planes, dx - .5, dy - .5, dz - .5, dx + .5, dy + .5, dz + .5)
        ) continue;
        const detail = .42 * p[3] / (frame.uPixelAngle * 15);
        const batch = this.batches[r2 < detail * detail ? 0 : 1];
        if (batch.count >= CAPACITY) continue;
        const at = batch.count++ * 4;
        for (let i = 0; i < 4; i++) {
          batch.centre[at + i] = p[i];
          batch.heading[at + i] = p[i + 4];
        }
      }
    }
  }

  draw(frame, light) {
    if (!this.batches.some((batch) => batch.count)) return;
    this.paint ??= program(this.gl, 'silver-hatchetfish', HATCHETFISH_VS, HATCHETFISH_FS);
    this.paint.use(frame, light);
    for (const { model, centre, heading, count } of this.batches) {
      if (count) {
        model.update(3, centre.subarray(0, 4 * count));
        model.update(4, heading.subarray(0, 4 * count));
        model.draw(count);
      }
    }
  }
  drawFins(frame, water, light) {
    const near = this.batches[0];
    if (!near?.count) return;
    this.finPaint ??= program(this.gl, 'silver-hatchetfish-fins', HATCHETFISH_VS, HATCHETFISH_FINS);
    this.finPaint.use(frame, light, { uWaterDist: water.dist });
    near.fins.update(3, near.centre.subarray(0, near.count * 4));
    near.fins.update(4, near.heading.subarray(0, near.count * 4));
    near.fins.draw(near.count);
  }
}
