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
  damageAt,
  FINDERS_FEE,
  FIRST_STRIKE,
  JACKPOT,
  JACKPOT_EVERY,
  milestoneBonus,
  OFFLINE_CAP_SECONDS,
  OPEN_BONUS,
  POWER_HIT,
  POWER_HIT_EVERY,
  QUICK_HANDS,
  RARE_FIND,
  ROOM_H,
  ROOM_W,
  roomBonus,
  SHOCKWAVE,
  SPLIT_SECONDS,
  speedAt,
  STEEL_DRILL,
  wallHealth,
  wallReward,
  paidByWear,
} from './balance.ts';
import { extraBalls, isHeavy, isUnlocked, type Kind, KIND_LIST, kindOfBall, NORMAL, normalBalls, SPLIT_KIND, useMix } from './kinds.ts';
import { clamp } from './numbers.ts';
import { furthestRoom, type GameState, isWaiting, roomOf, type Side, SIDES, type Wall } from './state.ts';
import { boostDrain, boostTimeLeft, companySpeed, hasTalent } from './talents.ts';
import { grantTokens } from './tokens.ts';
import { isMilestone, isSteel, steelCleared } from './zones.ts';

export interface Ball {
  x: number;
  y: number;
  /** Direction of travel; (dx, dy) has length 1. */
  dx: number;
  dy: number;
  /** Hits so far, for Power hit and Jackpot. */
  hits: number;
}

export type GameEvent =
  /** `side` is the wall that took the damage, `bounced` the wall the ball touched. */
  | { type: 'hit'; side: Side; bounced: Side; at: number; /** Part of the wall's full health lost. */ share: number; /** Tokens a collector got for the hit, else 0. */ paid: number; /** The kind of ball. */ kind: Kind; /** Was it a Power hit or a Jackpot? */ special: boolean; /** Tokens for the damage. */ worn: number }
  | { type: 'break'; side: Side; at: number; layer: number; /** Tokens for breaking it, without those for the damage. */ reward: number; paid: number; worn: number; /** Part of the next wall that is already gone. */ start: number }
  | { type: 'room'; side: Side; at: number; room: number; bonus: number; /** Extra pay if the cleared room was a milestone, else 0. */ milestone: number; /** Stars for clearing steel for the first time. */ stars: number };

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
  };
}

/**
 * The other half of a splitter turns left, right or back, at a slope of its own, so that the two
 * do not move in line. It looks random, but the same `seed` always gives the same direction.
 */
function otherHalf(half: Ball, seed: number): Ball {
  const turn = Math.floor(((seed * 0.754878) % 1) * 3);
  const angle = ((35 + 20 * ((seed * 0.618034) % 1)) * Math.PI) / 180;
  return {
    ...half,
    dx: Math.cos(angle) * Math.sign(half.dx) * (turn === 0 ? 1 : -1),
    dy: Math.sin(angle) * Math.sign(half.dy) * (turn === 1 ? 1 : -1),
  };
}

