import { COMMON } from './common.js';
import { BED, LIGHT } from './undersea.js';

export const FOSSIL_VAULT_VS = `
${BED}
uniform float uTime;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aPaint;
layout(location=3) in vec4 aPlace;
layout(location=4) in vec4 aShape;
out vec3 vWorld,vLocal,vNormal,vLocalNormal;
out vec4 vPaint;
flat out float vDeposit;
void main(){
  vec3 base=aPlace.xyz;
  base.y=aPlace.y<0.0?aPlace.y:bed(base.xz);
  float c=cos(aShape.x),s=sin(aShape.x);
  mat2 rotate=mat2(c,s,-s,c);
  vWorld=base+vec3(0.,aPos.y*aPlace.w,0.);
  vWorld.xz+=rotate*aPos.xz*aPlace.w;
  if(aPaint.a>=3.){
    float tip=fract(aPaint.a),wave=sin(aPos.x*.62+aPos.z*.29+uTime*.75);
    vWorld.xz+=vec2(.052,-.019)*tip*tip*wave*aPlace.w;
  }
  vNormal=vec3(0.,aNormal.y,0.);
  vNormal.xz=rotate*aNormal.xz;
  // Generated vaults settle onto the same terrain and at the same height as
  // their native collision spines. Their exposed upper growth is rigid.
  float seat=aShape.z;
  if(aPlace.y<0. && seat>0. && aPos.y<seat){
    float t=clamp(aPos.y/seat,0.,1.), w=1.-t*t*(3.-2.*t);
    float relief=bed(vWorld.xz)-base.y;
    vWorld.y+=relief*w;
    vec2 slope=vec2(bed(vWorld.xz+vec2(1,0))-bed(vWorld.xz-vec2(1,0)),
                    bed(vWorld.xz+vec2(0,1))-bed(vWorld.xz-vec2(0,1)))*.5;
    vNormal.y/=max(.2,1.-relief*6.*t*(1.-t)/(seat*aPlace.w));
    vNormal.xz-=vNormal.y*w*slope;
  }
  vPaint=aPaint;
  vLocal=aPos;
  vLocalNormal=aNormal;
  vDeposit=aShape.y;
  gl_Position=project(vWorld-uCamPos);
}`;

