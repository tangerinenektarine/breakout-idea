/**
 * The rules. No drawing, no clock, no storage.
 *
 * step() moves real balls and is used while the game is on screen.
 * fastForward() works out the same thing from hit rates and is used for time away.
 */
import {
  ballCountAt,
  BOOST_MULTIPLIER,
  BREAKTHROUGH,
  COLLECTOR,
  COLLECTOR_CURVE,
  COLLECTOR_LEVEL_CURVE,
  damageAt,
  lnBallLevelHealth,
  lnDamageAt,
  lnWallHealth,
  wallUnit,
  EARLY_SPLIT_EVERY,
  FINDERS_FEE,
  FIRST_STRIKE,
  firstCollector,
  firstHeavy,
  lateAt,
  JACKPOT,
  JACKPOT_EVERY,
  milestoneBonus,
  LONG_AWAY_FROM, LONG_AWAY_SECONDS, 
  OPEN_BONUS,
  POWER_HIT,
  POWER_HIT_EVERY,
  QUICK_HANDS,
  RARE_FIND,
  recentBoostsAfter,
  ROOM_H,
  ROOM_W,
  roomBonus,
  SHOCKWAVE,
  speedAt,
  STEEL_DRILL,
  SPLITTER,
  STRONG_PAIR,
  wallReward,
  paidByWear,
} from './balance.ts';
import { noteMix, tallyRoom, tallyWall } from './goals.ts';
import { goldenPay, goldenTimes, goldenWalls, isGolden } from './golden.ts';
import { carriedPower, isHeavy, isUnlocked, type Kind, KIND_LIST, kindOfBall, NORMAL, normalBalls, lnStrengthOf, perkForce, SPLIT_KIND, strengthOf, useMix } from './kinds.ts';
import { amount, clamp } from './numbers.ts';
import { awayCap, perkEffect } from './perks.ts';
import { furthestRoom, type GameState, isWaiting, roomOf, type Side, SIDES } from './state.ts';
import { boostDrain, boostTimeLeft, companySpeed, hasTalent, splitParts, splitSeconds, teamWork } from './talents.ts';
import { earnBonus, grantTokens, keepInRange } from './tokens.ts';
import { healthOf, isTough, isVault, openVault, type Prize, vaultPrize, watchVault } from './vault.ts';
import { buyAtNight, giftTeam, nightBuys, workshopForce } from './workshop.ts';
import { isMilestone, steelCleared } from './zones.ts';

export interface Ball {
  x: number;
  y: number;
  /** Direction of travel; (dx, dy) has length 1. */
  dx: number;
  dy: number;
  /** Hits so far, for Power hit and Jackpot. */
  hits: number;
  /** Seconds that this splitter stays split because of Early split. */
  splitFor: number;
  /** The balls that split off this one. They come after all own balls in the list. */
  others: Ball[];
  /** 0 for a ball you own, 1 or 2 for one that split off. */
  part: number;
}

export type GameEvent =
  /** `side` is the wall that took the damage, `bounced` the wall the ball touched. */
  | { type: 'hit'; side: Side; bounced: Side; at: number; /** Part of the wall's full health lost. */ share: number; /** Tokens a collector got for the hit, else 0. */ paid: number; /** The kind of ball. */ kind: Kind; /** Was it a Power hit or a Jackpot? */ special: boolean; /** Tokens for the damage. */ worn: number }
  | { type: 'break'; side: Side; at: number; layer: number; /** Tokens for breaking it, without those for the damage. */ reward: number; paid: number; worn: number; /** Part of the next wall that is already gone. */ start: number; golden: boolean }
  | { type: 'room'; side: Side; at: number; room: number; bonus: number; /** Extra pay if the cleared room was a milestone, else 0. */ milestone: number; /** Stars for clearing steel for the first time. */ stars: number; /** For clearing the vault. */ prize: Prize | null };

/** Diagonal, with a small fixed tilt per ball so they do not share one track. */
export function ballAngle(index: number): number {
  const spread = (index * 0.618034) % 1;
  return ((40 + 10 * spread) * Math.PI) / 180;
}

export function makeBall(index: number): Ball {
  const a = ballAngle(index);
  const quadrant = index % 4;
  return {
    x: ROOM_W / 2,
    y: ROOM_H / 2,
    dx: Math.cos(a) * (quadrant === 0 || quadrant === 3 ? 1 : -1),
    dy: Math.sin(a) * (quadrant < 2 ? -1 : 1),
    // Spread out, so that the special hits do not all come at once.
    hits: (index * 7) % JACKPOT_EVERY,
    splitFor: 0,
    others: [],
    part: 0,
  };
}

