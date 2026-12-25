import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOST_MAX_SECONDS, SURPRISE_FIRST_SECONDS } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { startNewRun } from '../src/game/runs.ts';
import { plainIncome } from '../src/game/shop.ts';
import { starsEarned, starsLeft, useStars } from '../src/game/stars.ts';
import { type GameState, newGame, restore } from '../src/game/state.ts';
import { openSurprise, playOn, wasAway } from '../src/game/surprises.ts';

function at(room: number): GameState {
  const s = newGame(0);
  jumpToRoom(s, room);
  return s;
}
const reload = (s: object) => restore(JSON.parse(JSON.stringify(s)), 0, BOOST_MAX_SECONDS)!;
function dice(): () => number {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

test('about one surprise an hour of play, and about one in twenty holds a star', () => {
  const s = at(50);
  const random = dice();
  const hours = 4000;
  let [tokens, stars] = [0, 0];
  for (let t = 0; t < hours * 3600; t += 10) {
    playOn(s, 10, random);
    const got = openSurprise(s);
    if (got?.id === 'star') stars += 1;
    else if (got) tokens += 1;
  }
  assert.ok(Math.abs((tokens + stars) / hours - 1) < 0.05, `${tokens} ${stars}`);
  assert.ok(Math.abs(stars / (tokens + stars) - 0.05) < 0.015, `${tokens} ${stars}`);
  assert.equal(starsLeft(s), stars);
});

test('one waits until it is opened, also after a reload, and what is inside stays the same', () => {
  let s = at(50);
  playOn(s, SURPRISE_FIRST_SECONDS - 1, () => 0);
  assert.equal(s.surprise, null);
  s = reload(s);
  playOn(s, 1, () => 0);
  assert.equal(s.surprise, 'star');
  const wait = s.surpriseIn;
  for (let i = 0; i < 5; i++) {
    s = reload(s);
    playOn(s, 1e5, () => 0.9);
  }
  assert.deepEqual([s.surprise, s.surpriseIn], ['star', wait], 'none pile up');
  assert.deepEqual(openSurprise(s), { id: 'star', tokens: 0 });
  assert.deepEqual([s.surprise, openSurprise(s), starsLeft(s)], [null, null, 1]);
});

test('a surprise is often waiting after a night away, sometimes after an hour, and never more than one', () => {
  const chance = (hours: number) => {
    const s = at(50);
    const random = dice();
    let found = 0;
    for (let i = 0; i < 4000; i++) {
      wasAway(s, hours * 3600, random);
      if (openSurprise(s)) found += 1;
      assert.equal(openSurprise(s), null);
    }
    return found / 4000;
  };
  const [night, hour] = [chance(8), chance(1)];
  assert.ok(night > 0.6 && night < 0.95, `${night}`);
  assert.ok(hour > 0.08 && hour < 0.18, `${hour}`);
  // One that was already there stays the same.
  const s = at(50);
  s.surprise = 'star';
  wasAway(s, 8 * 3600, () => 0.9);
  assert.equal(s.surprise, 'star');
});

test('tokens are worth ten minutes, with the bonus only once, and something even at the start', () => {
  const s = at(150);
  s.bonus = 3;
  s.surprise = 'tokens';
  const worth = plainIncome(s) * 600;
  const { tokens } = openSurprise(s)!;
  assert.ok(Math.abs(tokens / worth - 1) < 0.001 && s.tokens === tokens);
  const first = newGame(0);
  first.surprise = 'tokens';
  assert.ok(openSurprise(first)!.tokens >= 10);
});

test('a new run keeps found stars and a waiting surprise', () => {
  const s = at(330);
  Object.assign(s, { starsFound: 2, surprise: 'star', surpriseIn: 99 });
  assert.equal(starsLeft(s), 5);
  useStars(s, 'income');
  startNewRun(s);
  assert.deepEqual([starsEarned(s), starsLeft(s), s.surprise, s.surpriseIn], [5, 3, 'star', 99]);
  assert.equal(starsLeft(reload(s)), 3);
});

test('older and broken saves still load', () => {
  const load = (change: object) => reload({ ...at(130), ...change });
  const old = load({ starsFound: undefined, surprise: undefined, surpriseIn: undefined });
  assert.deepEqual([old.surprise, old.surpriseIn, old.starsFound, starsLeft(old)], [null, SURPRISE_FIRST_SECONDS, 0, 1]);
  for (const surpriseIn of [-5, 1e9, 'soon', null]) assert.equal(load({ surpriseIn }).surpriseIn, SURPRISE_FIRST_SECONDS);
  assert.equal(load({ surprise: 'gold' }).surprise, null);
});
