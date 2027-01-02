/**
 * The vault: one tough room, opened with stars. It takes about the same time however strong the balls are, and its
 * walls are as tough as steel. Who clears it fast gets twice the tokens and a star back. The tuning is in balance.ts.
 */
import { ballCountAt, STAR_COST, VAULT, wallHealth } from './balance.ts';
import { bestBallLevel, plainIncome } from './shop.ts';
import { secondsPerRoom } from './sim.ts';
import { giveBackStars } from './stars.ts';
import { type GameState, roomOf, SIDES } from './state.ts';
import { grantTokens } from './tokens.ts';
import { isMilestone, isSteel } from './zones.ts';

export interface Vault {
  layer: number;
  /** How many times as much its walls take. */
  times: number;
  /** Seconds left for the larger prize. They only run in the room itself. */
  left: number;
}
type WithVault = Pick<GameState, 'vault'>;

export const isVault = (state: WithVault, layer: number): boolean => state.vault?.layer === layer;
/** The full health of a wall of this layer. */
export const healthOf = (state: WithVault, layer: number): number => (isVault(state, layer) ? Math.round(wallHealth(layer) * state.vault!.times) : wallHealth(layer));
/** Do only heavy balls hurt this layer fully? */
export const isTough = (state: WithVault, layer: number): boolean => isSteel(layer) || isVault(state, layer);

/** How many rooms until the vault, or null without one. 0 is in it. */
export const roomsToVault = (state: GameState): number | null => (state.vault ? state.vault.layer - roomOf(state) : null);

/** Large enough that single hits no longer matter. */
const LARGE = 1e6;

/**
 * A little ahead, where no wall was hit yet and there is a moment to change balls. As tough as takes the best of a few
 * mixes so long, without Triple speed and without a steel breaker. All kinds count as having your best level, because
 * a second kind catches up cheaply.
 */
export function planVault(state: GameState): Vault {
  let layer = roomOf(state) + VAULT.ahead;
  while (isMilestone(layer)) layer += 1;
  const balls = ballCountAt(state.levels.balls);
  const none = { heavy: 0, collector: 0, splitter: 0 };
  const own = { heavy: state.heavy, collector: state.collector, splitter: state.splitter };
  const level = bestBallLevel(state);
  const ballLevels = { normal: level, heavy: level, collector: level, splitter: level };
  const walls = SIDES.map(() => ({ layer, hp: 1 })) as GameState['walls'];
  const best = (times: number): number => Math.min(...[own, none, { ...none, heavy: balls }].map((mix) =>
    secondsPerRoom({ ...state, ...mix, ballLevels, breaker: 0, split: 0, vault: { layer, times, left: 0 }, walls })));
  const seconds = Math.max(VAULT.seconds, VAULT.rooms * best(1));
  // In whole minutes, as the player reads it.
  return { layer, times: Math.max(1, (LARGE * seconds) / best(LARGE)), left: 60 * Math.round((VAULT.fast * seconds) / 60) };
}

export function buildVault(state: GameState): void {
  state.vault = planVault(state);
}

/** For a run that ends, or a shortcut past it, before it was cleared: the stars come back. */
export function dropVault(state: GameState): void {
  if (!state.vault) return;
  state.vault = null;
  giveBackStars(state, STAR_COST.vault);
}

/** What it would give now. */
export const vaultPrize = (state: GameState, fast: boolean): number => Math.round(plainIncome(state) * (fast ? VAULT.hours : VAULT.hours / 2) * 3600);

/** Counts down in the room itself. */
export function watchVault(state: GameState, seconds: number): void {
  if (state.vault && isVault(state, roomOf(state))) state.vault.left = Math.max(0, state.vault.left - seconds);
}

export interface Prize { tokens: number; fast: boolean }
/** Called when this layer was cleared. */
export function openVault(state: GameState, layer: number): Prize | null {
  if (!state.vault || !isVault(state, layer)) return null;
  const fast = state.vault.left > 0;
  state.vault = null;
  if (fast) giveBackStars(state, VAULT.back);
  return { tokens: grantTokens(state, vaultPrize(state, fast), 'star'), fast };
}

/** From a save. Needs the walls. */
export function vaultFrom(raw: unknown): Vault | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { layer, times, left } = raw as Record<string, unknown>;
  if (typeof layer !== 'number' || !Number.isInteger(layer) || layer < 0 || typeof times !== 'number' || !(times >= 1) || !Number.isFinite(times)) return null;
  return { layer, times, left: typeof left === 'number' && left > 0 && Number.isFinite(left) ? left : 0 };
}