/**
 * A ball that splits off turns left, right or back, at a slope of its own, so that no two parts
 * move in line. It looks random, but the same `seed` always gives the same direction.
 */
function splitOff(ball: Ball, part: number, seed: number): Ball {
  // The first two that split off never turn the same way.
  const turn = (Math.floor(((seed * 0.754878) % 1) * 3) + part) % 3;
  const angle = ((35 + 20 * (((seed + part) * 0.618034) % 1)) * Math.PI) / 180;
  return {
    ...ball,
    dx: Math.cos(angle) * Math.sign(ball.dx) * (turn === 0 ? 1 : -1),
    dy: Math.sin(angle) * Math.sign(ball.dy) * (turn === 1 ? 1 : -1),
    splitFor: 0,
    others: [],
    part,
  };
}

export const isSplit = (ball: Ball): boolean => ball.part > 0 || ball.others.length > 0;

/** Bring the list in line with the balls you own, followed by what split off them. */
export function syncBalls(balls: Ball[], state: GameState): void {
  const want = ballCountAt(state.levels.balls);
  const own = balls.findIndex((b) => b.part > 0);
  if (own >= 0) balls.length = own;
  while (balls.length < want) balls.push(makeBall(balls.length));
  balls.length = want;
  const early = hasTalent(state, 'earlySplit');
  for (let i = 0; i < want; i++) {
    const ball = balls[i]!;
    const splitter = i >= state.heavy && i < state.heavy + state.splitter;
    if (!splitter || !early) ball.splitFor = 0;
    const others = splitter && (state.split > 0 || ball.splitFor > 0) ? splitParts(state) - 1 : 0;
    while (ball.others.length < others) ball.others.push(splitOff(ball, ball.others.length + 1, i + want + state.wallsBroken + ball.hits));
    ball.others.length = others;
    if (others > 0) balls.push(...ball.others);
  }
}

/** Spread the balls out, for picking up a game that was already running. */
export function scatterBalls(balls: Ball[], random: () => number): void {
  for (const ball of balls) {
    ball.x = random() * ROOM_W;
    ball.y = random() * ROOM_H;
  }
}

/** Length of a wall along the room. */
export const sideLength = (side: Side): number => (side % 2 === 0 ? ROOM_W : ROOM_H);

/** Which wall a hit on `side` damages: itself, or the one furthest behind if it is waiting. */
export function damagedSide(state: GameState, side: Side): Side {
  if (!isWaiting(state, side)) return side;
  return SIDES.filter((s) => !isWaiting(state, s))
    .reduce((a, b) => (state.walls[b].hp > state.walls[a].hp ? b : a));
}

/** Damage of an ordinary ball with the level of this kind, in the unit of this layer. */
const power = (state: GameState, kind: Kind, layer: number): number =>
  amount(() => damageAt(state.levels.power) * strengthOf(state, kind), () => lnDamageAt(state.levels.power) + lnStrengthOf(state, kind), wallUnit(layer));

/** How many times as hard this kind hits with its helpers. */
const teamForce = (state: GameState, kind: Kind): number =>
  1 + (kind === NORMAL ? teamWork(state, 'opener') : isHeavy(kind) ? teamWork(state, 'cheer') : kind === SPLITTER ? teamWork(state, 'tailwind') : 0);

export function hitDamage(state: GameState, kind: Kind, layer: number): number {
  const steel = !isTough(state, layer) ? 1
    : isHeavy(kind) && hasTalent(state, 'steelDrill') ? STEEL_DRILL
    : layer >= state.breaker ? kind.steel : 1;
  const first = isHeavy(kind) && state.runs === 0 ? firstHeavy(layer) : 1;
  const perks = perkForce(state, kind) * perkEffect(state, 'force') * (isTough(state, layer) ? perkEffect(state, 'steel') : 1);
  return Math.max(1, Math.round(power(state, kind, layer) * carriedPower(state, layer) * kind.damage * steel * first * perks * teamForce(state, kind) * workshopForce(state, layer)));
}

/** First strike counts while more than this part of a wall is left. */
const FRESH = 0.5;
const strikesFirst = (state: GameState, kind: Kind): boolean => isHeavy(kind) && hasTalent(state, 'firstStrike');

/** Is this hit of a ball, counted from 1, a Power hit? */
const isPowerHit = (state: GameState, kind: Kind, hit: number): boolean =>
  kind === NORMAL && hit % POWER_HIT_EVERY === 0 && hasTalent(state, 'powerHit');

/** How many times as hard a splitter hits while it is split. */
const splitForce = (state: GameState): number => (hasTalent(state, 'strongPair') ? STRONG_PAIR : 1);

