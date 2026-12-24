/** The kinds of balls. Numbers are relative to a normal ball; the tuning is in balance.ts. */
import { BALL_R, ballCountAt, COLLECTOR, GIANT_DAMAGE, GIANT_RADIUS, HEAVY, STEEL_DAMAGE } from './balance.ts';
import { furthestRoom, type GameState, type Mix, type MixId } from './state.ts';

export interface Kind {
  speed: number;
  damage: number;
  /** Does Triple speed work on it? Only normal balls: that is what they are for. */
  boosts: boolean;
  radius: number;
  /** How much every hit pays by itself. */
  pay: number;
  /** The part of its damage it does to a steel wall. */
  steel: number;
}
export type Special = 'heavy' | 'collector';

export const NORMAL: Kind = { speed: 1, damage: 1, boosts: true, radius: BALL_R, pay: 0, steel: STEEL_DAMAGE };
export const SPECIAL = { heavy: HEAVY, collector: COLLECTOR };
/** The one huge heavy ball of the talent Giant. */
export const GIANT: Kind = { ...HEAVY, radius: GIANT_RADIUS, damage: HEAVY.damage * GIANT_DAMAGE };
export const KIND_LIST: readonly Kind[] = [NORMAL, HEAVY, COLLECTOR, GIANT];
export const isHeavy = (kind: Kind): boolean => kind === HEAVY || kind === GIANT;

/** Special kinds come with clearing a milestone room, and stay after a new run. */
export function isUnlocked(state: GameState, id: Special): boolean {
  return furthestRoom(state) >= SPECIAL[id].unlockRoom;
}

export function normalBalls(state: GameState): number {
  return ballCountAt(state.levels.balls) - state.heavy - state.collector;
}

/** Choose how many balls are of a kind in the mix in use. Takes normal balls first, then the other kind. */
export function setKind(state: GameState, id: Special, count: number): void {
  if (!isUnlocked(state, id)) return;
  const balls = ballCountAt(state.levels.balls);
  const other = id === 'heavy' ? 'collector' : 'heavy';
  state[id] = Math.min(balls, Math.max(0, Math.floor(count) || 0));
  state[other] = Math.min(state[other], balls - state[id]);
  if (state.mix === 'playing') state.refill = 0; // a new choice: from here on, bought balls are normal
  state.mixes[state.mix] = { heavy: state.heavy / balls, collector: state.collector / balls };
}

/** Until the player sets the away mix: half of each kind that needs no boost. */
function suggestedAway(state: GameState): Mix {
  return isUnlocked(state, 'collector') ? { heavy: 0.5, collector: 0.5 } : { heavy: 1, collector: 0 };
}

/** Bring the balls in line with the mix in use. */
function applyMix(state: GameState): void {
  const mix = state.mixes[state.mix] ?? suggestedAway(state);
  const balls = ballCountAt(state.levels.balls);
  state.heavy = isUnlocked(state, 'heavy') ? Math.min(balls, Math.round(mix.heavy * balls)) : 0;
  state.collector = isUnlocked(state, 'collector')
    ? Math.min(balls - state.heavy, Math.round(mix.collector * balls)) : 0;
}

/**
 * A bought ball is always normal, whichever mix is in use. The playing mix keeps its
 * numbers of special balls. The away mix keeps its proportions, and takes the new
 * ball in the next time it starts.
 *
 * After a new run, bought balls first bring back the playing mix from before, until
 * there are as many balls as then or the player changes the mix.
 */
export function addNormalBall(state: GameState): void {
  const balls = ballCountAt(state.levels.balls);
  if (balls <= state.refill) {
    if (state.mix === 'playing') applyMix(state);
    return;
  }
  const { playing } = state.mixes;
  playing.heavy *= (balls - 1) / balls;
  playing.collector *= (balls - 1) / balls;
}

export function useMix(state: GameState, id: MixId): void {
  if (!isUnlocked(state, 'heavy')) return;
  state.mix = id;
  applyMix(state);
}

/** Heavy balls come first, collectors last, normal ones in between. */
export function kindOfBall(state: GameState, index: number): Kind {
  if (index < state.heavy) return index === 0 && state.talents.includes('giant') ? GIANT : HEAVY;
  return index >= ballCountAt(state.levels.balls) - state.collector ? COLLECTOR : NORMAL;
}
