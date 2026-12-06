// Two flukes stir opposite eddies. Each cross-section stays in the water where
// the animal passed, so a turn or a roll leaves a readable curve behind it.
import { mesh, program } from '../gl/gl.js';
import { Q, TAU, V, smoothstep } from '../core/math.js';
import { noise3 } from '../core/rng.js';
import { COMMON } from '../shaders/common.js';
import { PROJECT_GLSL } from '../shaders/world.js';

const LIFETIME = 3.6;
const LIMIT = 768;
const GRAINS = 64;
const VERT = `
${COMMON}
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uTime,uPixelAngle;
layout(location=0) in float aGrain;
layout(location=1) in vec4 aStart;
layout(location=2) in vec4 aEnd;
layout(location=3) in vec4 aFirstSide;
layout(location=4) in vec4 aLastSide;
layout(location=5) in vec3 aPath; // path distances at either end and fluke side
out float vLight,vDist,vHalo,vHue;
void main() {
  if(uTime-aEnd.w>=${LIFETIME}) { gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; return; }
  float stepLength=aPath.y-aPath.x;
  ivec2 cell=ivec2(gl_InstanceID,int(aGrain));
  vec4 grain=hash42(cell,217u), stir=hash42(cell,251u);
  float age=max(0.,uTime-mix(aStart.w,aEnd.w,grain.x));
  // A given metre of travel disturbs the same amount of water at any speed.
  if(age>=${LIFETIME} || aGrain+stir.x>stepLength*49.) {
    gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; return;
  }
  float path=mix(aPath.x,aPath.y,grain.x);
  vec4 wing=mix(aFirstSide,aLastSide,grain.x);
  vec3 tangent=normalize(aEnd.xyz-aStart.xyz);
  vec3 side=normalize(wing.xyz), lift=-aPath.z*cross(tangent,side);
  float beat=sin(path*.72+.95*sin(path*.27));
  float angle=grain.y*TAU+age*(1.74+.65*beat)+.61*beat;
  float radius=(.18+age*.59)*(.85+.31*beat)*sqrt(grain.z);
  vec3 p=mix(aStart.xyz,aEnd.xyz,grain.x)+side*(.33*age+cos(angle)*radius)
    +lift*(sin(angle)*radius+.19*age*beat)+vec3(.09,.044,-.06)*age*age;
  vec3 rel=p-uCamPos;
  vDist=length(rel);
  gl_Position=project(rel);
  // A few close, out-of-focus clusters scatter light broadly. The majority
  // are individual points, viewed end-on or broadside with the same profile.
  vHalo=smoothstep(.80,.97,stir.y);
  float diameter=mix(.021+.061*stir.z,.23+.26*grain.z,vHalo);
  float pixels=diameter/max(.00001,gl_Position.w*uPixelAngle);
  gl_PointSize=clamp(pixels,1.35,64.);
  float delay=.014+1.38*stir.w*stir.w;
  float flash=exp(-abs(age-delay)*mix(2.4,8.,stir.x));
  float shoal=.24+.76*smoothstep(-.50,.58,beat+.72*sin(path*2.+grain.y*2.));
  float fade=(1.-smoothstep(.45,${LIFETIME},age))*smoothstep(.04,.40,-p.y);
  vLight=wing.w*shoal*fade*(.24+2.35*flash)*exp(-.032*vDist)
    *min(1.,pixels*pixels)*smoothstep(.45,1.5,vDist);
  vHue=grain.w;
}`;

const FRAG = `
uniform float uNight;
uniform sampler2D uSceneDist;
in float vLight,vDist,vHalo,vHue;
out vec4 oColor;
void main() {
  float scene=abs(texelFetch(uSceneDist,ivec2(gl_FragCoord.xy),0).r);
  if(vDist>scene) discard;
  vec2 p=gl_PointCoord*2.-1.;
  float r=dot(p,p);
  float core=exp(-4.8*r)*(1.-smoothstep(.62,1.,r));
  float scattered=exp(-3.1*r)*(1.-smoothstep(.48,1.,r));
  float light=mix(core,.075*scattered,vHalo)*vLight*uNight*smoothstep(0.,.30,scene-vDist);
  vec3 cells=mix(vec3(.012,.54,1.86),vec3(.055,1.42,1.64),vHue*vHue);
  oColor=vec4(cells*light,0.);
}`;

// Sheltered pockets recur along the continental shelf, with one persistent
// bloom in the home bay. The abyss, pack ice and deep offshore water stay dark.
export function bloomDensity(seed, [x, y, z], climate) {
  const habitat = smoothstep(.27, .41, climate.temp) * smoothstep(-119, -54, climate.h)
    * smoothstep(-43, -14, y);
  if (!habitat) return 0;
  const offshore = noise3(x / 190, 0, z / 190, seed ^ 0x724d);
  const bay = 1 - smoothstep(40, 132, Math.hypot(x - 4, z - 9));
  const strands = noise3(x / 12, y / 7, z / 18, seed ^ 0x7da);
  return habitat * Math.max(.93 * bay, smoothstep(.02, .51, offshore)) * (.78 + .22 * strands);
}

