import { COMMON } from './common.js';
import { PROJECT_GLSL } from './world.js';
import { SEA_ICE_GLSL } from './sea-ice.js';

// Put a point seen through the interface at its actual refracted bearing. The
// unknown is the tangent of the angle on the air side. Its water-side tangent
// is t / sqrt(n² + (n²-1)t²), so both ray segments meet at a common point.
const INTERFACE = `
${COMMON}
${PROJECT_GLSL}
${SEA_ICE_GLSL}
uniform vec3 uCamPos, uCamRight, uCamUp;
uniform vec4 uBurst, uFlow; // position x/z, age, energy; horizontal course, stretch, kind
uniform vec4 uClip[7];
uniform sampler2DArray uHeight;
uniform float uPixelAngle;
out vec3 vWorld, vSight;
out float vTransmission;
vec3 orient(vec3 local) {
  return vec3(-uFlow.y*local.x+uFlow.x*local.z,local.y,uFlow.x*local.x+uFlow.y*local.z);
}
void crossView(vec3 p, bool sheet) {
  vWorld=p;
  vec3 direct=p-uCamPos;
  vSight=direct;
  vTransmission=1.;
  if(uCamPos.y*p.y<-.00001) {
    float air=max(.001,max(p.y,uCamPos.y)), water=max(.001,-min(p.y,uCamPos.y));
    float span=length(direct.xz);
    float t=max(span/(air+water/1.333),(span-water/sqrt(.77689))/air);
    for(int i=0;i<3;i++) {
      float denom=sqrt(1.77689+.77689*t*t);
      t=max(0.,t-(air*t+water*t/denom-span)/(air+water*1.77689/(denom*denom*denom)));
    }
    float run=uCamPos.y>0.?air*t:water*t/sqrt(1.77689+.77689*t*t);
    vSight=vec3(direct.xz*(run/max(.0001,span)),-uCamPos.y).xzy;
    vec2 opening=uCamPos.xz+vSight.xz;
    vec4 terrain=textureLod(uHeight,vec3((opening-uClip[0].xy)*uClip[0].z,0),0.);
    float frost=1.-smoothstep(.25,.35,terrain.b);
    float blocked=max(step(0.,terrain.r),seaIce(opening,max(0.,-terrain.r),frost,run).x);
    // Grazing air rays reflect rather than transmit. Increase projection length
    // without moving the image so the near plane doesn't cut the Snell window.
    float fresnel=.02+.98*pow(1.-inversesqrt(1.+t*t),5.);
    vTransmission=(1.-blocked)*(1.-fresnel)*exp(-.038*water);
    vec3 apparent=normalize(vSight)*max(length(direct),.001);
    if(sheet) {
      // A surface-spanning triangle has continuous edges as the lens crosses
      // its foot. Farther from contact, the full refracted bearing is restored.
      float bend=smoothstep(.015,.28,abs(p.y))*smoothstep(.32,1.75,abs(uCamPos.y));
      direct=mix(direct,apparent,bend);
      vSight=direct*clamp(-uCamPos.y/direct.y,0.,1.);
    } else direct=apparent;
  }
  gl_Position=project(direct);
}
`;

const VISIBILITY = `
uniform sampler2D uSceneDist, uBehind;
uniform vec2 uUvScale;
uniform vec3 uCamPos, uSunDir, uMoonDir;
uniform float uNight;
in vec3 vWorld, vSight;
in float vTransmission;
out vec4 oColor;
bool blocked() {
  float scene=abs(texelFetch(uSceneDist,ivec2(gl_FragCoord.xy),0).r);
  return length(vSight)>scene+max(.018,fwidth(length(vSight))*.85);
}
vec2 screenUv() { return gl_FragCoord.xy/vec2(textureSize(uSceneDist,0)); }
`;

export const SHEET_VS = `
${INTERFACE}
layout(location=0) in vec3 aPos0;
layout(location=1) in vec3 aNormal0;
layout(location=2) in vec3 aPos1;
layout(location=3) in vec3 aNormal1;
layout(location=4) in vec4 aPaint;
uniform float uMix;
out vec3 vNormal, vSheet;
out vec4 vPaint;
void main() {
  vec3 scale=vec3(.74+.42*uBurst.w,.63+.60*uBurst.w,.72+.40*uFlow.z+.25*uBurst.w);
  vec3 p=mix(aPos0,aPos1,uMix)*scale;
  vSheet=p;
  vNormal=orient(normalize(mix(aNormal0,aNormal1,uMix)/scale));
  vPaint=aPaint;
  crossView(orient(p)+vec3(uBurst.x,0.,uBurst.y),true);
}`;