export function syncBalls(balls: Ball[], state: GameState): void {
  const want = ballCountAt(state.levels.balls);
  while (balls.length < want) balls.push(makeBall(balls.length));
  const extra = extraBalls(state);
  while (balls.length < want + extra) {
    balls.push(otherHalf(balls[state.heavy + balls.length - want]!, balls.length + state.wallsBroken));
  }
  balls.length = want + extra;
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

export function hitDamage(state: GameState, kind: Kind, layer: number): number {
  const steel = !isSteel(layer) ? 1
    : isHeavy(kind) && hasTalent(state, 'steelDrill') ? STEEL_DRILL
    : layer >= state.breaker ? kind.steel : 1;
  return Math.max(1, Math.round(damageAt(state.levels.power) * kind.damage * steel));
}

/** First strike counts while more than this part of a wall is left. */
const FRESH = 0.5;
const strikesFirst = (state: GameState, kind: Kind): boolean => isHeavy(kind) && hasTalent(state, 'firstStrike');

/** Is this hit of a ball, counted from 1, a Power hit? */
const isPowerHit = (state: GameState, kind: Kind, hit: number): boolean =>
  kind === NORMAL && hit % POWER_HIT_EVERY === 0 && hasTalent(state, 'powerHit');

/** The part a new wall has already lost when a ball of this kind broke the one before. */
const headStart = (state: GameState, kind: Kind): number =>
  (kind === NORMAL && hasTalent(state, 'breakthrough') ? BREAKTHROUGH : 0);

const isJackpot = (state: GameState, kind: Kind, hit: number): boolean =>
  kind === COLLECTOR && hit % JACKPOT_EVERY === 0 && hasTalent(state, 'jackpot');

/** How many times as much a wall pays when a ball of this kind breaks it. */
const breakPay = (state: GameState, kind: Kind): number =>
  (kind === COLLECTOR && hasTalent(state, 'findersFee') ? FINDERS_FEE : 1);

/** What a wall pays for wearing down from one health to another. */
function wearPay(state: GameState, layer: number, before: number, after: number, extra: number): number {
  const total = Math.round(wallReward(layer, state.levels.bounty) * extra);
  const health = wallHealth(layer);
  return paidByWear(total, after / health) - paidByWear(total, before / health);
}

/** What is left to pay when it breaks. */
function restPay(state: GameState, kind: Kind, layer: number, extra: number): number {
  const total = wallReward(layer, state.levels.bounty) * extra;
  return Math.round(total * breakPay(state, kind)) - paidByWear(Math.round(total), 0);
}

const freshWall = (layer: number, lost: number): number => Math.max(1, Math.ceil(wallHealth(layer) * (1 - lost)));

/** What one hit pays by itself, on top of what the wall pays. */
export function hitPay(state: GameState, kind: Kind, layer: number): number {
  if (kind.pay === 0) return 0;
  const part = Math.min(1, damageAt(state.levels.power) / wallHealth(layer));
  const rare = hasTalent(state, 'rareFind') ? 1 + RARE_FIND * (1 - state.collector / ballCountAt(state.levels.balls)) : 1;
  return Math.max(1, Math.round(kind.pay * rare * part ** COLLECTOR_CURVE * wallReward(layer, state.levels.bounty)));
}

/** What walls and rooms pay, as a multiple: more with normal balls while the game is open. */
export function openPay(state: GameState, open: boolean): number {
  return open ? 1 + (OPEN_BONUS * normalBalls(state)) / ballCountAt(state.levels.balls) : 1;
}

function hitWall(state: GameState, open: boolean, kind: Kind, ball: Ball, bounced: Side, where: number, events: GameEvent[]): void {
  const side = damagedSide(state, bounced);
  const at = where / sideLength(bounced);
  const { layer } = state.walls[side];
  ball.hits += 1;
  const power = isPowerHit(state, kind, ball.hits);
  const jackpot = isJackpot(state, kind, ball.hits);
  const paid = grantTokens(state, hitPay(state, kind, layer) * (jackpot ? JACKPOT : 1), 'hit');
  const damage = hitDamage(state, kind, layer) * (power ? POWER_HIT : 1);
  hurtWall(state, open, kind, side, at, damage, { bounced, paid, special: power || jackpot }, events);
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
  const health = wallHealth(wall.layer);
  const damage = full * (wall.hp > health * FRESH && strikesFirst(state, kind) ? FIRST_STRIKE : 1);
  const extra = openPay(state, open);
  const before = wall.hp;
  wall.hp -= damage;
  let worn = grantTokens(state, wearPay(state, wall.layer, before, wall.hp, extra), 'wall');
  if (wall.hp > 0) {
    events.push({ type: 'hit', side, at, share: damage / health, kind, worn, ...hit });
    return;
  }
  const roomBefore = roomOf(state);
  const starsBefore = steelCleared(furthestRoom(state));
  const layer = wall.layer;
  const reward = grantTokens(state, restPay(state, kind, layer, extra), 'wall');
  wall.layer += 1;
  const start = headStart(state, kind);
  wall.hp = freshWall(wall.layer, start);
  worn += grantTokens(state, wearPay(state, wall.layer, wallHealth(wall.layer), wall.hp, extra), 'wall');
  state.wallsBroken += 1;
  if (state.splitter > 0) state.split = SPLIT_SECONDS;
  events.push({ type: 'break', side, at, layer, reward, paid, worn, start });
  if (roomOf(state) > roomBefore) {
    const bonus = grantTokens(state, Math.round(roomBonus(roomBefore, state.levels.bounty) * extra), 'room');
    const milestone = grantTokens(state, milestoneBonus(roomBefore, state.levels.bounty), 'milestone');
    events.push({ type: 'room', side, at, room: roomBefore + 1, bonus, milestone, stars: steelCleared(furthestRoom(state)) - starsBefore });
  }
}

/** World units per second. */
export function ballSpeed(state: GameState, kind: Kind, boosted: boolean): number {
  return speedAt(state.levels.speed) * kind.speed * (boosted && kind.boosts ? BOOST_MULTIPLIER : 1)
    * (kind === NORMAL ? companySpeed(state) : kind === COLLECTOR && hasTalent(state, 'quickHands') ? QUICK_HANDS : 1);
}

/** `open` is false only when this stands in for time away. Move every ball for `seconds`. The path is folded at the walls, so no speed can pass one. */
export function step(state: GameState, balls: Ball[], seconds: number, open = true): GameEvent[] {
  const events: GameEvent[] = [];
  let left = seconds;
  while (left > 0) {
    const boosted = state.boostSeconds > 0;
    if (state.splitter > 0 || balls.length > ballCountAt(state.levels.balls)) syncBalls(balls, state);
    const { split, wallsBroken } = state;
    const dt = Math.min(left, boosted ? boostTimeLeft(state) : left, split > 0 ? split : left);
    balls.forEach((ball, i) => {
      const kind = kindOfBall(state, i);
      moveBall(state, open, kind, ball, ballSpeed(state, kind, boosted) * dt, events);
    });
    if (boosted) state.boostSeconds = Math.max(0, state.boostSeconds - dt * boostDrain(state));
    if (state.wallsBroken === wallsBroken) state.split = Math.max(0, split - dt);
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
    rates[KIND_LIST.indexOf(kind)]! += perUnit * ballSpeed(state, kind, boosted);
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
    const power = kind === NORMAL && hasTalent(state, 'powerHit') ? 1 + (POWER_HIT - 1) / POWER_HIT_EVERY : 1;
    const shock = isHeavy(kind) && hasTalent(state, 'shockwave') ? 1 + SHOCKWAVE : 1;
    return rate * hitDamage(state, kind, room) * power * shock * (fresh && strikesFirst(state, kind) ? FIRST_STRIKE : 1);
  });
}

