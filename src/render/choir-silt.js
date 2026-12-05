// Silt escapes from the lips of actual moving plates. Once released it hangs
// in the water as the shell sinks back below it.
import {mesh, stageProgram} from '../gl/gl.js';
import {createRng} from '../core/rng.js';
import {ridgePressure, RIDGE_SPEED} from '../world/choir-reef-pose.js';
import {RIDGE_LENGTH} from '../world/choir-ridge.js';
import {COMMON} from '../shaders/common.js';
import {PROJECT_GLSL} from '../shaders/world.js';

const VERTEX = `
${COMMON}
${PROJECT_GLSL}
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aRelease;
uniform vec3 uCamPos,uCamRight,uCamUp,uCenter;
uniform float uAge,uOpacity;
out vec2 vDisc;
out float vAlpha,vDistance,vPhase;
void main(){
  vec4 h=hash42(ivec2(gl_InstanceID,int(aRelease.z)),342u);
  float t=clamp(uAge-aRelease.w,0.,5.5), life=t/5.5;
  vec3 rel=uCenter-uCamPos+aRelease.xyz;
  rel+=vec3(.25+1.8*h.x,1.25+1.25*h.z,1.1-1.9*h.y)*t;
  rel.y-=.19*t*t;
  float size=(1.5+1.9*h.w)*(1.+1.45*life);
  rel+=(uCamRight*aCorner.x+uCamUp*aCorner.y*.7)*size;
  vDisc=aCorner; vDistance=length(rel); vPhase=h.z*TAU;
  vAlpha=.085*uOpacity*smoothstep(0.,.2,life)*(1.-smoothstep(.28,1.,life))*
         (1.-smoothstep(280.,470.,vDistance))*smoothstep(3.,12.,vDistance);
  gl_Position=project(rel);
}`;
const FRAGMENT = `
uniform sampler2D uDist;
in vec2 vDisc;
in float vAlpha,vDistance,vPhase;
out vec4 oColor;
void main(){
  float r2=dot(vDisc,vDisc);
  if(r2>=1.) discard;
  float room=abs(texelFetch(uDist,ivec2(gl_FragCoord.xy),0).r)-vDistance;
  float grain=.71+.29*cos(vDisc.x*6.3+vPhase+1.6*sin(vDisc.y*4.3+vPhase));
  float alpha=vAlpha*grain*smoothstep(0.,2.,room)*exp(-1.85*r2)*(1.-r2);
  oColor=vec4(vec3(.24,.34,.35)*alpha,alpha);
}`;

function deposits(gl,hull) {
  const releases = [], rng = createRng(8743);
  for (const {first,count} of hull.components) {
    const lips = new Map();
    for (const i of hull.index.subarray(first,first+count)) {
      const along = hull.axial[i], up = hull.breathDelta[3*i+1];
      if (along < 125 || up < 4) continue;
      const bin = Math.floor(along/16), previous = lips.get(bin);
      if (previous === undefined || hull.breathDelta[3*previous+1]<up) lips.set(bin,i);
    }
    for (const i of lips.values()) {
      for (let n=0; n<3; n++) {
        const along = hull.axial[i], born = along/RIDGE_SPEED + rng.range(1.4,2.9);
        const lift = ridgePressure(along,born);
        for (let k=0; k<3; k++) releases.push(hull.position[3*i+k]+hull.breathDelta[3*i+k]*lift+rng.range(-1,1));
        releases.push(born);
      }
    }
  }
  const corners = new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]);
  const model = mesh(gl,[{loc:0,size:2,data:corners},{loc:1,size:4,data:new Float32Array(releases),divisor:1}]);
  return {model,count:releases.length/4};
}

export class ChoirSilt {
  constructor(gl) {
    this.gl = gl;
    this.deposits = new WeakMap();
  }
  draw(frame,view,reef,water) {
    const ridge = view?.abyssalEye?.choirRidge;
    if (!ridge) return;
    for (const section of reef.sections) {
      if (!section.shown || !section.uniforms.uPresence) continue;
      const hull = reef.ridgeContacts[section.index];
      let batch = this.deposits.get(hull);
      if (!batch) {
        this.stage ??= stageProgram(this.gl,'choir-ridge-silt',VERTEX,FRAGMENT);
        batch = deposits(this.gl,hull);
        this.deposits.set(hull,batch);
      }
      if (ridge.waveAge<2 || ridge.waveAge>RIDGE_LENGTH/RIDGE_SPEED+2.9+5.5) continue;
      this.paint ??= this.stage();
      this.paint.use(frame,{uCenter:ridge.center,uAge:ridge.waveAge,uDist:water.dist,
        uOpacity:section.uniforms.uPresence*(view.calm ? .45 : 1)});
      batch.model.draw(batch.count);
    }
  }
}
