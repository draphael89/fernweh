// Draw suspended minerals in the water between the eye and the first opaque
// surface. The existing mouth jets handle the first few metres at each vent.
export const VENT_CLOUD_FS = `
uniform sampler2D uDist;
uniform sampler3D uCloudBody;
uniform vec3 uCamPos,uCamRight,uCamUp,uCamFwd,uSunDir;
uniform vec2 uTan,uJitter,uFlow;
uniform vec4 uRoot;
uniform float uTime,uNight;
in vec2 vUv;
out vec4 oColor;

// Coordinates follow the current, height, and cross-current distance.
vec3 local(vec3 p) { return vec3(dot(p.xz,uFlow),p.y,dot(p.xz,vec2(-uFlow.y,uFlow.x))); }

float concentration(vec3 p) {
  float h = uRoot.w, t = clamp(p.y/h,0.,1.);
  float radius = 3.0+10.*t+3.*sin(3.14159*t);
  float wav = p.y*.055 - uTime*.24;
  vec2 centre = vec2(p.y*.09 + h*.145*t*t*t, 0.)
    + t*vec2(5.*sin(wav*.61)+2.*sin(wav*1.45),5.*cos(wav*.79+1.4));
  vec2 delta = p.xz-centre;
  // Expanding rings of entrained water pinch the neck between successive billows.
  float roll = .5+.5*sin(p.y*.23-uTime*.58+.85*sin(p.y*.073-uTime*.15));
  float lobe = .80+.35*roll+.13*sin(atan(delta.y,delta.x)*3.+wav);
  float stem = 1.-length(delta)/(radius*lobe);
  stem -= max(0.,(p.y-h+5.)/12.);
  // At neutral buoyancy the head turns and peels away in a thinner tongue.
  float down = p.x-h*.235;
  float spread = smoothstep(-8.,54.,down);
  float layer = h-3.+2.8*sin(down*.066-uTime*.09)-6.*spread;
  float lens = length(vec3((down-19.)/46., (p.y-layer)/(7.8-3.*spread),
                           (p.z-3.*sin(down*.051))/(15.+8.*spread)));
  float foldHeight = sin(down*.22-uTime*.16+p.z*.07)*.11;
  float head = 1.-lens+foldHeight;
  float envelope = max(stem,head);
  if (envelope < -.48) return 0.;
  // Use the same seeded 3D noise volumes as the clouds seen from above.
  // Stretch and advect them upward in the column, down-current in the intrusion.
  float bend = smoothstep(h-23.,h-3.,p.y);
  vec3 drift = mix(vec3(.26,1.65,.11),vec3(1.10,.12,.21),bend);
  vec3 q = p - uTime*drift;
  vec4 billow = textureLod(uCloudBody, q*vec3(.007,.0048,.008),0.);
  vec4 fold = textureLod(uCloudBody, q*.022 + .19*billow.gbr,0.);
  float erosion = (billow.r-.64)*2.6 + (fold.g-.48)*.98 + (fold.b-.48)*.26;
  return smoothstep(.01,.67,envelope+erosion) * smoothstep(3.,27.,p.y)
    * mix(.073,.052,t) * (1.-.36*spread*bend);
}

void main() {
  vec2 uv=vUv*2.-1.-uJitter;
  vec3 view = normalize(uCamFwd+uv.x*uTan.x*uCamRight+uv.y*uTan.y*uCamUp);
  vec3 origin=local(uCamPos-uRoot.xyz), ray=local(view);
  vec3 inv=(step(vec3(0.),ray)*2.-1.)/max(abs(ray),vec3(1e-6));
  vec3 a=(vec3(-39.,2.,-39.)-origin)*inv;
  vec3 b=(vec3(uRoot.w*.235+67.,uRoot.w+19.,39.)-origin)*inv;
  vec3 lo=min(a,b),hi=max(a,b);
  float start=max(0.,max(max(lo.x,lo.y),lo.z));
  float end=min(215.,min(min(hi.x,hi.y),hi.z));
  if (end<=start) discard;
  end=min(end,abs(texelFetch(uDist,ivec2(gl_FragCoord.xy),0).r));
  if (end<=start) discard;
  float stepSize=(end-start)/30.;
  float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  vec3 lightDir=local(normalize(vec3(uSunDir.x*.40,.9,uSunDir.z*.40)));
  vec3 sum=vec3(0.);
  float trans=1., alpha=0.;
  for(int i=0;i<30;i++){
    float d=start+(float(i)+.15+.70*jitter)*stepSize;
    vec3 p=origin+ray*d;
    float density=concentration(p);
    if(density<=.0001) continue;
    float front=concentration(p+lightDir*5.);
    float shade=clamp(.32+(density-front)*28.-front*7.5,0.,1.);
    float daylight=exp(min(0.,uRoot.y+p.y)*.0042)*(1.-.78*uNight);
    vec3 coal=vec3(.006,.012,.022), mineral=vec3(.19,.34,.36)*(.33+daylight);
    vec3 color=mix(coal,mineral,shade);
    float scatter=1.-exp(-density*stepSize);
    float water=exp(-d*.0075)*(1.-smoothstep(155.,215.,d));
    float contribution=trans*scatter*water;
    sum+=contribution*color;
    alpha+=contribution;
    trans*=1.-scatter;
    if(trans<.035) break;
  }
  oColor=vec4(sum,alpha);
}`;
