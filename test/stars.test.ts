import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOST_MAX_SECONDS, LONG_AWAY_FROM, LONG_AWAY_SECONDS, OFFLINE_CAP_SECONDS, STAR_COST, STAR_EXTRA_BOOST, STAR_SWAP_BOOST } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { fillGoals, GOALS, isDone } from '../src/game/goals.ts';
import { wearLook } from '../src/game/looks.ts';
import { setKind } from '../src/game/kinds.ts';
import { nextPerkRoom, perkOffer, choosePerk, perksWaiting } from '../src/game/perks.ts';
import { startNewRun } from '../src/game/runs.ts';
import { breakerHelps, breakerStretches, hasBreaker } from '../src/game/shop.ts';
import { type Ball, catchUp, step, syncBalls } from '../src/game/sim.ts';
import { buyExtraBoost, buyLook, canBuyExtraBoost, canSwapBoost, canUseStars, extraBoostCost, starsEarned, starsLeft, swapBoost, treatIncome, useStars } from '../src/game/stars.ts';
import { type GameState, newGame, restore, roomOf } from '../src/game/state.ts';
import { isSteel, steelCleared } from '../src/game/zones.ts';

function at(room: number): GameState {
  const s = newGame(0);
  jumpToRoom(s, room);
  return s;
}

const reload = (s: object) => restore(JSON.parse(JSON.stringify(s)), 0, BOOST_MAX_SECONDS)!;

test('every stretch of steel gives one star, when its last room is cleared', () => {
  let ends = 0;
  for (let layer = 0; layer < 2500; layer++) {
    assert.equal(steelCleared(layer), ends, `in room ${layer + 1}`);
    if (isSteel(layer) && !isSteel(layer + 1)) ends += 1;
  }
  assert.deepEqual([120, 121, 220, 221].map((room) => starsLeft(at(room))), [0, 1, 1, 2]);
});

test('a star is earned on screen and away, and not again after a new run', () => {
  const s = at(120);
  const balls: Ball[] = [];
  syncBalls(balls, s);
  let stars = 0;
  for (let i = 0; i < 40000 && roomOf(s) < 122; i++) {
    for (const e of step(s, balls, 0.1)) if (e.type === 'room') stars += e.stars;
  }
  assert.deepEqual([roomOf(s), stars, starsLeft(s)], [122, 1, 1]);
  const away = at(119);
  away.mixes.away = { heavy: 1, collector: 0, splitter: 0 };
  assert.equal(catchUp(away, 3600_000).stars, 1);
  assert.equal(starsLeft(away), 1);

  const again = at(330);
  useStars(again, 'breaker');
  useStars(again, 'longer');
  startNewRun(again);
  assert.equal(breakerStretches(again), 2);
  assert.equal(starsLeft(again), 1);
  for (const wall of again.walls) wall.layer = 119;
  assert.equal(catchUp(again, 3600_000).stars, 0);
  assert.equal(starsLeft(again), 1);
});

test('treats cost what they say, and do nothing when they cannot be used', () => {
  const s = at(430); // 4 stars
  assert.ok(!hasBreaker(s) && useStars(s, 'breaker') && hasBreaker(s));
  assert.equal(starsLeft(s), 4 - STAR_COST.breaker);
  assert.equal(useStars(s, 'breaker'), false, 'one at a time');
  assert.deepEqual([s.breaker, breakerStretches(s)], [620, 2], 'for two stretches of steel');
  assert.equal(reload(s).breaker, 620);
  const [between, last] = [510, 600].map((layer) => { const later = structuredClone(s); for (const w of later.walls) w.layer = layer + 15; return breakerStretches(later); });
  assert.deepEqual([between, last], [1, 1]);
  const amount = treatIncome(s);
  assert.equal(useStars(s, 'income'), true);
  assert.deepEqual([s.tokens, starsLeft(s)], [amount, 0]);
  const before = structuredClone(s);
  assert.equal(useStars(s, 'income'), false);
  assert.deepEqual(s, before);
  assert.equal(canUseStars(at(100), 'breaker'), false);
});

