import assert from 'node:assert/strict';
import { test } from 'node:test';
import { play } from '../scripts/player.ts';
import { giveTokens, jumpToRoom, pretendAway } from '../src/game/cheats.ts';
import { catchUp } from '../src/game/sim.ts';
import { newGame, roomOf } from '../src/game/state.ts';

test('jumping to a room gives about the upgrades a real player has there', () => {
  for (const { state } of play(4 * 3600, [900, 3600, 4 * 3600], { style: 'cheapest' }).marks) {
    const jumped = newGame(0);
    jumpToRoom(jumped, roomOf(state) + 1);
    assert.equal(roomOf(jumped), roomOf(state));
    for (const id of ['power', 'balls', 'speed', 'bounty'] as const) {
      const [got, real] = [jumped.levels[id], state.levels[id]];
      assert.ok(Math.abs(got - real) <= Math.max(3, real * 0.15), `${id}: ${got}, real player ${real}`);
    }
  }
});

test('odd room numbers are safe', () => {
  for (const room of [NaN, -5, 0, 1.9, 1e99]) {
    const s = newGame(0);
    jumpToRoom(s, room);
    assert.ok(s.walls.every((w) => Number.isInteger(w.layer) && w.layer >= 0 && w.hp > 0 && Number.isFinite(w.hp)));
  }
});

test('tokens and hours away go through the normal code', () => {
  const s = newGame(1e12);
  jumpToRoom(s, 24);
  giveTokens(s);
  assert.ok(s.tokens >= 1000);
  pretendAway(s, 1);
  assert.equal(catchUp(s, 1e12).seconds, 3600);
});
