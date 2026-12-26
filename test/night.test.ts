import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mixOf } from '../scripts/player.ts';
import { MAX_GIFTS, UPGRADES, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { startNewRun } from '../src/game/runs.ts';
import { ballLevelsUnlocked, buyBoost, buyUpgrade, levelBall, nextBallLevelCost, nextCost } from '../src/game/shop.ts';
import { catchUp, fastForward, lookAhead } from '../src/game/sim.ts';
import { starsLeft } from '../src/game/stars.ts';
import { type GameState, newGame, restore, roomOf } from '../src/game/state.ts';
import { bringGifts, nightGifts, openSurprise } from '../src/game/surprises.ts';

const H = 3600;
const at = (room: number, mix: readonly [number, number, number?] = [0, 0], change: Partial<GameState> = {}): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  Object.assign(s, change);
  mixOf(...mix)(s);
  return s;
};
function dice(): () => number {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

test('the look ahead is close to what a night really brings, for every mix', () => {
  for (const [room, mix, carried] of [[60, [0, 1], 1], [230, [1, 0], 1], [350, [0.5, 0.5], 1], [430, [0, 0, 1], 1], [700, [0, 1], 5], [1, [1, 0], 5]] as const) {
    const s = at(room, mix, { carried });
    const ahead = lookAhead(s, 8 * H);
    assert.equal(roomOf(s), room - 1, 'looking changes nothing');
    const real = fastForward(s, 8 * H);
    assert.ok(Math.abs(ahead.tokens / real.tokens - 1) < 0.06 && Math.abs(ahead.rooms - real.rooms) <= 1, `room ${room}: ${JSON.stringify(ahead)} and ${JSON.stringify(real)}`);
  }
});

test('heavy balls bring about two gifts in a night, a mix brings part of them, and collectors none', () => {
  const night = (mix: readonly [number, number]) => {
    const s = at(230, [0, 0]);
    s.mixes.away = { heavy: mix[0], collector: mix[1], splitter: 0 };
    const r = catchUp(s, 8 * H * 1000);
    return nightGifts(r.heavyRooms, r.heavySeconds, r.heavy);
  };
  const [heavy, half, none] = [night([1, 0]), night([0.5, 0.5]), night([0, 1])];
  assert.ok(heavy > 1.5 && heavy <= 2, `${heavy}`);
  assert.ok(half > 0.2 && half < heavy / 2 && none === 0, `${half}`);
});

test('many short times away bring no more gifts than a long one, also in the easy first rooms', () => {
  const found = (times: number) => {
    const s = at(1, [1, 0], { carried: 5 });
    let gifts = 0;
    for (let i = 0; i < times; i++) {
      const { rooms, seconds } = fastForward(s, (8 * H) / times);
      gifts += bringGifts(s, rooms, seconds, 1, () => 0.5);
    }
    return gifts + s.giftPart;
  };
  assert.ok(found(1) <= 2.001 && found(96) <= found(1) * 1.05 && found(96) > 0, `${found(1)} ${found(96)}`);
});

test('gifts wait one after the other, survive a reload and a new run, and never pile up without end', () => {
  let s = at(310);
  assert.equal(bringGifts(s, 48, 12 * H, 1, () => 0.5), 3);
  assert.deepEqual([s.surprise, s.gifts], ['tokens', ['tokens', 'tokens']]);
  bringGifts(s, 16, 4 * H, 1, () => 0);
  s.giftPart = 0.5;
  s = restore(JSON.parse(JSON.stringify(s)), 0, 300)!;
  assert.ok(startNewRun(s));
  assert.deepEqual([s.gifts.length, s.giftPart], [3, 0.5]);
  const before = starsLeft(s);
  assert.deepEqual(Array.from({ length: 5 }, () => openSurprise(s)?.id), ['tokens', 'tokens', 'tokens', 'star', undefined]);
  assert.equal(starsLeft(s), before + 1);
  for (let i = 0; i < 20; i++) bringGifts(s, 48, 12 * H, 1, () => 0.5);
  assert.equal(s.gifts.length + 1, MAX_GIFTS);
  const odd = restore({ ...JSON.parse(JSON.stringify(s)), surprise: null, gifts: ['gold', 'star', 3], giftPart: 9 }, 0, 300)!;
  assert.deepEqual([odd.surprise, odd.gifts, odd.giftPart], ['star', [], 0]);
  const { gifts: _g, giftPart: _p, ...old } = s;
  assert.deepEqual(restore(JSON.parse(JSON.stringify(old)), 0, 300)!.gifts, []);
});

/** A week of visits of ten minutes with normal balls, and nights with this mix. Stars are used for tokens. */
function week(room: number, gap: number, carried: number, mix: readonly [number, number], ahead?: 'heavy' | 'collector'): number {
  const s = at(room, [0, 0], { carried, runs: carried > 1 ? 1 : 0 });
  const random = dice();
  const shop = () => {
    for (;;) {
      const offers = UPGRADES.map(({ id }) => ({ cost: nextCost(s, id), buy: () => buyUpgrade(s, id) }));
      if (ballLevelsUnlocked(s)) for (const [id, share] of [['normal', 1], ['heavy', 0.6], ['collector', 0.6]] as const) offers.push({ cost: nextBallLevelCost(s, id) / share, buy: () => levelBall(s, id) });
      if (!offers.sort((a, b) => a.cost - b.cost).some((o) => o.cost <= s.tokens && o.buy())) return;
    }
  };
  const go = (seconds: number) => {
    const { tokens, rooms } = lookAhead(s, seconds);
    s.tokens += tokens;
    const layer = roomOf(s) + rooms;
    for (const wall of s.walls) Object.assign(wall, { layer, hp: wallHealth(layer) });
    return rooms;
  };
  for (let t = 0; t < 7 * 24; t += gap) {
    if (ahead && ballLevelsUnlocked(s)) s.ballLevels[ahead] = s.ballLevels.normal + 12;
    mixOf(...mix)(s);
    const seconds = Math.min(8, gap) * H;
    bringGifts(s, go(seconds), seconds, mix[0], random);
    shop();
    mixOf(0, 0)(s);
    for (let got; (got = openSurprise(s));) if (got.id === 'star') s.tokens += 6 * openWorth(s);
    shop();
    buyBoost(s);
    go(600);
    shop();
  }
  return roomOf(s) - room;
}
/** What a gift with tokens is worth now. A star buys an hour of tokens, which is six of those. */
function openWorth(s: GameState): number {
  const copy = { ...s, surprise: 'tokens' as const, gifts: [], goals: structuredClone(s.goals) };
  return openSurprise(copy)!.tokens;
}

test('over a week neither collectors nor heavy balls are clearly the better choice for the night', () => {
  const all: number[] = [];
  for (const [room, gap, carried] of [[60, 12, 1], [150, 12, 1], [230, 24, 1], [150, 12, 5], [500, 12, 5], [1200, 12, 7.8]] as const) {
    const [collector, heavy, half] = [week(room, gap, carried, [0, 1]), week(room, gap, carried, [1, 0]), week(room, gap, carried, [0.5, 0.5])];
    const text = JSON.stringify({ room, gap, carried, collector, heavy, half });
    assert.ok(heavy > collector * 0.88 && heavy < collector * 1.15, text);
    // The suggested mix is a good one.
    assert.ok(half > Math.max(collector, heavy) * 0.93 && half < Math.max(collector, heavy) * 1.12, text);
    all.push(heavy / collector);
  }
  const mean = all.reduce((a, b) => a + b) / all.length;
  assert.ok(mean > 0.93 && mean < 1.08, all.map((x) => x.toFixed(2)).join());
  // Levels tip the balance.
  const lead = (kind: 'heavy' | 'collector') => week(230, 12, 1, [1, 0], kind) / week(230, 12, 1, [0, 1], kind);
  assert.ok(lead('heavy') > lead('collector') * 1.04, `${lead('heavy')} ${lead('collector')}`);
});
