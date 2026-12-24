/**
 * The rules. No drawing, no clock, no storage.
 *
 * step() moves real balls and is used while the game is on screen.
 * fastForward() works out the same thing from hit rates and is used for time away.
 */
import {
  ballCountAt,
  BOOST_MULTIPLIER,
  COLLECTOR_CURVE,
  damageAt,
  milestoneBonus,
  OFFLINE_CAP_SECONDS,
  OPEN_BONUS,
  ROOM_H,
  ROOM_W,
  roomBonus,
  speedAt,
  wallHealth,
  wallReward,
} from './balance.ts';
import { isUnlocked, type Kind, KIND_LIST, kindOfBall, normalBalls, useMix } from './kinds.ts';
import { clamp } from './numbers.ts';
import { type GameState, isWaiting, roomOf, type Side, SIDES } from './state.ts';
import { grantTokens } from './tokens.ts';
import { isMilestone, isSteel } from './zones.ts';

export interface Ball {
  x: number;
  y: number;
  /** Direction of travel; (dx, dy) has length 1. */
  dx: number;
  dy: number;
}

export type GameEvent =
  /** `side` is the wall that took the damage, `bounced` the wall the ball touched. */
  | { type: 'hit'; side: Side; bounced: Side; at: number; /** Part of the wall's full health lost. */ share: number; /** Tokens a collector got for the hit, else 0. */ paid: number }
  | { type: 'break'; side: Side; at: number; layer: number; reward: number; paid: number }
  | { type: 'room'; side: Side; at: number; room: number; bonus: number; /** Extra pay if the cleared room was a milestone, else 0. */ milestone: number };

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
  };
}

export function syncBalls(balls: Ball[], state: GameState): void {
  const want = ballCountAt(state.levels.balls);
  while (balls.length < want) balls.push(makeBall(balls.length));
  balls.length = want;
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
  return Math.max(1, Math.round(damageAt(state.levels.power) * kind.damage * (isSteel(layer) && layer >= state.breaker ? kind.steel : 1)));
}

/** What one hit pays by itself, on top of what breaking the wall pays. */
export function hitPay(state: GameState, kind: Kind, layer: number): number {
  if (kind.pay === 0) return 0;
  const part = Math.min(1, damageAt(state.levels.power) / wallHealth(layer));
  return Math.max(1, Math.round(kind.pay * part ** COLLECTOR_CURVE * wallReward(layer, state.levels.bounty)));
}

/** What walls and rooms pay, as a multiple: more with normal balls while the game is open. */
export function openPay(state: GameState, open: boolean): number {
  return open ? 1 + (OPEN_BONUS * normalBalls(state)) / ballCountAt(state.levels.balls) : 1;
}

function hitWall(state: GameState, open: boolean, kind: Kind, bounced: Side, where: number, events: GameEvent[]): void {
  const side = damagedSide(state, bounced);
  const at = (where / sideLength(bounced)) * sideLength(side);
  const wall = state.walls[side];
  const damage = hitDamage(state, kind, wall.layer);
  const paid = grantTokens(state, hitPay(state, kind, wall.layer), 'hit');
  wall.hp -= damage;
  if (wall.hp > 0) {
    events.push({ type: 'hit', side, bounced, at, share: damage / wallHealth(wall.layer), paid });
    return;
  }
  const roomBefore = roomOf(state);
  const layer = wall.layer;
  const extra = openPay(state, open);
  const reward = grantTokens(state, Math.round(wallReward(layer, state.levels.bounty) * extra), 'wall');
  wall.layer += 1;
  wall.hp = wallHealth(wall.layer);
  state.wallsBroken += 1;
  events.push({ type: 'break', side, at, layer, reward, paid });
  if (roomOf(state) > roomBefore) {
    const bonus = grantTokens(state, Math.round(roomBonus(roomBefore, state.levels.bounty) * extra), 'room');
    const milestone = grantTokens(state, milestoneBonus(roomBefore, state.levels.bounty), 'milestone');
    events.push({ type: 'room', side, at, room: roomBefore + 1, bonus, milestone });
  }
}

/** World units per second. */
export function ballSpeed(state: GameState, kind: Kind, boosted: boolean): number {
  return speedAt(state.levels.speed) * kind.speed * (boosted && kind.boosts ? BOOST_MULTIPLIER : 1);
}