/** The part a new wall has already lost when a ball of this kind broke the one before. */
const headStart = (state: GameState, kind: Kind): number =>
  (kind === NORMAL && hasTalent(state, 'breakthrough') ? BREAKTHROUGH : 0);

const isJackpot = (state: GameState, kind: Kind, hit: number): boolean =>
  kind === COLLECTOR && hit % JACKPOT_EVERY === 0 && hasTalent(state, 'jackpot');

/** How many times as much a wall pays when a ball of this kind breaks it. */
const breakPay = (state: GameState, kind: Kind): number =>
  (kind === COLLECTOR && hasTalent(state, 'findersFee') ? FINDERS_FEE : 1);

/** What a wall pays for wearing down from one health to another. */
function wearPay(state: GameState, side: Side, layer: number, before: number, after: number, extra: number): number {
  const total = Math.round(wallReward(layer, state.levels.bounty, state.unit) * goldenPay(state, side, layer) * extra);
  const health = healthOf(state, layer);
  return paidByWear(total, after / health) - paidByWear(total, before / health);
}

/** What is left to pay when it breaks. */
function restPay(state: GameState, side: Side, kind: Kind, layer: number, extra: number): number {
  const total = wallReward(layer, state.levels.bounty, state.unit) * goldenPay(state, side, layer) * extra;
  return Math.round(total * breakPay(state, kind)) - paidByWear(Math.round(total), 0);
}

const freshWall = (state: GameState, layer: number, lost: number): number => Math.max(1, Math.ceil(healthOf(state, layer) * (1 - lost)));

/** What one hit pays by itself, on top of what the wall pays. */
export function hitPay(state: GameState, kind: Kind, layer: number): number {
  if (kind.pay === 0) return 0;
  const lnLevels = lnBallLevelHealth(layer);
  const ahead = Math.exp(lnStrengthOf(state, kind) - lnLevels);
  const part = Math.min(1, carriedPower(state, layer) * workshopForce(state, layer) * Math.exp(lnDamageAt(state.levels.power) + lnLevels - lnWallHealth(layer)));
  const rare = hasTalent(state, 'rareFind') ? 1 + RARE_FIND * (1 - state.collector / ballCountAt(state.levels.balls)) : 1;
  const first = state.runs === 0 ? firstCollector(layer) : 1;
  return Math.max(1, Math.round(kind.pay * rare * first * perkEffect(state, 'collector') * (1 + teamWork(state, 'shaker')) * part ** COLLECTOR_CURVE * ahead ** COLLECTOR_LEVEL_CURVE * wallReward(layer, state.levels.bounty, state.unit)));
}

/** The extra tokens for clearing a milestone room. */
const milestonePay = (state: GameState, room: number): number => milestoneBonus(room, state.levels.bounty, state.unit) * perkEffect(state, 'milestones');

/** What walls and rooms pay, as a multiple: more with normal balls while the game is open. */
export function openPay(state: GameState, open: boolean): number {
  return open ? 1 + (OPEN_BONUS * normalBalls(state)) / ballCountAt(state.levels.balls) : nightPay(state);
}

/** How many times as much everything pays while the game is closed. */
const nightPay = (state: GameState): number => lateAt('nightPay', state.levels.nightPay);
/** The same for the hits of collectors. */
const nightHits = (state: GameState): number => nightPay(state) * (1 + teamWork(state, 'lanterns'));
/** How many times as hard Triple speed makes these balls hit, on top of the speed. */
const boostForce = (state: GameState, kind: Kind): number => (kind.boosts ? lateAt('boostHits', state.levels.boostHits) * (1 + teamWork(state, 'sparks')) : 1);

function hitWall(state: GameState, open: boolean, kind: Kind, ball: Ball, bounced: Side, where: number, events: GameEvent[]): void {
  const side = damagedSide(state, bounced);
  const at = where / sideLength(bounced);
  const { layer } = state.walls[side];
  ball.hits += 1;
  const strong = isPowerHit(state, kind, ball.hits);
  const jackpot = isJackpot(state, kind, ball.hits);
  const paid = grantTokens(state, hitPay(state, kind, layer) * (jackpot ? JACKPOT : 1) * (open ? 1 : nightHits(state)), 'hit');
  const damage = hitDamage(state, kind, layer) * (strong ? POWER_HIT : 1) * (isSplit(ball) ? splitForce(state) : 1) * (state.boostSeconds > 0 ? boostForce(state, kind) : 1);
  if (kind === SPLITTER && ball.part === 0 && ball.hits % EARLY_SPLIT_EVERY === 0 && hasTalent(state, 'earlySplit')) ball.splitFor = splitSeconds(state);
  hurtWall(state, open, kind, side, at, damage, { bounced, paid, special: strong || jackpot }, events);
  if (isHeavy(kind) && hasTalent(state, 'shockwave')) {
    const opposite = damagedSide(state, ((bounced + 2) % 4) as Side);
    const shock = Math.ceil(hitDamage(state, kind, state.walls[opposite].layer) * SHOCKWAVE);
    hurtWall(state, open, kind, opposite, at, shock, { bounced: opposite, paid: 0, special: false }, events);
  }
}

