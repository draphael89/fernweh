import { program, stageProgram, texture, target, mesh, bindTarget, fullscreen } from '../gl/gl.js';
import { TAU, V, boxVisible, frustumPlanes, smoothstep } from '../core/math.js';
import { createRng, hashInts } from '../core/rng.js';
import { nearbySeaSites } from '../world/sea-sites.js';
import { nearbyLanternSchools } from '../world/lantern-layer.js';
import { JELLY_FS } from '../shaders/jelly.js';
import { SURFACE_SKY_FS } from '../shaders/clouds.js';
import { SHOAL_VS, SHOAL_FS } from '../shaders/shoals.js';
import { FEEDING_VS, MINERAL_VS, MINERAL_FS } from '../shaders/vent-current.js';
import { distantSchools, pelagicKinds, plantShoal, updateSchools } from './shoals.js';
import { updateMantas } from './manta.js';
import { Lanternfish } from './lanternfish.js';
import { AbyssalEye } from './abyssal-eye.js';
import { GlassGarden } from './glass-garden.js';
import { ChoirSilt } from './choir-silt.js';
import { GardenSilt } from './garden-silt.js';
import { GiantKelp, stageKelpPasses } from './giant-kelp.js';
import { FossilVault } from './fossil-vault.js';
import { SilverDescent } from './silver-descent.js';
import { VentClouds } from './vent-cloud.js';
import { SalpChains } from './salps.js';
import { reefBuffers } from './reef-meshes.js';
import {
  OCEAN_FLOOR_VS,
  OCEAN_FLOOR_FS,
  REEF_VS,
  REEF_FS,
  WATER_COLUMN_FS,
  PLANKTON_VS,
  PLANKTON_FS,
  VENT_PLUME_VS,
  VENT_PLUME_FS,
} from '../shaders/undersea.js';

// Snell's law across the mean water surface. At twilight the two sources blend
// while their direct contribution falls away. The fourth component carries the
// available direct light, including the weather on the air side of the interface.
export function waterKey(sky) {
  const refract = ([x, , z]) => {
    const tx = x / 1.333, tz = z / 1.333;
    return [tx, Math.sqrt(1 - tx * tx - tz * tz), tz];
  };
  const direction = V.norm(V.lerp(refract(sky.sun), refract(sky.moon), sky.night));
  const available = (1 - sky.night) * smoothstep(-0.08, 0.09, sky.sun[1]) +
    sky.night * smoothstep(-0.018, 0.21, sky.moon[1]);
  return [...direction, available * Math.min(1, sky.sunE / 20)];
}

const KINDS = {
  reefArch: 0,
  ventField: 0,
  choirPillars: 0,
  fan: 1,
  plate: 2,
  kelp: 3,
  lantern: 4,
  ...pelagicKinds,
  ray: 6,
  jelly: 7,
  sponge: 8,
  fossilReef: 0,
  whip: 9,
  eelgrass: 10,
  warmReef: 11,
  dropstone: 12,
  polarKelp: 13,
};
// Half-width and height also include the maximum wind displacement of each plant.
const seabedBounds = {
  reefArch: [25, 22],
  ventField: [14, 19],
  choirPillars: [17, 31],
  fossilReef: [39, 45],
  fan: [4, 4],
  plate: [5, 2],
  kelp: [6, 12],
  lantern: [4, 5],
  sponge: [3, 4],
  whip: [3, 8],
  eelgrass: [5, 3],
  warmReef: [5, 3],
  dropstone: [3.4, 2],
  polarKelp: [4, 5],
};
const BATCHES = [
  ...Object.keys(KINDS).map(kind => [kind, kind]),
  ['rayFar', 'ray'],
  ...Object.entries(distantSchools).map(([kind, distant]) => [distant, kind]),
];

function stageReefPasses(gl) {
  const depth = 'void main(){}';
  const copy = 'uniform sampler2D uSource;uniform vec2 uUvScale;in vec2 vUv;out vec4 oColor;void main(){oColor=texture(uSource,vUv*uUvScale);}';
  return {
    floorPaint: stageProgram(gl, 'ocean-floor', OCEAN_FLOOR_VS, OCEAN_FLOOR_FS),
    jellyPaint: stageProgram(gl, 'moon-jellies', REEF_VS, JELLY_FS),
    shoalPaint: stageProgram(gl, 'shoals', SHOAL_VS, SHOAL_FS),
    lifePaint: stageProgram(gl, 'reef-life', REEF_VS, REEF_FS),
    skyPaint: stageProgram(gl, 'surface-sky', null, SURFACE_SKY_FS),
    copy: stageProgram(gl, 'undersea-resolve', null, copy),
    depthFloor: stageProgram(gl, 'reef-floor-depth', OCEAN_FLOOR_VS, depth),
    depthLife: stageProgram(gl, 'reef-life-depth', REEF_VS, depth),
    plankton: stageProgram(gl, 'marine-snow', PLANKTON_VS, PLANKTON_FS),
    plume: stageProgram(gl, 'vent-plume', VENT_PLUME_VS, VENT_PLUME_FS),
  };
}

