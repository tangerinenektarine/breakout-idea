/**
 * The only place tokens are added or removed. A new way to get tokens is a new
 * TokenSource and a call to grantTokens.
 */
import { clamp } from './numbers.ts';
import type { GameState } from './state.ts';

export type TokenSource = 'wall' | 'room' | 'milestone' | 'hit' | 'test';

export function grantTokens(state: GameState, amount: number, _source: TokenSource): number {
  const granted = clamp(amount);
  state.tokens = clamp(state.tokens + granted);
  return granted;
}

export function spendTokens(state: GameState, amount: number): boolean {
  if (!(amount >= 0) || state.tokens < amount) return false;
  state.tokens = clamp(state.tokens - amount);
  return true;
}