export const SHEET_FS = `
${VISIBILITY}
in vec3 vNormal,vSheet;
in vec4 vPaint;
uniform float uEnvelope;
uniform vec4 uBurst;
uniform vec3 uCamRight,uCamUp;
void main() {
  if(blocked() || vTransmission<.005) discard;
  vec3 contact=uCamPos-vec3(uBurst.x,.60,uBurst.y);
  // Inside the collapsing curtain a few centimetres of clear water have
  // almost no visible body. Keep the bubbles and surface from filling the
  // lens with the enormous projection of a single near contact triangle.
  float clear=smoothstep(.70,2.15,length((uCamPos-vWorld)))*
              smoothstep(.53,1.52,length(contact/vec3(2.3,1.65,2.3)));
  if(clear<.003) discard;
  vec3 eye=normalize(uCamPos-vWorld);
  vec3 n=normalize(vNormal);
  if(dot(n,eye)<0.) n=-n;
  float edge=1.-max(0.,dot(n,eye)), roll=smoothstep(.62,1.,vPaint.w);
  float fresnel=.028+.77*pow(edge,3.);
  vec2 uv=screenUv();
  vec2 fold=vec2(vSheet.x*.51+vSheet.z*.37,vSheet.x*.47-vSheet.z*.59);
  float striation=sin(23.*fold.x+4.*sin(fold.y*4.2)+vPaint.x*2.5);
  float thread=smoothstep(.63,.98,striation)*(.45+.55*vPaint.y);
  vec2 imageSize=vec2(textureSize(uBehind,0));
  vec2 screenNormal=vec2(dot(n,uCamRight)*imageSize.y/imageSize.x,dot(n,uCamUp));
  vec2 offset=screenNormal*(.004+.009*vPaint.z+.004*thread)*vTransmission*clear*uUvScale;
  vec2 maxUv=max(uUvScale-0.5/imageSize,vec2(.001));
  vec3 through=texture(uBehind,clamp(uv+offset,vec2(.001),maxUv)).rgb;
  vec3 reflected=reflect(-eye,n);
  float sky=smoothstep(-.23,.23,reflected.y);
  vec3 lower=mix(vec3(.023,.121,.154),vec3(.006,.018,.034),uNight);
  vec3 upper=mix(vec3(1.07,1.37,1.55),vec3(.073,.17,.25),uNight);
  vec3 ambient=mix(lower,upper,sky);
  vec3 key=normalize(mix(uSunDir,uMoonDir,uNight));
  float spec=pow(max(0.,dot(n,normalize(key+eye))),31.);
  // Aeration first whitens the rolled lip and fine vertical ligaments, while
  // the open areas still bend the colour of the water and land behind them.
  float crest=roll*(.48+.52*vPaint.y);
  float film=clamp(.19+.21*vPaint.z+.16*thread+.55*fresnel,0.,.92);
  vec3 light=mix(through*vec3(.74,.90,.95),ambient,film);
  float frost=crest*.49+(.15+.36*fresnel)*vPaint.x*vPaint.x*(.4+.6*thread);
  vec3 silvery=mix(vec3(1.80,2.13,2.20),vec3(.14,.27,.36),uNight);
  light=mix(light,silvery,clamp(frost,0.,.8));
  light+=mix(vec3(2.5,2.28,1.85),vec3(.30,.49,.66),uNight)*spec;
  float alpha=(.65+.18*fresnel+.13*crest)*uEnvelope*vTransmission*clear;
  oColor=vec4(light*alpha,alpha);
}`;

const BUBBLE_FLOW = `
// Air folds into two turbulent shoulders along the path, then rises with its
// own buoyancy. A breach leaves air in the column the animal has just vacated.
vec3 cavity(float depth, float angle, float spread, float drift) {
  float age=uBurst.z, energy=uBurst.w, entry=step(0.,uFlow.w);
  float opened=entry>.5?smoothstep(0.,.10+.42*depth,age):1.;
  float depthM=(1.7+5.2*energy)*depth*opened;
  float push=1.-exp(-age*2.2);
  float rad=(.43+1.6*(1.-depth)+energy*.44)*(mix(.48,1.,push)+.11*age);
  rad*=spread*(1.+.15*sin(angle*3.+depth*5.+age*.75)+.13*sin(angle*5.-depth*7.));
  float rise=age*(.21+drift*.50)+age*age*.052;
  float along=mix(-1.,1.,entry)*depth*(1.8+4.4*uFlow.z)*opened;
  vec3 p=vec3(rad*cos(angle),-.14-depthM+rise,along+rad*.78*sin(angle));
  p.x+=sin(depth*9.+age*.83)*.39*depth+.18*age;
  p.z+=.25*age+.29*sin(depth*6.-age+angle*.5)*depth;
  return orient(p)+vec3(uBurst.x,0.,uBurst.y);
}
`;
export const VEIL_VS = `
${INTERFACE}
${BUBBLE_FLOW}
out vec2 vLocal;
out float vFade;
const ivec2 corners[6]=ivec2[6](ivec2(0),ivec2(1,0),ivec2(0,1),ivec2(0,1),ivec2(1,0),ivec2(1));
void main() {
  int cell=gl_VertexID/6;
  vec2 uv=vec2(ivec2(cell%32,cell/32)+corners[gl_VertexID%6])/vec2(32,16);
  vec3 p=cavity(uv.y,uv.x*TAU,1.,.44);
  vLocal=uv; crossView(p,false);
  vFade=smoothstep(0.,.105,uBurst.z)*(1.-smoothstep(.48,2.25,uBurst.z));
}`;
export const VEIL_FS = `
${COMMON}
${VISIBILITY}
in vec2 vLocal;
in float vFade;
void main() {
  if(vWorld.y>-.015 || blocked() || vTransmission<.005) discard;
  float angle=TAU*vLocal.x;
  vec2 q=vec2(cos(angle),sin(angle))*2.8+vec2(vLocal.y*.9,vLocal.y*3.3);
  float broad=gnoise(q+vLocal.y*5.);
  float swirl=gnoise(q*4.+broad*2.3+vLocal.y*6.);
  float foam=smoothstep(.10,.60,broad+.46*swirl);
  float web=pow(max(0.,1.-abs(swirl)*2.8),3.);
  float alpha=.27*vFade*foam*(.21+.79*web)*(1.-smoothstep(.62,1.,vLocal.y));
  alpha*=vTransmission*smoothstep(.47,1.55,length(vSight));
  vec3 pearl=mix(vec3(.63,.90,.92),vec3(.07,.16,.21),uNight);
  oColor=vec4(pearl*alpha,alpha);
}`;

