import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOLDEN, OFFLINE_CAP_SECONDS, type ToolId, toolCost, toolsCost, wallHealth, WORKSHOP } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { goldenSide } from '../src/game/golden.ts';
import { awayCap, perkOffer } from '../src/game/perks.ts';
import { startNewRun } from '../src/game/runs.ts';
import { fromText, toText } from '../src/game/save.ts';
import { type Ball, catchUp, fastForward, hitDamage, lookAhead, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, restore, roomOf } from '../src/game/state.ts';
import { isMilestone } from '../src/game/zones.ts';
import { helpers } from '../src/game/talents.ts';
import { NORMAL, withMix } from '../src/game/kinds.ts';
import {
  buyByItself, buyTool, canBuyTool, fastTrack, giftTeam, keystonesAt, keystonesLeft, nextKeystoneRoom, nextKeystones, nextToolCost, oldKeystones, SHELVES, shortcutPassed, shortcutRooms, softForce, takeShortcut, TOOLS,
} from '../src/game/workshop.ts';
import { play, switchForSteel } from '../scripts/player.ts';

/** A later run that just cleared so many rooms, with this many keystones. */
function later(rooms: number, change: Partial<GameState> = {}): GameState {
  const s = newGame(0);
  Object.assign(s, { runs: 2, furthest: 600, bonus: 4.2, carried: 6.3 });
  jumpToRoom(s, rooms + 1);
  return Object.assign(s, { keystones: 1000 }, change);
}
const workshop = (levels: Partial<Record<ToolId, number>>): GameState['workshop'] => ({ ...newGame(0).workshop, ...levels });

test('every 100 rooms past the old record give keystones, and every 300 before it', () => {
  const at = (rooms: number): number => nextKeystones(later(rooms, { furthest: 3000 }));
  for (let rooms = 1200; rooms <= 3000; rooms += 100) assert.ok(at(rooms) > at(rooms - 300), `room ${rooms}`);
  for (let rooms = 300; rooms < 5000; rooms += 100) assert.ok(nextKeystones(later(rooms + 100, { furthest: rooms })) - nextKeystones(later(rooms, { furthest: rooms })) >= 3, `past ${rooms}`);
  assert.ok(at(3100) - at(3000) > 8 * (at(3000) - at(2900)));
});

test('a run that ends before the old record gives a third, and at least one keystone', () => {
  const at = (rooms: number, change: Partial<GameState> = {}): number => nextKeystones(later(rooms, { furthest: 2000, ...change }));
  assert.deepEqual([299, 300, 870, 1400, 2000].map((rooms) => at(rooms)), [0, 1, 1, 3, 5]);
  assert.equal(at(2001), keystonesAt(later(870, { furthest: 2000 }), 2001));
  assert.ok(at(2001) >= 17, 'all of them past the record');
  assert.equal(at(300, { runs: 0, furthest: 0 }), 10, 'the first run is never early');
  assert.equal(at(1100, { startedAt: 1000 }), 0, 'skipped rooms do not count');
});

test('the room of the next keystone is right', () => {
  for (const [rooms, furthest] of [[610, 600], [731, 600], [2500, 600], [310, 3000], [1200, 3000]] as const) {
    const at = (n: number): GameState => later(n, { furthest });
    const s = at(rooms);
    const next = nextKeystoneRoom(s);
    assert.equal(nextKeystones(at(next)), nextKeystones(s) + 1);
    assert.equal(nextKeystones(at(next - 1)), nextKeystones(s));
  }
});

test('a new run pays the keystones once, and keeps the workshop', () => {
  const s = later(1000, { keystones: 50, workshop: workshop({ fastTrack: 3 }), buying: false });
  const gives = nextKeystones(s);
  assert.ok(gives > 20);
  assert.ok(startNewRun(s));
  assert.deepEqual([s.keystones, s.workshop.fastTrack, s.buying, s.startedAt], [50 + gives, 3, false, 0]);
  assert.equal(nextKeystones(s), 0);
});

