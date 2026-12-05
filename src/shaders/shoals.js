import { COMMON } from './common.js';
import { BED, LIGHT } from './undersea.js';

export const SHOAL_VS = `${BED}
uniform int uKind;
uniform float uTime,uNight;
uniform vec3 uSwimmer;
uniform vec4 uRibbon;
uniform float uRibbonPitch;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aPaint;
layout(location=2) in vec4 aPlace;
layout(location=3) in vec4 aShape;
layout(location=4) in vec3 aNormal;
layout(location=5) in vec4 aEscape; // planned sidestep in world metres and its start time
out vec3 vWorld, vNormal, vLocal;
out vec4 vPaint;
void main(){
  bool ribbon=uKind==22, milling=aShape.w<0.0;
  bool migrating=uKind==21 && aShape.x<0.0;
  float member=migrating?-1.0-aShape.x:aShape.x, phase=aShape.y, course=aShape.z, variant=abs(aShape.w);
  float beat=uTime*(uKind==5?5.4:7.2)+phase;
  float speed=ribbon?0.047:(uKind==5?0.14:0.19);
  float t=uTime*speed+course;
  vec3 centre=aPlace.xyz;
  if(migrating)centre.y=mix(centre.y,-7.0-11.0*variant,uNight);
  vec3 vel;
  // Figure-eight migrating shoals and hovering browsers cross their own wake.
  float width=ribbon?10.0:(uKind==5?4.8:8.4), breadth=width*(1.25+variant);
  centre+=vec3(width*sin(t),1.4*sin(1.72*t+variant),breadth*sin(t*2.0)*0.48);
  vel=vec3(width*cos(t),2.41*cos(1.72*t+variant),breadth*cos(t*2.0)*0.96)*speed;
  if(ribbon && member<0.0){
    centre=uRibbon.xyz;
    vel=vec3(sin(uRibbon.w)*cos(uRibbonPitch),sin(uRibbonPitch),cos(uRibbon.w)*cos(uRibbonPitch))*2.0;
  }
  if(!ribbon){
    float rank=fract((member+0.5)*0.618034), theta=member*2.4+course+phase;
    vec3 offset;
    if(milling){
      // A hollow rotating bait ball. All noses follow the local tangent.
      float height=2.0*fract((member+0.5)*0.414214)-1.0;
      float radius=(3.3+3.3*rank)*sqrt(1.0-height*height);
      float angle=theta+uTime*0.48;
      offset=vec3(radius*cos(angle),height*3.9,radius*sin(angle));
      vel+=vec3(-sin(angle),0.0,cos(angle))*radius*0.48;
    }else{
      // A spindle in the direction of travel; width falls away at the ends.
      vec2 axis=normalize(vel.xz+vec2(0.0001,0.0)), side=vec2(axis.y,-axis.x);
      float along=(2.0*rank-1.0)*(uKind==5?4.3:8.8);
      float spread=sqrt(0.09+0.91*fract(member*0.754878+variant));
      float width=(0.62+sin(rank*3.14159))*(uKind==5?2.6:3.4)*spread;
      vec2 horizontal=axis*along+side*cos(theta+t*0.8)*width;
      offset=vec3(horizontal.x,sin(theta+t)*width*0.74,horizontal.y);
      vel.xz+=side*(0.29*cos(theta+t*0.8));
      vel.y+=0.14*cos(theta+t);
    }
    centre+=offset;
  }
  float alarm=0.0, dodgeBank=0.0;
  if(ribbon){
    vec3 relative=centre-uSwimmer;
    alarm=(1.0-smoothstep(1.4,11.5,length(relative)))*0.3;
    vec3 away=normalize(relative+vec3(0.14*cos(phase),0.045,0.14*sin(phase)));
    centre+=away*alarm*alarm*1.9;
    vel+=away*alarm*3.2;
    dodgeBank=alarm*0.44*sin(phase);
  }else if(dot(aEscape.xyz,aEscape.xyz)>0.0){
    // Commit to one side. The front ranks push off first, then coast wide
    // while the tail passes and gradually swim back into formation.
    float age=uTime-aEscape.w;
    float outStroke=clamp(age/0.68,0.0,1.0), backStroke=clamp((age-0.88)/1.52,0.0,1.0);
    float offset=smoothstep(0.0,1.0,outStroke)-smoothstep(0.0,1.0,backStroke);
    centre+=aEscape.xyz*offset;
    vec3 courseDir=normalize(vel+vec3(0.0001,0.0,0.0));
    // Ease the heading itself. A fish gliding against the school current
    // can still swing its nose smoothly through the turn's peak angle.
    bool returning=age>0.88;
    float steer=sin(3.141593*(returning?backStroke:outStroke));
    vec3 kick=aEscape.xyz*(returning?-1.5/1.52:1.5/0.68);
    float along=dot(kick,courseDir);
    vec3 lateral=kick-courseDir*along;
    float across=length(lateral);
    float turn=steer*atan(across,max(1.15,length(vel)+along));
    vel=courseDir*cos(turn)+lateral*(sin(turn)/max(0.0001,across));
    alarm=offset*min(1.0,length(aEscape.xyz)*0.3);
    dodgeBank=-0.32*steer*clamp(dot(lateral,normalize(cross(vec3(0,1,0),courseDir)))*0.28,-1.0,1.0);
    beat+=2.1*alarm;
  }
  // Terrain and the surface enclose every swimming path, including the moving ranks.
  float bedY=bed(centre.xz), room=-bedY;
  centre.y=clamp(centre.y,min(-1.45,bedY+(ribbon?2.3:1.0)),ribbon?-1.4:-0.7);
  vec3 forward=normalize(vel+vec3(0.001,0,0));
  vec3 right=normalize(cross(vec3(0,1,0),forward)), up=cross(forward,right);
  float bank=(milling?0.25:0.12)*sin(t+phase*0.25)+dodgeBank;
  mat3 axes=mat3(right*cos(bank)+up*sin(bank),up*cos(bank)-right*sin(bank),forward);
  vec3 p=aPos, n=aNormal;
  float angle, slope;
  if(ribbon){
    // A travelling wave runs down the dorsal web while the skull holds its heading.
    // The slow pelvic pennants trail the turn independently below the body.
    float w=clamp((2.4-p.z)/8.0,0.0,1.0);
    float a=uTime*1.37+phase+p.z*1.08, amp=0.032+0.88*w*w;
    p.x+=amp*sin(a);p.y+=0.16*w*w*cos(a*0.81);
    slope=amp*1.08*cos(a)-0.22*w*sin(a);
    float tissue=floor(aPaint.a), flex=fract(aPaint.a);
    if(tissue==1.0){
      float wave=4.2*uTime+phase+6.1*aPos.z;
      p.x+=flex*0.122*sin(wave);
      p.y+=flex*0.026*cos(wave);
      slope+=flex*0.744*cos(wave);
    }else if(tissue==2.0 || tissue==4.0){
      float wave=1.75*uTime+phase+1.84*aPos.z+1.12*aPos.y+sign(aPos.x)*0.38;
      float drift=flex*flex*(tissue==2.0?0.20:0.26);
      p.x+=drift*sin(wave);p.y+=drift*0.30*cos(wave);
      slope+=drift*1.84*cos(wave);
    }else if(tissue==5.0){
      p.x+=sign(aPos.x)*flex*0.10*sin(uTime*1.91+phase);
    }
  }else{
    float w=clamp((-p.z+0.20)/1.05,0.0,1.0);
    angle=beat+3.7*p.z;
    p.x+=w*w*(0.20+0.16*alarm)*sin(angle);
    slope=(0.20+0.16*alarm)*(3.7*w*w*cos(angle)-1.9*w*sin(angle));
  }
  n.z-=n.x*slope;
  vWorld=centre+axes*p*aPlace.w;
  vNormal=axes*n;
  vPaint=aPaint;
  vLocal=aPos;
  gl_Position=project(vWorld-uCamPos);
  if((ribbon && member<0.0 && uRibbon.y>0.0)||room<(ribbon?4.5:2.0)||vWorld.y>0.03)gl_Position=vec4(2,2,2,1);
}`;

