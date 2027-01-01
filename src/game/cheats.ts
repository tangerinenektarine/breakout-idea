/** Shortcuts for test mode. The normal game never uses these. */
import { expectedBallLevel, expectedLevels, wallHealth } from './balance.ts';
import { fillGoals, slotsOf } from './goals.ts';
import { KIND_IDS } from './kinds.ts';
import { newLooks } from './looks.ts';
import { incomePerSecond } from './sim.ts';
import { type GameState, MAX_LAYER, SIDES } from './state.ts';
import { setTalents, talentsOf } from './talents.ts';
import { grantTokens, keepInRange } from './tokens.ts';

/** Go to the start of a room, with about the upgrades a normal player has by then. */
export function jumpToRoom(state: GameState, room: number): void {
  const layer = Math.min(MAX_LAYER, Math.max(0, Math.floor(room) - 1 || 0));
  for (const side of SIDES) state.walls[side] = { layer, hp: wallHealth(layer) };
  state.levels = expectedLevels(layer);
  for (const id of KIND_IDS) state.ballLevels[id] = expectedBallLevel(layer);
  state.ballLevelsSeen = false;
  state.heavy = 0;
  state.collector = 0;
  state.splitter = 0;
  state.split = 0;
  state.mixes = { playing: { heavy: 0, collector: 0, splitter: 0 }, away: null };
  state.talents = talentsOf(state, 'playing');
  state.otherTalents = null;
  state.mix = 'playing';
  state.heavySeen = false;
  state.collectorSeen = false;
  state.splitterSeen = false;
  state.steelSeen = false;
  state.goldenSeen = false;
  state.breaker = 0;
  state.rush = 0;
  state.vault = null;
  state.extraPerks = 0;
  state.looks = newLooks();
  state.breakerSeen = false;
  state.starsSpent = 0;
  state.starsFound = 0;
  state.longAway = false;
  state.goals.fourth = false;
  state.goals.shares = null;
  state.goals.open.length = Math.min(state.goals.open.length, slotsOf(state.goals));
  state.starsSeen = false;
  state.boostHitsSeen = false;
  state.nightPaySeen = false;
  state.talentsSeen = false;
  setTalents(state, state.talents); // a room further back may give fewer points
  state.newRunSeen = false;
  state.guided = null;
  state.paces = [];
  state.thinWalls = false;
  state.refill = 0;
  state.startedAt = 0;
  state.wallsBroken = layer * 4;
  state.tokens = 0;
  state.unit = 0;
  keepInRange(state);
  state.boostSeconds = 0;
  state.recentBoosts = 0;
}

/** Tokens worth an hour of play, so it is useful in every room. */
export function giveTokens(state: GameState): void {
  grantTokens(state, Math.max(1000, incomePerSecond(state) * 3600), 'test');
}

/** Makes a surprise appear. Half of them hold a star, so that both are easy to see. */
export function makeSurprise(state: GameState, random: () => number): void {
  state.surprise ??= random() < 0.5 ? 'star' : 'tokens';
}

/** Move the clock back, so the normal time-away code counts the hours. */
export function pretendAway(state: GameState, hours: number): void {
  state.countedTo -= hours * 3600_000;
}

/** All open goals are done, ready to collect. */
export function finishGoals(state: GameState): void {
  fillGoals(state);
  for (const open of state.goals.open) open.have = open.goal;
}
