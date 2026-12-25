/**
 * Boosts for one run, called perks here because Triple speed is a boost too. Every collected goal of a
 * run lets the player choose one of two. They work until the next new run. The tuning is in balance.ts.
 */
import type { KindId } from './kinds.ts';
import type { GameState } from './state.ts';

export type PerkId = 'heavy' | 'collector' | 'cheapTriple' | 'longDay' | 'force' | 'discount' | 'normal' | 'splitter' | 'steel' | 'milestones' | 'gifts' | 'pay';

/** Which of each two is better depends on your balls, or on how often you play. */
export const PERK_PAIRS: readonly (readonly [PerkId, PerkId])[] = [
  ['heavy', 'collector'], ['cheapTriple', 'longDay'], ['force', 'discount'], ['normal', 'splitter'], ['steel', 'milestones'], ['gifts', 'pay'],
];
const PER_RUN = 4;

/** The two for this choice of the run, counted from 0. The next run goes on where this one stops. */
function pairAt(runs: number, choice: number): readonly [PerkId, PerkId] {
  return PERK_PAIRS[(Math.max(0, runs - 1) * PER_RUN + choice) % PERK_PAIRS.length]!;
}

export const hasPerk = (state: GameState, id: PerkId): boolean => state.perks.includes(id);

/** Does this kind hit harder? Collectors get more tokens instead. */
export const hasKindPerk = (state: GameState, id: KindId): boolean => id !== 'collector' && hasPerk(state, id);

/** How many can be chosen now. */
export const perksWaiting = (state: GameState): number => (state.runs === 0 ? 0 : Math.max(0, Math.min(PER_RUN, state.goals.runDone) - state.perks.length));

/** The two to choose from now, if any. */
export const perkOffer = (state: GameState): readonly [PerkId, PerkId] | null => (perksWaiting(state) > 0 ? pairAt(state.runs, state.perks.length) : null);

export function choosePerk(state: GameState, id: PerkId): boolean {
  if (!perkOffer(state)?.includes(id)) return false;
  state.perks.push(id);
  return true;
}

/** From a save: choose them again, so that only what was offered is left. */
export function setPerks(state: GameState, ids: unknown): void {
  state.perks = [];
  if (!Array.isArray(ids)) return;
  for (const id of ids) if (!choosePerk(state, id)) return;
}