test('starting over again and again gives fewer keystones than going on, and gets less far', () => {
  const far = (enough: number) => play(5 * 3600, [], {
    style: 'cheapest', mix: switchForSteel, goals: true, newRun: (s) => s.runs === 0 ? roomOf(s) >= 340 : roomOf(s) >= enough * s.furthest,
    workshop: (s) => (s.workshop.shortcut * 2 <= s.workshop.fastTrack ? 'shortcut' : 'fastTrack'),
  }).state;
  const [early, rushed, patient] = [far(0), far(1.01), far(1.8)];
  // With those of the run they are in, because the patient one is far in it.
  const all = (s: GameState): number => s.keystones + nextKeystones(s);
  assert.ok(early.runs > 100, `${early.runs} runs, each as short as possible`);
  assert.ok(all(early) < all(patient) / 2, `${all(early)} and ${all(patient)}`);
  assert.ok(rushed.runs > 3 * patient.runs, `${rushed.runs} and ${patient.runs} runs`);
  assert.ok(patient.keystones > rushed.keystones, `${patient.keystones} and ${rushed.keystones}`);
  assert.ok(patient.furthest > rushed.furthest);
});

test('the workshop opens after the second new run', () => {
  assert.equal(canBuyTool(later(10, { runs: 1 }), 'fastTrack'), false);
  assert.equal(canBuyTool(later(10), 'fastTrack'), true);
});

test('tools cost keystones, until their last level or the keystones run out', () => {
  for (const id of TOOLS) for (const level of [1, 2, 3, 10]) {
    let sum = 0;
    for (let n = 1; n <= level; n++) sum += toolCost(id, n);
    assert.equal(toolsCost(id, level), sum, id);
  }
  const s = later(10);
  while (buyTool(s, 'buyer'));
  assert.equal(s.workshop.buyer, WORKSHOP.buyer.maxLevel);
  assert.equal(nextToolCost(s, 'buyer'), null);
  while (buyTool(s, 'fastTrack'));
  assert.ok(keystonesLeft(s) >= 0 && keystonesLeft(s) < nextToolCost(s, 'fastTrack')!);
});

test('taking all back gives every keystone back at the next new run, and only then', () => {
  const s = later(1000, { workshop: workshop({ fastTrack: 5, shortcut: 4 }), takeBack: true });
  const gives = nextKeystones(s);
  assert.ok(keystonesLeft(s) < 1000);
  startNewRun(s);
  assert.deepEqual([keystonesLeft(s), s.takeBack, roomOf(s)], [1000 + gives, false, 0]);
  assert.deepEqual(s.workshop, workshop({}));
});

test('a shortcut starts further on, with the upgrades for it, and skipped rooms give nothing', () => {
  const s = later(1000, { workshop: workshop({ shortcut: 5 }), refill: 30, breaker: 1200 });
  startNewRun(s);
  const start = shortcutRooms(s);
  assert.ok(start > 250 && start < 400);
  assert.deepEqual([roomOf(s), s.startedAt, nextKeystones(s)], [start, start, 0]);
  assert.ok(s.levels.balls > 20 && s.levels.power > 100 && s.ballLevels.normal > 0);
  assert.ok(s.walls.every((w) => w.hp === wallHealth(start)));
  assert.ok(secondsPerRoom(s) < 10, 'the first rooms go quickly');
  assert.ok(s.breaker > start, 'the steel breaker waits for the first steel after it');
  assert.equal(takeShortcut(s), false, 'only once');
  const plain = later(1000);
  startNewRun(plain);
  for (const each of [s, plain]) jumpWalls(each, 1200);
  assert.ok(nextKeystones(s) < nextKeystones(plain));
});
function jumpWalls(s: GameState, layer: number): void {
  for (const wall of s.walls) Object.assign(wall, { layer, hp: wallHealth(layer) });
}

