import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ballCountAt,
  BALL_R, BOOST_SECONDS, COLLECTOR, GOLDEN, HEAVY, lnDamageAt, lnWallHealth, milestoneBonus, OFFLINE_CAP_SECONDS, paidByWear, ROOM_H, ROOM_W, roomBonus, upgradeCost, wallHealth, wallReward,
} from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { goldenSide } from '../src/game/golden.ts';
import { isUnlocked, kindOfBall, NORMAL, normalBalls, setKind, setKindIn, useMix, withMix } from '../src/game/kinds.ts';
import { format, MAX } from '../src/game/numbers.ts';
import { boostEarns, buyBreaker, currentBreakerCost, hasBreaker, buyBoost, buyUpgrade, currentBoostCost } from '../src/game/shop.ts';
import { type Ball, ballSpeed, catchUp, damagedSide, fastForward, hitDamage, hitPay, incomePerSecond, openPay, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, roomOf } from '../src/game/state.ts';

function withLevels(power: number, balls: number, speed: number, layer = 0): GameState {
  const s = newGame(0);
  Object.assign(s.levels, { power, balls, speed });
  for (const w of s.walls) { w.layer = layer; w.hp = wallHealth(layer); }
  return s;
}
function run(s: GameState, seconds: number, dt: number, open = true) {
  const balls: Ball[] = [];
  syncBalls(balls, s);
  const events = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) events.push(...step(s, balls, dt, open));
  return { balls, events };
}

test('balls stay in the room at any speed and frame length', () => {
  for (const dt of [1 / 120, 1 / 60, 0.25, 2, 30]) {
    const s = withLevels(0, 29, 25);
    s.boostSeconds = 300;
    const balls: Ball[] = [];
    syncBalls(balls, s);
    for (let i = 0; i < 200; i++) {
      step(s, balls, dt);
      for (const b of balls) {
        assert.ok(b.x >= BALL_R && b.x <= ROOM_W - BALL_R && b.y >= BALL_R && b.y <= ROOM_H - BALL_R);
      }
    }
  }
});

test('frame length does not change the number of hits', () => {
  const count = (dt: number) => run(withLevels(0, 9, 10, 200), 60, dt).events.length;
  const slow = count(1);
  for (const dt of [1 / 120, 1 / 30, 0.1]) assert.ok(Math.abs(count(dt) - slow) <= 2);
});

test('every hit damages the wall it touched, and a broken wall reveals a tougher one', () => {
  const s = newGame(0);
  const { events } = run(s, 30, 1 / 60);
  assert.deepEqual(new Set(events.map((e) => e.side)), new Set([0, 1, 2, 3]));
  const broken = events.filter((e) => e.type === 'break');
  assert.ok(broken.length >= 4);
  assert.equal(s.wallsBroken, broken.length);
  for (const e of broken) assert.ok(wallHealth(e.layer + 1) > wallHealth(e.layer));
  const paid = events.reduce((n, e) => n + (e.type === 'break' ? e.reward + e.worn : e.type === 'room' ? e.bonus + e.milestone : e.worn), 0);
  assert.equal(s.tokens, paid);
  assert.equal(events.filter((e) => e.type === 'room').length, roomOf(s));
});

test('time away earns what the same time on screen earns', () => {
  for (const [power, balls, speed, layer, seconds, boost] of [
    [20, 2, 2, 19, 1800, 0], [84, 9, 14, 97, 3600, 0], [84, 9, 14, 97, 600, 300], [300, 29, 25, 400, 8 * 3600, 0],
  ] as const) {
    const a = withLevels(power, balls, speed, layer);
    a.boostSeconds = boost;
    const b = structuredClone(a);
    run(a, seconds, 0.5, false);
    fastForward(b, seconds);
    assert.equal(b.boostSeconds, a.boostSeconds);
    assert.ok(Math.abs(b.wallsBroken - a.wallsBroken) <= Math.max(4, a.wallsBroken * 0.03), `${a.wallsBroken} vs ${b.wallsBroken}`);
    assert.ok(Math.abs(b.tokens / a.tokens - 1) < 0.12, `${a.tokens} vs ${b.tokens}`);
  }
});