export const FOSSIL_VAULT_FS = `
${COMMON}
${LIGHT}
in vec3 vWorld,vLocal,vNormal,vLocalNormal;
in vec4 vPaint;
flat in float vDeposit;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;

void main(){
  vec3 n=normalize(vNormal), eye=normalize(uCamPos-vWorld);
  if(dot(n,eye)<0.)n=-n;
  vec3 local=vLocal;
  float tissue=floor(vPaint.a+.0001), visibility=fract(vPaint.a);
  if(tissue>=3.){
    // The soft fans have no light of their own. Warm light transmits through
    // their radioles in daylight; at night only a dark silhouette remains.
    vec3 pigment=vPaint.rgb*mix(vec3(1.12,.96,.86),vec3(.84,.91,1.03),vDeposit);
    float day=(1.-.89*uNight)*exp(min(0.,vWorld.y)*.008);
    vec3 color=waterLight(pigment,n,vWorld,0.)+.49*day*pigment*(.4+.6*visibility);
    oColor=vec4(color,.24);
    oDist=length(vWorld-uCamPos);
    return;
  }
  float calice=1.-step(.45,abs(tissue-1.)), fracture=step(1.5,tissue);
  // Older growth changes colour across years of deposition. Layers are broken
  // by burial and exposure; they do not encircle the whole vault in clean lines.
  vec2 warp=vec2(local.x*.22+local.z*.18,local.y*.21-local.z*.09)+vDeposit*13.;
  float mineral=gnoise(warp);
  float growth=local.y*.53+.32*local.z+.93*sin(local.x*.29)+1.8*mineral;
  float band=.5+.5*sin(growth*2.7+.33*sin(growth*7.));
  float seam=pow(band,7.)*smoothstep(-.06,.31,mineral);
  vec3 chalk=vPaint.rgb*mix(vec3(.90,1.00,1.07),vec3(1.14,1.015,.83),vDeposit);
  chalk*=.96+.09*mineral-.19*seam;
  vec3 axis=abs(normalize(vLocalNormal));
  vec2 uv=axis.y>.70 ? local.xz : (axis.x>axis.z ? local.zy : local.xy);
  // Small, closely packed corallites survive mainly on weathered outer faces.
  // Curved septa radiate into the mouth while the older calices remain dark.
  vec2 q=uv*2.15+vec2(vDeposit*15.,vDeposit*6.);
  q+=vec2(.19*sin(q.y*.72),.21*sin(q.x*.51));
  q.x+=.5*mod(floor(q.y),2.);
  vec2 cell=fract(q)-(.50+.23*(hash22(ivec2(floor(q)),362u)-.50));
  float radius=length(cell*vec2(.96,1.10));
  float rim=smoothstep(.14,.22,radius)*(1.-smoothstep(.23,.33,radius));
  float aperture=1.-smoothstep(.08,.22,radius);
  float fine=1.-smoothstep(.08,.52,max(fwidth(q.x),fwidth(q.y)));
  float septa=.5+.5*cos(12.*atan(cell.y,cell.x)+.9*radius);
  float colony=(.18+.82*smoothstep(-.18,.28,mineral))*(1.-.64*fracture)*fine;
  chalk*=1.+colony*(.19*rim-.30*aperture+.10*(septa-.5)*rim);
  // Small rust and plum encrustations prefer the dim shoulders below an
  // exposed lip. Bare broken tips retain their pale carbonate surface.
  float crust=smoothstep(.13,.36,mineral)*smoothstep(-.30,.26,gnoise(uv*.82+3.7))
             * (1.-smoothstep(.36,.84,n.y))*(1.-fracture);
  chalk=mix(chalk,vec3(.32,.146,.102)*(.76+.29*rim),crust*.47);
  float grit=gnoise(uv*12.6+2.9)*(.09*(1.-smoothstep(.03,.14,length(fwidth(uv)))));
  float rootStain=1.-smoothstep(.4,6.7,local.y+mineral*2.);
  chalk=mix(chalk,chalk*vec3(.47,.53,.49),rootStain);
  chalk*=1.+grit;
  vec3 dpdx=dFdx(vWorld),dpdy=dFdy(vWorld);
  vec3 rx=cross(dpdy,n),ry=cross(n,dpdx);
  float determinant=dot(dpdx,rx);
  float relief=(.024*rim-.016*aperture+.012*septa*rim)*colony;
  n=normalize(n-(dFdx(relief)*rx+dFdy(relief)*ry)*sign(determinant)/max(.00001,abs(determinant)));

  float ao=mix(.47,1.,smoothstep(.15,.96,visibility));
  float day=exp(min(0.,vWorld.y)*.010)*(1.-uNight*.88);
  vec3 sun=normalize(vec3(-.61,.86,-.35));
  vec3 color=waterLight(chalk,n,vWorld,0.)*ao;
  // Cool scattered light reaches the sides, while the water's sunward shaft
  // catches the exposed ivory. The whole surface receives reef shadow and fog.
  float sky=.5+.5*n.y, key=max(0.,dot(n,sun));
  float exposed=smoothstep(.34,.94,visibility);
  float wrap=clamp(.56+.44*dot(n,normalize(vec3(.51,.86,.38))),0.,1.);
  vec3 warmFill=vec3(1.48,1.09,.70);
  color+=chalk*warmFill*day*(.23+.54*sky+.74*key+.47*wrap)*ao*(.59+.55*exposed);
  // A fresh fracture and the projecting walls of a calice catch a short,
  // warm raking highlight, especially when seen across the canyon.
  color+=vec3(.76,.53,.27)*day*exposed*pow(max(.0,dot(n,normalize(sun+eye))),8.)
    *(.23+.39*fracture+.21*calice);
  float edge=pow(1.-max(0.,dot(eye,n)),3.);
  float glint=pow(max(0.,dot(n,normalize(sun+eye))),23.);
  color+=(.14+.86*day)*vec3(.67,.76,.80)*(.13*fracture*glint+.018*edge)*visibility;
  oColor=vec4(color,.87+.13*calice);
  oDist=length(vWorld-uCamPos);
}`;
