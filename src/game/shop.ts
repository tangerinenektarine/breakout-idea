import { addNormalBall, isUnlocked, type KindId, KIND_IDS, normalBalls } from './kinds.ts';
import {
  BALL_LEVELS_ROOM,
  ballLevelCost,
  MAX_BALL_LEVEL,
  BOOST_MAX_SECONDS,
  BOOST_SECONDS,
  boostCost,
  MAX_RECENT_BOOSTS,
  steelBreakerCost,
  type UpgradeId,
  upgradeCost,
  upgradeDef,
  BREAKER_WORTH_SECONDS,
  wallHealth,
} from './balance.ts';
import { tally } from './goals.ts';
import { perkEffect } from './perks.ts';
import { incomePerSecond, secondsPerRoom } from './sim.ts';
import { furthestRoom, type GameState, roomOf } from './state.ts';
import { boostDrain } from './talents.ts';
import { spendTokens } from './tokens.ts';
import { nextSteel, STEEL_AFTER, steelCleared, steelEnd, steelEndAfter } from './zones.ts';

export function isMaxed(state: GameState, id: UpgradeId): boolean {
  return state.levels[id] >= upgradeDef(id).maxLevel;
}

/** Can it be bought now, or is it still behind another one? */
export function isOpen(state: GameState, id: UpgradeId): boolean {
  const { after } = upgradeDef(id);
  return !isMaxed(state, id) && (after === undefined || isMaxed(state, after));
}

const discount = (state: GameState, cost: number): number => Math.round(cost * perkEffect(state, 'discount'));

export function nextCost(state: GameState, id: UpgradeId): number {
  return discount(state, upgradeCost(id, state.levels[id], state.unit));
}

/** Can this upgrade be bought so many times at once? */
export function canBuyMany(state: GameState, id: UpgradeId, times: number): boolean {
  let cost = 0;
  for (let n = 0; n < times; n++) cost += discount(state, upgradeCost(id, state.levels[id] + n, state.unit));
  return isOpen(state, id) && state.levels[id] + times <= upgradeDef(id).maxLevel && cost <= state.tokens;
}

export function buyUpgrade(state: GameState, id: UpgradeId): boolean {
  if (!isOpen(state, id) || !spendTokens(state, nextCost(state, id))) return false;
  state.levels[id] += 1;
  if (id === 'balls') addNormalBall(state);
  tally(state, 'buy');
  if (id === 'power' || id === 'balls') tally(state, id);
  else if (id === 'bounty') tally(state, 'payout');
  return true;
}

/** Levels for the kinds of balls unlock when this room is cleared, and stay after a new run. */
export function ballLevelsUnlocked(state: GameState): boolean {
  return furthestRoom(state) >= BALL_LEVELS_ROOM;
}

export function bestBallLevel(state: GameState): number {
  return Math.max(...KIND_IDS.map((id) => state.ballLevels[id]));
}

export function nextBallLevelCost(state: GameState, id: KindId): number {
  return discount(state, ballLevelCost(state.ballLevels[id], bestBallLevel(state), state.unit));
}

export function canLevelBall(state: GameState, id: KindId): boolean {
  return ballLevelsUnlocked(state) && (id === 'normal' || isUnlocked(state, id))
    && state.ballLevels[id] < MAX_BALL_LEVEL && state.tokens >= nextBallLevelCost(state, id);
}

export function levelBall(state: GameState, id: KindId): boolean {
  if (!canLevelBall(state, id) || !spendTokens(state, nextBallLevelCost(state, id))) return false;
  state.ballLevels[id] += 1;
  tally(state, 'level');
  return true;
}

/**
 * The game with only normal balls and without steel: changing balls or waiting for a moment changes nothing.
 * They count as having your best level and no boost for their kind, so that prices, gifts and goals do not depend on
 * which kind that is.
 */
export function plainly(state: GameState): GameState {
  return { ...state, heavy: 0, collector: 0, splitter: 0, breaker: Infinity, vault: null, perks: state.perks.filter((id) => id !== 'normal'), ballLevels: { ...state.ballLevels, normal: bestBallLevel(state) } };
}

/** Tokens per second like that. */
export function plainIncome(state: GameState): number {
  return incomePerSecond(plainly(state));
}

export function currentBoostCost(state: GameState): number {
  return boostCost(plainIncome(state) * perkEffect(state, 'cheapTriple'), state.recentBoosts);
}

/** More tokens from a boost bought now, about. Normal balls earn it, so it can be less than the price. */
export function boostEarns(state: GameState): number {
  return ((incomePerSecond(state, true) - incomePerSecond(state)) * BOOST_SECONDS) / boostDrain(state);
}

/** Boosts can be queued, as long as a full one still fits under the limit. */
export function boostFits(state: GameState): boolean {
  return state.boostSeconds + BOOST_SECONDS <= BOOST_MAX_SECONDS;
}

export function buyBoost(state: GameState): boolean {
  if (!boostFits(state) || normalBalls(state) < 1 || !spendTokens(state, currentBoostCost(state))) return false;
  state.boostSeconds += BOOST_SECONDS;
  tally(state, 'boost');
  state.recentBoosts = Math.min(MAX_RECENT_BOOSTS, state.recentBoosts + 1);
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
  return steelBreakerCost(nextSteel(room), steelEnd(room), state.unit);
}

export function buyBreaker(state: GameState): boolean {
  if (!breakerUnlocked(state) || hasBreaker(state) || !spendTokens(state, currentBreakerCost(state))) return false;
  giveBreaker(state);
  return true;
}

/** Does a steel breaker save a clear amount of time in this stretch of steel, or in the next one, at the speed of now? */
export function breakerHelps(state: GameState): boolean {
  const first = nextSteel(roomOf(state));
  const steel = { ...state, vault: null, walls: state.walls.map(() => ({ layer: first, hp: wallHealth(first) })) as GameState['walls'] };
  const slower = secondsPerRoom({ ...steel, breaker: 0 }) / secondsPerRoom({ ...steel, breaker: Infinity });
  return (steelEnd(first) - first) * secondsPerRoom({ ...state, vault: null, breaker: Infinity }) * (slower - 1) >= BREAKER_WORTH_SECONDS;
}

/** How many stretches of steel the breaker still works for, with the one you are in. */
export function breakerStretches(state: GameState): number {
  return hasBreaker(state) ? steelCleared(state.breaker) - steelCleared(roomOf(state)) : 0;
}

export function giveBreaker(state: GameState, stretches = 1): void {
  state.breaker = steelEndAfter(roomOf(state), stretches);
  tally(state, 'breaker');
}