test('every mix of balls earns the same away as on screen', () => {
  for (const [heavy, collector, boost, seconds] of [
    [10, 0, 0, 3600], [5, 0, 0, 3600], [1, 0, 0, 3600], [5, 0, 300, 600], [10, 0, 300, 600],
    [0, 10, 0, 3600], [0, 3, 0, 3600], [4, 3, 0, 3600], [7, 3, 0, 3600], [4, 3, 300, 600], [0, 10, 300, 600],
  ] as const) {
    const a = withLevels(84, 9, 14, 97);
    setKind(a, 'heavy', heavy);
    setKind(a, 'collector', collector);
    assert.deepEqual([a.heavy, a.collector], [heavy, collector]);
    a.boostSeconds = boost;
    const b = structuredClone(a);
    const rate = incomePerSecond(a, boost > 0);
    run(a, seconds, 0.5, false);
    fastForward(b, seconds);
    assert.ok(rate > 0 && Number.isFinite(rate));
    assert.ok(Math.abs(b.wallsBroken - a.wallsBroken) <= Math.max(4, a.wallsBroken * 0.03), `${a.wallsBroken} vs ${b.wallsBroken}`);
    assert.ok(Math.abs(b.tokens / a.tokens - 1) < 0.12, `${a.tokens} vs ${b.tokens}`);
  }
});

test('heavy balls unlock when room 25 is cleared, and triple speed is only sold with a normal ball, at one price for every mix', () => {
  const s = withLevels(30, 3, 0, 24);
  setKind(s, 'heavy', 2);
  assert.equal(isUnlocked(s, 'heavy'), false);
  assert.equal(s.heavy, 0);
  for (const w of s.walls) w.layer = 25;
  setKind(s, 'heavy', 99);
  assert.equal(s.heavy, 4);
  assert.equal(normalBalls(s), 0);
  s.tokens = 1e9;
  assert.equal(buyBoost(s), false);
  assert.equal(s.tokens, 1e9);
  const price = currentBoostCost(s);
  setKind(s, 'heavy', NaN);
  assert.equal(currentBoostCost(s), price);
  assert.equal(s.heavy, 0);
  assert.equal(buyBoost(s), true);
});

test('collectors unlock when room 50 is cleared and are paid for every hit', () => {
  const s = withLevels(60, 3, 0, 49);
  setKind(s, 'collector', 4);
  assert.equal(s.collector, 0);
  for (const w of s.walls) { w.layer = 50; w.hp = wallHealth(50); }
  setKind(s, 'heavy', 3);
  setKind(s, 'collector', 2);
  assert.deepEqual([s.heavy, s.collector, normalBalls(s)], [2, 2, 0]);
  setKind(s, 'collector', 4);
  assert.equal(normalBalls(s), 0);
  const { events } = run(s, 60, 0.1);
  const paid = events.reduce((n, e) => n + (e.type === 'room' ? e.bonus + e.milestone : e.paid + e.worn + (e.type === 'break' ? e.reward : 0)), 0);
  assert.ok(events.length > 0 && events.every((e) => e.type === 'room' || e.paid > 0));
  assert.equal(s.tokens, paid);
});

test('steel takes full damage from heavy balls, a third from others, and never nothing', () => {
  const s = withLevels(84, 9, 14, 112);
  const [normal, heavy, collector] = [NORMAL, HEAVY, COLLECTOR].map((kind) => hitDamage(s, kind, 112) / hitDamage(s, kind, 105));
  assert.equal(heavy, 1);
  assert.ok(Math.abs(normal! - 1 / 3) < 0.01 && Math.abs(collector! - 1 / 3) < 0.01);
  assert.equal(hitPay(s, COLLECTOR, 112) > 0, true);
  for (const kind of [NORMAL, HEAVY, COLLECTOR]) assert.ok(hitDamage(withLevels(0, 0, 0), kind, 112) >= 1);
  // The price of a boost does not drop in steel rooms.
  assert.ok(Math.abs(currentBoostCost(withLevels(84, 9, 14, 110)) / currentBoostCost(withLevels(84, 9, 14, 109)) - 1) < 0.15);
});

test('a steel breaker makes all balls hurt one stretch of steel fully, and is then used up', () => {
  const s = withLevels(100, 9, 14, 119);
  s.tokens = 1e30;
  assert.equal(buyBreaker(s), false); // unlocks when room 120 is cleared
  for (const w of s.walls) { w.layer = 150; w.hp = wallHealth(150); }
  assert.equal(buyBreaker(s), true);
  const left = s.tokens;
  assert.equal(buyBreaker(s), false); // one at a time
  assert.equal(s.tokens, left);
  for (const kind of [NORMAL, HEAVY, COLLECTOR]) assert.equal(hitDamage(s, kind, 212), hitDamage(s, kind, 205));
  assert.ok(hitDamage(s, NORMAL, 312) < hitDamage(s, NORMAL, 305));
  for (const w of s.walls) w.layer = 219;
  assert.equal(hasBreaker(s), true);
  for (const w of s.walls) w.layer = 220;
  assert.equal(hasBreaker(s), false);
  assert.equal(buyBreaker(s), true);
  assert.equal(s.breaker, 320);
});

