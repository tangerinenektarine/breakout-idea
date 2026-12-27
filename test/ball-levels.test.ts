import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mixOf, play } from '../scripts/player.ts';
import { BALL_LEVELS_ROOM, ballLevelCost, ballLevelHealth, ballStrength, COLLECTOR, expectedBallLevel, HEAVY, JUMP, JUMP_EVERY, payoutJumpHealth, runBonus, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { KIND_IDS, NORMAL, setKind, useMix } from '../src/game/kinds.ts';
import { MAX } from '../src/game/numbers.ts';
import { startNewRun } from '../src/game/runs.ts';
import { ballLevelsUnlocked, buyBoost, canLevelBall, currentBoostCost, levelBall, nextBallLevelCost } from '../src/game/shop.ts';
import { type Ball, fastForward, hitDamage, hitPay, incomePerSecond, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, restore, roomOf } from '../src/game/state.ts';

const H = 3600;
const at = (room: number): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  return s;
};
const collectorPay = (s: GameState): number => hitPay(s, COLLECTOR, roomOf(s));
const seeded = () => {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
};

test('levels open when room 200 is cleared, and each kind has its own price', () => {
  assert.equal(BALL_LEVELS_ROOM, 200);
  const early = at(200);
  early.tokens = 1e30;
  assert.ok(!ballLevelsUnlocked(early) && !levelBall(early, 'normal'));

  const s = at(201);
  s.ballLevels = { normal: 0, heavy: 0, collector: 0, splitter: 0 };
  assert.ok(ballLevelsUnlocked(s));
  assert.ok(!canLevelBall(s, 'heavy') && !levelBall(s, 'heavy'), 'nothing without tokens');
  s.tokens = 1e14;
  for (let i = 0; i < 10; i++) assert.ok(levelBall(s, 'heavy'));
  assert.deepEqual(s.ballLevels, { normal: 0, heavy: 10, collector: 0, splitter: 0 });
  assert.equal(nextBallLevelCost(s, 'heavy'), ballLevelCost(10));
  // Levels up to those of the best kind are cheap, and new top levels are not.
  assert.equal(nextBallLevelCost(s, 'normal'), ballLevelCost(0) / 10);
  const before = s.tokens;
  for (let i = 0; i < 10; i++) levelBall(s, 'normal');
  const top = Array.from({ length: 10 }, (_, n) => ballLevelCost(n)).reduce((a, b) => a + b);
  assert.ok(Math.abs((before - s.tokens) / top - 0.1) < 1e-6);
  assert.equal(nextBallLevelCost(s, 'normal'), ballLevelCost(10));
});

test('a level makes only its own kind better, with a jump at every 25th', () => {
  for (let n = 0; n < 200; n++) {
    const more = ballStrength(n + 1) / ballStrength(n);
    assert.ok(Math.abs(more - 1.03 * ((n + 1) % JUMP_EVERY === 0 ? JUMP : 1)) < 1e-9);
  }
  const s = at(400);
  const [normal, heavy] = [hitDamage(s, NORMAL, 400), hitDamage(s, HEAVY, 400)];
  s.ballLevels.heavy += JUMP_EVERY;
  assert.equal(hitDamage(s, NORMAL, 400), normal);
  assert.ok(hitDamage(s, HEAVY, 400) > 4 * heavy);
});

test('a collector level raises what a hit pays', () => {
  const s = at(400);
  setKind(s, 'collector', 5);
  const income = incomePerSecond(s);
  const before = collectorPay(s);
  s.ballLevels.collector += JUMP_EVERY;
  assert.ok(collectorPay(s) > before * 1.3);
  assert.ok(incomePerSecond(s) > income);
});

test('time away earns the same as time on screen, with a different level for each kind', () => {
  const mixes: [number, number, number][] = [[0, 0, 0], [30, 0, 0], [0, 15, 0], [8, 8, 8]];
  for (const [heavy, collector, splitter] of mixes) {
    const make = () => {
      const s = at(420);
      setKind(s, 'heavy', heavy);
      setKind(s, 'collector', collector);
      setKind(s, 'splitter', splitter);
      s.ballLevels.normal += 9;
      s.ballLevels.collector -= 12;
      s.ballLevels.splitter += 20;
      return s;
    };
    const [shown, away] = [make(), make()];
    const balls: Ball[] = [];
    syncBalls(balls, shown);
    scatterBalls(balls, seeded());
    for (let i = 0; i < H * 2; i++) step(shown, balls, 0.5, false);
    fastForward(away, H);
    const text = JSON.stringify({ heavy, collector, splitter, shown: [shown.wallsBroken, shown.tokens], away: [away.wallsBroken, away.tokens] });
    assert.ok(Math.abs((shown.wallsBroken - 419 * 4) / (away.wallsBroken - 419 * 4) - 1) < 0.02, text);
    assert.ok(Math.abs(shown.tokens / away.tokens - 1) < 0.02, text);
  }
});

test('no wall is harder than it was for a save from before ball levels', () => {
  for (let layer = 0; layer < 5000; layer++) {
    assert.ok(ballStrength(expectedBallLevel(layer)) >= ballLevelHealth(layer) * (1 - 1e-9), `room ${layer + 1}`);
  }
  for (let layer = 0; layer <= BALL_LEVELS_ROOM; layer++) assert.equal(ballLevelHealth(layer), 1);

  // Half of a wall is still half of it.
  const old = at(700) as Partial<GameState> & GameState;
  for (const w of old.walls) w.hp = wallHealth(699) / payoutJumpHealth(699) / ballLevelHealth(699, false) / 2;
  const { ballLevels: _l, ballLevelsSeen: _s, payoutJumps: _p, ...saved } = old;
  const s = restore(JSON.parse(JSON.stringify(saved)), 0, 300)!;
  for (const id of KIND_IDS) assert.equal(s.ballLevels[id], expectedBallLevel(699));
  for (const w of s.walls) assert.ok(Math.abs(w.hp / wallHealth(699) - 0.5) < 1e-6);
  assert.equal(s.ballLevelsSeen, false);

  // A save from before room 200 starts without levels.
  const { ballLevels: _m, ballLevelsSeen: _t, ...early } = at(150);
  assert.deepEqual(restore(JSON.parse(JSON.stringify(early)), 0, 300)!.ballLevels, { normal: 0, heavy: 0, collector: 0, splitter: 0 });
});

