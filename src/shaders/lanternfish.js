import { COMMON } from './common.js';
import { LIGHT } from './undersea.js';

export const LANTERNFISH_FS = `
${COMMON}
${LIGHT}
uniform sampler2D uScales;
in vec3 vWorld, vNormal, vLocal;
in vec4 vPaint;
layout(location=0) out vec4 oColor;
layout(location=1) out float oDist;
void main() {
  float distanceToEye=length(uCamPos-vWorld);
  vec3 eye=(uCamPos-vWorld)/max(.001,distanceToEye);
  vec3 n=normalize(vNormal);
  if(dot(n,eye)<0.) n=-n;
  vec3 reflected=reflect(-eye,n);
  vec3 key=normalize(vec3(-.61,.86,-.35));
  float h=max(0.,dot(n,normalize(key+eye)));
  float daylight=exp(min(0.,vWorld.y)*.017)*(1.-.91*uNight);
  float incident=.20+.80*sqrt(daylight);
  float edge=1.-max(0.,dot(eye,n));
  float tissue=floor(vPaint.a+.0001), finish=fract(vPaint.a);
  vec3 color=waterLight(vPaint.rgb,n,vWorld,0.);
  float lightOrgan=0.;
  if(tissue==0. || tissue==5.) {
    // The dark backing stays visible between the lamellae. Reflections follow
    // the downwelling light as the animal turns across the player's course.
    vec2 uv=clamp(vec2((vLocal.z+.56)/1.04,(vLocal.y+.17)/.36),0.,1.);
    float close=1.-smoothstep(3.,17.,distanceToEye);
    vec2 scales=vec2(.49,finish);
    if(close>0.) scales=mix(scales,texture(uScales,uv).rg,close);
    float coverage=scales.r, rough=mix(finish,scales.g,.68);
    float metal=tissue==5. ? .94 : smoothstep(.009,.22,dot(vPaint.rgb,vec3(.24,.59,.17)));
    float windowAngle=(reflected.y-.47)/(.27+.38*rough);
    float window=exp(-windowAngle*windowAngle);
    float oil=.5+.5*sin(5.1*reflected.y+3.1*n.y+vLocal.z*3.8);
    vec3 sheen=mix(vec3(.40,.68,.84),vec3(.87,.78,.65),oil*.56+.04);
    color*=.78+.33*coverage;
    float upwelling=smoothstep(-.31,.66,reflected.y);
    color+=sheen*incident*metal*(.20+.80*coverage) *
      (.038+.64*window+.19*upwelling+.62*pow(h,mix(90.,18.,rough))+.10*edge*edge);
  } else if(tissue==2. || tissue==3.) {
    // Keep the pupil a deep aperture, with a small catchlight on the cornea.
    float lens=pow(h,mix(155.,63.,finish));
    float skyAngle=reflected.y-.56;
    float pane=exp(-46.*skyAngle*skyAngle)*smoothstep(-.17,.89,reflected.x+.36*reflected.z);
    float rim=tissue==2. ? .16*pow(edge,3.) : .028*pow(edge,4.);
    if(tissue==2.) color+=vPaint.rgb*incident*.33;
    color+=incident*vec3(.74,.94,.96)*(lens*1.5+rim+pane*.61);
  } else if(tissue==4.) {
    // Each lens is backed by pigment and faces outward. An individual lens
    // fades when turned edge-on. The dark rim between neighbouring organs stays.
    float directional=.50+.50*max(0.,dot(n,eye));
    float deep=1.-daylight;
    lightOrgan=finish*directional*(.36+.64*deep);
    vec3 lens=mix(vec3(.15,.63,.85),vec3(.57,1.,.87),finish);
    color+=lens*lightOrgan*(.60+1.05*deep);
  } else {
    // Beyond the near mesh a ray and its web occupy one pixel together.
    color*=.50+.42*finish;
    color+=incident*(.04+.22*pow(h,25.))*vec3(.34,.53,.62);
  }
  oColor=vec4(color,1.+lightOrgan);
  oDist=distanceToEye;
}`;

export const LANTERNFISH_FINS = `
${COMMON}
${LIGHT}
uniform sampler2D uWaterDist;
in vec3 vWorld,vNormal,vLocal;
in vec4 vPaint;
out vec4 oColor;
void main() {
  vec3 eye=uCamPos-vWorld;
  float distanceToEye=length(eye);
  if(distanceToEye>abs(texelFetch(uWaterDist,ivec2(gl_FragCoord.xy),0).r)+.001) discard;
  eye/=max(.001,distanceToEye);
  vec3 n=normalize(vNormal);
  if(dot(n,eye)<0.) n=-n;
  float day=exp(min(0.,vWorld.y)*.018)*(1.-.88*uNight);
  float edge=1.-max(0.,dot(n,eye));
  vec3 key=normalize(vec3(-.61,.86,-.35));
  float rim=pow(max(0.,dot(n,normalize(key+eye))),22.);
  float opacity=fract(vPaint.a);
  // Fine lepidotrichia fan from the peduncle. Along the dorsal and anal
  // webs the rays lean back. Fade the ridges before their spacing aliases.
  float ray=(vLocal.z+.19*abs(vLocal.y))*53.;
  if(vLocal.z<-.48) ray=atan(abs(vLocal.y)+.007,max(.012,-.47-vLocal.z))*17.;
  else if(abs(vLocal.x)>.06) ray=atan(vLocal.y+.05,max(.012,.17-vLocal.z))*7.;
  ray+=.19*sin(.63*ray+4.2*vLocal.y)+.09*sin(1.39*ray+11.*vLocal.y);
  // Trigonometric approximations can cross -1 by a fraction of an ulp. Keep
  // the lobe finite before these narrow highlights feed the HDR bloom pyramid.
  float crest=clamp(.5+.5*cos(TAU*ray),0.,1.);
  float rib=crest*crest;
  rib*=rib*crest*(1.-smoothstep(.14,.53,fwidth(ray)));
  rib*=.63+.37*smoothstep(.30,.56,opacity);
  vec3 color=waterLight(vPaint.rgb,n,vWorld,0.);
  color+=(.24+.76*sqrt(day))*vec3(.47,.69,.75)*(.10+.36*rim+.29*rib+.14*edge*edge);
  color*=mix(vec3(1.),vec3(.48,.65,.84),uNight);
  float alpha=clamp(.19+.72*opacity+.21*rib+.08*edge,0.,.82)*exp(-.021*distanceToEye);
  oColor=vec4(color*alpha,alpha);
}`;