test('a steel breaker costs the same however early it is bought, less in the middle of the steel, and not less after a new run', () => {
  const at = (layer: number, furthest = 400) => { const s = withLevels(100, 9, 14, layer); s.furthest = furthest; return currentBreakerCost(s); };
  assert.equal(at(120), at(205));
  assert.equal(at(205), at(210));
  assert.ok(at(215) < at(210) && at(219) < at(215) && at(219) > 0);
  assert.equal(at(0), at(110));
  assert.ok(at(0) > 1000 * wallReward(0, 0));
  // A breaker does not change the price of triple speed.
  const s = withLevels(100, 9, 14, 112);
  const price = currentBoostCost(s);
  s.breaker = 120;
  assert.equal(currentBoostCost(s), price);
});

test('a steel breaker works the same away as on screen, and time away tells when it was used up', () => {
  for (const heavy of [0, 5]) {
    const a = withLevels(100, 9, 14, 108);
    setKind(a, 'heavy', heavy);
    const [without, bought] = [structuredClone(a), structuredClone(a)];
    a.breaker = bought.breaker = 120;
    const b = structuredClone(a);
    run(a, 1800, 0.5, false);
    fastForward(b, 1800);
    assert.ok(Math.abs(b.wallsBroken - a.wallsBroken) <= Math.max(4, a.wallsBroken * 0.03), `${a.wallsBroken} vs ${b.wallsBroken}`);
    assert.ok(Math.abs(b.tokens / a.tokens - 1) < 0.12, `${a.tokens} vs ${b.tokens}`);
    fastForward(without, 300);
    fastForward(bought, 300);
    assert.ok(bought.wallsBroken > without.wallsBroken * (heavy === 0 ? 1.6 : 1.1), `${bought.wallsBroken} with, ${without.wallsBroken} without`);
  }
  const away = (seconds: number) => { const s = withLevels(130, 9, 14, 108); s.breaker = 120; s.countedTo = 1e12; return catchUp(s, 1e12 + seconds * 1000).breakerUsed; };
  assert.deepEqual([away(5), away(8 * 3600)], [false, true]);
});

test('steel rooms earn the same away as on screen, for every mix, going in and coming out', () => {
  for (const [heavy, collector, boost] of [[0, 0, 0], [10, 0, 0], [0, 10, 0], [5, 5, 0], [4, 3, 300]] as const) {
    const a = withLevels(100, 9, 14, 108);
    setKind(a, 'heavy', heavy);
    setKind(a, 'collector', collector);
    a.boostSeconds = boost;
    const b = structuredClone(a);
    run(a, 3600, 0.5, false);
    fastForward(b, 3600);
    assert.ok(roomOf(a) > 112, `room ${roomOf(a)}`);
    assert.ok(Math.abs(b.wallsBroken - a.wallsBroken) <= Math.max(4, a.wallsBroken * 0.03), `${a.wallsBroken} vs ${b.wallsBroken}`);
    assert.ok(Math.abs(b.tokens / a.tokens - 1) < 0.12, `${a.tokens} vs ${b.tokens}`);
  }
});

test('walls and rooms pay up to 40% more while the game is open, by part of normal balls', () => {
  for (const [heavy, extra] of [[0, 1.4], [5, 1.2], [10, 1]] as const) {
    const s = withLevels(84, 9, 14, 97);
    setKind(s, 'heavy', heavy);
    const [open, closed] = [structuredClone(s), structuredClone(s)];
    run(open, 600, 0.5);
    run(closed, 600, 0.5, false);
    assert.equal(open.wallsBroken, closed.wallsBroken);
    assert.ok(Math.abs(incomePerSecond(s) / incomePerSecond(s, false, false) - extra) < 1e-6);
    // Milestones pay the same either way.
    const milestone = roomOf(closed) >= 100 ? milestoneBonus(99, 0) : 0;
    assert.ok(Math.abs((open.tokens - milestone) / (closed.tokens - milestone) - extra) < 0.01);
  }
});

