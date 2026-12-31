/**
 * Goals: three small things to aim for at a time, or four. Each one done for the first time gives a little
 * more tokens for good. After those come harder ones, again and again, for tokens. Every new run also has
 * a few of its own, one at a time in the place of another goal, with a star for the last.
 *
 * tally() is called wherever something happens that a goal can count, on screen and while away.
 */
import { ballCountAt, FAIR_SHARE, GOAL_BONUS, GOAL_REPEAT_MINUTES, GOAL_STAR_EVERY, GOALS_ROOM, RUN_GOAL_MINUTES, RUN_RECORD, lnWallHealth, upgradeDef } from './balance.ts';
import { isHeavy, type Kind, type KindId, KIND_IDS, NORMAL, normalBalls, SPECIAL } from './kinds.ts';
import { ballLevelsUnlocked, breakerHelps, breakerUnlocked, hasBreaker, plainIncome, plainly } from './shop.ts';
import { secondsPerRoom } from './sim.ts';
import { addFoundStar, starsLeft } from './stars.ts';
import { furthestRoom, type GameState, roomOf } from './state.ts';
import { pointsWaiting } from './talents.ts';
import { grantTokens } from './tokens.ts';
import { isSteel, nextSteel } from './zones.ts';

/** What a goal counts. */
export type Metric =
  | 'walls' | 'rooms'
  | 'buy' | 'power' | 'payout' | 'balls' | 'level' | 'boost' | 'gift' | 'talent' | 'breaker' | 'star' | 'roomsBoost'
  | 'byHeavy' | 'byCollector' | 'bySplitter' | 'whileSplit'
  | 'onlyNormal' | 'onlyHeavy' | 'onlyCollector' | 'onlySplitter' | 'twoKinds' | 'threeKinds' | 'fourKinds'
  | 'steel' | 'steelBare' | 'reach';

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
  goal('now', 'payout', 5, 35), goal('try', 'byHeavy', 60, 35),
  goal('try', 'byCollector', 15, 50), goal('now', 'roomsBoost', 10, 50), goal('try', 'onlyNormal', 10, 50), goal('try', 'threeKinds', 10, 50),
  goal('itself', 'rooms', 40, 50), goal('try', 'steel', 5, 100), goal('now', 'star', 1, 120), goal('now', 'breaker', 1, 120),
  goal('itself', 'walls', 200, 100), goal('try', 'steelBare', 8, 120), goal('now', 'gift', 2, 100),
  goal('try', 'whileSplit', 50, 150), goal('try', 'bySplitter', 50, 150), goal('try', 'onlySplitter', 10, 150), goal('now', 'power', 25, 150),
  goal('itself', 'walls', 250, 150), goal('try', 'fourKinds', 10, 150), goal('now', 'level', 10, 200), goal('now', 'roomsBoost', 20, 200),
  goal('itself', 'rooms', 60, 200), goal('now', 'level', 25, 200), goal('itself', 'walls', 300, 200),
];

/** The goals of a new run, in this order. How many follows from how far the player was: see runGoal. */
const RUN_GOALS: readonly Goal[] = (['runStart', 'runTry', 'runKinds', 'runHalf', 'runRecord'] as const).map((id) => ({
  id, sort: id === 'runTry' || id === 'runKinds' ? 'try' : 'itself', metric: id === 'runTry' ? 'roomsBoost' : id === 'runKinds' ? 'twoKinds' : 'reach', goal: 1, from: 0,
}));
export const RUN_GOAL_COUNT = 4;

const byId = new Map([...GOALS, ...RUN_GOALS].map((g) => [g.id, g]));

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
  /** Is it one of the goals of this run? */
  run?: true;
  /** Does it give double? Bought with a star. */
  double?: true;
}

export interface GoalState {
  open: OpenGoal[];
  /** The goals done for the first time and collected: each is worth GOAL_BONUS. */
  done: string[];
  /** How many of those gave double. */
  doubled: number;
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
  /** How many goals of this run are collected. */
  runDone: number;
  /** The goal that made place for those of this run. It comes back after the last. */
  aside: OpenGoal | null;
  /** For each kind, the smallest and the largest part of the balls it was while clearing this room. */
  shares: Shares | null;
}
type Shares = Record<KindId, [least: number, most: number]>;