test('a shortcut bought in the middle of a run only helps who is not there yet, and takes nothing away', () => {
  const s = later(500, { furthest: 1000, workshop: workshop({ shortcut: 5 }) });
  assert.equal(takeShortcut(s), false);
  const early = later(40, { furthest: 1000, workshop: workshop({ shortcut: 5 }) });
  early.levels.power = 5000;
  assert.ok(takeShortcut(early));
  assert.equal(early.levels.power, 5000);
});

test('a shortcut to a room behind you takes no keystones', () => {
  const s = later(950, { furthest: 1000 });
  assert.ok(shortcutPassed(s));
  assert.equal(canBuyTool(s, 'shortcut'), false);
  assert.equal(buyTool(s, 'shortcut'), false);
  assert.equal(keystonesLeft(s), 1000);
  assert.ok(canBuyTool(s, 'fastTrack'), 'the rest can still be bought');
  startNewRun(s);
  assert.ok(buyTool(s, 'shortcut'), 'and it can at the start of the next run');
  assert.ok(takeShortcut(s));
});

test('a purchase of Shortcut always goes to a room ahead, for the price of all its levels', () => {
  const start = later(0, { furthest: 1000 });
  assert.equal(nextToolCost(start, 'shortcut'), toolCost('shortcut', 1), 'at the start one level, as always');
  const s = later(150, { furthest: 1000 }); // the first two levels go to rooms 70 and 135
  assert.equal(nextToolCost(s, 'shortcut'), toolsCost('shortcut', 3));
  s.keystones = toolsCost('shortcut', 3) - 1;
  assert.equal(buyTool(s, 'shortcut'), false, 'too expensive');
  s.keystones += 1;
  assert.ok(buyTool(s, 'shortcut'));
  assert.deepEqual([s.workshop.shortcut, keystonesLeft(s)], [3, 0]);
  assert.ok(takeShortcut(s));
  assert.equal(roomOf(s), shortcutRooms(s));
});

test('no shortcut ever reaches the record', () => {
  const s = later(10, { furthest: 1e6, workshop: workshop({ shortcut: WORKSHOP.shortcut.maxLevel }) });
  assert.ok(shortcutRooms(s) < 0.95e6);
});

test('Fast track helps on the way back, fades out and ends at the record', () => {
  const s = later(10, { workshop: workshop({ fastTrack: 10 }) });
  assert.equal(fastTrack(s, 100), 3);
  assert.equal(fastTrack(s, 479), 3);
  assert.ok(fastTrack(s, 540) < 2.1 && fastTrack(s, 540) > 1.9);
  assert.deepEqual([fastTrack(s, 600), fastTrack(s, 5000)], [1, 1]);
  const without = { ...s, workshop: workshop({}) };
  const ratio = hitDamage(s, NORMAL, 100) / hitDamage(without, NORMAL, 100);
  assert.ok(Math.abs(ratio - 3) < 0.01);
});

test('Fast track works the same on screen and while away', () => {
  const start = later(350, { workshop: workshop({ fastTrack: 12 }), furthest: 430 });
  const [shown, away] = [structuredClone(start), structuredClone(start)];
  const balls: Ball[] = [];
  syncBalls(balls, shown);
  for (let t = 0; t < 900; t += 0.5) step(shown, balls, 0.5, false);
  fastForward(away, 900);
  assert.ok(roomOf(shown) > 355);
  assert.ok(Math.abs(roomOf(shown) - roomOf(away)) <= 2, `${roomOf(shown)} and ${roomOf(away)}`);
});

test('the Buyer buys more with every level, and can be turned off', () => {
  const bought = (buyer: number, change: Partial<GameState> = {}) => {
    const s = later(300, { workshop: workshop({ buyer }), tokens: 1e30, ...change });
    const before = structuredClone(s);
    while (buyByItself(s));
    return {
      power: s.levels.power > before.levels.power, payout: s.levels.bounty > before.levels.bounty,
      normal: s.ballLevels.normal > before.ballLevels.normal, heavy: s.ballLevels.heavy > before.ballLevels.heavy,
    };
  };
  const none = { power: false, payout: false, normal: false, heavy: false };
  assert.deepEqual(bought(0), none);
  assert.deepEqual(bought(1), { ...none, power: true });
  assert.deepEqual(bought(2), { ...none, power: true, payout: true });
  assert.deepEqual(bought(3), { ...none, power: true, payout: true, normal: true }, 'only balls that are in use');
  assert.deepEqual(bought(3, { buying: false }), none);
});

