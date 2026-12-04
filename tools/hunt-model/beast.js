// A person or an animal under the player's hand, on the coarse ground: heading, speed, breath.
import { SPECIES } from '../../src/life/species.js';
import { clamp } from '../../src/core/math.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const GAIT = {
  person: { walk: 3.1, run: 7.6, stamina: 40, turn: 8 },
  hare: { walk: 3, run: 14.5, stamina: 14, turn: 8 },
  deer: { walk: 3, run: 16.5, stamina: 22, turn: 4 },
  wolf: { walk: 3, run: 15.5, stamina: 40, turn: 4 },
  bear: { walk: 2.4, run: 12.6, stamina: 16, turn: 3 },
  aurochs: { walk: 2.4, run: 13, stamina: 30, turn: 1.9 },
};

export function createBeast(land, kind, { x, z, heading = 0, speed = 0 }) {
  const G = GAIT[kind], S = SPECIES[kind];
  const b = { kind, x, z, heading, speed, breath: 1, winded: false, y: land.heightAt(x, z), still: 0, swimming: false, crouch: false };
  b.update = (dt, cmd) => {
    const going = Math.abs(cmd.y) > 0.1 && !cmd.held;
    if (Number.isFinite(cmd.face)) b.heading += clamp(wrap(cmd.face - b.heading), -G.turn * dt, G.turn * dt);
    const want = !going ? 0 : cmd.crouch ? 1.3 : cmd.run && !b.winded ? G.run * (0.75 + 0.25 * b.breath) : G.walk * cmd.y;
    b.speed += clamp(want - b.speed, -14 * dt, 9 * dt);
    if (b.speed > G.walk * 1.6) b.breath -= dt / G.stamina; else b.breath += dt / 14;
    b.breath = clamp(b.breath);
    if (b.breath <= 0.02) b.winded = true; else if (b.breath > 0.35) b.winded = false;
    b.crouch = !!cmd.crouch;
    b.swimming = land.heightAt(b.x, b.z) < -1.2;
    const v = b.swimming ? Math.min(b.speed, 3) : b.speed;
    b.x += Math.sin(b.heading) * v * dt;
    b.z -= Math.cos(b.heading) * v * dt;
    b.y = Math.max(land.heightAt(b.x, b.z), -1.2);
    b.still = b.speed < 0.3 ? b.still + dt : 0;
  };
  b.body = () => ({
    form: 'human', kind, pos: [b.x, b.y + 1, b.z], x: b.x, y: b.y, z: b.z, yaw: b.heading, heading: b.heading, pitch: 0, speed: b.speed, agl: 1, roll: 0,
    crouch: b.crouch, swimming: b.swimming, breath: b.breath, winded: b.winded, airborne: false, singing: false, skim: 0, tuck: 0, size: S ? S.length : 1,
  });
  return b;
}
