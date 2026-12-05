import { boxVisible, smoothstep } from '../core/math.js';
import { mesh, stageProgram } from '../gl/gl.js';
import { GARDEN_FS, GARDEN_VS } from '../shaders/glass-garden.js';

const STRIDE = 11;

function batch(gl, form) {
  const model = mesh(gl, [
    { loc: 0, size: 3, data: form.position },
    { loc: 1, size: 3, data: form.normal },
    { loc: 2, size: 4, data: form.paint },
  ], form.index);
  // The fixed mesh lives in its own buffers. Grow only the small, interleaved
  // stream of resident roots if a coast brings several colonies into view.
  const stream = gl.createBuffer();
  gl.bindVertexArray(model.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, stream);
  for (const [loc, size, offset] of [[3, 4, 0], [4, 4, 16], [5, 3, 32]]) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, offset);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);
  return { model, stream, count: 0, instances: new Float32Array(STRIDE * 16), allocated: 0 };
}

function anatomy(form) {
  let radius = 0, top = 0, bottom = 0;
  const chambers = [];
  for (let i = 0; i < form.position.length; i += 3) {
    const x = form.position[i], y = form.position[i + 1], z = form.position[i + 2];
    radius = Math.max(radius, Math.hypot(x, z));
    top = Math.max(top, y);
    bottom = Math.min(bottom, y);
    // The bright eye surfaces locate the actual shrimp chambers in each form.
    // Each pair of eyes is a single small source on the surrounding lattice.
    const tissue = form.paint[(i / 3) * 4 + 3];
    if (tissue > 2.7 && tissue < 3 && chambers.every(p => Math.hypot(x - p[0], y - p[1], z - p[2]) > 1)) {
      chambers.push([x, y, z]);
    }
  }
  const dark = [0, -100, 0];
  return { radius, top, bottom, chambers: [...(chambers[0] ?? dark), ...(chambers[1] ?? dark)] };
}

function instance(group, plant, illumination) {
  if (group.count * STRIDE === group.instances.length) {
    const grown = new Float32Array(group.instances.length * 2);
    grown.set(group.instances);
    group.instances = grown;
  }
  const i = group.count++ * STRIDE, data = group.instances;
  data[i] = plant.x;
  data[i + 1] = plant.y;
  data[i + 2] = plant.z;
  data[i + 3] = plant.scale;
  data[i + 4] = plant.yaw;
  data[i + 5] = plant.phase;
  data[i + 6] = plant.lean;
  data[i + 7] = illumination;
  data[i + 8] = plant.groundNormal?.[0] ?? 0;
  data[i + 9] = plant.groundNormal?.[1] ?? 1;
  data[i + 10] = plant.groundNormal?.[2] ?? 0;
}

export class GlassGarden {
  constructor(gl) {
    this.gl = gl;
    this.forms = [];
    this.detailed = new Set();
    this.retryAt = 0;
    this.call = new Float32Array([0, 0, 0, -1]);
    this.lights = { uGlassLightCount: 0, uGlassLamps: new Float32Array(24), uGlassFlux: new Float32Array(18) };
  }

  load(time) {
    if (this.ready || time < this.retryAt) return;
    const gl = this.gl;
    this.link ??= stageProgram(gl, 'glass-garden', GARDEN_VS, GARDEN_FS);
    this.ready = Promise.all([
      import('./glass-garden-mesh.js').then(({ loadGlassGarden }) => loadGlassGarden()),
      import('../world/glass-garden-ribs.js'),
    ])
      .then(([forms, { GLASS_GARDEN_RIBS }]) => {
        this.paint = this.link();
        this.forms = forms.map(pair => ({
          ...anatomy(pair[0]),
          lods: pair.map(form => batch(gl, form)),
        }));
        this.ribs = GLASS_GARDEN_RIBS;
        return true;
      })
      .catch(error => {
        this.retryAt = time + 12;
        this.ready = null;
        console.warn('Could not load glass garden:', error.message);
        return false;
      });
  }