/** `where` is 0 to 1 along the wall. */
function hurtWall(
  state: GameState, open: boolean, kind: Kind, side: Side, where: number, full: number,
  hit: { bounced: Side; paid: number; special: boolean }, events: GameEvent[],
): void {
  const at = where * sideLength(side);
  const wall = state.walls[side];
  const { paid } = hit;
  const health = healthOf(state, wall.layer);
  const damage = full * (wall.hp > health * FRESH && strikesFirst(state, kind) ? FIRST_STRIKE : 1);
  const extra = openPay(state, open);
  const before = wall.hp;
  wall.hp -= damage;
  let worn = grantTokens(state, wearPay(state, side, wall.layer, before, wall.hp, extra), 'wall');
  if (wall.hp > 0) {
    events.push({ type: 'hit', side, at, share: damage / health, kind, worn, ...hit });
    return;
  }
  const roomBefore = roomOf(state);
  const starsBefore = steelCleared(furthestRoom(state));
  const layer = wall.layer;
  const reward = grantTokens(state, restPay(state, side, kind, layer, extra), 'wall');
  wall.layer += 1;
  const start = headStart(state, kind);
  wall.hp = freshWall(state, wall.layer, start);
  worn += grantTokens(state, wearPay(state, side, wall.layer, healthOf(state, wall.layer), wall.hp, extra), 'wall');
  state.wallsBroken += 1;
  tallyWall(state, kind);
  if (state.splitter > 0) state.split = splitSeconds(state);
  events.push({ type: 'break', side, at, layer, reward, paid, worn, start, golden: isGolden(state, side, layer) });
  if (roomOf(state) > roomBefore) {
    tallyRoom(state, roomBefore, state.boostSeconds > 0);
    const bonus = grantTokens(state, Math.round(roomBonus(roomBefore, state.levels.bounty, state.unit) * extra), 'room');
    const milestone = grantTokens(state, milestonePay(state, roomBefore) * (open ? 1 : nightPay(state)), 'milestone');
    events.push({ type: 'room', side, at, room: roomBefore + 1, bonus, milestone, stars: steelCleared(furthestRoom(state)) - starsBefore, prize: openVault(state, roomBefore) });
  }
}

/** World units per second. */
export function ballSpeed(state: GameState, kind: Kind, boosted: boolean): number {
  return speedAt(state.levels.speed) * kind.speed * (boosted && kind.boosts ? BOOST_MULTIPLIER : 1)
    * (kind === NORMAL ? companySpeed(state) : kind === COLLECTOR && hasTalent(state, 'quickHands') ? QUICK_HANDS : 1);
}

/** `open` is false only when this stands in for time away. Move every ball for `seconds`. The path is folded at the walls, so no speed can pass one. */
export function step(state: GameState, balls: Ball[], seconds: number, open = true): GameEvent[] {
  keepInRange(state);
  state.recentBoosts = recentBoostsAfter(state.recentBoosts, seconds);
  noteMix(state);
  const events: GameEvent[] = [];
  let left = seconds;
  while (left > 0) {
    const boosted = state.boostSeconds > 0;
    const room = roomOf(state);
    if (state.splitter > 0 || balls.length > ballCountAt(state.levels.balls)) syncBalls(balls, state);
    const { split, wallsBroken } = state;
    let dt = Math.min(left, boosted ? boostTimeLeft(state) : left, split > 0 ? split : left);
    const timed = state.splitter > 0 ? balls.filter((b) => b.splitFor > 0).map((ball) => ({ ball, before: ball.splitFor })) : [];
    for (const { before } of timed) dt = Math.min(dt, before);
    balls.forEach((ball, i) => {
      const kind = kindOfBall(state, i);
      moveBall(state, open, kind, ball, ballSpeed(state, kind, boosted) * dt, events);
    });
    if (boosted) state.boostSeconds = Math.max(0, state.boostSeconds - dt * boostDrain(state));
    for (const { ball, before } of timed) if (ball.splitFor === before) ball.splitFor = Math.max(0, before - dt);
    if (state.wallsBroken === wallsBroken) state.split = Math.max(0, split - dt);
    if (roomOf(state) === room) watchVault(state, dt);
    left -= dt;
  }
  return events;
}

