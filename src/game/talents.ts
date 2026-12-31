/**
 * Talents: small lasting choices that change how a kind of ball behaves. Points come from
 * milestone rooms cleared for the first time ever, so they are counted from the furthest room and
 * never stored. The tuning is in balance.ts.
 */
import { isUnlocked, normalBalls, type Special } from './kinds.ts';
import { tally } from './goals.ts';
import { COMPANY_SPEED, LONG_BOOST, LONG_SPLIT_SECONDS, SPLIT_SECONDS, TALENT_COSTS, TALENTS_ROOM, TEAM, TEAM_HELPERS, TRIPLETS } from './balance.ts';
import { furthestRoom, type GameState, type MixId } from './state.ts';
import { zoneOf } from './zones.ts';

export type TalentId = 'powerHit' | 'breakthrough' | 'longBoost' | 'company'
  | 'firstStrike' | 'steelDrill' | 'shockwave' | 'giant'
  | 'jackpot' | 'findersFee' | 'quickHands' | 'rareFind'
  | 'longSplit' | 'strongPair' | 'triplets' | 'earlySplit'
  | TeamId;
export type TeamId = keyof typeof TEAM;
/** One branch for each kind of ball. */
export type Branch = 'normal' | Special;
export const BRANCHES: readonly Branch[] = ['normal', 'heavy', 'collector', 'splitter'];

export interface Talent {
  id: TalentId;
  branch: Branch;
  /** Steps open from 1 up. Talents on the same step of a branch exclude each other. */
  step: 1 | 2 | 3 | 4;
  name: string;
  /** For a team talent: the other kind, that helps the kind of this branch. */
  helper?: Branch;
}

export const TALENTS: readonly Talent[] = [
  { id: 'powerHit', branch: 'normal', step: 1, name: 'Power hit' },
  { id: 'breakthrough', branch: 'normal', step: 2, name: 'Breakthrough' },
  { id: 'longBoost', branch: 'normal', step: 3, name: 'Long boost' },
  { id: 'company', branch: 'normal', step: 3, name: 'Good company' },
  { id: 'firstStrike', branch: 'heavy', step: 1, name: 'First strike' },
  { id: 'steelDrill', branch: 'heavy', step: 2, name: 'Steel drill' },
  { id: 'shockwave', branch: 'heavy', step: 3, name: 'Shockwave' },
  { id: 'giant', branch: 'heavy', step: 3, name: 'Giant' },
  { id: 'jackpot', branch: 'collector', step: 1, name: 'Jackpot' },
  { id: 'findersFee', branch: 'collector', step: 2, name: 'Finder’s fee' },
  { id: 'quickHands', branch: 'collector', step: 3, name: 'Quick hands' },
  { id: 'rareFind', branch: 'collector', step: 3, name: 'Rare find' },
  { id: 'longSplit', branch: 'splitter', step: 1, name: 'Long split' },
  { id: 'strongPair', branch: 'splitter', step: 2, name: 'Strong pair' },
  { id: 'triplets', branch: 'splitter', step: 3, name: 'Triplets' },
  { id: 'earlySplit', branch: 'splitter', step: 3, name: 'Early split' },
  { id: 'opener', branch: 'normal', step: 4, name: 'Wall openers', helper: 'heavy' },
  { id: 'sparks', branch: 'normal', step: 4, name: 'Sparks', helper: 'splitter' },
  { id: 'cheer', branch: 'heavy', step: 4, name: 'Cheering', helper: 'normal' },
  { id: 'treasure', branch: 'heavy', step: 4, name: 'Treasure hunt', helper: 'collector' },
  { id: 'shaker', branch: 'collector', step: 4, name: 'Coin shakers', helper: 'heavy' },
  { id: 'lanterns', branch: 'collector', step: 4, name: 'Lanterns', helper: 'splitter' },
  { id: 'tailwind', branch: 'splitter', step: 4, name: 'Tailwind', helper: 'normal' },
  { id: 'echo', branch: 'splitter', step: 4, name: 'Echo', helper: 'collector' },
];

export const talentCost = (talent: Talent): number => TALENT_COSTS[talent.step - 1]!;

export function hasTalent(state: GameState, id: TalentId): boolean {
  return state.talents.includes(id);
}

/** Every milestone room cleared, also before a new run, gives one point. */
export function talentPoints(state: GameState): number {
  return zoneOf(furthestRoom(state));
}

export function pointsLeft(state: GameState): number {
  return TALENTS.reduce((left, t) => left - (hasTalent(state, t.id) ? talentCost(t) : 0), talentPoints(state));
}

export const chosenAt = (state: GameState, branch: Branch, step: number) =>
  TALENTS.find((t) => t.branch === branch && t.step === step && hasTalent(state, t.id));

/** A branch opens together with its kind of ball. */
export function branchOpen(state: GameState, branch: Branch): boolean {
  return branch === 'normal' || isUnlocked(state, branch);
}

/** Can this talent be chosen now, if need be in place of the other one on its step? */
export function canChoose(state: GameState, talent: Talent): boolean {
  const { branch, step } = talent;
  if (hasTalent(state, talent.id) || !branchOpen(state, branch) || (talent.helper && !branchOpen(state, talent.helper)) || (step > 1 && !chosenAt(state, branch, step - 1))) return false;
  const other = chosenAt(state, branch, step);
  return pointsLeft(state) + (other ? talentCost(other) : 0) >= talentCost(talent);
}

