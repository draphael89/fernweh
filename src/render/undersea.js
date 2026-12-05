import { program, texture, mesh, bindTarget, fullscreen } from '../gl/gl.js';
import { V } from '../core/math.js';
import { createRng, hashInts } from '../core/rng.js';
import { nearbySeaSites } from '../world/sea-sites.js';
import { reefSculpture } from './reef-meshes.js';
import {
  OCEAN_FLOOR_VS,
  OCEAN_FLOOR_FS,
  REEF_VS,
  REEF_FS,
  WATER_COLUMN_FS,
  PLANKTON_VS,
  PLANKTON_FS,
} from '../shaders/undersea.js';

const KINDS = {
  reefArch: 0,
  ventField: 0,
  choirPillars: 0,
  fan: 1,
  plate: 2,
  kelp: 3,
  lantern: 4,
  fish: 5,
  ray: 6,
  jelly: 7,
  sponge: 8,
};
const TAU = Math.PI * 2;
function oceanFloor(gl) {
  // Two-metre triangles in reach of a fin. Stretch the outer rings into the haze.
  const n = 150,
    vertices = [],
    faces = [];
  const at = (i) => {
    const a = i - n / 2,
      t = Math.max(0, Math.abs(a) - 33);
    return a * 2 + Math.sign(a) * t * t * 0.24;
  };
  for (let z = 0; z <= n; z++)
    for (let x = 0; x <= n; x++) {
      vertices.push(at(x), at(z));
      if (x < n && z < n) {
        const i = z * (n + 1) + x;
        faces.push(i, i + n + 1, i + 1, i + 1, i + n + 1, i + n + 2);
      }
    }
  return mesh(gl, [{ loc: 0, size: 2, data: new Float32Array(vertices) }], new Uint32Array(faces));
}