test('two mixes are kept apart, and a bought ball is always normal', () => {
  const s = withLevels(60, 9, 0, 30);
  s.tokens = 1e30;
  useMix(s, 'away');
  assert.deepEqual([s.heavy, s.collector], [10, 0]); // suggested, before collectors
  useMix(s, 'playing');
  assert.equal(normalBalls(s), 10);
  for (const w of s.walls) w.layer = 60;
  useMix(s, 'away');
  assert.deepEqual([s.heavy, s.collector], [0, 10]);
  setKind(s, 'collector', 3);
  setKind(s, 'heavy', 7);
  assert.equal(buyUpgrade(s, 'balls'), true);
  assert.deepEqual([s.heavy, s.collector, normalBalls(s)], [7, 3, 1]);
  useMix(s, 'playing');
  setKind(s, 'collector', 2);
  setKind(s, 'heavy', 3);
  for (let i = 0; i < 9; i++) {
    const normal = normalBalls(s);
    assert.equal(buyUpgrade(s, 'balls'), true);
    assert.deepEqual([s.heavy, s.collector, normalBalls(s)], [3, 2, normal + 1]);
  }
  // The away mix takes the new balls in by proportion; the playing mix comes back unchanged.
  useMix(s, 'away');
  assert.deepEqual([s.heavy, s.collector, normalBalls(s)], [14, 6, 0]);
  useMix(s, 'playing');
  assert.deepEqual([s.heavy, s.collector, normalBalls(s)], [3, 2, 15]);
  const early = withLevels(0, 3, 0, 3);
  useMix(early, 'away');
  assert.deepEqual([early.mix, early.heavy], ['playing', 0]);
});

test('boosts bought soon after each other cost more, and the price is back after 15 minutes, also when away', () => {
  const s = withLevels(60, 9, 0, 60);
  const normal = currentBoostCost(s);
  const buy = () => { s.tokens = 1e30; const price = currentBoostCost(s); assert.ok(buyBoost(s)); return price / normal; };
  const prices = [buy(), buy(), buy(), buy(), buy()];
  assert.deepEqual(prices.slice(0, 2), [1, 1]);
  assert.ok(prices[2]! > 1.3 && prices[3]! > 1.8 && prices[4] === prices[3], `${prices}`);
  const later = (away: boolean, seconds: number) => {
    const t = structuredClone(s);
    if (away) fastForward(t, seconds);
    else step(t, [], seconds);
    Object.assign(t, { walls: structuredClone(s.walls) });
    return currentBoostCost(t);
  };
  assert.equal(later(false, 300), later(true, 300));
  assert.ok(later(true, 300) > normal && later(true, 300) < currentBoostCost(s));
  assert.deepEqual([later(false, 900), later(true, 900)], [normal, normal]);
});

test('a mix that is not in use can be seen and changed without touching the balls in the room', () => {
  const s = withLevels(60, 9, 0, 60);
  setKind(s, 'heavy', 4);
  s.refill = 30;
  const room = (g: GameState) => [g.mix, g.heavy, g.collector, normalBalls(g)];
  assert.deepEqual(room(withMix(s, 'away')), ['away', 0, 10, 0]);
  assert.equal(s.mixes.away, null, 'looking changes nothing');
  setKindIn(s, 'away', 'heavy', 5);
  setKindIn(s, 'away', 'collector', 2);
  assert.deepEqual(room(s), ['playing', 4, 0, 6]);
  assert.equal(s.refill, 30);
  assert.deepEqual(room(withMix(s, 'away')), ['away', 5, 2, 3]);
  setKindIn(s, 'playing', 'heavy', 1);
  assert.deepEqual([...room(s), s.refill], ['playing', 1, 0, 9, 0]);
});

test('the away mix takes over by itself, after a running boost, and the playing mix is back afterwards', () => {
  const start = () => { const s = withLevels(84, 9, 14, 97); s.countedTo = 1e12; return s; };
  const hour = 3600_000;
  const a = start();
  const report = catchUp(a, 1e12 + hour);
  assert.equal(report.awayMix, true);
  assert.deepEqual([a.mix, a.heavy, a.collector], ['playing', 0, 0]);
  const b = start();
  useMix(b, 'away');
  assert.equal(report.tokens, fastForward(b, 3600).tokens);
  assert.ok(report.tokens > fastForward(start(), 3600).tokens);

  // Left with 300 s of boost: the normal balls use it up first.
  const c = start();
  c.boostSeconds = 300;
  const boosted = catchUp(c, 1e12 + 200_000);
  const d = start();
  d.boostSeconds = 300;
  assert.equal(boosted.awayMix, false);
  assert.equal(boosted.tokens, fastForward(d, 200).tokens);
  assert.equal(Math.round(c.boostSeconds), 100);

  // Before heavy balls there is no away mix.
  const early = withLevels(5, 1, 0, 3);
  early.countedTo = 1e12;
  assert.equal(catchUp(early, 1e12 + hour).awayMix, false);
  assert.deepEqual([early.mix, early.heavy], ['playing', 0]);
});

