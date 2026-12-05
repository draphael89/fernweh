// The same localized gravity/capillary wave packet bends the reflected sky above
// the sea and the transmitted sky below it. Each impact stays in ocean coordinates.
export const CROSSING_WAVES = `
uniform int uCrossingCount;
uniform bool uAtCrossing;
uniform vec4 uImpact[4]; // x, z, seconds since contact, normal impulse
uniform vec4 uCourse[4]; // horizontal direction, travel stretch, entry (1) or breach (-1)

vec3 crossingWaves(vec2 p, float footprint) {
  vec3 response=vec3(0.);
  for(int i=0;i<4;i++) {
    if(i>=uCrossingCount) break;
    vec4 impulse=uImpact[i], course=uCourse[i];
    float age=impulse.z, energy=impulse.w;
    vec2 q=p-impulse.xy;
    if(dot(q,q)>900.) continue;
    vec2 dir=course.xy, across=vec2(-dir.y,dir.x);
    float stretch=1.+course.z*.42*exp(-age*.35);
    vec2 local=vec2(dot(q,across),dot(q,dir)/stretch);
    float radius=length(local);
    vec2 radial=local/max(.03,radius);
    float turbulence=gnoise(p*1.44+dir*age*.24)+.52*gnoise(p*3.25-dir*age*.35);
    float speed=2.4+energy*1.3;
    float front=.55+age*speed;
    float behind=front-radius + .18*turbulence+.14*sin(radial.x*5.+age*.75);
    float width=.50+age*.11;
    float core=smoothstep(-width,width*.12,behind)*exp(-max(0.,behind)*(.86-.26*energy));
    float fade=(1.-smoothstep(4.8,7.,age))/(1.+.22*age)*smoothstep(0.,.07,age);
    float phase=behind*(5.8-1.9*smoothstep(0.,6.,age));
    float gradient=sin(phase+.38)*core*(.23+.18*energy)*fade;
    response.xy+=(across*radial.x+dir*radial.y/stretch)*gradient*(1.-smoothstep(.12,1.,footprint));
    float older=smoothstep(.21,.62,age);
    float churn=exp(-radius*radius/(1.3+age*2.25))*exp(-age*.95);
    float lace=smoothstep(-.25,.52,turbulence+.30*sin(phase));
    float lip=core*smoothstep(-.04,.84,cos(phase))*(.33+.42*energy);
    response.z+=fade*(lip*mix(.86,.45,older)+churn*(.55+.24*energy))*lace;
  }
  return response;
}

// Only an eye physically touching the disturbed patch needs a height hit.
// Resolving a few centimetres of local relief breaks the ruler-straight plane
// into wet crests at eye level before the camera crosses into the other medium.
float crossingHeight(vec2 p) {
  float height=0.;
  for(int i=0;i<4;i++) {
    if(i>=uCrossingCount) break;
    vec4 e=uImpact[i]; vec2 q=p-e.xy;
    float r=length(q), behind=.55+e.z*(2.4+1.3*e.w)-r;
    float core=smoothstep(-.57,.14,behind)*exp(-.71*max(0.,behind));
    height+=.11*e.w*sin(behind*4.9+.4*sin(q.x*.87+q.y))*
            core*exp(-e.z*.26)*smoothstep(0.,.07,e.z);
  }
  return height;
}
float crossingHit(vec3 eye,vec3 ray,float plane) {
  if(!uAtCrossing || abs(ray.y)>.76) return plane;
  float side=eye.y>=0. ? 1. : -1.;
  float prev=.018, f0=side*(eye.y+prev*ray.y-crossingHeight(eye.xz+prev*ray.xz));
  float t=.06;
  for(int i=0;i<9;i++){
    float f=side*(eye.y+t*ray.y-crossingHeight(eye.xz+t*ray.xz));
    if(f0>0. && f<=0.) return mix(prev,t,clamp(f0/max(.0001,f0-f),0.,1.));
    prev=t; f0=f; t=t*1.70+.023;
  }
  return plane;
}`;
