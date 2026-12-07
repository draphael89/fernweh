import { COMMON } from './common.js';
import { PROJECT_GLSL } from './world.js';
import { LIGHT } from './undersea.js';

// The pivot is inside the protruding globe. The iris and pupil turn together
// while their surrounding lids and the fan of branch roots stay in the mantle.
export const EYE_PIVOT = [0, 1, 5];

// Identical opaque and transparent coverage keeps the distant silhouette and
// its distance buffer in agreement as another territory comes into range.
const PRESENCE = `
uniform float uPresence;
int bayer2(ivec2 p) { return (((p.x^p.y)&1)<<1)|(p.y&1); }
bool present() {
  ivec2 p=ivec2(gl_FragCoord.xy);
  int pattern=4*bayer2(p)+bayer2(p/2);
  return uPresence>(float(pattern)+.5)/16.;
}`;

export const OCULUS_VS = `
${PROJECT_GLSL}
uniform vec4 uAnimal;       // mantle origin, yaw
uniform float uPitch;
uniform float uShut;
uniform vec4 uLife;         // scale, breathing phase, attention, pupil dilation
uniform vec4 uLook;         // focus direction in the creature's frame, choir membership
uniform vec3 uAwaken;       // native wake, first turn, angular bend (negative wake on other animals)
uniform vec4 uChoir;        // singer / sister identity, local reveal, light from singer, reduced motion
uniform float uOrganBreath;
uniform vec3 uEyeAim;       // simulated retinal slopes, 1 when supplied
uniform vec3 uCamPos;
uniform float uTime;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aPaint;
layout(location=3) in vec4 aMotion;
layout(location=4) in vec3 aSleepDelta;
layout(location=5) in vec3 aSleepNormal;
out vec3 vWorld,vNormal,vLocal;
out vec4 vPaint,vMotion;
const vec3 pivot=vec3(${EYE_PIVOT.map(x=>x.toFixed(1)).join(',')});
void main() {
  float branch=aMotion.x, flex=clamp(aMotion.y,0.,1.);
  float awake=uAwaken.x<0.?1.:clamp(uAwaken.x,0.,1.);
  bool choirOrgan=branch>=32.;
  // The sparse stream holds separate sculpted shapes. The choir's membranes
  // unfold along their inserted foot, independently of the arms.
  // At rest the singer's three valves conceal the seam of its shut lids.
  // The sisters already watch from between wide, dark gills.
  float restGap=uChoir.x==0.?.06:.82;
  float spread=choirOrgan ? mix(restGap,1.,uChoir.y)*(1.-.23*uShut) : awake;
  vec3 p=aPos+aSleepDelta*(1.-spread);
  vec3 foldedNormal=aNormal+aSleepNormal*(1.-spread);
  vec3 n=dot(foldedNormal,foldedNormal)>.00001?normalize(foldedNormal):aNormal;
  float breath=sin(uTime*.53+uLife.y)*(.09+.91*awake);
  float tissue=floor(aPaint.a+.0001);
  if(choirOrgan) {
    float current=sin(uTime*.49+uLife.y+4.1*aMotion.w-2.6*aMotion.y);
    p.z+=.24*aMotion.z*spread*current*(1.-.8*uChoir.w);
    p.xy*=1.+.084*uOrganBreath*aMotion.z;
    p.z-=.39*uOrganBreath*aMotion.z;
  } else if(branch>12.5) {
    // The sculpt owns the large change of silhouette. Only the unsupported
    // tips of the opened pipes and the thin caul move with the water.
    float loose=aMotion.z*awake;
    float flow=uTime*.36+uLife.y+6.28*aMotion.w-3.7*aMotion.y;
    p.xy+=vec2(.17*sin(flow),.13*cos(flow*.88))*loose;
    p.z+=.15*sin(flow+.63)*loose;
  } else if(branch>10.5) {
    // The Blender closure shape follows the spherical corneal coat. Both lips
    // meet on the same gently crooked seam; their anchored corners stay put.
    float v=clamp(aMotion.z,0.,1.), angle=3.14159265*aMotion.w;
    float sn=sin(angle), cs=cos(angle);
    vec2 seam=vec2(2.43*cs,1.+.085*cs-.20*sn+.095*sin(3.*angle)*sn);
    seam.y+=(branch<11.5?-.08:.08)*sn;
    p.xy=mix(p.xy,seam,v*uShut);
    vec2 xy=p.xy-pivot.xy;
    float r=min(1.,length(xy/vec2(2.43,1.88)));
    float ball=sqrt(max(.01,2.78*2.78-dot(xy,xy)));
    float front=pivot.z+ball+.238+.28*pow(max(0.,1.-r*r),1.7)+.085*sn;
    float rise=smoothstep(0.,.72,uShut*sqrt(v));
    p.z=mix(p.z,max(p.z,front),rise);
    n=mix(n,normalize(vec3(xy,ball)),rise*.78);
  } else if(branch>.5) {
    // Opposing arms peel open at slightly different speeds. Motion travels
    // from the attached root to the free tip and out along the webbing.
    vec2 radial=normalize(aPos.xy+vec2(.001,.002));
    vec2 across=vec2(-radial.y,radial.x);
    float wave=uTime*(branch>8.5?.68:.47)+6.283*aMotion.w+uLife.y-4.6*flex;
    float tip=flex*flex*awake, fan=aMotion.z;
    p.xy+=across*tip*(1.28*sin(wave)+.49*sin(1.74*wave+.31*branch));
    p.xy+=radial*flex*(.49*breath+(.68+fan)*uLife.z*awake);
    p.z+=tip*(1.07*cos(wave*.91)-.56*uLife.z);
    n.xy-=across*.09*flex*cos(wave)*n.z*awake;
  } else if(tissue==2. || tissue==3. || tissue==6.) {
    vec3 q=p-pivot;
    // Keep colour sectors and the raised cornea attached during dilation.
    q.xy*=1.+(uLife.w-.5)*.41*clamp(aMotion.z,0.,1.);
    float stalk=clamp(uLife.z,0.,1.);
    float tracking=uAwaken.x<0.?1.:smoothstep(.07,.82,uAwaken.y)*(1.-uShut);
    vec2 turn=clamp(uLook.xy,vec2(-.64,-.48),vec2(.64,.48))*(.46+.54*stalk)*tracking;
    if(uEyeAim.z>.5 && (uAwaken.x>=0. || uChoir.x>=0.)) turn=uEyeAim.xy;
    vec3 front=normalize(vec3(turn,1.));
    vec3 right=normalize(cross(vec3(0,1,0),front)), up=cross(front,right);
    mat3 track=mat3(right,up,front);
    float mobile=smoothstep(0.,.77,aMotion.z);
    p=pivot+mix(q,track*q,mobile);
    n=mix(n,track*n,mobile);
  } else {
    float mantle=1.-smoothstep(-8.,2.,p.z);
    p.xy*=1.+mantle*(.025*breath+.045*uOrganBreath);
    p.z+=.22*mantle*cos(uTime*.53+uLife.y)*(.13+.87*awake);
    // Pleated hoods and their supporting rays carry the same opening weights.
    // The taller pair rises above the mantle when the choir looks back.
    float fan=aMotion.z*awake, hood=step(.8,aMotion.w);
    float opening=uLife.z*(.50+.50*uLook.w);
    float furl=sin(uTime*.65+uLife.y+p.z*.24+sign(p.x)*.58);
    p.x+=sign(p.x)*fan*(.52*furl+1.52*opening);
    p.y+=fan*(.59*furl+opening*(.72+1.67*hood));
    p.z+=fan*.40*cos(uTime*.65+uLife.y+p.z*.24);
  }
  float c=cos(uAnimal.w), s=sin(uAnimal.w);
  float cp=cos(uPitch), sp=sin(uPitch);
  mat3 turn=mat3(c,0.,-s, 0.,1.,0., s,0.,c)*mat3(1.,0.,0., 0.,cp,-sp, 0.,sp,cp);
  vWorld=uAnimal.xyz+turn*p*uLife.x;
  vNormal=turn*n; vPaint=aPaint; vLocal=aPos; vMotion=aMotion;
  gl_Position=project(vWorld-uCamPos);
}`;