function moveBall(state: GameState, open: boolean, kind: Kind, ball: Ball, distance: number, events: GameEvent[]): void {
  const MIN = kind.radius;
  const MAX_X = ROOM_W - MIN;
  const MAX_Y = ROOM_H - MIN;
  // A ball that just became heavy, and so bigger, may be too close to a wall.
  ball.x = Math.min(MAX_X, Math.max(MIN, ball.x));
  ball.y = Math.min(MAX_Y, Math.max(MIN, ball.y));
  let left = distance;
  for (;;) {
    const toX = (ball.dx > 0 ? MAX_X - ball.x : ball.x - MIN) / Math.abs(ball.dx);
    const toY = (ball.dy > 0 ? MAX_Y - ball.y : ball.y - MIN) / Math.abs(ball.dy);
    const travel = Math.min(toX, toY);
    if (travel > left) {
      ball.x += ball.dx * left;
      ball.y += ball.dy * left;
      return;
    }
    left -= travel;
    ball.x += ball.dx * travel;
    ball.y += ball.dy * travel;
    if (toX <= toY) {
      ball.x = ball.dx > 0 ? MAX_X : MIN;
      const side: Side = ball.dx > 0 ? 1 : 3;
      ball.dx = -ball.dx;
      hitWall(state, open, kind, ball, side, ball.y, events);
    } else {
      ball.y = ball.dy > 0 ? MAX_Y : MIN;
      const side: Side = ball.dy > 0 ? 2 : 0;
      ball.dy = -ball.dy;
      hitWall(state, open, kind, ball, side, ball.x, events);
    }
  }
}

/** Average hits per second on all walls together, for each kind of ball in KIND_LIST, without the extra halves of splitters. */
function hitRates(state: GameState, boosted: boolean): number[] {
  const rates = KIND_LIST.map(() => 0);
  for (let i = 0; i < ballCountAt(state.levels.balls); i++) {
    const kind = kindOfBall(state, i);
    const a = ballAngle(i);
    // A ball hits two facing walls once each per round trip.
    const perUnit = Math.cos(a) / (ROOM_W - 2 * kind.radius) + Math.sin(a) / (ROOM_H - 2 * kind.radius);
    // Harder hits of a boost count as more hits: these balls get nothing for a hit by itself.
    rates[KIND_LIST.indexOf(kind)]! += perUnit * ballSpeed(state, kind, boosted) * (boosted ? boostForce(state, kind) : 1);
  }
  return rates;
}

/** Which part of all hits is on the left and right walls. */
function sidewaysShare(state: GameState): number {
  let [across, all] = [0, 0];
  for (let i = 0; i < ballCountAt(state.levels.balls); i++) {
    const kind = kindOfBall(state, i);
    const speed = ballSpeed(state, kind, false);
    const x = (Math.cos(ballAngle(i)) / (ROOM_W - 2 * kind.radius)) * speed;
    across += x;
    all += x + (Math.sin(ballAngle(i)) / (ROOM_H - 2 * kind.radius)) * speed;
  }
  return across / all;
}

const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);

/** Average damage per second of each kind on a wall of this room: while it is fresh, and after that. */
function damageRates(state: GameState, rates: number[], fresh: boolean): number[] {
  const room = roomOf(state);
  return rates.map((rate, i) => {
    const kind = KIND_LIST[i]!;
    const strong = kind === NORMAL && hasTalent(state, 'powerHit') ? 1 + (POWER_HIT - 1) / POWER_HIT_EVERY : 1;
    const shock = isHeavy(kind) && hasTalent(state, 'shockwave') ? 1 + SHOCKWAVE : 1;
    return rate * hitDamage(state, kind, room) * strong * shock * (fresh && strikesFirst(state, kind) ? FIRST_STRIKE : 1);
  });
}

/** Which part of the walls each kind breaks: the same as its part of the damage. */
function breakShares(state: GameState, rates: number[]): number[] {
  const damage = damageRates(state, rates, false);
  return damage.map((d) => d / sum(damage));
}

/** The part of the time that a splitter is split because of Early split alone. */
function earlyPart(state: GameState, rates: number[]): number {
  if (state.splitter === 0 || !hasTalent(state, 'earlySplit')) return 0;
  return Math.min(1, (splitSeconds(state) * rates[SPLIT_KIND]!) / state.splitter / EARLY_SPLIT_EVERY);
}

/** The same with everything that splits off, counted in hits as hard as those of a whole splitter. */
function splitRates(state: GameState, boosted: boolean): number[] {
  const rates = hitRates(state, boosted);
  if (state.splitter === 0) return rates;
  const full = splitParts(state) * splitForce(state);
  const between = 1 + earlyPart(state, rates) * (full - 1);
  const at = (n: number) => rates.map((rate, i) => (i === SPLIT_KIND ? n * rate : rate));
  // Split for a while after each wall, and in between only as much as Early split does.
  const [slow, fast] = [roomTime(state, at(between)), roomTime(state, at(full))];
  const time = Math.max(fast, slow - splitSeconds(state) * (slow / fast - 1));
  return at(between + (full - between) * Math.min(1, splitSeconds(state) / time));
}

