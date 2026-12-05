import { PROJECT_GLSL } from './world.js';
import { ECHO_GLSL } from './undersea.js';

// Paired zooids join on opposing diagonals. The axis below follows one smooth
// ribbon, so the roll and contraction waves remain attached across every pair.
export const SALP_VS = `${PROJECT_GLSL}
layout(location=0) in vec2 aCorner;
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform vec4 uColony, uChain;
uniform float uTime;
out vec3 vPlane, vLocal;
flat out mat3 vBasis;
flat out vec3 vRadius;
flat out float vPhase;
void main(){
  float side=(gl_InstanceID%2==0 ? -1.0 : 1.0);
  float rank=float(gl_InstanceID/2) + 0.22*side - (uChain.w-1.0)*0.5;
  float along=rank*0.55, phase=uChain.z, time=uTime*0.24;
  vec3 heading=vec3(sin(uChain.x),0.0,cos(uChain.x));
  vec3 across=vec3(heading.z,0.0,-heading.x), up=vec3(0,1,0);
  vec3 spine=heading*cos(uChain.y)+up*sin(uChain.y);
  vec3 crest=cross(spine,across);
  float a=along*0.225+phase+time*0.63, b=along*0.31-phase+time*0.47;
  vec3 center=spine*along+across*1.05*sin(a)+crest*0.59*sin(b);
  vec3 tangent=normalize(spine+across*0.236*cos(a)+crest*0.183*cos(b));
  vec3 lateral=normalize(cross(crest,tangent)), vertical=cross(tangent,lateral);
  float twist=phase+along*0.38+time*0.46+0.34*sin(b);
  vec3 span=lateral*cos(twist)+vertical*sin(twist), lift=cross(tangent,span);
  float end=abs(2.0*rank/uChain.w), taper=1.0-0.27*end*end;
  center+=span*side*0.185*taper + crest*0.36*sin(time*0.84+phase);
  vec3 axis=normalize(tangent*0.76+side*span*0.65);
  vBasis=mat3(axis,lift,cross(axis,lift));
  vPhase=rank*0.34+phase+0.21*side;
  float pump=sin(uTime*1.63-vPhase);
  float growth=0.96+0.045*sin(rank*2.83+phase+side);
  vRadius=vec3(0.413*(1.0-0.045*pump),0.173*(1.0+0.065*pump),0.196*(1.0+0.055*pump))*taper*growth*uColony.w;
  vec3 rel=uColony.xyz-uCamPos+center*uColony.w;
  // A tight camera-facing quad bounds the two apertures and clear outer tunic.
  // Intersecting the body in the fragment shader gives smooth close silhouettes
  // and a separate depth for the nucleus without sending tiny transparent triangles.
  mat3 inv=transpose(vBasis);
  vec3 sight=normalize(rel);
  vec3 right=normalize(uCamRight-sight*dot(sight,uCamRight));
  vec3 screenUp=cross(right,sight);
  vec2 extent=vec2(length((inv*right)*vRadius),length((inv*screenUp)*vRadius));
  extent*=1.02+min(1.0, vRadius.x/max(0.1,length(rel)-vRadius.x));
  vec3 offset=right*aCorner.x*extent.x+screenUp*aCorner.y*extent.y;
  vPlane=rel+offset;
  vLocal=inv*offset/vRadius;
  gl_Position=project(vPlane);
}`;