test('levels are saved, and odd values are repaired', () => {
  const s = at(300);
  s.ballLevels = { normal: 40, heavy: 3, collector: 0, splitter: 12 };
  s.ballLevelsSeen = true;
  s.walls[1].hp = 5;
  const back = restore(JSON.parse(JSON.stringify(s)), 0, 300)!;
  assert.deepEqual([back.ballLevels, back.ballLevelsSeen, back.walls[1].hp], [s.ballLevels, true, 5]);
  const odd = restore({ ...JSON.parse(JSON.stringify(s)), ballLevels: { normal: -4, heavy: 'x', collector: 2.7 } }, 0, 300)!;
  assert.deepEqual(odd.ballLevels, { normal: 0, heavy: 0, collector: 2, splitter: 0 });
});

test('a new run starts the levels over, but they stay open', () => {
  const s = at(420);
  s.ballLevelsSeen = true;
  assert.ok(runBonus(roomOf(s)) > 1 && startNewRun(s));
  assert.deepEqual(s.ballLevels, { normal: 0, heavy: 0, collector: 0, splitter: 0 });
  assert.ok(ballLevelsUnlocked(s) && s.ballLevelsSeen);
});

test('the price of a boost does not depend on which kind has the levels', () => {
  const [a, b] = [at(420), at(420)];
  a.ballLevels = { normal: 80, heavy: 0, collector: 0, splitter: 0 };
  b.ballLevels = { normal: 0, heavy: 80, collector: 0, splitter: 0 };
  assert.equal(currentBoostCost(a), currentBoostCost(b));
  a.tokens = currentBoostCost(a);
  assert.ok(buyBoost(a));
});

test('the suggested away mix uses the kinds that have levels', () => {
  const away = (levels: Partial<GameState['ballLevels']>) => {
    const s = at(420);
    Object.assign(s.ballLevels, { normal: 0, heavy: 0, collector: 0, splitter: 0 }, levels);
    useMix(s, 'away');
    return s.mixes.away === null ? [s.heavy, s.collector, s.splitter] : [];
  };
  assert.deepEqual(away({}), [0, 30, 0]);
  assert.deepEqual(away({ normal: 90 }), [0, 15, 0], 'collectors far behind get help');
  assert.deepEqual(away({ heavy: 90 }), [30, 0, 0]);
  assert.deepEqual(away({ splitter: 90, collector: 80 }), [0, 30, 0]);
  assert.deepEqual(away({ splitter: 90, collector: 40 }), [0, 26, 4]);
});

test('at the far end nothing becomes infinite, and walls still take many hits', () => {
  for (const room of [4000, 6000, 20_000, 1_000_000]) {
    const s = at(room);
    setKind(s, 'heavy', 10);
    setKind(s, 'collector', 10);
    for (const x of [secondsPerRoom(s), incomePerSecond(s), nextBallLevelCost(s, 'heavy'), hitDamage(s, HEAVY, room), collectorPay(s)]) {
      assert.ok(Number.isFinite(x) && x > 0 && x <= MAX, `room ${room}`);
    }
    assert.ok(wallHealth(room) / hitDamage(s, HEAVY, room) > 50);
    fastForward(s, 60);
    assert.ok(s.walls.every((w) => w.hp > 0 && Number.isFinite(w.hp)));
  }
});

test('levels are worth buying, and a good mix of kinds keeps up with a single one', () => {
  const room = (mix: [number, number, number?], levels?: ('normal' | 'heavy' | 'collector' | 'splitter')[]) =>
    roomOf(play(6 * H, [], { style: 'cheapest', mix: mixOf(...mix), ...(levels && { levels }) }).state);
  const [without, normal, heavy, two, half, three] = [room([0, 0], []), room([0, 0]), room([1, 0]), room([0.5, 0.5]), room([0.5, 0]), room([0.34, 0.33, 0.33])];
  const text = JSON.stringify({ without, normal, heavy, two, half, three });
  assert.ok(without < normal * 0.75, text);
  const single = Math.max(normal, heavy);
  assert.ok(two > single * 0.95 && two < single * 1.2, text);
  assert.ok(Math.min(half, three) > single * 0.9, text);
});

test('there is a jump to look forward to at least once an hour', () => {
  // Until the first new run, and in the one after it.
  const run = play(8 * H, [], { style: 'cheapest', newRun: (s) => s.runs === 0 });
  let most = 0;
  let level = 0;
  let last = H;
  for (const p of run.purchases) if (p.id === 'normal') {
    if (level > 0 && p.t > run.newRuns[0]! && last < run.newRuns[0]!) [level, last] = [0, run.newRuns[0]!];
    most = Math.max(most, ++level);
    if (level % JUMP_EVERY !== 0) continue;
    assert.ok(p.t - last < 1.6 * H, `level ${level} after ${p.t - last} s`);
    last = p.t;
  }
  assert.ok(most > 4 * JUMP_EVERY, `level ${most} after 8 hours`);
});
