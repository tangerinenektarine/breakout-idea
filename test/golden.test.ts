import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOLDEN, RUSH_ROOMS, STAR_COST, wallHealth, wallReward } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { goldenHere, goldenSide, isGolden, rushLeft } from '../src/game/golden.ts';
import { setKind } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { plainIncome } from '../src/game/shop.ts';
import { canUseStars, starsLeft, useStars } from '../src/game/stars.ts';
import { type Ball, catchUp, fastForward, type GameEvent, lookAhead, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, restore, roomOf, SIDES } from '../src/game/state.ts';
import { takeShortcut } from '../src/game/workshop.ts';
import { isMilestone, isSteel } from '../src/game/zones.ts';

const H = 3600;
const at = (room: number, change: Partial<GameState> = {}): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  return Object.assign(s, change);
};
const goldenLayers = (runs: number, to = 3000): number[] => Array.from({ length: to }, (_, l) => l).filter((l) => goldenSide({ runs }, l) !== null);

test('every ten rooms have one golden wall, somewhere, and other ones in the next run', () => {
  const [first, second] = [goldenLayers(0), goldenLayers(1)];
  assert.equal(first[0]! >= GOLDEN.from, true);
  assert.equal(first.length, (3000 - GOLDEN.from) / GOLDEN.every);
  for (let i = 1; i < first.length; i++) assert.ok(first[i]! - first[i - 1]! < 2 * GOLDEN.every);
  assert.ok(!first.some(isMilestone) && first.some(isSteel));
  assert.ok(first.filter((l) => second.includes(l)).length < first.length / 4);
  // On all sides, and in all places of a group, about as often.
  const share = (counts: number[]) => Math.min(...counts) / Math.max(...counts);
  assert.ok(share(SIDES.map((side) => first.filter((l) => goldenSide({ runs: 0 }, l) === side).length)) > 0.6);
  assert.ok(share(Array.from({ length: 9 }, (_, n) => first.filter((l) => l % 10 === n).length)) > 0.4);
});

/** Plays on screen until this room is cleared. */
function clear(s: GameState): GameEvent[] {
  const balls: Ball[] = [];
  syncBalls(balls, s);
  let seed = 7;
  scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const room = roomOf(s);
  const events: GameEvent[] = [];
  while (roomOf(s) === room) events.push(...step(s, balls, 0.05, false));
  return events;
}

test('it pays ten times as much, and is as tough as the others', () => {
  const layer = goldenLayers(0).find((l) => !isSteel(l))!;
  const s = at(layer + 1);
  assert.ok(goldenHere(s));
  assert.ok(s.walls.every((w) => w.hp === wallHealth(layer)));
  // Next to the same room in a run where it is not golden.
  const runs = [1, 2, 3, 4].find((r) => goldenSide({ runs: r }, layer) === null)!;
  const plain = at(layer + 1, { runs });
  assert.equal(secondsPerRoom(s), secondsPerRoom(plain));
  assert.equal(plainIncome(s), plainIncome(plain), 'gifts, goals and prices do not jump');
  const [events, others] = [clear(s), clear(plain)];
  const gold = events.filter((e) => e.type === 'break' && e.golden);
  assert.deepEqual([gold.length, others.some((e) => e.type === 'break' && e.golden), goldenHere(s)], [1, false, goldenSide(s, roomOf(s)) !== null]);
  const more = (s.tokens - plain.tokens) / wallReward(layer, s.levels.bounty);
  assert.ok(Math.abs(more - (GOLDEN.pay - 1)) < 0.2, `${more} walls more`);
});

test('time away finds the same golden walls and earns the same as on screen', () => {
  const make = () => { const s = at(230); setKind(s, 'heavy', 8); return s; };
  const [shown, away] = [make(), make()];
  const balls: Ball[] = [];
  syncBalls(balls, shown);
  let seed = 7;
  scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const ahead = lookAhead(away, 2 * H);
  let broken = 0;
  for (let i = 0; i < 4 * H; i++) broken += step(shown, balls, 0.5, false).filter((e) => e.type === 'break' && e.golden).length;
  const real = fastForward(away, 2 * H);
  assert.ok(broken >= 1 && Math.abs(real.golden - broken) <= 1, `${broken} ${real.golden}`);
  assert.ok(Math.abs(shown.tokens / away.tokens - 1) < 0.04, `${shown.tokens / away.tokens}`);
  assert.ok(Math.abs(ahead.tokens / real.tokens - 1) < 0.08, `${ahead.tokens / real.tokens}`);
  const visit = make();
  visit.mixes.away = { ...visit.mixes.playing };
  assert.equal(catchUp(visit, 2 * H * 1000).golden, real.golden);
});

test('they are explained once, also after a new run, and older saves load', () => {
  const s = at(310, { goldenSeen: true });
  startNewRun(s);
  assert.equal(s.goldenSeen, true);
  const { goldenSeen: _g, ...old } = s;
  assert.equal(restore(JSON.parse(JSON.stringify(old)), 0, 300)!.goldenSeen, false);
});

test('a golden rush makes all walls golden for some rooms, and another one adds as many', () => {
  const s = at(430); // 4 stars
  s.starsFound = 5;
  assert.ok(useStars(s, 'rush'));
  assert.equal(starsLeft(s), 9 - STAR_COST.rush);
  assert.equal(rushLeft(s), RUSH_ROOMS);
  assert.ok(goldenHere(s) && SIDES.every((side) => isGolden(s, side, 429) && isGolden(s, side, 429 + RUSH_ROOMS - 1)));
  assert.ok(!SIDES.every((side) => isGolden(s, side, 429 + RUSH_ROOMS)));
  assert.ok(useStars(s, 'rush'));
  assert.equal(rushLeft(s), 2 * RUSH_ROOMS);
  assert.equal(plainIncome(s), plainIncome(at(430)), 'prices do not jump');
  assert.equal(rushLeft(restore(JSON.parse(JSON.stringify(s)), 0, 300)!), 2 * RUSH_ROOMS);
  assert.equal(canUseStars(at(140, { starsFound: 9 }), 'rush'), false, 'not before the first golden wall');
  const { rush: _r, ...old } = s;
  assert.equal(rushLeft(restore(JSON.parse(JSON.stringify(old)), 0, 300)!), 0);
});

test('what is left of a golden rush goes along into a new run, also with a shortcut', () => {
  const s = at(430, { starsFound: 9 });
  useStars(s, 'rush');
  for (const wall of s.walls) wall.layer += 20;
  startNewRun(s);
  assert.deepEqual([roomOf(s), rushLeft(s)], [0, RUSH_ROOMS - 20]);
  s.workshop.shortcut = 1;
  assert.ok(takeShortcut(s) && roomOf(s) > 0);
  assert.equal(rushLeft(s), RUSH_ROOMS - 20);
});

test('a golden rush earns the same away as on screen, and the forecast knows it', () => {
  const make = () => { const s = at(430, { starsFound: 9 }); setKind(s, 'heavy', 8); useStars(s, 'rush'); return s; };
  const [shown, away] = [make(), make()];
  const ahead = lookAhead(away, 2 * H);
  const balls: Ball[] = [];
  syncBalls(balls, shown);
  let seed = 7;
  scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 4 * H; i++) step(shown, balls, 0.5, false);
  const real = fastForward(away, 2 * H);
  assert.ok(real.golden > 20, `${real.golden}`);
  assert.ok(Math.abs(shown.tokens / away.tokens - 1) < 0.04, `${shown.tokens / away.tokens}`);
  assert.ok(Math.abs(ahead.tokens / real.tokens - 1) < 0.08, `${ahead.tokens / real.tokens}`);
});
