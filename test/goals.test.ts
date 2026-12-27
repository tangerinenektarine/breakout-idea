import assert from 'node:assert/strict';
import { test } from 'node:test';
import { play, switchForSteel } from '../scripts/player.ts';
import { ballCountAt, BOOST_MAX_SECONDS, GOAL_BONUS, GOAL_REPEAT_MINUTES, GOAL_STAR_EVERY, GOALS_ROOM } from '../src/game/balance.ts';
import { finishGoals, jumpToRoom } from '../src/game/cheats.ts';
import { collectGoal, fillGoals, GOALS, goalBonus, goalsFrom, isDone, type Metric, metricOf, neededOfEach, nextStarGoal, type OpenGoal, rewardOf, RUN_GOAL_COUNT, sortOf, swapGoal, tally, tallyRoom, unfinished } from '../src/game/goals.ts';
import { isUnlocked, setKind, SPECIALS } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { ballLevelsUnlocked, buyUpgrade, plainIncome } from '../src/game/shop.ts';
import { type Ball, fastForward, step, syncBalls } from '../src/game/sim.ts';
import { starsLeft, useStars } from '../src/game/stars.ts';
import { furthestRoom, type GameState, newGame, restore, roomOf } from '../src/game/state.ts';
import { canChoose, chosenAt, TALENTS, talentWaiting, toggleTalent } from '../src/game/talents.ts';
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

test('there are 42 different goals', () => {
  assert.equal(GOALS.length, 42);
  assert.equal(new Set(GOALS.map((g) => g.id)).size, 42);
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
  const balls = ballCountAt(s.levels.balls);
  assert.equal(neededOfEach(s, 'twoKinds'), Math.ceil(balls / 4));
  s.heavy = Math.ceil(balls / 4) - 1;
  tallyRoom(s, 160, false);
  assert.deepEqual(have(), [0, 0, 0], 'too few heavy ones');
  s.heavy += 1;
  assert.equal(neededOfEach(s, 'twoKinds'), 0);
  tallyRoom(s, 160, false);
  assert.deepEqual(have(), [0, 0, 0], 'not from the start of the room');
  tallyRoom(s, 160, false);
  assert.deepEqual(have(), [1, 0, 0]);
  s.levels.balls = 0;
  s.heavy = 1;
  s.goals.shares = null;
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
  collectGoal(s, 1);
  collectGoal(s, 2);
  const goals = structuredClone(s.goals);
  assert.ok(startNewRun(s));
  assert.deepEqual(s.goals, { ...goals, shares: null, seen: false });
  assert.deepEqual(reload(s).goals, s.goals);
});

test('goals that are done are collected before a new run, so their tokens do not go along', () => {
  const s = gameAt(400);
  s.goals.done = GOALS.map((g) => g.id);
  fillGoals(s);
  const kept = structuredClone(s.goals.open[0]!);
  for (const slot of [1, 2]) tally(s, metricOf(s.goals.open[slot]!), 1e6);
  assert.ok(s.goals.open.filter(isDone).every((g) => rewardOf(s, g).tokens > 1e6));
  const { again } = s.goals;
  assert.ok(startNewRun(s));
  assert.equal(s.goals.again, again + 2);
  fillGoals(s);
  assert.equal(s.tokens, 0);
  assert.deepEqual([s.goals.open.length, s.goals.open.filter(isDone).length], [OPEN_GOALS, 0]);
  assert.equal(s.goals.open.filter((g) => g.run).length, 1, 'there is room for the goal of the run');
  assert.ok([...s.goals.open, s.goals.aside].some((g) => g?.id === kept.id));
});

test('a goal pays by what you earn when you collect it', () => {
  const s = gameAt(400);
  s.goals.done = GOALS.map((g) => g.id);
  fillGoals(s);
  tally(s, metricOf(s.goals.open[1]!), 1e6);
  const before = rewardOf(s, s.goals.open[1]!).tokens;
  assert.equal(before, Math.round(plainIncome(s) * GOAL_REPEAT_MINUTES * 60));
  assert.equal(rewardOf(s, { ...s.goals.open[1]!, double: true }).tokens, Math.round(plainIncome(s) * 2 * GOAL_REPEAT_MINUTES * 60));
  s.levels.power += 20;
  s.tokens = 0;
  const got = collectGoal(s, 1)!.tokens;
  assert.ok(got > before * 2 && got === s.tokens, `${before} ${got}`);
});

