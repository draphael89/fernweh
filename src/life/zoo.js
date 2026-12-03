// Every species in every animation, standing in rows ahead of a point: a fixture for
// building and judging the creature view. Deterministic in t.
import { SPECIES_NAMES, SPECIES } from './species.js';

const LAND_ANIMS = ['idle', 'graze', 'move', 'stalk', 'attack', 'eat', 'rest', 'dead', 'alert', 'rear'];
const OTHER_ANIMS = ['idle', 'move', 'attack', 'eat', 'rest', 'dead'];
const HUMAN_ANIMS = ['idle', 'walk', 'run', 'jump', 'fall', 'swim', 'read', 'sing', 'hurt'];

export function makeZoo({ x, z, yaw }, surfaceAt) {
  const fwd = [Math.sin(yaw), -Math.cos(yaw)], right = [Math.cos(yaw), Math.sin(yaw)];
  const at = (ahead, across) => [x + fwd[0] * ahead + right[0] * across, z + fwd[1] * ahead + right[1] * across];
  return (t) => {
    const creatures = [];
    let row = 0, ahead = 7;
    for (const sp of SPECIES_NAMES) {
      const S = SPECIES[sp];
      const anims = S.realm === 'land' ? LAND_ANIMS : OTHER_ANIMS;
      const gap = Math.max(S.length, S.span || 0) * 1.5 + 0.8;
      ahead += gap;
      anims.forEach((anim, i) => {
        const [px, pz] = at(sp === 'serpent' ? 150 + i * 14 : ahead, (i - (anims.length - 1) / 2) * gap);
        const speed = anim === 'move' ? S.trot : anim === 'stalk' ? S.walk * 0.6 : anim === 'attack' ? S.run : 0;
        const ground = surfaceAt(px, pz);
        const y = S.realm === 'air' ? ground + 6 + i * 0.5 : S.realm === 'water' ? (sp === 'dolphin' ? 0.4 : -0.8) : ground;
        creatures.push({
          id: row * 100 + i, sp, x: px, z: pz, y, grounded: S.realm === 'land' || S.realm === 'wade',
          heading: yaw + Math.PI / 2, pitch: 0, speed, phase: (t * Math.max(speed, S.walk)) / (S.length * 1.4),
          anim, t, size: i % 4 === 3 ? 0.55 : 1, tint: (i * 0.37) % 1, coat: sp === 'wolf' || sp === 'hare' ? Math.floor(i / 3) % 4 : 0,
        });
      });
      row++;
    }
    const k = Math.floor(t / 3) % HUMAN_ANIMS.length;
    const [hx, hz] = at(6, -2.5);
    const anim = HUMAN_ANIMS[k];
    const speed = anim === 'run' ? 7 : anim === 'walk' ? 2.8 : 0;
    const wanderer = {
      x: hx, y: surfaceAt(hx, hz), z: hz, heading: yaw + Math.PI * 0.75, speed, phase: (t * Math.max(speed, 1)) / 1.5,
      lean: 0, anim, t: t % 3, wind: [3, 1.5], appear: 1,
    };
    return { creatures, wanderer };
  };
}