export class Undersea {
  constructor(gl, seed, land) {
    this.gl = gl;
    this.seed = seed;
    this.land = land;
    this.floor = oceanFloor(gl);
    this.floorPaint = program(gl, 'ocean-floor', OCEAN_FLOOR_VS, OCEAN_FLOOR_FS);
    this.lifePaint = program(gl, 'reef-life', REEF_VS, REEF_FS);
    this.water = program(gl, 'water-column', null, WATER_COLUMN_FS);
    this.copy = program(
      gl,
      'undersea-resolve',
      null,
      'uniform sampler2D uSource;in vec2 vUv;out vec4 oColor;void main(){oColor=texture(uSource,vUv);}'
    );
    // A local sun map keeps even fine kelp blades attached to the shelf.
    this.depthFloor = program(gl, 'reef-floor-depth', OCEAN_FLOOR_VS, 'void main(){}');
    this.depthLife = program(gl, 'reef-life-depth', REEF_VS, 'void main(){}');
    this.shadow = texture(gl, { w: 1024, h: 1024, d: 1, array: true, format: 'depth32f' });
    this.shadowTarget = { fb: gl.createFramebuffer(), w: 1024, h: 1024 };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget.fb);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, this.shadow.tex, 0, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error('Reef shadow framebuffer incomplete');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const light = V.norm([-0.61, 0.86, -0.35]);
    const right = V.norm(V.cross([0, 1, 0], light)),
      up = V.cross(light, right);
    this.shadowMatrix = new Float32Array(16);
    for (let i = 0; i < 3; i++) {
      this.shadowMatrix[i * 4] = right[i] / 83;
      this.shadowMatrix[i * 4 + 1] = up[i] / 83;
      this.shadowMatrix[i * 4 + 2] = -light[i] / 192;
    }
    this.shadowMatrix[15] = 1;
    this.plankton = program(gl, 'marine-snow', PLANKTON_VS, PLANKTON_FS);
    this.echoUniforms = { uEcho: new Float32Array([0, 0, 0, -1]), uEchoStrength: 1 };
    this.groups = {};
    for (const kind of Object.keys(KINDS)) {
      const geometry = reefSculpture(kind),
        max = kind === 'fish' ? 2700 : kind === 'jelly' ? 430 : kind === 'ray' ? 100 : 200;
      const place = new Float32Array(max * 4),
        shape = new Float32Array(max * 4);
      const model = mesh(
        gl,
        [
          { loc: 0, size: 3, data: new Float32Array(geometry.pos) },
          { loc: 1, size: 4, data: new Float32Array(geometry.paint) },
          { loc: 2, size: 4, data: place, dynamic: true, divisor: 1 },
          { loc: 3, size: 4, data: shape, dynamic: true, divisor: 1 },
        ],
        new Uint32Array(geometry.idx)
      );
      this.groups[kind] = { model, place, shape, max, n: 0 };
    }
    this.lastPatch = '';
  }
  plant(kind, x, y, z, scale, turn, phase = 0, course = 0, tint = 0) {
    const g = this.groups[kind];
    if (g.n >= g.max) return;
    const i = g.n++ * 4;
    g.place.set([x, y, z, scale], i);
    g.shape.set([turn, phase, course, tint], i);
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
          roll = rng(),
          patch = Math.sin(x * 0.065 + Math.cos(z * 0.081) * 1.6) + 0.6 * Math.cos(z * 0.092);
        const deep = depth > 115;
        const kind = deep
          ? 'lantern'
          : depth < 70 && patch > 0.38
            ? 'kelp'
            : roll < 0.25
              ? 'sponge'
              : roll < 0.57
                ? 'plate'
                : 'fan';
        const factor = kind === 'kelp' ? rng.range(0.59, 1.7) : rng.range(0.77, 2.15);
        this.plant(
          kind,
          x,
          0,
          z,
          Math.min(depth / (kind === 'kelp' ? 10 : 5), factor),
          rng() * TAU,
          rng() * TAU,
          0,
          rng() * 0.9
        );
        if (roll > 0.34) {
          const xx = x + rng.range(-3.6, 3.6),
            zz = z + rng.range(-3.6, 3.6);
          this.plant(
            deep ? 'lantern' : kind === 'kelp' ? 'fan' : 'plate',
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
    for (const site of nearbySeaSites(this.seed, cx, cz, land)) {
      if (Math.hypot(site.x - cx, site.z - cz, site.y - cy) > 275) continue;
      this.plant(site.kind, site.x, 0, site.z, site.scale, site.yaw);
    }
    // Fixed groups along the home shelf frame the passage, with open sand through the gate.
    if (Math.hypot(cx, cz) < 175 && cy > -135) {
      for (const [k, x, z, s, turn] of [
        ['kelp', -19, 34, 1.7, 0.5],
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
          } else if (choice < 0.34) {
            this.plant('ray', x, y, z, rng.range(0.57, 1.35), 0, rng() * TAU, course);
          } else {
            const length = rng.int(13) + 13,
              scale = rng.range(0.49, 1.19),
              tint = rng();
            for (let i = 0; i < length; i++) {
              const t = i / length - 0.5;
              this.plant(
                'fish',
                x + t * 12 + rng.range(-1.5, 1.5),
                y + t * 2 + rng.range(-1.9, 1.9),
                z + rng.range(-3.9, 3.9),
                scale * rng.range(0.62, 1.25),
                0,
                rng() * TAU,
                course + t * 0.24,
                tint
              );
            }
          }
        }
    if (Math.hypot(cx, cz) < 145 && cy > -85) {
      this.plant('ray', -26, -5.2, -8, 1.36, 0, 2.5, 0.31);
      const rng = createRng(this.seed ^ 0xc51);
      for (let i = 0; i < 27; i++) {
        const t = i / 26;
        this.plant(
          'fish',
          -19 + 14 * t + rng.range(-1.1, 1.1),
          -9.5 + 3 * t + rng.range(-1, 1),
          16 + rng.range(-2, 2),
          0.64 + 0.45 * rng(),
          0,
          rng() * TAU,
          0.72 + t * 0.3,
          0.21
        );
      }
    }
  }
  draw(frame, view) {
    const { gl } = this,
      [x, y, z] = frame.uCamPos;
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
    if (patch !== this.lastPatch) {
      this.lastPatch = patch;
      for (const g of Object.values(this.groups)) g.n = 0;
      this.growFloor(x, y, z);
      this.populateWater(x, y, z);
      for (const g of Object.values(this.groups))
        if (g.n) {
          g.model.update(2, g.place.subarray(0, g.n * 4));
          g.model.update(3, g.shape.subarray(0, g.n * 4));
        }
    }
    gl.disable(gl.CULL_FACE);
    this.floorPaint.use(frame);
    this.floor.draw();
    for (const [kind, g] of Object.entries(this.groups))
      if (g.n) {
        this.lifePaint.use(frame, { uKind: KINDS[kind] });
        g.model.draw(g.n);
      }
  }
  composite(frame, post, castHero) {
    const { gl } = this;
    bindTarget(gl, this.shadowTarget);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    const lightFrame = { ...frame, uOrtho: 1, uViewProj: this.shadowMatrix };
    this.depthFloor.use(lightFrame);
    this.floor.draw();
    for (const [kind, g] of Object.entries(this.groups))
      if (g.n && (KINDS[kind] <= 4 || kind === 'sponge')) {
        this.depthLife.use(lightFrame, { uKind: KINDS[kind] });
        g.model.draw(g.n);
      }
    castHero?.(lightFrame);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    bindTarget(gl, post.world.target);
    this.water.use(frame, this.echoUniforms, {
      uColor: post.opaque.tex,
      uDist: post.opaque.dist,
      uReefShadow: this.shadow,
      uReefLight: this.shadowMatrix,
    });
    fullscreen(gl);
    post.pass(post.scene, this.copy, { uSource: post.world.tex });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.plankton.use(frame, this.echoUniforms, { uDist: post.world.dist });
    gl.bindVertexArray(gl.emptyVao);
    gl.drawArrays(gl.POINTS, 0, 11 * 11 * 11);
    gl.disable(gl.BLEND);
  }
}
