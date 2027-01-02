/** New run: start again from room 1, in exchange for a permanent bonus on all tokens earned. */
import { ballCountAt, EARLY_RUN, NEW_RUN_ROOM, runBonus, runPower } from './balance.ts';
import { collectAllGoals, startRunGoals } from './goals.ts';
import { rushLeft } from './golden.ts';
import { useMix } from './kinds.ts';
import { breakerStretches } from './shop.ts';
import { furthestRoom, type GameState, newGame, roomOf } from './state.ts';
import { dropVault } from './vault.ts';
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

/** The first one is about getting far. After that it is the player's choice, but an early one pays little. */
export function canStartNewRun(state: GameState): boolean {
  return roomOf(state) >= roomForNewRun(state);
}

/** Which room to clear, as the player counts them, before a new run is possible. */
export function roomForNewRun(state: GameState): number {
  if (state.runs === 0) return NEW_RUN_ROOM;
  return Math.min(state.startedAt + EARLY_RUN.rooms, Math.max(NEW_RUN_ROOM, state.furthest + 1));
}

/** And which one past the old record gives a bigger bonus. */
export function roomForBonus(state: GameState): number {
  let room = Math.max(NEW_RUN_ROOM, state.furthest + 1);
  while (runBonus(room) <= state.bonus) room += 1;
  return room;
}

export function startNewRun(state: GameState): boolean {
  if (!canStartNewRun(state)) return false;
  dropVault(state);
  const collected = collectAllGoals(state);
  useMix(state, 'playing'); // so that `talents` are those for playing
  const { version: _v, wallsBroken, mixes, heavySeen, collectorSeen, splitterSeen, steelSeen, goldenSeen, breakerSeen, ballLevelsSeen, starsSpent, starsFound, longAway, surprise, surpriseMet, surpriseIn, gifts, giftPart, looks, starsSeen, boostHitsSeen, nightPaySeen, talents, otherTalents, talentsSeen, goals, awayMet, awaySeen, holdTold, countedTo, workshop, workshopSeen, buying } = state;
  const breaker = breakerStretches(state);
  const kept = {
    wallsBroken, mixes, heavySeen, collectorSeen, splitterSeen, steelSeen, goldenSeen, breakerSeen, ballLevelsSeen, starsSpent, starsFound, longAway, surprise, surpriseMet, surpriseIn, gifts, giftPart, looks, starsSeen, boostHitsSeen, nightPaySeen, talents, otherTalents, talentsSeen, goals, awayMet, awaySeen, holdTold, countedTo, workshopSeen, buying,
    // Taken back, all of them can be spent again.
    ...(state.takeBack ? {} : { workshop }),
    keystones: state.keystones + nextKeystones(state),
    bonus: nextBonus(state),
    carried: nextPower(state),
    furthest: furthestRoom(state),
    runs: state.runs + 1,
    breaker: breaker > 0 ? steelEndAfter(0, breaker) : 0, // it may have cost a star, so it waits for the first steel
    rush: rushLeft(state),
    refill: Math.max(state.refill, ballCountAt(state.levels.balls)),
  };
  Object.assign(state, newGame(countedTo), kept);
  useMix(state, 'playing');
  startRunGoals(state, collected);
  takeShortcut(state);
  return true;
}
