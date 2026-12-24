/**
 * Talents: small lasting choices that change how a kind of ball behaves. Points come from
 * milestone rooms cleared for the first time ever, so they are counted from the furthest room and
 * never stored. The tuning is in balance.ts.
 */
import { normalBalls } from './kinds.ts';
import { COMPANY_SPEED, LONG_BOOST, TALENT_COSTS } from './balance.ts';
import { furthestRoom, type GameState } from './state.ts';
import { zoneOf } from './zones.ts';

export type TalentId = 'powerHit' | 'breakthrough' | 'longBoost' | 'company';

export interface Talent {
  id: TalentId;
  /** Steps open from 1 up. Talents on the same step exclude each other. */
  step: 1 | 2 | 3;
  name: string;
}

/** The branch for normal balls. */
export const TALENTS: readonly Talent[] = [
  { id: 'powerHit', step: 1, name: 'Power hit' },
  { id: 'breakthrough', step: 2, name: 'Breakthrough' },
  { id: 'longBoost', step: 3, name: 'Long boost' },
  { id: 'company', step: 3, name: 'Good company' },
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

const chosenAt = (state: GameState, step: number) => TALENTS.find((t) => t.step === step && hasTalent(state, t.id));

/** Can this talent be chosen now, if need be in place of the other one on its step? */
export function canChoose(state: GameState, talent: Talent): boolean {
  if (hasTalent(state, talent.id) || (talent.step > 1 && !chosenAt(state, talent.step - 1))) return false;
  const other = chosenAt(state, talent.step);
  return pointsLeft(state) + (other ? talentCost(other) : 0) >= talentCost(talent);
}

/** Is there a talent to choose without giving up another? */
export function talentWaiting(state: GameState): boolean {
  return TALENTS.some((t) => !chosenAt(state, t.step) && canChoose(state, t));
}

/** Choose a talent, or take a chosen one back, together with the steps after it. Always free. */
export function toggleTalent(state: GameState, id: TalentId): boolean {
  const talent = TALENTS.find((t) => t.id === id)!;
  const chosen = hasTalent(state, id);
  if (!chosen && !canChoose(state, talent)) return false;
  state.talents = TALENTS.filter((t) => (chosen ? t.step < talent.step : t.step !== talent.step) && hasTalent(state, t.id)).map((t) => t.id);
  if (!chosen) state.talents.push(id);
  return true;
}

/** Choose these again one by one, so that only what is allowed now is left. */
export function setTalents(state: GameState, ids: unknown): void {
  state.talents = [];
  if (!Array.isArray(ids)) return;
  for (const t of TALENTS) if (ids.includes(t.id) && !chosenAt(state, t.step)) toggleTalent(state, t.id);
}

/** How fast normal balls are because of each other. */
export function companySpeed(state: GameState): number {
  return hasTalent(state, 'company') ? 1 + COMPANY_SPEED * Math.max(0, normalBalls(state) - 1) : 1;
}

/** Triple speed is used up this fast. Long boost slows that down, instead of adding time to a purchase. */
export function boostDrain(state: GameState): number {
  return hasTalent(state, 'longBoost') ? 1 / LONG_BOOST : 1;
}

/** Seconds of triple speed left, as they pass on the clock. */
export function boostTimeLeft(state: GameState): number {
  return state.boostSeconds / boostDrain(state);
}
