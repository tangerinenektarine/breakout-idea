/** The kinds of balls. Numbers are relative to a normal ball; the tuning is in balance.ts. */
import { BALL_R, ballCountAt, HEAVY } from './balance.ts';
import { type GameState, roomOf } from './state.ts';

export interface Kind {
  speed: number;
  damage: number;
  /** Does Double speed work on it? */
  boosts: boolean;
  radius: number;
}

export const NORMAL: Kind = { speed: 1, damage: 1, boosts: true, radius: BALL_R };
export const HEAVY_KIND: Kind = HEAVY;
export const KIND_LIST: readonly Kind[] = [NORMAL, HEAVY_KIND];

/** Heavy balls come with clearing a milestone room. */
export function heavyUnlocked(state: GameState): boolean {
  return roomOf(state) >= HEAVY.unlockRoom;
}

export function normalBalls(state: GameState): number {
  return ballCountAt(state.levels.balls) - state.heavy;
}

/** Choose how many of the balls are heavy. Free, any time. */
export function setHeavy(state: GameState, count: number): void {
  if (!heavyUnlocked(state)) return;
  state.heavy = Math.min(ballCountAt(state.levels.balls), Math.max(0, Math.floor(count) || 0));
}

/** The first balls are the heavy ones. */
export function kindOfBall(state: GameState, index: number): Kind {
  return index < state.heavy ? HEAVY_KIND : NORMAL;
}