test('the whole Buyer gets about as far as someone who buys everything at once', () => {
  const start = later(0, { workshop: workshop({ buyer: 3 }) });
  const run = (s: GameState, buy: (s: GameState) => void) => {
    const balls: Ball[] = [];
    for (let t = 0; t < 1200; t += 0.5) {
      syncBalls(balls, s);
      step(s, balls, 0.5);
      buy(s);
    }
    return roomOf(s);
  };
  const alone = run(structuredClone(start), buyByItself);
  let first = true;
  const byHand = play(1200, [], { style: 'cheapest', mix: (s) => { if (first) Object.assign(s, structuredClone(start), { workshop: workshop({}) }); first = false; } }).state;
  assert.ok(alone > 0.8 * roomOf(byHand), `${alone} and ${roomOf(byHand)}`);
});

test('Third choice offers one more, that can be chosen', () => {
  const s = later(100, { workshop: workshop({ thirdBoost: 1 }) });
  s.goals.runDone = 4;
  const three = perkOffer(s)!;
  assert.equal(new Set(three).size, 3);
  assert.deepEqual(three.slice(0, 2), perkOffer({ ...s, workshop: workshop({}) }));
});

test('a save keeps the workshop, and one that does not add up can be chosen again', () => {
  const s = later(300, { workshop: workshop({ shortcut: 2, buyer: 1, fastTrack: 4 }), takeBack: true, buying: false, startedAt: 80, workshopSeen: true });
  const loaded = fromText(toText(s), 0);
  assert.ok('state' in loaded);
  const back = loaded.state;
  for (const key of ['keystones', 'workshop', 'takeBack', 'buying', 'startedAt', 'workshopSeen'] as const) assert.deepEqual(back[key], s[key], key);
  assert.deepEqual(restore({ ...s, keystones: 5 }, 0, 300)!.workshop, workshop({}));
  assert.deepEqual(restore({ ...s, workshop: { fastTrack: 'x', buyer: 99, other: 3 } }, 0, 300)!.workshop, workshop({ buyer: 3 }));
});

test('who did new runs before gets keystones for how far they got', () => {
  const old = (runs: number, furthest: number): number => {
    const { keystones: _k, workshop: _w, ...save } = later(20, { runs, furthest });
    return restore(save, 0, 300)!.keystones;
  };
  assert.equal(old(0, 0), 0);
  assert.ok(old(1, 340) >= 10);
  assert.ok(old(2, 800) > old(1, 340) && old(3, 1500) > 100);
  assert.ok(oldKeystones(500, 3000) < 3 * oldKeystones(2, 3000), 'many small runs count little');
});

test('every tool has one place in the workshop', () => {
  assert.deepEqual(Object.values(SHELVES).flat().sort(), [...TOOLS].sort());
});

test('Gold veins bring more golden walls, and Pure gold makes them pay more', () => {
  const layers = (veins: number) => Array.from({ length: 3000 }, (_, l) => l).filter((l) => goldenSide({ runs: 1, workshop: workshop({ veins }) }, l) !== null);
  let last = layers(0).length;
  assert.equal(last, (3000 - GOLDEN.from) / GOLDEN.every);
  for (let veins = 1; veins <= WORKSHOP.veins.maxLevel; veins++) {
    const now = layers(veins);
    assert.ok(now.length > last && !now.some(isMilestone));
    last = now.length;
  }
  const tokens = (levels: Partial<Record<ToolId, number>>): number => {
    const s = later(600, { workshop: workshop(levels) });
    return fastForward(s, 600).tokens;
  };
  assert.ok(tokens({ pureGold: 20 }) > 1.15 * tokens({}));
});

