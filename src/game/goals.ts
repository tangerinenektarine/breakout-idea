/**
 * Goals: three small things to aim for at a time, or four. Each one done for the first time gives a little
 * more tokens for good. After those come harder ones, again and again, for tokens.
 *
 * tally() is called wherever something happens that a goal can count, on screen and while away.
 */
import { GOAL_BONUS, GOAL_REPEAT_MINUTES, GOAL_STAR_EVERY, GOALS_ROOM, upgradeDef } from './balance.ts';
import { isHeavy, type Kind, KIND_IDS, NORMAL, normalBalls, SPECIAL } from './kinds.ts';
import { ballLevelsUnlocked, breakerUnlocked, hasBreaker, plainIncome } from './shop.ts';
import { addFoundStar, starsLeft } from './stars.ts';
import { furthestRoom, type GameState, roomOf } from './state.ts';
import { talentPoints } from './talents.ts';
import { grantTokens } from './tokens.ts';
import { isSteel, nextSteel } from './zones.ts';

/** What a goal counts. */
export type Metric =
  | 'walls' | 'rooms'
  | 'buy' | 'power' | 'payout' | 'balls' | 'level' | 'boost' | 'gift' | 'talent' | 'breaker' | 'star' | 'roomsBoost'
  | 'byHeavy' | 'byCollector' | 'bySplitter' | 'whileSplit'
  | 'onlyNormal' | 'onlyHeavy' | 'onlyCollector' | 'onlySplitter' | 'twoKinds' | 'threeKinds' | 'fourKinds'
  | 'steel' | 'steelBare';

/** By itself: also with short visits, or none. Try: needs another mix. Now: something to do while you play. */
export type Sort = 'itself' | 'try' | 'now';

export interface Goal {
  id: string;
  sort: Sort;
  metric: Metric;
  /** How many. */
  goal: number;
  /** Offered once this many rooms have ever been cleared. */
  from: number;
}

const goal = (sort: Sort, metric: Metric, n: number, from = 0): Goal => ({ id: `${metric}${n}`, sort, metric, goal: n, from });

/** In the order in which they are offered. The names are in saved games: do not change the numbers, add new ones instead. */
export const GOALS: readonly Goal[] = [
  goal('itself', 'walls', 10), goal('now', 'buy', 5), goal('now', 'boost', 1), goal('itself', 'rooms', 5),
  goal('now', 'power', 5), goal('now', 'balls', 2), goal('now', 'roomsBoost', 3), goal('itself', 'walls', 50),
  goal('now', 'payout', 2), goal('now', 'gift', 1, 5), goal('itself', 'rooms', 15),
  goal('try', 'byHeavy', 20, 25), goal('now', 'talent', 1, 25), goal('try', 'twoKinds', 5, 25), goal('itself', 'rooms', 25, 25),
  goal('try', 'onlyHeavy', 5, 25), goal('now', 'buy', 25, 25), goal('itself', 'walls', 150, 25),
  goal('try', 'byCollector', 15, 50), goal('now', 'roomsBoost', 10, 50), goal('try', 'onlyNormal', 10, 50), goal('try', 'threeKinds', 10, 50),
  goal('itself', 'rooms', 40, 50), goal('try', 'steel', 5, 100), goal('now', 'star', 1, 120), goal('now', 'breaker', 1, 120),
  goal('itself', 'walls', 200, 100), goal('try', 'steelBare', 8, 120), goal('now', 'gift', 2, 100),
  goal('try', 'whileSplit', 50, 150), goal('try', 'bySplitter', 50, 150), goal('try', 'onlySplitter', 10, 150), goal('now', 'power', 25, 150),
  goal('itself', 'walls', 250, 150), goal('try', 'fourKinds', 10, 150), goal('now', 'level', 10, 200), goal('now', 'roomsBoost', 20, 200),
  goal('itself', 'rooms', 60, 200), goal('now', 'level', 25, 200), goal('itself', 'walls', 300, 200),
];

const byId = new Map(GOALS.map((g) => [g.id, g]));

