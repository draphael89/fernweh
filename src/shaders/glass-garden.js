import { COMMON } from './common.js';
import { PROJECT_GLSL } from './world.js';
import { LIGHT } from './undersea.js';

export const GARDEN_VS = `
${PROJECT_GLSL}
uniform vec3 uCamPos;
uniform float uTime,uBasketHeight;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aPaint;
layout(location=3) in vec4 aRoot;
layout(location=4) in vec4 aGrowth;
layout(location=5) in vec3 aGround;
out vec3 vWorld,vLocal,vNormal,vOutward;
out vec4 vPaint;
flat out vec2 vColony;

void main() {
  vec3 p=aPos;
  float tissue=floor(aPaint.a+.001);
  float height=clamp(p.y/uBasketHeight,0.,1.);
  float c=cos(aGrowth.x),s=sin(aGrowth.x);
  mat2 yaw=mat2(c,-s,s,c);
  float cp=cos(aGrowth.z),sp=sin(aGrowth.z);
  mat2 lean=mat2(cp,sp,-sp,cp);
  // Tiny extensions of the living lip move in the flow. The load-bearing
  // spicules, their insertion into basalt, and the far silhouettes stay rigid.
  if(tissue==1. || tissue==4.) {
    float flex=height*height*height;
    float current=sin(p.y*1.26+p.z*.93+aGrowth.y+uTime*.46);
    p.xz+=vec2(.018,.035)*current*flex;
  }
  vPaint=aPaint;
  vColony=aGrowth.yw;
  vLocal=aPos;
  p.yz=lean*p.yz;
  p.xz=yaw*p.xz;
  vNormal=aNormal;
  vNormal.yz=lean*vNormal.yz;
  vNormal.xz=yaw*vNormal.xz;
  // The back wall is seen through actual holes in the basket. Light reaching
  // this inward side is weaker than on the near, outward-facing spicules.
  vOutward=vec3(aPos.x,0.,aPos.z);
  vOutward.yz=lean*vOutward.yz;
  vOutward.xz=yaw*vOutward.xz;
  if(aPos.y<2.8) {
    // Only the foothold hugs a steep wall. Rotating it into the tangent
    // plane preserves the actual rock proportions instead of stretching
    // long, vertical spicules to a distant sample on the downhill side.
    float attachment=1.-smoothstep(.25,2.8,aPos.y);
    vec3 axis=vec3(aGround.z,0.,-aGround.x);
    vec3 spin=cross(axis,p);
    p+=attachment*(spin+cross(axis,spin)/(1.+aGround.y));
    spin=cross(axis,vNormal);
    vNormal+=attachment*(spin+cross(axis,spin)/(1.+aGround.y));
  }
  vWorld=aRoot.xyz+p*aRoot.w;
  gl_Position=project(vWorld-uCamPos);
}`;

