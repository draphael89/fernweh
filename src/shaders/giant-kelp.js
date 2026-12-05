import { COMMON } from './common.js';
import { PROJECT_GLSL } from './world.js';
import { LIGHT } from './undersea.js';

export const GIANT_KELP_VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uTime;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aBlade; // organ, length, cross-section
layout(location=3) in vec4 aRoot;  // world anchor, vertical scale
layout(location=4) in vec4 aForm;  // horizontal scale, bearing, phase, pigment
out vec3 vWorld, vNormal, vBlade;
out float vPigment;
void main() {
  mat2 heading=mat2(cos(aForm.y),-sin(aForm.y),sin(aForm.y),cos(aForm.y));
  vec2 p=aRoot.xz+heading*(aPos.xz*aForm.x);
  float y=aPos.y*aRoot.w, crown=clamp(aPos.y/21.0,0.0,1.0);
  float tide=sin(aRoot.x*0.037+aRoot.z*0.032+uTime*0.63-crown*2.6);
  float drift=sin(aForm.z+uTime*0.37-crown*3.8);
  vec2 surge=vec2(tide*0.91+drift*0.39,tide*0.41-drift*0.46)*crown*crown;
  float tip=aBlade.x>2.5 ? aBlade.y*aBlade.y : 0.0;
  float ripple=sin(dot(p,vec2(0.75,0.38))+uTime*1.22+aForm.z-aBlade.y*3.3);
  p+=surge+vec2(0.24,-0.13)*ripple*tip;
  vWorld=vec3(p.x,min(-0.32,aRoot.y+y+tip*ripple*0.23),p.y);
  vec2 n=heading*aNormal.xz;
  vNormal=normalize(vec3(n.x,aNormal.y*aForm.x/aRoot.w+tip*ripple*0.14,n.y));
  vBlade=aBlade;
  vPigment=aForm.w;
  gl_Position=project(vWorld-uCamPos);
}`;

export const GIANT_KELP_FS = `
${COMMON}
${LIGHT}
in vec3 vWorld, vNormal, vBlade;
in float vPigment;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
void main() {
  vec3 n=normalize(vNormal), eye=normalize(uCamPos-vWorld);
  if(dot(n,eye)<0.0) n=-n;
  vec3 sun=normalize(vec3(-0.61,0.86,-0.35));
  vec3 pigment=mix(vec3(0.105,0.080,0.023),vec3(0.214,0.157,0.035),vPigment);
  float amber=0.0;
  if(vBlade.x>2.5) {
    float across=abs(vBlade.z*2.0-1.0);
    float furrow=sin(19.0*vBlade.y+6.0*across+2.5*sin(vBlade.y*7.0));
    float rib=(1.0-smoothstep(0.03,0.16,across))*(1.0-vBlade.y*0.65);
    float edge=smoothstep(0.70,0.99,across);
    amber=0.22+0.48*edge+0.25*rib+0.09*furrow+0.12*vPigment;
    pigment=mix(vec3(0.107,0.130,0.023),vec3(0.57,0.312,0.044),clamp(amber,0.,1.));
  } else if(vBlade.x>1.5) {
    pigment=mix(vec3(0.29,0.173,0.044),vec3(0.55,0.35,0.080),vBlade.y);
  } else if(vBlade.x<0.5) {
    pigment=vec3(0.13,0.080,0.028);
  }
  vec3 light=waterLight(pigment,n,vWorld,0.0);
  float day=exp(min(0.0,vWorld.y)*0.029)*(1.0-uNight*0.93);
  float through=max(0.0,-dot(n,sun))*(0.56+0.44*max(0.0,dot(eye,-sun)));
  light+=vec3(0.82,0.53,0.09)*amber*through*day;
  vec3 halfWay=normalize(sun+eye);
  float spec=pow(max(0.0,dot(n,halfWay)),vBlade.x>1.5 && vBlade.x<2.5 ? 34.0 : 13.0);
  light+=vec3(0.34,0.27,0.15)*day*spec;
  oColor=vec4(light,0.16+0.15*amber);
  oDist=length(vWorld-uCamPos);
}`;
