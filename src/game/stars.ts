/**
 * Stars, the rare tokens, and the treats they buy. The only place stars are gained or spent.
 *
 * Every stretch of steel cleared for the first time ever gives one. They follow from the furthest
 * room, so a new run cannot earn them again, and older saves have theirs at once. Every tenth goal
 * gives one, and surprises rarely hold one; those are counted in the save, and so are the spent ones.
 */
import { STAR_COST, STAR_HOURS } from './balance.ts';
import { tally } from './goals.ts';
import { breakerUnlocked, giveBreaker, hasBreaker, plainIncome } from './shop.ts';
import { furthestRoom, type GameState } from './state.ts';
import { grantTokens } from './tokens.ts';
import { steelCleared } from './zones.ts';

export type TreatId = 'breaker' | 'income';
export const TREATS: readonly TreatId[] = ['breaker', 'income'];

export function starsEarned(state: GameState): number {
  return steelCleared(furthestRoom(state)) + state.starsFound;
}

/** From a surprise or a goal. */
export function addFoundStar(state: GameState): void {
  state.starsFound += 1;
}

export function starsLeft(state: GameState): number {
  return Math.max(0, starsEarned(state) - state.starsSpent);
}

/** Tokens the income treat gives now. */
export function treatIncome(state: GameState): number {
  return Math.round(plainIncome(state) * STAR_HOURS * 3600);
}

export function canUseStars(state: GameState, id: TreatId): boolean {
  return starsLeft(state) >= STAR_COST[id] && (id !== 'breaker' || (breakerUnlocked(state) && !hasBreaker(state)));
}

export function useStars(state: GameState, id: TreatId): boolean {
  if (!canUseStars(state, id)) return false;
  state.starsSpent += STAR_COST[id];
  tally(state, 'star');
  if (id === 'breaker') giveBreaker(state);
  else grantTokens(state, treatIncome(state), 'star');
  return true;
}