export const GARDEN_FS = `
${COMMON}
${LIGHT}
uniform float uBasketHeight;
uniform vec4 uGardenCall;
uniform float uCallStrength;
uniform vec3 uChambers[2];
in vec3 vWorld,vLocal,vNormal,vOutward;
in vec4 vPaint;
flat in vec2 vColony;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;

void main() {
  vec3 toEye=uCamPos-vWorld;
  float dist=length(toEye);
  // The seeded beds extend well past the limit of close vision. The thinnest
  // outer spicules disappear gradually in water at the edge of the draw range.
  float dissolve=smoothstep(147.,180.,dist);
  if(dissolve>0. && fract(dot(floor(gl_FragCoord.xy),vec2(.75487767,.56984029)))<dissolve) discard;
  vec3 eye=toEye/max(.001,dist);
  vec3 outward=vOutward/max(.001,length(vOutward));
  vec3 n=normalize(vNormal);
  if(dot(n,eye)<0.) n=-n;
  float tissue=floor(vPaint.a+.001), finish=fract(vPaint.a);
  float phase=vColony.x, residents=vColony.y;
  if(tissue==2. && residents==0.) discard;
  float height=clamp(vLocal.y/uBasketHeight,0.,1.);
  float front=smoothstep(-.49,.60,dot(eye,outward));
  vec3 key=normalize(vec3(-.59,.73,-.43));
  float light=.5+.5*dot(n,key);
  float rim=1.-clamp(dot(n,eye),0.,1.);
  float sky=smoothstep(-.24,.84,reflect(-eye,n).y);
  float glint=pow(max(0.,dot(n,normalize(eye+key))),22.);
  float grain=gnoise(vLocal.xz*1.57+vLocal.y*vec2(.54,.69));
  vec3 color=waterLight(vPaint.rgb,n,vWorld,0.);
  float glow=0.;
  vec3 organs=mix(vec3(.29,.75,.65),vec3(.92,.41,.17),smoothstep(-.56,.70,sin(phase)));
  float answer=0.;
  if(uGardenCall.w>=0.) {
    float range=distance(uGardenCall.xyz,vWorld);
    float age=uGardenCall.w-range/105.;
    answer=smoothstep(0.,.15,age)*(1.-smoothstep(.16,1.22,age))*
           (1.-smoothstep(216.,240.,range))*uCallStrength;
  }
  if(tissue==0. || tissue==4.) {
    // Raking light separates the two helical directions and a faint, broad
    // transmission lobe keeps the rear wall translucent against the black water.
    float exposed=smoothstep(.025,.77,height+.09*grain);
    float warm=.5+.5*sin(4.8*dot(n,eye)+2.7*n.y+.54*vLocal.y+.36*phase+grain*1.4);
    vec3 pearl=mix(vec3(.18,.82,1.06),vec3(1.12,.67,.39),warm*warm*.84);
    float side=max(0.,dot(n,normalize(vec3(-.78,.37,.51))));
    vec3 reflected=reflect(-eye,n);
    float line=reflected.y-.30+.41*reflected.x;
    float strip=exp(-27.*line*line)*smoothstep(-.36,.85,reflected.z+.41*reflected.x);
    float flake=gnoise(vLocal.xz*4.9+vLocal.y*vec2(7.7,-6.2)+grain);
    float luminousBand=smoothstep(.03,.49,grain*.78+flake*.44+height*.27);
    float nacre=(.015+.26*side*side+.52*strip+.16*rim*rim)*(1.18-.34*finish);
    color*=vec3(.38,.62,.79)*(.24+.76*exposed)*(.095+.905*front)*(.70+.26*grain);
    color+=pearl*nacre*(.20+.80*exposed)*(.32+.68*luminousBand)*(.12+.88*front);
    color+=vec3(.029,.095,.15)*rim*rim*front*sky;
    color+=mix(vec3(.11,.33,.39),vec3(.42,.26,.19),warm)*answer*exposed*
           (.12+.53*sky+.24*rim)*(.33+.67*front);
    float chamber=min(distance(vLocal,uChambers[0]),distance(vLocal,uChambers[1]));
    float spill=exp(-1.67*chamber)*residents;
    color+=mix(organs,vec3(1.,.46,.22),.68*answer)*spill*(.42+answer*.91);
    if(tissue==4.) color*=vec3(.46,.52,.55);
  } else if(tissue==1.) {
    // The thin cuff carries successive soft growth margins. Fibres spread
    // apart over its fluting, with small rusty stipples between the pale seams.
    vec2 shellUV=vec2(vLocal.x+.71*vLocal.z,vLocal.y);
    float foldNoise=gnoise(shellUV*2.7+phase*.06);
    float line=shellUV.y*4.7+.88*shellUV.x+.35*foldNoise+.34*grain;
    float band=.5+.5*cos(6.283*line);
    float close=1.-smoothstep(.10,.52,fwidth(line));
    float seam=band*band*band*band*close;
    float fleck=gnoise(shellUV*12.8+foldNoise);
    float flecks=smoothstep(.12,.51,fleck)*smoothstep(-.1,.41,grain)*close;
    float threads=.5+.5*cos(8.1*shellUV.x+2.8*shellUV.y+2.6*grain+1.2*foldNoise);
    vec3 albedo=vPaint.rgb*mix(vec3(.56,.43,.39),vec3(1.03,.88,.69),
                          .27+.45*threads+.28*seam)*(1.-.26*flecks);
    // Relief follows the sculpture, so it keeps its scale on the cropped face
    // of a nearby cup as well as a smaller specimen across the ridge.
    vec3 dpdx=dFdx(vWorld), dpdy=dFdy(vWorld);
    vec3 rx=cross(dpdy,n), ry=cross(n,dpdx);
    float determinant=dot(dpdx,rx), relief=.014*seam+.012*threads-.008*flecks;
    n=normalize(n-(dFdx(relief)*rx+dFdy(relief)*ry)*sign(determinant)/max(.00001,abs(determinant)));
    float exposed=.29+.71*front;
    float wrap=smoothstep(-.34,.95,dot(-key,n));
    float glaze=pow(max(0.,dot(n,normalize(eye+key))),17.);
    color=waterLight(albedo,n,vWorld,0.)*(.24+.76*exposed);
    color+=albedo*vec3(1.33,.60,.37)*(.06+.30*rim+.29*wrap)*exposed*(.53+.55*threads);
    color+=mix(vec3(.25,.73,.81),vec3(.94,.59,.37),seam)*(.026*rim*seam+.37*glaze);
  } else if(tissue==2.) {
    // Soft residents shelter inside a minority of baskets. Only their resolved
    // high-response organs send out light; the shaded bodies remain visible.
    float tide=.81+.19*sin(uTime*.62+phase+vLocal.y*.54);
    glow=smoothstep(.42,.89,finish)*residents*tide;
    float lamella=.5+.5*cos(24.*vLocal.y+11.*vLocal.z+4.*grain);
    color=color*.55+vPaint.rgb*vec3(.64,.39,.21)*(rim*.47+.23*lamella)*residents;
    color+=organs*glow*2.7+vec3(.96,.42,.17)*glow*answer*2.8;
  } else {
    color*=vec3(.53,.67,.73)*(.80+.25*grain);
  }
  oColor=vec4(color,.84+glow);
  oDist=dist;
}`;
