import { COMMON } from './common.js';
import { PROJECT_GLSL } from './world.js';
import { CUT_GLSL } from '../world/carving.js';

const BED = `
${COMMON}
${CUT_GLSL}
${PROJECT_GLSL}
uniform sampler2DArray uHeight;
uniform vec4 uClip[7];
uniform vec3 uCamPos;
float bed(vec2 p) {
  return textureLod(uHeight,vec3((p-uClip[0].xy)*uClip[0].z,0),0.0).r-cutDrop(p);
}`;
export const OCEAN_FLOOR_VS = `${BED}
layout(location=0) in vec2 aGrid;
out vec3 vWorld;
void main(){
  vec2 p=floor(uCamPos.xz*0.5)*2.0+aGrid;
  vWorld=vec3(p.x,bed(p),p.y);
  gl_Position=project(vWorld-uCamPos);
}`;
const LIGHT = `
uniform vec3 uCamPos;
uniform float uTime, uNight;
// Bent sun focuses into moving networks across everything on the shallow shelf.
float caustic(vec3 p) {
  vec2 q=p.xz*1.17+p.y*vec2(0.17,0.09);
  q+=vec2(sin(q.y*0.90+uTime*0.68),sin(q.x*0.77-uTime*0.49))*0.79;
  float a=sin(q.x*1.51+q.y*0.23+uTime*0.73)+0.88*sin(q.y*1.58-q.x*0.27-uTime*0.49);
  float b=sin(q.y*1.32+q.x*0.76-uTime*0.56)+0.64*cos(q.x*1.47+uTime*0.38);
  float thin=min(abs(a),abs(b));
  return exp(-thin*thin*87.0)*(0.53+0.28*sin(p.z*0.27+sin(p.x*0.19)))*exp(min(0.0,p.y)*0.027)*(1.0-uNight*0.86);
}
vec3 waterLight(vec3 albedo,vec3 n,vec3 p,float glow) {
  float depth=max(-p.y,0.0), daylight=exp(-depth*0.011)*(1.0-uNight*0.80);
  float key=max(0.0,dot(n,normalize(vec3(-0.61,0.86,-0.35))));
  vec3 shadow=mix(vec3(0.14,0.23,0.50),vec3(0.24,0.41,0.54),daylight);
  vec3 light=shadow+(0.16+1.05*daylight)*key*vec3(1.0,0.98,0.72);
  light+=caustic(p)*max(0.0,n.y*0.55+0.45)*vec3(1.48,1.55,0.86);
  return albedo*light+albedo*glow*(0.6+0.45*sin(p.x*2.0+p.z+uTime*0.9));
}`;
export const OCEAN_FLOOR_FS = `
${COMMON}
${LIGHT}
in vec3 vWorld;
layout(location=0) out vec4 oColor; layout(location=1) out float oDist;
void main(){
  vec3 p=vWorld;
  vec3 n=normalize(cross(dFdx(p),dFdy(p))); if(n.y<0.0)n=-n;
  // World-space triplanar coordinates keep ledges detailed even where the floor is vertical.
  vec2 rockUV = abs(n.y)>0.76 ? p.xz : (abs(n.x)>abs(n.z)?p.zy:p.xy);
  float broad=gnoise(rockUV*0.165), fleck=gnoise(rockUV*2.4+p.y*0.11);
  float gravel=gnoise(rockUV*10.4), grain=gnoise(rockUV*33.0);
  float broken=fbm(rockUV*0.77,3);
  float strata=sin(p.y*2.4+broad*3.1+broken*2.7);
  float rock=clamp((1.0-n.y)*1.55+smoothstep(-0.12,0.39,broad+broken*0.48)*0.88,0.0,1.0);
  float deep=smoothstep(48.0,194.0,-p.y);
  vec3 limestone=mix(vec3(0.075,0.13,0.112),vec3(0.42,0.39,0.25),smoothstep(-0.55,0.85,0.35*strata+fleck+broken*1.65));
  float ripple=sin(p.x*5.3+p.z*1.94+4.2*broad+1.8*broken+0.65*sin(p.z*0.87));
  vec3 sand=mix(vec3(0.38,0.32,0.20),vec3(0.82,0.70,0.48),clamp(0.53+0.28*ripple+fleck*0.43,0.0,1.0));
  float shells = smoothstep(0.31,0.62,gravel+0.15*grain);
  vec3 chalk=mix(sand,limestone,rock)*(0.88+0.26*gravel+0.13*grain)+shells*vec3(0.19,0.145,0.12);
  vec3 basalt=mix(vec3(0.026,0.031,0.061),vec3(0.18,0.135,0.17),clamp(0.37+0.17*strata+0.86*broken+0.25*fleck,0.0,1.0));
  basalt*=0.70+0.31*gravel+0.19*grain;
  vec3 col=mix(chalk,basalt,deep);
  float vein=exp(-abs(strata+broken*2.7+fleck*0.47)*18.0)*smoothstep(0.02,0.47,broad)*deep;
  col=waterLight(col,n,p,0.0)+vein*vec3(0.041,0.30,0.38);
  oColor=vec4(col,1.0);oDist=length(p-uCamPos);
}`;
// uKind: static rock, fan, plates, kelp, lantern, fish, manta, jelly, tube sponge.
export const REEF_VS = `${BED}
uniform int uKind;
uniform float uTime;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aPaint;
layout(location=2) in vec4 aPlace;
layout(location=3) in vec4 aShape;
out vec3 vWorld;
out vec4 vPaint;
void main(){
  float k=aPlace.w,turn=aShape.x,phase=aShape.y,age=uTime+phase;
  vec3 p=aPos, base=aPlace.xyz;
  if(uKind<=4 || uKind==8){
    base.y=bed(base.xz);
    if(uKind==3){p.x+=p.y*0.072*sin(p.y*0.57+age*0.92);p.z+=p.y*0.08*cos(p.y*0.43+age*0.7);}
    if(uKind==1||uKind==4)p.z+=p.y*p.y*0.022*sin(age*0.85+p.x);
  }else if(uKind==5||uKind==6){
    float travel=uTime*(uKind==5?0.085:0.045)+aShape.z;
    float radius=uKind==5?9.0:32.0;
    base+=vec3(cos(travel)*radius,sin(travel*1.3+phase)*1.1,sin(travel)*radius);
    turn=travel;
    if(uKind==5)p.x+=smoothstep(0.18,0.89,-p.z)*0.20*sin(age*8.0+p.z*4.8);
    else p.y+=pow(abs(p.x)*0.21,1.6)*1.42*sin(age*1.72-abs(p.x)*0.40);
  }else if(uKind==7){
    base+=vec3(sin(age*0.19)*1.9,0.7*sin(age*0.57),cos(age*0.17)*1.4);
    p.xz*=1.0+0.11*sin(age*1.7);p.x+=max(-p.y,0.0)*0.19*sin(age*1.8-p.y*1.3);
    p.y*=1.0-0.10*sin(age*1.7);
  }
  float c=cos(turn),s=sin(turn);
  vWorld=base+vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z)*k;
  vPaint=aPaint;
  vPaint.rgb*=mix(vec3(1.0),vec3(0.82,1.13,1.08),aShape.w);
  if(uKind==1 || uKind==2) vPaint.rgb=mix(vPaint.rgb,vPaint.rgb*vec3(0.79,0.55,1.52),aShape.w*0.67);
  if(uKind==3) vPaint.rgb*=mix(vec3(0.91,1.04,0.80),vec3(1.14,0.86,0.70),aShape.w);
  gl_Position=project(vWorld-uCamPos);
  if(vWorld.y>0.1 || aPlace.w<0.001)gl_Position=vec4(2,2,2,1);
}`;
export const REEF_FS = `
${COMMON}
${LIGHT}
uniform int uKind;
in vec3 vWorld;in vec4 vPaint;
layout(location=0) out vec4 oColor; layout(location=1) out float oDist;
void main(){
  vec3 n=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
  vec3 col=vPaint.rgb;
  if(uKind==0){
    float mottled=gnoise(vWorld.xz*0.68+vWorld.y*0.49), grain=gnoise(vWorld.xz*3.3+vWorld.y*2.3);
    float band=sin(vWorld.y*2.2+mottled*1.4+grain*0.23);
    col*=0.84+0.22*band+0.22*mottled+0.13*grain;
    if(vPaint.r<vPaint.g*1.22)col=mix(col,vec3(0.062,0.20,0.135),smoothstep(0.13,0.68,mottled+n.y*0.24)*0.60);
  }
  if(uKind==8){
    vec2 uv=abs(n.y)>0.65?vWorld.xz:vec2(vWorld.x+vWorld.z,vWorld.y);
    float pore=gnoise(uv*18.0)*0.7+gnoise(uv*39.0)*0.3;
    col*=0.80+0.32*smoothstep(-0.25,0.27,pore);
  }
  if(uKind==2){float ribs=sin(vWorld.y*26.0+vWorld.x*2.6+vWorld.z*3.2);col*=0.90+0.10*ribs;}
  float rim=pow(1.0-max(0.0,dot(n,normalize(uCamPos-vWorld))),3.0);
  vec3 light=waterLight(col,n,vWorld,vPaint.a);
  if(uKind==7)light=mix(light,col*0.26,0.38)+rim*vec3(0.28,0.74,0.82);
  oColor=vec4(light,1.0);oDist=length(vWorld-uCamPos);
}`;