test('the hours of tokens are the same for every mix and in steel, and get the bonus only once', () => {
  const s = at(330);
  const plain = treatIncome(s);
  setKind(s, 'collector', 10);
  assert.equal(treatIncome(s), plain);
  s.bonus = 3;
  assert.ok(Math.abs(treatIncome(s) / plain - 3) < 0.01);
  const amount = treatIncome(s);
  useStars(s, 'income');
  assert.equal(s.tokens, amount);
  assert.ok(treatIncome(at(315)) > treatIncome(at(310)));
});

test('older saves get their stars, and a broken one cannot have too many', () => {
  const load = (change: object) => {
    const raw = { ...structuredClone(at(330)), ...change } as Record<string, unknown>;
    return restore(JSON.parse(JSON.stringify(raw)), 0, BOOST_MAX_SECONDS)!;
  };
  assert.equal(starsLeft(load({ starsSpent: undefined, starsSeen: undefined })), 3);
  assert.equal(starsLeft(load({ starsSpent: 2 })), 1);
  assert.equal(starsLeft(load({ starsSpent: -50 })), 3);
  assert.equal(starsLeft(load({ starsSpent: 1e9 })), 0);
  assert.equal(starsEarned(load({ furthest: 520 })), 5);
});

test('longer away waits for a long time away, and is used up once', () => {
  const s = at(330);
  assert.ok(useStars(s, 'longer') && s.longAway);
  assert.equal(starsLeft(s), 3 - STAR_COST.longer);
  assert.equal(useStars(s, 'longer'), false, 'one at a time');
  const away = (seconds: number) => catchUp(s, s.countedTo + seconds * 1000);
  // Not used for a time that would gain little.
  assert.deepEqual([away(3600).longer, away(LONG_AWAY_FROM - 60).longer, s.longAway], [false, false, true]);
  assert.ok(reload(s).longAway, 'kept in a save');
  const twelve = away(12 * 3600);
  assert.deepEqual([twelve.seconds, twelve.longer, twelve.capped, s.longAway], [12 * 3600, true, false, false]);
  const next = away(12 * 3600);
  assert.deepEqual([next.seconds, next.longer, next.capped], [OFFLINE_CAP_SECONDS, false, true]);
  useStars(s, 'longer');
  const days = away(3 * 24 * 3600);
  assert.deepEqual([days.seconds, days.capped], [LONG_AWAY_SECONDS, true]);
});

test('a fourth goal is there for good, also in a new run and in a save', () => {
  const s = at(530); // 5 stars
  fillGoals(s);
  assert.equal(s.goals.open.length, 3);
  assert.ok(useStars(s, 'fourth'));
  assert.deepEqual([s.goals.open.length, starsLeft(s)], [4, 5 - STAR_COST.fourth]);
  s.starsFound = 20;
  assert.equal(useStars(s, 'fourth'), false, 'only once');
  assert.ok(useStars(s, 'longer') && startNewRun(s));
  assert.deepEqual([s.goals.open.length, s.goals.fourth, s.longAway], [4, true, true]);
  assert.deepEqual(reload(s).goals, s.goals);
});

test('new goals replace those that are not done, and keep the free swap', () => {
  for (const [room, undone] of [[430, 40], [430, 2], [430, 0]] as const) for (const fourth of [false, true]) {
    const s = at(room);
    s.goals.fourth = fourth;
    s.goals.done = GOALS.slice(0, GOALS.length - undone).map((g) => g.id);
    fillGoals(s);
    s.goals.open[1]!.have = s.goals.open[1]!.goal;
    s.goals.open[0]!.have = 1;
    const before = structuredClone(s.goals);
    assert.ok(useStars(s, 'newGoals'));
    assert.deepEqual([starsLeft(s), s.goals.swap, s.goals.open.length], [4 - STAR_COST.newGoals, true, fourth ? 4 : 3]);
    assert.deepEqual(s.goals.open[1], before.open[1], 'a goal that is done stays');
    const others = s.goals.open.filter((_, i) => i !== 1);
    assert.ok(others.every((g) => g.double) && !s.goals.open[1]!.double);
    const same = others.filter((g) => before.open.some((b) => b.id === g.id));
    // Only when there is nothing else that gets done by itself.
    assert.ok(same.length <= (undone === 40 ? 0 : 1), `${undone}: ${same.map((g) => g.id)}`);
    for (const g of same) assert.deepEqual(g, { ...before.open.find((b) => b.id === g.id), double: true }, 'and then it keeps how far it was');
    assert.equal(new Set(s.goals.open.map((g) => g.id)).size, s.goals.open.length);
    for (const g of s.goals.open) g.have = g.goal;
    assert.ok(s.goals.open.every(isDone) && !canUseStars(s, 'newGoals'), 'nothing to replace');
  }
});