/** Which part of the walls each kind breaks: the same as its part of the damage. */
function breakShares(state: GameState, rates: number[]): number[] {
  const damage = damageRates(state, rates, false);
  return damage.map((d) => d / sum(damage));
}

/** The same with the extra halves, for as much of the room as they are there. */
function splitRates(state: GameState, boosted: boolean): number[] {
  const rates = hitRates(state, boosted);
  if (state.splitter === 0) return rates;
  const all = rates.map((rate, i) => (i === SPLIT_KIND ? 2 * rate : rate));
  const [alone, split] = [roomTime(state, rates), roomTime(state, all)];
  const time = Math.max(split, alone - SPLIT_SECONDS * (alone / split - 1));
  return rates.map((rate, i) => (i === SPLIT_KIND ? rate * (1 + Math.min(1, SPLIT_SECONDS / time)) : rate));
}

/** Estimated seconds for the current room, starting from full walls. */
export function secondsPerRoom(state: GameState, boosted = false): number {
  return roomTime(state, splitRates(state, boosted));
}

function roomTime(state: GameState, rates: number[]): number {
  const all = sum(rates);
  const health = wallHealth(roomOf(state));
  const lost = sum(breakShares(state, rates).map((part, i) => part * headStart(state, KIND_LIST[i]!)));
  const seconds = (health * (1 - FRESH - lost)) / sum(damageRates(state, rates, true)) + (health * FRESH) / sum(damageRates(state, rates, false));
  // In whole hits. The tiny bit off is for rounding errors.
  return (4 * Math.max(1, Math.ceil(seconds * all - 1e-9))) / all;
}

/** Estimated tokens per second right now. */
export function incomePerSecond(state: GameState, boosted = false, open = true): number {
  const room = roomOf(state);
  const { bounty } = state.levels;
  const rates = splitRates(state, boosted);
  const fee = sum(breakShares(state, rates).map((part, i) => part * breakPay(state, KIND_LIST[i]!)));
  const pay = 4 * wallReward(room, bounty) * fee + roomBonus(room, bounty);
  const jackpot = hasTalent(state, 'jackpot') ? 1 + (JACKPOT - 1) / JACKPOT_EVERY : 1;
  const fromHits = jackpot * sum(rates.map((rate, i) => rate * hitPay(state, KIND_LIST[i]!, room)));
  return clamp(((pay * openPay(state, open)) / secondsPerRoom(state, boosted) + fromHits) * state.bonus);
}

export interface Progress {
  seconds: number;
  walls: number;
  rooms: number;
  /** Milestone rooms cleared, by the number the player sees. */
  milestones: number[];
  tokens: number;
}

/**
 * Same result as step() on average, without moving balls. Goes through the hits
 * one by one, evenly mixed between the kinds: at most a million or two.
 */