export const SALP_FS = `
${ECHO_GLSL}
uniform sampler2D uDist,uWaterImage;
uniform vec3 uCamPos,uCamRight,uCamUp,uSunDir;
uniform float uNight;
in vec3 vPlane,vLocal;
flat in mat3 vBasis;
flat in vec3 vRadius;
flat in float vPhase;
out vec4 oColor;
vec2 shell(vec3 at,vec3 ray){
  float a=dot(ray,ray), b=dot(at,ray), h=b*b-a*(dot(at,at)-1.0);
  if(h<=0.0)return vec2(1.0,-1.0);
  float root=sqrt(h);return vec2(-b-root,-b+root)/a;
}
void main(){
  vec3 direction=normalize(vPlane), ray=transpose(vBasis)*direction/vRadius;
  vec2 hit=shell(vLocal,ray);
  if(hit.x>=hit.y)discard;
  float distance=length(vPlane)+hit.x;
  vec2 uv=gl_FragCoord.xy/vec2(textureSize(uDist,0));
  if(distance>abs(texture(uDist,uv).r))discard;
  vec3 front=vLocal+ray*hit.x, back=vLocal+ray*hit.y;
  // The tunic is open at both siphons. Through either lip we see the opposite
  // membrane and the food nucleus suspended along the lower rear wall.
  float frontLip=abs(front.x+0.095*front.y-0.045*front.z);
  float backLip=abs(back.x+0.095*back.y-0.045*back.z);
  float frontTissue=1.0-smoothstep(0.83,0.89,frontLip);
  float backTissue=1.0-smoothstep(0.83,0.89,backLip);
  vec3 p=mix(back,front,frontTissue);
  vec3 n=normalize(vBasis*(p/vRadius));
  float rim=pow(1.0-min(1.0,abs(dot(n,direction))),0.72);
  float lip=1.0-smoothstep(0.012,0.067,abs(mix(backLip,frontLip,frontTissue)-0.833));
  float track=p.x*3.0+0.36*p.y+0.22*p.y*p.z+0.12*sin(4.0*p.x+2.0*p.z)+0.075*sin(vPhase);
  float gap=abs(fract(track+0.5)-0.5);
  float footprint=max(fwidth(track),0.001);
  float band=(1.0-smoothstep(0.018,0.062+min(0.12,footprint),gap)) * (1.0-smoothstep(0.22,0.55,footprint));
  band*=smoothstep(-0.94,-0.50,p.y+0.14*sin(p.x*9.0))*(0.74+0.24*cos(p.z*3.0+p.x*8.0));
  vec2 sunH=uSunDir.xz*0.72;
  vec3 sunDir=normalize(vec3(sunH.x,sqrt(max(0.18,1.0-dot(sunH,sunH))),sunH.y));
  float key=max(0.0,dot(n,sunDir));
  float depth=max(0.0,-(uCamPos.y+vPlane.y));
  float abyss=exp(-max(0.0,depth-120.0)*0.011);
  float light=(0.24+0.26*abyss+0.50*exp(-depth*0.008))*(1.0-0.48*uNight);
  vec2 offset=vec2(dot(n,uCamRight),dot(n,uCamUp))*min(0.006,0.025/max(distance,1.0));
  vec2 refracted=clamp(uv+offset,vec2(0.0),vec2(1.0));
  if (abs(texture(uDist,refracted).r)<distance) refracted=uv;
  vec3 through=texture(uWaterImage,refracted).rgb;
  float nacre=0.5+0.5*sin(4.0*p.x+p.z*2.5+vPhase*0.46);
  vec3 pearl=mix(vec3(0.31,0.55,0.60),mix(vec3(0.55,0.74,0.76),vec3(0.87,0.70,0.65),nacre*0.52),key)*light;
  float film=(0.032+0.39*rim+0.33*band+0.27*lip)*max(frontTissue,backTissue);
  float age=0.5+0.5*sin(vPhase*8.7);
  vec3 nucleus=vec3(0.47+0.04*age,-0.35,0.12), nr=vec3(0.22,0.31,0.26)*(0.84+age*0.26);
  // A tapered visceral strand connects the nucleus to the pharyngeal basket.
  vec3 mid=vec3(-0.03, -0.30, 0.07);
  vec2 strand=shell((vLocal-mid)/vec3(0.51,0.060,0.076),ray/vec3(0.51,0.060,0.076));
  float fibre=0.0;
  if(strand.x<strand.y){
    vec3 tube=vLocal+ray*strand.x-mid;
    fibre=smoothstep(-0.52,0.19,tube.x)*(0.22+0.08*cos(tube.x*22.0+vPhase));
  }
  vec2 inner=shell((vLocal-nucleus)/nr,ray/nr);
  float gut=0.0;
  vec3 amber=vec3(0);
  if(inner.x<inner.y){
    vec3 organ=(vLocal+ray*inner.x-nucleus)/nr;
    vec2 whorl=vec2(organ.x,organ.y*0.73+organ.z*0.27)+vec2(0.16,0.10);
    float coil=0.5+0.5*cos(17.0*length(whorl)+atan(whorl.y,whorl.x)+vPhase*0.4);
    float lobe=0.5+0.5*sin(4.1*organ.y+4.5*organ.z+1.8*sin(organ.x*3.5)+vPhase);
    float detail=1.0-smoothstep(0.21,0.55,footprint);
    float pigment=0.18+0.32*lobe+0.16*age+0.22*max(0.0,organ.y);
    pigment+=0.43*(coil-0.48)*detail;
    amber=mix(vec3(0.16,0.046,0.023),vec3(0.91,0.54,0.25),clamp(pigment,0.0,1.0))*light;
    gut=clamp((inner.y-inner.x)*8.0/vRadius.x,0.0,0.88);
  }
  float vis=smoothstep(0.12,0.75,distance)*(1.0-smoothstep(49.0,83.0,distance))*exp(-distance*0.007);
  float alpha=(0.28+0.72*max(film,max(fibre,gut)))*vis*max(max(frontTissue,backTissue),max(gut,fibre));
  if(alpha<0.002)discard;
  vec3 col=mix(mix(mix(through,vec3(0.51,0.42,0.28)*light,fibre),amber,gut),pearl,film);
  if(uEcho.w>=0.0){
    vec3 echoShimmer=echoLight(direction*distance,0.85);
    col+=echoShimmer*(0.38+0.88*max(film,max(gut,rim)))*vis;
    alpha=clamp(alpha+length(echoShimmer)*0.20*vis*max(frontTissue,backTissue),0.0,1.0);
  }
  oColor=vec4(col*alpha,alpha);
}`;