/** Estimated seconds for the current room, starting from full walls. */
export function secondsPerRoom(state: GameState, boosted = false): number {
  return roomTime(state, splitRates(state, boosted));
}

function roomTime(state: GameState, rates: number[]): number {
  const all = sum(rates);
  const health = healthOf(state, roomOf(state));
  const lost = sum(breakShares(state, rates).map((part, i) => part * headStart(state, KIND_LIST[i]!)));
  const seconds = (health * (1 - FRESH - lost)) / sum(damageRates(state, rates, true)) + (health * FRESH) / sum(damageRates(state, rates, false));
  // In whole hits. The tiny bit off is for rounding errors.
  return (4 * Math.max(1, Math.ceil(seconds * all - 1e-9))) / all;
}

/** Estimated tokens per second right now. Golden walls come on top, like milestones: they would make it jump. */
export function incomePerSecond(state: GameState, boosted = false, open = true): number {
  const room = roomOf(state);
  const { bounty } = state.levels;
  const rates = splitRates(state, boosted);
  const fee = sum(breakShares(state, rates).map((part, i) => part * breakPay(state, KIND_LIST[i]!)));
  const pay = 4 * wallReward(room, bounty, state.unit) * fee + roomBonus(room, bounty, state.unit);
  const jackpot = hasTalent(state, 'jackpot') ? 1 + (JACKPOT - 1) / JACKPOT_EVERY : 1;
  const fromHits = jackpot * sum(rates.map((rate, i) => rate * hitPay(state, KIND_LIST[i]!, room)));
  return clamp(((pay * openPay(state, open)) / secondsPerRoom(state, boosted) + fromHits * (open ? 1 : nightHits(state))) * earnBonus(state));
}

export interface Progress {
  seconds: number;
  walls: number;
  rooms: number;
  /** Milestone rooms cleared, by the number the player sees. */
  milestones: number[];
  tokens: number;
  /** Golden walls broken. */
  golden: number;
  /** Was a vault cleared, and was that fast enough for the larger prize? Its tokens are in the total. */
  vault: 'fast' | 'slow' | null;
}

/**
 * Same result as step() on average, without moving balls. Goes through the hits
 * one by one, evenly mixed between the kinds: at most a million or two.
 */
