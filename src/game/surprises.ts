/** Surprises: now and then a gift waits in the room until the player opens it. */
import {
  PERK_GIFT_OFTEN, SURPRISE_AWAY, SURPRISE_EVERY_SECONDS, SURPRISE_FIRST_SECONDS, SURPRISE_MINUTES, SURPRISE_STAR_CHANCE,
} from './balance.ts';
import { tally } from './goals.ts';
import { perkEffect } from './perks.ts';
import { plainIncome } from './shop.ts';
import { addFoundStar } from './stars.ts';
import type { GameState } from './state.ts';
import { grantTokens } from './tokens.ts';

/** What is inside. Decided when it appears and saved, so loading the game again changes nothing. */
export type Surprise = 'tokens' | 'star';

/** Count time with the game open. Time while one waits does not count. */
export function playOn(state: GameState, seconds: number, random: () => number): void {
  if (state.surprise) return;
  state.surpriseIn -= seconds * (state.perks.includes('gifts') ? PERK_GIFT_OFTEN : 1);
  if (state.surpriseIn > 0) return;
  state.surprise = random() < SURPRISE_STAR_CHANCE ? 'star' : 'tokens';
  const [from, to] = SURPRISE_EVERY_SECONDS;
  state.surpriseIn = from + (to - from) * random();
}

/** Time away counts too, but for less. */
export function wasAway(state: GameState, seconds: number, random: () => number): void {
  playOn(state, seconds * SURPRISE_AWAY, random);
}

/** Returns what was inside, and how many tokens. */
export function openSurprise(state: GameState): { id: Surprise; tokens: number } | null {
  const id = state.surprise;
  if (!id) return null;
  state.surprise = null;
  tally(state, 'gift');
  if (id === 'star') {
    addFoundStar(state);
    return { id, tokens: 0 };
  }
  return { id, tokens: grantTokens(state, Math.max(10, Math.round(plainIncome(state) * SURPRISE_MINUTES * 60) * perkEffect(state, 'gifts')), 'surprise') };
}

/** From a save. */
export function surpriseFrom(surprise: unknown, wait: unknown): Pick<GameState, 'surprise' | 'surpriseIn'> {
  const longest = SURPRISE_EVERY_SECONDS[1];
  return {
    surprise: surprise === 'tokens' || surprise === 'star' ? surprise : null,
    surpriseIn: typeof wait === 'number' && wait >= 0 && wait <= longest ? wait : SURPRISE_FIRST_SECONDS,
  };
}
