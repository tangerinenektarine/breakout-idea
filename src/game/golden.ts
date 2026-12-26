/**
 * Golden walls: now and then one of the four walls of a room pays many times as much. Which ones follows from the
 * room and the run alone, so nothing has to be saved, reloading gives no other ones, and time away finds the same.
 */
import { GOLDEN } from './balance.ts';
import { type GameState, roomOf, type Side } from './state.ts';

/**
 * The side of this layer that is golden in this run, or null. Every group of rooms has one, somewhere, so that there
 * is never a long time without. Never in the last room of a group: that can be a milestone, which has a look of its own.
 */
export function goldenSide(state: Pick<GameState, 'runs'>, layer: number): Side | null {
  if (layer < GOLDEN.from) return null;
  // Any mixing of the two numbers will do, as long as no pattern can be seen.
  let h = Math.imul(Math.floor(layer / GOLDEN.every) + 1, 0x9e3779b1) ^ Math.imul(state.runs + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h = (h ^ (h >>> 15)) >>> 0;
  return layer % GOLDEN.every === h % (GOLDEN.every - 1) ? ((Math.floor(h / GOLDEN.every) % 4) as Side) : null;
}

export const isGolden = (state: Pick<GameState, 'runs'>, side: Side, layer: number): boolean => goldenSide(state, layer) === side;

/** How many times the normal tokens this wall pays. */
export const goldenPay = (state: Pick<GameState, 'runs'>, side: Side, layer: number): number => (isGolden(state, side, layer) ? GOLDEN.pay : 1);

/** Is there one in the room now, that still stands? */
export function goldenHere(state: GameState): boolean {
  const room = roomOf(state);
  const side = goldenSide(state, room);
  return side !== null && state.walls[side].layer === room;
}
