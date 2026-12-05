import {COMMON} from './common.js';
import {PROJECT_GLSL} from './world.js';

export const LANE_STATIONS=28;
export const GILL_CURRENT_VS=`
${COMMON}
${PROJECT_GLSL}
uniform vec3 uLane[${LANE_STATIONS}],uCamPos,uCamRight,uCamUp,uReefCenter;
uniform vec4 uGillState;
uniform float uTravel,uLaneLength,uMotion;
out vec2 vUv;
out float vDepth,vAlpha;
out vec3 vPigment;
void main(){
  int id=gl_VertexID/6,corner=gl_VertexID%6;
  vec4 h=hash42(ivec2(id,421),829u),g=hash42(ivec2(id,813),163u);
  float s=fract(h.x+uTravel*(.76+.37*h.z)/uLaneLength),i=s*${(LANE_STATIONS-1).toFixed(1)};
  int k=min(${LANE_STATIONS-2},int(i));
  vec3 a=uLane[k],b=uLane[k+1],axis=normalize(b-a);
  vec3 side=normalize(cross(vec3(0,1,0),axis)),up=cross(axis,side);
  float clock=uGillState.x;
  float radius=pow(h.y,.6)*(4.3+.83*sin(s*9.1));
  float turn=TAU*g.x+.13*sin(.48*clock+TAU*h.w)+1.8*s;
  vec3 p=mix(a,b,fract(i))+radius*(side*cos(turn)+up*.77*sin(turn));
  vec3 ray=(uReefCenter-uCamPos)+p;
  vDepth=length(ray);
  vec2 along=vec2(dot(axis,uCamRight),dot(axis,uCamUp));
  float spread=length(along);
  along=spread>.0001?along/spread:vec2(0,1);
  vec2 across=vec2(along.y,-along.x);
  vUv=vec2(corner==0 || corner==3 || corner==5?-1.:1.,corner<2 || corner==3?-1.:1.);
  float grit=.016+.039*g.w*g.w;
  float streak=grit+.010*abs(uGillState.y)*spread*uMotion*(.58+.70*h.w);
  vec2 offset=across*vUv.x*grit+along*vUv.y*streak;
  ray+=uCamRight*offset.x+uCamUp*offset.y;
  float edge=smoothstep(0.,.035,s)*(1.-smoothstep(.965,1.,s));
  vAlpha=(.30+.46*h.w)*edge*smoothstep(2.1,8.2,vDepth)*(1.-smoothstep(65.,119.,vDepth));
  vPigment=mix(vec3(.45,.61,.63),vec3(.89,.60,.34),clamp(.17+.57*uGillState.z+.33*g.z,0.,1.));
  gl_Position=project(ray);
}`;
export const GILL_CURRENT_FS=`
uniform sampler2D uDist;
in vec2 vUv;
in float vAlpha,vDepth;
in vec3 vPigment;
out vec4 oColor;
void main(){
  float disc=dot(vUv,vUv);if(disc>=1.)discard;
  float clearance=abs(texelFetch(uDist,ivec2(gl_FragCoord.xy),0).r)-vDepth;
  float alpha=vAlpha*smoothstep(0.,.75,clearance)*(1.-disc)*(1.-.50*disc);
  oColor=vec4(vPigment*alpha,alpha);
}`;
