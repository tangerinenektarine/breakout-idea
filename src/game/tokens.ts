/**
 * The only place tokens are added or removed. A new way to get tokens is a new
 * TokenSource and a call to grantTokens. Tokens that are earned get the bonus from
 * New run, from goals and from the boosts of a run; tokens that are given in another way should not.
 */
import { goalBonus } from './goals.ts';
import { lnWallReward } from './balance.ts';
import { clamp, unitFor } from './numbers.ts';
import { perkEffect } from './perks.ts';
import { type GameState, roomOf } from './state.ts';

export type TokenSource = 'wall' | 'room' | 'milestone' | 'hit' | 'star' | 'surprise' | 'goal' | 'test';

const EARNED: ReadonlySet<TokenSource> = new Set(['wall', 'room', 'milestone', 'hit']);

/** All tokens earned are multiplied by this. */
export const earnBonus = (state: GameState): number => state.bonus * goalBonus(state) * perkEffect(state, 'pay');

/**
 * Counts tokens in a larger unit once they get too large: see numbers.ts. Call it when a room was cleared and
 * before anything that adds up tokens. Returns what earlier amounts are to be multiplied by.
 */
export function keepInRange(state: GameState): number {
  const most = Math.max(lnWallReward(roomOf(state), state.levels.bounty) / Math.LN10, state.tokens > 0 ? Math.log10(state.tokens) + state.unit : 0);
  const unit = unitFor(most, state.unit);
  if (unit === state.unit) return 1;
  const factor = 10 ** (state.unit - unit);
  state.unit = unit;
  state.tokens *= factor;
  return factor;
}

/** Returns what was really added. */
export function grantTokens(state: GameState, amount: number, source: TokenSource): number {
  const granted = clamp(EARNED.has(source) ? Math.round(amount * earnBonus(state)) : amount);
  state.tokens = clamp(state.tokens + granted);
  return granted;
}

export function spendTokens(state: GameState, amount: number): boolean {
  if (!(amount >= 0) || state.tokens < amount) return false;
  state.tokens = clamp(state.tokens - amount);
  return true;
}