/** Further on, these are the least, so that no goal is over at once. */
const FAR_ROOM = 100;
const FAR_LEAST: Partial<Record<Metric, number>> = { walls: 80, rooms: 20, buy: 20, power: 10, payout: 3, roomsBoost: 5, byHeavy: 40, byCollector: 25, twoKinds: 10, onlyHeavy: 10 };

/** The goals that come again and again after the others, and the most they ask for: about a day for someone who looks in now and then. */
const AGAIN: Partial<Record<Metric, [least: number, most: number]>> = {
  walls: [160, 320], rooms: [40, 80], roomsBoost: [10, 30], buy: [40, 150], gift: [1, 3], level: [5, 20],
  byHeavy: [80, 200], byCollector: [60, 150], bySplitter: [80, 200], whileSplit: [80, 200],
  onlyNormal: [20, 40], onlyHeavy: [20, 40], onlySplitter: [20, 40], twoKinds: [20, 50], threeKinds: [20, 50], fourKinds: [20, 50],
  steelBare: [8, 10],
};
/** One of each of those. */
const REPEATED = GOALS.filter((g, i) => AGAIN[g.metric] && GOALS.findIndex((other) => other.metric === g.metric) === i);
/** After this many of them, they are as hard as they get. */
const HARDEST_AFTER = 30;

export interface OpenGoal {
  id: string;
  /** How many it asks for, and how many are done. */
  goal: number;
  have: number;
  /** Is it one that comes again and again? */
  again: boolean;
}

export interface GoalState {
  open: OpenGoal[];
  /** The goals done for the first time and collected: each is worth GOAL_BONUS. */
  done: string[];
  /** How many of the repeated ones are collected. */
  again: number;
  /** Swapped away. They come back after the others. */
  skipped: string[];
  /** Can a goal be swapped now? */
  swap: boolean;
  /** Has the player opened the goals? */
  seen: boolean;
  /** Is there a fourth open goal, for good? */
  fourth: boolean;
}

export const newGoals = (): GoalState => ({ open: [], done: [], again: 0, skipped: [], swap: true, seen: false, fourth: false });

const OPEN_GOALS = 3;
/** How many are open at a time. The fourth is bought with stars. */
export const slotsOf = (goals: GoalState): number => OPEN_GOALS + (goals.fourth ? 1 : 0);
export const MOST_OPEN_GOALS = OPEN_GOALS + 1;
export const sortOf = (open: OpenGoal): Sort => byId.get(open.id)!.sort;
export const metricOf = (open: OpenGoal): Metric => byId.get(open.id)!.metric;
export const isDone = (open: OpenGoal): boolean => open.have >= open.goal;

export function goalsUnlocked(state: GameState): boolean {
  return furthestRoom(state) >= GOALS_ROOM;
}

/** All tokens earned are multiplied by this. */
export function goalBonus(state: GameState): number {
  return 1 + GOAL_BONUS * state.goals.done.length;
}

/** Can this goal be reached from here, within about a day? */
function fits(state: GameState, g: Goal): boolean {
  if (furthestRoom(state) < g.from) return false;
  const steelNear = nextSteel(roomOf(state)) - roomOf(state) <= 40;
  switch (g.metric) {
    case 'balls': return state.levels.balls + g.goal <= upgradeDef('balls').maxLevel;
    case 'talent': return talentPoints(state) > 0;
    case 'star': return starsLeft(state) > 0 && breakerUnlocked(state) && !hasBreaker(state);
    case 'breaker': return breakerUnlocked(state) && !hasBreaker(state) && steelNear;
    case 'steel': return steelNear;
    case 'steelBare': return steelNear && !hasBreaker(state) && !isSteel(roomOf(state));
    case 'level': return ballLevelsUnlocked(state) && roomOf(state) >= 150;
    default: return true;
  }
}

