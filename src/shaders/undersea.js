import { COMMON } from './common.js';
import { PROJECT_GLSL, WORLD_GLSL } from './world.js';
import { SEA_ICE_GLSL } from './sea-ice.js';
import { BIOME_GLSL } from './biome.js';
import { CUT_GLSL } from '../world/carving.js';

export const BED = `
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
out vec2 vCoast;
void main(){
  vec2 p=floor(uCamPos.xz*0.5)*2.0+aGrid;
  vec4 terrain=textureLod(uHeight,vec3((p-uClip[0].xy)*uClip[0].z,0),0.0);
  vWorld=vec3(p.x,terrain.r-cutDrop(p),p.y);
  vCoast=terrain.ba;
  gl_Position=project(vWorld-uCamPos);
}`;
const VENT_LIGHT = `
uniform vec4 uVent;
uniform float uWarmCoast;
uniform float uVentYaw;
vec3 hearth() {
  float c=cos(uVentYaw), s=sin(uVentYaw);
  return uVent.xyz + vec3(2.0*c+2.0*s, 12.0, 2.0*s-2.0*c)*uVent.w;
}
float ventGlow(vec3 p) {
  if (uVent.w < 0.01) return 0.0;
  vec3 from = p - hearth();
  return exp(-length(from) / (12.0*uVent.w)) * (0.86 + 0.14*sin(from.y*0.22-uTime*1.3));
}
`;
export const LIGHT = `
uniform vec3 uCamPos, uSunDir;
uniform float uTime, uNight;
${VENT_LIGHT}
// Snell's law (n=1.333) bends even a low dawn/sunset sun steeply downward underwater.
vec3 underwaterSun() {
  vec2 h = uSunDir.xz * 0.72;
  float y = sqrt(max(0.18, 1.0 - dot(h, h)));
  return normalize(vec3(h.x, y, h.y));
}
float goldenHour() {
  return smoothstep(0.45, 0.04, max(uSunDir.y, 0.0)) * smoothstep(-0.08, 0.06, uSunDir.y) * (1.0 - uNight);
}
// Bent sun focuses into moving networks across everything on the shallow shelf.
float caustic(vec3 p) {
  vec3 sun = underwaterSun();
  vec2 q=p.xz*1.17-p.y*sun.xz*0.36;
  q+=vec2(sin(q.y*0.90+uTime*0.68),sin(q.x*0.77-uTime*0.49))*0.79;
  float a=sin(q.x*1.51+q.y*0.23+uTime*0.73)+0.88*sin(q.y*1.58-q.x*0.27-uTime*0.49);
  float b=sin(q.y*1.32+q.x*0.76-uTime*0.56)+0.64*cos(q.x*1.47+uTime*0.38);
  float thin=min(abs(a),abs(b));
  return exp(-thin*thin*87.0)*(0.53+0.28*sin(p.z*0.27+sin(p.x*0.19)))*exp(min(0.0,p.y)*0.027)*(1.0-uNight*0.86);
}
vec3 waterLight(vec3 albedo,vec3 n,vec3 p,float glow) {
  float depth=max(-p.y,0.0);
  float sunUp=smoothstep(-0.08,0.18,uSunDir.y);
  float dayFactor=(1.0-uNight*0.82)*(0.25+0.75*sunUp);
  float daylight=exp(-depth*0.011)*dayFactor;
  // Exponentially decay ambient & directional floors below 120 m into true ink-black abyssal darkness.
  float abyss=exp(-max(0.0,depth-120.0)*0.016);
  vec3 sun=underwaterSun();
  float key=max(0.0,dot(n,sun));
  float lowSun=goldenHour();
  vec3 sunTint=mix(vec3(1.0,0.98,0.78),vec3(1.32,0.76,0.36),lowSun);
  vec3 shadow=mix(vec3(0.11,0.20,0.44)*abyss,vec3(0.24,0.41,0.54),daylight);
  shadow=max(shadow,vec3(0.0025,0.0055,0.013));
  vec3 light=shadow+(0.15*abyss+1.06*daylight)*key*sunTint;
  light+=caustic(p)*max(0.0,n.y*0.55+0.45)*mix(vec3(1.48,1.55,0.86),vec3(1.68,1.06,0.44),lowSun)*dayFactor;
  float hot = ventGlow(p);
  float firelight = max(0.0,dot(n,normalize(hearth()-p+vec3(0.0,0.01,0.0))));
  light += hot*(0.32+4.2*firelight)*vec3(1.68,0.50,0.15);
  float bioBoost=mix(1.0,1.45,1.0-abyss);
  return albedo*light+albedo*glow*bioBoost*(0.65+0.42*sin(p.x*2.0+p.z+uTime*0.9));
}`;
export const OCEAN_FLOOR_FS = `
${COMMON}
${LIGHT}
uniform float uPolar;
in vec3 vWorld;
in vec2 vCoast;
layout(location=0) out vec4 oColor; layout(location=1) out float oDist;
void main(){
  vec3 p=vWorld;
  vec3 n=normalize(cross(dFdx(p),dFdy(p))); if(n.y<0.0)n=-n;
  // World-space triplanar coordinates keep ledges detailed even where the floor is vertical.
  vec2 rockUV = abs(n.y)>0.76 ? p.xz : (abs(n.x)>abs(n.z)?p.zy:p.xy);
  float geology = fbm(rockUV*0.054,3);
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
  vec3 chalk=mix(sand,limestone,rock)*(0.91+0.11*gravel+0.065*grain)+shells*vec3(0.19,0.145,0.12);
  // Broken coral makes a bright carbonate apron on warm shelves, while the
  // exposed slopes retain dark rock fissures under the same directional light.
  float carbonate=uWarmCoast*(1.0-smoothstep(34.0,82.0,-p.y))*(1.0-rock);
  chalk=mix(chalk,vec3(0.91,0.82,0.60)*(0.83+0.13*ripple+0.12*fleck)+0.08*shells,carbonate*0.76);
  vec3 basalt=mix(vec3(0.026,0.031,0.061),vec3(0.18,0.135,0.17),clamp(0.37+0.17*strata+0.86*broken+0.25*fleck,0.0,1.0));
  basalt *= 0.82+0.13*gravel+0.10*grain;
  float shelfBand=sin(p.y*0.48+geology*3.4+broken*0.72)*0.5+0.5;
  // The opaque colour buffer's spare channel carries the local sound return.
  // Exposed bands and mineral seams take the leading edge of a click.
  float acoustic=mix(0.20+0.09*ripple,0.17+0.78*smoothstep(0.62,0.91,shelfBand),rock);
  basalt=mix(basalt,vec3(0.20,0.17,0.22),smoothstep(0.63,0.92,shelfBand)*smoothstep(-0.29,0.33,geology+0.2*fleck)*0.58);
  float algae=smoothstep(-0.10,0.28,geology+0.22*broad)*smoothstep(0.54,0.76,n.y);
  chalk=mix(chalk,chalk*vec3(0.49,0.84,0.57),algae*0.67);
  // Bedding at canyon scale carries the geology of the adjacent coast down the wall.
  // The same temperature and moisture samples travel with the rock across camera moves.
  float arid=1.0-smoothstep(0.38,0.52,vCoast.y);
  float redBeds=smoothstep(0.62,0.69,vCoast.x)*arid;
  float fans=smoothstep(0.37,0.48,vCoast.x)*(1.0-smoothstep(0.60,0.67,vCoast.x))*arid;
  if(deep>0.0 && max(redBeds,fans)>0.001) {
    float section=dot(p.xz,vec2(0.67,0.74));
    float lens=gnoise(vec2(section*0.014,p.y*0.023));
    float folded=p.y+dot(p.xz,vec2(0.105,-0.065))+18.0*lens+7.0*sin(section*0.015);
    float bedding=sin(folded*0.12+0.7*sin(folded*0.041)+geology*0.84+0.25*broken);
    float fineEdge=abs(fract(folded*0.067+0.09*geology)-0.5);
    float seam=(1.0-smoothstep(0.018,0.087+min(fwidth(folded)*0.036,0.10),fineEdge))
               *smoothstep(-0.16,0.45,lens+0.37*geology);
    float exposure=smoothstep(-0.55,0.14,lens+0.20*geology);
    float hardBeds=max(seam,smoothstep(0.53,0.92,bedding)*(0.40+0.60*exposure));
    acoustic=mix(acoustic,0.15+0.85*hardBeds,deep*max(redBeds,fans));
    vec3 umber=mix(vec3(0.12,0.058,0.069),vec3(0.49,0.235,0.159),smoothstep(-0.48,0.70,bedding));
    umber=mix(umber,vec3(0.64,0.51,0.35),seam*0.80);
    basalt=mix(basalt,umber*(0.81+0.32*broken+0.15*fleck),redBeds*(0.42+0.49*exposure));
    // Muddy gravity flows spread pale wedges across the canyon toes. The steep
    // exposed faces carry thinner inclined layers above the unconsolidated fan.
    float drape=smoothstep(0.24,0.85,n.y+0.18*geology);
    float ribbon=smoothstep(0.23,0.93,sin(folded*0.18+1.4*sin(p.y*0.046)+1.4*geology)+0.4*lens);
    vec3 mudstone=mix(vec3(0.057,0.082,0.104),vec3(0.23,0.32,0.32),0.14+0.52*ribbon+0.14*seam);
    vec3 silt=mix(vec3(0.22,0.28,0.27),vec3(0.51,0.53,0.43),0.5+0.36*bedding);
    basalt=mix(basalt,mix(mudstone,silt,drape)*(0.88+0.26*broken+0.11*gravel),fans*(0.41+0.51*exposure));
  }
  vec3 col=mix(chalk,basalt,deep);
  if(uPolar>0.0) {
    // Silt collects between the dark glacial erratics. Striations run through
    // the exposed rock in the direction the ice sheet once moved.
    float quartz=smoothstep(0.24,0.55,gravel+fleck*0.19);
    float scour=sin(dot(rockUV,vec2(1.73,3.48))+broad*2.2+broken*1.5);
    vec3 silt=mix(vec3(0.25,0.31,0.33),vec3(0.54,0.60,0.60),0.48+0.20*ripple+0.22*fleck);
    vec3 slate=mix(vec3(0.070,0.115,0.14),vec3(0.31,0.39,0.42),0.50+0.34*broken+0.11*scour);
    float moraine=clamp(rock*0.70+smoothstep(0.07,0.45,geology+0.43*broad),0.0,1.0);
    vec3 polarBed=mix(silt,slate,moraine)*(0.88+0.18*gravel)+quartz*vec3(0.10,0.13,0.14);
    col=mix(col,polarBed,uPolar*(1.0-0.62*deep));
  }
  float vein=exp(-abs(strata+broken*2.7+fleck*0.47)*18.0)*smoothstep(0.02,0.47,broad)*deep;
  vein*=smoothstep(0.02,0.24,geology)*smoothstep(0.10,0.72,broken+0.4);
  col=waterLight(col,n,p,0.0)+vein*vec3(0.041,0.34,0.38);
  oColor=vec4(col,max(acoustic,vein));oDist=length(p-uCamPos);
}`;
// uKind: static rock, fan, plates, kelp, lantern, fish, manta, jelly, tube sponge.
export const REEF_VS = `${BED}
uniform int uKind;
uniform float uTime;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aPaint;
layout(location=2) in vec4 aPlace;
layout(location=3) in vec4 aShape;
layout(location=4) in vec3 aNormal;
out vec3 vSkinNormal;
out vec3 vWorld;
out vec4 vPaint;
out vec4 vJelly;
void main(){
  float k=aPlace.w,turn=aShape.x,phase=aShape.y,age=uTime+phase;
  vec3 p=aPos, base=aPlace.xyz, skinNormal=aNormal;
  if(uKind<=4 || (uKind>=8 && uKind<=13)){
    base.y=uKind==0 && aPlace.y<0.0 ? aPlace.y : bed(base.xz);
    if(uKind==3){p.x+=p.y*0.072*sin(p.y*0.57+age*0.92);p.z+=p.y*0.08*cos(p.y*0.43+age*0.7);}
    if(uKind==13){
      p.x+=p.y*0.12*sin(age*0.67+p.y*0.46);
      p.z+=p.y*0.09*cos(age*0.74+p.x*0.20);
    }
    if(uKind==9 || uKind==10) {
      p.x += p.y*0.078*sin(p.y*0.69+age*0.82);
      p.z += p.y*0.067*cos(p.y*0.48+age*0.65);
    }
    if(uKind==1||uKind==4)p.z+=p.y*p.y*0.022*sin(age*0.85+p.x);
   }else if(uKind==6){
    float travel=uTime*0.045+aShape.z;
    base+=vec3(cos(travel)*32.0,sin(travel*1.3+phase)*1.1,sin(travel)*32.0);
    base.y=max(base.y,bed(base.xz)+2.4);
    turn=travel;
    // The wave runs out from each shoulder and lags aft through its flexible membrane.
    float w=abs(p.x), span=clamp((w-.61)/4.54,0.0,1.0);
    float lag=clamp((1.35-p.z)*.24,0.0,.90);
    float beat=age*1.69+.11*sin(age*.51)-w*.34-lag, amplitude=1.56*pow(span,1.47);
    p.y+=amplitude*sin(beat);
    float dx=sign(p.x)*(.5051*pow(span,.47)*sin(beat)-amplitude*.34*cos(beat));
    float dz=lag>0.0 && lag<.90 ? amplitude*.24*cos(beat) : 0.0;
    skinNormal.xz-=skinNormal.y*vec2(dx,dz);
    float lobe=smoothstep(1.51,2.58,p.z)*(1.0-smoothstep(1.18,1.6,w));
    p.x+=sign(p.x)*.092*sin(age*.73+.26*sign(p.x))*lobe;
    p.y+=.074*cos(age*.73+.26*sign(p.x))*lobe;
    float tail=smoothstep(2.24,5.35,-p.z)*(1.0-smoothstep(.12,.55,w));
    p.x+=.22*tail*sin(age*.83+p.z*.70);
    p.y+=.083*tail*cos(age*1.04+p.z*.55);
    float bank=.055+.042*sin(travel*2.0+phase);
    mat2 lean=mat2(cos(bank),sin(bank),-sin(bank),cos(bank));
    p.xy=lean*p.xy;skinNormal.xy=lean*skinNormal.xy;
  }else if(uKind==7){
    base+=vec3(sin(age*0.19)*1.9,0.7*sin(age*0.57),cos(age*0.17)*1.4);
    float pulse=pow(0.5+0.5*sin(age*1.68),3.0);
    p.xz*=1.04-0.21*pulse;
    p.x+=max(-p.y,0.0)*0.20*sin(age*1.45+p.y*1.6);
    p.y*=0.96+0.18*pulse;base.y+=0.33*pulse;
    base.y=max(base.y,bed(base.xz)+3.2*k);
  }
  float c=cos(turn),s=sin(turn);
  vWorld=base+vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z)*k;
  if(uKind==0 && aPlace.y<0.0 && aPos.y<aShape.z) {
    vWorld.y+=(bed(vWorld.xz)-base.y)*(1.0-smoothstep(0.0,aShape.z,aPos.y));
  }
  // Seat rooted flora and boulders into local terrain slopes so steep walls never show floating plinths.
  if((uKind>=1 && uKind<=4) || (uKind>=8 && uKind<=13)) {
    float localDrop=clamp(bed(vWorld.xz)-base.y,-4.5,2.5);
    float seat=(uKind==2 || uKind==10 || uKind==11 || uKind==12)
      ? 1.0
      : (1.0-smoothstep(0.0,2.8,max(0.0,aPos.y)));
    vWorld.y+=localDrop*seat;
  }
  vSkinNormal=vec3(c*skinNormal.x-s*skinNormal.z,skinNormal.y,s*skinNormal.x+c*skinNormal.z);
  vPaint=aPaint;
  vJelly=vec4(aPos,aShape.y);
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
uniform float uPolar;
in vec3 vWorld;in vec4 vPaint;in vec3 vSkinNormal;in vec4 vJelly;
layout(location=0) out vec4 oColor; layout(location=1) out float oDist;
void main(){
  vec3 n=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
  // Use smooth vertex normals on curved arches, chimneys, fossil ribs, corals, sponges, and mantas.
  if(uKind==0 || uKind==1 || uKind==2 || uKind==4 || uKind==6 || uKind==8 || uKind==9 || uKind==11){
    float nl=length(vSkinNormal);
    if(nl>0.001){n=vSkinNormal/nl;if(dot(n,uCamPos-vWorld)<0.0)n=-n;}
  }
  vec3 col=vPaint.rgb;
  if(uKind==0){
    float mottled=gnoise(vWorld.xz*0.68+vWorld.y*0.49), grain=gnoise(vWorld.xz*3.3+vWorld.y*2.3);
    float band=sin(vWorld.y*2.2+mottled*1.4+grain*0.23);
    col*=0.84+0.22*band+0.22*mottled+0.13*grain;
    if(vPaint.r<vPaint.g*1.22)col=mix(col,vec3(0.062,0.20,0.135),smoothstep(0.13,0.68,mottled+n.y*0.24)*0.60);
    if(uPolar>0.0 && vPaint.r<vPaint.g*1.45) {
      float pale=dot(col,vec3(0.20,0.60,0.20))*(0.88+0.23*grain);
      col=mix(col,vec3(pale*0.77,pale*0.97,pale*1.12),uPolar*0.86);
    }
  }
  if(uKind==8){
    vec2 uv=abs(n.y)>0.65?vWorld.xz:vec2(vWorld.x+vWorld.z,vWorld.y);
    float pore=gnoise(uv*18.0)*0.7+gnoise(uv*39.0)*0.3;
    col*=0.80+0.32*smoothstep(-0.25,0.27,pore);
  }
  if(uKind==2){float ribs=sin(vWorld.y*26.0+vWorld.x*2.6+vWorld.z*3.2);col*=0.90+0.10*ribs;}
  if(uKind==12) {
    float grain=gnoise(vWorld.xz*5.0+vWorld.y);
    float seam=abs(sin(vWorld.x*2.4+vWorld.z*1.62+vWorld.y*5.4+0.46*gnoise(vWorld.xz)));
    col*=0.77+0.21*grain+0.11*smoothstep(0.14,0.64,seam);
    col+=vec3(0.13,0.16,0.15)*(1.0-smoothstep(0.018,0.12,seam))*smoothstep(0.0,0.61,n.y);
  }
  if(uKind==11 && vPaint.a < -0.5) {
    // Meandering paired walls surround dark tissue valleys on a brain coral.
    vec3 q=vWorld*7.4;
    float warp=gnoise(q.xz*0.31+q.y*0.28);
    float labyrinth=sin(q.x*1.9+2.4*sin(q.z*0.67+0.23*q.y)+4.8*warp+2.2*sin(q.y*0.74+q.z*0.63));
    float ridge=smoothstep(0.10,0.50,abs(labyrinth))*(1.0-smoothstep(0.65,0.96,abs(labyrinth)));
    float visible=1.0-smoothstep(0.14,0.55,fwidth(labyrinth));
    col*=mix(0.95,0.76+0.32*ridge+0.14*max(n.y,0.0),visible);
  } else if(uKind==11) {
    // Close up, each polyp sits inside a raised limestone cup. Let the pattern
    // disappear as it becomes subpixel on the far side of the shelf.
    vec2 uv=abs(n.y)>0.65?vWorld.xz:(abs(n.x)>abs(n.z)?vWorld.zy:vWorld.xy);
    vec2 q=uv*10.0;
    q+=vec2(0.53*sin(q.y*0.53),0.38*sin(q.x*0.62));
    q.x+=0.5*mod(floor(q.y),2.0);
    vec2 centre=0.5+0.29*(hash22(ivec2(floor(q)),374u)-0.5);
    float r=length((fract(q)-centre)*vec2(0.94,1.16));
    float rim=smoothstep(0.12,0.20,r)*(1.0-smoothstep(0.23,0.35,r));
    float mouth=1.0-smoothstep(0.05,0.17,r);
    float visible=1.0-smoothstep(0.14,0.53,length(fwidth(uv))*10.0);
    float living=gnoise(uv*2.6);
    col*=0.97+0.13*living+visible*(0.17*rim-0.26*mouth);
    col+=visible*rim*vec3(0.068,0.045,0.025);
  }
  if(uKind==6 && vJelly.y<-.075 && vJelly.z<-.26){
    // A manta's ventral spot map is individual and stays fixed to its body as it banks.
    vec2 q=vec2(vJelly.x*4.3+.28*sin(vJelly.z*2.4),vJelly.z*3.6+.13*cos(vJelly.x*3.1));
    ivec2 cell=ivec2(floor(q));
    uint seed=uint(vJelly.w*1891.)+193u;
    vec2 rnd=hash22(cell,seed), uv=fract(q)-mix(vec2(.27),vec2(.73),rnd);
    float radius=.10+.18*hash12(cell,seed+1u);
    float ink=(1.-smoothstep(radius-.032,radius+.032,length(uv*vec2(1.,.85))))*smoothstep(.38,.62,rnd.y);
    float zone=(1.-smoothstep(.96,1.51,abs(vJelly.x)))*smoothstep(-1.84,-1.49,vJelly.z)*(1.-smoothstep(-.6,-.27,vJelly.z));
    col=mix(col,vec3(.054,.083,.092),.91*zone*ink);
  }
  vec3 light=waterLight(col,n,vWorld,uKind==6 ? 0.0 : max(0.0,vPaint.a));
  if(uKind==6){
    vec3 eye=normalize(uCamPos-vWorld),halfVec=normalize(eye+underwaterSun());
    float sun=(1.-.85*uNight)*exp(min(vWorld.y,0.)*.023)*smoothstep(-0.08,0.18,uSunDir.y);
    float facing=max(dot(eye,n),0.), sky=smoothstep(-.2,.82,reflect(-eye,n).y);
    float rough=clamp(vPaint.a,.1,.62), highlights=max(dot(n,halfVec),0.);
    float wet=.021+.30*pow(1.-facing,3.8);
    vec3 specTint=mix(vec3(1.09,1.20,1.12),vec3(1.42,0.96,0.55),goldenHour());
    light+=sun*(vec3(.29,.54,.66)*wet*sky+specTint*.18*pow(highlights,2./(rough*rough+.008)));
  }
  oColor=vec4(light,1.0);oDist=length(vWorld-uCamPos);
}`;

