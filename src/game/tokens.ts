/**
 * The only place tokens are added or removed. A new way to get tokens is a new
 * TokenSource and a call to grantTokens. Tokens that are earned get the bonus from
 * New run; tokens that are given in another way should not.
 */
import { clamp } from './numbers.ts';
import type { GameState } from './state.ts';

export type TokenSource = 'wall' | 'room' | 'milestone' | 'hit' | 'star' | 'surprise' | 'test';

const EARNED: ReadonlySet<TokenSource> = new Set(['wall', 'room', 'milestone', 'hit']);

/** Returns what was really added. */
export function grantTokens(state: GameState, amount: number, source: TokenSource): number {
  const granted = clamp(EARNED.has(source) ? Math.round(amount * state.bonus) : amount);
  state.tokens = clamp(state.tokens + granted);
  return granted;
}

export function spendTokens(state: GameState, amount: number): boolean {
  if (!(amount >= 0) || state.tokens < amount) return false;
  state.tokens = clamp(state.tokens - amount);
  return true;
}