export const newGoals = (): GoalState => ({ open: [], done: [], doubled: 0, again: 0, skipped: [], swap: true, seen: false, fourth: false, runDone: 0, aside: null, shares: null });

const OPEN_GOALS = 3;
/** How many are open at a time. The fourth is bought with stars. */
export const slotsOf = (goals: GoalState): number => OPEN_GOALS + (goals.fourth ? 1 : 0);
export const MOST_OPEN_GOALS = OPEN_GOALS + 1;
export const sortOf = (open: OpenGoal): Sort => byId.get(open.id)!.sort;
export const metricOf = (open: OpenGoal): Metric => byId.get(open.id)!.metric;
export const isDone = (open: OpenGoal): boolean => open.have >= open.goal;

/** Does an open goal ask for Triple speed? */
export const wantsBoost = (state: GameState): boolean =>
  state.goals.open.some((g) => !isDone(g) && (metricOf(g) === 'boost' || metricOf(g) === 'roomsBoost'));

export function goalsUnlocked(state: GameState): boolean {
  return furthestRoom(state) >= GOALS_ROOM;
}

/** All tokens earned are multiplied by this. */
export function goalBonus(state: GameState): number {
  return 1 + GOAL_BONUS * (state.goals.done.length + state.goals.doubled);
}

/** Can this goal be reached from here, within about a day? */
function fits(state: GameState, g: Goal): boolean {
  if (furthestRoom(state) < g.from) return false;
  const steelNear = nextSteel(roomOf(state)) - roomOf(state) <= 40;
  switch (g.metric) {
    case 'balls': return state.levels.balls + g.goal <= upgradeDef('balls').maxLevel;
    case 'talent': return pointsWaiting(state) > 0;
    case 'star': return starsLeft(state) > 0 && breakerUnlocked(state) && !hasBreaker(state);
    case 'breaker': return breakerUnlocked(state) && !hasBreaker(state) && steelNear && breakerHelps(state);
    case 'steel': return steelNear;
    case 'steelBare': return steelNear && !hasBreaker(state) && !isSteel(roomOf(state));
    case 'level': return ballLevelsUnlocked(state) && roomOf(state) >= 150;
    default: return true;
  }
}

/** Goals of one group ask for opposite things, so only one of them is open at a time. */
const OPPOSITE: readonly (readonly Metric[])[] = [
  ['breaker', 'steelBare'], ['onlyNormal', 'onlyHeavy', 'onlyCollector', 'onlySplitter', 'twoKinds', 'threeKinds', 'fourKinds'],
];
const opposite = (a: Metric, b: Metric): boolean => OPPOSITE.some((group) => group.includes(a) && group.includes(b));

/** About how many rooms get cleared in this time without buying anything. Every room takes longer than the one before. */
function roomsWithoutBuying(state: GameState, seconds: number): number {
  const room = roomOf(state);
  const slower = Math.max(1.01, Math.exp((lnWallHealth(room + 20) - lnWallHealth(room)) / 20));
  return Math.log(1 + (seconds * (slower - 1)) / secondsPerRoom(plainly(state))) / Math.log(slower);
}

/** What the goals that count walls ask for in a room: not every wall is broken by the right kind. */
const PER_ROOM: Partial<Record<Metric, number>> = { walls: 4, byHeavy: 2, byCollector: 1.5, bySplitter: 2, whileSplit: 2 };
const TIMELESS: readonly Metric[] = ['buy', 'gift', 'level', 'steelBare'];
/** A repeated goal asks for at most this many times the rooms that eight hours without buying anything clear. */
const REACH_OF_EIGHT_HOURS = 3;

/** How many this repeated goal asks for. */
function askFor(state: GameState, metric: Metric): number {
  const [least, most] = AGAIN[metric]!;
  let n = least + (most - least) * Math.min(1, state.goals.again / HARDEST_AFTER);
  if (!TIMELESS.includes(metric)) n = Math.max(5, Math.min(n, (PER_ROOM[metric] ?? 1) * REACH_OF_EIGHT_HOURS * roomsWithoutBuying(state, 8 * 3600)));
  return n < 50 ? Math.round(n) : Math.round(n / 10) * 10;
}

