/** New run: start again from room 1, in exchange for a permanent bonus on all tokens earned. */
import { ballCountAt, NEW_RUN_ROOM, runBonus } from './balance.ts';
import { useMix } from './kinds.ts';
import { hasBreaker } from './shop.ts';
import { furthestRoom, type GameState, newGame, roomOf } from './state.ts';
import { steelEnd } from './zones.ts';

/** The bonus a new run would give now: never less than the one you have. */
export function nextBonus(state: GameState): number {
  return Math.max(state.bonus, runBonus(roomOf(state)));
}

/** Only when it makes the bonus bigger, so there is never a reason to do it again and again. */
export function canStartNewRun(state: GameState): boolean {
  return roomOf(state) >= NEW_RUN_ROOM && nextBonus(state) > state.bonus;
}

/** Which room to clear, as the player counts them, before a new run gives a bigger bonus than `bonus`. */
export function roomForMoreThan(bonus: number): number {
  let room = NEW_RUN_ROOM;
  while (runBonus(room) <= bonus) room += 1;
  return room;
}

export function startNewRun(state: GameState): boolean {
  if (!canStartNewRun(state)) return false;
  const { version: _v, wallsBroken, mixes, heavySeen, collectorSeen, splitterSeen, steelSeen, breakerSeen, ballLevelsSeen, starsSpent, starsFound, longAway, surprise, surpriseIn, starsSeen, talents, talentsSeen, goals, countedTo } = state;
  const kept = {
    wallsBroken, mixes, heavySeen, collectorSeen, splitterSeen, steelSeen, breakerSeen, ballLevelsSeen, starsSpent, starsFound, longAway, surprise, surpriseIn, starsSeen, talents, talentsSeen, goals, countedTo,
    bonus: nextBonus(state),
    furthest: furthestRoom(state),
    runs: state.runs + 1,
    newRunSeen: true,
    breaker: hasBreaker(state) ? steelEnd(0) : 0, // it may have cost a star, so it waits for the first steel
    refill: Math.max(state.refill, ballCountAt(state.levels.balls)),
  };
  Object.assign(state, newGame(countedTo), kept);
  useMix(state, 'playing');
  return true;
}