export const DROP_VS = `
${INTERFACE}
${BUBBLE_FLOW}
out float vStrength,vAir,vSeed;
void main() {
  int id=gl_VertexID;
  ivec2 key=ivec2(id,int(fract(uBurst.x*.373+uBurst.y*.721)*3661.));
  vec4 a=hash42(key,991u), b=hash42(key,382u);
  float angle=a.x*TAU,age=uBurst.z,energy=uBurst.w;
  vec3 p; float diameter,alive;
  if(id<100) {
    // Detached spray rounds the torn shoulders on short ballistic arcs.
    float t=max(0.,age-.06-.15*b.z);
    vec2 radial=vec2(cos(angle),sin(angle));
    float radius=.47+a.y*.95+t*(1.3+a.z*3.8)*(.55+.76*energy);
    float height=t*((2.2+4.6*b.x)*(.68+.49*energy)-4.905*t);
    p=orient(vec3(radial.x*radius,height,radial.y*radius*(1.+.32*uFlow.z)+t*(.4+uFlow.z*2.5)))
      +vec3(uBurst.x,0.,uBurst.y);
    diameter=.026+.074*pow(b.w,2.);
    alive=smoothstep(0.,.09,t)*smoothstep(.015,.31,height);
    vAir=1.;
  } else {
    float depth=.025+.97*pow(a.y,1.22);
    p=cavity(depth,angle,.32+.81*b.x,b.z);
    p.xz+=(b.yw-.5)*(.24+.15*age);
    float bubbleT=age-(uFlow.w>0.?.12*depth:0.);
    diameter=.017+.135*pow(b.w,3.)+.021*energy;
    alive=smoothstep(0.,.12,bubbleT)*smoothstep(.015,.18,-p.y)
         *(1.-smoothstep(2.8+b.x,5.8+b.x,bubbleT));
    vAir=0.;
  }
  crossView(p,false); vSeed=a.z;
  float pixels=diameter/max(.0001,gl_Position.w*uPixelAngle);
  gl_PointSize=clamp(pixels,1.,35.);
  vStrength=alive*smoothstep(.14,1.45,pixels)*smoothstep(.35,.92,length(p-uCamPos));
  if(vStrength<=.001) gl_Position=vec4(3.,3.,3.,1.);
}`;
export const DROP_FS = `
${VISIBILITY}
in float vStrength,vAir,vSeed;
void main() {
  if(blocked() || vTransmission<.005) discard;
  vec2 q=gl_PointCoord*2.-1.;
  float r=dot(q,q);
  if(r>=1.) discard;
  float rim=smoothstep(.30,.78,r)*(1.-smoothstep(.76,1.,r));
  float spec=exp(-dot(q-vec2(-.30,-.43),q-vec2(-.30,-.43))*18.);
  float black=exp(-dot(q-vec2(.17,.28),q-vec2(.17,.28))*3.);
  vec3 foam=mix(vec3(.66,1.05,1.13),vec3(1.18,1.26,1.29),vAir);
  foam=mix(foam,foam*vec3(.10,.15,.23),uNight);
  vec3 col=foam*(.57+1.1*spec);
  col=mix(col,vec3(.025,.105,.14)*(1.-.73*uNight),black*.61*(1.-vAir*.45));
  float alpha=vStrength*vTransmission*(.3+.64*max(rim,spec))*(1.-smoothstep(.73,1.,r))*(.64+.32*vSeed);
  oColor=vec4(col*alpha,alpha);
}`;