/** The next goal next to these others, and none of `not` if possible. One of the open ones always gets done by itself, and the rest differ if possible. */
function nextGoal(state: GameState, others: OpenGoal[], not: readonly string[] = [], last?: Metric): OpenGoal {
  const { done, skipped, again, aside } = state.goals;
  const sorts = new Set(others.filter((g) => !g.run).map(sortOf)); // those of this run do not stay
  const metrics = [...others, ...(aside ? [aside] : [])].map(metricOf);
  const pick = (list: readonly Goal[]): Goal | undefined => {
    const can = list.filter((g) => fits(state, g) && !metrics.some((m) => m === g.metric || opposite(m, g.metric)) && (sorts.has('itself') || g.sort === 'itself'));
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
  const repeated = pick(turns.filter((g) => !not.includes(g.id) && g.metric !== last)) ?? pick(turns) ?? GOALS[0]!;
  return { id: repeated.id, goal: askFor(state, repeated.metric), have: 0, again: true };
}

const tens = (n: number): number => Math.ceil(n / 10 - 1e-9) * 10;

/** The room that the last goal of a run asks for, if the run starts after getting this far. */
export const recordRoom = (furthest: number): number => tens((furthest + 1) * RUN_RECORD);

/** The goal of this run after `done` others. The rooms are parts of the furthest one from before the run. */
function runGoal(state: GameState, done: number): OpenGoal {
  const before = state.furthest + 1;
  // Something to do that differs from one run to the next.
  const choices = [{ id: 'runTry', goal: 5 }, { id: 'runKinds', goal: 20 }];
  if (state.runs % 2 === 0) choices.reverse();
  const others = state.goals.open.filter((g) => !g.run).map(metricOf);
  const second = choices.find((c) => !others.some((m) => m === byId.get(c.id)!.metric || opposite(m, byId.get(c.id)!.metric))) ?? choices[0]!;
  const { id, goal } = [{ id: 'runStart', goal: tens(before * 0.2) }, second, { id: 'runHalf', goal: tens(before * 0.6) }, { id: 'runRecord', goal: recordRoom(state.furthest) }][done]!;
  return { id, goal, have: 0, again: false, run: true };
}

const runGoalsLeft = (state: GameState): boolean => state.runs > 0 && state.goals.runDone < RUN_GOAL_COUNT;

/** The fourth place always holds a goal that gives double. */
function doubleFourth(goals: GoalState): void {
  const fourth = goals.open[OPEN_GOALS];
  if (fourth && !fourth.run) fourth.double = true;
}

/** Puts the goal of this run in the place of another, which is kept as it is. One that gets done by itself stays, and so does the fourth. */
function placeRunGoal(state: GameState): void {
  const { goals } = state;
  if (!runGoalsLeft(state) || goals.open.some((g) => g.run)) return;
  const free = goals.open.filter((g, i) => i < OPEN_GOALS && !isDone(g) && goals.open.some((o, j) => j !== i && sortOf(o) === 'itself'));
  if (free.length === 0) return; // after collecting one
  const away = free.reduce((a, b) => (b.have / b.goal < a.have / a.goal ? b : a));
  goals.aside = away;
  goals.open[goals.open.indexOf(away)] = runGoal(state, goals.runDone);
}

/** The room you are in counts by itself, however you got there. */
function look(state: GameState): void {
  for (const open of state.goals.open) {
    if (metricOf(open) === 'reach') open.have = Math.min(open.goal, Math.max(open.have, roomOf(state) + 1));
  }
}

/** A new run has goals of its own. What was done in the one before is collected first. */
export function startRunGoals(state: GameState, collected: readonly number[]): void {
  const { goals } = state;
  for (const i of collected) replace(state, i);
  const slot = goals.open.findIndex((g) => g.run);
  goals.runDone = 0;
  goals.shares = null;
  goals.seen = false; // so that they are announced
  if (slot >= 0) goals.open[slot] = runGoal(state, 0);
}

/** Before a new run: collects every goal that is done, so that nothing is lost. The places of others get new goals after it. */
export function collectAllGoals(state: GameState): number[] {
  look(state);
  const { open } = state.goals;
  let slot: number;
  while ((slot = open.findIndex((g) => g.run && isDone(g))) >= 0) collectGoal(state, slot);
  const done = open.flatMap((g, i) => (isDone(g) ? [i] : []));
  for (const i of done) collectGoal(state, i);
  return done;
}

/** Makes sure that three goals are open. */
export function fillGoals(state: GameState): void {
  if (!goalsUnlocked(state)) return;
  const { open } = state.goals;
  while (open.length < slotsOf(state.goals)) open.push(nextGoal(state, open));
  doubleFourth(state.goals);
  placeRunGoal(state);
  look(state);
}

/** Something happened that goals may count. */
export function tally(state: GameState, metric: Metric, times = 1): void {
  for (const open of state.goals.open) {
    if (metricOf(open) !== metric) continue;
    open.have = Math.min(open.goal, open.have + times);
  }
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

/**
 * Which balls are in the room now. Called before time passes, so that a goal about a mix counts a room
 * only if that mix was there the whole time.
 */
export function noteMix(state: GameState): void {
  if (state.goals.open.length === 0) return;
  const balls = ballCountAt(state.levels.balls);
  const now = { normal: normalBalls(state) / balls, heavy: state.heavy / balls, collector: state.collector / balls, splitter: state.splitter / balls };
  const { shares } = state.goals;
  if (!shares) {
    state.goals.shares = { normal: [now.normal, now.normal], heavy: [now.heavy, now.heavy], collector: [now.collector, now.collector], splitter: [now.splitter, now.splitter] };
    return;
  }
  for (const id of KIND_IDS) {
    const share = shares[id];
    if (now[id] < share[0]) share[0] = now[id];
    if (now[id] > share[1]) share[1] = now[id];
  }
}

const HOW_MANY: Partial<Record<Metric, number>> = { twoKinds: 2, threeKinds: 3, fourKinds: 4 };
const fairPart = (kinds: number): number => FAIR_SHARE / kinds - 1e-9;

/** For a goal about several kinds that does not count the balls in the room now: how many there must be of each. */
export function neededOfEach(state: GameState, metric: Metric): number {
  const kinds = HOW_MANY[metric];
  if (!kinds) return 0;
  const balls = ballCountAt(state.levels.balls);
  const enough = [normalBalls(state), state.heavy, state.collector, state.splitter].filter((n) => n / balls >= fairPart(kinds)).length;
  return enough >= kinds ? 0 : Math.max(1, Math.ceil(balls * fairPart(kinds)));
}

/** This room was cleared. */
export function tallyRoom(state: GameState, room: number, boosted: boolean): void {
  if (state.goals.open.length === 0) return;
  tally(state, 'rooms');
  if (boosted) tally(state, 'roomsBoost');
  look(state);
  noteMix(state);
  const shares = state.goals.shares!;
  const used = KIND_IDS.filter((id) => shares[id][1] > 0);
  if (used.length === 1) tally(state, ONLY[used[0]!]);
  for (const metric of ['twoKinds', 'threeKinds', 'fourKinds'] as const) {
    const kinds = HOW_MANY[metric]!;
    if (KIND_IDS.filter((id) => shares[id][0] >= fairPart(kinds)).length >= kinds) tally(state, metric);
  }
  state.goals.shares = null;
  noteMix(state);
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

/** What collecting this goal gives now: the tokens follow what you earn now, and not when it was done. */
export function rewardOf(state: GameState, open: OpenGoal): Reward {
  const times = open.double ? 2 : 1;
  const minutes = open.run ? RUN_GOAL_MINUTES : open.again ? GOAL_REPEAT_MINUTES * times : 0;
  if (minutes > 0) return { bonus: 0, tokens: Math.round(plainIncome(state) * minutes * 60), star: !!open.run && state.goals.runDone === RUN_GOAL_COUNT - 1 };
  return { bonus: GOAL_BONUS * times, tokens: 0, star: (state.goals.done.length + 1) % GOAL_STAR_EVERY === 0 };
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
  if (reward.star) addFoundStar(state);
  grantTokens(state, reward.tokens, 'goal');
  goals.swap = true;
  if (open.run) {
    goals.runDone += 1;
    const back = goals.aside;
    if (runGoalsLeft(state)) goals.open[slot] = runGoal(state, goals.runDone);
    else {
      goals.aside = null;
      if (back) goals.open[slot] = back;
      else replace(state, slot);
    }
    look(state);
    return reward;
  }
  if (open.again) goals.again += 1;
  else {
    goals.done.push(open.id);
    if (open.double) goals.doubled += 1;
  }
  goals.skipped = goals.skipped.filter((id) => id !== open.id);
  replace(state, slot, metricOf(open));
  return reward;
}

export function swapGoal(state: GameState, slot: number): boolean {
  const { goals } = state;
  const open = goals.open[slot];
  if (!open || !goals.swap || !canReplace(open)) return false;
  goals.swap = false;
  goals.skipped = [...goals.skipped.filter((id) => id !== open.id), open.id];
  replace(state, slot, metricOf(open));
  if (open.double) goals.open[slot]!.double = true;
  return true;
}

/** Goals that are done stay until they are collected, and those of this run come in their own order. */
export const canReplace = (open: OpenGoal): boolean => !isDone(open) && !open.run;

/** The open goals that replaceUnfinished replaces. */
export const unfinished = (state: GameState): number => state.goals.open.filter(canReplace).length;

/** Others for all goals that are not done, which give double. Bought with stars. */
export function replaceUnfinished(state: GameState): void {
  const { goals } = state;
  const old = goals.open.filter(canReplace);
  const not = old.map((g) => g.id);
  goals.skipped = [...goals.skipped.filter((id) => !not.includes(id)), ...not];
  const next = goals.open.filter((g) => !canReplace(g));
  while (next.length < slotsOf(goals)) {
    const goal = nextGoal(state, next, not);
    // With nothing else to do, at least keep how far it was.
    next.push(old.find((g) => g.id === goal.id && g.again === goal.again) ?? goal);
  }
  // The others stay in their place.
  const fresh = next.filter(canReplace).map((g) => ({ ...g, double: true as const }));
  goals.open = Array.from({ length: slotsOf(goals) }, (_, i) => (goals.open[i] && !canReplace(goals.open[i]) ? goals.open[i] : fresh.shift()!));
}

function replace(state: GameState, slot: number, last?: Metric): void {
  const { open } = state.goals;
  open[slot] = nextGoal(state, open.filter((_, i) => i !== slot), [], last);
  doubleFourth(state.goals);
}

function sharesFrom(raw: unknown): Shares | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const all = raw as Record<string, unknown>;
  const ok = (x: unknown): boolean => typeof x === 'number' && x >= 0 && x <= 1;
  if (!KIND_IDS.every((id) => { const share = all[id]; return Array.isArray(share) && share.length === 2 && share.every(ok); })) return null;
  return Object.fromEntries(KIND_IDS.map((id) => [id, [...(all[id] as number[])]])) as unknown as Shares;
}

/** From a save. */
export function goalsFrom(raw: unknown): GoalState {
  const goals = newGoals();
  if (typeof raw !== 'object' || raw === null) return goals;
  const r = raw as Record<string, unknown>;
  const ids = (list: unknown): string[] => (Array.isArray(list) ? [...new Set(list)].filter((id): id is string => GOALS.some((g) => g.id === id)) : []);
  const count = (x: unknown): number => (typeof x === 'number' && x > 0 && x < 1e9 ? Math.floor(x) : 0);
  goals.done = ids(r.done);
  goals.skipped = ids(r.skipped);
  goals.again = count(r.again);
  goals.swap = r.swap !== false;
  goals.seen = r.seen === true;
  goals.fourth = r.fourth === true;
  goals.doubled = Math.min(goals.done.length, count(r.doubled));
  goals.runDone = Math.min(RUN_GOAL_COUNT, count(r.runDone));
  const goalFrom = (raw: unknown): OpenGoal | null => {
    const o = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>;
    if (typeof o.id !== 'string' || !byId.has(o.id) || count(o.goal) === 0) return null;
    const again = o.again === true;
    const run = RUN_GOALS.some((g) => g.id === o.id);
    if (!again && !run && goals.done.includes(o.id)) return null;
    return { id: o.id, goal: count(o.goal), have: Math.min(count(o.goal), count(o.have)), again, ...(run && { run }), ...(o.double === true && !run && { double: true }) };
  };
  for (const item of Array.isArray(r.open) ? r.open : []) {
    const open = goalFrom(item);
    if (!open || goals.open.length === slotsOf(goals) || goals.open.some((g) => g.id === open.id || (g.run && open.run))) continue;
    goals.open.push(open);
  }
  goals.shares = sharesFrom(r.shares);
  const aside = goalFrom(r.aside);
  if (aside && !aside.run && goals.open.some((g) => g.run)) goals.aside = aside;
  return goals;
}
