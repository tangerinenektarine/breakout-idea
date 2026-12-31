/** A simple pretend player, used by the pacing report and the tests. */
import { ballCountAt, lateAt, lnDamageAt, lnPayoutAt, LONG_AWAY_FROM, LONG_AWAY_SECONDS, PAYOUT_JUMP_EVERY, speedAt, type ToolId, upgradeCost, UPGRADES, type UpgradeId } from '../src/game/balance.ts';
import { canReplace, collectGoal, fillGoals, metricOf, sortOf, swapGoal } from '../src/game/goals.ts';
import { watchPace } from '../src/game/guide.ts';
import { type KindId, KIND_IDS, normalBalls, setKind, useMix } from '../src/game/kinds.ts';
import { awayCap, choosePerk, type PerkId, perkOffer } from '../src/game/perks.ts';
import { canStartNewRun, startNewRun } from '../src/game/runs.ts';
import { boostFits, breakerUnlocked, buyBoost, buyBreaker, buyUpgrade, hasBreaker, isOpen, levelBall, ballLevelsUnlocked, nextBallLevelCost, nextCost } from '../src/game/shop.ts';
import { type Ball, step, syncBalls } from '../src/game/sim.ts';
import { type TreatId, useStars } from '../src/game/stars.ts';
import { furthestRoom, type GameState, newGame, roomOf } from '../src/game/state.ts';
import { openSurprise, playOn } from '../src/game/surprises.ts';
import { allowedTalents, setTalents, type TalentId } from '../src/game/talents.ts';
import { buyAtNight, buyTool, nightBuys, takeShortcut } from '../src/game/workshop.ts';
import { isSteel } from '../src/game/zones.ts';

/** Fractional income gained per token spent. */
function value(state: GameState, id: UpgradeId): number {
  const n = state.levels[id];
  const gain = {
    power: Math.exp(lnDamageAt(n + 1) - lnDamageAt(n)),
    speed: speedAt(n + 1) / speedAt(n),
    balls: (n + 2) / (n + 1),
    bounty: Math.exp(lnPayoutAt(n + 1) - lnPayoutAt(n)),
    boostHits: lateAt('boostHits', n + 1) / lateAt('boostHits', n),
    nightPay: lateAt('nightPay', n + 1) / lateAt('nightPay', n),
  }[id];
  const now = (gain - 1) / nextCost(state, id);
  if (id !== 'bounty') return now;
  // Or everything up to the next jump, as one deal.
  const jump = n - (n % PAYOUT_JUMP_EVERY) + PAYOUT_JUMP_EVERY;
  let cost = 0;
  for (let level = n; level < jump; level++) cost += upgradeCost(id, level, state.unit);
  return Math.max(now, (Math.exp(lnPayoutAt(jump) - lnPayoutAt(n)) - 1) / cost);
}

/** Smash only matters to who boosts, and Night to who leaves. */
const worth = (id: UpgradeId, o: Options): number =>
  id === 'boostHits' ? (o.boosts === true ? 1 : o.boosts ? 0.3 : 0) : id === 'nightPay' ? (o.present ? 0.5 : 0) : 1;

/** Which part of the balls is of this kind. */
const shareOf = (state: GameState, id: KindId): number => (id === 'normal' ? normalBalls(state) : state[id]) / ballCountAt(state.levels.balls);

/** The same for a ball level, spread over the levels up to the next jump, and only for the balls of that kind. */
function levelValue(state: GameState, id: KindId): number {
  return (0.057 * shareOf(state, id)) / nextBallLevelCost(state, id);
}

