import { program } from '../gl/gl.js';
import { V, smoothstep } from '../core/math.js';
import { COMMON } from '../shaders/common.js';
import { PROJECT_GLSL } from '../shaders/world.js';
import { HeroMesh, SKIN_GLSL } from './hero-mesh.js';
import { poseHart } from './hart-pose.js';
import { poseBell } from './bell-pose.js';

const VERTEX = `
${PROJECT_GLSL}
${SKIN_GLSL}
uniform vec3 uOffset;
out vec3 vRel, vN, vRest;
out vec4 vColour;
flat out int vMat;
void main() {
  mat4 m = skinMatrix();
  vRel = uOffset + (m * vec4(aPos,1)).xyz;
  vN = mat3(m) * aNormal;
  vRest = aPos;
  vColour = aColor;
  vMat = int(aExtra.x * 255.0 + 0.5);
  gl_Position = project(vRel);
}`;

const ASH = `
${COMMON}
uniform vec2 uFate;
float ash(vec3 p) {
  if (uFate.y <= 0.) return 1.;
  float f = p.y * .16 + gnoise(p.xy * 7. + p.z * 13.) * .26 - uFate.y * 1.4;
  if (f < 0.) discard;
  return smoothstep(.0, .085, f);
}`;
const FRAGMENT = `
${ASH}
in vec3 vRel, vN, vRest;
in vec4 vColour;
flat in int vMat;
uniform float uTime, uExposure;
uniform vec4 uHart; // attack, wound, exposed, dead
uniform float uAsh;
uniform vec3 uSunDir;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
void main() {
  // Antler tips can cross the eye during a close pass. Let them break
  // into motes at arm's length while their shadows remain continuous.
  float near = smoothstep(.9, 2.55, length(vRel));
  if (near < 1. && near <= hash12(ivec2(gl_FragCoord.xy), 31u)) discard;
  vec3 n = normalize(vN), view = normalize(-vRel);
  float edge = 1. - abs(dot(view, n));
  float high = max(0., dot(n, normalize(view + uSunDir)));
  float key = clamp(0.35 + 0.65 * dot(n, uSunDir),0.,1.);
  float fire = uHart.x, struck = uHart.y*uHart.y, open = uHart.z;
  float moss = gnoise(vRest.xy * 12. + vRest.z * 9.);
  vec3 amber = vec3(1.,0.535,0.083);
  vec3 heat = mix(amber,vec3(1.,0.034,0.012),fire);
  vec3 base = vColour.rgb;
  if (uFate.x > 0.) {
    // Return colour to the coat and midnight blue to the golden eyes.
    float fleck = smoothstep(.81, .93, moss);
    vec3 chestnut = mix(vec3(.24,.059,.015), vec3(.75,.35,.11), vColour.g * 2.7 + .39 * moss);
    if (vMat <= 1) base = mix(base, chestnut + fleck * .19, uFate.x);
    heat = mix(heat, vec3(.12,.74,.87), uFate.x);
  }
  if (uAsh > .5) {
    // Chalk fur. Dark seams run up the limbs like the branches overhead.
    float seam = smoothstep(.76,.81,gnoise(vRest.xy * 7. + vRest.z * 3. + moss * .93));
    if (vMat <= 1) base = mix(vec3(.85,1.,1.17),vec3(.03,.04,.075),seam);
    if (vMat == 3 || vMat == 6) base = vec3(.08,.12,.17);
    heat = mix(vec3(.2,1.,1.4),vec3(1.2,.028,.06),fire);
  }
  vec3 light = vec3(.19,.265,.43) * (n.y * .43+.55) + vec3(.79,.66,.53) * key + .057;
  vec3 col = base * light * vColour.a;
  vec3 rim = mix(vec3(.15,.48,.82),heat,max(fire,open));
  if (vMat <= 1) {
    // Short dark undercoat and a comb of silver strands on each lock.
    float fibre = gnoise(vec2(vRest.x + .34*vRest.z,vRest.y) * vec2(124.,8.) + moss*1.7);
    float coat = (.74 + .21 * moss + .72*fibre);
    col *= coat;
    col += rim * (pow(edge,3.)*.206 + pow(high,13.)*.065) * coat;
    col += heat * fire * smoothstep(.34,.61, moss) * .33;
  } else if (vMat == 4 || vMat == 8) {
    col = (vMat == 8 ? rim : heat) * (1.25 + .29*sin(uTime*4.1 + vRest.y*5.) + fire * 2.35 + open * 2.);
  } else if (vMat == 5) {
    // The eclipse has an almost invisible blue-black limb.
    col *= .26;
    col += rim * (.133 * pow(edge,2.6) + .34*pow(high,137.));
    if (vRest.y > 4.) col *= .1;
  } else if (vMat == 6 || vMat == 3) {
    float sap = smoothstep(3.6,5.49,vRest.y);
    col *= 1.1 + .33*moss;
    col += heat * (.1 + .42*sap + .59*fire) * (edge*edge + .28);
    col += vec3(1.,.75,.43) * pow(high, 17.) * .81;
  } else {
    col *= .93 + .14*moss;
    col += vec3(1.,.85,.66)*pow(high,25.)*.29;
  }
  col += mix(amber,vec3(1),.51) * (struck * 1.78 + open * pow(edge,2.) * .21);
  col += uHart.w * pow(edge,3.) * amber * .27;
  col += vec3(2.5,.56,.07) * (1. - ash(vRest));
  oColor = vec4(col / max(.59,uExposure),1.);
  oDist = length(vRel);
}`;

