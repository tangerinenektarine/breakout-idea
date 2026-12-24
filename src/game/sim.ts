/**
 * The rules. No drawing, no clock, no storage.
 *
 * step() moves real balls and is used while the game is on screen.
 * fastForward() works out the same thing from hit rates and is used for time away.
 */
import {
  BALL_R,
  ballCountAt,
  BOOST_MULTIPLIER,
  damageAt,
  milestoneBonus,
  OFFLINE_CAP_SECONDS,
  ROOM_H,
  ROOM_W,
  roomBonus,
  speedAt,
  wallHealth,
  wallReward,
} from './balance.ts';
import { clamp } from './numbers.ts';
import { type GameState, roomOf, type Side, SIDES } from './state.ts';
import { grantTokens } from './tokens.ts';
import { isMilestone } from './zones.ts';

export interface Ball {
  x: number;
  y: number;
  /** Direction of travel; (dx, dy) has length 1. */
  dx: number;
  dy: number;
}

export type GameEvent =
  | { type: 'hit'; side: Side; at: number; /** Part of the wall's full health lost. */ share: number }
  | { type: 'break'; side: Side; at: number; layer: number; reward: number }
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
    ball.x = BALL_R + random() * (ROOM_W - 2 * BALL_R);
    ball.y = BALL_R + random() * (ROOM_H - 2 * BALL_R);
  }
}

function hitWall(state: GameState, side: Side, at: number, events: GameEvent[]): void {
  const wall = state.walls[side];
  wall.hp -= damageAt(state.levels.power);
  if (wall.hp > 0) {
    events.push({ type: 'hit', side, at, share: damageAt(state.levels.power) / wallHealth(wall.layer) });
    return;
  }
  const roomBefore = roomOf(state);
  const layer = wall.layer;
  const reward = grantTokens(state, wallReward(layer, state.levels.bounty), 'wall');
  wall.layer += 1;
  wall.hp = wallHealth(wall.layer);
  state.wallsBroken += 1;
  events.push({ type: 'break', side, at, layer, reward });
  if (roomOf(state) > roomBefore) {
    const bonus = grantTokens(state, roomBonus(roomBefore, state.levels.bounty), 'room');
    const milestone = grantTokens(state, milestoneBonus(roomBefore, state.levels.bounty), 'milestone');
    events.push({ type: 'room', side, at, room: roomBefore + 1, bonus, milestone });
  }
}

/** Move every ball for `seconds`. The path is folded at the walls, so no speed can pass one. */
export function step(state: GameState, balls: Ball[], seconds: number): GameEvent[] {
  const events: GameEvent[] = [];
  let left = seconds;
  while (left > 0) {
    const boosted = state.boostSeconds > 0;
    const dt = boosted ? Math.min(left, state.boostSeconds) : left;
    const distance = speedAt(state.levels.speed) * (boosted ? BOOST_MULTIPLIER : 1) * dt;
    for (const ball of balls) moveBall(state, ball, distance, events);
    if (boosted) state.boostSeconds = Math.max(0, state.boostSeconds - dt);
    left -= dt;
  }
  return events;
}

const MIN = BALL_R;
const MAX_X = ROOM_W - BALL_R;
const MAX_Y = ROOM_H - BALL_R;

function moveBall(state: GameState, ball: Ball, distance: number, events: GameEvent[]): void {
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
      hitWall(state, side, ball.y, events);
    } else {
      ball.y = ball.dy > 0 ? MAX_Y : MIN;
      const side: Side = ball.dy > 0 ? 2 : 0;
      ball.dy = -ball.dy;
      hitWall(state, side, ball.x, events);
    }
  }
}

/** Average hits per second on one side, without boost. */
export function hitsPerSecond(state: GameState, side: Side): number {
  const vertical = side === 0 || side === 2;
  let sum = 0;
  for (let i = 0; i < ballCountAt(state.levels.balls); i++) {
    const a = ballAngle(i);
    sum += vertical ? Math.sin(a) : Math.cos(a);
  }
  // A ball meets each of two facing walls once per round trip.
  const roundTrip = 2 * ((vertical ? ROOM_H : ROOM_W) - 2 * BALL_R);
  return (sum * speedAt(state.levels.speed)) / roundTrip;
}

/** Estimated tokens per second right now, without boost. */
export function incomePerSecond(state: GameState): number {
  const damage = damageAt(state.levels.power);
  let total = 0;
  for (const side of SIDES) {
    const { layer } = state.walls[side];
    const hits = Math.max(1, Math.ceil(wallHealth(layer) / damage));
    // Each room pays its bonus once per four walls.
    const pay = wallReward(layer, state.levels.bounty) + roomBonus(layer, state.levels.bounty) / 4;
    total += (pay * hitsPerSecond(state, side)) / hits;
  }
  return clamp(total);
}

export interface Progress {
  seconds: number;
  walls: number;
  rooms: number;
  /** Milestone rooms cleared, by the number the player sees. */
  milestones: number[];
  tokens: number;
}

/** Same result as step() on average, without moving balls. */
export function fastForward(state: GameState, seconds: number): Progress {
  const wallsBefore = state.wallsBroken;
  const roomBefore = roomOf(state);
  const damage = damageAt(state.levels.power);
  const boosted = Math.min(seconds, state.boostSeconds);
  const effective = seconds + boosted * (BOOST_MULTIPLIER - 1);
  let tokens = 0;

  for (const side of SIDES) {
    const wall = state.walls[side];
    let hits = Math.round(hitsPerSecond(state, side) * effective);
    while (hits > 0) {
      const needed = Math.ceil(wall.hp / damage);
      if (hits < needed) {
        wall.hp -= hits * damage;
        break;
      }
      hits -= needed;
      tokens += grantTokens(state, wallReward(wall.layer, state.levels.bounty), 'wall');
      wall.layer += 1;
      wall.hp = wallHealth(wall.layer);
      state.wallsBroken += 1;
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
}

/** Count the time between the last counted moment and now. Never negative, never above the cap. */
export function catchUp(state: GameState, now: number): AwayReport {
  const away = Math.max(0, (now - state.countedTo) / 1000);
  const seconds = Math.min(away, OFFLINE_CAP_SECONDS);
  state.countedTo = now;
  return { ...fastForward(state, seconds), capped: away > OFFLINE_CAP_SECONDS };
}
