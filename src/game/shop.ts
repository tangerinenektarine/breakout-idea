import { addNormalBall, normalBalls } from './kinds.ts';
import {
  BOOST_MAX_SECONDS,
  BOOST_SECONDS,
  boostCost,
  STEEL_DAMAGE,
  type UpgradeId,
  upgradeCost,
  upgradeDef,
} from './balance.ts';
import { incomePerSecond } from './sim.ts';
import { type GameState, roomOf } from './state.ts';
import { spendTokens } from './tokens.ts';
import { isSteel } from './zones.ts';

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
  const income = incomePerSecond({ ...state, heavy: 0, collector: 0 });
  return boostCost(isSteel(roomOf(state)) ? income / STEEL_DAMAGE : income);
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