test('stars swap a boost of this run for another choice, one at a time', () => {
  const s = at(430);
  assert.equal(canSwapBoost(s), false, 'no boosts in the first run');
  startNewRun(s);
  s.goals.runDone = 2;
  const first = perkOffer(s)!;
  choosePerk(s, first[0]!);
  assert.equal(canSwapBoost(s), false, 'one still waits');
  choosePerk(s, perkOffer(s)![0]!);
  const stars = starsLeft(s);
  assert.equal(swapBoost(s, 'steel'), false, 'not one of these');
  assert.ok(swapBoost(s, first[0]!));
  assert.deepEqual([s.perks.length, starsLeft(s)], [1, stars - STAR_SWAP_BOOST]);
  assert.ok(perkOffer(s)!.includes(first[1]!), 'the other one can be chosen now');
  assert.equal(swapBoost(s, s.perks[0]!), false, 'first choose');
  assert.equal(starsLeft(reload(s)), stars - STAR_SWAP_BOOST);
});

test('stars buy extra boosts, each for twice as much, and a new run starts over', () => {
  const s = at(430);
  s.starsFound = 100;
  assert.equal(buyExtraBoost(s), false, 'no boosts in the first run');
  startNewRun(s);
  const stars = starsLeft(s);
  for (let n = 0; n < 3; n++) {
    assert.equal(extraBoostCost(s), STAR_EXTRA_BOOST.cost * 2 ** n);
    assert.ok(buyExtraBoost(s));
    assert.equal(canBuyExtraBoost(s), false, 'first choose');
    assert.ok(choosePerk(s, perkOffer(s)![0]!));
  }
  assert.deepEqual([starsLeft(s), s.perks.length, perksWaiting(s)], [stars - 35, 3, 0]);
  assert.deepEqual(reload(s).perks, s.perks);
  // The others still come.
  s.goals.runDone = 1;
  assert.equal(perksWaiting(s), 1);
  s.goals.runDone = 4;
  const usual = nextPerkRoom({ ...s, extraPerks: 0 });
  assert.equal(nextPerkRoom(s), usual);
  assert.equal(starsLeft(s), stars - 35);
  s.perks = [];
  for (const wall of s.walls) wall.layer = 1e5;
  assert.equal(perksWaiting(s), 12 + 3, 'also on top of the most');
  assert.ok(startNewRun(s));
  assert.deepEqual([extraBoostCost(s), s.perks.length, s.extraPerks], [STAR_EXTRA_BOOST.cost, 0, 0]);
});

test('looks cost stars once, stay after a new run and in a save, and odd saves load', () => {
  const s = at(430); // 4 stars
  assert.equal(wearLook(s.looks, 'floor', 'sea'), false, 'not yours yet');
  assert.ok(buyLook(s, 'floor', 'sea') && buyLook(s, 'trail', 'comet'));
  assert.deepEqual([starsLeft(s), s.looks.floor, s.looks.trail], [0, 'sea', 'comet']);
  assert.equal(buyLook(s, 'floor', 'sea'), false, 'once');
  assert.equal(buyLook(s, 'floor', 'dusk'), false, 'no stars');
  assert.ok(wearLook(s.looks, 'floor', 'night') && wearLook(s.looks, 'floor', 'sea'));
  startNewRun(s);
  assert.deepEqual(reload(s).looks, { trail: 'comet', floor: 'sea', owned: ['comet', 'sea'] });
  for (const looks of [undefined, 3, { trail: 'rainbow', floor: 'toString', owned: 'all' }]) {
    assert.deepEqual(reload({ ...s, looks }).looks, { trail: 'plain', floor: 'night', owned: [] });
  }
});

test('a steel breaker helps who is slow in steel, and not who races through it', () => {
  const s = at(205);
  assert.equal(breakerHelps(s), true);
  setKind(s, 'heavy', 99);
  assert.equal(breakerHelps(s), false, 'heavy balls hit steel fully');
  setKind(s, 'heavy', 0);
  s.levels.power += 200;
  assert.equal(breakerHelps(s), false, 'far too strong for these rooms');
});