test('changing kinds in the middle of play keeps every ball inside the room', () => {
  const s = withLevels(30, 29, 25, 170);
  const balls: Ball[] = [];
  syncBalls(balls, s);
  for (let i = 0; i < 3000; i++) {
    setKind(s, 'heavy', (i * 7) % 31);
    if (i % 3 === 0) setKind(s, 'collector', (i * 5) % 31);
    if (i % 4 === 0) setKind(s, 'splitter', (i * 11) % 31);
    if (i % 50 === 0) s.split = 0.3;
    assert.ok(normalBalls(s) >= 0 && s.heavy + s.collector + s.splitter <= 30);
    step(s, balls, 1 / 60);
    balls.forEach((b, n) => {
      const r = kindOfBall(s, n).radius;
      assert.ok(b.x >= r && b.x <= ROOM_W - r && b.y >= r && b.y <= ROOM_H - r);
    });
  }
});

test('time away counts whole rooms once', () => {
  const s = withLevels(50, 5, 5);
  const p = fastForward(s, 600);
  let expected = 0;
  for (const w of s.walls) {
    for (let l = 0; l < w.layer; l++) expected += wallReward(l, 0);
    expected += paidByWear(wallReward(w.layer, 0), w.hp / wallHealth(w.layer));
  }
  for (let r = 0; r < roomOf(s); r++) expected += roomBonus(r, 0) + milestoneBonus(r, 0);
  assert.equal(p.tokens, expected);
  assert.equal(p.rooms, roomOf(s));
});

test('each milestone pays once, on screen and away', () => {
  const start = () => { const s = withLevels(60, 5, 5, 20); s.levels.bounty = 0; return s; };
  const a = start();
  const { events } = run(a, 900, 0.5);
  const paid = events.flatMap((e) => (e.type === 'room' && e.milestone > 0 ? [[e.room, e.milestone]] : []));
  assert.deepEqual(paid, [[25, milestoneBonus(24, 0)], [50, milestoneBonus(49, 0)]]);
  assert.deepEqual(fastForward(start(), 900).milestones, [25, 50]);
  // About five normal rooms.
  assert.equal(milestoneBonus(24, 0), 5 * (4 * wallReward(24, 0) + roomBonus(24, 0)));
  assert.equal(milestoneBonus(23, 0), 0);
});

test('no wall gets more than one room ahead, and no hit is wasted', () => {
  const lead = (s: GameState) => Math.max(...s.walls.map((w) => w.layer)) - roomOf(s);
  for (const power of [0, 25, 60]) {
    const s = withLevels(power, 0, 3, 20);
    const balls: Ball[] = [];
    syncBalls(balls, s);
    for (let i = 0; i < 3000; i++) {
      const before = roomOf(s) * 1e6 + s.wallsBroken;
      const hp = s.walls.reduce((n, w) => n + w.hp, 0);
      const events = step(s, balls, 0.1);
      assert.ok(lead(s) <= 1);
      if (events.length > 0 && roomOf(s) * 1e6 + s.wallsBroken === before) {
        assert.ok(s.walls.reduce((n, w) => n + w.hp, 0) < hp);
      }
    }
  }
  const away = withLevels(25, 0, 3, 20);
  fastForward(away, 5000);
  assert.ok(lead(away) <= 1);
});

test('a waiting wall passes its hits to the wall furthest behind, also in older saves', () => {
  const s = withLevels(40, 3, 3, 20);
  s.walls[1] = { layer: 23, hp: wallHealth(23) };
  s.walls[2].hp = 5;
  s.walls[3].hp -= 1;
  assert.equal(damagedSide(s, 0), 0);
  assert.equal(damagedSide(s, 1), 0);
  const copy = structuredClone(s);
  run(s, 200, 0.1);
  fastForward(copy, 200);
  for (const state of [s, copy]) assert.ok(Math.max(...state.walls.map((w) => w.layer)) - roomOf(state) <= 1);
});