// The call leaves the dolphin at a point in the world. Measure each visible
// return in metres from that point, even as the listener swims on.
const ECHO_GLSL = `
uniform vec4 uEcho;          // camera-relative source, then radius (negative while quiet)
uniform float uEchoStrength;
vec3 echoLight(vec3 relativePoint) {
  float range = length(relativePoint - uEcho.xyz);
  float lag = uEcho.w - range;
  float width = 0.9 + range * 0.008;
  // A cool leading edge catches the object first. A trace of gold lingers behind it.
  float head = lag / width;
  float tail = (head - 2.2) / 1.45;
  float pearl = exp(-head * head);
  float gold = 0.45 * exp(-tail * tail);
  float reach = smoothstep(1.5, 4.0, range) * (1.0 - smoothstep(192.0, 240.0, range));
  return (pearl * vec3(0.26, 0.90, 0.91) + gold * vec3(0.97, 0.61, 0.23)) * reach * uEchoStrength;
}`;

export const WATER_COLUMN_FS = `
${COMMON}
${ECHO_GLSL}
uniform vec3 uCamRight,uCamUp,uCamFwd,uCamPos,uSunDir;
uniform vec2 uTan,uJitter;
uniform float uTime,uNight;
uniform sampler2D uColor,uDist;
uniform sampler2DArrayShadow uReefShadow;
uniform mat4 uReefLight;
in vec2 vUv;
layout(location=0) out vec4 oColor;layout(location=1) out float oDist;
void main(){
  vec2 ndc=vUv*2.0-1.0-uJitter;
  vec3 rd=normalize(uCamFwd+uCamRight*ndc.x*uTan.x+uCamUp*ndc.y*uTan.y);
  float depth=max(0.05,-uCamPos.y), deep=smoothstep(38.0,210.0,depth);
  float signedDist=texture(uDist,vUv).r, dist=abs(signedDist);
  float ceiling=rd.y>0.003?depth/rd.y:1e7;
  bool reefReturn = signedDist > 0.0 && dist < ceiling && dist < 1000.0;
  float up=smoothstep(-0.7,0.8,rd.y);
  vec3 shallow=mix(vec3(0.005,0.050,0.12),vec3(0.035,0.34,0.50),up);
  vec3 dark=mix(vec3(0.004,0.007,0.030),vec3(0.014,0.054,0.125),up);
  vec3 water=mix(shallow*(1.0-uNight*0.75),dark,deep);
  vec3 lit=texture(uColor,vUv).rgb;
  if (dist<ceiling && dist<145.0) {
    vec3 uvz=(uReefLight*vec4(rd*dist,1.0)).xyz*0.5+0.5;
    float edge=max(abs(uvz.x-0.5),abs(uvz.y-0.5));
    if (edge<0.5) {
      float shadow=0.0;
      // The reef shadow spans 166 m. On a close, smooth moving animal a texel
      // can cover an entire fin. Sample beyond its own thickness for reef shade.
      float bias = signedDist < 0.0 ? 0.0045 : 0.00042 + min(fwidth(uvz.z)*1.1,0.0011);
      for(int i=0;i<4;i++) {
        vec2 tap=vec2(i%2,i/2)-0.5;
        shadow+=texture(uReefShadow,vec4(uvz.xy+tap*0.0022,0.0,uvz.z-bias))*0.25;
      }
      shadow=mix(shadow,1.0,smoothstep(0.43,0.50,edge));
      lit*=mix(vec3(0.21,0.32,0.43),vec3(1.0),shadow);
    }
  }
  if (ceiling<dist) {
    // Seen from below, the surface is a silver mirror outside Snell's window.
    vec2 p=uCamPos.xz+rd.xz*ceiling;
    float a=sin(p.x*0.43+p.y*0.19+uTime*1.03+sin(p.y*0.37-uTime*0.62));
    float b=sin(p.y*0.63-p.x*0.20-uTime*0.82+1.4*sin(p.x*0.30+uTime*0.6));
    float c=sin(p.x*1.42-p.y*0.73+uTime*1.62+b+a);
    float footprint=fwidth(p.x)+fwidth(p.y);
    vec3 normal=normalize(vec3((a+b*0.45)*0.11,1.0,(b+c*0.28)*0.11));
    float window=smoothstep(0.62,0.72,dot(rd,normal));
    vec3 mirror=mix(vec3(0.045,0.16,0.23),vec3(0.29,0.68,0.72),0.5+0.22*a+0.16*b);
    vec3 sky=mix(vec3(0.51,1.12,1.22),vec3(1.4,1.52,1.30),smoothstep(0.70,1.0,rd.y));
    vec3 lightDir=normalize(vec3(uSunDir.x*0.43,0.87,uSunDir.z*0.43));
    float glitter=pow(max(dot(rd,normalize(lightDir+vec3(normal.x,0.0,normal.z)*0.72)),0.0),190.0);
    lit=(mix(mirror,sky,window)+3.9*glitter*vec3(1.0,0.94,0.65))*(1.0-uNight*0.86);
    lit=mix(lit,(sky+mirror)*0.45,smoothstep(0.9,8.0,footprint)*0.7);
    dist=ceiling;signedDist=ceiling;
  }
  vec3 attenuation=mix(vec3(0.016,0.0085,0.010),vec3(0.011,0.007,0.0045),deep);
  vec3 trans=exp(-attenuation*dist);
  vec3 result=mix(water,lit,trans);
  if (uEcho.w >= 0.0 && reefReturn) {
    result += echoLight(rd * dist) * (0.12 + 0.65 * sqrt(trans));
  }
  // Integrate light shafts over the visible ray. Projecting into the same moving
  // surface field from each sample keeps the columns planted when the swimmer turns.
  float reach=min(dist,145.0), shafts=0.0;
  for(int i=0;i<6;i++){
    vec3 sampleP=uCamPos+rd*reach*(float(i)+0.5)/6.0;
    vec2 q=sampleP.xz+sampleP.y*vec2(0.29,0.16);
    float bars=sin(q.x*0.224+q.y*0.085+sin(q.y*0.082+uTime*0.21)*1.8)+0.55*sin(q.y*0.208-q.x*0.097+uTime*0.19);
    shafts+=smoothstep(0.28,1.54,bars)*exp(min(sampleP.y,0.0)*0.021);
  }
  result+=vec3(0.10,0.21,0.19)*shafts/6.0*(1.0-exp(-reach*0.044))*(1.0-uNight*0.90);
  oColor=vec4(result,1);oDist=signedDist;
}`;