export function fastForward(state: GameState, seconds: number): Progress {
  keepInRange(state);
  state.recentBoosts = recentBoostsAfter(state.recentBoosts, seconds);
  if (seconds > 0) noteMix(state);
  const wallsBefore = state.wallsBroken;
  const roomBefore = roomOf(state);
  const boosted = Math.min(seconds, boostTimeLeft(state));
  const normalRates = hitRates(state, false);
  const boostRates = hitRates(state, true);
  const hits = normalRates.map((rate, i) => Math.round(rate * (seconds - boosted) + boostRates[i]! * boosted));
  const total = sum(hits);
  const turn = KIND_LIST.map(() => 0);
  let room = roomBefore;
  let damage = KIND_LIST.map((kind) => hitDamage(state, kind, room));
  let pay = KIND_LIST.map((kind) => hitPay(state, kind, room));
  let tokens = 0;
  const night = nightPay(state);
  const nightHit = nightHits(state);
  const next = [0, 0];
  const toSides = sidewaysShare(state);
  let sideways = 0;
  const count = KIND_LIST.map(() => 0);
  const first = KIND_LIST.map((kind) => (strikesFirst(state, kind) ? FIRST_STRIKE : 1));
  const shock = KIND_LIST.map((kind) => isHeavy(kind) && hasTalent(state, 'shockwave'));

  let golden = 0;
  // When the room began that the balls are in.
  let [time, began] = [0, 0];
  let vault: Progress['vault'] = null;
  const perHit = seconds / total;
  const hurt = (side: Side, k: number, full: number): void => {
    const wall = state.walls[side];
    const kind = KIND_LIST[k]!;
    const before = wall.hp;
    wall.hp -= first[k]! > 1 && wall.hp > healthOf(state, wall.layer) * FRESH ? full * first[k]! : full;
    tokens += grantTokens(state, wearPay(state, side, wall.layer, before, wall.hp, night), 'wall');
    if (wall.hp > 0) return;
    tokens += grantTokens(state, restPay(state, side, kind, wall.layer, night), 'wall');
    if (isGolden(state, side, wall.layer)) golden += 1;
    wall.layer += 1;
    wall.hp = freshWall(state, wall.layer, headStart(state, kind));
    tokens += grantTokens(state, wearPay(state, side, wall.layer, healthOf(state, wall.layer), wall.hp, night), 'wall');
    state.wallsBroken += 1;
    tallyWall(state, kind);
    if (state.splitter > 0) state.split = splitSeconds(state);
    if (roomOf(state) > room) {
      tallyRoom(state, room, boosted > seconds / 2);
      if (isVault(state, room)) {
        state.vault!.left = Math.max(0, state.vault!.left - (time - began));
        const prize = openVault(state, room)!;
        tokens += prize.tokens;
        vault = prize.fast ? 'fast' : 'slow';
      }
      began = time;
      room = roomOf(state);
      tokens *= keepInRange(state);
      damage = KIND_LIST.map((each) => hitDamage(state, each, room));
      pay = KIND_LIST.map((each) => hitPay(state, each, room));
    }
  };

  const hit = (k: number, force = 1): void => {
    // The left and right walls are hit more often, as on screen, so the walls do not break all at once.
    // Those that are done for this room pass their hits on.
    sideways += toSides;
    const leftRight = sideways >= 1;
    if (leftRight) sideways -= 1;
    const turnOf = leftRight ? 1 : 0;
    const side = damagedSide(state, (turnOf + (next[turnOf]! ^= 2)) as Side);
    const kind = KIND_LIST[k]!;
    count[k]!++;
    if (pay[k]! > 0) tokens += grantTokens(state, pay[k]! * nightHit * (isJackpot(state, kind, count[k]!) ? JACKPOT : 1), 'hit');
    hurt(side, k, damage[k]! * (isPowerHit(state, kind, count[k]!) ? POWER_HIT : 1) * force);
    if (shock[k]) hurt(damagedSide(state, ((side + 2) % 4) as Side), k, Math.ceil(damage[k]! * SHOCKWAVE));
  };

  // While splitters are split, what split off them hits as well.
  const parts = splitParts(state) - 1;
  const strong = splitForce(state);
  const early = earlyPart(state, normalRates);
  let halves = 0;
  for (let n = 0; n < total; n++) {
    let k = 0;
    for (let i = 0; i < turn.length; i++) {
      turn[i]! += hits[i]!;
      if (turn[i]! > turn[k]!) k = i;
    }
    turn[k]! -= total;
    time += perHit;

    if (state.splitter === 0) {
      hit(k);
      continue;
    }
    // The part of the splitters that is split right now.
    const now = state.split > 0 ? 1 : early;
    hit(k, k === SPLIT_KIND ? 1 + now * (strong - 1) : 1);
    if (now === 0) continue;
    halves += normalRates[SPLIT_KIND]! * perHit * parts * now;
    state.split = Math.max(0, state.split - perHit);
    for (; halves >= 1; halves--) hit(SPLIT_KIND, strong);
  }
  watchVault(state, seconds - began);
  const roomAfter = roomOf(state);
  const milestones: number[] = [];
  for (let r = roomBefore; r < roomAfter; r++) {
    tokens += grantTokens(state, Math.round(roomBonus(r, state.levels.bounty, state.unit) * night), 'room');
    if (isMilestone(r)) {
      tokens += grantTokens(state, milestonePay(state, r) * night, 'milestone');
      milestones.push(r + 1);
    }
  }
  state.boostSeconds = Math.max(0, state.boostSeconds - boosted * boostDrain(state));
  return {
    seconds,
    walls: state.wallsBroken - wallsBefore,
    rooms: roomAfter - roomBefore,
    milestones,
    tokens: clamp(tokens),
    golden,
    vault,
  };
}

/** Shorter times away are counted without telling. */
export const AWAY_NOTICED = 60;

/**
 * About what a time away brings, room by room and much faster than counting it out: walls get tougher
 * on the way, so what you earn in this room says little about a whole night.
 */
