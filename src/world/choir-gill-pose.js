// The roof opens on the same axis as the large ridge wave. A stroke of the
// local valve can open it again. Outer attachment vertices belong to the
// large wave, whereas the flexible ends of the lamellae also follow the water.
export const GILL_FLUTTER_BOUND = 1.3;
const LATERAL = .28, VERTICAL = .23;
const phaseOf = (x,y,z) => .13*x+.083*y+.051*z;

export function poseGillVertex(data,i,state,pressure,out) {
  const j=3*i, p=data.position, type=data.motion[2*i], flex=data.motion[2*i+1];
  const reverse=state?.reverse ?? 0, opening=type===0 ? 1 : type===1 ? flex : 0;
  const weight=pressure+(1-pressure)*reverse*opening;
  for (let k=0;k<3;k++) out[k]=p[j+k]+weight*data.breathDelta[j+k];
  if (type!==0 || flex<=0 || !state) return out;
  const phase=phaseOf(p[j],p[j+1],p[j+2]), t=state.clock;
  const water=Math.max(-1,Math.min(1,state.flow/17));
  const bend=flex*flex*(.61*water+(.085+.40*reverse)*Math.sin(t*2.29+phase)
                         +.10*reverse*Math.sin(t*4.15+1.8*phase));
  out[0]+=LATERAL*bend*Math.cos(.51*phase);
  out[1]+=VERTICAL*bend;
  out[2]+=bend;
  return out;
}

export const GILL_POSE_GLSL = `
float gillOpening(float pressure,vec2 motion,float reverse) {
  float valve=motion.x==0.?1.:motion.x==1.?motion.y:0.;
  return pressure+(1.-pressure)*reverse*valve;
}
vec3 gillFlutter(vec3 p,vec2 motion,vec3 state) {
  if(motion.x!=0. || motion.y<=0.) return vec3(0.);
  float phase=dot(p,vec3(.13,.083,.051)),t=state.x;
  float water=clamp(state.y/17.,-1.,1.);
  float bend=motion.y*motion.y*(.61*water+(.085+.40*state.z)*sin(t*2.29+phase)
             +.10*state.z*sin(t*4.15+1.8*phase));
  return bend*vec3(${LATERAL}*cos(.51*phase),${VERTICAL},1.);
}`;