export interface Options {
  /** cheapest: buys whatever it can afford first, and levels a kind with few balls later. value: saves for the best deal. */
  style: 'cheapest' | 'value';
  /**
   * true: always one running, whatever it costs. A number: two boosts, once in that many seconds.
   * The player saves up for a boost before buying anything else.
   */
  boosts?: boolean | number;
  /** Called whenever the player is there, to choose the kinds of balls. */
  mix?: (state: GameState) => void;
  /** Which kinds get levels. Default: those in use now. Empty: none. */
  levels?: readonly KindId[];
  /** Never buys these. */
  skip?: readonly UpgradeId[];
  /** Saves up for a steel breaker when steel is near, and buys it. */
  breaker?: boolean;
  /** Uses stars for this as soon as it can. */
  stars?: TreatId;
  /** Opens every surprise at once. Without this there are none. */
  surprises?: boolean;
  /** Collects goals at once, does what those of a new run ask for, and swaps others that need another mix. Without this there are none. */
  goals?: boolean;
  /** Which boost to choose for this run. Default: the first of the two. */
  perks?: (offer: readonly PerkId[], state: GameState) => PerkId | null;
  /** Talents to choose as soon as there are points for them. */
  talents?: TalentId[];
  /** Other ones for the away mix. Needs autoAway. */
  awayTalents?: TalentId[];
  /** Does the away mix take over when the player leaves, as in the real game? */
  autoAway?: boolean;
  /** Does time away stop counting after a while, as in the real game? */
  cap?: boolean;
  /** Which tool of the workshop to save up for now. */
  workshop?: (state: GameState) => ToolId | null;
  /** Called whenever the player is there and could start a new run. */
  newRun?: (state: GameState) => boolean;
  /** Leaves out the thicker walls after room 300, to compare ways to play for long without new runs. */
  thinWalls?: boolean;
  /** Is the game open? Default: whenever the player is there. */
  open?: boolean;
  /** Is the player there at this moment? Default: always. */
  present?: (t: number) => boolean;
}

/** Keeps these parts of the balls heavy, collectors and splitters, once unlocked. */
export const mixOf = (heavy: number, collector: number, splitter = 0) => (state: GameState): void => {
  const balls = ballCountAt(state.levels.balls);
  setKind(state, 'heavy', Math.round(balls * heavy));
  setKind(state, 'collector', Math.min(balls - state.heavy, Math.round(balls * collector)));
  setKind(state, 'splitter', Math.min(balls - state.heavy - state.collector, Math.round(balls * splitter)));
};

/** Normal balls, but half heavy and half collectors in steel rooms. */
export const switchForSteel = (state: GameState): void =>
  (isSteel(roomOf(state)) ? mixOf(0.5, 0.5) : mixOf(0, 0))(state);

export interface Purchase {
  t: number;
  id: UpgradeId | KindId;
}

export interface Run {
  state: GameState;
  purchases: Purchase[];
  /** When each new run started. */
  newRuns: number[];
  marks: { t: number; state: GameState }[];
}

/** Seconds between the pretend player's decisions. */
const tick = 0.5;

