/** The away mix that the game suggests, until the player sets one. */
import { ballCountAt, HEAVY, lnBallStrength } from './balance.ts';
import { isUnlocked, type KindId } from './kinds.ts';
import { awayCap } from './perks.ts';
import { lookAhead } from './sim.ts';
import { type GameState, type Mix, roomOf } from './state.ts';
import { mostHelpers, TALENTS, withTalentsOf } from './talents.ts';

/** Looking ahead takes a moment, and drawing asks again and again. */
let last: { key: string; mix: Mix } | null = null;

/**
 * Whichever of a few simple mixes earns the most tokens in a whole time away: nearly always (almost) all collectors.
 * Mixes with other balls win when collectors are many levels behind, or when rooms go by quickly.
 */
export function suggestedAway(now: GameState): Mix {
  const state = withTalentsOf(now, 'away');
  const { levels, ballLevels, talents, perks, workshop, runs, carried, furthest, breaker, thinWalls } = state;
  const key = JSON.stringify([roomOf(state), levels, ballLevels, talents, perks, workshop, runs, carried, furthest, breaker, thinWalls]);
  if (last?.key !== key) last = { key, mix: bestOf(state, candidates(state)) };
  return { ...last.mix };
}

function bestOf(state: GameState, mixes: Mix[]): Mix {
  if (mixes.length === 1) return mixes[0]!;
  const balls = ballCountAt(state.levels.balls);
  const seconds = awayCap(state);
  const earns = mixes.map((mix) => {
    const [heavy, collector, splitter] = [mix.heavy, mix.collector, mix.splitter].map((part) => Math.round(part * balls)) as [number, number, number];
    // Without the Night buyer: what it buys depends on the tokens in hand, and following it takes much longer.
    return lookAhead({ ...state, heavy, collector, splitter, buying: false }, seconds).tokens;
  });
  return mixes[earns.indexOf(Math.max(...earns))]!;
}

function candidates(state: GameState): Mix[] {
  const balls = ballCountAt(state.levels.balls);
  const few = Math.min(mostHelpers(state), Math.floor(balls / 2));
  /** All balls of one kind, except so many of another. */
  const mix = (most: KindId, other: KindId | undefined, count: number): Mix => {
    const part = (id: KindId): number => ((id === most ? balls : 0) + (other === undefined ? 0 : id === other ? count : id === most ? -count : 0)) / balls;
    return { heavy: part('heavy'), collector: part('collector'), splitter: part('splitter') };
  };
  const helped = (kind: KindId): Mix => mix(kind, TALENTS.find((t) => t.branch === kind && t.helper && t.id !== 'treasure' && state.talents.includes(t.id))?.helper, few);

  const strongest = strongestKind(state);
  if (!isUnlocked(state, 'collector')) return [helped(strongest)];
  return [helped('collector'), mix('collector', strongest, few), mix('collector', strongest, Math.ceil(balls / 2)), helped(strongest)];
}

/** The kind that breaks walls fastest without a boost, collectors aside. */
function strongestKind(state: GameState): KindId {
  const ln = (id: KindId): number => lnBallStrength(state.ballLevels[id]) + (id === 'heavy' ? Math.log(HEAVY.damage * HEAVY.speed) : 0);
  const kinds = (['heavy', 'normal', 'splitter'] as const).filter((id) => id === 'normal' || isUnlocked(state, id));
  return kinds.reduce((a, b) => (ln(b) > ln(a) ? b : a));
}