export class HartView {
  static async load(gl) {
    const [hart, bell] = await Promise.all([
      HeroMesh.load(gl, new URL('../../assets/hart.hero', import.meta.url).href),
      HeroMesh.load(gl, new URL('../../assets/bell.hero', import.meta.url).href),
    ]);
    return new HartView(gl, hart, bell);
  }

  constructor(gl, hart, bell) {
    this.models = { hart, bell };
    this.out = new Float32Array(Math.max(hart.header.bones.length, bell.header.bones.length) * 16);
    this.coat = program(gl, 'hart', VERTEX, FRAGMENT);
    this.depth = program(gl, 'hart-shadow', VERTEX, `${ASH}
in vec3 vRest;
void main() { ash(vRest); }`);
  }

  makeReady(frame, view) {
    const c = view.crossing;
    this.hart = c?.hart?.distance < 160 ? c.hart : !c?.bell && c?.grace?.distance < 160 ? c.grace : null;
    this.bell = c?.bell?.distance < 320 ? c.bell : null;
    const a = this.figure = this.hart || this.bell;
    if (!a) return;
    this.fate = [a.phase === 'free' ? smoothstep(.12, 1.25, a.time) : 0, a.phase === 'ash' ? smoothstep(.07, 1.51, a.time) : 0];
    this.hero = this.bell ? this.models.bell : this.models.hart;
    const sun = this.bell ? poseBell(a, this.hero.header.bones, this.out)
      : poseHart(a, view.heightAt, this.hero.header.bones, this.out);
    this.hero.setBones(this.out);
    this.sun = V.add(a.pos, sun);
  }

  drawShadow(frame, view, planes, cascade) {
    if (!this.figure || cascade > 1) return;
    this.depth.use(frame, { uBones: this.hero.bones, uOffset: V.sub(this.figure.pos, view.camera.pos), uFate: this.fate });
    this.hero.draw();
  }

  draw(frame, view) {
    const a = this.figure;
    if (!a) return;
    this.coat.use(frame, {
      uBones: this.hero.bones, uOffset: V.sub(a.pos, view.camera.pos), uExposure: view.sky.exposure,
      uHart: [a.red, a.flash, a.exposed, a.hearts === 0 ? 1 : 0], uFate: this.fate,
      uAsh: a.variant ? 1 : 0,
    });
    this.hero.draw();
  }
}
