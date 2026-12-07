// Typed event maps, effect cues, and discriminated AppMode for main/audio/view/render boundaries.
import type { Vec3 } from './core.d.ts';
import type { TravellerForm } from './traveller.d.ts';

export type SheetKind = 'journal' | 'help' | 'menu';

export interface PhotoOrbit {
  yaw: number;
  pitch: number;
  distance: number;
}

export type AppMode =
  | { tag: 'title' }
  | { tag: 'fly'; sheet: SheetKind | null }
  | { tag: 'photo'; orbit: PhotoOrbit };

export type SurfaceKind = 'grass' | 'sand' | 'snow' | 'rock' | 'forest' | 'water';

export type CreatureCallEvent =
  | 'howl' | 'growl' | 'roar' | 'alarm' | 'caw' | 'cry'
  | 'stampede' | 'kill' | 'chitter' | 'podWhistle' | 'serpent' | 'breach' | 'thunder';

export interface CreatureCallPayload {
  distance?: number;
  pan?: number;
  pack?: number;
  sp?: string;
  size?: number;
}

export interface AudioEventMap {
  flap: { strength?: number };
  discover: { kind?: string; quiet?: boolean };
  flow: { value?: number };
  chain: { step?: number; source?: string; value?: number };
  nearmiss: { side?: number; strength?: number; value?: number };
  break: { value?: number };
  visit: Record<string, any>;
  constellation: Record<string, any>;
  chime: { step?: number };
  beast: { stage?: 'coming' | 'leaving' | string };
  light: Record<string, any>;
  launch: { strength?: number };
  slingshot: { strength?: number };
  slopeSurf: { strength?: number };
  skybolt: { empowered?: boolean };
  cinderbolt: { charge?: boolean };
  parry: { perfect?: boolean };
  clash: { strength?: number };
  groundSlash: { heavy?: boolean };
  victory: Record<string, any>;
  worldEcho: { pan?: number; resonance?: number; distance?: number | null };
  region: { biome?: string; name?: string };
  gate: { index?: number };
  abyssalEye: { action: string; pan?: number; range?: number; choir?: boolean; role?: number; ridge?: boolean };
  dolphinClick: Record<string, any>;
  dolphinEcho: { pan?: number; range?: number; kind?: string; taps?: number; target?: any; text?: string };
  splash: { strength?: number; kind?: string; pos?: Vec3; velocity?: Vec3 };
  thud: { strength?: number };
  roll: Record<string, any>;
  whale: { distance?: number; pan?: number; behind?: number; x?: number; z?: number };
  shutter: Record<string, any>;
  approach: { duration?: number };
  transform: { to: TravellerForm; surface?: SurfaceKind; speed?: number };
  hoof: { speed?: number; surface?: SurfaceKind; gait?: string; leg?: string };
  step: { speed?: number; surface?: SurfaceKind };
  jump: Record<string, any>;
  land: { surface?: SurfaceKind; strength?: number };
  glyph: { index?: number; label?: string };
  figure: { label?: string };
  meteor: Record<string, any>;
  omen: { stage?: number };
  arrival: Record<string, any>;
  gaze: Record<string, any>;
  caught: { by?: string };
  wake: Record<string, any>;
  song: { on?: boolean };
  answer: Record<string, any>;
  giant: { what: string; distance?: number; pan?: number; wet?: boolean; x?: number; y?: number; z?: number; strength?: number; label?: string };
  howl: CreatureCallPayload;
  growl: CreatureCallPayload;
  roar: CreatureCallPayload;
  alarm: CreatureCallPayload;
  caw: CreatureCallPayload;
  cry: CreatureCallPayload;
  stampede: CreatureCallPayload;
  kill: CreatureCallPayload;
  chitter: CreatureCallPayload;
  podWhistle: CreatureCallPayload;
  serpent: CreatureCallPayload;
  breach: CreatureCallPayload;
  thunder: CreatureCallPayload;
}

export type AudioEventName = keyof AudioEventMap;

export interface JuiceEventMap {
  thud: { strength?: number };
  splash: { strength?: number; kind?: string };
  transform: { to: TravellerForm; surface?: SurfaceKind; speed?: number };
  takeoff: Record<string, any>;
  land: { strength?: number; surface?: SurfaceKind };
  gate: { index?: number };
  nearmiss: { side?: number; strength?: number };
  roll: Record<string, any>;
  launch: { strength?: number };
  visit: Record<string, any>;
  constellation: Record<string, any>;
  chime: { step?: number };
  light: Record<string, any>;
  break: { value?: number };
  hoof: { speed?: number; surface?: SurfaceKind; leg?: string };
  impact: { strength?: number; through?: boolean; what?: string; x?: number; y?: number; z?: number; r?: number };
  surge: { step?: number };
  slingshot: { strength?: number };
  slopeSurf: { strength?: number };
  worldEcho: { reach?: number; colour?: Vec3 };
  skybolt: { colour?: Vec3 };
  parry: { deflected?: boolean };
  perfectDodge: Record<string, any>;
  groundSlash: { colour?: Vec3; reach?: number; crimson?: boolean };
  victory: Record<string, any>;
  caught: { by?: string };
}

export type JuiceEventName = keyof JuiceEventMap;

export type EffectCueName =
  | 'takeoff' | 'landing' | 'land' | 'impact' | 'surge' | 'thud' | 'splash'
  | 'whip' | 'feathers' | 'shed' | 'gate' | 'chime' | 'visit' | 'constellation'
  | 'light' | 'launch' | 'hoof' | 'slingshot' | 'worldEcho' | 'slipstream'
  | 'skybolt' | 'parry' | 'perfectDodge' | 'groundSlash' | 'victory';

export interface EffectCueData {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  form: TravellerForm;
  surface?: SurfaceKind;
  strength?: number;
  side?: number;
  step?: number;
  leg?: string;
  flow?: number;
  what?: string;
  through?: boolean;
  at?: Vec3 | null;
  size?: number;
  colour?: Vec3;
  deflected?: boolean;
  reach?: number;
  crimson?: boolean;
}

export type EffectCueHandler = (name: EffectCueName, data: EffectCueData) => void;