/** The next goal next to these others, and none of `not` if possible. One of the open ones always gets done by itself, and the rest differ if possible. */
function nextGoal(state: GameState, others: OpenGoal[], not: readonly string[] = []): OpenGoal {
  const { done, skipped, again } = state.goals;
  const sorts = new Set(others.map(sortOf));
  const metrics = new Set(others.map(metricOf));
  const pick = (list: readonly Goal[]): Goal | undefined => {
    const can = list.filter((g) => fits(state, g) && !metrics.has(g.metric) && (sorts.has('itself') || g.sort === 'itself'));
    const fresh = can.filter((g) => !skipped.includes(g.id));
    // The one that was swapped away first comes back first.
    const from = fresh.length > 0 ? fresh : can.sort((a, b) => skipped.indexOf(a.id) - skipped.indexOf(b.id));
    return from.find((g) => !sorts.has(g.sort)) ?? from[0];
  };
  const first = pick(GOALS.filter((g) => !done.includes(g.id) && !not.includes(g.id)));
  if (first) {
    const least = furthestRoom(state) >= FAR_ROOM ? FAR_LEAST[first.metric] ?? 0 : 0;
    return { id: first.id, goal: Math.max(first.goal, least), have: 0, again: false };
  }
  // Start somewhere else in the list each time, so that they take turns.
  const start = (again * 5) % REPEATED.length;
  const turns = [...REPEATED.slice(start), ...REPEATED.slice(0, start)];
  const repeated = pick(turns.filter((g) => !not.includes(g.id))) ?? pick(turns) ?? GOALS[0]!;
  const [least, most] = AGAIN[repeated.metric]!;
  const exact = least + (most - least) * Math.min(1, again / HARDEST_AFTER);
  return { id: repeated.id, goal: exact < 50 ? Math.round(exact) : Math.round(exact / 10) * 10, have: 0, again: true };
}

/** Makes sure that three goals are open. */
export function fillGoals(state: GameState): void {
  if (!goalsUnlocked(state)) return;
  const { open } = state.goals;
  while (open.length < slotsOf(state.goals)) open.push(nextGoal(state, open));
}

/** Something happened that goals may count. */
export function tally(state: GameState, metric: Metric, times = 1): void {
  for (const open of state.goals.open) if (metricOf(open) === metric) open.have = Math.min(open.goal, open.have + times);
}

const BY = { heavy: 'byHeavy', collector: 'byCollector', splitter: 'bySplitter' } as const;
const ONLY = { normal: 'onlyNormal', heavy: 'onlyHeavy', collector: 'onlyCollector', splitter: 'onlySplitter' } as const;

/** Does this goal ask for one other kind alone, without normal balls? */
export const needsNoNormal = (metric: Metric): boolean => metric !== ONLY.normal && (Object.values(ONLY) as Metric[]).includes(metric);

/** A ball of this kind broke a wall. */
export function tallyWall(state: GameState, kind: Kind): void {
  if (state.goals.open.length === 0) return;
  tally(state, 'walls');
  if (kind !== NORMAL) tally(state, BY[isHeavy(kind) ? 'heavy' : kind === SPECIAL.collector ? 'collector' : 'splitter']);
  if (state.splitter > 0 && state.split > 0) tally(state, 'whileSplit');
}

/** This room was cleared, with the balls that are in it now. */
export function tallyRoom(state: GameState, room: number, boosted: boolean): void {
  if (state.goals.open.length === 0) return;
  tally(state, 'rooms');
  if (boosted) tally(state, 'roomsBoost');
  const kinds = KIND_IDS.filter((id) => (id === 'normal' ? normalBalls(state) : state[id]) > 0);
  if (kinds.length === 1) tally(state, ONLY[kinds[0]!]);
  if (kinds.length >= 2) tally(state, 'twoKinds');
  if (kinds.length >= 3) tally(state, 'threeKinds');
  if (kinds.length >= 4) tally(state, 'fourKinds');
  if (!isSteel(room)) return;
  tally(state, 'steel');
  if (room >= state.breaker) tally(state, 'steelBare');
}

export interface Reward {
  /** Part more tokens for good, or 0. */
  bonus: number;
  tokens: number;
  star: boolean;
}