export const SHOAL_FS = `
${COMMON}
${LIGHT}
uniform int uKind;
in vec3 vWorld,vNormal,vLocal;
in vec4 vPaint;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
// Broken ink dashes run along the flanks of Regalecus. This rest-space field
// is also baked into the Blender material, so the markings stay put in a turn.
float oarPigment(vec2 yz){
  float y=yz.x, z=yz.y;
  float height=max(0.07,0.53*smoothstep(-5.95,0.40,z));
  float v=(y-0.036)/height;
  vec2 q=vec2(2.55*z+0.50*v+0.15*sin(2.85*z),2.20*v+0.28*sin(2.9*z));
  ivec2 cell=ivec2(floor(q));
  uint h=pcg(uint(cell.x)*0x8da6b343u^pcg(uint(cell.y)*0xd8163841u)^8091u);
  vec3 r=vec3(h,pcg(h),pcg(pcg(h)))*(1.0/4294967295.0);
  vec2 d=fract(q)-vec2(0.50)-0.47*(r.xy-0.50);
  d.x+=d.y*(0.23+0.77*r.z);
  d.x+=0.039*sin(9.4*d.y+5.1*r.z);
  d.y+=0.024*sin(11.3*d.x+4.2*r.y);
  d/=vec2(0.074+0.22*r.z,0.070+0.25*r.y);
  float ink=1.0-smoothstep(0.55,1.05,length(d));
  float flank=smoothstep(-5.40,-3.65,z)*(1.0-smoothstep(1.53,2.07,z));
  return ink*flank*(0.12+0.74*smoothstep(0.12,0.82,r.x))*(0.45+0.55*smoothstep(-0.51,0.35,v));
}
void main(){
  vec3 eye=normalize(uCamPos-vWorld), n=normalize(vNormal);
  if(dot(n,eye)<0.0)n=-n;
  vec3 sun=underwaterSun();
  float depth=max(0.0,-vWorld.y);
  float abyss=exp(-max(0.0,depth-120.0)*0.015);
  float sunUp=smoothstep(-0.08,0.18,uSunDir.y);
  float day=exp(-depth*0.013)*(1.0-uNight*0.83)*(0.25+0.75*sunUp);
  float side=1.0-abs(n.y), skim=1.0-max(0.0,dot(n,eye));
  vec3 albedo=vPaint.rgb;
  if(uKind==22){
    float tissue=floor(vPaint.a+0.001), rough=fract(vPaint.a), strength=(0.35*abyss+0.65*day);
    float h=max(0.0,dot(n,normalize(eye+sun)));
    vec3 reflected=reflect(-eye,n);
    if(tissue<0.5){
      // Silver guanine skin has fine longitudinal tubercles and blue-black markings.
      // Use a broad reflected band of surface light across the compressed flank.
      vec2 ridge=vec2(vLocal.z*10.0,vLocal.y*34.0+0.57*sin(vLocal.z*2.5));
      float close=1.0-smoothstep(0.14,0.47,max(fwidth(ridge.x),fwidth(ridge.y)));
      albedo*=1.0+0.055*close*sin(ridge.y*6.28)*(0.53+0.47*cos(ridge.x*6.28));
      float dash=oarPigment(vLocal.yz);
      albedo=mix(albedo,vec3(0.026,0.064,0.099),dash);
      float oil=0.5+0.5*sin(3.8*reflected.y+1.9*n.y+0.46*vLocal.z);
      vec3 lustre=mix(vec3(0.48,0.90,0.89),vec3(0.97,0.74,0.98),oil);
      float window=pow(max(0.0,1.0-abs(reflected.y-0.29)*1.11),4.0);
      float metal=smoothstep(0.04,0.56,dot(albedo,vec3(0.25,0.60,0.15)));
      vec3 col=waterLight(albedo,n,vWorld,0.0);
      col+=strength*lustre*metal*(1.0-0.89*dash)*(0.10+0.67*window+0.64*pow(h,mix(52.0,14.0,rough))+0.19*skim*skim);
      oColor=vec4(col,1.0);
    }else if(tissue==3.0){
      float glint=pow(h,92.0);
      vec3 col=waterLight(albedo,n,vWorld,0.0)+albedo*strength*0.26;
      col+=strength*vec3(0.77,0.94,1.0)*(glint*0.66+0.055*pow(skim,4.0));
      oColor=vec4(col,1.0);
    }else{
      // Thin garnet membranes transmit the overhead light between the denser rays.
      vec3 col=waterLight(albedo,n,vWorld,0.0);
      col+=albedo*(0.14*abyss+0.30*day+0.19*pow(skim,2.0)*abyss)*vec3(1.20,0.83,0.65);
      col+=strength*(0.19*pow(h,22.0)+0.075*skim)*vec3(0.91,0.57,0.42);
      oColor=vec4(col,1.0);
    }
    oDist=length(vWorld-uCamPos);
    return;
  }
  // Broad silver flank flashes survive at shoal distance. Fine interrupted scales
  // are band-limited so distant fish do not glitter from subpixel interference.
  vec2 scaleUV=vec2(vLocal.z*38.0, vLocal.y*46.0);
  scaleUV.x+=0.24*cos(scaleUV.y*3.14159);
  float cells=cos(scaleUV.x*6.28318)*cos(scaleUV.y*6.28318);
  float detail=1.0-smoothstep(0.12,0.45,max(fwidth(scaleUV.x),fwidth(scaleUV.y)));
  albedo*=1.0+0.045*cells*detail;
  float pearl=pow(max(0.0,dot(n,normalize(eye+sun))),uKind==5?32.0:13.0);
  vec3 steel=mix(vec3(0.76,0.94,1.0),vec3(0.66,0.80,0.97),skim);
  steel=mix(steel,vec3(1.15,0.86,0.58),goldenHour()*0.45);
  vec3 col=waterLight(albedo,n,vWorld,0.0);
  col+=steel*(0.20*abyss+0.80*day)*(pearl*(uKind==5?0.15:0.79)+pow(skim,3.0)*side*0.095);
  // Deep lanternfish photophores blaze dramatically against the true dark of the abyss.
  float bioGlow=mix(1.0,1.42,1.0-abyss);
  col+=vPaint.a*albedo*bioGlow*(0.86+0.14*sin(uTime*0.84+vWorld.z*0.17));
  oColor=vec4(col,1.0);oDist=length(vWorld-uCamPos);
}`;
