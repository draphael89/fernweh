// Core mathematical, RNG, loop, and pacing types shared across Fernweh.

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
export type Quat = [number, number, number, number];
export type Plane = [number, number, number, number];
export type Mat4 = Float32Array;

export interface Rng {
  (): number;
  range(a: number, b: number): number;
  int(n: number): number;
  pick<T>(arr: readonly T[]): T;
  sign(): -1 | 1;
}

export interface LoopProbe {
  readonly on: boolean;
  frame(now: number, ticks: number, updateMs: number, drawMs: number): void;
}

export interface LoopOptions {
  update: (dt: number) => void;
  draw: (alpha: number, dt: number) => void;
  probe?: LoopProbe | null;
  halted?: (() => boolean) | null;
  rate?: (() => number) | null;
}

export interface Loop {
  readonly tick: number;
  readonly paused: boolean;
  start(): void;
  stop(): void;
  pause(on?: boolean): void;
  step(n?: number): void;
}

export interface PaceState {
  quality: number;
  grassTarget: number;
  steady: number;
  meadowSteady: number;
  ceiling: number;
  since: number;
  climbed: boolean;
}

export interface PaceSample {
  typical: number;
  late: number;
  grass: number;
}

export interface HandDownState {
  from: number;
  took: number;
}

export interface HandState {
  steady: number;
  ceiling: number;
  since: number;
  climbed: boolean;
  resizes: number;
  pace: number;
  down: HandDownState | null;
  wait: number;
  left: number;
  spell: number;
  before: number;
  up: number;
}

export interface HandPace {
  state: HandState;
  frame(dt: number, quality: number, judged?: boolean): number | null;
}