/** What collecting this goal gives now. */
export function rewardOf(state: GameState, open: OpenGoal): Reward {
  if (open.again) return { bonus: 0, tokens: Math.round(plainIncome(state) * GOAL_REPEAT_MINUTES * 60), star: false };
  return { bonus: GOAL_BONUS, tokens: 0, star: (state.goals.done.length + 1) % GOAL_STAR_EVERY === 0 };
}

/** Which goal, counted from the first, gives the next star? Null after the last of those done for the first time. */
export function nextStarGoal(state: GameState): number | null {
  const next = (Math.floor(state.goals.done.length / GOAL_STAR_EVERY) + 1) * GOAL_STAR_EVERY;
  return next <= GOALS.length ? next : null;
}

export function collectGoal(state: GameState, slot: number): Reward | null {
  const { goals } = state;
  const open = goals.open[slot];
  if (!open || !isDone(open)) return null;
  const reward = rewardOf(state, open);
  if (open.again) {
    goals.again += 1;
    grantTokens(state, reward.tokens, 'goal');
  } else {
    goals.done.push(open.id);
    if (reward.star) addFoundStar(state);
  }
  goals.swap = true;
  goals.skipped = goals.skipped.filter((id) => id !== open.id);
  replace(state, slot);
  return reward;
}

export function swapGoal(state: GameState, slot: number): boolean {
  const { goals } = state;
  const open = goals.open[slot];
  if (!open || !goals.swap || isDone(open)) return false;
  goals.swap = false;
  goals.skipped = [...goals.skipped.filter((id) => id !== open.id), open.id];
  replace(state, slot);
  return true;
}

/** The open goals that are not done yet: those that replaceUnfinished replaces. */
export const unfinished = (state: GameState): number => state.goals.open.filter((g) => !isDone(g)).length;

/** Others for all goals that are not done, bought with stars. */
export function replaceUnfinished(state: GameState): void {
  const { goals } = state;
  const old = goals.open.filter((g) => !isDone(g));
  const not = old.map((g) => g.id);
  goals.skipped = [...goals.skipped.filter((id) => !not.includes(id)), ...not];
  const next = goals.open.filter(isDone);
  while (next.length < slotsOf(goals)) {
    const goal = nextGoal(state, next, not);
    // With nothing else to do, at least keep how far it was.
    next.push(old.find((g) => g.id === goal.id && g.again === goal.again) ?? goal);
  }
  // Those that are done stay in their place.
  const fresh = next.filter((g) => !isDone(g));
  goals.open = Array.from({ length: slotsOf(goals) }, (_, i) => (goals.open[i] && isDone(goals.open[i]) ? goals.open[i] : fresh.shift()!));
}

function replace(state: GameState, slot: number): void {
  const { open } = state.goals;
  open[slot] = nextGoal(state, open.filter((_, i) => i !== slot));
}

/** From a save. */
export function goalsFrom(raw: unknown): GoalState {
  const goals = newGoals();
  if (typeof raw !== 'object' || raw === null) return goals;
  const r = raw as Record<string, unknown>;
  const ids = (list: unknown): string[] => (Array.isArray(list) ? [...new Set(list)].filter((id): id is string => byId.has(id)) : []);
  const count = (x: unknown): number => (typeof x === 'number' && x > 0 && x < 1e9 ? Math.floor(x) : 0);
  goals.done = ids(r.done);
  goals.skipped = ids(r.skipped);
  goals.again = count(r.again);
  goals.swap = r.swap !== false;
  goals.seen = r.seen === true;
  goals.fourth = r.fourth === true;
  for (const item of Array.isArray(r.open) ? r.open : []) {
    const o = (item ?? {}) as Record<string, unknown>;
    const again = o.again === true;
    if (typeof o.id !== 'string' || !byId.has(o.id) || goals.open.some((g) => g.id === o.id) || goals.open.length === slotsOf(goals)) continue;
    if ((!again && goals.done.includes(o.id)) || count(o.goal) === 0) continue;
    goals.open.push({ id: o.id, goal: count(o.goal), have: Math.min(count(o.goal), count(o.have)), again });
  }
  return goals;
}
