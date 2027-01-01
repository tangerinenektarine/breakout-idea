/**
 * Boosts for one run, called perks here because Triple speed is a boost too. Every collected goal of a
 * run lets the player choose one of two, and later every so many rooms past the old record. They work
 * until the next new run. The tuning is in balance.ts.
 */
import {
  LONG_AWAY_SECONDS, LONGER_NIGHTS, MAX_PERKS, MILESTONE_PERK, OFFLINE_CAP_SECONDS, PERK_AWAY_MORE, PERK_AWAY_SECONDS, PERK_DISCOUNT, PERK_FORCE, PERK_GIFT, PERK_KIND, PERK_PAY,
  PERK_ROOMS, PERK_STEEL, PERK_TRIPLE,
} from './balance.ts';
import { type KindId, KIND_IDS, kindsInUse } from './kinds.ts';
import { type GameState, roomOf } from './state.ts';

export type PerkId = 'heavy' | 'collector' | 'cheapTriple' | 'longDay' | 'force' | 'discount' | 'normal' | 'splitter' | 'steel' | 'milestones' | 'gifts' | 'pay';

type Pair = readonly [PerkId, PerkId];
/** Which of each two is better depends on how you play. 'kinds' is about two kinds of balls that you use. */
export const PERK_PAIRS: readonly (Pair | 'kinds')[] = [
  'kinds', ['cheapTriple', 'longDay'], ['force', 'discount'], 'kinds', ['steel', 'milestones'], ['gifts', 'pay'],
];
/** One for each goal of a run. */
const PER_RUN = 4;

/** How often it was chosen in this run. */
export function perkCount(state: GameState, id: PerkId): number {
  let n = 0;
  for (const chosen of state.perks) if (chosen === id) n += 1;
  return n;
}

/** What choosing a boost this often does. Mostly how many times as much, and for longDay the seconds that count. */
export const PERK_EFFECT: Record<PerkId, (n: number) => number> = (() => {
  // The second one adds half as much as the first, the third a third, and so on: always something, but never a runaway.
  const parts = (n: number): number => { let sum = 0; for (let i = 1; i <= n; i++) sum += 1 / i; return sum; };
  const more = (first: number) => (n: number): number => 1 + (first - 1) * parts(n);
  const kind = more(PERK_KIND);
  return {
    normal: kind, heavy: kind, collector: kind, splitter: kind,
    force: more(PERK_FORCE), pay: more(PERK_PAY), steel: more(PERK_STEEL), milestones: more(MILESTONE_PERK), gifts: more(PERK_GIFT),
    discount: (n) => PERK_DISCOUNT ** parts(n),
    cheapTriple: (n) => 1 / (1 + (1 / PERK_TRIPLE - 1) * parts(n)),
    longDay: (n) => (n === 0 ? OFFLINE_CAP_SECONDS : Math.min(LONG_AWAY_SECONDS, PERK_AWAY_SECONDS + PERK_AWAY_MORE * (n - 1))),
  };
})();
export const perkEffect = (state: GameState, id: PerkId): number => (state.perks.length === 0 && id !== 'longDay' ? 1 : PERK_EFFECT[id](perkCount(state, id)));

/** How much of a time away counts, without a star. */
export const awayCap = (state: GameState): number => longer(state, perkEffect(state, 'longDay'));
/** With the hours from the workshop. */
export const longer = (state: GameState, seconds: number): number => Math.min(LONG_AWAY_SECONDS, seconds + LONGER_NIGHTS * state.workshop.nights);

/** Choices for getting far, after those for the goals of the run. */
const forRooms = (state: GameState): number => (state.goals.runDone < PER_RUN ? 0 : Math.max(0, Math.floor((roomOf(state) - state.furthest) / PERK_ROOMS)));

/** All choices of this run so far, without those bought with stars. */
const perksEarned = (state: GameState): number => (state.runs === 0 ? 0 : Math.min(MAX_PERKS, Math.min(PER_RUN, state.goals.runDone) + forRooms(state)));

/** The room, as the player counts them, that gives the next choice. Null before the goals of the run are done, and after the very last. */
export function nextPerkRoom(state: GameState): number | null {
  if (state.runs === 0 || state.goals.runDone < PER_RUN || perksEarned(state) >= MAX_PERKS) return null;
  return state.furthest + (forRooms(state) + 1) * PERK_ROOMS + 1;
}

/** How many can be chosen now. */
export const perksWaiting = (state: GameState): number => Math.max(0, perksEarned(state) + state.extraPerks - state.perks.length);

const isKind = (id: PerkId): id is KindId => (KIND_IDS as readonly string[]).includes(id);

/** Two kinds of balls in use: first those without a boost, and of those the most used. */
function kindPair(state: GameState): Pair | null {
  const [a, b] = kindsInUse(state).sort((x, y) => perkCount(state, x) - perkCount(state, y));
  return a && b ? [a, b] : null;
}

/**
 * The two to choose from now, if any. All pairs take turns, and the next run starts further on in the list.
 * With Third choice from the workshop there is one more, from the pair that comes after.
 */
export function perkOffer(state: GameState): readonly PerkId[] | null {
  if (perksWaiting(state) === 0) return null;
  const start = ((state.runs - 1) * PER_RUN) % PERK_PAIRS.length;
  let kindsUsed = state.perks.filter(isKind).length;
  const offers: { pair: Pair; used: number }[] = [];
  const places = PERK_PAIRS.filter((pair) => pair === 'kinds').length;
  for (let i = 0; i < PERK_PAIRS.length; i++) {
    const pair = PERK_PAIRS[(start + i) % PERK_PAIRS.length]!;
    let used: number;
    let offer: Pair | null;
    if (pair === 'kinds') {
      // These places share the boosts for kinds between them.
      used = Math.ceil(kindsUsed / places);
      kindsUsed -= 1;
      offer = kindPair(state);
    } else {
      used = perkCount(state, pair[0]) + perkCount(state, pair[1]);
      offer = pair[1] === 'longDay' && awayCap(state) >= LONG_AWAY_SECONDS ? null : pair;
    }
    if (offer) offers.push({ pair: offer, used });
  }
  const [first, ...later] = offers.sort((a, b) => a.used - b.used).map(({ pair }) => pair);
  if (!first) return null;
  if (state.workshop.thirdBoost === 0) return first;
  const more = later.flat().filter((id) => !first.includes(id));
  // Of that pair, the one you have less of.
  const third = more.slice(0, 2).sort((a, b) => perkCount(state, a) - perkCount(state, b))[0];
  return third ? [...first, third] : first;
}

export function choosePerk(state: GameState, id: PerkId): boolean {
  if (!perkOffer(state)?.includes(id)) return false;
  state.perks.push(id);
  return true;
}

/** From a save. What was offered depended on the balls at that time, so only the number is checked. */
export function setPerks(state: GameState, ids: unknown): void {
  const known = Array.isArray(ids) ? ids.filter((id): id is PerkId => typeof id === 'string' && Object.hasOwn(PERK_EFFECT, id)) : [];
  state.perks = known.slice(0, perksEarned(state) + state.extraPerks);
}