const CHOIR_LIGHT = `
uniform vec4 uChoir;
uniform vec3 uSinger;
uniform float uOrganBreath;
// Light leaves the throat of the singer. Each sister's nearer valves receive
// a broad reflection, and the wet ridges alone carry a sharp second image.
vec3 singerLight(vec3 p,vec3 n,vec3 eye,out float glint) {
  vec3 toLight=uSinger-p;
  float d2=max(.001,dot(toLight,toLight));
  vec3 incident=toLight*inversesqrt(d2);
  float wrap=clamp((dot(n,incident)+.28)/1.28,0.,1.);
  float mirror=max(0.,dot(reflect(-incident,n),eye));
  glint=pow(mirror,16.);
  float reach=uChoir.z/(1.+d2*.0017);
  return reach*(vec3(.78,.41,.19)*(.09+.91*wrap)+vec3(.45,.75,.75)*glint);
}
// The current of light crawls along a gill from its attached margin to the
// outer lip. Before it arrives, only the reflective mother-of-pearl is visible.
float gillLight(float growth) {
  return smoothstep(growth-.16,growth+.27,1.56*uChoir.y-.23)*uChoir.z;
}
`;

export const OCULUS_FS = `
${COMMON}
${LIGHT}
${PRESENCE}
${CHOIR_LIGHT}
uniform vec3 uEyeWorld;
uniform float uShut;
uniform vec3 uAwaken;
uniform vec4 uLife;
in vec3 vWorld,vNormal,vLocal;
in vec4 vPaint,vMotion;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
const vec3 pivot=vec3(${EYE_PIVOT.map(x=>x.toFixed(1)).join(',')});
void main() {
  if(!present()) discard;
  vec3 toEye=uCamPos-vWorld;
  float distanceToEye=length(toEye);
  vec3 eye=toEye/max(.001,distanceToEye), n=normalize(vNormal);
  if(dot(n,eye)<0.)n=-n;
  float tissue=floor(vPaint.a+.0001), finish=fract(vPaint.a);
  float dormant=uAwaken.x<0.?0.:1.-smoothstep(.05,.93,uAwaken.x);
  vec3 p=vLocal-pivot, base=vPaint.rgb;
  float watch=uLife.z, phase=uLife.y, emission=0.;
  vec3 color=waterLight(base,n,vWorld,0.);
  vec3 reflected=reflect(-eye,n);
  float skim=1.-clamp(dot(n,eye),0.,1.);
  float sky=smoothstep(-.32,.78,reflected.y);
  float localLight=exp(-dot(p,p)/115.);
  bool choir=uChoir.x>=0., singer=uChoir.x==0.;
  float mirror=0.;
  vec3 borrowed=vec3(0.);
  if(choir) borrowed=singerLight(vWorld,n,eye,mirror);
  if(tissue==2.) {
    // Pigmented iris sectors retain their own warm/cool identity. Concentric
    // crypts and radial fibres resolve only while the swimmer is close.
    float angle=atan(p.y,p.x+.00001), r=length(p.xy);
    float stria=67.*angle+2.3*sin(15.*angle+.6)+r*5.4;
    float fine=1.-smoothstep(.55,2.9,fwidth(stria));
    float fibre=.5+.5*cos(stria)*fine;
    float pigment=dot(base,vec3(.24,.61,.15));
    float crypt=smoothstep(.066,.42,pigment);
    float bronze=smoothstep(.04,.45,base.r-base.b);
    vec3 tissueLight=mix(base*vec3(.71,1.24,1.15),base*vec3(1.17,1.07,.81),bronze);
    float wavyRing=.5+.5*cos(r*12.+.9*sin(angle*8.));
    emission=(.23+.77*crypt)*(.72+.56*watch)*(.51+.55*fibre+.17*wavyRing)*(1.-.97*uShut);
    color+=tissueLight*(emission*1.48+crypt*.26)*(1.-.66*uShut)+base*.13;
    if(choir) {
      float limbus=1.-smoothstep(.82,1.005,length(p.xy/vec2(2.43,1.88)));
      float stroma=(.11+.89*crypt)*(.62+.52*fibre+.22*wavyRing)*limbus;
      float nacre=.5+.5*cos(1.35*angle+.63*r+.86*reflected.y);
      vec3 pearl=mix(vec3(.20,.74,.84),vec3(1.35,.61,.19),smoothstep(.17,.71,.54*bronze+.57*nacre));
      // Sisters keep their dark W pupils and an old blue glaze even in
      // complete silence. The opening singer lights the deep amber crypts.
      float listening=1.-uShut;
      color=.17*waterLight(base,n,vWorld,0.)+vec3(.025,.065,.091)*stroma;
      emission=stroma*listening*(singer ? 1.6*uChoir.z : .49*uChoir.y*uChoir.z);
      if(singer) color+=pearl*emission*(.64+.62*crypt)+base*.17*uChoir.z;
      else {
        vec3 glaze=uChoir.x==1. ? vec3(.12,.38,.43) : vec3(.37,.24,.18);
        color+=listening*stroma*(glaze*(.19+.59*uChoir.y*uChoir.z)+borrowed*(.10+2.1*uChoir.y));
      }
    }
  } else if(tissue==3.) {
    float band=reflected.y-.43;
    float reflection=exp(-52.*band*band)*smoothstep(-.12,.79,reflected.x+.22*reflected.z);
    color=base*(.13+.21*sky)+vec3(.31,.60,.72)*(.30*reflection+.069*skim*skim);
    if(choir) color+=borrowed*(.024+.40*mirror)*(1.-uShut);
  } else if(tissue==4.) {
    float tide=.79+.21*sin(phase+vMotion.w+vMotion.y*5.6-uTime*.82);
    emission=finish*tide*(.60+.52*watch)*(1.-.81*uShut)*(1.-.88*dormant);
    color+=max(base,vec3(.045,.15,.14))*emission*1.85;
    if(choir) {
      float nerve=vMotion.x>=32.?1.:.12;
      float opened=mix(.035,gillLight(vMotion.y),nerve);
      float lumen=finish*opened*(1.-uShut);
      vec3 pearl=singer ? vec3(1.17,.70,.36) : mix(vec3(.10,.44,.48),vec3(.69,.34,.19),step(1.5,uChoir.x));
      color=waterLight(base,n,vWorld,0.)*.30+pearl*lumen+base*borrowed*nerve;
      emission=lumen;
    }
  } else {
    float iridescence=.5+.5*sin(2.6*reflected.y+3.5*reflected.x+.23*vLocal.z);
    vec3 nacre=mix(vec3(.045,.23,.27),vec3(.15,.19,.37),iridescence);
    float close=1.-smoothstep(21.,96.,distanceToEye);
    vec2 skin=vLocal.xz*1.23+vLocal.y*vec2(.47,.81);
    float mottling=gnoise(skin*.73)+.29*gnoise(skin*3.8);
    float pores=smoothstep(-.32,.33,mottling);
    float diffuse=smoothstep(-.66,.71,dot(n,normalize(vec3(-.56,.75,-.35))));
    // Under the chromatophores the mantle is blue-black. Grazing light
    // catches the exposed shoulder and only the wet side of a sucker's rim.
    float scatter=dot(color,vec3(.23,.54,.23));
    vec3 ink=color*vec3(.18,.36,.60)+scatter*vec3(.013,.045,.10);
    color=ink*mix(.34,.81,close)*(.40+.60*diffuse)*(.75+.31*pores);
    float silver=exp(-13.*(reflected.y-.57)*(reflected.y-.57))*
                 smoothstep(-.13,.82,-reflected.x+.21*reflected.z);
    float ridge=tissue==5.?(.17+.83*silver)*(.27+.73*localLight):.37;
    color+=nacre*(.18+.82*finish)*ridge*(.11*sky+.35*skim*skim+.12*silver);
    vec3 toGlobe=uEyeWorld-vWorld;
    float facing=max(0.,dot(n,toGlobe/max(.001,length(toGlobe))));
    color+=base*localLight*(.013+.27*facing*facing)*(.53+.47*watch)*(1.-.90*uShut)*vec3(.83,.74,.56);
  }
  if((tissue==7. && !choir) || (dormant>0. && (tissue==0. || tissue==5.))) {
    // Laminae under the living skin return different wavelengths as the face
    // turns. Their narrow, wet reflection belongs to the same water as the garden.
    vec2 bed=vLocal.xz*.34+vLocal.y*vec2(.23,.39);
    float growth=gnoise(bed)+.26*gnoise(bed*3.7+1.4);
    float sector=.5+.5*sin(3.3*dot(n,eye)+2.48*n.y+.47*vLocal.y+1.6*growth);
    vec3 opal=mix(vec3(.19,.59,.75),vec3(.91,.62,.45),sector*sector*.83);
    float stripe=reflected.y-.24+.34*reflected.x;
    float glaze=exp(-21.*stripe*stripe)*smoothstep(-.42,.69,reflected.z+.3*reflected.x);
    float plane=max(0.,dot(n,normalize(vec3(-.72,.55,.42))));
    float band=.5+.5*cos(vLocal.y*1.9+vLocal.z*.67+2.2*growth);
    float nacre=(.052+.27*plane*plane+.41*glaze+.16*skim*skim)*(.51+.49*band);
    float layers=.5+.5*cos(3.6*vLocal.y+vLocal.x*.88-vLocal.z*.52+2.7*growth);
    float mouth=pow(layers,5.)*smoothstep(-.40,.54,growth+.15*n.y);
    vec3 fleck=mix(vec3(.48,.45,.56),vec3(.91,.72,.46),sector);
    if(tissue==7.) {
      float throat=step(14.5,vMotion.x)*(1.-smoothstep(.15,.55,dot(base,vec3(.26,.61,.13))));
      vec3 mineral=waterLight(base,n,vWorld,0.)*(.49+.43*plane);
      color=(mineral+opal*nacre*(.85+.40*finish)+fleck*mouth*(.033+.14*plane))*(1.-.73*throat);
    } else {
      float coating=smoothstep(-.48,.32,growth+.27*n.y);
      vec3 glazeBody=color*vec3(.79,1.11,1.15)+opal*nacre*(.49+.57*coating);
      glazeBody+=fleck*mouth*(.03+.125*plane);
      color=mix(color,glazeBody,dormant);
    }
  }
  if(choir && (tissue==0. || tissue==5. || tissue==7.)) {
    bool ridge=vMotion.x>=32. && tissue==7.;
    float wet=.28+.72*finish;
    float glancing=skim*skim;
    if(ridge) {
      float face=dot(n,normalize(vec3(-.46,.78,.42)));
      float layer=.5+.5*cos(vMotion.y*18.+1.8*face+2.2*vMotion.w);
      vec3 nacre=mix(vec3(.13,.31,.35),vec3(.51,.36,.29),layer*layer);
      color=(.59*waterLight(base,n,vWorld,0.)+nacre*(.045+.29*glancing+.12*max(0.,face))*wet)*
            (.31+.69*uChoir.y);
      float conduit=gillLight(vMotion.y);
      color+=borrowed*(.17+wet*(.21+.53*mirror))*(.14+.86*conduit);
      color+=nacre*conduit*layer*(.035+.11*glancing);
      color+=nacre*(.06+.14*layer)*uOrganBreath*(.45+.55*glancing);
    } else {
      float shoulder=exp(-dot(p,p)/245.);
      color=color*vec3(.66,.81,.96)+borrowed*shoulder*(.026+.14*glancing+.28*mirror)*wet;
    }
  }
  oColor=vec4(color,1.+min(1.,emission));
  oDist=distanceToEye;
}`;

