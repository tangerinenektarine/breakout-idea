import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEW_RUN_ROOM, runBonus, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { isUnlocked, setKind, useMix } from '../src/game/kinds.ts';
import { MAX } from '../src/game/numbers.ts';
import { canStartNewRun, nextBonus, roomForBonus, roomForNewRun, startNewRun } from '../src/game/runs.ts';
import { fromText, load, type Store, toText } from '../src/game/save.ts';
import { buyUpgrade } from '../src/game/shop.ts';
import { type Ball, catchUp, fastForward, incomePerSecond, step, syncBalls } from '../src/game/sim.ts';
import { furthestRoom, type GameState, MAX_LAYER, newGame, roomOf } from '../src/game/state.ts';
import { starsEarned, starsLeft } from '../src/game/stars.ts';
import { talentPoints } from '../src/game/talents.ts';
import { grantTokens } from '../src/game/tokens.ts';

/** In the room after this many cleared ones. */
function cleared(rooms: number): GameState {
  const s = newGame(5);
  jumpToRoom(s, rooms + 1);
  return s;
}

test('the bonus starts at 3, only grows, and is always a number the player can read', () => {
  assert.equal(runBonus(NEW_RUN_ROOM), 3);
  for (let room = 1; room < 3000; room++) {
    assert.ok(runBonus(room) >= runBonus(room - 1));
    assert.match(String(runBonus(room)), /^\d+(\.\d)?$/);
  }
});

test('a new run is possible from the moment room 300 is cleared', () => {
  assert.equal(canStartNewRun(cleared(299)), false);
  const s = cleared(299);
  assert.equal(startNewRun(s), false);
  assert.deepEqual(s, cleared(299), 'nothing happens');
  assert.equal(canStartNewRun(cleared(300)), true);
  assert.equal(nextBonus(cleared(300)), 3);
});

test('a new run takes tokens, upgrades and rooms, and keeps the rest', () => {
  const s = cleared(420);
  Object.assign(s, { tokens: 1e20, boostSeconds: 60, wallsBroken: 1700, heavySeen: true, collectorSeen: true, steelSeen: true, breaker: 520, breakerSeen: true, starsSpent: 1, starsSeen: true, talents: ['powerHit', 'breakthrough', 'company'], talentsSeen: true });
  setKind(s, 'heavy', 6);
  setKind(s, 'collector', 3);
  useMix(s, 'away');
  setKind(s, 'heavy', 10);
  const mixes = structuredClone(s.mixes);
  const bonus = nextBonus(s);
  assert.equal(startNewRun(s), true);
  assert.deepEqual([s.tokens, s.boostSeconds, roomOf(s), s.wallsBroken], [0, 0, 0, 1700]);
  assert.deepEqual(s.levels, { power: 0, balls: 0, speed: 0, bounty: 0, boostHits: 0, nightPay: 0 });
  assert.ok(s.walls.every((w) => w.layer === 0 && w.hp === wallHealth(0)));
  assert.deepEqual([s.bonus, s.runs, s.furthest, furthestRoom(s)], [bonus, 1, 420, 420]);
  assert.deepEqual(s.mixes, mixes);
  assert.equal(s.mix, 'playing');
  assert.equal(s.breaker, 120, 'the breaker waits for the first steel');
  assert.ok(isUnlocked(s, 'heavy') && isUnlocked(s, 'collector') && s.heavySeen && s.collectorSeen && s.steelSeen && s.breakerSeen && s.talentsSeen);
  assert.deepEqual(s.talents, ['powerHit', 'breakthrough', 'company']);
  assert.equal(talentPoints(s), 8); // the same milestones do not count again
  assert.deepEqual([starsEarned(s), starsLeft(s), s.starsSeen], [4, 3, true]);
  assert.equal(s.countedTo, 5);
});

test('another new run is possible after 300 rooms, and keeps the bonus before the old record', () => {
  const s = cleared(400);
  startNewRun(s);
  const { bonus, carried } = s;
  assert.equal(roomForNewRun(s), 300);
  jumpToRoom(s, 300); // one room short of clearing it
  assert.equal(canStartNewRun(s), false);
  jumpToRoom(s, 301);
  assert.ok(startNewRun(s));
  assert.deepEqual([s.bonus, s.carried, s.furthest, s.runs, roomOf(s)], [bonus, carried, 400, 2, 0]);
  const room = roomForBonus(s);
  assert.ok(room > 400 && nextBonus(Object.assign(structuredClone(cleared(room)), { bonus })) > bonus);
  jumpToRoom(s, 501);
  assert.ok(startNewRun(s) && s.bonus > bonus && s.carried > carried && s.furthest === 500);
});

