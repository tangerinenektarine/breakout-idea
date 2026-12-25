import assert from 'node:assert/strict';
import { test } from 'node:test';
import { play, switchForSteel } from '../scripts/player.ts';
import { BOOST_MAX_SECONDS, GOAL_BONUS, GOAL_REPEAT_MINUTES, GOAL_STAR_EVERY, GOALS_ROOM } from '../src/game/balance.ts';
import { finishGoals, jumpToRoom } from '../src/game/cheats.ts';
import { collectGoal, fillGoals, GOALS, goalBonus, goalsFrom, isDone, metricOf, nextStarGoal, type OpenGoal, sortOf, swapGoal, tallyRoom } from '../src/game/goals.ts';
import { isUnlocked, SPECIALS } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { ballLevelsUnlocked, buyUpgrade, plainIncome } from '../src/game/shop.ts';
import { type Ball, fastForward, step, syncBalls } from '../src/game/sim.ts';
import { starsLeft } from '../src/game/stars.ts';
import { furthestRoom, type GameState, newGame, restore, roomOf } from '../src/game/state.ts';
import { grantTokens } from '../src/game/tokens.ts';

/** After clearing this many rooms. */
function gameAt(layer: number): GameState {
  const s = newGame(0);
  jumpToRoom(s, layer + 1);
  return s;
}
const reload = (s: object) => restore(JSON.parse(JSON.stringify(s)), 0, BOOST_MAX_SECONDS)!;
const OPEN_GOALS = 3;
const open = (id: string, goal: number, have = 0, again = false): OpenGoal => ({ id, goal, have, again });

test('goals appear after the first rooms, three at a time', () => {
  const s = newGame(0);
  fillGoals(s);
  assert.equal(s.goals.open.length, 0);
  const later = gameAt(GOALS_ROOM);
  fillGoals(later);
  assert.equal(later.goals.open.length, OPEN_GOALS);
  assert.deepEqual([...new Set(later.goals.open.map(sortOf))].sort(), ['itself', 'now']);
});

test('there are 40 different goals', () => {
  assert.equal(GOALS.length, 40);
  assert.equal(new Set(GOALS.map((g) => g.id)).size, 40);
});

test('at any point, goals can be done with what is unlocked, and one gets done by itself', () => {
  for (const layer of [2, 8, 24, 30, 60, 99, 108, 115, 130, 160, 220, 450, 2000]) {
    const s = gameAt(layer);
    fillGoals(s);
    for (let i = 0; i < 90; i++) {
      const { open: list } = s.goals;
      assert.equal(new Set(list.map(metricOf)).size, OPEN_GOALS, `room ${layer}: three different ones`);
      assert.ok(list.some((g) => sortOf(g) === 'itself'), `room ${layer}: one by itself`);
      for (const g of list) {
        assert.ok(GOALS.find((x) => x.id === g.id)!.from <= furthestRoom(s));
        const metric = metricOf(g).toLowerCase();
        for (const id of SPECIALS) if (metric.includes(id)) assert.ok(isUnlocked(s, id), `${g.id} in room ${layer}`);
        if (metric === 'level') assert.ok(ballLevelsUnlocked(s));
        assert.ok(g.goal > 0 && g.have === 0);
      }
      const slot = i % OPEN_GOALS;
      if (i % 4 === 0) assert.ok(swapGoal(s, slot));
      else {
        list[slot]!.have = list[slot]!.goal;
        assert.ok(collectGoal(s, slot));
      }
    }
    assert.ok(s.goals.again > 0, 'it never runs dry');
    assert.equal(new Set(s.goals.done).size, s.goals.done.length);
  }
});

test('a goal gives one percent for good, and every tenth a star', () => {
  const s = gameAt(200);
  const stars = starsLeft(s);
  fillGoals(s);
  assert.equal(collectGoal(s, 0), null, 'not done yet');
  for (let i = 1; i <= GOAL_STAR_EVERY; i++) {
    finishGoals(s);
    assert.equal(collectGoal(s, 0)!.star, i === GOAL_STAR_EVERY);
    assert.ok(Math.abs(goalBonus(s) - 1 - GOAL_BONUS * i) < 1e-9);
  }
  assert.equal(starsLeft(s), stars + 1);
  s.tokens = 0;
  assert.equal(grantTokens(s, 1000, 'wall'), 1100);
  assert.equal(grantTokens(s, 1000, 'surprise'), 1000, 'only on what is earned');
});

