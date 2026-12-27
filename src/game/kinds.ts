/** The kinds of balls. Numbers are relative to a normal ball; the tuning is in balance.ts. */
import { BALL_R, ballCountAt, ballStrength, COLLECTOR, GIANT_DAMAGE, GIANT_RADIUS, HEAVY, lnBallStrength, SPLITTER, STEEL_DAMAGE, thickness } from './balance.ts';
import { perkEffect } from './perks.ts';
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
export type Special = 'heavy' | 'collector' | 'splitter';
export const SPECIALS: readonly Special[] = ['heavy', 'collector', 'splitter'];
export type KindId = 'normal' | Special;
export const KIND_IDS: readonly KindId[] = ['normal', ...SPECIALS];

export const NORMAL: Kind = { speed: 1, damage: 1, boosts: true, radius: BALL_R, pay: 0, steel: STEEL_DAMAGE };
export const SPECIAL = { heavy: HEAVY, collector: COLLECTOR, splitter: SPLITTER };
/** The one huge heavy ball of the talent Giant. */
export const GIANT: Kind = { ...HEAVY, radius: GIANT_RADIUS, damage: HEAVY.damage * GIANT_DAMAGE };
export const KIND_LIST: readonly Kind[] = [NORMAL, HEAVY, COLLECTOR, GIANT, SPLITTER];
export const SPLIT_KIND = KIND_LIST.indexOf(SPLITTER);
export const isHeavy = (kind: Kind): boolean => kind === HEAVY || kind === GIANT;
export const idOf = (kind: Kind): KindId => (kind === NORMAL ? 'normal' : isHeavy(kind) ? 'heavy' : kind === COLLECTOR ? 'collector' : 'splitter');

/** How many times as hard a boost of this run for its kind makes a ball hit. Collectors get more tokens instead. */
export const perkForce = (state: GameState, kind: Kind): number => (kind === COLLECTOR ? 1 : perkEffect(state, idOf(kind)));

/** How many times as hard all balls hit because of earlier runs. In a run from before walls got thicker, at least as much as they did. */
export const carriedPower = (state: GameState, layer: number): number => (state.thinWalls ? Math.max(state.carried, thickness(layer)) : state.carried);

/** How many times as strong the level of its kind makes a ball. */
export const strengthOf = (state: GameState, kind: Kind): number => ballStrength(state.ballLevels[idOf(kind)]);
export const lnStrengthOf = (state: GameState, kind: Kind): number => lnBallStrength(state.ballLevels[idOf(kind)]);

/** Special kinds come with clearing a milestone room, and stay after a new run. */
export function isUnlocked(state: GameState, id: Special): boolean {
  return furthestRoom(state) >= SPECIAL[id].unlockRoom;
}

export function normalBalls(state: GameState): number {
  return ballCountAt(state.levels.balls) - state.heavy - state.collector - state.splitter;
}

/** Choose how many balls are of a kind in the mix in use. Takes normal balls first, then the other kinds. */
export function setKind(state: GameState, id: Special, count: number): void {
  if (!isUnlocked(state, id)) return;
  const balls = ballCountAt(state.levels.balls);
  state[id] = Math.min(balls, Math.max(0, Math.floor(count) || 0));
  for (const other of SPECIALS) if (other !== id) state[other] += Math.min(0, Math.max(-state[other], normalBalls(state)));
  if (state.mix === 'playing') state.refill = 0; // a new choice: from here on, bought balls are normal
  state.mixes[state.mix] = { heavy: state.heavy / balls, collector: state.collector / balls, splitter: state.splitter / balls };
}

/** Collectors take part in the suggested away mix unless they are this much weaker than the rest. */
const TOO_WEAK = 1 / 3;