test('time away is capped, and a clock that moved backwards gives nothing and takes nothing', () => {
  const at = (ms: number) => { const s = withLevels(20, 2, 2); s.countedTo = 1e12; return { report: catchUp(s, 1e12 + ms), s }; };
  const cap = at(OFFLINE_CAP_SECONDS * 1000);
  const month = at(30 * 86400_000);
  assert.equal(cap.report.capped, false);
  assert.equal(month.report.capped, true);
  assert.equal(month.report.tokens, cap.report.tokens);
  const back = at(-5 * 86400_000);
  assert.equal(back.report.tokens, 0);
  assert.equal(back.report.seconds, 0);
  assert.equal(back.s.tokens, 0);
  assert.equal(back.s.countedTo, 1e12 - 5 * 86400_000);
});

test('buying spends tokens and never goes below zero', () => {
  const s = newGame(0);
  assert.equal(buyUpgrade(s, 'power'), false);
  s.tokens = upgradeCost('power', 0);
  assert.equal(buyUpgrade(s, 'power'), true);
  assert.equal(s.tokens, 0);
  assert.equal(s.levels.power, 1);
  s.tokens = 1e6;
  s.levels.balls = 29;
  assert.equal(buyUpgrade(s, 'balls'), false);
  assert.equal(s.tokens, 1e6);
});

test('a boost triples the speed of normal balls only, runs out, and pays for itself', () => {
  const s = withLevels(20, 2, 2, 19);
  s.tokens = 1e9;
  for (let i = 0; i < 5; i++) assert.equal(buyBoost(s), true);
  assert.equal(buyBoost(s), false);
  assert.equal(s.boostSeconds, 5 * BOOST_SECONDS);
  const plain = withLevels(0, 0, 0, 300);
  const fast = withLevels(0, 0, 0, 300);
  fast.boostSeconds = 60;
  const ratio = run(fast, 60, 1 / 60).events.length / run(plain, 60, 1 / 60).events.length;
  assert.ok(Math.abs(ratio - 3) < 0.1);
  for (const kind of [HEAVY, COLLECTOR]) assert.equal(ballSpeed(plain, kind, true), ballSpeed(plain, kind, false));
  assert.equal(Math.round(fast.boostSeconds * 1000), 0);
});

test('numbers stay finite and readable at the extremes', () => {
  const s = withLevels(100_000, 29, 25, 1_000_000);
  s.levels.bounty = 100_000;
  s.tokens = MAX;
  run(s, 10, 1 / 60);
  fastForward(s, OFFLINE_CAP_SECONDS);
  assert.ok(Number.isFinite(s.tokens) && Number.isFinite(incomePerSecond(s)));
  assert.ok(s.walls.every((w) => Number.isFinite(w.hp) && w.hp > 0));
  assert.ok(lnWallHealth(1e6) - lnDamageAt(1e5) >= Math.log(100));
  assert.deepEqual(
    [0, 999, 1000, 999_499, 999_999, 48_100_000, 3.4e18, 3.4e45, Infinity, NaN].map((x) => format(x)),
    ['0', '999', '1.00K', '999K', '1.00M', '48.1M', '3.40Qi', '3.40e45', '1.0e300', '0'],
  );
});

test('Triple speed is worth its price with normal balls, and not with hardly any', () => {
  const at = (room: number, heavy: number): GameState => { const s = newGame(0); jumpToRoom(s, room); setKind(s, 'heavy', heavy); return s; };
  for (const room of [40, 226, 700]) {
    const s = at(room, 0);
    for (const recentBoosts of [0, 1, 2]) assert.ok(boostEarns(s) > currentBoostCost({ ...s, recentBoosts }), `room ${room}`);
    setKind(s, 'heavy', ballCountAt(s.levels.balls) - 1);
    assert.equal(normalBalls(s), 1);
    assert.ok(boostEarns(s) < currentBoostCost(s), `room ${room}`);
  }
  // About what it really earns, on screen. Not for long: without buying anything, the walls soon get too tough. Golden walls come on top.
  for (const heavy of [0, 10]) {
    const [plain, boosted] = [at(226, heavy), { ...at(226, heavy), boostSeconds: 180 }];
    for (const s of [plain, boosted]) {
      run(s, 180, 0.1);
      for (let layer = 225; layer < roomOf(s); layer++) if (goldenSide(s, layer) !== null) s.tokens -= (GOLDEN.pay - 1) * wallReward(layer, s.levels.bounty) * openPay(s, true);
    }
    const [real, said] = [(boosted.tokens - plain.tokens) / 3, boostEarns(at(226, heavy))];
    assert.ok(Math.abs(said / real - 1) < 0.4, `${said} said, ${real} earned`);
  }
});
