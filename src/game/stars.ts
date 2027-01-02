/**
 * Stars, the rare tokens, and the treats they buy. The only place stars are gained or spent.
 * Stars are for help right now, and keystones (workshop.ts) for help in every run. Stars also buy looks (looks.ts),
 * which stay but help nobody.
 *
 * Every stretch of steel cleared for the first time ever gives one. They follow from the furthest
 * room, so a new run cannot earn them again, and older saves have theirs at once. Every tenth goal
 * and the last goal of a new run give one, and surprises rarely hold one; those are counted in the save, and so are the spent ones.
 */
import { GOLDEN, LONG_AWAY_SECONDS, STAR_BREAKER_STRETCHES, STAR_COST, STAR_EXTRA_BOOST, STAR_HOURS, STAR_SWAP_BOOST, VAULT } from './balance.ts';
import { fillGoals, goalsUnlocked, replaceUnfinished, tally, unfinished } from './goals.ts';
import { startRush } from './golden.ts';
import { lookInfo, type LookId, ownsLook, type Part, wearLook } from './looks.ts';
import { awayCap, type PerkId, perksWaiting } from './perks.ts';
import { breakerUnlocked, giveBreaker, hasBreaker, plainIncome } from './shop.ts';
import { furthestRoom, type GameState } from './state.ts';
import { grantTokens } from './tokens.ts';
import { buildVault } from './vault.ts';
import { steelCleared } from './zones.ts';

export type TreatId = keyof typeof STAR_COST;
export const TREATS: readonly TreatId[] = ['breaker', 'income', 'rush', 'vault', 'longer', 'fourth', 'newGoals'];

export function starsEarned(state: GameState): number {
  return steelCleared(furthestRoom(state)) + state.starsFound;
}

/** From a surprise or a goal. */
export function addFoundStar(state: GameState): void {
  state.starsFound += 1;
}

/** Stars that were used come back. */
export function giveBackStars(state: GameState, count: number): void {
  state.starsSpent = Math.max(0, state.starsSpent - count);
}

export function starsLeft(state: GameState): number {
  return Math.max(0, starsEarned(state) - state.starsSpent);
}

/** Tokens the income treat gives now. */
export function treatIncome(state: GameState): number {
  return Math.round(plainIncome(state) * STAR_HOURS * 3600);
}

export function canUseStars(state: GameState, id: TreatId): boolean {
  if (starsLeft(state) < STAR_COST[id]) return false;
  switch (id) {
    case 'breaker': return breakerUnlocked(state) && !hasBreaker(state);
    case 'rush': return furthestRoom(state) >= GOLDEN.from;
    case 'vault': return furthestRoom(state) >= VAULT.from && !state.vault;
    case 'longer': return !state.longAway && awayCap(state) < LONG_AWAY_SECONDS;
    case 'fourth': return goalsUnlocked(state) && !state.goals.fourth;
    case 'newGoals': return unfinished(state) > 0;
    default: return true;
  }
}

export function useStars(state: GameState, id: TreatId): boolean {
  if (!canUseStars(state, id)) return false;
  state.starsSpent += STAR_COST[id];
  tally(state, 'star');
  switch (id) {
    case 'breaker': giveBreaker(state, STAR_BREAKER_STRETCHES); break;
    case 'income': grantTokens(state, treatIncome(state), 'star'); break;
    case 'rush': startRush(state); break;
    case 'vault': buildVault(state); break;
    case 'longer': state.longAway = true; break;
    case 'fourth':
      state.goals.fourth = true;
      fillGoals(state);
      break;
    case 'newGoals': replaceUnfinished(state); break;
  }
  return true;
}

/** What the next extra boost of this run costs. */
export const extraBoostCost = (state: GameState): number => STAR_EXTRA_BOOST.cost * STAR_EXTRA_BOOST.growth ** state.extraPerks;

/** One more choice of boost for this run. Not while one still waits to be chosen. */
export const canBuyExtraBoost = (state: GameState): boolean => state.runs > 0 && perksWaiting(state) === 0 && starsLeft(state) >= extraBoostCost(state);

/** The choice is then offered like any other. */
export function buyExtraBoost(state: GameState): boolean {
  if (!canBuyExtraBoost(state)) return false;
  state.starsSpent += extraBoostCost(state);
  state.extraPerks += 1;
  tally(state, 'star');
  return true;
}

/** Can a boost of this run be given up for another choice? Not while one still waits to be chosen. */
export function canSwapBoost(state: GameState): boolean {
  return state.perks.length > 0 && perksWaiting(state) === 0 && starsLeft(state) >= STAR_SWAP_BOOST;
}

/** Gives up this boost, once if there are more of it. The choice that comes back is offered like any other. */
export function swapBoost(state: GameState, id: PerkId): boolean {
  const place = state.perks.lastIndexOf(id);
  if (place < 0 || !canSwapBoost(state)) return false;
  state.starsSpent += STAR_SWAP_BOOST;
  state.perks.splice(place, 1);
  tally(state, 'star');
  return true;
}

/** Buys a look and uses it. */
export function buyLook(state: GameState, part: Part, id: LookId): boolean {
  const { cost } = lookInfo(part, id);
  if (ownsLook(state.looks, part, id) || starsLeft(state) < cost) return false;
  state.starsSpent += cost;
  state.looks.owned.push(id);
  wearLook(state.looks, part, id);
  tally(state, 'star');
  return true;
}
