import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mixOf } from '../scripts/player.ts';
import { ballLevelCost, damageAt, lnWallHealth, lnWallReward, payoutAt, upgradeCost, wallHealth, wallReward, wallUnit } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { amount, format, formatLn, inUnit, MAX, unitFor } from '../src/game/numbers.ts';
import { startNewRun } from '../src/game/runs.ts';
import { fromText, toText } from '../src/game/save.ts';
import { buyUpgrade, canBuyMany, nextBallLevelCost, nextCost } from '../src/game/shop.ts';
import { type Ball, catchUp, fastForward, hitDamage, incomePerSecond, lookAhead, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, MAX_LAYER, newGame, restore, roomOf } from '../src/game/state.ts';
import { grantTokens, keepInRange } from '../src/game/tokens.ts';
import { NORMAL } from '../src/game/kinds.ts';

const at = (room: number, change: Partial<GameState> = {}): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  return Object.assign(s, change);
};
/** The size of an amount: the power of ten, whatever unit it is in. */
const size = (x: number, unit: number): number => Math.log10(x) + unit;

test('numbers of any size are short', () => {
  assert.deepEqual([[950, 0], [1250, 0], [3.4e45, 0], [3.44e120, 0]].map(([x, u]) => format(x!, u)), ['950', '1.25K', '3.40e45', '3.4e120']);
  assert.deepEqual([[3.44e120, 200], [9.96e120, 200], [3.44e105, 1100], [9.7e105, 1100], [2e93, 41300], [5e99, 1_390_000]].map(([x, u]) => format(x!, u)),
    ['3.4e320', '1.0e321', 'e1205', 'e1205', 'e41393', 'e1.39M']);
  assert.equal(format(0, 500), '0');
  assert.equal(format(5e-99, 100), format(50), 'the same number in another unit');
  assert.equal(formatLn(Math.log(1250)), '1.25K');
  assert.equal(formatLn(20_000 * Math.LN10), 'e20000');
});

test('an amount goes on where a normal number ends, and does not jump on the way', () => {
  assert.equal(amount(() => 42, () => 0, 0), 42);
  assert.ok(Math.abs(inUnit(320 * Math.LN10, 200) / 1e120 - 1) < 1e-9);
  assert.equal(unitFor(249), 0);
  assert.equal(unitFor(251), 100);
  assert.equal(unitFor(251, 100), 100);
  let before = 0;
  for (let layer = 0; layer < 20_000; layer++) {
    const now = size(wallHealth(layer), wallUnit(layer));
    if (layer > 400) assert.ok(now > before + 0.03 && now < before + 0.07, `room ${layer + 1}: ${before} to ${now}`);
    before = now;
  }
  for (let level = 1; level < 30_000; level += 7) {
    const more = upgradeCost('power', level + 1, 900) / upgradeCost('power', level, 900);
    const cost = upgradeCost('power', level, 900);
    if (cost > 1e-250 && cost < MAX / 2) assert.ok(Math.abs(more - 1.15) < 1e-6, `level ${level}`);
  }
});

test('nothing is infinite or zero, however far', () => {
  for (const room of [4000, 5500, 20_000, 300_000, 1_000_000, 10_000_000]) {
    const s = at(room);
    mixOf(0.3, 0.3, 0.2)(s);
    for (const x of [secondsPerRoom(s), incomePerSecond(s), nextCost(s, 'power'), nextCost(s, 'bounty'), nextBallLevelCost(s, 'heavy'), hitDamage(s, NORMAL, room - 1), wallHealth(room - 1)]) {
      assert.ok(Number.isFinite(x) && x > 0 && x < MAX, `room ${room}: ${x}`);
    }
    // Upgrades cost some minutes of income there, as everywhere.
    const wait = nextCost(s, 'power') / incomePerSecond(s);
    assert.ok(wait > 1 && wait < secondsPerRoom(s) * 3, `room ${room}: ${wait} s`);
    fastForward(s, 60);
    assert.ok(s.tokens > 0 && s.walls.every((w) => w.hp > 0 && Number.isFinite(w.hp)));
  }
  assert.ok(Number.isFinite(lnWallHealth(MAX_LAYER)) && Number.isFinite(lnWallReward(MAX_LAYER, 1e8)));
  for (const x of [damageAt(1e9), payoutAt(1e9), ballLevelCost(1e9)]) assert.ok(x <= MAX);
});

test('changing to a larger unit changes nothing for the player', () => {
  const s = at(3000);
  Object.assign(s, { unit: 0, tokens: 7e255 });
  const [text, can, before] = [format(s.tokens, s.unit), canBuyMany(s, 'power', 3), nextCost(s, 'power')];
  const factor = keepInRange(s);
  assert.ok(factor < 1 && s.unit > 0);
  assert.equal(format(s.tokens, s.unit), text);
  assert.ok(Math.abs(nextCost(s, 'power') / (before * factor) - 1) < 1e-9);
  assert.equal(canBuyMany(s, 'power', 3), can);
  assert.equal(keepInRange(s), 1, 'only once');
  assert.ok(buyUpgrade(s, 'power'));
});

test('playing across a change of unit earns the same on screen and away', () => {
  // The first room where tokens are in a larger unit, and a player some rooms before it who clears many.
  const change = Array.from({ length: 3000 }, (_, i) => 4000 + i).find((room) => at(room).unit > 0)!;
  const make = () => { const s = at(change - 25); s.levels.power += 75; return s; };
  assert.equal(make().unit, 0);
  const [shown, away] = [make(), make()];
  const ahead = lookAhead(away, 7200);
  const balls: Ball[] = [];
  syncBalls(balls, shown);
  let seed = 7;
  scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 14_400; i++) step(shown, balls, 0.5, false);
  const report = fastForward(away, 7200);
  const text = JSON.stringify([shown, away].map((s) => [roomOf(s), size(s.tokens, s.unit), s.unit]).concat([[ahead.rooms, size(ahead.tokens, 0), 0]]));
  assert.ok(shown.unit > 0 && away.unit > 0, text);
  assert.ok(Math.abs(size(shown.tokens, shown.unit) - size(away.tokens, away.unit)) < 0.02, text);
  assert.ok(Math.abs(size(report.tokens, away.unit) - size(away.tokens, away.unit)) < 0.001, 'the report is in the unit of the player');
  assert.ok(Math.abs(size(ahead.tokens, 0) - size(away.tokens, away.unit)) < 0.05, text);
  // Also when only the second part of a time away changes it: a boost runs out first.
  const boosted = make();
  boosted.boostSeconds = 100;
  const all = catchUp(boosted, 7200_000);
  assert.ok(boosted.unit > 0 && Math.abs(size(all.tokens, boosted.unit) - size(boosted.tokens, boosted.unit)) < 0.001);
});

test('it is saved, and a new run counts from the start again', () => {
  const s = at(9000);
  grantTokens(s, incomePerSecond(s) * 1000, 'test');
  assert.ok(s.unit > 0);
  assert.deepEqual(fromText(toText(s), 0), { state: s });
  const { unit: _u, ...old } = at(2000);
  assert.equal(restore(JSON.parse(JSON.stringify(old)), 0, 300)!.unit, 0);
  assert.ok(startNewRun(s));
  assert.deepEqual([s.unit, s.tokens, s.furthest], [0, 0, 8999]);
  assert.equal(wallReward(0, 0, s.unit), 5);
});