export function prepareReef(gl, hasKelp) {
  const pending = { passes: stageReefPasses(gl), kelp: hasKelp ? stageKelpPasses(gl) : null,
    geometry: new Map(), worker: null };
  try {
    const worker = new Worker(new URL('./reef-geometry-worker.js', import.meta.url), { type: 'module' });
    pending.worker = worker;
    worker.onmessage = ({ data }) => pending.geometry.set(data.batch, data.geometry);
    worker.onerror = event => {
      event.preventDefault();
      worker.terminate();
      pending.worker = null;
    };
    worker.postMessage(BATCHES);
  } catch {
    // A browser can block module workers. Draw will build any missing models.
    pending.worker?.terminate();
    pending.worker = null;
  }
  gl.flush();
  return pending;
}

function oceanFloor(gl) {
  // Two-metre triangles in reach of a fin. Stretch the outer rings into the haze.
  const n = 150, stride = n + 1;
  const vertices = new Float32Array(stride * stride * 2), faces = new Uint32Array(n * n * 6);
  const at = i => {
    const a = i - n / 2, t = Math.max(0, Math.abs(a) - 33);
    return a * 2 + Math.sign(a) * t * t * 0.24;
  };
  for (let z = 0; z <= n; z++) {
    for (let x = 0; x <= n; x++) {
      const i = z * stride + x;
      vertices[i * 2] = at(x);
      vertices[i * 2 + 1] = at(z);
      if (x === n || z === n) continue;
      const k = 6 * (z * n + x);
      faces[k] = i;
      faces[k + 1] = i + stride;
      faces[k + 2] = i + 1;
      faces[k + 3] = i + 1;
      faces[k + 4] = i + stride;
      faces[k + 5] = i + stride + 1;
    }
  }
  return mesh(gl, [{ loc: 0, size: 2, data: vertices }], faces);
}