/** Until the player sets the away mix: half collectors, and half of the kind that hits hardest without a boost. */
function suggestedAway(state: GameState): Mix {
  // Next to the best one, because only how they compare matters.
  const top = Math.max(...KIND_IDS.map((id) => lnBallStrength(state.ballLevels[id])));
  const strength = (id: KindId) => Math.exp(lnBallStrength(state.ballLevels[id]) - top);
  const heavy = strength('heavy') * HEAVY.damage * HEAVY.speed;
  const splitter = isUnlocked(state, 'splitter') ? strength('splitter') : 0;
  const best = Math.max(heavy, strength('normal'), splitter);
  const collector = isUnlocked(state, 'collector') && strength('collector') > best * TOO_WEAK ? 0.5 : 0;
  return { heavy: heavy === best ? 1 - collector : 0, collector, splitter: splitter === best ? 1 - collector : 0 };
}

/** A kind with fewer of the balls than this is not really in use. */
const IN_USE = 0.1;

/** The kinds in the playing mix and the away mix, the most used first. */
export function kindsInUse(state: GameState): KindId[] {
  const mixes = [state.mixes.playing, state.mixes.away ?? suggestedAway(state)];
  const share = (mix: Mix, id: KindId): number => (id === 'normal' ? 1 - mix.heavy - mix.collector - mix.splitter : isUnlocked(state, id) ? mix[id] : 0);
  const most = new Map(KIND_IDS.map((id) => [id, Math.max(...mixes.map((mix) => share(mix, id)))]));
  return KIND_IDS.filter((id) => most.get(id)! >= IN_USE).sort((a, b) => most.get(b)! - most.get(a)!);
}

/** Bring the balls in line with the mix in use. */
function applyMix(state: GameState): void {
  const mix = state.mixes[state.mix] ?? suggestedAway(state);
  const balls = ballCountAt(state.levels.balls);
  let left = balls;
  for (const id of SPECIALS) {
    state[id] = isUnlocked(state, id) ? Math.min(left, Math.round(mix[id] * balls)) : 0;
    left -= state[id];
  }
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
  for (const id of SPECIALS) playing[id] *= (balls - 1) / balls;
}

export function useMix(state: GameState, id: MixId): void {
  if (!isUnlocked(state, 'heavy')) return;
  state.mix = id;
  applyMix(state);
}

/** The game as it would be with this mix in use. For looking at a mix without changing the game. */
export function withMix(state: GameState, id: MixId): GameState {
  if (id === state.mix) return state;
  const other = { ...state, mixes: { ...state.mixes } };
  useMix(other, id);
  return other;
}

/** Like setKind, for either mix. The balls in the room only change when that mix is in use. */
export function setKindIn(state: GameState, mix: MixId, id: Special, count: number): void {
  const target = withMix(state, mix);
  setKind(target, id, count);
  state.mixes = target.mixes;
  state.refill = target.refill;
}

/** Heavy balls come first, then splitters, normal ones and collectors. After those come the other parts of splitters. */
export function kindOfBall(state: GameState, index: number): Kind {
  const balls = ballCountAt(state.levels.balls);
  if (index < state.heavy) return index === 0 && state.talents.includes('giant') ? GIANT : HEAVY;
  if (index < state.heavy + state.splitter || index >= balls) return SPLITTER;
  return index >= balls - state.collector ? COLLECTOR : NORMAL;
}

/** What a mix was at some moment, to go back to. */
export interface MixBefore { mix: Mix | null; refill: number }
export const rememberMix = (state: GameState, id: MixId): MixBefore => ({ mix: state.mixes[id] && { ...state.mixes[id] }, refill: state.refill });

/** Puts a mix back as it was. */
export function restoreMix(state: GameState, id: MixId, { mix, refill }: MixBefore): void {
  if (id === 'away') state.mixes.away = mix && { ...mix };
  else {
    state.mixes.playing = { ...mix! };
    state.refill = refill;
  }
  if (state.mix === id) applyMix(state);
}

/** The game as it would be with a mix as it was before. */
export function withMixBefore(state: GameState, id: MixId, before: MixBefore): GameState {
  const other = { ...state, mixes: { ...state.mixes } };
  restoreMix(other, id, before);
  useMix(other, id);
  return other;
}