test('goals that come again give tokens, not a bonus', () => {
  const s = gameAt(200);
  s.goals.open = [open('walls10', 160, 160, true), open('buy5', 40, 0, true), open('byHeavy20', 80, 0, true)];
  const [tokens, bonus, income] = [s.tokens, goalBonus(s), plainIncome(s)];
  const got = collectGoal(s, 0)!;
  assert.equal(got.tokens, Math.round(income * GOAL_REPEAT_MINUTES * 60));
  assert.equal(s.tokens, tokens + got.tokens);
  assert.deepEqual([goalBonus(s), s.goals.again], [bonus, 1]);
});

test('one swap, and the next after collecting a goal', () => {
  const s = gameAt(60);
  fillGoals(s);
  const before = s.goals.open[1]!.id;
  assert.ok(swapGoal(s, 1));
  assert.notEqual(s.goals.open[1]!.id, before);
  assert.ok(!swapGoal(s, 0));
  finishGoals(s);
  assert.ok(!swapGoal(s, 0), 'a goal that is done is not swapped away');
  assert.ok(collectGoal(s, 0));
  assert.ok(swapGoal(s, 0));
});

test('walls and rooms count the same on screen and away', () => {
  const start = gameAt(60);
  start.goals.open = [open('walls10', 1e6), open('rooms5', 1e6), open('onlyNormal10', 1e6)];
  const [screen, away] = [structuredClone(start), structuredClone(start)];
  const balls: Ball[] = [];
  syncBalls(balls, screen);
  for (let i = 0; i < 16000; i++) step(screen, balls, 0.05, false);
  fastForward(away, 800);
  for (const s of [screen, away]) {
    const [walls, rooms, only] = s.goals.open.map((g) => g.have);
    assert.equal(walls, s.wallsBroken - start.wallsBroken);
    assert.equal(rooms, roomOf(s) - roomOf(start));
    assert.equal(only, rooms);
    assert.ok(rooms! > 3);
  }
});

test('rooms count for the balls that are used', () => {
  const s = gameAt(160);
  s.goals.open = [open('twoKinds5', 10), open('onlyHeavy5', 10), open('steelBare8', 10)];
  const have = () => s.goals.open.map((g) => g.have);
  s.heavy = 1;
  tallyRoom(s, 160, false);
  assert.deepEqual(have(), [1, 0, 0]);
  s.levels.balls = 0;
  s.heavy = 1;
  tallyRoom(s, 212, false);
  assert.deepEqual(have(), [1, 1, 1]);
  s.breaker = 220;
  tallyRoom(s, 213, false);
  assert.deepEqual(have(), [1, 2, 1], 'not with a steel breaker');
});

test('buying counts, and stops at the goal', () => {
  const s = gameAt(30);
  s.tokens = 1e30;
  s.goals.open = [open('buy5', 5), open('power5', 5), open('payout2', 2)];
  for (let i = 0; i < 8; i++) assert.ok(buyUpgrade(s, 'power'));
  assert.deepEqual(s.goals.open.map((g) => g.have), [5, 5, 0]);
  assert.ok(isDone(s.goals.open[0]!));
});

test('goals are kept in a new run and in a save', () => {
  const s = gameAt(400);
  finishGoals(s);
  collectGoal(s, 0);
  const goals = structuredClone(s.goals);
  assert.ok(startNewRun(s));
  assert.deepEqual(s.goals, goals);
  assert.deepEqual(reload(s).goals, goals);
});

test('saves without goals, or with strange ones, still load', () => {
  for (const raw of [undefined, null, 'x', 7, [], { open: 'x', done: 3 }]) assert.deepEqual(goalsFrom(raw), goalsFrom({}));
  const g = goalsFrom({
    done: ['walls10', 'walls10', 'nope', 4], again: -2,
    open: [open('walls10', 10), open('buy5', 5, 99), open('nope', 5), null, open('rooms5', 0), open('boost1', 1), open('boost1', 1)],
  });
  assert.deepEqual(g.done, ['walls10']);
  assert.equal(g.again, 0);
  assert.deepEqual(g.open, [open('buy5', 5, 5), open('boost1', 1)]);
});

test('goals help, but nobody needs them', () => {
  const H = 3600;
  const rooms = (goals: boolean) => roomOf(play(6 * H, [], { style: 'cheapest', mix: switchForSteel, goals }).state);
  const [without, withGoals] = [rooms(false), rooms(true)];
  assert.ok(withGoals > without && withGoals < 1.3 * without, `${without} and ${withGoals}`);
});

test('the next goal that gives a star is named, until there are no more', () => {
  const s = newGame(0);
  for (const [done, next] of [[0, 10], [9, 10], [10, 20], [39, 40], [40, null]] as const) {
    s.goals.done = GOALS.slice(0, done).map((g) => g.id);
    assert.equal(nextStarGoal(s), next);
  }
});
