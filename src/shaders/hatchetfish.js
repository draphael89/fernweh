import { PROJECT_GLSL } from './world.js';
import { COMMON } from './common.js';
import { LIGHT } from './undersea.js';

export const HATCHETFISH_VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uTime;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aPaint;
layout(location=3) in vec4 aCentre;
layout(location=4) in vec4 aHeading;
out vec3 vNormal,vWorld,vLocal;
out vec4 vPaint;
void main(){
  float yaw=aHeading.x, pitch=aHeading.y, roll=aHeading.z;
  vec3 front=vec3(sin(yaw)*cos(pitch),sin(pitch),cos(yaw)*cos(pitch));
  vec3 side=vec3(cos(yaw),0,-sin(yaw)), up=cross(front,side);
  mat3 axes=mat3(side*cos(roll)+up*sin(roll),up*cos(roll)-side*sin(roll),front);
  float tail=1.0-smoothstep(-.24,-.045,aPosition.z);
  float beat=uTime*8.2+aHeading.w*2.0+aPosition.z*16.0;
  vec3 p=aPosition;
  p.x+=.032*tail*tail*sin(beat);
  vNormal=axes*normalize(aNormal+vec3(0,0,-aNormal.x*tail*tail*.35*cos(beat)));
  vWorld=aCentre.xyz+axes*p*aCentre.w;
  vPaint=aPaint;
  vLocal=aPosition;
  gl_Position=project(vWorld-uCamPos);
}`;

export const HATCHETFISH_FS = `
${COMMON}
${LIGHT}
in vec3 vNormal,vWorld,vLocal;
in vec4 vPaint;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
void main(){
  vec3 view=normalize(uCamPos-vWorld), n=normalize(vNormal);
  if(dot(n,view)<0.)n=-n;
  float tissue=floor(vPaint.a+.0001),finish=fract(vPaint.a),emission=0.;
  vec3 reflected=reflect(-view,n);
  float day=exp(min(0.,vWorld.y)*.014)*(1.-uNight*.92);
  float radiance=.12+.88*day;
  vec3 sun=normalize(vec3(-.61,.86,-.35));
  float face=max(0.,dot(n,normalize(sun+view)));
  vec3 color=waterLight(vPaint.rgb,n,vWorld,0.);
  if(tissue<.5){
    // Mirror plates reflect a broad Snell window and a narrow glint on the roll.
    // Thin overlapping guanine lamellae fan toward the ridge of the breast.
    // Filter their width in screen space as individual plates become subpixel.
    float row=vLocal.z*42.+vLocal.y*7.5+1.5*sin(vLocal.y*9.2);
    float close=1.-smoothstep(.14,.62,fwidth(row));
    float plate=cos(row*TAU+.48*sin(vLocal.y*81.));
    float flank=(1.-smoothstep(.035,.14,vLocal.z))*smoothstep(-.17,-.09,vLocal.z)*close;
    float groove=(.5+.5*plate)*flank;
    float window=smoothstep(-.38,.75,reflected.y+.19*plate*flank);
    float edge=pow(1.-abs(dot(n,view)),2.5);
    float blue=.5+.5*sin(3.4*reflected.y+2.3*reflected.x+vLocal.z*11.);
    vec3 silver=mix(vec3(.67,.86,1.),vec3(1.,.89,.67),.44*blue*day);
    float pigment=dot(vPaint.rgb,vec3(.25,.55,.20));
    float backing=smoothstep(.045,.37,pigment);
    float nearField=1.-smoothstep(4.,20.,length(vWorld-uCamPos));
    float reflectedBand=exp(-8.*pow(reflected.y-.29-.07*plate*flank,2.));
    float reflection=mix(.28+1.42*window,.055+.67*reflectedBand+.34*window,nearField);
    color*=mix(1.,.49+.37*backing,nearField)*(1.-.055*groove);
    silver=mix(silver,vec3(.57,.77,.84),.12*groove);
    color+=silver*finish*radiance*(reflection+.68*pow(face,23.)+.20*edge)
      *mix(1.,.15+.85*backing,nearField)*(1.-.095*groove);
  } else if(tissue<1.5) {
    color+=radiance*(.10*pow(1.-dot(n,view),3.)+.94*pow(face,70.))*vec3(.76,.91,1.);
  } else if(tissue<2.5) {
    // At distance the membrane occupies a fraction of a pixel.
    color*=.64+.41*finish;
    color+=radiance*(.07+.36*pow(face,22.))*vec3(.53,.72,.72);
  } else if(tissue<3.5) {
    emission=finish*(.31+.48*(1.-day));
    color+=emission*vec3(.32,.79,.88);
  } else {
    color+=radiance*finish*pow(face,18.)*vec3(.65,.77,.80);
  }
  oColor=vec4(color,1.+emission);
  oDist=length(vWorld-uCamPos);
}`;


export const HATCHETFISH_FINS = `
${COMMON}
${LIGHT}
uniform sampler2D uWaterDist;
in vec3 vNormal,vWorld,vLocal;
in vec4 vPaint;
out vec4 oColor;
void main(){
  vec3 eye=uCamPos-vWorld;
  float depth=length(eye);
  if(depth>abs(texelFetch(uWaterDist,ivec2(gl_FragCoord.xy),0).r)+.002)discard;
  eye/=max(.001,depth);
  vec3 n=normalize(vNormal);
  if(dot(n,eye)<0.)n=-n;
  vec3 sun=normalize(vec3(-.61,.86,-.35));
  float day=exp(min(0.,vWorld.y)*.02)*(1.-uNight*.87),skim=1.-dot(n,eye);
  float silver=pow(max(0.,dot(n,normalize(eye+sun))),22.);
  vec3 color=waterLight(vPaint.rgb,n,vWorld,0.)*vec3(.82,.94,1.)
    +(.16+.84*day)*(.07+.37*silver+.13*skim*skim)*vec3(.78,.89,.86);
  color*=mix(vec3(1.),vec3(.25,.39,.66),uNight);
  float alpha=clamp(.13+.69*fract(vPaint.a)+.18*skim,.18,.78);
  oColor=vec4(color*alpha,alpha);
}`;