test('the fourth goal always gives double, and only once', () => {
  const s = gameAt(420);
  s.starsFound = 9;
  assert.ok(useStars(s, 'fourth'));
  const fourth = () => s.goals.open[3]!;
  assert.deepEqual(s.goals.open.map((g) => !!g.double), [false, false, false, true]);
  const bonus = goalBonus(s);
  fourth().have = fourth().goal;
  assert.ok(Math.abs(collectGoal(s, 3)!.bonus - 2 * GOAL_BONUS) < 1e-9 && goalBonus(s) > bonus);
  assert.ok(fourth().double && swapGoal(s, 3) && fourth().double);
  assert.ok(useStars(s, 'newGoals') && s.goals.open.every((g) => g.double));
  fourth().have = fourth().goal;
  assert.ok(startNewRun(s));
  for (let i = 0; i < RUN_GOAL_COUNT; i++) {
    fillGoals(s);
    assert.ok(fourth().double && !fourth().run && !isDone(fourth()), 'also next to the goals of a run');
    const slot = s.goals.open.findIndex((g) => g.run);
    s.goals.open[slot]!.have = s.goals.open[slot]!.goal;
    collectGoal(s, slot);
  }
  // Who bought it before it gave double gets that too.
  for (const g of s.goals.open) delete g.double;
  const old = reload(s);
  fillGoals(old);
  assert.deepEqual(old.goals.open.map((g) => !!g.double), [false, false, false, true]);
});

test('Choose a talent is only offered with a talent to choose', () => {
  const s = gameAt(40);
  s.goals.done = GOALS.filter((g) => g.metric !== 'talent').map((g) => g.id);
  const offered = (): boolean => { s.goals.open = []; fillGoals(s); return s.goals.open.some((g) => metricOf(g) === 'talent'); };
  assert.ok(offered());
  while (talentWaiting(s)) toggleTalent(s, TALENTS.find((t) => !chosenAt(s, t.branch, t.step) && canChoose(s, t))!.id);
  assert.ok(!offered());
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
  for (const [done, next] of [[0, 10], [9, 10], [10, 20], [39, 40], [40, null], [42, null]] as const) {
    s.goals.done = GOALS.slice(0, done).map((g) => g.id);
    assert.equal(nextStarGoal(s), next);
  }
});

/** In the second run, after clearing 300 rooms in the first. */
function secondRun(): GameState {
  const s = gameAt(300);
  fillGoals(s);
  s.goals.open[1]!.have = 1;
  assert.ok(startNewRun(s));
  return s;
}
const reach = (s: GameState, room: number): void => {
  for (const wall of s.walls) wall.layer = Math.max(wall.layer, room - 1);
};

test('a new run has four goals of its own, a star for the last, and then the other goal comes back', () => {
  const s = secondRun();
  s.levels.power = 300;
  const before = structuredClone(s.goals.open);
  const stars = starsLeft(s);
  const seen: string[] = [];
  for (let i = 0; i < RUN_GOAL_COUNT; i++) {
    fillGoals(s);
    const own = s.goals.open.filter((g) => g.run);
    assert.equal(own.length, 1);
    assert.equal(s.goals.open.length, OPEN_GOALS);
    assert.ok(s.goals.open.some((g) => !g.run && sortOf(g) === 'itself'), 'one gets done by itself');
    const slot = s.goals.open.indexOf(own[0]!);
    assert.ok(!isDone(own[0]!) && !swapGoal(s, slot), 'not swapped');
    assert.equal(unfinished(s), OPEN_GOALS - 1);
    assert.deepEqual(reload(s).goals, s.goals);
    seen.push(own[0]!.id);
    if (metricOf(own[0]!) === 'reach') {
      reach(s, own[0]!.goal - 1);
      fillGoals(s);
      assert.ok(!isDone(own[0]!));
      reach(s, own[0]!.goal);
      fillGoals(s);
      assert.ok(isDone(own[0]!));
    } else own[0]!.have = own[0]!.goal;
    s.tokens = 0;
    const got = collectGoal(s, slot)!;
    assert.deepEqual([got.star, got.bonus, s.tokens > 0], [i === RUN_GOAL_COUNT - 1, 0, true]);
  }
  assert.equal(new Set(seen).size, RUN_GOAL_COUNT);
  assert.equal(starsLeft(s), stars + 2, 'and one from steel');
  assert.ok(roomOf(s) + 1 > s.furthest * 1.09, 'the star needs a new record');
  fillGoals(s);
  assert.deepEqual(s.goals.open, before);
  assert.equal(s.goals.aside, null);
});

test('a run that ends early gives no star, and a goal that was done is not lost', () => {
  const s = secondRun();
  fillGoals(s);
  const stars = starsLeft(s);
  const aside = structuredClone(s.goals.aside);
  reach(s, 325); // the first new run that is possible
  assert.ok(startNewRun(s));
  assert.deepEqual([starsLeft(s), s.goals.runDone], [stars + 1, 0], 'only the one from steel');
  fillGoals(s);
  assert.deepEqual(s.goals.aside, aside);
  s.goals.runDone = RUN_GOAL_COUNT - 1;
  const slot = s.goals.open.findIndex((g) => g.run);
  s.goals.open[slot] = { id: 'runRecord', goal: 360, have: 0, again: false, run: true };
  reach(s, 400);
  assert.ok(startNewRun(s));
  assert.equal(starsLeft(s), stars + 2, 'one more, from the goal that was done');
});

test('a save from an earlier version in a later run gets its goals, and one in the first run does not', () => {
  const s = secondRun();
  fillGoals(s);
  const { doubled: _d, runDone: _r, aside: _a, shares: _s, ...old } = structuredClone(s.goals);
  old.open = old.open.filter((g) => !g.run);
  const loaded = reload({ ...s, goals: old });
  fillGoals(loaded);
  assert.equal(loaded.goals.open.filter((g) => g.run).length, 1);
  const first = gameAt(700);
  fillGoals(first);
  assert.ok(first.goals.open.every((g) => !g.run));
});

