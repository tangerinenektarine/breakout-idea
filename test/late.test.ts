import assert from 'node:assert/strict';
import { test } from 'node:test';
import { meanFurthest, type Options, play, switchForSteel } from '../scripts/player.ts';
import { BOOST_MULTIPLIER, LATE, LATE_EVERY, lateAt, upgradeDef } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { setKind } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { buyUpgrade, canBuyMany, isOpen, plainIncome } from '../src/game/shop.ts';
import { type Ball, fastForward, incomePerSecond, lookAhead, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, restore } from '../src/game/state.ts';

const H = 3600;
const at = (room: number, boostHits = 0, nightPay = 0): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  Object.assign(s.levels, { speed: 25, balls: 29, boostHits, nightPay });
  return s;
};

test('they can be bought once the one before is at its maximum, and start over with a new run', () => {
  const s = at(400);
  s.tokens = 1e60;
  for (const [id, before] of [['boostHits', 'speed'], ['nightPay', 'balls']] as const) {
    s.levels[before] -= 1;
    assert.ok(!isOpen(s, id) && !canBuyMany(s, id, 1) && !buyUpgrade(s, id), id);
    assert.ok(buyUpgrade(s, before) && s.levels[before] === upgradeDef(before).maxLevel);
    assert.ok(isOpen(s, id) && buyUpgrade(s, id) && s.levels[id] === 1, id);
  }
  Object.assign(s, { boostHitsSeen: true });
  assert.ok(startNewRun(s));
  assert.deepEqual([s.levels.boostHits, s.levels.nightPay, isOpen(s, 'boostHits'), s.boostHitsSeen], [0, 0, false, true]);
});

test('every level adds a little, and every tenth a step', () => {
  for (const id of ['boostHits', 'nightPay'] as const) {
    assert.equal(lateAt(id, 0), 1);
    for (let n = 0; n < 200; n++) assert.ok(Math.abs(lateAt(id, n + 1) - lateAt(id, n) - LATE[id].gain - ((n + 1) % LATE_EVERY === 0 ? LATE[id].step : 0)) < 1e-9);
  }
});

test('Smash only works with Triple speed and on normal balls', () => {
  const [without, bought] = [at(420), at(420, 40)];
  assert.equal(secondsPerRoom(bought), secondsPerRoom(without));
  assert.ok(Math.abs(secondsPerRoom(without, true) / secondsPerRoom(bought, true) / lateAt('boostHits', 40) - 1) < 0.02);
  assert.ok(Math.abs(secondsPerRoom(without) / secondsPerRoom(without, true) / BOOST_MULTIPLIER - 1) < 0.02);
  for (const s of [without, bought]) setKind(s, 'heavy', 30);
  assert.equal(secondsPerRoom(bought, true), secondsPerRoom(without, true));
});

test('Night only works while the game is closed, on everything that is earned', () => {
  for (const collectors of [0, 15]) {
    const [without, bought] = [at(420), at(420, 0, 40)];
    for (const s of [without, bought]) setKind(s, 'collector', collectors);
    assert.equal(incomePerSecond(bought), incomePerSecond(without));
    assert.equal(plainIncome(bought), plainIncome(without), 'so gifts, goals and prices stay the same');
    const near = (a: number, b: number) => assert.ok(Math.abs(a / b / lateAt('nightPay', 40) - 1) < 0.001, `${a / b}`);
    near(incomePerSecond(bought, false, false), incomePerSecond(without, false, false));
    near(lookAhead(bought, 8 * H).tokens, lookAhead(without, 8 * H).tokens);
    near(fastForward(bought, 4 * H).tokens, fastForward(without, 4 * H).tokens);
  }
});

test('time away earns the same as time on screen, with both and with a boost that is still running', () => {
  for (const [boostSeconds, collectors] of [[0, 10], [300, 0], [300, 10]] as const) {
    const make = () => { const s = at(430, 35, 25); setKind(s, 'collector', collectors); s.boostSeconds = boostSeconds; return s; };
    const [shown, away] = [make(), make()];
    const balls: Ball[] = [];
    syncBalls(balls, shown);
    let seed = 7;
    scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2 * 2400; i++) step(shown, balls, 0.5, false);
    fastForward(away, 300);
    fastForward(away, 2100);
    assert.ok(Math.abs(shown.tokens / away.tokens - 1) < 0.04, `${boostSeconds} ${collectors}: ${shown.tokens / away.tokens}`);
  }
});

test('older saves start with none', () => {
  const old = JSON.parse(JSON.stringify(at(500)));
  delete old.levels.boostHits;
  delete old.levels.nightPay;
  delete old.boostHitsSeen;
  const s = restore(old, 0, 300)!;
  assert.deepEqual([s.levels.boostHits, s.levels.nightPay, s.boostHitsSeen], [0, 0, false]);
});

const far = (o: Partial<Options>, visits = false) => meanFurthest(play(visits ? 96 * H : 4 * H, Array.from({ length: 8 }, (_, i) => (i + 1) * (visits ? 12 : 0.5) * H), {
  style: 'cheapest', mix: switchForSteel, goals: true, newRun: (s) => s.runs === 0, ...(visits && { cap: true, autoAway: true, present: (t: number) => t < H || t % (12 * H) < 300 }), ...o,
}));

test('each is good for its own way to play, and buying both or never boosting is fine too', () => {
  const [both, boost, night, none] = ([[], ['nightPay'], ['boostHits'], ['boostHits', 'nightPay']] as const).map((skip) => far({ boosts: true, skip }));
  const active = JSON.stringify({ both, boost, night, none });
  assert.ok(boost! > none! * 1.1 && boost! > night! && both! > none! * 1.05 && boost! < none! * 1.6, active);
  const [both2, boost2, night2, none2] = ([[], ['nightPay'], ['boostHits'], ['boostHits', 'nightPay']] as const).map((skip) => far({ skip }, true));
  const visits = JSON.stringify({ both2, boost2, night2, none2 });
  assert.ok(night2! > none2! && night2! > boost2! * 1.01 && both2! > none2! * 0.98 && night2! < none2! * 1.3, visits);
  // Someone who is always there and never boosts gets nothing from them.
  const [calm, calmNone] = [far({}), far({ skip: ['boostHits', 'nightPay'] })];
  assert.ok(calm > calmNone * 0.9, `${calm} ${calmNone}`);
});
