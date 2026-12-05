// The diluted upper plume from a deep black smoker bends along a density layer.
import { boxVisible } from '../core/math.js';
import { fullscreen, program } from '../gl/gl.js';
import { VENT_CLOUD_FS } from '../shaders/vent-cloud.js';

export function upperPlume(site) {
  if (site.kind !== 'ventField' || site.floor > -165) return null;
  const { yaw, scale } = site, c = Math.cos(yaw), s = Math.sin(yaw);
  // The mouth of the tallest chimney is shared with the near-field mineral jets.
  const [mx, my, mz] = site.footing?.[1].at(-1) ?? [5, 17, -2];
  const x = site.x + (mx * c - mz * s) * scale;
  const y = site.floor + my * scale;
  const z = site.z + (mx * s + mz * c) * scale;
  const rise = Math.min(272, 162 * scale + 6, -74 - y);
  if (rise < 55) return null;
  const dx = -Math.sin(yaw + .65), dz = Math.cos(yaw + .65);
  const length = rise * .235 + 66;
  const endX = x + dx * length, endZ = z + dz * length;
  return {
    root: [x, y, z, rise], flow: [dx, dz],
    min: [Math.min(x, endX) - 42, y, Math.min(z, endZ) - 42],
    max: [Math.max(x, endX) + 42, y + rise + 20, Math.max(z, endZ) + 42],
  };
}

export class VentClouds {
  constructor(gl) {
    this.gl = gl;
    this.clouds = [];
  }

  explore(sites) {
    this.clouds = sites.map(upperPlume).filter(Boolean);
  }

  draw(frame, planes, world) {
    const [x, y, z] = frame.uCamPos;
    for (const cloud of this.clouds) {
      const { min, max } = cloud;
      if (x < min[0] - 215 || x > max[0] + 215 || y < min[1] - 215 || y > max[1] + 215 ||
          z < min[2] - 215 || z > max[2] + 215 ||
          !boxVisible(planes, min[0] - x, min[1] - y, min[2] - z, max[0] - x, max[1] - y, max[2] - z)) continue;
      this.paint ??= program(this.gl, 'upper-hydrothermal-plume', null, VENT_CLOUD_FS);
      this.paint.use(frame, { uRoot: cloud.root, uFlow: cloud.flow, uDist: world.dist });
      fullscreen(this.gl);
    }
  }
}