test('goals for a star give double', () => {
  const s = gameAt(430);
  fillGoals(s);
  assert.ok(useStars(s, 'newGoals'));
  assert.ok(s.goals.open.every((g) => g.double));
  assert.ok(swapGoal(s, 0) && s.goals.open[0]!.double, 'also after a swap');
  assert.deepEqual(reload(s).goals, s.goals);
  finishGoals(s);
  assert.equal(collectGoal(s, 0)!.bonus, 2 * GOAL_BONUS);
  assert.equal(goalBonus(s), 1 + 2 * GOAL_BONUS);
  assert.ok(!s.goals.open[0]!.double, 'the next one is an ordinary one');
  s.goals.open[1] = { ...open('walls10', 160, 160, true), double: true };
  assert.equal(collectGoal(s, 1)!.tokens, Math.round(plainIncome(s) * 2 * GOAL_REPEAT_MINUTES * 60));
  assert.equal(goalBonus(s), 1 + 2 * GOAL_BONUS);
});

test('goals that ask for opposite things are not open together, and none comes twice in a row', () => {
  const groups: Metric[][] = [['breaker', 'steelBare'], ['onlyNormal', 'onlyHeavy', 'onlyCollector', 'onlySplitter', 'twoKinds', 'threeKinds', 'fourKinds']];
  for (const layer of [30, 60, 115, 160, 205, 220, 450]) {
    const s = gameAt(layer);
    s.goals.fourth = layer % 2 === 0;
    fillGoals(s);
    for (let i = 0; i < 150; i++) {
      const metrics = s.goals.open.map(metricOf);
      for (const group of groups) assert.ok(metrics.filter((m) => group.includes(m)).length <= 1, `room ${layer}: ${metrics}`);
      const slot = i % s.goals.open.length;
      const { id } = s.goals.open[slot]!;
      s.goals.open[slot]!.have = s.goals.open[slot]!.goal;
      collectGoal(s, slot);
      assert.notEqual(s.goals.open[slot]!.id, id, `room ${layer}`);
    }
  }
});

test('repeated goals ask for less when rooms take long', () => {
  const s = gameAt(700);
  s.goals.done = GOALS.map((g) => g.id);
  s.goals.again = 100;
  const rooms = (): number => {
    s.goals.open = [];
    fillGoals(s);
    const walls = s.goals.open.find((g) => metricOf(g) === 'walls');
    return walls ? walls.goal / 4 : s.goals.open.find((g) => metricOf(g) === 'rooms')!.goal;
  };
  const usual = rooms();
  setKind(s, 'collector', 99);
  s.ballLevels.collector = 0;
  assert.equal(rooms(), usual, 'a weak mix of balls for a moment changes nothing');
  s.levels.power -= 30;
  const slow = rooms();
  s.levels.power -= 60;
  const slower = rooms();
  assert.ok(usual > slow && slow > slower && slower >= 5 / 4, `${usual}, ${slow}, ${slower}`);
});

test('a room counts only with the same mix from start to end, and buying a ball counts as a change', () => {
  const s = gameAt(160);
  s.goals.open = [open('onlyHeavy5', 10)];
  setKind(s, 'heavy', 99);
  fastForward(s, 1);
  s.tokens = 1e60;
  s.levels.balls -= 1;
  s.heavy -= 1;
  buyUpgrade(s, 'balls');
  s.heavy = ballCountAt(s.levels.balls) - 1;
  fastForward(s, 1);
  setKind(s, 'heavy', 99);
  const room = roomOf(s);
  while (roomOf(s) === room) fastForward(s, 5);
  assert.equal(s.goals.open[0]!.have, 0);
  while (roomOf(s) === room + 1) fastForward(s, 5);
  assert.equal(s.goals.open[0]!.have, 1);
});

test('which balls were in the room is kept in a save', () => {
  const s = gameAt(160);
  s.goals.open = [open('onlyHeavy5', 10)];
  fastForward(s, 1); // only normal balls
  setKind(s, 'heavy', 99);
  const loaded = reload(s);
  assert.deepEqual(loaded.goals.shares, s.goals.shares);
  tallyRoom(loaded, 160, false);
  assert.equal(loaded.goals.open[0]!.have, 0);
  tallyRoom(loaded, 161, false);
  assert.equal(loaded.goals.open[0]!.have, 1);
  assert.equal(goalsFrom({ shares: { normal: [0, 7], heavy: 'x' } }).shares, null);
});

test('a steel breaker is not a goal for who races through steel', () => {
  const offered = (power: number): boolean => {
    const s = gameAt(180);
    s.levels.power += power;
    s.goals.done = GOALS.filter((g) => g.metric !== 'breaker' && g.metric !== 'walls').map((g) => g.id);
    s.goals.open = [];
    fillGoals(s);
    return s.goals.open.some((g) => g.id === 'breaker1');
  };
  assert.deepEqual([offered(0), offered(200)], [true, false]);
});
