/** Surprises: now and then a gift waits in the room until the player opens it. */
import {
  MAX_GIFTS, NIGHT_GIFT_ROOMS, NIGHT_GIFT_SECONDS, PERK_GIFT_OFTEN, SURPRISE_AWAY, SURPRISE_EVERY_SECONDS, SURPRISE_FIRST_SECONDS, SURPRISE_MINUTES, SURPRISE_STAR_CHANCE,
} from './balance.ts';
import { tally } from './goals.ts';
import { perkEffect } from './perks.ts';
import { plainIncome } from './shop.ts';
import { addFoundStar } from './stars.ts';
import type { GameState } from './state.ts';
import { grantTokens } from './tokens.ts';

/** What is inside. Decided when it appears and saved, so loading the game again changes nothing. */
export type Surprise = 'tokens' | 'star';

/** Usually tokens. Clearing steel stays the main way to get stars. */
const inside = (random: () => number): Surprise => (random() < SURPRISE_STAR_CHANCE ? 'star' : 'tokens');

/** Count time with the game open. Time while one waits does not count. */
export function playOn(state: GameState, seconds: number, random: () => number): void {
  if (state.surprise) return;
  state.surpriseIn -= seconds * (state.perks.includes('gifts') ? PERK_GIFT_OFTEN : 1);
  if (state.surpriseIn > 0) return;
  state.surprise = inside(random);
  const [from, to] = SURPRISE_EVERY_SECONDS;
  state.surpriseIn = from + (to - from) * random();
}

/** Time away counts too, but for less. */
export function wasAway(state: GameState, seconds: number, random: () => number): void {
  playOn(state, seconds * SURPRISE_AWAY, random);
}

/** How many gifts heavy balls find in this many rooms and seconds away, when this part of the balls is heavy. `team`: the part more, see giftTeam. */
export function nightGifts(rooms: number, seconds: number, heavy: number, team = 0): number {
  return (1 + team) * heavy ** 2 * Math.min(rooms / NIGHT_GIFT_ROOMS, seconds / NIGHT_GIFT_SECONDS);
}

/** They wait in the room, one after the other. The part of a gift that is left counts next time, so that short times away also add up. They never give more than a long one. Returns how many there are. */
export function bringGifts(state: GameState, rooms: number, seconds: number, heavy: number, random: () => number, team = 0): number {
  state.giftPart += nightGifts(rooms, seconds, heavy, team);
  let found = 0;
  for (; state.giftPart >= 1; state.giftPart -= 1) {
    if (state.gifts.length + (state.surprise ? 1 : 0) >= MAX_GIFTS) continue;
    const gift = inside(random);
    if (state.surprise) state.gifts.push(gift);
    else state.surprise = gift;
    found += 1;
  }
  return found;
}

/** Returns what was inside, and how many tokens. The next one takes its place. */
export function openSurprise(state: GameState): { id: Surprise; tokens: number } | null {
  const id = state.surprise;
  if (!id) return null;
  state.surprise = state.gifts.shift() ?? null;
  state.surpriseMet = true;
  tally(state, 'gift');
  if (id === 'star') {
    addFoundStar(state);
    return { id, tokens: 0 };
  }
  return { id, tokens: grantTokens(state, Math.max(10, Math.round(plainIncome(state) * SURPRISE_MINUTES * 60) * perkEffect(state, 'gifts')), 'surprise') };
}

/** From a save. */
export function surpriseFrom(surprise: unknown, wait: unknown, gifts: unknown, part: unknown): Pick<GameState, 'surprise' | 'surpriseIn' | 'gifts' | 'giftPart'> {
  const longest = SURPRISE_EVERY_SECONDS[1];
  const known = (x: unknown): x is Surprise => x === 'tokens' || x === 'star';
  const more = Array.isArray(gifts) ? gifts.filter(known).slice(0, MAX_GIFTS - 1) : [];
  return {
    surprise: known(surprise) ? surprise : more.shift() ?? null,
    gifts: more,
    giftPart: typeof part === 'number' && part >= 0 && part < 1 ? part : 0,
    surpriseIn: typeof wait === 'number' && wait >= 0 && wait <= longest ? wait : SURPRISE_FIRST_SECONDS,
  };
}