export function fastForward(state: GameState, seconds: number): Progress {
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
  const next = [0, 0];
  const toSides = sidewaysShare(state);
  let sideways = 0;
  const count = KIND_LIST.map(() => 0);
  const first = KIND_LIST.map((kind) => (strikesFirst(state, kind) ? FIRST_STRIKE : 1));
  const shock = KIND_LIST.map((kind) => isHeavy(kind) && hasTalent(state, 'shockwave'));

  const hurt = (wall: Wall, k: number, full: number): void => {
    const kind = KIND_LIST[k]!;
    const before = wall.hp;
    wall.hp -= first[k]! > 1 && wall.hp > wallHealth(wall.layer) * FRESH ? full * first[k]! : full;
    tokens += grantTokens(state, wearPay(state, wall.layer, before, wall.hp, 1), 'wall');
    if (wall.hp > 0) return;
    tokens += grantTokens(state, restPay(state, kind, wall.layer, 1), 'wall');
    wall.layer += 1;
    wall.hp = freshWall(wall.layer, headStart(state, kind));
    tokens += grantTokens(state, wearPay(state, wall.layer, wallHealth(wall.layer), wall.hp, 1), 'wall');
    state.wallsBroken += 1;
    if (state.splitter > 0) state.split = SPLIT_SECONDS;
    if (roomOf(state) > room) {
      room = roomOf(state);
      damage = KIND_LIST.map((each) => hitDamage(state, each, room));
      pay = KIND_LIST.map((each) => hitPay(state, each, room));
    }
  };

  const hit = (k: number): void => {
    // The left and right walls are hit more often, as on screen, so the walls do not break all at once.
    // Those that are done for this room pass their hits on.
    sideways += toSides;
    const leftRight = sideways >= 1;
    if (leftRight) sideways -= 1;
    const turnOf = leftRight ? 1 : 0;
    const side = damagedSide(state, (turnOf + (next[turnOf]! ^= 2)) as Side);
    const kind = KIND_LIST[k]!;
    count[k]!++;
    if (pay[k]! > 0) tokens += grantTokens(state, pay[k]! * (isJackpot(state, kind, count[k]!) ? JACKPOT : 1), 'hit');
    hurt(state.walls[side], k, damage[k]! * (isPowerHit(state, kind, count[k]!) ? POWER_HIT : 1));
    if (shock[k]) hurt(state.walls[damagedSide(state, ((side + 2) % 4) as Side)], k, Math.ceil(damage[k]! * SHOCKWAVE));
  };

  // While the splitters are split, their other halves hit as well.
  const perHit = seconds / total;
  let halves = 0;
  for (let n = 0; n < total; n++) {
    let k = 0;
    for (let i = 0; i < turn.length; i++) {
      turn[i]! += hits[i]!;
      if (turn[i]! > turn[k]!) k = i;
    }
    turn[k]! -= total;

    hit(k);
    if (state.split <= 0) continue;
    halves += normalRates[SPLIT_KIND]! * Math.min(perHit, state.split);
    state.split = Math.max(0, state.split - perHit);
    for (; halves >= 1; halves--) hit(SPLIT_KIND);
  }
  const roomAfter = roomOf(state);
  const milestones: number[] = [];
  for (let r = roomBefore; r < roomAfter; r++) {
    tokens += grantTokens(state, roomBonus(r, state.levels.bounty), 'room');
    if (isMilestone(r)) {
      tokens += grantTokens(state, milestoneBonus(r, state.levels.bounty), 'milestone');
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
  };
}

export interface AwayReport extends Progress {
  capped: boolean;
  /** Did the away mix take over? */
  awayMix: boolean;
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
  const seconds = Math.min(away, OFFLINE_CAP_SECONDS);
  state.countedTo = now;
  const boosted = Math.min(seconds, boostTimeLeft(state));
  const starsBefore = steelCleared(furthestRoom(state));
  const hadBreaker = state.breaker > roomOf(state);
  const first = fastForward(state, boosted);
  const { mix, heavy, collector, splitter } = state;
  const awayMix = isUnlocked(state, 'heavy') && seconds > boosted;
  if (awayMix) useMix(state, 'away');
  const rest = fastForward(state, seconds - boosted);
  Object.assign(state, { mix, heavy, collector, splitter });
  return {
    seconds,
    walls: first.walls + rest.walls,
    rooms: first.rooms + rest.rooms,
    milestones: [...first.milestones, ...rest.milestones],
    tokens: clamp(first.tokens + rest.tokens),
    capped: away > OFFLINE_CAP_SECONDS,
    awayMix,
    breakerUsed: hadBreaker && state.breaker <= roomOf(state),
    stars: steelCleared(furthestRoom(state)) - starsBefore,
  };
}
