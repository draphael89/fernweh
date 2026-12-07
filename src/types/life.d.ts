// Strict domain contracts for the headless 15 Hz ecosystem simulation (src/life/*).

export type SpeciesId =
  | 'hare'
  | 'deer'
  | 'aurochs'
  | 'wolf'
  | 'bear'
  | 'eagle'
  | 'raven'
  | 'flamingo'
  | 'fish'
  | 'dolphin'
  | 'serpent';

export type ActorKind = SpeciesId | 'human' | 'bird' | 'friend';

export type Realm = 'land' | 'air' | 'wade' | 'water';

export type CreatureState =
  | 'calm'
  | 'graze'
  | 'rest'
  | 'alert'
  | 'flee'
  | 'hide'
  | 'defend'
  | 'driven'
  | 'stalk'
  | 'chase'
  | 'hunt'
  | 'charge'
  | 'stoop'
  | 'feed'
  | 'gather'
  | 'shadow'
  | 'follow'
  | 'fly'
  | 'rise'
  | 'accompany'
  | 'gaze'
  | 'dead';

export type CreatureAnim =
  | 'idle'
  | 'move'
  | 'graze'
  | 'eat'
  | 'rest'
  | 'alert'
  | 'stalk'
  | 'rear'
  | 'attack'
  | 'dead';

export interface SpeciesSpec {
  readonly realm: Realm;
  readonly mass: number;
  readonly length: number;
  readonly height: number;
  readonly span?: number;
  readonly walk: number;
  readonly trot: number;
  readonly run: number;
  readonly stamina: number;
  readonly sight: number;
  readonly fov: number;
  readonly hearing: number;
  readonly smell: number;
  readonly group: readonly [number, number];
  readonly prey: readonly SpeciesId[];
  readonly fears: readonly ActorKind[];
  readonly meals: number;
  readonly appetite: number;
  readonly breed: readonly [number, number] | null;
  readonly room: number;
  readonly packNeed: number;
  readonly biteRate: number;
  readonly biteGain: number;
  readonly agility: number;
  readonly accel: number;
  readonly nightVision: number;
}

export interface ActorSpec {
  readonly realm: Realm;
  readonly mass: number;
  readonly length: number;
  readonly height: number;
  readonly walk: number;
  readonly trot: number;
  readonly run: number;
  readonly sight: number;
  readonly fov: number;
  readonly hearing: number;
  readonly smell: number;
  readonly prey: readonly SpeciesId[];
  readonly fears: readonly ActorKind[];
  readonly meals: number;
  readonly appetite: number;
  readonly breed: readonly [number, number] | null;
  readonly room: number;
  readonly packNeed: number;
  readonly biteRate: number;
  readonly biteGain: number;
  readonly agility: number;
  readonly accel: number;
  readonly nightVision: number;
}

export interface SenseActor {
  id: number;
  sp: ActorKind;
  S: ActorSpec;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  alive: boolean;
  gone?: boolean;
  guest?: boolean;
  crouch?: boolean;
  hidden: number;
  meat?: number;
  avoid?: number;
  target: number;
  state: CreatureState;
  anim: CreatureAnim;
  huntEv?: number | null;
}

export interface SenseWorld {
  readonly interactions: boolean;
  readonly time: number;
  readonly light: number;
  readonly fog: number;
  readonly rain: number;
  readonly wind: readonly [number, number];
  readonly land: {
    height(x: number, z: number): number;
    forest(x: number, z: number): number;
  };
  readonly hash: Map<number, SenseActor[]>;
}

export interface DangerHit {
  o: SenseActor;
  level: number;
}
