import { addNormalBall, normalBalls } from './kinds.ts';
import {
  BOOST_MAX_SECONDS,
  BOOST_SECONDS,
  boostCost,
  steelBreakerCost,
  type UpgradeId,
  upgradeCost,
  upgradeDef,
} from './balance.ts';
import { incomePerSecond } from './sim.ts';
import { furthestRoom, type GameState, roomOf } from './state.ts';
import { spendTokens } from './tokens.ts';
import { nextSteel, STEEL_AFTER, steelEnd } from './zones.ts';

export function isMaxed(state: GameState, id: UpgradeId): boolean {
  return state.levels[id] >= upgradeDef(id).maxLevel;
}

export function nextCost(state: GameState, id: UpgradeId): number {
  return upgradeCost(id, state.levels[id]);
}

export function buyUpgrade(state: GameState, id: UpgradeId): boolean {
  if (isMaxed(state, id) || !spendTokens(state, nextCost(state, id))) return false;
  state.levels[id] += 1;
  if (id === 'balls') addNormalBall(state);
  return true;
}

/** The same for every mix, and not cheaper in steel rooms, so buying at the right moment gains nothing. */
export function currentBoostCost(state: GameState): number {
  return boostCost(incomePerSecond({ ...state, heavy: 0, collector: 0, breaker: Infinity }));
}

/** Boosts can be queued, as long as a full one still fits under the limit. */
export function boostFits(state: GameState): boolean {
  return state.boostSeconds + BOOST_SECONDS <= BOOST_MAX_SECONDS;
}

export function buyBoost(state: GameState): boolean {
  if (!boostFits(state) || normalBalls(state) < 1 || !spendTokens(state, currentBoostCost(state))) return false;
  state.boostSeconds += BOOST_SECONDS;
  return true;
}

/** The steel breaker unlocks when the first stretch of steel is cleared. */
export function breakerUnlocked(state: GameState): boolean {
  return furthestRoom(state) >= steelEnd(STEEL_AFTER);
}

export function hasBreaker(state: GameState): boolean {
  return state.breaker > roomOf(state);
}

/** For the steel rooms that are left in this stretch, or for the whole next one. */
export function currentBreakerCost(state: GameState): number {
  const room = roomOf(state);
  return steelBreakerCost(nextSteel(room), steelEnd(room));
}

export function buyBreaker(state: GameState): boolean {
  if (!breakerUnlocked(state) || hasBreaker(state) || !spendTokens(state, currentBreakerCost(state))) return false;
  state.breaker = steelEnd(roomOf(state));
  return true;
}
