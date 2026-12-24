import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paidByWear, wallHealth, wallReward } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { setKind } from '../src/game/kinds.ts';
import { type Ball, fastForward, scatterBalls, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, roomOf } from '../src/game/state.ts';

function at(room: number, power = 0): GameState {
  const s = newGame(0);
  jumpToRoom(s, room);
  s.levels.power += power;
  return s;
}
function balls(s: GameState): Ball[] {
  const list: Ball[] = [];
  syncBalls(list, s);
  let seed = 7;
  scatterBalls(list, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  return list;
}

test('half of what a wall pays comes while it wears down, and the parts always add up', () => {
  assert.deepEqual([1, 0.5, 0, -3].map((left) => paidByWear(1000, left)), [0, 250, 500, 500]);
  for (const total of [5, 7, 1e6 + 1]) {
    let [paid, left] = [0, 1];
    for (let i = 0; i < 300; i++) {
      const next = Math.max(0, left - 0.0041 * (i % 3));
      paid += paidByWear(total, next) - paidByWear(total, left);
      left = next;
    }
    assert.equal(paid, paidByWear(total, 0));
  }
});

test('a wall pays the same in total for weak and strong hits, on screen and away', () => {
  for (const power of [-8, 0, 12]) for (const room of [1, 3, 130]) {
    if (room < 100 && power < 0) continue;
    const expected = (s: GameState, from: number) => {
      let sum = 0;
      for (const w of s.walls) {
        for (let l = from; l < w.layer; l++) sum += wallReward(l, s.levels.bounty);
        sum += paidByWear(wallReward(w.layer, s.levels.bounty), w.hp / wallHealth(w.layer));
      }
      return sum;
    };
    const screen = at(room, power);
    const list = balls(screen);
    let rooms = 0;
    for (let i = 0; i < 2000; i++) for (const e of step(screen, list, 0.1, false)) if (e.type === 'room') rooms += e.bonus + e.milestone;
    if (power >= 0) assert.ok(roomOf(screen) > room - 1);
    assert.ok(Math.abs((screen.tokens - rooms) / expected(screen, room - 1) - 1) < 1e-9, `${screen.tokens - rooms} and ${expected(screen, room - 1)}`);
  }
});

test('the damage a wall had before is not paid again', () => {
  const s = at(130);
  for (const w of s.walls) w.hp = wallHealth(129) * 0.25;
  const total = wallReward(129, s.levels.bounty);
  const list = balls(s);
  let worn = 0;
  let broken = 0;
  for (let i = 0; i < 4000 && broken < 4; i++) {
    for (const e of step(s, list, 0.02, false)) {
      if (e.type === 'room') continue;
      if (e.type === 'break') broken += 1;
      worn += e.worn;
    }
  }
  assert.ok(broken === 4 && Math.abs(worn / total - 4 * 0.5 * 0.25) < 0.01, `${worn / total}`);
});

test('no ball leaves the player without tokens for long', () => {
  for (const [heavy, collector] of [[0, 0], [99, 0], [0, 99]] as const) {
    const s = at(800);
    setKind(s, 'heavy', heavy);
    setKind(s, 'collector', collector);
    const list = balls(s);
    let [silent, longest, had] = [0, 0, s.tokens];
    for (let i = 0; i < 1200; i++) {
      step(s, list, 0.05);
      silent = s.tokens > had ? 0 : silent + 0.05;
      longest = Math.max(longest, silent);
      had = s.tokens;
    }
    assert.ok(longest < 1, `${longest} s`);
  }
});

test('Breakthrough: the part of the next wall that is gone is paid too', () => {
  const s = at(130);
  s.talents = ['powerHit', 'breakthrough'];
  for (const w of s.walls) w.hp = 1;
  const { tokens } = fastForward(s, 1);
  assert.ok(roomOf(s) >= 130);
  const rest = 4 * (wallReward(129, s.levels.bounty) - paidByWear(wallReward(129, s.levels.bounty), 0));
  assert.ok(tokens > rest);
  for (const w of s.walls) assert.ok(w.hp <= wallHealth(130) * 0.9 + 1);
});
