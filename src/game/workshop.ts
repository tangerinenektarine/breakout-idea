/**
 * Keystones, and the workshop to spend them in. A new run gives keystones for the rooms of the run before it, and
 * what they buy stays for good. The tuning is in balance.ts.
 */
import {
  BALL_LEVELS_ROOM, DEEP, EARLY_RUN, expectedBallLevel, expectedLevels, FAST_TRACK, HUNTERS, KEYSTONES, NIGHT_BUYER_FROM, OLD_RUNS, SHORTCUT, STRONG, type ToolId, toolsCost, UPGRADES, WORKSHOP, WORKSHOP_RUNS,
} from './balance.ts';
import { rushLeft } from './golden.ts';
import { KIND_IDS, normalBalls, useMix } from './kinds.ts';
import { breakerStretches, buyUpgrade, isOpen, levelBall, nextBallLevelCost, nextCost } from './shop.ts';
import { type GameState, roomOf, SIDES } from './state.ts';
import { teamWork } from './talents.ts';
import { keepInRange } from './tokens.ts';
import { dropVault, healthOf } from './vault.ts';
import { steelEndAfter } from './zones.ts';

export const TOOLS = Object.keys(WORKSHOP) as ToolId[];
/** The parts of the workshop. */
export const SHELVES = {
  runs: ['shortcut', 'fastTrack', 'thirdBoost', 'strong'],
  balls: ['helper', 'veins', 'pureGold', 'deep'],
  help: ['buyer', 'nightBuyer', 'nights', 'hunters'],
} as const satisfies Record<string, readonly ToolId[]>;
export type Shelf = keyof typeof SHELVES;

/** What the first so many rooms are worth. */
const worth = (rooms: number): number => KEYSTONES.worth * (rooms / KEYSTONES.per) ** KEYSTONES.curve;

/** Skipped rooms give nothing. */
function stonesFor(start: number, rooms: number, record: number): number {
  const past = Math.max(0, worth(rooms) - worth(Math.max(start, record)));
  return Math.floor(worth(rooms) - worth(start) + (KEYSTONES.record - 1) * past + 1e-9);
}

/** Would a new run now end this one before the old record? */
export const isEarly = (state: GameState): boolean => state.runs > 0 && roomOf(state) <= state.furthest;

/** What a new run would give after so many rooms. An early one gives a part, but always something once it is possible. */
export function keystonesAt(state: GameState, rooms: number): number {
  const all = stonesFor(state.startedAt, rooms, state.furthest);
  if (state.runs === 0 || rooms > state.furthest) return all;
  return Math.max(rooms - state.startedAt >= EARLY_RUN.rooms ? 1 : 0, Math.floor(all * EARLY_RUN.part + 1e-9));
}

/** The keystones that a new run would give now. */
export const nextKeystones = (state: GameState): number => keystonesAt(state, roomOf(state));

/** Which room to clear, as the player counts them, for one more. */
export function nextKeystoneRoom(state: GameState): number {
  const have = nextKeystones(state);
  let room = roomOf(state) + 1;
  while (keystonesAt(state, room) <= have) room += 1;
  return room;
}

/** For who did new runs before there were keystones: as if every run got a step further, up to the record. */
export function oldKeystones(runs: number, record: number): number {
  const count = Math.min(OLD_RUNS, runs);
  let sum = 0;
  for (let n = 1; n <= count; n++) sum += stonesFor(0, (record * n) / count, (record * (n - 1)) / count);
  return sum;
}

export const workshopOpen = (state: GameState): boolean => state.runs >= WORKSHOP_RUNS;

export const keystonesLeft = (state: GameState): number =>
  state.keystones - TOOLS.reduce((sum, id) => sum + toolsCost(id, state.workshop[id]), 0);

/** Is every room that Shortcut can still skip to already behind the player? Then it waits for the next new run. */
export const shortcutPassed = (state: GameState): boolean => shortcutRooms(state, WORKSHOP.shortcut.maxLevel) <= roomOf(state);

/** The level that one purchase goes to. For Shortcut that is the first one to a room ahead, so that it always does something. */
export function nextToolLevel(state: GameState, id: ToolId): number {
  let level = state.workshop[id] + 1;
  if (id === 'shortcut' && !shortcutPassed(state)) while (shortcutRooms(state, level) <= roomOf(state)) level += 1;
  return level;
}

export const nextToolCost = (state: GameState, id: ToolId): number | null =>
  (state.workshop[id] >= WORKSHOP[id].maxLevel ? null : toolsCost(id, nextToolLevel(state, id)) - toolsCost(id, state.workshop[id]));

export function canBuyTool(state: GameState, id: ToolId): boolean {
  const cost = nextToolCost(state, id);
  return workshopOpen(state) && cost !== null && cost <= keystonesLeft(state) && !(id === 'shortcut' && shortcutPassed(state));
}

export function buyTool(state: GameState, id: ToolId): boolean {
  if (!canBuyTool(state, id)) return false;
  state.workshop[id] = nextToolLevel(state, id);
  return true;
}