export const OCULUS_VEIL = `
${COMMON}
${LIGHT}
${PRESENCE}
${CHOIR_LIGHT}
uniform vec4 uLife;
uniform vec3 uAwaken;
uniform float uShut;
uniform vec3 uCamRight,uCamUp;
uniform vec2 uTan,uUvScale;
uniform sampler2D uScene,uSceneDist;
in vec3 vWorld,vNormal,vLocal;
in vec4 vPaint,vMotion;
out vec4 oColor;
void main() {
  if(!present()) discard;
  vec3 eye=uCamPos-vWorld;
  float dist=length(eye);
  vec2 size=vec2(textureSize(uSceneDist,0)), uv=gl_FragCoord.xy/size;
  if(dist>abs(texture(uSceneDist,uv).r)+.004) discard;
  eye/=max(.001,dist);
  vec3 n=normalize(vNormal);
  if(dot(n,eye)<0.) n=-n;
  float rim=1.-clamp(dot(n,eye),0.,1.);
  float ripple=.5+.5*sin(vMotion.y*17.+vMotion.w+1.85*sin(vLocal.z*.31-uTime*.38));
  bool cornea=floor(vPaint.a+.0001)==6.;
  vec2 bend=vec2(dot(n,uCamRight),dot(n,uCamUp))*(cornea?.044:.11*(.41+.59*ripple))/(max(2.,dist)*uTan)*uUvScale;
  vec2 maxUv=max(uUvScale-0.5/size,vec2(0.001));
  vec2 displaced=clamp(uv+bend,vec2(0.),maxUv);
  if(abs(texture(uSceneDist,displaced).r)<dist-.15) displaced=uv;
  vec3 image=texture(uScene,displaced).rgb;
  if(cornea) {
    vec3 reflected=reflect(-eye,n);
    float slope=reflected.y-.49;
    float glint=exp(-57.*slope*slope)*smoothstep(-.27,.84,reflected.x-.17*reflected.z);
    float haze=exp(-.012*dist), a=(.20+.37*rim)*haze*(1.-uShut);
    vec3 clear=image+vec3(.43,.81,.88)*(.76*glint+.11*rim*rim);
    if(uChoir.x>=0.) {
      float mirror;
      vec3 borrowed=singerLight(vWorld,n,eye,mirror);
      clear=image+vec3(.32,.62,.70)*(.49*glint+.10*rim*rim)+borrowed*(.06+.88*mirror);
    }
    oColor=vec4(clear*a,a);
    return;
  }
  vec3 pigment=waterLight(vPaint.rgb,n,vWorld,0.);
  float vein=fract(vPaint.a), haze=exp(-.018*dist);
  pigment*=vec3(.60,.83,.95);
  pigment+=vec3(.085,.31,.30)*(.13+.41*ripple*rim+.31*rim*rim)*(.72+.28*uLife.z);
  float a=clamp(.11+.28*vein+.28*rim,.12,.66)*haze;
  if(vMotion.x>=32.) {
    float mirror;
    vec3 borrowed=singerLight(vWorld,n,eye,mirror);
    float seal=.5+.5*cos(vMotion.y*21.+vMotion.w*3.2+.72*n.y);
    pigment=(.55*waterLight(vPaint.rgb,n,vWorld,0.)+vec3(.11,.31,.36)*rim*rim)*(.48+.52*uChoir.y);
    float conduit=gillLight(vMotion.y);
    pigment+=borrowed*(.29+.61*seal*rim+.52*mirror)*(.17+.83*conduit);
    // Light scatters through the filaments of the open gill, strongest near
    // the muscular foot. The thin translucent span keeps the water behind it.
    vec3 pearl=mix(vec3(.11,.49,.53),vec3(1.05,.57,.24),seal*seal);
    pigment+=pearl*conduit*(.055+.26*seal*rim)*(1.-.65*vMotion.y);
    a=min(.68,(.17+.27*vein+.23*rim)*haze);
  } else if(vMotion.x>12.5) {
    float layer=.5+.5*cos(vLocal.y*1.72+vLocal.z*.62+.7*ripple);
    vec3 nacre=mix(vec3(.20,.48,.58),vec3(.58,.39,.25),layer*layer);
    pigment+=nacre*(.08+.30*rim*rim+.08*layer);
    a=min(.78,a*(1.18+.32*(1.-uAwaken.x)));
  }
  oColor=vec4(mix(image,pigment,.28+.49*vein)*a,a);
}`;

