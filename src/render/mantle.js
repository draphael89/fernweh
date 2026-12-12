// The cloth is bound to the animal's own skeleton (tools/blender/mantle.py).
// Share its live bone texture, including hoof IK and the bird's bank.
import { program } from '../gl/gl.js';
import { V } from '../core/math.js';
import { COMMON } from '../shaders/common.js';
import { PROJECT_GLSL } from '../shaders/world.js';
import { HeroMesh, SKIN_GLSL } from './hero-mesh.js';
import { keeperBasis } from './creature-wanderer.js';

const WORLD = [1,0,0, 0,1,0, 0,0,1];

const VERTEX = `
${PROJECT_GLSL}
${SKIN_GLSL}
uniform vec3 uOffset;
uniform mat3 uBasis;
uniform float uTime, uStir;
out vec3 vRel, vN, vRest, vColour;
flat out int vMat;
void main() {
  mat4 m = skinMatrix();
  vec3 p = aPos;
  if (uStir >= 0. && p.z > .82) {
    // Two pairs of ribbons leave the rear brooches. Drag pulls them
    // horizontal, and a travelling wave runs from the knot to the tip.
    float s = sign(p.x);
    float t = p.z - .82;
    float wave = 8.6*t - uTime * (4.2 + uStir * 10.) + s;
    p.x += t * (sin(wave*.68)*.07 + s*uStir*.058);
    p.y += t * (cos(wave)*.082 + uStir*.31 - .38);
    p.z -= t * (1.-uStir) * .28;
  }
  vRel = uOffset + uBasis * (m * vec4(p,1)).xyz;
  vN = uBasis * mat3(m) * aNormal;
  vRest = aPos;
  vColour = aColor.rgb;
  vMat = int(aExtra.x * 255.0 + .5);
  gl_Position = project(vRel);
}`;

const CLOTH = `
${COMMON}
in vec3 vRel, vN, vRest, vColour;
flat in int vMat;
uniform vec3 uSunDir;
uniform float uTime, uExposure, uOath;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
void main() {
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
  vec3 eye = normalize(-vRel);
  float edge = 1. - abs(dot(eye, n));
  float key = max(0., dot(n, uSunDir));
  float high = max(0., dot(n, normalize(eye + uSunDir)));
  float day = smoothstep(-.1,.25,uSunDir.y);
  vec3 ambient = mix(vec3(.12,.15,.22), vec3(.44,.46,.53), day);
  vec3 light = ambient + vec3(.98,.83,.69) * day * key;
  vec3 col = vColour * light;
  if (vMat == 3) {
    col += vec3(1.,.64,.23) * (.125 + .34*edge*edge + pow(high,26.)*2.);
  } else if (vMat == 8) {
    col = mix(vec3(.04,1.1,1.3),vec3(1.52,.21,.035),uOath) * (1.4+.4*sin(3.*uTime));
  } else if (vMat == 4) {
    col = vec3(1.67,.86,.17);
  } else {
    // Mulberry silk, soft at the edges with a dark red warp.
    if (vMat == 7) col *= vec3(1.4,.43,.7);
    col += vec3(.43,.26,.21) * (pow(edge,3.)*.31 + .15*pow(high,11.));
  }
  oColor = vec4(col/max(.6,uExposure),1.);
  oDist = -length(vRel);
}`;

export class Mantles {
  static async load(gl, horse, bird, creatures) {
    const [train, stole, crown] = await Promise.all([
      HeroMesh.load(gl, new URL('../../assets/horse-mantle.hero', import.meta.url).href),
      HeroMesh.load(gl, new URL('../../assets/bird-mantle.hero', import.meta.url).href),
      HeroMesh.load(gl, new URL('../../assets/wizard-mantle.hero', import.meta.url).href),
    ]);
    return new Mantles(gl, horse, bird, creatures, train, stole, crown);
  }

  constructor(gl, horse, bird, creatures, train, stole, crown) {
    Object.assign(this, { horse, bird, creatures, train, stole, crown });
    this.cloth = program(gl, 'mantle', VERTEX, CLOTH);
    this.depth = program(gl, 'mantle-shadow', VERTEX, 'void main() {}');
  }

  drawShadow(frame, view, planes, cascade) {
    if (cascade <= 1) this.draw(frame, view, planes, this.depth);
  }

  draw(frame, view, planes, shader = this.cloth) {
    if (!view.crossing?.oath) return;
    const w = view.wanderer;
    if (w) {
      if (w.oath !== 'thorn' || view.camera.mode === 'eyes') return;
      shader.use(frame, {
        uOffset: V.sub([w.x, w.y, w.z], view.camera.pos), uBasis: keeperBasis(w.heading),
        uBones: this.creatures.wanderer.hero.bones, uStir: -1, uOath: 1, uExposure: view.sky.exposure,
      });
      this.crown.draw();
      return;
    }
    const m = view.mount;
    if (m ? (m.appear < .75 || !this.horse.seen(view, planes)) :
      !view.pose || view.hideBird || view.camera.mode === 'eyes') return;
    const actor = m ? this.horse : this.bird;
    actor.prepare(view);
    shader.use(frame, {
      uOffset: V.sub(m ? [m.x, m.y, m.z] : view.pose.pos, view.camera.pos),
      uBones: actor.hero.bones, uStir: m ? this.horse.stir : -1, uBasis: WORLD,
      uOath: view.crossing.oath === 'thorn' ? 1 : 0, uExposure: view.sky.exposure,
    });
    (m ? this.train : this.stole).draw();
  }
}
