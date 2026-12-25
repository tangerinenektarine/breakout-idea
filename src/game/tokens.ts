/**
 * The only place tokens are added or removed. A new way to get tokens is a new
 * TokenSource and a call to grantTokens. Tokens that are earned get the bonus from
 * New run, from goals and from the boosts of a run; tokens that are given in another way should not.
 */
import { PERK_PAY } from './balance.ts';
import { goalBonus } from './goals.ts';
import { clamp } from './numbers.ts';
import { hasPerk } from './perks.ts';
import type { GameState } from './state.ts';

export type TokenSource = 'wall' | 'room' | 'milestone' | 'hit' | 'star' | 'surprise' | 'goal' | 'test';

const EARNED: ReadonlySet<TokenSource> = new Set(['wall', 'room', 'milestone', 'hit']);

/** All tokens earned are multiplied by this. */
export const earnBonus = (state: GameState): number => state.bonus * goalBonus(state) * (hasPerk(state, 'pay') ? PERK_PAY : 1);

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
