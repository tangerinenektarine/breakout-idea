/** New run: start again from room 1, in exchange for a permanent bonus on all tokens earned. */
import { ballCountAt, NEW_RUN_ROOM, runBonus, runPower } from './balance.ts';
import { collectAllGoals, startRunGoals } from './goals.ts';
import { useMix } from './kinds.ts';
import { breakerStretches } from './shop.ts';
import { furthestRoom, type GameState, newGame, roomOf } from './state.ts';
import { nextKeystones, takeShortcut } from './workshop.ts';
import { steelEndAfter } from './zones.ts';

/** The bonus a new run would give now: never less than the one you have. */
export function nextBonus(state: GameState): number {
  return Math.max(state.bonus, runBonus(roomOf(state)));
}

/** And how many times as hard all balls would hit, compared to the first run. */
export function nextPower(state: GameState): number {
  return Math.max(state.carried, runPower(roomOf(state)));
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
  const collected = collectAllGoals(state);
  const { version: _v, wallsBroken, mixes, heavySeen, collectorSeen, splitterSeen, steelSeen, goldenSeen, breakerSeen, ballLevelsSeen, starsSpent, starsFound, longAway, surprise, surpriseMet, surpriseIn, gifts, giftPart, starsSeen, boostHitsSeen, nightPaySeen, talents, talentsSeen, goals, awayMet, awaySeen, holdTold, countedTo, workshop, workshopSeen, buying } = state;
  const breaker = breakerStretches(state);
  const kept = {
    wallsBroken, mixes, heavySeen, collectorSeen, splitterSeen, steelSeen, goldenSeen, breakerSeen, ballLevelsSeen, starsSpent, starsFound, longAway, surprise, surpriseMet, surpriseIn, gifts, giftPart, starsSeen, boostHitsSeen, nightPaySeen, talents, talentsSeen, goals, awayMet, awaySeen, holdTold, countedTo, workshopSeen, buying,
    // Taken back, all of them can be spent again.
    ...(state.takeBack ? {} : { workshop }),
    keystones: state.keystones + nextKeystones(state),
    bonus: nextBonus(state),
    carried: nextPower(state),
    furthest: furthestRoom(state),
    runs: state.runs + 1,
    breaker: breaker > 0 ? steelEndAfter(0, breaker) : 0, // it may have cost a star, so it waits for the first steel
    refill: Math.max(state.refill, ballCountAt(state.levels.balls)),
  };
  Object.assign(state, newGame(countedTo), kept);
  useMix(state, 'playing');
  startRunGoals(state, collected);
  takeShortcut(state);
  return true;
}
