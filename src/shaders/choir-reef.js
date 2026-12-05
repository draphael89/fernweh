import { REEF_BREATH_GLSL } from '../world/choir-reef-pose.js';
import { COMMON } from './common.js';
import { PROJECT_GLSL } from './world.js';

export const CHOIR_REEF_VS = `
${PROJECT_GLSL}
${REEF_BREATH_GLSL}
uniform vec3 uCamPos,uReefCenter,uSockets[3];
uniform vec2 uBreath;
uniform float uRidge,uWaveAge;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aPaint;
layout(location=3) in vec2 aMotion;
layout(location=4) in vec3 aDelta;
layout(location=5) in vec3 aInhaleNormal;
layout(location=6) in float aAxial;
out vec3 vLocal,vRay,vNormal;
out vec4 vPaint;
out float vBreath,vOcular;
out vec2 vRidge; // distance along the spine, height gained by this part of the gill
void main() {
  vBreath=reefBreath(aPos.xz,uBreath);
  if(uRidge>.5) vBreath=ridgeBreath(aAxial,uWaveAge,vBreath);
  vec3 p=aPos+aDelta*vBreath;
  if(aMotion.x>=0.) p+=uSockets[clamp(int(aMotion.x+.5),0,2)]*aMotion.y;
  vec3 cantor=p-(vec3(0,1.03,-5.15)+uSockets[0]);
  vec3 west=p-(vec3(-35,16.78,-20.90)+uSockets[1]);
  vec3 east=p-(vec3(29,-6.13,-23.35)+uSockets[2]);
  vOcular=1./(1.+dot(cantor,cantor)*.0036)+.46/(1.+dot(west,west)*.0045)+.53/(1.+dot(east,east)*.0045);
  vRay=(uReefCenter-uCamPos)+p;
  vec3 blend=mix(aNormal,aInhaleNormal,vBreath);
  vNormal=dot(blend,blend)>.00001 ? blend : aNormal;
  vLocal=aPos;
  vPaint=aPaint;
  vRidge=vec2(aAxial,aDelta.y);
  gl_Position=project(vRay);
}`;