export function play(seconds: number, marks: number[], o: Options): Run {
  const state = newGame(0);
  const balls: Ball[] = [];
  const run: Run = { state, purchases: [], newRuns: [], marks: [] };
  const pending = [...marks];
  let boostsDue = 0;
  let gone = 0;
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = tick; t <= seconds; t += tick) {
    const here = o.present?.(t) ?? true;
    if (here && gone >= LONG_AWAY_FROM) state.longAway = false;
    gone = here ? 0 : gone + tick;
    // The Night buyer comes at even times, as if every time away lasts as long as counts.
    const visits = nightBuys(state, awayCap(state));
    if (!here && visits > 0 && gone <= awayCap(state) && gone % Math.floor(awayCap(state) / (visits + 1)) === 0) buyAtNight(state);
    if (!o.cap || gone <= (state.longAway ? LONG_AWAY_SECONDS : awayCap(state))) {
      syncBalls(balls, state);
      step(state, balls, tick, o.open ?? here);
    }

    if (o.autoAway && here !== (state.mix === 'playing')) useMix(state, here ? 'playing' : 'away');
    if (here) {
      if (typeof o.boosts === 'number') {
        if (t % o.boosts === 0) boostsDue = 2;
      } else if (o.boosts && state.boostSeconds <= 0) boostsDue = 1;
      if (o.newRun && canStartNewRun(state) && o.newRun(state)) {
        startNewRun(state);
        for (let tool; (tool = o.workshop?.(state) ?? null) && buyTool(state, tool););
        takeShortcut(state);
        balls.length = 0;
        run.newRuns.push(t);
        syncBalls(balls, state);
      }
      if (o.thinWalls) state.thinWalls = true;
      if (o.talents) setTalents(state, o.talents);
      if (o.awayTalents) state.otherTalents = allowedTalents(state, o.awayTalents);
      const runGoal = o.goals ? state.goals.open.find((g) => g.run) : undefined;
      if (runGoal && metricOf(runGoal) === 'twoKinds') mixOf(0.5, 0.5)(state);
      else o.mix?.(state);
      if (runGoal && metricOf(runGoal) === 'roomsBoost' && state.boostSeconds <= 0) boostsDue = Math.max(1, boostsDue);
      if (o.surprises) {
        playOn(state, tick, random);
        openSurprise(state);
      }
      if (o.goals) {
        fillGoals(state);
        state.goals.open.forEach((_, i) => collectGoal(state, i));
        for (let offer; (offer = perkOffer(state));) {
          const pick = o.perks ? o.perks(offer, state) : offer[0]!;
          if (!pick || !choosePerk(state, pick)) break;
        }
        const other = state.goals.open.findIndex((g) => canReplace(g) && sortOf(g) === 'try');
        if (other >= 0) swapGoal(state, other);
      }
      // New goals give double, so once those from the last star are done.
      if (o.stars && (o.stars !== 'newGoals' || !state.goals.open.some((g) => g.double))) useStars(state, o.stars);
      while (boostsDue > 0 && buyBoost(state)) boostsDue -= 1;
      let saving = boostsDue > 0 && normalBalls(state) > 0 && boostFits(state);
      if (o.breaker && breakerUnlocked(state) && !hasBreaker(state) && isSteel(roomOf(state) + 2) && !buyBreaker(state)) saving = true;
      const kinds = !ballLevelsUnlocked(state) ? []
        : o.levels ?? KIND_IDS.filter((id) => shareOf(state, id) > 0);
      while (!saving) {
        const offers = [
          ...UPGRADES.filter((u) => isOpen(state, u.id) && !o.skip?.includes(u.id)).map(({ id }) => ({ id, cost: nextCost(state, id), share: 1, value: value(state, id) * worth(id, o), buy: () => buyUpgrade(state, id) })),
          ...kinds.map((id) => ({ id, cost: nextBallLevelCost(state, id), share: shareOf(state, id), value: levelValue(state, id), buy: () => levelBall(state, id) })),
        ];
        const pick = offers.sort((a, b) => (o.style === 'cheapest' ? a.cost / a.share - b.cost / b.share : b.value - a.value))[0]!;
        if (!pick.buy()) break;
        run.purchases.push({ t, id: pick.id });
      }
    }
    if (here && t % 5 === 0) watchPace(state);
    while (pending.length && t >= pending[0]!) run.marks.push({ t: pending.shift()!, state: structuredClone(state) });
  }
  return run;
}

/** The furthest room on average over the later half of the marks. One moment says little: it can be just before or after a new run. */
export function meanFurthest(run: Run): number {
  const later = run.marks.slice(Math.floor(run.marks.length / 2));
  return Math.exp(later.reduce((sum, m) => sum + Math.log(furthestRoom(m.state) + 1), 0) / later.length);
}

export function describe(state: GameState): string {
  const l = state.levels;
  return `room ${String(roomOf(state) + 1).padStart(4)}  walls ${String(state.wallsBroken).padStart(5)}  power ${String(l.power).padStart(3)}  balls ${String(l.balls + 1).padStart(2)}  speed ${String(l.speed).padStart(2)}  payout ${String(l.bounty).padStart(2)}  ball levels ${KIND_IDS.map((id) => state.ballLevels[id]).join('/')}`;
}