/** `open` is false only when this stands in for time away. Move every ball for `seconds`. The path is folded at the walls, so no speed can pass one. */
export function step(state: GameState, balls: Ball[], seconds: number, open = true): GameEvent[] {
  const events: GameEvent[] = [];
  let left = seconds;
  while (left > 0) {
    const boosted = state.boostSeconds > 0;
    const dt = boosted ? Math.min(left, state.boostSeconds) : left;
    balls.forEach((ball, i) => {
      const kind = kindOfBall(state, i);
      moveBall(state, open, kind, ball, ballSpeed(state, kind, boosted) * dt, events);
    });
    if (boosted) state.boostSeconds = Math.max(0, state.boostSeconds - dt);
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
      hitWall(state, open, kind, side, ball.y, events);
    } else {
      ball.y = ball.dy > 0 ? MAX_Y : MIN;
      const side: Side = ball.dy > 0 ? 2 : 0;
      ball.dy = -ball.dy;
      hitWall(state, open, kind, side, ball.x, events);
    }
  }
}

/** Average hits per second on all walls together, for each kind of ball in KIND_LIST. */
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

const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);

/** Estimated seconds for the current room, starting from full walls. */
export function secondsPerRoom(state: GameState, boosted = false): number {
  const rates = hitRates(state, boosted);
  const all = sum(rates);
  const room = roomOf(state);
  const averageDamage = sum(rates.map((rate, i) => rate * hitDamage(state, KIND_LIST[i]!, room))) / all;
  return (4 * Math.max(1, Math.ceil(wallHealth(room) / averageDamage))) / all;
}

/** Estimated tokens per second right now. */
export function incomePerSecond(state: GameState, boosted = false, open = true): number {
  const room = roomOf(state);
  const { bounty } = state.levels;
  const pay = 4 * wallReward(room, bounty) + roomBonus(room, bounty);
  const fromHits = sum(hitRates(state, boosted).map((rate, i) => rate * hitPay(state, KIND_LIST[i]!, room)));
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
  const boosted = Math.min(seconds, state.boostSeconds);
  const normalRates = hitRates(state, false);
  const boostRates = hitRates(state, true);
  const hits = normalRates.map((rate, i) => Math.round(rate * (seconds - boosted) + boostRates[i]! * boosted));
  const total = sum(hits);
  const turn = KIND_LIST.map(() => 0);
  let room = roomBefore;
  let damage = KIND_LIST.map((kind) => hitDamage(state, kind, room));
  let pay = KIND_LIST.map((kind) => hitPay(state, kind, room));
  let tokens = 0;
  let next = 0;

  for (let n = 0; n < total; n++) {
    let k = 0;
    for (let i = 0; i < turn.length; i++) {
      turn[i]! += hits[i]!;
      if (turn[i]! > turn[k]!) k = i;
    }
    turn[k]! -= total;

    // The walls take turns; those that are done for this room pass theirs on.
    while (state.walls[next % 4]!.layer > room) next++;
    const wall = state.walls[next++ % 4]!;
    if (pay[k]! > 0) tokens += grantTokens(state, pay[k]!, 'hit');
    wall.hp -= damage[k]!;
    if (wall.hp > 0) continue;

    tokens += grantTokens(state, wallReward(wall.layer, state.levels.bounty), 'wall');
    wall.layer += 1;
    wall.hp = wallHealth(wall.layer);
    state.wallsBroken += 1;
    if (roomOf(state) > room) {
      room = roomOf(state);
      damage = KIND_LIST.map((kind) => hitDamage(state, kind, room));
      pay = KIND_LIST.map((kind) => hitPay(state, kind, room));
    }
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
  state.boostSeconds -= boosted;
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
}

/**
 * Count the time between the last counted moment and now. Never negative, never above the cap.
 * The balls on screen first finish a running boost. Then the away mix takes over by itself.
 */
export function catchUp(state: GameState, now: number): AwayReport {
  const away = Math.max(0, (now - state.countedTo) / 1000);
  const seconds = Math.min(away, OFFLINE_CAP_SECONDS);
  state.countedTo = now;
  const boosted = Math.min(seconds, state.boostSeconds);
  const hadBreaker = state.breaker > roomOf(state);
  const first = fastForward(state, boosted);
  const { mix, heavy, collector } = state;
  const awayMix = isUnlocked(state, 'heavy') && seconds > boosted;
  if (awayMix) useMix(state, 'away');
  const rest = fastForward(state, seconds - boosted);
  Object.assign(state, { mix, heavy, collector });
  return {
    seconds,
    walls: first.walls + rest.walls,
    rooms: first.rooms + rest.rooms,
    milestones: [...first.milestones, ...rest.milestones],
    tokens: clamp(first.tokens + rest.tokens),
    capped: away > OFFLINE_CAP_SECONDS,
    awayMix,
    breakerUsed: hadBreaker && state.breaker <= roomOf(state),
  };
}
