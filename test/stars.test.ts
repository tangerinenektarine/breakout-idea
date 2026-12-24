import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOST_MAX_SECONDS, STAR_COST } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { setKind } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { hasBreaker } from '../src/game/shop.ts';
import { type Ball, catchUp, step, syncBalls } from '../src/game/sim.ts';
import { canUseStars, starsEarned, starsLeft, treatIncome, useStars } from '../src/game/stars.ts';
import { type GameState, newGame, restore, roomOf } from '../src/game/state.ts';
import { isSteel, steelCleared } from '../src/game/zones.ts';

function at(room: number): GameState {
  const s = newGame(0);
  jumpToRoom(s, room);
  return s;
}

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
  assert.equal(catchUp(away, 3600_000).stars, 1);
  assert.equal(starsLeft(away), 1);

  const again = at(330);
  useStars(again, 'income');
  startNewRun(again);
  assert.equal(starsLeft(again), 1);
  for (const wall of again.walls) wall.layer = 119;
  assert.equal(catchUp(again, 3600_000).stars, 0);
  assert.equal(starsLeft(again), 1);
});

test('treats cost what they say, and do nothing when they cannot be used', () => {
  const s = at(330); // 3 stars
  assert.ok(!hasBreaker(s) && useStars(s, 'breaker') && hasBreaker(s));
  assert.equal(starsLeft(s), 3 - STAR_COST.breaker);
  assert.equal(useStars(s, 'breaker'), false, 'one at a time');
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