test('Strong balls always help, and Soft walls more the further you are', () => {
  const force = (levels: Partial<Record<ToolId, number>>, layer: number): number => {
    const s = later(layer, { furthest: 0 });
    return hitDamage({ ...s, workshop: workshop(levels) }, NORMAL, layer) / hitDamage(s, NORMAL, layer);
  };
  for (const layer of [20, 3000]) assert.ok(Math.abs(force({ strong: 10 }, layer) - 1.3) < 0.02);
  assert.equal(force({ deep: 10 }, 390), 1);
  assert.ok(force({ deep: 10 }, 5000) > force({ deep: 10 }, 1000) && force({ deep: 10 }, 1000) > 1.1);
  // But it never takes away all that makes far walls tougher, so rooms keep getting slower.
  const most = WORKSHOP.deep.maxLevel;
  assert.ok(softForce(most, 1e6) / softForce(most, 1e5) < 10 ** 0.6);
});

test('Soft walls work the same on screen and while away', () => {
  const start = later(800, { workshop: workshop({ deep: 30, strong: 30, veins: 3, pureGold: 5 }), furthest: 700, carried: 20 });
  const [shown, away] = [structuredClone(start), structuredClone(start)];
  const balls: Ball[] = [];
  syncBalls(balls, shown);
  for (let t = 0; t < 1800; t += 0.5) step(shown, balls, 0.5, false);
  const { tokens } = fastForward(away, 1800);
  assert.ok(roomOf(away) > 803);
  assert.ok(Math.abs(roomOf(shown) - roomOf(away)) <= 2, `${roomOf(shown)} and ${roomOf(away)}`);
  assert.ok(Math.abs(shown.tokens / tokens - 1) < 0.15, `${shown.tokens} and ${tokens}`);
});

test('longer nights add up to a day at most, more gifts add to Treasure hunt, and a fifth helper helps', () => {
  const s = later(300, { workshop: workshop({ nights: 3, hunters: 4, helper: 1 }) });
  assert.equal(awayCap(s), OFFLINE_CAP_SECONDS + 3 * 3600);
  Object.assign(s, { perks: ['longDay', 'longDay', 'longDay'], workshop: { ...s.workshop, nights: 8 } });
  assert.equal(awayCap(s), 24 * 3600);
  assert.ok(Math.abs(giftTeam(s) - 0.6) < 1e-9);
  s.heavy = 12;
  assert.equal(helpers(s, 'opener'), 5);
  assert.equal(helpers({ ...s, workshop: workshop({}) }, 'opener'), 4);
});

test('the Night buyer gets you further while away, in what the window says and in what happens', () => {
  const at = (nightBuyer: number, change: Partial<GameState> = {}) => later(900, { workshop: workshop({ nightBuyer }), furthest: 500, ...change });
  const night = 8 * 3600;
  let last = 0;
  for (const level of [0, 1, 3, 6]) {
    const s = at(level);
    const said = lookAhead(withMix(s, 'away'), night);
    assert.deepEqual(s, at(level), 'looking changes nothing');
    const report = catchUp(s, night * 1000);
    assert.ok(report.rooms > 1.1 * last, `${report.rooms} rooms with level ${level}`);
    assert.ok(Math.abs(said.rooms / report.rooms - 1) < 0.15, `said ${said.rooms}, was ${report.rooms}`);
    assert.equal(report.nightBought > 0, level > 0);
    assert.ok(Math.abs(report.seconds - night) < 1e-6 && report.rooms === roomOf(s) - 900);
    last = report.rooms;
  }
  assert.equal(catchUp(at(3), 1800_000).nightBought, 0, 'not in half an hour');
  assert.equal(catchUp(at(3, { buying: false }), night * 1000).nightBought, 0, 'not when it is turned off');
});
