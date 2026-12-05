import { COMMON } from './common.js';
import { PROJECT_GLSL } from './world.js';
import { BED } from './undersea.js';
import { CURRENT_KNOTS } from '../world/vent-current.js';

const PATH = `
uniform vec3 uCurrent[${CURRENT_KNOTS}];
vec3 currentAt(float t) {
  float segment=clamp(t,0.0,1.0)*float(${CURRENT_KNOTS - 1});
  int i=min(int(segment),${CURRENT_KNOTS - 2});
  return mix(uCurrent[i],uCurrent[i+1],segment-float(i));
}
`;

// Lanternfish face upstream into the feeding current. Four staggered groups
// thread the same branch, from the dispersed mineral cloud back to the vents.
export const FEEDING_VS = `
${BED}
${PATH}
uniform float uTime;
uniform int uFirstFish;
uniform vec3 uSwimmer;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aPaint;
layout(location=4) in vec3 aNormal;
out vec3 vWorld, vNormal, vLocal;
out vec4 vPaint;
void main() {
  int id=uFirstFish+gl_InstanceID;
  int row=id/14, member=id%14;
  vec4 h=hash42(ivec2(row,member),542u);
  float t=fract(1.0 + float(row)*0.25 + h.x*0.082 - uTime*0.014);
  vec3 down=normalize(currentAt(t+0.01)-currentAt(t-0.01));
  vec3 side=normalize(cross(vec3(0,1,0),down));
  float phase=h.y*TAU;
  vec3 centre=currentAt(t) + side*((h.z-0.5)*8.0+1.2*sin(8.0*t+float(row)));
  centre.y+=1.3 + (h.w-0.5)*4.5 + 0.6*sin(uTime*0.8+phase);
  vec3 delta=centre-uSwimmer;
  float avoid=1.0-smoothstep(2.0,10.0,length(delta));
  vec3 away=normalize(delta+vec3(0.02));
  centre+=away*3.8*avoid;
  centre.y=max(centre.y,bed(centre.xz)+1.5);
  vec3 forward=normalize(-down+side*(0.14*cos(t*18.0+phase))+away*avoid);
  vec3 right=normalize(cross(vec3(0,1,0),forward));
  mat3 axes=mat3(right,cross(forward,right),forward);
  vec3 p=aPos;
  float tail=clamp((-p.z+0.20)/1.05,0.0,1.0);
  float beat=uTime*7.4+p.z*3.7+phase;
  p.x+=0.23*tail*tail*sin(beat);
  float fade=smoothstep(0.0,0.055,t)*(1.0-smoothstep(0.93,1.0,t));
  vWorld=centre+axes*p*(0.86+0.34*h.w)*fade;
  vNormal=axes*vec3(aNormal.xy,aNormal.z-aNormal.x*0.65*tail*tail*cos(beat));
  vPaint=aPaint;
  vLocal=aPos;
  gl_Position=project(vWorld-uCamPos);
}
`;

// Dilute sulphide billows spread with the current. Tiny colonies in the shear
// brighten locally, leaving breaks where only the swimming lanternfish are seen.
export const MINERAL_VS = `
${COMMON}
${PROJECT_GLSL}
${PATH}
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform float uTime;
out vec2 vPool;
out vec3 vBillow;
out float vDepth;
const vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(-1,1),vec2(1,-1),vec2(1,1));
void main() {
  int id=gl_VertexID/6;
  vec4 h=hash42(ivec2(id,64),856u);
  float t=fract((float(id)+h.y*0.65)/64.0+uTime*0.009);
  vec3 p=currentAt(t);
  vec3 tangent=normalize(currentAt(t+0.012)-currentAt(t-0.012));
  vec3 side=normalize(cross(vec3(0,1,0),tangent));
  float angle=t*19.0+h.z*2.3+sin(t*13.0)*0.6;
  p+=side*((1.1+2.6*t)*sin(angle) + (h.x-0.5)*(1.0+3.0*t));
  p.y+=(1.0+1.5*t)*cos(angle)+h.w*1.7;
  float radius=(1.9+3.3*t)*(0.70+0.52*h.z);
  vPool=corners[gl_VertexID%6];
  vec3 rel=p-uCamPos+(uCamRight*vPool.x+uCamUp*vPool.y)*radius;
  vDepth=length(rel);
  vBillow=vec3(t,h.z,angle);
  gl_Position=project(rel);
}
`;

export const MINERAL_FS = `
${COMMON}
uniform sampler2D uDist;
in vec2 vPool;
in vec3 vBillow;
in float vDepth;
out vec4 oColor;
void main() {
  if(vDepth>abs(texelFetch(uDist,ivec2(gl_FragCoord.xy),0).r))discard;
  float t=vBillow.x, seed=vBillow.y;
  float curl=sin(vPool.y*6.2+sin(vPool.x*3.9+vBillow.z))+
             0.5*sin(vPool.x*8.0-vPool.y*5.0+seed*21.0);
  vec2 grain=vPool*vec2(2.4,3.8)+vec2(seed*30.0,vBillow.z);
  float filament=gnoise(grain+0.36*curl);
  float cloud=1.0-smoothstep(0.10,1.0,length(vPool)+0.13*curl+0.15*filament);
  float density=cloud*(0.075+0.10*seed)*(0.56+0.44*pow(cos(t*11.0),2.0));
  density*=(0.48+0.72*smoothstep(-0.32,0.42,filament))*smoothstep(4.0,29.0,vDepth);
  density*=smoothstep(0.0,0.046,t)*(1.0-smoothstep(0.76,1.0,t))*exp(-vDepth*0.008);
  // Copper in the source light changes to a cool opal against the canyon walls.
  vec3 pigment=mix(vec3(0.53,0.31,0.14),vec3(0.125,0.36,0.35),smoothstep(0.03,0.49,t));
  oColor=vec4(pigment*density,density);
}
`;