const ATTRIBUTES = [4, 4, 4, 4, 3]; // start, end, their two fluke directions, distance along the path

export class SeaSparkle {
  constructor(gl, seed) {
    this.gl = gl;
    this.seed = seed;
    this.data = ATTRIBUTES.map(size => new Float32Array(LIMIT * size));
    this.tracks = new Map();
    this.clear();
  }

  clear() {
    this.tracks.clear();
    this.next = this.count = 0;
    this.lastSample = this.lastWild = this.lastEmission = -Infinity;
  }

  flukeLight(time) {
    const player = this.tracks.get(0);
    return player ? player.energy * (1 - smoothstep(.04, .19, time - player.time)) : 0;
  }

  endpoint(sample, side, end) {
    const direction = V.scale(sample.right, side);
    const tip = V.mad(sample.tail, direction, .83 * sample.size);
    this.data[end].set([...tip, sample.time], this.next * 4);
    this.data[2 + end].set([...direction, sample.energy], this.next * 4);
  }

  track(id, pos, rotation, size, stroke, energy, time) {
    const right = Q.rotate(rotation, [1, 0, 0]);
    const tail = V.add(pos, Q.rotate(rotation, [0, .35 * stroke * size, 2.12 * size]));
    const prev = this.tracks.get(id);
    const step = prev ? V.dist(prev.tail, tail) : 0;
    if (prev && step < .04 && time - prev.time < .16) return;
    // A teleport, a resurfacing pod or a gap between blooms starts a new line.
    const joined = prev && time - prev.time < .22 && step > .04 && step < 9;
    const path = joined ? prev.path + step : (id % 113) * 5.71;
    const point = { tail, right, size, time, energy, path };
    this.tracks.set(id, point);
    if (!joined) return;
    for (const side of [-1, 1]) {
      this.endpoint(prev, side, 0);
      this.endpoint(point, side, 1);
      this.data[4].set([prev.path, path, side], this.next * 3);
      this.next = (this.next + 1) % LIMIT;
      this.count = Math.min(LIMIT, this.count + 1);
    }
    this.lastEmission = time;
    this.dirty = true;
  }

  update(pose, time, night, land, life) {
    if (this.count && time - this.lastEmission > LIFETIME) this.clear();
    const interval = pose.speed > 32 ? 1 / 72 : 1 / 30;
    if (time - this.lastSample < interval) return;
    this.lastSample = time;
    if (night < .015 || pose.pos[1] < -52) return;
    const [x, y, z] = pose.pos;
    const densityAt = pos => bloomDensity(this.seed, pos, land.infoAt(pos[0], pos[2]));
    const density = densityAt(pose.pos);
    if (density > .025) {
      const energy = density * (.47 + smoothstep(2, 52, pose.speed) * .87 + .38 * pose.effort);
      this.track(0, pose.pos, pose.quat, 1, Math.sin(pose.swimPhase - .5), energy, time);
    }
    // The wildlife simulation advances at 15 Hz. Sample its actual animals;
    // their trails can reveal a pod moving across the swimmer’s field of view.
    if (time - this.lastWild < .065) return;
    this.lastWild = time;
    life.near(x, z, 54, c => {
      if (c === life.player || c.guest || c.sp !== 'dolphin' || !c.alive || c.gone || c.hidden > life.time || c.y >= -.3) return;
      const pos = [c.x, c.y, c.z], localDensity = densityAt(pos);
      if (localDensity <= .025) return;
      const energy = localDensity * (.28 + .82 * smoothstep(2, 15, c.speed));
      this.track(c.id, pos, Q.euler(c.heading, c.pitch, 0), c.size * .59, Math.sin(c.phase * TAU), energy, time);
    }, y);
    for (const [id, sample] of this.tracks) if (time - sample.time > .3) this.tracks.delete(id);
  }

  draw(frame, dist) {
    if (!this.count || frame.uNight < .01) return;
    const { gl } = this;
    if (!this.model) {
      this.paint = program(gl, 'sea-sparkle', VERT, FRAG);
      const grains = Float32Array.from({ length: GRAINS }, (_, i) => i);
      this.model = mesh(gl, [
        { loc: 0, size: 1, data: grains },
        ...this.data.map((data, i) => ({ loc: i + 1, size: ATTRIBUTES[i], data, divisor: 1, dynamic: true })),
      ]);
    }
    if (this.dirty) {
      this.data.forEach((data, i) => this.model.update(i + 1, data.subarray(0, this.count * ATTRIBUTES[i])));
      this.dirty = false;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.paint.use(frame, { uSceneDist: dist });
    this.model.draw(this.count, gl.POINTS);
    gl.disable(gl.BLEND);
  }
}