export const CHOIR_REEF_FS = `
${COMMON}
uniform float uPresence,uSong,uRidge;
in vec3 vLocal,vRay,vNormal;
in vec4 vPaint;
in float vBreath,vOcular;
in vec2 vRidge;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
void main() {
  if(uPresence<1.) {
    ivec2 p=ivec2(gl_FragCoord.xy);
    int i=(((p.x^p.y)&1)<<1)|(p.y&1);
    ivec2 q=p/2;
    int j=(((q.x^q.y)&1)<<1)|(q.y&1);
    if(uPresence<=(float(4*i+j)+.5)/16.) discard;
  }
  float range=length(vRay);
  vec3 eye=-vRay/max(.001,range), n=normalize(vNormal);
  if(dot(n,eye)<0.) n=-n;
  float tissue=floor(vPaint.a+.0001), finish=fract(vPaint.a);
  // The iridescent material is laid down in broken accretion bands. Work in
  // rest space so their relief remains attached while a gill rolls over.
  vec2 stone=vLocal.xz*.23+vec2(.17,.31)*vLocal.y;
  float broad=gnoise(stone*.35);
  float growth=gnoise(stone*1.46)+.27*gnoise(stone*4.0+2.5);
  vec2 grainUV=vec2(.81*vLocal.x+.44*vLocal.z-.12*vLocal.y,
                    .86*vLocal.y-.21*vLocal.x+.48*vLocal.z);
  float grain=fbm(grainUV*.74,3);
  float grainPhase=4.36*vLocal.y+.84*vLocal.z-.58*vLocal.x+2.32*broad+1.2*growth+.43*grain;
  float ripple=.5+.5*cos(grainPhase);
  float layer=smoothstep(.81,.987,ripple)*(.59+.41*smoothstep(-.36,.29,growth+.37*grain));
  float ridge=.5+.5*cos(.62*vLocal.y+.22*vLocal.x+.28*vLocal.z+3.7*broad+growth);
  float pores=smoothstep(-.30,.12,grain+growth*.26);
  float veins=exp(-21.*growth*growth)*smoothstep(-.08,.33,grain+.28*broad);
  float micro=1.-smoothstep(.42,2.1,fwidth(grainPhase));
  float relief=(tissue==2.?.095:.20)*micro*(.65*grain+.50*layer+.20*pores-.26*veins);
  vec3 dx=dFdx(vRay),dy=dFdy(vRay);
  vec3 sx=cross(dy,n),sy=cross(n,dx);
  float det=dot(dx,sx);
  vec3 slope=(sx*dFdx(relief)+sy*dFdy(relief))*sign(det)/max(.00001,abs(det));
  n=normalize(n-slope/(1.+.44*length(slope)));
  vec3 reflection=reflect(-eye,n);
  float skim=1.-clamp(dot(n,eye),0.,1.);
  // A cold raking light reveals the whole shape. The deep sides of the
  // ventilating cavities remain black, with a softer copper reflection below.
  vec3 key=normalize(vec3(-.58,.73,-.38));
  float sky=smoothstep(-.40,.90,dot(n,key));
  float back=1.-smoothstep(-55.,-18.,vLocal.z);
  float wet=exp(-10.*(reflection.y-.49)*(reflection.y-.49))*
            smoothstep(-.33,.72,-reflection.x+.23*reflection.z);
  vec3 pigment=tissue==0. ? mix(vec3(.082,.093,.111),vPaint.rgb,.58) : vPaint.rgb;
  vec3 color=pigment*(vec3(.076,.104,.16)+vec3(.28,.35,.44)*sky)*(.75+.09*ridge+.08*growth+.13*pores);
  float emission=0.;
  if(tissue<.5) {
    // Abraded plates return a broad dull reflection. Their encrusted seams
    // share a grain direction across the ribs and into each head attachment.
    color+=vec3(.081,.16,.22)*wet*(.06+.26*finish);
    vec3 rind=mix(vec3(.075,.184,.17),vec3(.34,.19,.108),smoothstep(-.34,.35,broad));
    color+=rind*(.019+.13*sky+.068*wet)*layer*micro*(.69+.33*pores);
    color*=1.-.20*veins;
  } else if(tissue<1.5) {
    float iridescence=.5+.5*cos(3.3*n.y+2.9*dot(n,eye)+2.4*broad+.14*vLocal.y);
    vec3 nacre=mix(vec3(.11,.38,.45),vec3(.62,.38,.27),iridescence*iridescence);
    color+=nacre*(.044+.22*sky+.42*wet+.20*skim*skim)*(.34+.39*ridge+.32*layer)*(.43+.57*finish);
    emission=(.028+.19*wet+.095*skim)*finish;
    float lip=smoothstep(.18,.36,max(pigment.r,pigment.g))*(.14+.86*pow(skim,2.2));
    vec3 pearl=mix(vec3(.25,.51,.42),vec3(.90,.56,.30),smoothstep(.16,.83,iridescence));
    color+=pearl*lip*(.10+.35*wet+.18*vOcular*uSong);
    emission+=lip*(.06+.13*vOcular*uSong);
  } else if(tissue<2.5) {
    // The tissue visible between plates is wine-dark on the sheltered part
    // of a fold, with blue pearl and amber showing through its thin edge.
    float thread=.5+.5*cos(.81*vLocal.y+.33*vLocal.x+.17*vLocal.z+2.8*growth);
    vec3 soft=mix(vec3(.20,.062,.105),vec3(.095,.32,.33),sky);
    float vein=veins*(.45+.55*thread);
    color+=soft*(.063+.20*sky+.20*skim*skim+.22*wet)*(.32+.48*thread+.28*layer);
    color+=mix(vec3(.18,.44,.43),vec3(.74,.21,.083),thread)*(.052+.22*vBreath)*back*vein;
    color+=vec3(.42,.14,.097)*vBreath*back*(.043+.12*thread)*(.36+.64*finish);
    emission=(.04+.14*skim+.14*vBreath*back)*finish+.12*vBreath*vein;
    float thin=smoothstep(.32,.41,finish)*(.24+.76*skim*skim);
    vec3 margin=mix(vec3(.23,.48,.38),vec3(.83,.41,.19),smoothstep(-.14,.51,growth+.32*thread));
    color+=margin*thin*(.13+.22*wet+.25*vBreath)+vec3(.71,.29,.093)*uSong*vOcular*(.05+.15*vein);
    emission+=thin*(.08+.21*vBreath)+.13*uSong*vOcular*vein;
  } else {
    // Only the capillaries shine. The long wavelength of the change lets
    // the swimmer see the same contraction running across adjacent gills.
    float pearl=.5+.5*cos(.06*vLocal.x+.12*vLocal.y+2.5*broad);
    vec3 lymph=mix(vec3(.10,.54,.48),vec3(.91,.47,.18),pearl*pearl);
    emission=finish*(.13+.13*uSong+.55*vBreath*(.53+.47*back));
    color+=lymph*emission*(.46+.48*finish)+vec3(.90,.44,.15)*uSong*vOcular*finish*.38;
  }
  if(uRidge>.5) {
    // Along the distant ridge the reflective material follows the sedimentary
    // growth lines. Pressure exposes their opal undersides and amber margins.
    float mobile=smoothstep(2.,20.,vRidge.y);
    float radial=.095*vRidge.x+.062*vLocal.y+.021*vLocal.x+.88*sin(.057*vRidge.x);
    float lamina=sin(2.9*radial+1.7*sin(radial+.058*vLocal.y)+.43*growth);
    float seam=smoothstep(.65,.97,lamina)*(.17+.83*smoothstep(-.24,.36,growth+.36*grain));
    float fine=smoothstep(.53,.91,cos(7.0*radial+1.3*sin(.11*vRidge.x)+.70*growth));
    float aspect=smoothstep(-.61,.81,dot(n,normalize(vec3(.44,.70,-.56))));
    float frost=(.13+.87*aspect)*(.54+.46*smoothstep(-.53,.38,vNormal.y));
    vec3 verdigris=mix(vec3(.29,.49,.36),vec3(.43,.55,.51),smoothstep(-.3,.4,broad));
    vec3 pearl=mix(verdigris,vec3(.91,.55,.33),vBreath*(.61+.39*skim));
    if(tissue<.5) {
      color+=mobile*frost*(vec3(.053,.109,.14)*(.26+.67*aspect)+
             pearl*seam*(.09+.15*aspect+.18*skim+.23*vBreath)+verdigris*fine*.046);
      emission+=mobile*seam*(.035+.21*vBreath);
    } else if(tissue<1.5) {
      // Outer shell beds are laid down in broad sheets. Only the worn tips
      // reveal bright nacre; sheltered parts weather back to the host rock.
      float chipped=smoothstep(-.09,.34,.73*growth+.48*grain+.12*lamina);
      float polish=chipped*(.24+.39*wet+.27*skim*skim);
      vec3 rind=mix(vec3(.043,.077,.094),vPaint.rgb*.37,.47);
      color=rind*(.33+.64*sky)*(.74+.20*pores+.10*ridge);
      color+=verdigris*(.027+.10*aspect)*(.49+.51*finish);
      color+=pearl*polish*(.19+.32*finish+.13*vBreath);
      emission=(.042+.16*vBreath)*polish;
    } else if(tissue>2.5) {
      color+=pearl*(.13+.51*aspect+.21*wet)*(.4+.6*finish)*(1.+.54*vBreath);
      emission+=(.17+.37*vBreath)*(.51+.49*finish);
    }
  }
  oColor=vec4(color,1.+clamp(emission,0.,.86));
  oDist=range;
}`;
