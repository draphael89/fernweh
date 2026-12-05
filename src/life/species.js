// Who lives here. Sizes in metres, speeds in m/s, ranges in metres.
// The simulation reads the behaviour numbers; the creature view reads the body numbers.
export const SPECIES = {
  hare: {
    realm: 'land', mass: 4, length: 0.6, height: 0.42, walk: 1.0, trot: 4, run: 13.5, stamina: 7,
    sight: 70, fov: 5.7, hearing: 60, smell: 25, group: [2, 5],
  },
  deer: {
    realm: 'land', mass: 90, length: 1.9, height: 1.2, walk: 1.4, trot: 5, run: 14.4, stamina: 13,
    sight: 120, fov: 5.2, hearing: 95, smell: 80, group: [6, 12],
  },
  aurochs: {
    realm: 'land', mass: 800, length: 3.2, height: 2.0, walk: 1.2, trot: 4, run: 11.5, stamina: 24,
    sight: 90, fov: 4.8, hearing: 75, smell: 60, group: [14, 34],
  },
  wolf: {
    realm: 'land', mass: 45, length: 1.6, height: 0.9, walk: 1.6, trot: 5.5, run: 14.8, stamina: 30,
    sight: 150, fov: 3.8, hearing: 120, smell: 260, group: [3, 6],
  },
  bear: {
    realm: 'land', mass: 320, length: 2.4, height: 1.35, walk: 1.1, trot: 4, run: 11.8, stamina: 11,
    sight: 85, fov: 3.6, hearing: 75, smell: 320, group: [1, 1],
  },
  eagle: {
    realm: 'air', mass: 6, length: 1.0, height: 0.4, span: 2.6, walk: 11, trot: 18, run: 48, stoop: 85, stamina: 12,
    sight: 320, fov: 4.2, hearing: 80, smell: 0, group: [1, 2],
  },
  raven: {
    realm: 'air', mass: 1.2, length: 0.65, height: 0.25, span: 1.4, walk: 9, trot: 13, run: 22, stamina: 30,
    sight: 260, fov: 5.0, hearing: 120, smell: 90, group: [5, 11],
  },
  flamingo: {
    realm: 'wade', mass: 3, length: 1.0, height: 1.5, span: 1.6, walk: 0.6, trot: 3, run: 11, stamina: 20,
    sight: 90, fov: 5.5, hearing: 80, smell: 0, group: [14, 36],
  },
  fish: {
    realm: 'water', mass: 1, length: 0.55, height: 0.18, walk: 1.2, trot: 2.5, run: 6, stamina: 9,
    sight: 22, fov: 5.5, hearing: 30, smell: 10, group: [30, 60],
  },
  dolphin: {
    realm: 'water', mass: 180, length: 2.6, height: 0.6, walk: 4, trot: 8, run: 15, stamina: 20,
    sight: 90, fov: 5.0, hearing: 220, smell: 0, group: [4, 8],
  },
  serpent: {
    realm: 'water', mass: 9000, length: 44, height: 3.2, walk: 4, trot: 9, run: 24, stamina: 14,
    sight: 160, fov: 4.4, hearing: 320, smell: 400, group: [1, 1],
  },
};

export const SPECIES_NAMES = Object.keys(SPECIES);
