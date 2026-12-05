import { PROJECT_GLSL } from './world.js';
import { COMMON } from './common.js';

export const SUSPENSION_VS = `
${COMMON}
${PROJECT_GLSL}
uniform vec3 uCamPos,uCamRight,uCamUp;
uniform float uTime,uPhase,uResident,uPixelAngle,uResponse;
uniform vec4 uMouth,uCall;
out vec2 vDisc;
out float vDistance,vOpacity,vShimmer,vCloud,vWarm;
const vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(-1,1),vec2(1,-1),vec2(1,1));
void main() {
  int id=gl_VertexID/6;
  vec4 h=hash42(ivec2(id,int(uPhase*708.)),39u);
  vCloud=float(id<9);
  float age=fract(h.x+uTime*mix(.029,.057,h.z));
  float radius=uMouth.w;
  float theta=h.y*TAU+age*(2.1+h.x)+uPhase;
  vec2 swirl=vec2(cos(theta),sin(theta))*(.17+1.50*age)*sqrt(h.w);
  vec3 rel=uMouth.xyz+radius*vec3(swirl.x+5.2*age*age,8.0*age,swirl.y-2.4*age*age)-uCamPos;
  vec3 pos=rel+uCamPos;
  float travelled=length(rel);
  float pixels=max(.0001,uPixelAngle*travelled);
  float grain=(.010+.058*h.y*h.y)*radius;
  float size=mix(max(.72*pixels,grain),(.37+.9*age)*radius,vCloud);
  vDisc=corners[gl_VertexID%6];
  rel+=(uCamRight*vDisc.x+uCamUp*vDisc.y)*size;
  vDistance=length(rel);
  float front=uCall.w-distance(uCall.xyz,pos)/105.;
  float answer=uCall.w<0.?0.:smoothstep(0.,.14,front)*(1.-smoothstep(.17,1.04,front))*uResponse;
  vShimmer=pow(.5+.5*cos(4.2*age+theta+dot(normalize(-rel),vec3(1.5,-.9,1.0))),3.);
  vWarm=clamp(h.z*.32+answer*.55,0.,1.);
  float life=smoothstep(0.,.12,age)*(1.-smoothstep(.55,1.,age));
  float fade=(1.-smoothstep(74.,113.,travelled))*smoothstep(.48,2.15,travelled);
  float coverage=min(1.,grain/max(.0001,pixels));
  vOpacity=life*fade*(.65+.35*uResident)*(1.+.8*answer)*mix((.24+.60*vShimmer)*coverage,.032,vCloud);
  gl_Position=project(rel);
}`;

export const SUSPENSION_FS = `
uniform sampler2D uDist;
in vec2 vDisc;
in float vDistance,vOpacity,vShimmer,vCloud,vWarm;
out vec4 oColor;
void main() {
  float r2=dot(vDisc,vDisc);
  if(r2>=1.) discard;
  float room=abs(texelFetch(uDist,ivec2(gl_FragCoord.xy),0).r)-vDistance;
  float alpha=vOpacity*smoothstep(0.,mix(.12,1.55,vCloud),room)*exp(-3.1*r2)*(1.-r2);
  vec3 nacre=mix(vec3(.39,.85,.92),vec3(1.,.74,.40),vWarm)*(.82+.88*vShimmer);
  oColor=vec4(nacre*alpha,alpha);
}`;
