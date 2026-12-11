// A person or a worn skin under the player's hand. The person's own controller, at the pace
// of whatever is worn, with a breath that runs out.
import { createWanderer } from '../sim/wanderer.js';
import { clamp } from '../core/math.js';

// run: m/s; stamina: seconds of running; turn: how fast the body comes round.
export const GAIT = {
  person: { walk: 3.1, run: 7.6, stamina: 40, turn: 10, person: true },
  hare: { walk: 3.4, run: 14.5, stamina: 14, turn: 14, leap: 5 },
  deer: { walk: 3.4, run: 16.5, stamina: 22, turn: 7, leap: 8.5 },
  wolf: { walk: 3.4, run: 15.5, stamina: 40, turn: 7 },
  bear: { walk: 2.8, run: 12.6, stamina: 16, turn: 5, leap: 4 },
  aurochs: { walk: 2.8, run: 13, stamina: 30, turn: 3, leap: 3 },
};
export const GROUND_SKINS = new Set(Object.keys(GAIT).filter((k) => k !== 'person'));

export function createLegs(land, kind, from) {
  const G = GAIT[kind] || GAIT.person;
  const man = createWanderer(land, G);
  man.place({ x: from.x, z: from.z, heading: from.heading ?? from.yaw ?? 0 });
  let breath = 1, winded = false;
  const s = man.state;
  return {
    kind, man,
    get x() { return s.x; }, set x(v) { s.x = v; },
    get z() { return s.z; }, set z(v) { s.z = v; },
    get y() { return s.y; },
    get heading() { return s.heading; }, set heading(v) { s.heading = v; },
    get speed() { return s.speed; },
    get breath() { return breath; },
    get winded() { return winded; },
    update(dt, cmd, yaw, blockers) {
      if (s.speed > G.walk * 1.6) breath -= dt / G.stamina;
      else breath += dt / 14;
      breath = clamp(breath);
      if (breath <= 0.02) winded = true;
      else if (breath > 0.35) winded = false;
      // cmd.agile (Unbound: the wizard that fights, src/sim/wanderer.js) goes through as it is, with
      // the leap held (`flap`) beside it; a body so driven does not run out of breath.
      if (cmd.agile) man.update(dt, { x: cmd.x, y: cmd.y, run: cmd.run, jump: cmd.jump, lift: cmd.flap, crouch: cmd.crouch, sing: kind === 'person' && cmd.sing, agile: cmd.agile }, yaw, blockers);
      else man.update(dt, { x: cmd.x, y: cmd.y, run: cmd.run && !winded, jump: cmd.jump, crouch: cmd.crouch, sing: kind === 'person' && cmd.sing }, yaw, blockers);
    },
    body(look, appear = 1) {
      return {
        form: 'human', pos: [s.x, s.y + 1.4, s.z], x: s.x, y: s.y, z: s.z, yaw: look.yaw, heading: s.heading, pitch: look.pitch,
        speed: s.speed, agl: 2, roll: s.lean, skim: 0, tuck: 0, flapEffort: 0, crouch: s.crouch, swimming: s.swimming, surface: s.surface,
        gait: null, breath, winded, airborne: !s.onGround && !s.swimming, singing: s.anim === 'sing', appear,
      };
    },
  };
}