  update(frame, view, planes) {
    this.lights.uGlassLightCount = 0;
    for (const form of this.forms) for (const group of form.lods) group.count = 0;
    const plants = view.glassGarden;
    if (!plants?.length) return;
    if (!this.forms.length) {
      this.load(frame.uTime);
      return;
    }
    const { gl } = this, [cx, cy, cz] = frame.uCamPos;
    this.call[3] = -1;
    if (view.echo) {
      this.call.set(view.echo.origin);
      this.call[3] = view.echo.age;
    }
    this.callStrength = view.calm ? .34 : 1;
    const next = new Set(), lamps = [], eye = view.abyssalEye;
    for (const plant of plants) {
      const form = this.forms[plant.kind];
      if (!form) continue;
      const { scale, lean } = plant;
      const x = plant.x - cx, y = plant.y - cy, z = plant.z - cz;
      const radius = (form.radius + form.top * Math.abs(Math.sin(lean))) * scale + .3;
      const top = (form.top + .3) * scale, bottom = (form.bottom - .3) * scale;
      const distance = Math.max(.1, Math.hypot(x, y + top * .5, z) - radius);
      if (distance > 185) continue;
      let signal = plant.resident;
      if (eye?.gaze > 0) {
        const span = Math.hypot(plant.x-eye.center[0], plant.y+top*.57-eye.center[1], plant.z-eye.center[2]);
        signal *= 1 - .90 * eye.gaze * (1 - smoothstep(32, 102, span));
      }
      if (signal && distance < 92) {
        const [px, py, pz] = form.chambers;
        const ca = Math.cos(plant.yaw), sa = Math.sin(plant.yaw), cp = Math.cos(lean), sp = Math.sin(lean);
        const forward = pz*cp + py*sp;
        const lx = x + (px*ca + forward*sa)*scale, ly = y + (py*cp - pz*sp)*scale;
        const lz = z + (forward*ca - px*sa)*scale, reach = scale*10.6;
        if (boxVisible(planes, lx-reach, ly-reach, lz-reach, lx+reach, ly+reach, lz+reach)) {
          lamps.push({ lx, ly, lz, reach, signal, phase: plant.phase, distance: Math.hypot(lx, ly, lz) });
        }
      }
      if (!boxVisible(planes, x-radius, y+bottom, z-radius, x+radius, y+top, z+radius)) continue;
      const pixels = top / (frame.uPixelAngle * distance);
      const id = plant.id;
      const near = pixels > (this.detailed.has(id) ? 123 : 151);
      if (near) next.add(id);
      instance(form.lods[near ? 0 : 1], plant, signal);
    }
    this.detailed = next;
    this.lightBasalt(lamps, frame.uCamPos, view.echo);
    for (const form of this.forms) for (const group of form.lods) {
      if (!group.count) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, group.stream);
      if (group.instances.length > group.allocated) {
        gl.bufferData(gl.ARRAY_BUFFER, group.instances.byteLength, gl.DYNAMIC_DRAW);
        group.allocated = group.instances.length;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, group.instances, 0, group.count * STRIDE);
    }
  }

  lightBasalt(lamps, [cx, cy, cz], echo) {
    lamps.sort((a, b) => a.distance - b.distance);
    this.lights.uGlassLightCount = Math.min(lamps.length, 6);
    // Fade the last source before it trades its slot with another chamber.
    const cutoff = Math.min(94, lamps[6]?.distance ?? 100);
    for (let i = 0; i < this.lights.uGlassLightCount; i++) {
      const { lx, ly, lz, reach, signal, phase, distance } = lamps[i];
      let warmth = smoothstep(-.56, .70, Math.sin(phase));
      let energy = signal * (1-smoothstep(cutoff-8, cutoff, distance));
      if (echo) {
        const [ox, oy, oz] = echo.origin;
        const range = Math.hypot(lx+cx-ox, ly+cy-oy, lz+cz-oz);
        const lag = echo.age - range/105;
        const reply = smoothstep(0,.15,lag)*(1-smoothstep(.16,1.22,lag))*
          (1-smoothstep(216,240,range))*this.callStrength;
        energy *= 1 + 1.8*reply;
        warmth += (1-warmth)*reply*.68;
      }
      this.lights.uGlassLamps.set([lx,ly,lz,reach], 4*i);
      this.lights.uGlassFlux.set([(.54+2.77*warmth)*energy, (2.14-.96*warmth)*energy,
        (2.16-1.81*warmth)*energy], 3*i);
    }
  }

  draw(frame, lights) {
    for (const form of this.forms) {
      if (!form.lods.some(group => group.count)) continue;
      this.paint.use(frame, lights, {
        uBasketHeight: form.top, uChambers: form.chambers, uGardenCall: this.call, uCallStrength: this.callStrength,
      });
      for (const group of form.lods) if (group.count) group.model.draw(group.count);
    }
  }
}