/** They appear a little after the first heavy balls. Who had them before that keeps them. */
export function talentsUnlocked(state: GameState): boolean {
  return furthestRoom(state) >= TALENTS_ROOM || state.talentsSeen || state.talents.length > 0;
}

/** Is there a talent to choose without giving up another? */
export function talentWaiting(state: GameState, branches: readonly Branch[] = BRANCHES): boolean {
  return talentsUnlocked(state) && TALENTS.some((t) => branches.includes(t.branch) && !chosenAt(state, t.branch, t.step) && canChoose(state, t));
}

/** The talents of a mix. Those of the away mix follow the ones for playing until the player changes them. */
export const talentsOf = (state: GameState, mix: MixId): TalentId[] => (mix === state.mix ? state.talents : state.otherTalents ?? state.talents);

/** The game with the talents of this mix, to see what can be chosen for it. All points count in both. */
export const withTalentsOf = (state: GameState, mix: MixId): GameState => ({ ...state, talents: talentsOf(state, mix) });

/** How many points can be spent now, in the mix that has the most to choose from. 0 when there is nothing to choose. */
export const pointsWaiting = (state: GameState): number =>
  Math.max(...(['playing', 'away'] as const).map((mix) => withTalentsOf(state, mix)).map((s) => (talentWaiting(s) ? pointsLeft(s) : 0)));

/** Choose a talent for a mix, or take a chosen one back, together with the steps after it. Always free. */
export function toggleTalent(state: GameState, id: TalentId, mix: MixId = state.mix): boolean {
  const talent = TALENTS.find((t) => t.id === id)!;
  const view = withTalentsOf(state, mix);
  const chosen = hasTalent(view, id);
  if (!chosen && !canChoose(view, talent)) return false;
  const stays = (t: Talent) => t.branch !== talent.branch || (chosen ? t.step < talent.step : t.step !== talent.step);
  const next = view.talents.filter((other) => stays(TALENTS.find((t) => t.id === other)!));
  if (!chosen) {
    next.push(id);
    tally(state, 'talent');
  }
  // From the first change for the away mix on, each has its own.
  if (state.otherTalents === null && mix === 'away') state.otherTalents = state.talents;
  if (state.otherTalents === null || mix === state.mix) state.talents = next;
  else state.otherTalents = next;
  return true;
}

/** Chosen again one by one, in this order, so that only what is allowed now is left. */
export function allowedTalents(state: GameState, ids: unknown): TalentId[] {
  const view: GameState = { ...state, talents: [] };
  if (!Array.isArray(ids)) return view.talents;
  for (const id of ids) {
    const talent = TALENTS.find((t) => t.id === id);
    if (talent && !chosenAt(view, talent.branch, talent.step) && canChoose(view, talent)) view.talents.push(talent.id);
  }
  return view.talents;
}

/** Give the mix in use these talents, as far as they are allowed. */
export function setTalents(state: GameState, ids: unknown): void {
  state.talents = allowedTalents(state, ids);
}

/** How fast normal balls are because of each other. */
export function companySpeed(state: GameState): number {
  return hasTalent(state, 'company') ? 1 + COMPANY_SPEED * Math.max(0, normalBalls(state) - 1) : 1;
}

/** The most that help, with the one from the workshop. */
export const mostHelpers = (state: GameState): number => TEAM_HELPERS + state.workshop.helper;

/** How many balls help for this team talent now, chosen or not. */
export function helpers(state: GameState, id: TeamId): number {
  const helper = HELPER[id];
  return Math.min(mostHelpers(state), helper === 'normal' ? normalBalls(state) : state[helper]);
}
const HELPER = Object.fromEntries(TALENTS.filter((t) => t.helper).map((t) => [t.id, t.helper])) as Record<TeamId, Branch>;

/** Do balls of this kind help another kind now, on screen? */
export const helpsNow = (state: GameState, kind: Branch): boolean =>
  TALENTS.some((t) => t.helper === kind && hasTalent(state, t.id) && !(t.id === 'sparks' && state.boostSeconds <= 0) && t.id !== 'lanterns' && t.id !== 'treasure'
    && (t.branch === 'normal' ? normalBalls(state) : state[t.branch]) > 0);

/** What this team talent adds now: a part, or seconds for Echo. */
export const teamWork = (state: GameState, id: TeamId): number => (hasTalent(state, id) ? TEAM[id] * helpers(state, id) : 0);

/** Triple speed is used up this fast. Long boost slows that down, instead of adding time to a purchase. */
export function boostDrain(state: GameState): number {
  return hasTalent(state, 'longBoost') ? 1 / LONG_BOOST : 1;
}

/** Seconds of triple speed left, as they pass on the clock. */
export function boostTimeLeft(state: GameState): number {
  return state.boostSeconds / boostDrain(state);
}

/** How long splitters stay split. */
export function splitSeconds(state: GameState): number {
  return (hasTalent(state, 'longSplit') ? LONG_SPLIT_SECONDS : SPLIT_SECONDS) + teamWork(state, 'echo');
}

/** Into how many balls a splitter splits. */
export function splitParts(state: GameState): number {
  return hasTalent(state, 'triplets') ? TRIPLETS : 2;
}
