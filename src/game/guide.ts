/**
 * The guide to a new run. It comes once in a run: when rooms have clearly become slower and a new run is worth it.
 * The tuning is in balance.ts.
 */
import { BALL_LEVELS_ROOM, GUIDE, UPGRADES, wallHealth } from './balance.ts';
import { canStartNewRun, nextBonus, startNewRun } from './runs.ts';
import { buyUpgrade, canBuyMany, isOpen, levelBall, nextBallLevelCost, nextCost, plainly } from './shop.ts';
import { incomePerSecond, secondsPerRoom } from './sim.ts';
import { keepInRange } from './tokens.ts';
import { furthestRoom, type GameState, roomOf } from './state.ts';

/** Is another new run a real step? Before that, the game suggests to wait. */
export function isRealStep(state: GameState): boolean {
  return canStartNewRun(state) && (state.runs === 0 || nextBonus(state) >= GUIDE.bonus * state.bonus);
}

/** Right after time away there is a lot left to spend, and rooms look slower than they are. */
const hasSpent = (state: GameState): boolean => !canBuyMany(state, 'power', GUIDE.unspent);

/**
 * Remembers how long rooms take, and says when it is time. Called now and then while the game is open. It looks at
 * normal balls without Triple speed and without steel, so none of those makes a room look slow.
 */
export function watchPace(state: GameState): void {
  if (state.guided) return;
  const room = roomOf(state);
  const part = Math.floor(room / GUIDE.every);
  let slower = false;
  if (hasSpent(state)) {
    // Fast track ends at the old record. That does not make rooms slow.
    const now = secondsPerRoom({ ...plainly(state), workshop: { ...state.workshop, fastTrack: 0 } });
    state.paces[part] = Math.min(state.paces[part] ?? Infinity, now);
    // Time away can skip rooms: then the last pace before them counts.
    const before = state.paces.slice(0, Math.max(0, part - GUIDE.rooms / GUIDE.every) + 1).reverse().find((pace) => pace > 0);
    slower = before !== undefined && state.paces[part]! >= GUIDE.slower * before;
  }
  // Without fail for who never spends, or whose rooms never slow down.
  const late = state.runs === 0 ? state.thinWalls || room >= GUIDE.latest : state.thinWalls || nextBonus(state) >= GUIDE.surely * state.bonus;
  if (!isRealStep(state) || !(slower || late)) return;
  state.guided = slower ? 'slower' : 'bonus';
  state.newRunSeen = false;
}

/** From a save. */
export function pacesFrom(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(raw.slice(0, MOST_PACES), (x) => (typeof x === 'number' && x > 0 && Number.isFinite(x) ? x : 0));
}
const MOST_PACES = 1000;

/**
 * About how many seconds of play it takes to get back to the furthest room, for a player who keeps buying whatever
 * is cheapest, with normal balls and without Triple speed. Null when that takes too long to say.
 */
/** Working it out takes too long for more rooms than this. */
const MOST_ROOMS = 5000;
export function wayBack(from: GameState): number | null {
  const state = structuredClone(from);
  const goal = furthestRoom(state);
  if (goal > MOST_ROOMS || !startNewRun(state)) return null;
  let seconds = 0;
  for (let layer = roomOf(state); layer < goal; layer++) {
    state.walls = state.walls.map(() => ({ layer, hp: wallHealth(layer) })) as GameState['walls'];
    keepInRange(state);
    for (;;) {
      const offers = UPGRADES.filter(({ id }) => isOpen(state, id)).map(({ id }) => ({ cost: nextCost(state, id), buy: () => buyUpgrade(state, id) }));
      if (layer >= BALL_LEVELS_ROOM) offers.push({ cost: nextBallLevelCost(state, 'normal'), buy: () => levelBall(state, 'normal') });
      if (!offers.reduce((a, b) => (b.cost < a.cost ? b : a)).buy()) break;
    }
    const plain = plainly(state);
    const time = secondsPerRoom(plain);
    state.tokens += incomePerSecond(plain) * time;
    seconds += time;
    if (seconds > 24 * 3600) return null;
  }
  return seconds;
}