export function lookAhead(state: GameState, seconds: number): { tokens: number; rooms: number } {
  const start = roomOf(state);
  const visits = nightBuys(state, seconds);
  // Buying changes levels and goals, and this is only a look.
  const there = visits > 0 ? structuredClone(state) : { ...state };
  const nextVisit = (n: number): number => (n < visits ? (seconds * (n + 1)) / (visits + 1) : Infinity);
  let [tokens, rooms, passed, cleared, bought, spent] = [0, 0, 0, 0, 0, 0];
  for (let layer = start; passed < seconds && layer < start + MOST_AHEAD;) {
    there.walls = SIDES.map(() => ({ layer, hp: healthOf(there, layer) })) as GameState['walls'];
    const time = secondsPerRoom(there);
    // Until the room is cleared, the time is over, or the Night buyer comes.
    const rest = time * (1 - cleared);
    const now = Math.min(rest, seconds - passed, nextVisit(bought) - passed);
    const part = now / time;
    tokens += incomePerSecond(there, false, false) * now;
    if (now === rest && isMilestone(layer)) tokens += milestonePay(there, layer) * nightPay(there) * earnBonus(there);
    tokens += goldenWalls(there, layer) * part * (goldenTimes(there) - 1) * wallReward(layer, there.levels.bounty, there.unit) * nightPay(there) * earnBonus(there);
    rooms += part;
    passed += now;
    cleared += part;
    if (now === rest) {
      if (isVault(there, layer)) {
        tokens += vaultPrize({ ...there, vault: null }, time <= there.vault!.left);
        there.vault = null;
      }
      layer += 1;
      cleared = 0;
    }
    if (passed >= nextVisit(bought)) {
      const before = state.tokens + tokens - spent;
      there.tokens = before;
      buyAtNight(there);
      spent += before - there.tokens;
      bought += 1;
    }
  }
  return { tokens: clamp(tokens), rooms: Math.floor(rooms) };
}
const MOST_AHEAD = 3000;

export interface AwayReport extends Progress {
  /** How long it really was, in seconds, also what did not count. */
  away: number;
  capped: boolean;
  /** Did it count for longer than usual, bought with stars? */
  longer: boolean;
  /** Did the away mix take over? */
  awayMix: boolean;
  /** Which part of its balls was heavy, and the rooms and seconds that they brought gifts for. */
  heavy: number;
  heavyRooms: number;
  heavySeconds: number;
  /** The part more of them with Treasure hunt and the workshop. */
  heavyTeam: number;
  /** How many upgrades the Night buyer bought. */
  nightBought: number;
  /** Was a steel breaker used up? */
  breakerUsed: boolean;
  /** Stars earned. */
  stars: number;
}

/**
 * Count the time between the last counted moment and now. Never negative, never above the cap.
 * The balls on screen first finish a running boost. Then the away mix takes over by itself.
 */
export function catchUp(state: GameState, now: number): AwayReport {
  const away = Math.max(0, (now - state.countedTo) / 1000);
  const usual = awayCap(state);
  const longer = state.longAway && away >= LONG_AWAY_FROM && away > usual;
  if (longer) state.longAway = false;
  const cap = longer ? LONG_AWAY_SECONDS : usual;
  const seconds = Math.min(away, cap);
  state.countedTo = now;
  const boosted = Math.min(seconds, boostTimeLeft(state));
  const starsBefore = steelCleared(furthestRoom(state));
  const hadBreaker = state.breaker > roomOf(state);
  const first = fastForward(state, boosted);
  const { mix, heavy, collector, splitter, talents, otherTalents } = state;
  const awayMix = isUnlocked(state, 'heavy') && seconds > boosted;
  if (awayMix) useMix(state, 'away');
  if (awayMix && seconds >= AWAY_NOTICED) state.awayMet = true;
  const share = awayMix ? state.heavy / ballCountAt(state.levels.balls) : 0;
  const unitBefore = state.unit;
  const heavyTeam = awayMix ? giftTeam(state) : 0;
  const visits = nightBuys(state, seconds - boosted);
  const part = (seconds - boosted) / (visits + 1);
  const rest = fastForward(state, part);
  let nightBought = 0;
  for (let n = 0; n < visits; n++) {
    nightBought += buyAtNight(state);
    const unit = state.unit;
    const more = fastForward(state, part);
    rest.tokens = rest.tokens * 10 ** (unit - state.unit) + more.tokens;
    rest.milestones.push(...more.milestones);
    rest.vault ??= more.vault;
    for (const key of ['seconds', 'walls', 'rooms', 'golden'] as const) rest[key] += more[key];
  }
  Object.assign(state, { mix, heavy, collector, splitter, talents, otherTalents });
  return {
    seconds,
    walls: first.walls + rest.walls,
    rooms: first.rooms + rest.rooms,
    milestones: [...first.milestones, ...rest.milestones],
    tokens: clamp(first.tokens * 10 ** (unitBefore - state.unit) + rest.tokens),
    golden: first.golden + rest.golden,
    vault: first.vault ?? rest.vault,
    away,
    capped: away > cap,
    longer,
    awayMix,
    heavy: share,
    heavyRooms: rest.rooms,
    heavySeconds: rest.seconds,
    heavyTeam,
    nightBought,
    breakerUsed: hadBreaker && state.breaker <= roomOf(state),
    stars: steelCleared(furthestRoom(state)) - starsBefore,
  };
}