export const OCULUS_LENS = `
uniform vec3 uCamRight,uCamUp,uCamFwd;
uniform vec2 uTan,uJitter,uUvScale;
uniform vec4 uLens;          // ray-space origin of the globe, radius of affected water
uniform vec4 uTurn;          // projected face tangent, turn progress, angular force
uniform vec4 uGlobe;         // projected centre, distance, radius of ocular globe
uniform float uWarp,uTime,uLensPhase;
uniform sampler2D uScene,uSceneDist;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec4 original=texture(uScene,vUv*uUvScale);
  oColor=original;
  vec2 ndc=vUv*2.-1.-uJitter;
  vec3 ray=normalize(uCamFwd+uCamRight*ndc.x*uTan.x+uCamUp*ndc.y*uTan.y);
  float along=dot(uLens.xyz,ray);
  if(along<=0.) return;
  vec3 field=ray*along-uLens.xyz;
  float rings=dot(field,field)/(uLens.w*uLens.w);
  if(rings>=1.) return;
  float front=along-uLens.w*sqrt(max(0.,1.-rings));
  // Foreground terrain and the passing dolphin remain in front of the lens.
  float surface=texture(uSceneDist,vUv*uUvScale).r;
  if(surface<0. || surface<front) return;
  // If a nearer ledge lies across the eye, water outside the edge of that
  // ledge cannot borrow an image of a creature hidden behind it. Use a few
  // samples across the real globe so slender spicules need not snap it off.
  float gate=uGlobe.z-uGlobe.w*1.34;
  vec2 span=.16*uGlobe.w/(max(2.,uGlobe.z)*uTan);
  float clear=smoothstep(gate-.5,gate+.20,texture(uSceneDist,uGlobe.xy*uUvScale).r);
  clear+=smoothstep(gate-.5,gate+.20,texture(uSceneDist,(uGlobe.xy+vec2(span.x,0.))*uUvScale).r);
  clear+=smoothstep(gate-.5,gate+.20,texture(uSceneDist,(uGlobe.xy-vec2(span.x,0.))*uUvScale).r);
  clear+=smoothstep(gate-.5,gate+.20,texture(uSceneDist,(uGlobe.xy+vec2(0.,span.y))*uUvScale).r);
  clear*=.25;
  if(clear<.01) return;
  float r=sqrt(max(0.,rings));
  float shell=(1.-smoothstep(.71,1.,r))*clear*smoothstep(.0,3.4,surface-front);
  float envelope=smoothstep(.11,.33,r)*shell*uWarp;
  vec2 radial=vec2(dot(field,uCamRight),dot(field,uCamUp))/uLens.w;
  vec2 tangent=vec2(-radial.y,radial.x);
  float angle=atan(radial.y,radial.x);
  float phase=.64*uTime+uLensPhase;
  // A broad annulus shears nearby canyon lines around the watching pupil.
  // The inner globe stays coherent and straight-ahead flight remains legible.
  float fold=cos(7.8*r-phase+.53*sin(2.*angle+phase*.29));
  vec2 stare=envelope*(radial*(.21+.21*fold)+tangent*(.19*sin(phase*.64)+.16*fold));
  // A second, directional fold travels with the first turn of the face.
  // Lines on the rock compress into a caustic on one side of its meridian;
  // the water on the far side briefly sees the same rock a second time.
  // Its position comes from the physical turn, including while time is paused.
  vec2 sweep=length(uTurn.xy)>.08?normalize(uTurn.xy):vec2(1.,0.);
  vec2 crossSweep=vec2(-sweep.y,sweep.x);
  float alongFold=dot(radial,crossSweep);
  float curved=.47*alongFold*alongFold-.10*sin(3.8*alongFold+2.6*uTurn.z);
  float side=dot(radial,sweep)-mix(-.72,.72,uTurn.z)-curved;
  float bright=exp(-26.*(side+.11)*(side+.11)), dark=exp(-31.*(side-.12)*(side-.12));
  float offAxis=length((vUv-uGlobe.xy)*2.*uTan);
  float immersion=smoothstep(2.,5.4,uGlobe.z/uGlobe.w);
  float behindEye=smoothstep(-uGlobe.w,3.*uGlobe.w,surface-uGlobe.z);
  float turn=shell*smoothstep(.14,.32,r)*uTurn.w*immersion*behindEye*
             (1.-smoothstep(.34,.66,offAxis));
  vec2 angular=turn*(sweep*(.37*bright-.29*dark)+crossSweep*(.14*alongFold+.047)*(bright+dark));
  if(max(turn*(bright+dark),envelope)<.001) return;
  // The projected size of a physical shell diverges when the swimmer enters
  // it. Limit the ray deflection itself, in angular units, so an image never
  // smears the full width of the frame as the eye travels beside the camera.
  float projection=uLens.w/max(1.,along);
  angular*=projection;
  angular*=inversesqrt(1.+dot(angular,angular)/(.061*.061));
  vec2 offset=(stare*projection+angular)/(2.*uTan);
  float border=min(min(vUv.x,vUv.y),min(1.-vUv.x,1.-vUv.y));
  vec2 bent=vUv+offset*smoothstep(.004,.077,border);
  float sourceBorder=min(min(bent.x,bent.y),min(1.-bent.x,1.-bent.y));
  if(sourceBorder<=.002) return;
  float through=texture(uSceneDist,bent*uUvScale).r;
  if(through<0. || through<front) return;
  vec4 bentScene=texture(uScene,bent*uUvScale);
  // Light falling through the bent water loses intensity toward the fold.
  // The central globe and the undisturbed water outside the shell stay clear.
  bentScene.rgb*=vec3(1.)-envelope*(.65+.35*fold*fold)*vec3(.27,.21,.12);
  bentScene.rgb*=vec3(1.)+turn*(bright*vec3(.08,.27,.32)-dark*vec3(.34,.29,.20));
  // No clamped texture coordinates: a source which would leave the camera
  // fades back into the honest image rather than extruding a single edge texel.
  float valid=smoothstep(.002,.047,sourceBorder)*smoothstep(.0,3.4,through-front);
  oColor=mix(original,bentScene,valid);
}`;
