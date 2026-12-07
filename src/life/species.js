// @ts-check
// Who lives here. Sizes in metres, speeds in m/s, ranges in metres.
// Single source of truth for body proportions, trophic web, appetite, breeding, and movement feel.

/** @typedef {import('../types/life.d.ts').SpeciesId} SpeciesId */
/** @typedef {import('../types/life.d.ts').SpeciesSpec} SpeciesSpec */
/** @typedef {import('../types/life.d.ts').ActorSpec} ActorSpec */

/** @type {Record<SpeciesId, SpeciesSpec>} */
export const SPECIES = {
  hare: {
    realm: 'land', mass: 4, length: 0.6, height: 0.42, walk: 1.0, trot: 4, run: 13.5, stamina: 7,
    sight: 70, fov: 5.7, hearing: 60, smell: 25, group: [2, 5],
    prey: [], fears: ['wolf', 'bear', 'eagle', 'human'],
    meals: 0.8, appetite: 1 / 240, breed: [80, 170], room: 2.0, packNeed: 0,
    biteRate: 0.085, biteGain: 1, agility: 7, accel: 9, nightVision: 0.45,
  },
  deer: {
    realm: 'land', mass: 90, length: 1.9, height: 1.2, walk: 1.4, trot: 5, run: 14.4, stamina: 13,
    sight: 120, fov: 5.2, hearing: 95, smell: 80, group: [6, 12],
    prey: [], fears: ['wolf', 'bear', 'human'],
    meals: 3.6, appetite: 1 / 260, breed: [190, 330], room: 1.9, packNeed: 0,
    biteRate: 0.085, biteGain: 1, agility: 3.6, accel: 9, nightVision: 0.45,
  },
  aurochs: {
    realm: 'land', mass: 800, length: 3.2, height: 2.0, walk: 1.2, trot: 4, run: 11.5, stamina: 24,
    sight: 90, fov: 4.8, hearing: 75, smell: 60, group: [14, 34],
    prey: [], fears: ['wolf', 'bear'],
    meals: 10, appetite: 1 / 300, breed: [270, 430], room: 1.7, packNeed: 0,
    biteRate: 0.085, biteGain: 1, agility: 1.8, accel: 4, nightVision: 0.45,
  },
  wolf: {
    realm: 'land', mass: 45, length: 1.6, height: 0.9, walk: 1.6, trot: 5.5, run: 14.8, stamina: 30,
    sight: 150, fov: 3.8, hearing: 120, smell: 260, group: [3, 6],
    prey: ['deer', 'hare', 'aurochs'], fears: [],
    meals: 2, appetite: 1 / 235, breed: null, room: 1.7, packNeed: 12,
    biteRate: 0.085, biteGain: 1, agility: 3.6, accel: 9, nightVision: 0.85,
  },
  bear: {
    realm: 'land', mass: 320, length: 2.4, height: 1.35, walk: 1.1, trot: 4, run: 11.8, stamina: 11,
    sight: 85, fov: 3.6, hearing: 75, smell: 320, group: [1, 1],
    prey: ['deer', 'hare', 'fish'], fears: [],
    meals: 6, appetite: 1 / 520, breed: null, room: 1.5, packNeed: 14,
    biteRate: 0.17, biteGain: 1, agility: 2.4, accel: 9, nightVision: 0.45,
  },
  eagle: {
    realm: 'air', mass: 6, length: 1.0, height: 0.4, span: 2.6, walk: 11, trot: 18, run: 48, stamina: 12,
    sight: 320, fov: 4.2, hearing: 80, smell: 0, group: [1, 2],
    prey: ['hare', 'fish', 'flamingo'], fears: [],
    meals: 0.6, appetite: 1 / 340, breed: null, room: 1.6, packNeed: 2.5,
    biteRate: 0.085, biteGain: 1, agility: 1.9, accel: 9, nightVision: 0.45,
  },
  raven: {
    realm: 'air', mass: 1.2, length: 0.65, height: 0.25, span: 1.4, walk: 9, trot: 13, run: 22, stamina: 30,
    sight: 260, fov: 5.0, hearing: 120, smell: 90, group: [5, 11],
    prey: [], fears: [],
    meals: 0.2, appetite: 1 / 900, breed: [320, 520], room: 1.5, packNeed: 0,
    biteRate: 0.015, biteGain: 4, agility: 1.9, accel: 9, nightVision: 0.45,
  },
  flamingo: {
    realm: 'wade', mass: 3, length: 1.0, height: 1.5, span: 1.6, walk: 0.6, trot: 3, run: 11, stamina: 20,
    sight: 90, fov: 5.5, hearing: 80, smell: 0, group: [14, 36],
    prey: [], fears: ['wolf', 'bear', 'eagle', 'serpent', 'human', 'bird'],
    meals: 0.7, appetite: 1 / 400, breed: [200, 320], room: 1.6, packNeed: 0,
    biteRate: 0.085, biteGain: 1, agility: 3.6, accel: 9, nightVision: 0.45,
  },
  fish: {
    realm: 'water', mass: 1, length: 0.55, height: 0.18, walk: 1.2, trot: 2.5, run: 6, stamina: 9,
    sight: 22, fov: 5.5, hearing: 30, smell: 10, group: [30, 60],
    prey: [], fears: ['dolphin', 'serpent', 'eagle', 'bear'],
    meals: 0.2, appetite: 1 / 900, breed: [40, 90], room: 1.35, packNeed: 0,
    biteRate: 0.085, biteGain: 1, agility: 3, accel: 9, nightVision: 0.45,
  },
  dolphin: {
    realm: 'water', mass: 180, length: 2.6, height: 0.6, walk: 4, trot: 8, run: 15, stamina: 20,
    sight: 90, fov: 5.0, hearing: 220, smell: 0, group: [4, 8],
    prey: ['fish'], fears: ['serpent'],
    meals: 5, appetite: 1 / 340, breed: null, room: 1.5, packNeed: 9,
    biteRate: 0.085, biteGain: 1, agility: 3, accel: 9, nightVision: 0.45,
  },
  serpent: {
    realm: 'water', mass: 9000, length: 44, height: 3.2, walk: 4, trot: 9, run: 24, stamina: 14,
    sight: 160, fov: 4.4, hearing: 320, smell: 400, group: [1, 1],
    prey: ['dolphin', 'flamingo', 'fish'], fears: [],
    meals: 30, appetite: 1 / 1400, breed: null, room: 1, packNeed: 0,
    biteRate: 0.085, biteGain: 1, agility: 0.7, accel: 5, nightVision: 0.85,
  },
};

/** @type {ActorSpec} */
export const HUMAN_SPEC = {
  realm: 'land', length: 0.6, height: 1.75, walk: 3, trot: 5, run: 7.5,
  sight: 0, fov: 0, hearing: 0, smell: 0, mass: 70,
  prey: [], fears: [], meals: 0, appetite: 0, breed: null, room: 1, packNeed: 0,
  biteRate: 0, biteGain: 0, agility: 3.6, accel: 9, nightVision: 0.45,
};

export const SPECIES_NAMES = /** @type {SpeciesId[]} */ (Object.keys(SPECIES));