// Marine snow has a fixed address in the water. The dolphin swims past the nearest
// grains, while deeper and more distant glints fall into the blue.
export const PLANKTON_VS = `
${COMMON}
${PROJECT_GLSL}
${ECHO_GLSL}
uniform vec3 uCamPos;uniform float uTime,uPixelAngle;
out float vBrightness, vDistance;
void main() {
  int i=gl_VertexID;
  ivec3 cell=ivec3(floor(uCamPos/4.5))+ivec3(i%11,(i/11)%11,i/121)-5;
  vec4 h=hash42(cell.xz,uint(cell.y)*349u+346751u);
  vec3 p=(vec3(cell)+h.xyz)*4.5;
  p+=0.65*vec3(sin(uTime*0.22+h.y*19.0),sin(uTime*0.17+h.x*9.0),cos(uTime*0.14+h.z*12.0));
  vec3 rel=p-uCamPos;
  vDistance=length(rel);
  vBrightness=(0.10+0.53*h.w*h.w)*(1.0-smoothstep(9.0,23.0,vDistance))*smoothstep(0.4,1.7,vDistance);
  if (uEcho.w >= 0.0) vBrightness *= 1.0 + 2.0 * echoLight(rel).g;
  gl_Position=project(rel);
  gl_PointSize=clamp((0.008+0.014*h.w)/(max(0.4,gl_Position.w)*uPixelAngle),1.0,5.5);
  if(p.y>-0.3)gl_Position=vec4(2,2,2,1);
}`;
export const PLANKTON_FS = `
uniform sampler2D uDist;
in float vBrightness,vDistance;
out vec4 oColor;
void main(){
  if(vDistance>abs(texelFetch(uDist,ivec2(gl_FragCoord.xy),0).r))discard;
  vec2 q=gl_PointCoord*2.0-1.0;
  float light=max(0.0,1.0-dot(q,q));
  oColor=vec4(vec3(0.42,0.66,0.64)*vBrightness*light,1.0);
}`;