test('rooms that were skipped do not count for a new run, but passing the old record is always enough', () => {
  const s = Object.assign(cleared(2000), { runs: 3, furthest: 5000, startedAt: 1800 });
  assert.equal(roomForNewRun(s), 2100);
  Object.assign(s, { furthest: 1900 });
  assert.equal(roomForNewRun(s), 1901);
  assert.ok(canStartNewRun(s));
});

test('the bonus is on everything earned, on screen and away, but not on tokens given', () => {
  const plain = cleared(60);
  const bonus = Object.assign(cleared(60), { bonus: 3 });
  for (const s of [plain, bonus]) setKind(s, 'collector', 4);
  assert.ok(Math.abs(incomePerSecond(bonus) / incomePerSecond(plain) - 3) < 1e-9);
  const near = (a: number, b: number) => assert.ok(Math.abs(a / b - 3) < 0.001, `${a / b}`);
  const away = [bonus, plain].map((s) => fastForward(structuredClone(s), 1800).tokens);
  near(away[0]!, away[1]!);
  const played = [bonus, plain].map((from) => {
    const s = structuredClone(from);
    const balls: Ball[] = [];
    syncBalls(balls, s);
    for (let i = 0; i < 3600; i++) step(s, balls, 0.5, false); // in small steps, as on screen
    return s.tokens;
  });
  near(played[0]!, played[1]!);
  assert.ok(Math.abs(played[0]! / away[0]! - 1) < 0.02, 'the same on screen and away');
  const report = structuredClone(bonus);
  const { tokens } = catchUp(report, 5 + 3600_000);
  assert.ok(Math.abs(report.tokens / tokens - 1) < 1e-9, 'the report shows what was really added');
  assert.equal(grantTokens(structuredClone(bonus), 100, 'test'), 100);
});

test('after a new run, bought balls bring back the playing mix until the player changes it', () => {
  const s = cleared(320);
  s.levels.balls = 9;
  setKind(s, 'heavy', 5);
  setKind(s, 'collector', 2);
  startNewRun(s);
  const buy = (n: number) => { for (let i = 0; i < n; i++) { s.tokens = MAX; assert.ok(buyUpgrade(s, 'balls')); } };
  buy(9);
  assert.deepEqual([s.heavy, s.collector], [5, 2]);
  buy(2);
  assert.deepEqual([s.heavy, s.collector], [5, 2], 'more balls than before are normal');

  const other = cleared(320);
  other.levels.balls = 9;
  setKind(other, 'heavy', 10);
  startNewRun(other);
  for (let i = 0; i < 3; i++) { other.tokens = MAX; buyUpgrade(other, 'balls'); }
  assert.equal(other.heavy, 4);
  setKind(other, 'heavy', 1);
  other.tokens = MAX;
  buyUpgrade(other, 'balls');
  assert.equal(other.heavy, 1);
});

test('the bonus is saved, copied as text, and safe against odd values', () => {
  const s = cleared(500);
  startNewRun(s);
  s.refill = 12;
  assert.deepEqual(fromText(toText(s), 5), { state: s });
  const from = (change: object): GameState => {
    const text = JSON.stringify({ ...s, ...change });
    const store: Store = { getItem: () => text, setItem() {} };
    return load(store, 5).state;
  };
  for (const bonus of [0, -3, null, 'x', undefined]) assert.equal(from({ bonus }).bonus, 1);
  assert.equal(from({ bonus: 1e99 }).bonus, runBonus(MAX_LAYER));
  // A save from before New run: no bonus, and past room 300 it can start one right away.
  const { bonus: _b, runs: _r, furthest: _f, newRunSeen: _n, refill: _l, ...old } = cleared(700);
  const loaded = from({ ...old, bonus: undefined, runs: undefined, furthest: undefined, newRunSeen: undefined, refill: undefined });
  assert.deepEqual([loaded.bonus, loaded.runs, loaded.newRunSeen, roomOf(loaded)], [1, 0, false, 700]);
  assert.ok(canStartNewRun(loaded));
});
