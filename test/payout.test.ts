import assert from 'node:assert/strict';
import { test } from 'node:test';
import { play, switchForSteel } from '../scripts/player.ts';
import { levelsForJumps, PAYOUT_JUMP, PAYOUT_JUMP_EVERY, payoutAt, payoutJumpHealth, upgradeCost, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { incomePerSecond, secondsPerRoom } from '../src/game/sim.ts';
import { type GameState, newGame, restore, roomOf } from '../src/game/state.ts';

const H = 3600;
const at = (room: number): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  return s;
};

test('every 25th level of Payout doubles it, and the others add the same as ever', () => {
  assert.equal(payoutAt(0), 1);
  assert.equal(payoutAt(24), 7);
  assert.equal(payoutAt(25), 7.25 * PAYOUT_JUMP);
  for (let n = 0; n < 300; n++) {
    const jump = (n + 1) % PAYOUT_JUMP_EVERY === 0 ? PAYOUT_JUMP : 1;
    assert.ok(Math.abs(payoutAt(n + 1) / payoutAt(n) - (jump * (5 + n)) / (4 + n)) < 1e-9);
  }
  assert.ok(Number.isFinite(payoutAt(100_000)));
});

/** What a save from before the jumps looks like: the walls had less health, and the player less Power. */
const before = (room: number, part: number) => {
  const { payoutJumps: _p, ...s } = at(room);
  s.walls = s.walls.map((w) => ({ ...w, hp: (part * wallHealth(w.layer)) / payoutJumpHealth(w.layer) })) as GameState['walls'];
  s.levels.power -= Math.min(s.levels.power, levelsForJumps(room - 1).power);
  s.tokens = 1e6;
  return JSON.parse(JSON.stringify(s)) as Omit<GameState, 'payoutJumps'>;
};

test('for older saves no room takes longer, half a wall is still half, and tokens buy as much Power', () => {
  for (const room of [1, 20, 60, 100, 154, 160, 230, 309, 400, 650, 1000, 3000]) {
    const old = before(room, 0.5);
    const s = restore(old, 0, 300)!;
    for (const w of s.walls) assert.ok(Math.abs(w.hp / wallHealth(room - 1) - 0.5) < 1e-6);
    const harder = payoutJumpHealth(room - 1);
    // The room took this long before: the same levels, against walls without the jumps.
    const same = { ...s, levels: { ...old.levels } };
    if (room > 5) assert.ok(secondsPerRoom(s) <= (secondsPerRoom(same) / harder) * 1.02, `room ${room}`);
    const buys = (tokens: number, power: number) => tokens / upgradeCost('power', power);
    assert.ok(buys(s.tokens, s.levels.power) > 0.85 * buys(old.tokens, old.levels.power), `room ${room}`);
    assert.ok(s.levels.bounty >= old.levels.bounty && s.levels.bounty <= old.levels.bounty + PAYOUT_JUMP_EVERY);
    // Only once.
    assert.deepEqual(restore(JSON.parse(JSON.stringify(s)), 0, 300), s);
  }
  const early = restore(before(20, 1), 0, 300)!;
  assert.deepEqual([early.levels, early.tokens], [at(20).levels, 1e6], 'nothing changes in the first rooms');
});

test('someone who hardly bought Payout gets the jumps that the walls expect', () => {
  const old = before(650, 1);
  old.levels.bounty = 3;
  const s = restore(old, 0, 300)!;
  assert.equal(s.levels.bounty % PAYOUT_JUMP_EVERY, 0);
  assert.ok(s.levels.bounty >= 75);
});

test('the jumps come one after the other, the first within an hour, and nobody is stuck without Payout', () => {
  // Without the thicker walls after room 300, which are there for another reason.
  const run = play(8 * H, [], { style: 'cheapest', mix: switchForSteel, thinWalls: true });
  let level = 0;
  const jumps = run.purchases.filter((p) => p.id === 'bounty' && ++level % PAYOUT_JUMP_EVERY === 0).map((p) => p.t / H);
  assert.ok(jumps[0]! < 1 && jumps[1]! < 2 && jumps.length >= 5, jumps.join());
  const room = roomOf(run.state);
  assert.ok(room > 800 && room < 1050, `about as far as before the jumps (926): ${room}`);

  const without = at(300);
  without.levels.bounty = 0;
  assert.ok(incomePerSecond(without) > 0 && secondsPerRoom(without) < 1.5 * secondsPerRoom(at(300)));
});

test('buying whatever is cheapest stays close to buying the best deal', () => {
  const [cheapest, value] = (['cheapest', 'value'] as const).map((style) => roomOf(play(6 * H, [], { style, mix: switchForSteel }).state));
  assert.ok(cheapest! > value! * 0.82, `${cheapest} and ${value}`);
});