export class Undersea {
  constructor(gl, seed, land, waterColumn, pending) {
    this.gl = gl;
    this.seed = seed;
    this.land = land;
    pending?.worker?.terminate();
    this.floor = oceanFloor(gl);
    const passes = pending?.passes ?? stageReefPasses(gl);
    for (const [slot, link] of Object.entries(passes)) this[slot] = link();
    this.shoalUniforms = { uSwimmer: [0, 0, 0], uRibbon: new Float32Array(4), uRibbonPitch: 0 };
    this.water = waterColumn?.() ?? program(gl, 'water-column', null, WATER_COLUMN_FS);
    this.surfaceSky = texture(gl, { w: 256, h: 256, format: 'rgba16f', mips: true });
    this.skyTarget = target(gl, [this.surfaceSky]);
    // A local sun map keeps even fine kelp blades attached to the shelf.
    this.shadow = texture(gl, { w: 1024, h: 1024, d: 1, array: true, format: 'depth32f' });
    this.shadowTarget = { fb: gl.createFramebuffer(), w: 1024, h: 1024 };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget.fb);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, this.shadow.tex, 0, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error('Reef shadow framebuffer incomplete');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadowMatrix = new Float32Array(16);
    this.shadowMatrix[15] = 1;
    this.shadowFrame = 0;
    this.shadowClear = false;
    this.skyTile = 0;
    this.ventClouds = new VentClouds(gl);
    this.ventUniforms = { uVent: new Float32Array([0, 0, 0, 0]), uVentYaw: 0 };
    this.echoUniforms = { uEcho: new Float32Array([0, 0, 0, -1]), uEchoStrength: 1 };
    this.groups = {};
    this.schools = [];
    this.rays = [];
    this.kelp = new GiantKelp(gl, land, seed, pending?.kelp);
    this.vault = new FossilVault(gl, land);
    this.silverDescent = new SilverDescent(gl, seed, land);
    this.salps = new SalpChains(gl, seed, land);
    this.lanternfish = new Lanternfish(gl);
    this.oculus = new AbyssalEye(gl);
    this.garden = new GlassGarden(gl);
    this.gardenSilt = new GardenSilt(gl);
    this.choirSilt = new ChoirSilt(gl);
    this.schoolGroups = [];
    for (const [batch, kind] of BATCHES) {
      const geometry = pending?.geometry.get(batch) ?? reefBuffers(kind, batch !== kind),
        max =
          kind === 'oarfish'
            ? 64
            : Object.hasOwn(pelagicKinds, kind)
              ? 2300
              : kind === 'jelly'
                ? 430
                : kind === 'ray'
                  ? 100
                  : 200;
      const place = new Float32Array(max * 4),
        shape = new Float32Array(max * 4);
      const strokes = Object.hasOwn(distantSchools, kind) ? new Float32Array(max * 4) : null;
      const model = mesh(
        gl,
        [
          { loc: 0, size: 3, data: geometry.pos },
          { loc: 1, size: 4, data: geometry.paint },
          { loc: 2, size: 4, data: place, dynamic: true, divisor: 1 },
          { loc: 3, size: 4, data: shape, dynamic: true, divisor: 1 },
          ...(geometry.normal ? [{ loc: 4, size: 3, data: geometry.normal }] : []),
          ...(strokes ? [{ loc: 5, size: 4, data: strokes, dynamic: true, divisor: 1 }] : []),
        ],
        geometry.idx
      );
      const bounds = seabedBounds[kind];
      const scenery = bounds
        ? {
            bounds,
            floor: new Float32Array(max),
            place: new Float32Array(max * 4),
            shape: new Float32Array(max * 4),
            count: 0,
          }
        : null;
      this.groups[batch] = {
        kindId: KINDS[kind],
        model,
        scenery,
        place,
        shape,
        strokes,
        max,
        n: 0,
        paint: Object.hasOwn(pelagicKinds, kind) ? this.shoalPaint : this.lifePaint,
      };
      if (Object.hasOwn(distantSchools, kind)) this.schoolGroups.push(this.groups[batch]);
    }
    this.lastPatch = '';
  }
  plant(kind, x, y, z, scale, turn, phase = 0, course = 0, tint = 0) {
    if (kind === 'ray') {
      if (this.rays.length < this.groups.ray.max) this.rays.push({
        place: [x, y, z, scale], shape: [turn, phase, course, tint], batch: null,
      });
      return;
    }
    if (kind === 'kelp') {
      course = this.kelp.understoryAt(x, z);
      scale *= 1 - 0.47 * course;
    }
    const g = this.groups[kind];
    if (g.n >= g.max) return;
    if (g.scenery) g.scenery.floor[g.n] = g.kindId === 0 && y < 0 ? y : this.land.heightAt(x, z);
    const i = g.n++ * 4;
    g.place.set([x, y, z, scale], i);
    g.shape.set([turn, phase, course, tint], i);
  }
  // There can be hundreds of rooted colonies behind the camera. The visible
  // instance list changes with the view; the original patch cache stays intact.
  cullScenery(frame) {
    const planes = frustumPlanes(frame.uViewProj);
    this.viewPlanes = planes;
    const [cx, cy, cz] = frame.uCamPos;
    for (const g of Object.values(this.groups)) {
      const out = g.scenery;
      if (!out) continue;
      out.count = 0;
      for (let i = 0; i < g.n; i++) {
        const k = i * 4,
          scale = g.place[k + 3],
          x = g.place[k] - cx,
          z = g.place[k + 2] - cz;
        const y = out.floor[i] - cy,
          width = out.bounds[0] * scale,
          height = out.bounds[1] * scale;
        const foundation = g.kindId === 0 && g.place[k + 1] < 0 ? g.shape[k + 2] * scale : 0;
        // Offscreen casters can still shade visible sand on the opposite bank.
        const key = frame.uWaterKey;
        const shadowX = -height * key[0] / key[1], shadowZ = -height * key[2] / key[1];
        if (
          !boxVisible(
            planes,
            x - width - 3 + Math.min(0, shadowX),
            y - 6 - foundation,
            z - width - 3 + Math.min(0, shadowZ),
            x + width + 3 + Math.max(0, shadowX),
            y + height + 3 + foundation,
            z + width + 3 + Math.max(0, shadowZ)
          )
        )
          continue;
        const dest = out.count++ * 4;
        for (let c = 0; c < 4; c++) {
          out.place[dest + c] = g.place[k + c];
          out.shape[dest + c] = g.shape[k + c];
        }
      }
      if (out.count) {
        g.model.update(2, out.place.subarray(0, out.count * 4));
        g.model.update(3, out.shape.subarray(0, out.count * 4));
      }
    }
  }
  growFloor(cx, cy, cz) {
    const land = this.land;
    for (let j = -7; j <= 7; j++)
      for (let i = -7; i <= 7; i++) {
        const a = Math.floor(cx / 13) + i,
          b = Math.floor(cz / 13) + j,
          rng = createRng(hashInts(this.seed, a, b, 341));
        const x = (a + rng()) * 13,
          z = (b + rng()) * 13,
          floor = land.heightAt(x, z);
        if (floor > -2 || Math.hypot(x - cx, z - cz, floor - cy) > 113) continue;
        const depth = -floor,
          roll = rng();
        const patch = Math.sin(x * 0.046 + Math.cos(z * 0.046) * 1.8) + 0.68 * Math.cos(z * 0.059);
        const deep = depth > 155;
        const climate = land.infoAt(x,z);
        const frost = 1 - smoothstep(0.25, 0.35, climate.temp);
        if (frost > 0 && !deep && rng() < frost) {
          if (roll < 0.52 || patch > 0.6) {
            const scale = rng.range(0.44, 1.57) * (1.05 + 0.28 * patch);
            this.plant('dropstone', x, 0, z, scale, rng() * TAU);
          }
          if (depth < 60 && patch > -0.22 && roll > 0.23) {
            for (let blade = 0; blade < 3; blade++) {
              this.plant('polarKelp', x + rng.range(-4.2,4.2), 0, z + rng.range(-4.2,4.2),
                         Math.min(depth / 7, rng.range(0.73, 1.48)), rng() * TAU, rng() * TAU);
            }
          }
          continue;
        }
        // The pale sediment channel leads from the public entry through the gate.
        // Short benthic growth edges the sand; tall fronds occupy the banks.
        const alongGate = (10 - x) * .2085 + (48 - z) * .978;
        const acrossGate = (x - 10) * .978 - (z - 48) * .2085;
        if (depth < 45 && alongGate > -5 && alongGate < 74 &&
            Math.abs(acrossGate + 1.8 * Math.sin(alongGate / 14)) < 9) continue;
        let kind;
        if (deep) {
          // Dark stretches give individual luminous colonies a silhouette.
          if (patch < -0.18 || (Math.hypot(x + 34, z + 215) < 29 && roll < 0.8)) continue;
          kind = roll < 0.62 ? 'lantern' : 'whip';
        } else if (depth > 44) {
          kind = patch > 0.12 ? 'whip' : roll < 0.61 ? 'sponge' : 'fan';
        } else if (patch > 0.7) {
          kind = roll < 0.62 ? 'kelp' : 'eelgrass';
        } else {
          kind = roll < 0.27 ? 'sponge' : roll < 0.54 ? 'fan' : 'plate';
        }
        if (depth < 65 && climate.temp > 0.56 && patch > -0.45 && roll < Math.min(0.93,(climate.temp-0.56)*8)) {
          kind = 'warmReef';
        }
        const factor = (kind === 'kelp' ? rng.range(0.79, 2.35) : rng.range(0.78, 2.05)) * (0.87 + 0.23 * patch);
        this.plant(
          kind,
          x,
          0,
          z,
          Math.min(depth / (kind === 'kelp' ? 10 : 5), factor),
          rng() * TAU,
          rng() * TAU,
          0,
          rng()
        );
        if (depth < 42 && patch > -0.25) {
          for (let j = 0; j < 3; j++) {
            const dx = rng.range(-6, 6),
              dz = rng.range(-6, 6);
            this.plant('eelgrass', x + dx, 0, z + dz, rng.range(0.58, 1.18), rng() * TAU, rng() * TAU, 0, rng());
          }
        }
        if (roll > 0.47) {
          const xx = x + rng.range(-3.6, 3.6),
            zz = z + rng.range(-3.6, 3.6);
          this.plant(
            deep ? 'whip' : kind === 'warmReef' ? 'warmReef' : depth > 44 ? 'whip' : kind === 'kelp' ? 'eelgrass' : 'plate',
            xx,
            0,
            zz,
            rng.range(0.42, 1.18),
            rng() * TAU,
            rng() * TAU,
            0,
            rng() * 0.8
          );
        }
      }
    this.vents = [];
    this.currents = [];
    const sites = nearbySeaSites(this.seed, cx, cz, land);
    this.silverDescent.explore(cx, cy, cz, sites);
    this.ventClouds.explore(sites);
    for (const site of sites) {
      const current = site.current;
      if (
        current &&
        cx >= current.min[0] - 170 && cx <= current.max[0] + 170 &&
        cy >= current.min[1] - 170 && cy <= current.max[1] + 170 &&
        cz >= current.min[2] - 170 && cz <= current.max[2] + 170
      ) {
        this.currents.push(current);
      }
      if (Math.hypot(site.x - cx, site.z - cz, site.y - cy) > 275) continue;
      const deposit = site.kind === 'fossilReef' ? hashInts(this.seed, site.x, site.z, 2659) / 0xffffffff : 0;
      this.plant(site.kind, site.x, site.footing ? site.floor : 0, site.z, site.scale, site.yaw, deposit, site.seatHeight);
      if (site.kind === 'ventField') this.vents.push(site);
    }
    // Fixed groups along the home shelf frame the passage, with open sand through the gate.
    if (Math.hypot(cx, cz) < 175 && cy > -135) {
      for (const [k, x, z, s, turn] of [
        ['kelp', -19, 34, 1.7, 0.5],
        ['fan', -38, 20, 2.2, 0.63],
        ['fan', -43, 17, 2.85, 1.12],
        ['sponge', -32, 26, 1.85, 1.8],
        ['plate', -35, 14, 1.9, 2.3],
        ['eelgrass', -35, 24, 1.35, 1.5],
        ['kelp', -47, -3, 1.65, 0.9],
        ['kelp', -53, -7, 1.85, 1.5],
        ['kelp', -63, -16, 1.42, 0.3],
        ['kelp', 25, 32, 1.58, 2.3],
        ['fan', -6, 35, 1.95, 0.3],
        ['fan', -9, 24, 1.8, 0.6],
        ['sponge', 17, 39, 1.65, 0.9],
        ['fan', 23, 19, 2.4, -0.4],
        ['plate', -14, 12, 1.6, 0.7],
        ['kelp', -22, -9, 1.58, 1.8],
        ['sponge', -12, 26, 1.4, 0.4],
        ['fan', 15, 10, 2.58, 0.3],
      ])
        this.plant(k, x, 0, z, s, turn, x * 0.2);
    }
  }
  populateWater(cx, cy, cz) {
    // Shoals and drifters occupy cells in three dimensions. The water between distant
    // canyon walls has its own inhabitants, all on repeatable courses in world space.
    const span = 59,
      layer = 34;
    for (let iz = -2; iz <= 2; iz++)
      for (let ix = -2; ix <= 2; ix++)
        for (let iy = -2; iy <= 2; iy++) {
          const a = Math.floor(cx / span) + ix,
            b = Math.floor(cz / span) + iz,
            c = Math.floor(cy / layer) + iy;
          if (c >= 0) continue;
          const rng = createRng(hashInts(this.seed, a, b, c, 973));
          const x = (a + 0.14 + 0.72 * rng()) * span,
            z = (b + 0.14 + 0.72 * rng()) * span,
            y = (c + 0.2 + 0.6 * rng()) * layer;
          if (Math.hypot(x - cx, z - cz, y - cy) > 125 || y < this.land.heightAt(x, z) + 4) continue;
          const choice = rng(),
            course = rng() * TAU;
          if (choice < 0.22 && y < -36) {
            const count = 3 + rng.int(4);
            for (let i = 0; i < count; i++)
              this.plant(
                'jelly',
                x + rng.range(-6, 6),
                y + rng.range(-3, 3),
                z + rng.range(-6, 6),
                rng.range(0.6, 1.8),
                rng() * TAU,
                rng() * TAU
              );
          } else if (choice < 0.29 && y > -125) {
            this.plant('ray', x, y, z, rng.range(0.65, 1.23), 0, rng() * TAU, course);
          } else if (choice > 0.976 && y < -105) {
            this.plant('oarfish', x, y, z, rng.range(0.75, 1.24), 0, rng() * TAU, course);
          } else {
            const kind = y < -105 ? 'lanternfish' : y > -45 && choice < 0.68 ? 'bannerfish' : 'trevally';
            const milling = kind === 'trevally' && choice > 0.84;
            const count = milling ? 57 + rng.int(26) : kind === 'bannerfish' ? 7 + rng.int(9) : 12 + rng.int(12);
            plantShoal(this, kind, x, y, z, rng.range(0.55, 1.02), course, rng, count, { milling });
          }
        }
    if (cy > -480) for (const school of nearbyLanternSchools(this.seed, cx, cz, this.land)) {
      const { x, y, z, scale, course, id, count, tint } = school;
      plantShoal(this, 'lanternfish', x, y, z, scale, course, createRng(id), count, { migrates: true, variant: tint, schoolId: id });
    }
    if (Math.hypot(cx, cz) < 145 && cy > -85) {
      this.plant('ray', -26, -5.2, -8, 1.36, 0, 2.5, 0.31);
      const rng = createRng(this.seed ^ 0xc51);
      plantShoal(this, 'bannerfish', 3, -10.5, 32, 0.94, 2.94, rng, 17);
      plantShoal(this, 'bannerfish', -13, -9.3, 15, 0.79, 0.71, rng, 13);
      plantShoal(this, 'trevally', 13, -16, -19, 0.83, 2.1, rng, 72, { milling: true });
    }
    if (Math.hypot(cx + 29, cz + 135) < 220 && cy > -235) {
      this.plant('oarfish', -29, -103, -139, 1.43, -1, 1.6, 1);
    }
  }
  get oculusReady() {
    return this.oculus.loaded;
  }

  updateSurfaceSky(frame, skyTables) {
    const [x, y, z] = frame.uCamPos;
    const topRay = frame.uCamFwd[1] + Math.abs(frame.uCamUp[1] * frame.uTan[1]) +
      Math.abs(frame.uCamRight[1] * frame.uTan[0]);
    if (topRay <= 0 || y <= -225) return;
    const previous = this.lastSky;
    if (previous) {
      const sun = frame.uSunDir;
      const sameLight = Math.abs(sun[0] - previous.sun[0]) + Math.abs(sun[1] - previous.sun[1]) +
        Math.abs(sun[2] - previous.sun[2]) < 0.004;
      if (sameLight && Math.abs(frame.uSunE - previous.energy) < .12 &&
          Math.abs(frame.uCloud[0] - previous.coverage) < .012 && Math.abs(frame.uTime - previous.time) < 0.5 &&
          Math.hypot(x - previous.x, z - previous.z) < 35) return;
    }
    this.lastSky = { x, z, sun: [...frame.uSunDir], time: frame.uTime, energy: frame.uSunE, coverage: frame.uCloud[0] };
    const air = { ...frame, uCamPos: [x, 2, z] };
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    skyTables.update(air);
    bindTarget(gl, this.skyTarget);
    this.skyPaint.use(air);
    if (!previous || this.view?.immediate) {
      fullscreen(gl);
      this.skyTile = 0;
    } else {
      // Time-slice 256x256 cloud hemisphere rebake across 4 quadrants to eliminate 2 Hz spikes.
      const qx = (this.skyTile & 1) * 128, qy = ((this.skyTile >> 1) & 1) * 128;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(qx, qy, 128, 128);
      fullscreen(gl);
      gl.disable(gl.SCISSOR_TEST);
      this.skyTile = (this.skyTile + 1) & 3;
      if (this.skyTile !== 0) this.lastSky = previous;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.surfaceSky.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  draw(frame, view) {
    this.view = view;
    const key = frame.uWaterKey;
    // Refraction keeps the key above 41° elevation, so this basis stays
    // continuous through zenith and throughout the sun-to-moon transition.
    const right = V.norm(V.cross([0, 0, 1], key));
    const up = V.cross(key, right);
    for (let i = 0; i < 3; i++) {
      this.shadowMatrix[i * 4] = right[i] / 83;
      this.shadowMatrix[i * 4 + 1] = up[i] / 83;
      this.shadowMatrix[i * 4 + 2] = -key[i] / 192;
    }
    const { gl } = this,
      [x, y, z] = frame.uCamPos;
    this.shoalUniforms.uSwimmer = view.pose.pos;
    const ribbon = view.silverOar;
    if (ribbon) {
      this.shoalUniforms.uRibbon.set([ribbon.x, ribbon.y, ribbon.z, ribbon.heading]);
      this.shoalUniforms.uRibbonPitch = Math.atan2(ribbon.rise, ribbon.run);
    } else this.shoalUniforms.uRibbon[1] = 100;
    const pulse = view.echo;
    const wave = this.echoUniforms.uEcho;
    wave[3] = -1;
    if (pulse && pulse.age >= 0 && pulse.age < 2.4) {
      wave[0] = pulse.origin[0] - x;
      wave[1] = pulse.origin[1] - y;
      wave[2] = pulse.origin[2] - z;
      wave[3] = pulse.age * 105;
    }
    this.echoUniforms.uEchoStrength = view.calm ? 0.32 : 1;
    const patch = [Math.floor(x / 6.5), Math.floor(y / 7), Math.floor(z / 6.5)].join(',');
    this.kelp.growAt(x, y, z);
    const patchChanged = patch !== this.lastPatch;
    if (patchChanged) {
      this.lastPatch = patch;
      for (const g of Object.values(this.groups)) g.n = 0;
      this.previousSchoolLod = new Map(this.schools.map(s => [s.key, s.far]));
      this.schools.length = 0;
      this.rays.length = 0;
      this.growFloor(x, y, z);
      this.populateWater(x, y, z);
      for (const g of Object.values(this.groups))
        if (g.n && !g.scenery) {
          g.model.update(2, g.place.subarray(0, g.n * 4));
          g.model.update(3, g.shape.subarray(0, g.n * 4));
        }
    }
    this.cullScenery(frame);
    this.vault.update(frame, this.groups.fossilReef.scenery);
    this.kelp.update(frame, this.viewPlanes);
    this.silverDescent.update(frame, this.viewPlanes, view.pose);
    updateMantas(this, frame, patchChanged);
    this.salps.update(frame, this.viewPlanes);
    this.visibleCurrents = this.currents.filter(({ min, max }) =>
      boxVisible(this.viewPlanes, min[0] - x, min[1] - y, min[2] - z, max[0] - x, max[1] - y, max[2] - z)
    );
    updateSchools(this, frame, patchChanged, view.pose);
    this.lanternfish.update(frame, this);
    this.oculus.update(frame, view, this.viewPlanes);
    this.garden.update(frame, view, this.viewPlanes);
    gl.disable(gl.CULL_FACE);
    // Reflect vent light onto the rock around the nearest active field. A distant
    // plume is still drawn from its own chimney, even while its light is out of reach.
    const { temp: coastTemperature, moist } = this.land.infoAt(x,z);
    this.ventUniforms.uPolar = 1 - smoothstep(0.25, 0.35, coastTemperature);
    this.ventUniforms.uWarmCoast = Math.max(0,Math.min(1,(coastTemperature-0.56)/0.11));
    this.ventUniforms.uSilt = smoothstep(0.37,0.48,coastTemperature) *
      (1-smoothstep(0.60,0.67,coastTemperature)) * (1-smoothstep(0.38,0.52,moist));
    this.ventUniforms.uOchre = smoothstep(0.62,0.69,coastTemperature) * (1-smoothstep(0.38,0.52,moist));
    this.ventUniforms.uDeepSuspension = smoothstep(115, 175, -frame.uCamPos[1]);
    const basin = view.abyssalEye?.choirBasin;
    const pocket = this.ventUniforms.uChoirWater ??= new Float32Array(4);
    pocket[3] = 0;
    if (basin) {
      pocket[0] = basin[0] - x;
      pocket[1] = basin[1] - y;
      pocket[2] = basin[2] - z;
      pocket[3] = 1 - smoothstep(145, 211, Math.hypot(pocket[0], pocket[1], pocket[2]));
    }
    this.ventUniforms.uVent[3] = 0;
    let nearest = Infinity;
    for (const vent of this.vents) {
      const distance = Math.hypot(vent.x - x, vent.y - y, vent.z - z);
      if (distance >= nearest) continue;
      nearest = distance;
      this.ventUniforms.uVent.set([vent.x, vent.floor, vent.z, vent.scale]);
      this.ventUniforms.uVentYaw = vent.yaw;
    }
    this.floorPaint.use(frame, this.ventUniforms, this.garden.lights);
    this.floor.draw();
    this.oculus.draw(frame, this.ventUniforms);
    this.garden.draw(frame, this.ventUniforms);
    this.kelp.draw(frame, this.ventUniforms);
    this.silverDescent.draw(frame, this.ventUniforms);
    for (const [kind, g] of Object.entries(this.groups)) {
      const count = g.scenery ? g.scenery.count : g.n;
      if (count && kind !== 'jelly') {
        if (kind === 'fossilReef' && this.vault.draw(frame, this.ventUniforms)) continue;
        g.paint.use(frame, this.ventUniforms, this.shoalUniforms, { uKind: g.kindId });
        g.model.draw(count, gl.TRIANGLES, g.opaqueCount);
      }
    }
    for (const current of this.visibleCurrents) {
      if (this.lanternfish.active) {
        this.lanternfish.drawFeeding(frame, this, current);
        continue;
      }
      this.feedingPaint ??= program(gl, 'vent-feeding-school', FEEDING_VS, SHOAL_FS);
      this.feedingPaint.use(frame, this.shoalUniforms, this.ventUniforms, { uCurrent: current.knots, uKind: 21 });
      this.groups.lanternfishFar.model.draw(56);
    }
  }
  composite(frame, post, castHero) {
    const { gl } = this;
    const depth = -frame.uCamPos[1];
    const needShadow = depth < 145 && (this.view?.immediate || this.shadowFrame === 0 || (this.shadowFrame & 1) === 0);
    this.shadowFrame++;
    if (needShadow) {
      this.shadowClear = false;
      bindTarget(gl, this.shadowTarget);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
      const lightFrame = { ...frame, uOrtho: 1, uViewProj: this.shadowMatrix };
      this.depthFloor.use(lightFrame);
      this.floor.draw();
      this.oculus.reef.drawShadow(lightFrame);
      for (const [kind, g] of Object.entries(this.groups))
        if (g.scenery?.count) {
          if (kind === 'fossilReef' && this.vault.draw(lightFrame, this.ventUniforms, true)) continue;
          this.depthLife.use(lightFrame, { uKind: KINDS[kind] });
          g.model.draw(g.scenery.count);
        }
      this.kelp.draw(lightFrame, this.ventUniforms, true);
      castHero?.(lightFrame);
    } else if (depth >= 145 && !this.shadowClear) {
      this.shadowClear = true;
      bindTarget(gl, this.shadowTarget);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    bindTarget(gl, post.world.target);
    this.water.use(frame, this.echoUniforms, {
      uSurfaceSky: this.surfaceSky,
      uColor: post.opaque.tex,
      uDist: post.opaque.dist,
      uReefShadow: this.shadow,
      uReefLight: this.shadowMatrix,
      uKelpCanopy: this.kelp.batches.some(batch => batch.count > 0) ? 1 : 0,
      ...this.ventUniforms,
    });
    fullscreen(gl);
    if (!this.oculus.refract(frame, post)) post.pass(post.scene, this.copy, { uSource: post.world.tex, uUvScale: post.uvScale });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.oculus.drawWebs(frame, this.ventUniforms, post.world);
    if (this.garden.ribs) this.gardenSilt.draw(frame, this.view, post.world, this.viewPlanes);
    this.choirSilt.draw(frame, this.view, this.oculus.reef, post.world);
    this.oculus.reef.gill.drawCurrent(frame,post.world);
    this.ventClouds.draw(frame, this.viewPlanes, post.world);
    this.silverDescent.drawFins(frame, post.world, this.ventUniforms);
    this.lanternfish.drawFins(frame, this, post.world);
    const jellies = this.groups.jelly;
    if (jellies.n) {
      this.jellyPaint.use(frame, this.echoUniforms, {
        uKind: KINDS.jelly,
        uDist: post.world.dist,
        uWaterImage: post.world.tex,
      });
      jellies.model.draw(jellies.n);
    }
    this.salps.draw(frame, post.world);
    for (const vent of this.vents) {
      this.plume.use(frame, {
        uDist: post.world.dist,
        uVent: [vent.x, vent.floor, vent.z, vent.scale],
        uVentYaw: vent.yaw,
      });
      gl.bindVertexArray(gl.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6 * 32 * 4);
    }
    for (const current of this.visibleCurrents) {
      this.mineralPaint ??= program(gl, 'mineral-current', MINERAL_VS, MINERAL_FS);
      this.mineralPaint.use(frame, { uCurrent: current.knots, uDist: post.world.dist });
      gl.bindVertexArray(gl.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6 * 64);
    }
    gl.blendFunc(gl.ONE, gl.ONE);
    const reef = this.oculus.reef;
    this.plankton.use(frame, this.echoUniforms, { uDist: post.world.dist,
      uReefIntake: reef?.shown ? [...reef.uniforms.uReefCenter,reef.uniforms.uBreath[0]] : [0,0,0,0] });
    gl.bindVertexArray(gl.emptyVao);
    gl.drawArrays(gl.POINTS, 0, 11 * 11 * 11 + (reef?.shown ? 192 : 0));
    gl.disable(gl.BLEND);
  }
}
