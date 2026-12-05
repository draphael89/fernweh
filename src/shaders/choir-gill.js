import { PROJECT_GLSL } from './world.js';
import { COMMON } from './common.js';
import { REEF_BREATH_GLSL } from '../world/choir-reef-pose.js';
import { GILL_POSE_GLSL } from '../world/choir-gill-pose.js';

export const GILL_VS = `
${PROJECT_GLSL}
${REEF_BREATH_GLSL}
${GILL_POSE_GLSL}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aPaint;
layout(location=3) in vec2 aMotion;
layout(location=4) in vec3 aDelta;
layout(location=5) in vec3 aInhaleNormal;
layout(location=6) in float aAxial;
uniform vec3 uCamPos,uReefCenter;
uniform vec2 uBreath;
uniform float uWaveAge;
uniform vec4 uGillState; // seconds, signed current, reverse envelope, pose available
out vec3 vLocal,vPos,vRay,vNormal;
out vec4 vPaint;
void main(){
  float pressure=ridgeBreath(aAxial,uWaveAge,reefBreath(aPos.xz,uBreath));
  float opened=gillOpening(pressure,aMotion,uGillState.z);
  vPos=aPos+aDelta*opened;
  if(uGillState.w>.5) vPos+=gillFlutter(aPos,aMotion,uGillState.xyz);
  vLocal=aPos;
  vRay=(uReefCenter-uCamPos)+vPos;
  vNormal=mix(aNormal,aInhaleNormal,opened);
  vPaint=aPaint;
  gl_Position=project(vRay);
}`;

export const LAMP_COUNT = 10;
export const GILL_FS = `
${COMMON}
uniform vec3 uLamps[${2*LAMP_COUNT}];
uniform vec4 uGillState;
uniform int uLampCount;
uniform float uPresence,uMotion,uTravel;
in vec3 vLocal,vPos,vRay,vNormal;
in vec4 vPaint;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
void main(){
  if(uPresence<1.) {
    ivec2 p=ivec2(gl_FragCoord.xy),q=p/2;
    int i=(((p.x^p.y)&1)<<1)|(p.y&1),j=(((q.x^q.y)&1)<<1)|(q.y&1);
    if(uPresence<=(float(4*i+j)+.5)/16.) discard;
  }
  float range=length(vRay);
  vec3 eye=-vRay/max(range,.001);
  vec3 n=normalize(vNormal), face=cross(dFdx(vRay),dFdy(vRay));
  if(dot(face,n)<0.)face=-face;
  if(dot(face,face)>.000001)n=normalize(n+.22*normalize(face));
  float tissue=floor(vPaint.a+.0001),finish=fract(vPaint.a);
  vec2 uv=vec2(.64*vLocal.x+.43*vLocal.z,.81*vLocal.y-.33*vLocal.x);
  float stain=gnoise(uv*.33),grain=fbm(uv*1.62,3);
  float shell=.5+.5*sin(.76*vLocal.y+.38*vLocal.z+2.8*stain+.66*grain);
  float lip=smoothstep(.80,.99,shell)*smoothstep(-.3,.31,stain+.42*grain);
  float up=clamp(.53+.47*dot(n,normalize(vec3(-.52,.75,-.47))),0.,1.);
  float skim=1.-clamp(abs(dot(n,eye)),0.,1.);
  float gloss=pow(clamp(.5+.5*dot(reflect(-eye,n),normalize(vec3(-.72,.46,.33))),0.,1.),11.);
  // The irradiating thread follows its true deformed path. A short, sided
  // falloff confines the coloured light to the actual receiving shell.
  vec3 toThread=vec3(0);
  float d2=1.e7;
  for(int i=1;i<${2*LAMP_COUNT};i++){
    if(i>=uLampCount)break;
    if(i==${LAMP_COUNT})continue;
    vec3 a=uLamps[i-1]-vPos,v=uLamps[i]-uLamps[i-1];
    vec3 q=a+v*clamp(-dot(a,v)/max(dot(v,v),.001),0.,1.);
    float h=dot(q,q);
    if(h<d2){d2=h;toThread=q;}
  }
  float d=sqrt(max(d2,.0001));
  float incidence=max(0.,dot(n,toThread/d));
  if(tissue>1.5 && tissue<2.5)incidence=max(incidence,.27*exp(-.048*d2));
  float lamp=(1.-smoothstep(10.,19.,d))*incidence/(1.+.046*d2);
  float warm=clamp(.31+.45*uGillState.z+.16*stain,0.,1.);
  vec3 source=mix(vec3(.37,1.28,1.01),vec3(1.78,.72,.27),warm);
  vec3 color=vPaint.rgb*(vec3(.085,.12,.16)+up*vec3(.22,.30,.38))*(.83+.16*grain+.14*shell);
  color+=(.24+1.41*vPaint.rgb+.84*lamp)*source*lamp;
  float emission=.35*lamp;
  if(tissue<.5){
    color+=vec3(.10,.23,.23)*gloss*(.18+.26*finish)+vec3(.19,.21,.14)*lip*.13;
  }else if(tissue<1.5){
    float worn=clamp(.45+.79*grain+.32*stain,0.,1.);
    color+=mix(vec3(.083,.24,.22),vec3(.69,.37,.17),warm)*(.13+.43*gloss+.31*skim*skim)*(.42+.58*worn);
  }else if(tissue<2.5){
    // Circulation beneath the pleats shows through their thin amber edges.
    float course=.65*vLocal.z-.37*vLocal.x+.42*vLocal.y;
    float filaments=cos(4.85*course+5.8*stain+1.4*gnoise(uv*.94));
    float strands=smoothstep(.56,.96,filaments);
    float lobes=.5+.5*cos(.74*course+1.5*stain);
    float pleat=.5+.5*sin(.81*vLocal.y+.66*vLocal.z+2.6*stain);
    vec3 oxblood=mix(vec3(.23,.051,.053),vec3(.77,.27,.095),pleat*.58+.32*skim);
    float striae=strands*smoothstep(-.32,.24,grain+.2*lobes);
    color*=.84+.16*lobes;
    color+=oxblood*(.29+.55*up+.78*lamp)*(.52+.37*grain+.17*lip+.38*striae);
    color+=vec3(.16,.061,.044)*striae*(.42+.58*up);
    color+=vec3(.086,.092,.071)*pow(skim,3.)*(.4+.6*lobes);
    color+=vec3(.087,.26,.29)*gloss;
    emission+=.08*skim;
  }else{
    float pulse=(.5+.5*cos(.39*vLocal.z+.17*vLocal.x-.37*uTravel+1.2*stain));
    float fleck=clamp(.59+.37*grain+.21*stain+.20*shell,0.,1.);
    vec3 nacre=mix(vec3(.60,2.25,1.70),vec3(2.47,1.06,.34),
                   clamp(.31+.61*uGillState.z+.14*stain,0.,1.));
    // A clear skin surrounds strands of luminous tissue. The centre reads
    // through its thickness, with quieter rims, growth rings and nodules.
    float luminousCore=pow(1.-skim,.58);
    float winding=.41*vLocal.z+.28*vLocal.x+.87*vLocal.y;
    float nodes=.5+.5*sin(2.4*winding+.86*stain);
    float fibril=.5+.5*sin(10.1*winding+5.*grain+2.*n.y);
    float organ=(.27+.93*luminousCore)*(.52+.63*nodes+.22*fleck+.18*fibril);
    color+=nacre*organ*(.88+.12*uMotion*pulse)+vec3(.12,.21,.22)*gloss;
    emission=.83+.17*fleck;
  }
  oColor=vec4(color,1.+emission);
  oDist=range;
}`;
