// Shared domain types for Hunt mode, skins, spells, and Life ecosystem hooks.

export type SkinKind =
  | 'hare'
  | 'deer'
  | 'wolf'
  | 'bear'
  | 'aurochs'
  | 'flamingo'
  | 'eagle'
  | 'raven'
  | 'fish'
  | 'follower';

export type WornGroundKind = 'person' | 'hare' | 'deer' | 'wolf' | 'bear' | 'aurochs';
export type SkinStatus = 'raw' | 'set';

export interface HuntVerbs {
  readonly bite: boolean;
  readonly mouth: boolean;
  readonly cast: boolean;
  readonly ward: boolean;
  readonly wear: boolean;
  readonly plain: boolean;
  readonly back: boolean;
  readonly shed: boolean;
}

export interface LifeHooks {
  onSetPlayer?(player: any, body: any): void;
  eagle?(life: any, c: any, dt: number): void;
  wolf?(life: any, c: any, dt: number): void;
  bear?(life: any, c: any, dt: number): void;
}
