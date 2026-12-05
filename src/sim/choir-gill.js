// Once a dolphin reaches the covered nave the gill finishes drawing water,
// opens its plates and exhales. A second visit can find it drawing water again.
import { V, smoothstep } from '../core/math.js';
import { gillSection } from '../world/choir-gill.js';

const INTAKE = 5, EXHALE = 21;
export function createGillBreath() {
  let clock, began, travel, flow, outside;
  function reset() {
    clock = travel = outside = 0;
    began = null;
    flow = INTAKE;
  }
  reset();
  function step(dt,local,swimming) {
    const region = gillSection(local);
    if (swimming) {
      clock += dt;
      outside = region ? 0 : outside+dt;
      if (began !== null && clock-began > 9 && outside > 3) began = null;
      if (began === null && region?.vaulted) began = clock;
    }
    const age = began===null ? -1 : clock-began;
    const reverse = smoothstep(.42,1.98,age)*(1-smoothstep(5.25,8.8,age));
    const nextFlow = INTAKE-(INTAKE+EXHALE)*reverse;
    const turning = swimming && flow>0 && nextFlow<=0 && !!region;
    if (swimming) travel += (flow+nextFlow)*.5*dt;
    flow = nextFlow;
    return {
      clock, flow, reverse, travel, turning,
      along: region?.along ?? -1,
      strength: region?.strength ?? 0,
      velocity: swimming && region ? V.scale(region.direction,flow*region.strength) : null,
    };
  }
  return {step,reset};
}