// The call leaves the dolphin at a point in the world. Measure each visible
// return in metres from that point, even as the listener swims on.
export const ECHO_GLSL = `
uniform vec4 uEcho;          // camera-relative source, then radius (negative while quiet)
uniform float uEchoStrength;
vec3 echoLight(vec3 relativePoint, float widthScale) {
  float range = length(relativePoint - uEcho.xyz);
  float lag = uEcho.w - range;
  float width = (0.9 + range * 0.008) * widthScale;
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
${BIOME_GLSL}
${WORLD_GLSL}
${SEA_ICE_GLSL}
${ECHO_GLSL}
uniform vec3 uCamRight,uCamUp,uCamFwd,uCamPos,uSunDir;
uniform float uPolar, uSilt, uOchre, uDeepSuspension;
uniform vec2 uTan,uJitter;
uniform float uTime,uNight;
uniform vec4 uDeepEye; // world x, world z, open (0..1), attention (0..1)
uniform float uDeepEyeY;
${VENT_LIGHT}
uniform sampler2D uColor,uDist,uSurfaceSky;
uniform sampler2DArrayShadow uReefShadow;
uniform mat4 uReefLight;
in vec2 vUv;
layout(location=0) out vec4 oColor;layout(location=1) out float oDist;
float reflectedBed(vec2 p) {
  return textureLod(uHeight,vec3((p-uClip[0].xy)*uClip[0].z,0.0),0.0).x;
}
vec3 iceAt(vec2 p,float distanceToEye) {
  vec4 land=terrainAt(p,finestLod(p));
  float frost=1.0-smoothstep(0.25,0.35,land.z);
  return vec3(seaIce(p,max(0.0,-land.x),frost,distanceToEye),frost);
}

// Flattened air inclusions, trapped as successive layers froze. A little
// parallax under the upper layer gives the floes a visible thickness.
float iceBubbles(vec2 p) {
  vec2 cell=floor(p);
  vec2 q=(fract(p)-0.17-0.66*hash22(ivec2(cell),177u))*vec2(1.0,1.7);
  float r=0.028+0.09*hash12(ivec2(cell),173u);
  float dist=length(q),width=max(fwidth(dist),0.008);
  float edge=1.0-smoothstep(width,2.4*width,abs(dist-r));
  return edge*smoothstep(0.0,0.065,-q.y+0.015)*(1.0-smoothstep(0.03,0.16,width))*
         smoothstep(0.28,0.82,hash12(ivec2(cell),621u));
}
vec3 underIce(vec2 p,vec3 rd,float edge,float toward) {
  vec2 uv=p+rd.xz/max(0.26,rd.y)*0.45;
  float cloud=fbm(uv*0.15,4);
  vec2 grain=mat2(0.87,-0.49,0.49,0.87)*uv;
  float ridges=gnoise(grain*vec2(0.15,0.81)+cloud*0.75);
  float brine=gnoise(grain*vec2(0.56,3.8)+ridges*0.44);
  float fringe=1.0-smoothstep(0.10,0.26,edge);
  float thin=smoothstep(-0.32,0.42,cloud+0.20*ridges+0.19*fringe);
  vec3 core=mix(vec3(0.042,0.18,0.27),vec3(0.41,0.61,0.64),thin);
  core+=vec3(0.041,0.086,0.091)*smoothstep(0.08,0.52,brine+ridges*0.64);
  // Brine drained through hairline fractures. Dark channels split and rejoin,
  // with a silvery crystalline lip on the side toward the incoming daylight.
  vec2 warp=uv+2.5*vec2(gnoise(uv*0.18),gnoise(uv*0.16+8.0));
  float fault=gnoise(warp*vec2(0.17,0.41))+0.14*gnoise(warp*1.08);
  float cracks=(1.0-smoothstep(0.003,0.020,abs(fault)))*smoothstep(-0.08,0.28,cloud+ridges*0.34);
  core*=1.0-0.39*cracks;
  core+=vec3(0.11,0.15,0.14)*(1.0-smoothstep(0.005,0.024,abs(fault-0.024)))*thin;
  core+=vec3(0.36,0.56,0.53)*(0.14+0.86*thin)*pow(toward,4.0);
  core+=vec3(0.30,0.46,0.46)*(iceBubbles(p*1.65)*0.62+iceBubbles(uv*4.3)*0.38);
  float rim=fringe*(0.72+0.28*ridges);
  core=mix(core,vec3(0.22,0.53,0.60)+thin*vec3(0.31,0.34,0.30),rim*0.68);
  return core*(1.0-0.94*uNight);
}
// Distant sky seen through the interface is compressed into Snell's window.
// The mountain skyline uses the game's own coarse terrain around the swimmer.
vec3 skyWindow(vec3 ray, vec2 surface, float incidence, float blur) {
  vec2 xz=ray.xz/max(0.001,abs(ray.x)+max(0.0,ray.y)+abs(ray.z));
  vec2 uv=0.5+0.5*vec2(xz.x+xz.y,xz.y-xz.x);
  vec3 air=textureLod(uSurfaceSky,uv,blur).rgb;
  if(ray.y<0.48) {
    float skyline=-0.012;
    vec2 azimuth=ray.xz/max(0.001,length(ray.xz));
    float reach=410.0;
    for(int i=0;i<8;i++){
      int level=min(5,1+i/2);
      vec2 uv=(surface+azimuth*reach-uClip[level].xy)*uClip[level].z;
      float h=textureLod(uHeight,vec3(uv,float(level)),0.0).r;
      skyline=max(skyline,h/reach);
      reach*=1.63;
    }
    float slope=ray.y/max(0.12,length(ray.xz));
    float warmth=exp(-abs(uSunDir.y)*3.4);
    vec3 shore=mix(vec3(0.12,0.24,0.26),vec3(0.44,0.47,0.39),incidence*warmth)*(1.0-0.97*uNight);
    air=mix(shore,air,smoothstep(skyline-0.012,skyline+0.012,slope));
  }
  return air;
}
vec3 surfaceMirror(vec3 hit,vec3 reflection,float chop) {
  float down=max(0.045,-reflection.y);
  float bedDepth=-reflectedBed(hit.xz);
  vec3 marine=mix(vec3(0.026,0.103,0.13),vec3(0.13,0.27,0.23),down);
  // A reflection past the reef sees the blue water below the wave. The bed
  // contributes less as the reflected ray crosses the shelf break.
  vec3 openWater=mix(vec3(0.018,0.120,0.184),vec3(0.003,0.036,0.079),down);
  marine=mix(marine,openWater,smoothstep(38.0,165.0,bedDepth));
  // Intersect the reflected ray with the local floor. At long range the return
  // is swallowed by the same water column, with no hard cutoff on the horizon.
  float dist=clamp(bedDepth/down,0.5,225.0);
  for(int i=0;i<2;i++){
    float nextDist=clamp(-reflectedBed(hit.xz+reflection.xz*dist)/down,0.5,225.0);
    dist=mix(dist,nextDist,0.72);
  }
  vec2 bedPos=hit.xz+reflection.xz*dist;
  float h=reflectedBed(bedPos);
  float sand=gnoise(bedPos*0.083)*0.43+gnoise(bedPos*0.023)*0.47;
  float kelp=smoothstep(-0.12,0.34,sand+0.22*sin(bedPos.y*0.13));
  float rocks=smoothstep(0.18,0.68,abs(reflectedBed(bedPos+vec2(1.9,0.0))-h));
  vec3 bottom=mix(vec3(0.71,0.60,0.35),vec3(0.087,0.24,0.114),max(kelp,rocks));
  bottom*=0.78+0.25*sand+0.14*chop;
  return mix(marine,bottom,exp(-dist*0.029))*(1.0-uNight*0.76);
}

// Shelf water carries fine sediment down a slope. Some settles at its toe;
// some spreads sideways at a density boundary. Read the folds of the actual bed
// beneath each sample, so the veil clings to a bank and thins over open water.
struct Suspension {
  vec3 height;    // Signed height in layer half-widths.
  vec3 load;      // Inverse scattering length, per metre.
};
Suspension suspensionAt(vec3 p) {
  vec2 uv=(p.xz-uClip[3].xy)*uClip[3].z;
  vec2 across=vec2(89.0,39.0)*uClip[3].z;
  float floor=textureLod(uHeight,vec3(uv,3.0),0.0).r;
  float left=textureLod(uHeight,vec3(uv-across,3.0),0.0).r;
  float right=textureLod(uHeight,vec3(uv+across,3.0),0.0).r;
  float channel=min(floor,min(left,right));
  float relief=clamp(max(left,right)-channel,0.0,650.0);
  float bank=smoothstep(64.0,410.0,relief);
  // The density break at a basin rim spills towards deeper water. Use the
  // broader bathymetry here; a flat basin interior contributes little sediment.
  float inflow=0.0;
  if(bank<0.98) {
    vec2 rim=vec2(310.0,258.0)*uClip[3].z;
    vec2 crossRim=vec2(-rim.y,rim.x);
    float high=max(textureLod(uHeight,vec3(uv+rim,3.0),0.0).r,
                   textureLod(uHeight,vec3(uv-rim,3.0),0.0).r);
    high=max(high,max(textureLod(uHeight,vec3(uv+crossRim,3.0),0.0).r,
                      textureLod(uHeight,vec3(uv-crossRim,3.0),0.0).r));
    inflow=(1.0-bank)*smoothstep(60.0,340.0,high-floor);
  }
  float phase=float(uSeed%257u)*0.63;
  vec2 q=p.xz+vec2(-0.11,0.052)*uTime;
  float bend=sin(dot(q,vec2(0.0061,0.0032))+phase+0.85*sin(q.y*0.0087-phase));
  float fold=sin(dot(q,vec2(-0.014,0.008))+phase+1.9*bend);
  float current=sin(dot(q,vec2(0.032,0.019))+fold*1.7+bend*0.9);
  float plume=0.085+0.915*smoothstep(-0.55,0.73,fold+0.62*current);
  float broad=0.5*(floor+channel);
  vec3 level=vec3(-120.0+0.15*broad+24.0*bend+7.0*fold+29.0*inflow,
                  -225.0-34.0*uSilt+0.22*broad-21.0*bend+14.0*fold+3.0*current,
                  channel+25.0+0.18*relief+8.0*fold);
  Suspension s;
  s.height=(p.y-level)/vec3(5.5+3.5*bank,7.0+4.0*bank,11.0+5.0*bank);
  s.load=vec3(0.0013+0.0022*bank+0.0036*inflow,0.00035+0.0034*bank,0.0035*bank);
  s.load*=vec3(0.32+0.68*plume,plume,0.33+0.67*plume);
  return s;
}

// Integrate the bell-shaped vertical profile along each segment. Sampling
// density only at its midpoint would make thin layers jump while swimming.
vec3 meanDensity(vec3 a,vec3 b) {
  vec3 fa=a*inversesqrt(1.0+a*a), fb=b*inversesqrt(1.0+b*b);
  vec3 mid=0.5*(a+b), d=b-a;
  vec3 invWidth=inversesqrt(1.0+mid*mid);
  return mix((fb-fa)/max(abs(d),vec3(0.001))*sign(d),invWidth*invWidth*invWidth,lessThan(abs(d),vec3(0.015)));
}
vec3 deepWaterLight(vec3 rd,float dist,vec3 behind) {
  float reach=min(dist,395.0);
  Suspension nearState=suspensionAt(uCamPos);
  vec3 optical=vec3(0.0);
  float start=0.0;
  for(int i=0;i<5;i++) {
    float u=float(i+1)/5.0;
    float end=reach*u*(0.36+0.64*u);
    Suspension farState=suspensionAt(uCamPos+rd*end);
    float path=(end-start)*exp(-0.0028*(start+end)*0.5);
    optical+=path*meanDensity(nearState.height,farState.height)*(nearState.load+farState.load)*0.5;
    start=end;
    nearState=farState;
  }
  float total=dot(optical,vec3(1));
  vec3 dust=mix(vec3(0.033,0.092,0.106),vec3(0.083,0.148,0.111),uSilt);
  dust=mix(dust,vec3(0.106,0.090,0.072),uOchre);
  vec3 source=(vec3(0.051,0.146,0.194)*optical.x+dust*optical.y+dust*0.84*optical.z)/max(0.00001,total);
  source*=1.0-0.65*smoothstep(560.0,1070.0,-uCamPos.y);
  source*=1.0-0.18*uNight;
  return mix(behind,source,1.0-exp(-total));
}
// Act II's colossal abyssal Deep Eye opening in the dark trench floor below,
// faintly bioluminescent on its own and blazing vividly when struck by uEcho.
vec3 deepEyeGlow(vec3 rd, float dist, bool opaqueHit, float signedDist) {
  float open = clamp(uDeepEye.z, 0.0, 1.0);
  if (open <= 0.001) return vec3(0.0);
  float attn = clamp(uDeepEye.w, 0.0, 1.0);
  vec3 eyePos = vec3(uDeepEye.x, uDeepEyeY, uDeepEye.y);
  vec3 glow = vec3(0.0);

  // Subtle upward bioluminescent gaze column rising through the ink-black trench.
  vec3 toEye = eyePos + vec3(0.0, 18.0, 0.0) - uCamPos;
  float along = dot(toEye, rd);
  float nearest = clamp(along, 0.0, dist);
  float across = length(toEye - rd * nearest);
  float haze = exp(-across / (28.0 + 16.0 * open)) * smoothstep(-24.0, 18.0, along) * exp(-nearest / 220.0);
  vec3 auraCol = mix(vec3(0.022, 0.14, 0.15), vec3(0.07, 0.26, 0.21), attn);
  glow += auraCol * haze * open * 0.44;

  // Screen-space surface normal computed in uniform control flow (GLSL ES 3.00 §8.8).
  vec3 hitRel = rd * min(dist, 500.0);
  vec3 surfCross = cross(dFdx(hitRel), dFdy(hitRel));
  float surfLen = length(surfCross);
  vec3 surfN = surfLen > 1e-6 ? surfCross / surfLen : vec3(0.0, 1.0, 0.0);
  if (dot(surfN, rd) > 0.0) surfN = -surfN;

  // Never paint the seabed eye onto the hero dolphin (signedDist <= 0.0).
  if (signedDist <= 0.0) return glow;

  // Colossal almond eye opening directly on upward-facing seabed near the trench floor.
  vec3 surfaceP = uCamPos + rd * dist;
  float hitDist = dist;
  float mask = 0.0;
  if (opaqueHit) {
    vec2 eyeDelta = surfaceP.xz - uDeepEye.xy;
    float propReject = smoothstep(0.12, 0.32, surfN.y);
    if (propReject > 0.001 && dot(eyeDelta, eyeDelta) < 46.0 * 46.0 * 1.44) {
      float bedLod = finestLod(surfaceP.xz);
      float bedHere = terrainAt(surfaceP.xz, bedLod).x;
      float bedTol = clamp(0.35 + dist * 0.015, 0.35, 4.5);
      float bedMask = 1.0 - smoothstep(bedTol * 0.45, bedTol, abs(surfaceP.y - bedHere));
      float heightMask = exp(-pow((surfaceP.y - uDeepEyeY) / 14.0, 2.0));
      if (bedMask * heightMask > 0.001) {
        // Use smooth bilinear seabed height gradient instead of flat-shaded floor triangle normals
        // so steep trench slopes fade cleanly without sawtooth triangle facets.
        float eps = 8.0;
        float hx = terrainAt(surfaceP.xz + vec2(eps, 0.0), bedLod).x - terrainAt(surfaceP.xz - vec2(eps, 0.0), bedLod).x;
        float hz = terrainAt(surfaceP.xz + vec2(0.0, eps), bedLod).x - terrainAt(surfaceP.xz - vec2(0.0, eps), bedLod).x;
        float bedNy = inversesqrt(1.0 + (hx * hx + hz * hz) / (4.0 * eps * eps));
        float upMask = smoothstep(0.50, 0.80, bedNy) * propReject;
        mask = upMask * bedMask * heightMask;
      }
    }
  }
  // Smooth water-column fallback when looking down into an abyssal trench deeper than uDeepEyeY.
  if (mask < 0.99 && rd.y < -0.06 && uCamPos.y > uDeepEyeY) {
    float tPlane = (uDeepEyeY - uCamPos.y) / rd.y;
    if (tPlane > 0.0 && tPlane < dist && tPlane < 340.0) {
      vec3 planeP = uCamPos + rd * tPlane;
      float planeBed = terrainAt(planeP.xz, finestLod(planeP.xz)).x;
      float clearRock = smoothstep(planeBed + 1.5, planeBed + 10.0, uDeepEyeY);
      float clearHit = opaqueHit ? smoothstep(1.5, 10.0, dist - tPlane) : 1.0;
      float planeMask = smoothstep(-0.06, -0.22, rd.y) * smoothstep(340.0, 210.0, tPlane) * clearRock * clearHit;
      if (planeMask > mask) {
        surfaceP = planeP;
        hitDist = tPlane;
        mask = planeMask;
      }
    }
  }
  if (mask > 0.001) {
    vec2 d = surfaceP.xz - uDeepEye.xy;
    float R = 46.0;
    if (dot(d, d) < R * R * 1.44) {
      vec2 q = d / R;
      float lidY = max(0.0, 1.0 - q.x * q.x) * (0.46 * open);
      float inEye = (1.0 - smoothstep(lidY - 0.055, lidY + 0.025, abs(q.y))) * smoothstep(1.02, 0.90, abs(q.x));
      float rim = exp(-pow((abs(q.y) - lidY) / 0.055, 2.0)) * smoothstep(1.04, 0.82, abs(q.x));

      vec2 track = uCamPos.xz - uDeepEye.xy;
      float tLen = length(track);
      vec2 gazeShift = (tLen > 0.1 ? track / tLen : vec2(0.0)) * min(tLen / 180.0, 1.0) * 0.18 * (0.35 + 0.65 * attn);
      vec2 iq = (q - gazeShift) * vec2(1.0, 1.08);
      float r = length(iq);
      float ang = atan(iq.y, iq.x);
      float fibres = 0.5 + 0.5 * cos(ang * 34.0 + 2.4 * gnoise(iq * 7.0 + uTime * 0.12) + sin(r * 18.0 - uTime * 0.6));
      float pulse = 0.78 + 0.22 * sin(uTime * 0.85 - r * 5.0);

      float irisRing = smoothstep(0.14, 0.22, r) * (1.0 - smoothstep(0.42, 0.50, r));
      float outerIris = exp(-pow((r - 0.44) / 0.05, 2.0));
      float slitW = mix(0.11, 0.055, attn);
      float slitR = length(vec2(iq.x / slitW, iq.y / 0.26));
      float slit = 1.0 - smoothstep(0.0, 0.035, slitR - 1.0);
      float pupilRim = exp(-pow((slitR - 1.0) / 0.14, 2.0));

      vec3 sclera = vec3(0.014, 0.052, 0.064) * (0.65 + 0.35 * gnoise(q * 6.0 + uTime * 0.06));
      vec3 irisCol = mix(vec3(0.04, 0.46, 0.44), vec3(0.42, 0.94, 0.70), fibres * (0.45 + 0.55 * attn));
      irisCol = mix(irisCol, vec3(0.92, 0.74, 0.32), outerIris * 0.48 * attn);
      vec3 eyeCol = sclera * (1.0 - irisRing) + irisCol * irisRing * (0.62 + 0.78 * pulse);
      eyeCol += vec3(0.32, 0.96, 0.82) * pupilRim * (0.55 + 0.65 * attn);
      eyeCol *= (1.0 - 0.94 * slit);

      float distFade = exp(-hitDist * 0.0042);
      glow += (eyeCol * inEye + vec3(0.09, 0.38, 0.40) * rim * (0.45 + 0.55 * attn)) * open * distFade * mask;

      if (uEcho.w >= 0.0) {
        vec3 echoHit = echoLight(surfaceP - uCamPos, 2.4);
        float echoMask = inEye * (0.95 + 2.6 * irisRing + 2.0 * pupilRim) + rim * 2.2;
        glow += echoHit * echoMask * open * mask * (0.45 + 0.55 * distFade);
      }
    }
  }
  return glow;
}
void main(){
  vec2 ndc=vUv*2.0-1.0-uJitter;
  vec3 rd=normalize(uCamFwd+uCamRight*ndc.x*uTan.x+uCamUp*ndc.y*uTan.y);
  float depth=max(0.05,-uCamPos.y), deep=smoothstep(38.0,210.0,depth);
  float abyssCol=exp(-max(0.0,depth-130.0)*0.012);
  float signedDist=texture(uDist,vUv).r, dist=abs(signedDist);
  float ceiling=rd.y>0.003?depth/rd.y:1e7;
  bool heroAir = signedDist < 0.0 && dist >= ceiling && dist < 1000.0;
  bool opaqueHit=dist<ceiling;
  bool reefReturn = signedDist > 0.0 && dist < ceiling && dist < 1000.0;
  float up=smoothstep(-0.7,0.8,rd.y);
  // The ceiling of the ocean is brightest toward the refracted sun. The light
  // narrows into an aquamarine window as the last warm wavelengths fall away.
  vec2 sunH=uSunDir.xz*0.72;
  vec3 waterSun=normalize(vec3(sunH.x,sqrt(max(0.18,1.0-dot(sunH,sunH))),sunH.y));
  float lowSun=smoothstep(0.45,0.04,max(uSunDir.y,0.0))*smoothstep(-0.08,0.06,uSunDir.y)*(1.0-uNight);
  float toward=max(dot(rd,waterSun),0.0);
  float twilight=smoothstep(40.0,140.0,depth)*(1.0-smoothstep(165.0,320.0,depth));
  vec3 shallow=mix(vec3(0.002,0.036,0.077),vec3(0.033,0.40,0.53),up);
  shallow+=mix(vec3(0.095,0.22,0.16),vec3(0.28,0.16,0.07),lowSun)*pow(toward,5.0);
  shallow=mix(shallow,shallow*vec3(0.76,1.15,0.90)+vec3(0.006,0.022,0.004)*up,
    uWarmCoast*(1.0-smoothstep(35.0,95.0,depth)));
  vec3 dark=mix(vec3(0.0014,0.0025,0.010),vec3(0.0065,0.038,0.065),up)*abyssCol;
  dark=max(dark,vec3(0.0004,0.0010,0.0030));
  // Fine suspended silt scatters blue-green light into the distant water.
  // The far bend separates from the darker walls as the path ahead opens up.
  dark+=vec3(0.002,0.024,0.025)*uSilt*(0.30+0.70*up)*(0.22+0.78*abyssCol);
  vec3 water=mix(shallow*(1.0-uNight*0.77),dark,deep);
  water=mix(water,mix(vec3(0.006,0.042,0.086),vec3(0.09,0.32,0.42),up)*(1.0-uNight*0.85),
            uPolar*(1.0-deep)*0.84);
  water+=vec3(0.0025,0.06,0.091)*twilight*pow(toward,2.0);
  // Once light has scattered many times, only its broad blue bearing remains.
  // This fills the column in front of distant terrain as well as the open sea.
  float daylight=smoothstep(-0.10,0.20,uSunDir.y)*(1.0-uNight);
  float downwelling=smoothstep(24.0,112.0,depth)*exp(-0.0050*depth)*mix(0.35,1.0,abyssCol)*daylight;
  water+=vec3(0.005,0.079,0.152)*downwelling*up*pow(toward,4.0);
  vec4 opaque=texture(uColor,vUv);
  vec3 lit=opaque.rgb;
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
  // Extinction of an image is faster than absorption of blue light. Angular
  // scattering first softens distinct cloud banks, then erases the wave facets,
  // Snell rim and the surface image altogether. Oblique paths lose detail first.
  float scatteredPath=0.0, surfaceDetail=0.0;
  float heroSignedDist = signedDist;
  if (!opaqueHit) {
    scatteredPath=max(0.0,ceiling-18.0)*(1.0+0.32*uSilt);
    surfaceDetail=exp(-0.022*scatteredPath)*(1.0-smoothstep(137.0,207.0,scatteredPath));
    lit=water;
    dist=ceiling;
    signedDist=ceiling;
  }
  if (!opaqueHit && surfaceDetail>0.0) {
    // Seen from below, the surface is a silver mirror outside Snell's window.
    vec2 p=uCamPos.xz+rd.xz*ceiling;
    float a=sin(p.x*0.43+p.y*0.19+uTime*1.03+sin(p.y*0.37-uTime*0.62));
    float b=sin(p.y*0.63-p.x*0.20-uTime*0.82+1.4*sin(p.x*0.30+uTime*0.6));
    float c=sin(p.x*1.42-p.y*0.73+uTime*1.62+b+a);
    float footprint=fwidth(p.x)+fwidth(p.y);
    vec2 wind=vec2(uTime*0.29,-uTime*0.18);
    vec3 swell=noised(p*0.094+wind*0.21), chop=noised(p*0.66-wind*0.72);
    float wrinkle=1.0-smoothstep(0.11,0.83,footprint);
    vec2 slope=vec2(a*0.033+b*0.023,b*0.042+c*0.021)+swell.yz*0.046+chop.yz*(0.039*wrinkle);
    vec3 normal=normalize(vec3(slope.x,1.0,slope.y));
    vec3 upward=vec3(p.x,0,p.y);
    float incidence=clamp(dot(rd,normal),0.0,1.0);
    const float eta=1.333;
    float discriminant=1.0-eta*eta*(1.0-incidence*incidence);
    vec3 bounce=reflect(rd,normal);
    vec3 mirror=surfaceMirror(upward,bounce,chop.x);
    vec3 airRay=normalize(eta*rd-(eta*incidence-sqrt(max(0.00001,discriminant)))*normal);
    float threshold=max(0.012,min(fwidth(discriminant),0.12));
    float through=smoothstep(-threshold,threshold,discriminant);
    // From water to air the reflectance rises sharply at the critical angle.
    // Combining both polarizations lets the local sky and the reflected water
    // supply the light along the rim, including moonlight after dark.
    float cosine=sqrt(max(0.0,discriminant));
    float rs=(eta*incidence-cosine)/max(0.001,eta*incidence+cosine);
    float rp=(incidence-eta*cosine)/max(0.001,incidence+eta*cosine);
    float fresnel=0.5*(rs*rs+rp*rp);
    float blur=log2(1.0+0.30*scatteredPath);
    vec3 outside=through>0.0001?skyWindow(airRay,p,incidence,blur):vec3(0.0);
    lit=mix(mirror,outside,through*(1.0-fresnel));
    vec3 top=ceiling<900.0?iceAt(p,ceiling):vec3(0.0);
    if(top.z>0.02) {
      // A lead has a blue vertical lip. Beneath the adjoining floe the eye
      // reaches its rough submerged face before it reaches the waterline.
      float draft=min(depth*0.70,iceDraft(p));
      float bottomHit=ceiling-draft/rd.y;
      vec2 underside=uCamPos.xz+rd.xz*bottomHit;
      vec2 bottom=iceAt(underside,bottomHit).xy;
      float face=max(bottom.x,top.x);
      if(face>0.001) {
        float side=(1.0-bottom.x)*top.x;
        vec3 undersideColor=underIce(underside,rd,bottom.y,toward);
        float layers=0.5+0.5*sin(11.0*top.y+gnoise(p*0.88)*2.1);
        vec3 lip=mix(vec3(0.030,0.19,0.25),vec3(0.19,0.45,0.47),layers)*(1.0-uNight*0.94);
        lit=mix(lit,mix(undersideColor,lip,side),face);
        dist=mix(ceiling,bottomHit,bottom.x);
        signedDist=dist;
      }
    }
    lit=mix(water,lit,surfaceDetail);
  }
  float transmitted=1.0;
  if(uPolar>0.001 && depth<145.0 && opaqueHit && dist<190.0) {
    vec3 p=uCamPos+rd*dist;
    vec2 above=p.xz-p.y*waterSun.xz/waterSun.y;
    float cover=iceAt(above,dist).x;
    transmitted=1.0-0.70*cover*(1.0-smoothstep(39.0,150.0,-p.y));
    lit*=mix(vec3(0.41,0.67,0.89),vec3(1.0),transmitted);
  }
  vec3 attenuation=mix(vec3(0.011,0.0068,0.0077),vec3(0.0065,0.0048,0.0038),deep);
  vec3 trans=exp(-attenuation*dist);
  vec3 result=mix(water,lit,trans);
  if (heroAir) {
    // A breaching dolphin arcing above the waves shines clearly over the surface window.
    vec3 airTrans = exp(-vec3(0.011, 0.0068, 0.0077) * min(ceiling, 4.5));
    result = mix(water, opaque.rgb, airTrans);
    signedDist = heroSignedDist;
  }
  if(uDeepSuspension>0.0 && dist>16.0) {
    result=mix(result,deepWaterLight(rd,dist,result),
               uDeepSuspension*smoothstep(16.0,28.0,dist));
  }
  if (uEcho.w >= 0.0) {
    // The wave picks out a ridge as it wraps around it. Head-on, return the
    // material's own fine detail so a flat wall stays legible through the pulse.
    vec3 point = rd * dist;
    vec3 facet = cross(dFdx(point),dFdy(point));
    vec3 ray = point - uEcho.xyz;
    float incidence = abs(dot(facet,ray)) / max(0.00001,length(facet)*length(ray));
    float grazing = 1.0 - smoothstep(0.36,0.98,incidence);
    // Sound returns even in pitch-black abyssal trenches where sunlight is gone.
    vec3 pigment = max(min(vec3(0.8),sqrt(max(lit,vec3(0.0)))*1.7), vec3(0.14)*(1.0-abyssCol));
    if (reefReturn) result += echoLight(point,0.26) * (0.04 + 0.72 * sqrt(trans))
      * (vec3(0.018 + 0.19 * grazing) + pigment) * opaque.a;
  }
  // Integrate light shafts over the visible ray. Projecting into the same moving
  // surface field from each sample keeps the columns planted when the swimmer turns.
  float reach=min(dist,185.0), shafts=0.0;
  float penetration=1.0-smoothstep(75.0,180.0,depth);
  if (penetration>0.0 && uNight<0.97) {
    for(int i=0;i<9;i++){
      vec3 sampleP=uCamPos+rd*reach*(float(i)+0.5)/9.0;
      vec2 q=sampleP.xz-sampleP.y*waterSun.xz/waterSun.y;
      float filament=sin(q.x*0.33+q.y*0.12+sin(q.y*0.075+uTime*0.12)*2.0);
      float banks=sin(q.x*0.083+q.y*0.042+sin(q.y*0.03+uTime*0.08)*1.6)+0.53*sin(q.y*0.065-q.x*0.026);
      shafts+=smoothstep(0.23,1.28,banks)*(0.53+0.47*filament)*exp(min(sampleP.y,0.0)*0.017);
    }
    vec3 rayColor=mix(vec3(0.30,0.36,0.22),vec3(0.64,0.34,0.13),lowSun);
    result+=rayColor*shafts/9.0*(1.0-exp(-reach*0.033))*
      (1.0-uNight*0.92)*smoothstep(-0.08,0.12,uSunDir.y)*penetration*(0.52+1.22*pow(toward,2.0))*transmitted;
  }
  // Warm suspended minerals light a volume, with the silhouette of a chimney in front.
  if(uVent.w>0.0) {
    vec3 toVent=hearth()-uCamPos;
    float along=dot(toVent,rd), nearest=clamp(along,0.0,dist);
    float across=length(toVent-rd*nearest);
    float halo=exp(-across/(8.4*uVent.w))*smoothstep(-8.0,9.0,along)*exp(-nearest/124.0);
    result+=vec3(0.18,0.060,0.015)*halo;
  }
  if (uDeepEye.z > 0.001) {
    result += deepEyeGlow(rd, dist, opaqueHit, signedDist);
  }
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
  if (uEcho.w >= 0.0) vBrightness *= 1.0 + 2.0 * echoLight(rel,1.0).g;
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

// Four rising effluent columns, attached to the mouths in the vent mesh.
// Soft billows overlap as the current pulls them off the chimney, seated on slopes
// with the exact same seatHeight warp used by REEF_VS.
export const VENT_PLUME_VS = `
${BED}
uniform vec3 uCamRight, uCamUp;
uniform float uTime, uVentYaw, uVentSeat;
uniform vec4 uVent;
out vec2 vPool;
out float vHeight,vDistance,vPhase;
const vec3 mouth[4] = vec3[4](vec3(-6,11,3),vec3(5,17,-2),vec3(-1,9,-11),vec3(10.6,6.2,3.1));
const vec2 corners[6] = vec2[6](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(-1,1),vec2(1,-1),vec2(1,1));
void main() {
  int puff=gl_VertexID/6, column=puff/32;
  float phase=float(column)*1.37;
  float t=fract(float(puff%32)/32.0+uTime*0.048);
  vec3 localMouth=mouth[column];
  vec3 root=localMouth*uVent.w;
  float c=cos(uVentYaw),s=sin(uVentYaw);
  vec3 pos=uVent.xyz+vec3(root.x*c-root.z*s,root.y,root.x*s+root.z*c);
  if (uVentSeat > 0.001 && localMouth.y < uVentSeat) {
    pos.y += (bed(pos.xz) - uVent.y) * (1.0 - smoothstep(0.0, uVentSeat, localMouth.y));
  }
  float rise=t*(column==1?33.0:20.0)*uVent.w;
  pos+=vec3(0.21*rise+0.067*rise*sin(phase+t*7.2+uTime*0.31), rise, 0.055*rise*cos(phase+t*8.5));
  float radius=(0.58+t*(column==1?5.7:3.7))*uVent.w;
  vPool=corners[gl_VertexID%6];
  vHeight=t;vPhase=phase;
  vec3 rel=pos-uCamPos+(uCamRight*vPool.x+uCamUp*vPool.y)*radius;
  vDistance=length(rel);
  gl_Position=project(rel);
}`;
export const VENT_PLUME_FS = `
uniform sampler2D uDist;
uniform float uTime;
in vec2 vPool;
in float vHeight,vDistance,vPhase;
out vec4 oColor;
void main(){
  if(vDistance>abs(texelFetch(uDist,ivec2(gl_FragCoord.xy),0).r))discard;
  vec2 p=vPool;
  float curl=sin(p.x*6.1+vPhase+vHeight*13.0)+sin(p.y*7.9-p.x*3.2-uTime*0.33);
  float dens=1.0-smoothstep(0.12,1.0,length(p)+0.078*curl);
  float alpha=dens*(0.05+0.14*(1.0-vHeight))*(1.0-smoothstep(0.58,1.0,vHeight));
  alpha*=exp(-vDistance*0.007);
  vec3 color=mix(vec3(0.018,0.035,0.044),vec3(0.72,0.27,0.09),exp(-vHeight*17.0));
  oColor=vec4(color*alpha,alpha);
}`;
