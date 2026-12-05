import { clamp, smoothstep } from '../core/math.js';
import { RIDGE_LENGTH } from './choir-ridge.js';
import { poseGillVertex } from './choir-gill-pose.js';

// Socket endpoints in the Blender rest pose. Each enters its swivelling head
// at head-local (0, 1, -5) metres before the animal's individual scale.
const ROOTS = [[0,1.03,-5.15],[-35,16.78,-20.90],[29,-6.13,-23.35]];

export function reefSocketOffsets(reef, members) {
  const shifts = [[0,0,0],[0,0,0],[0,0,0]];
  for (const animal of members) {
    const role = animal.choirRole;
    if (animal.choirId !== reef.id || !ROOTS[role]) continue;
    const pitch = animal.pitch ?? 0, scale = animal.scale ?? 1;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const forward = (-5*cp-sp)*scale;
    const [x,y,z] = animal.center, rest = ROOTS[role];
    shifts[role][0] = x-reef.center[0]+Math.sin(animal.yaw)*forward-rest[0];
    shifts[role][1] = y-reef.center[1]+(cp-5*sp)*scale-rest[1];
    shifts[role][2] = z-reef.center[2]+Math.cos(animal.yaw)*forward-rest[2];
  }
  return shifts;
}

const PEAK = .43, EXHALE = .46, LAG = .115, SPAN = 115;
export const RIDGE_SPEED = 62;
export const RIDGE_PULSE_SECONDS = 6;
export const RIDGE_RELEASE = RIDGE_LENGTH/RIDGE_SPEED + RIDGE_PULSE_SECONDS;
const RISE = 2.55, RELEASE = 2.82;
const envelope = p => smoothstep(0,PEAK,p)*(1-smoothstep(EXHALE,1,p));

// A contraction originating at the cantor reaches the outer valves about a
// second later. Both ends return to the authored rest shape on the same frame.
export function reefBreath(x, z, amplitude, phase) {
  if (!(amplitude > 0) || !(phase >= 0)) return 0;
  const spread = smoothstep(0,SPAN,Math.hypot(x,z*.67));
  const local = phase-LAG*spread*4*phase*(1-phase);
  return clamp(amplitude*envelope(local)/Math.max(.000001,envelope(phase)),0,1);
}

// Axial distance follows the actual curved spine rather than a radial shell.
// A given valve completes one inhalation and then remains at rest.
export function ridgePressure(axial, age) {
  if (!(age >= 0)) return 0;
  const local = age-axial/RIDGE_SPEED;
  return smoothstep(0,RISE,local)*(1-smoothstep(RELEASE,RIDGE_PULSE_SECONDS,local));
}

export const REEF_BREATH_GLSL = `
float reefEnvelope(float p) {
  return smoothstep(0.,${PEAK},p)*(1.-smoothstep(${EXHALE},1.,p));
}
float reefBreath(vec2 xz,vec2 state) {
  float p=state.y;
  if(state.x<=0. || p<0.) return 0.;
  float spread=smoothstep(0.,${SPAN.toFixed(1)},length(xz*vec2(1.,.67)));
  float local=p-${LAG}*spread*4.*p*(1.-p);
  return clamp(state.x*reefEnvelope(local)/max(.000001,reefEnvelope(p)),0.,1.);
}
float ridgeBreath(float axial,float age,float heel) {
  float local=age-axial/${RIDGE_SPEED.toFixed(1)};
  float pulse=smoothstep(0.,${RISE},local)*(1.-smoothstep(${RELEASE},${RIDGE_PULSE_SECONDS.toFixed(1)},local));
  return mix(heel,pulse,smoothstep(72.,125.,axial));
}`;

export function poseReefVertex(data, i, reef, socketOffsets, out) {
  const j = 3*i, p = data.position, delta = data.breathDelta;
  let w = reefBreath(p[j],p[j+2],reef.breath,reef.phase);
  if (data.axial) {
    const s = data.axial[i];
    w += (ridgePressure(s,reef.waveAge)-w)*smoothstep(72,125,s);
  }
  if (data.gill) return poseGillVertex(data,i,reef.gill,w,out);
  const socket = socketOffsets[data.motion[2*i]], follow = data.motion[2*i+1];
  for (let k=0; k<3; k++) out[k] = p[j+k]+delta[j+k]*w+(socket ? socket[k]*follow : 0);
  return out;
}
