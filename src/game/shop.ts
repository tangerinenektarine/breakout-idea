import { addNormalBall, normalBalls } from './kinds.ts';
import {
  BOOST_MAX_SECONDS,
  BOOST_SECONDS,
  boostCost,
  type UpgradeId,
  upgradeCost,
  upgradeDef,
} from './balance.ts';
import { incomePerSecond } from './sim.ts';
import type { GameState } from './state.ts';
import { spendTokens } from './tokens.ts';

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

/** The same for every mix, so changing the balls around a purchase gains nothing. */
export function currentBoostCost(state: GameState): number {
  return boostCost(incomePerSecond({ ...state, heavy: 0, collector: 0 }));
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
