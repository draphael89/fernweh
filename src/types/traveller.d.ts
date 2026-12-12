// Discriminated-union locomotion state and extension seam for src/sim/traveller.js.
import type { Vec2, Vec3 } from './core.d.ts';

export type TravellerForm = 'bird' | 'landing' | 'human' | 'dolphin';
export type LandingIntent = 'gallop' | 'canter' | 'trot' | 'halt';

export interface LookAngles {
  yaw: number;
  pitch: number;
}

export interface LandingSpot {
  x: number;
  z: number;
  h: number;
  cost?: number;
  rank?: number;
  heading?: number;
}

export interface SwoopState {
  spot: LandingSpot;
  t: number;
  again: number;
  stale: boolean;
}

export interface LandingState {
  t: number;
  T: number;
  p0: Vec3;
  p1: Vec3;
  spot: LandingSpot;
  wet: boolean;
  yaw0: number;
  pitch0: number;
  speed0: number;
  intent: LandingIntent;
  yaw: number;
  v0: Vec3;
}

export interface LaunchState {
  t: number;
  from: Record<string, any>;
  run: Vec2;
  was: number;
  carried: number;
}

export interface LeapState {
  t: number;
  velocity: Vec3;
}

export interface CaughtState {
  t: number;
  by: string;
  moved: boolean;
}

export type LocomotionState =
  | { tag: 'bird'; swoop: SwoopState | null; lift: number; launch: LaunchState | null }
  | { tag: 'landing'; landing: LandingState }
  | { tag: 'human'; appear: number }
  | { tag: 'dolphin'; leap: LeapState | null };

export interface TravellerUpdateOpts {
  look?: Vec2;
  locked?: boolean;
  blockers?: any[];
  obstacles?: any[];
  simTime?: number;
  mantle?: any;
  foldedPosition?: any;
  gardenContact?: any;
  reef?: any;
}

export interface TravellerExtension {
  active(): boolean;
  beforeUpdate?(dt: number, cmd: Record<string, any>, opts: TravellerUpdateOpts): TravellerUpdateOpts;
  updateGround?(dt: number, cmd: Record<string, any>, opts: TravellerUpdateOpts): void;
  afterUpdate?(wasForm: TravellerForm): void;
  body?(look: LookAngles): Record<string, any>;
  pose?(alpha: number): Record<string, any>;
  figure?(alpha: number, breeze: Vec2): Record<string, any> | null;
  aim?(dt: number, opts: Record<string, any>): void;
  canSeize?(by: string): boolean;
  canDive?(): boolean;
  perch?(): LandingSpot | null;
  onSeized?(by: string): void;
  onDive?(): void;
  onWake?(): void;
  onReset?(): void;
}