/** From a save. When prices went up and it no longer adds up, everything can be chosen again. */
export function setWorkshop(state: GameState, raw: unknown): void {
  const levels = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  for (const id of TOOLS) {
    const level = levels[id];
    state.workshop[id] = typeof level === 'number' && level > 0 ? Math.min(WORKSHOP[id].maxLevel, Math.floor(level)) : 0;
  }
  if (!(keystonesLeft(state) >= 0)) for (const id of TOOLS) state.workshop[id] = 0;
}

/** How many rooms a new run skips. */
export const shortcutRooms = (state: GameState, level = state.workshop.shortcut): number =>
  Math.floor(state.furthest * (1 - (1 - SHORTCUT) ** level) + 1e-9);

/**
 * Goes to the room where the shortcut ends, with about the upgrades that a normal player has there. Nothing happens
 * for who is already past it.
 */
export function takeShortcut(state: GameState): boolean {
  const layer = shortcutRooms(state);
  if (layer <= roomOf(state)) return false;
  const breaker = breakerStretches(state);
  const rush = rushLeft(state);
  if (state.vault && state.vault.layer < layer) dropVault(state);
  for (const side of SIDES) state.walls[side] = { layer, hp: healthOf(state, layer) };
  const levels = expectedLevels(layer);
  for (const { id } of UPGRADES) state.levels[id] = Math.max(state.levels[id], levels[id]);
  if (layer >= BALL_LEVELS_ROOM) for (const id of KIND_IDS) state.ballLevels[id] = Math.max(state.ballLevels[id], expectedBallLevel(layer));
  if (breaker > 0) state.breaker = steelEndAfter(layer, breaker);
  if (rush > 0) state.rush = layer + rush;
  state.startedAt = layer;
  state.paces = [];
  useMix(state, state.mix);
  keepInRange(state);
  return true;
}

/** How many times as hard all balls hit on the way back to the old record, with so many levels. */
export const fastTrackForce = (level: number): number => 1 + FAST_TRACK.gain * level;

/** The same in this layer: it fades out before the record, so that rooms there do not suddenly take much longer. */
export function fastTrack(state: GameState, layer: number): number {
  const level = state.workshop.fastTrack;
  if (level === 0 || layer >= state.furthest) return 1;
  const left = (1 - layer / state.furthest) / (1 - FAST_TRACK.fades);
  return 1 + (fastTrackForce(level) - 1) * Math.min(1, left);
}

/** Which part of what makes walls tougher far in the game is taken away. */
const softPart = (level: number): number => 1 - (1 - DEEP.part) ** level;

/** Soft walls: how many times as hard all balls hit in this layer with so many levels. */
export const softForce = (level: number, layer: number): number => (level > 0 && layer > DEEP.from ? (layer / DEEP.from) ** (DEEP.power * softPart(level)) : 1);
export const strongForce = (level: number): number => 1 + STRONG * level;

/** How many times as hard all balls hit in this layer, with everything from the workshop. */
export function workshopForce(state: GameState, layer: number): number {
  return strongForce(state.workshop.strong) * softForce(state.workshop.deep, layer) * fastTrack(state, layer);
}

/** The part more gifts that heavy balls bring from time away, with the balls in use now. */
export const giftTeam = (state: GameState): number => (1 + teamWork(state, 'treasure')) * (1 + HUNTERS * state.workshop.hunters) - 1;

export const buyerWorks = (state: GameState): boolean => state.workshop.buyer > 0 && state.buying;

/**
 * Buys whatever is cheapest. Its first level buys Power, the second all upgrades and the third also levels for the
 * balls in use. Only called while the game is open. It keeps nothing back: always leaving enough for Triple speed
 * made it get only half as far in an hour. The player can let it save up for that instead.
 */
export function buyByItself(state: GameState): boolean {
  return buyerWorks(state) && buyCheapest(state, state.workshop.buyer, MOST_AT_ONCE) > 0;
}
/** At one moment. The rest follows at the next, so that a huge amount never makes the game stutter. */
const MOST_AT_ONCE = 20;

/** Returns how many were bought. */
function buyCheapest(state: GameState, level: number, most: number): number {
  let bought = 0;
  for (; bought < most; bought++) {
    const offers = UPGRADES.filter(({ id }) => (id === 'power' || level >= 2) && isOpen(state, id))
      .map(({ id }) => ({ cost: nextCost(state, id), buy: () => buyUpgrade(state, id) }));
    if (level >= 3 && state.furthest >= BALL_LEVELS_ROOM) {
      for (const id of KIND_IDS) if ((id === 'normal' ? normalBalls(state) : state[id]) > 0) offers.push({ cost: nextBallLevelCost(state, id), buy: () => levelBall(state, id) });
    }
    const pick = offers.reduce((a, b) => (b.cost < a.cost ? b : a));
    if (!pick.buy()) break;
  }
  return bought;
}

/** How often the Night buyer buys during so many seconds away. */
export const nightBuys = (state: GameState, seconds: number): number => (state.buying && seconds >= NIGHT_BUYER_FROM ? state.workshop.nightBuyer : 0);

/** The Night buyer spends all it can, on everything. */
export const buyAtNight = (state: GameState): number => buyCheapest(state, WORKSHOP.buyer.maxLevel, MOST_AT_NIGHT);
const MOST_AT_NIGHT = 5000;
