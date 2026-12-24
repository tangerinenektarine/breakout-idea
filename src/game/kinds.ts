/** The kinds of balls. Numbers are relative to a normal ball; the tuning is in balance.ts. */
import { BALL_R, ballCountAt, COLLECTOR, HEAVY } from './balance.ts';
import { type GameState, roomOf } from './state.ts';

export interface Kind {
  speed: number;
  damage: number;
  /** Does Double speed work on it? */
  boosts: boolean;
  radius: number;
  /** How much every hit pays by itself. */
  pay: number;
}
export type Special = 'heavy' | 'collector';

export const NORMAL: Kind = { speed: 1, damage: 1, boosts: true, radius: BALL_R, pay: 0 };
export const SPECIAL = { heavy: HEAVY, collector: COLLECTOR };
export const KIND_LIST: readonly Kind[] = [NORMAL, HEAVY, COLLECTOR];

/** Special kinds come with clearing a milestone room. */
export function isUnlocked(state: GameState, id: Special): boolean {
  return roomOf(state) >= SPECIAL[id].unlockRoom;
}

export function normalBalls(state: GameState): number {
  return ballCountAt(state.levels.balls) - state.heavy - state.collector;
}

/** Balls that Double speed works on. */
export function boostableBalls(state: GameState): number {
  return ballCountAt(state.levels.balls) - state.heavy;
}

/** Choose how many balls are of a kind. Free, any time. Takes normal balls first, then the other kind. */
export function setKind(state: GameState, id: Special, count: number): void {
  if (!isUnlocked(state, id)) return;
  const balls = ballCountAt(state.levels.balls);
  const other = id === 'heavy' ? 'collector' : 'heavy';
  state[id] = Math.min(balls, Math.max(0, Math.floor(count) || 0));
  state[other] = Math.min(state[other], balls - state[id]);
}

/** Heavy balls come first, collectors last, normal ones in between. */
export function kindOfBall(state: GameState, index: number): Kind {
  if (index < state.heavy) return HEAVY;
  return index >= ballCountAt(state.levels.balls) - state.collector ? COLLECTOR : NORMAL;
}
