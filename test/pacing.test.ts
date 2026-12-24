import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mixOf, play } from '../scripts/player.ts';
import { incomePerSecond, secondsPerRoom } from '../src/game/sim.ts';
import { roomOf } from '../src/game/state.ts';

const H = 3600;

for (const style of ['cheapest', 'value'] as const) {
  test(`pacing over 8 hours, buying by ${style}`, () => {
    const run = play(8 * H, [H, 4 * H, 8 * H], { style });
    // Something is affordable within 30 seconds, whatever the player then chooses to do.
    if (style === 'cheapest') assert.ok(run.purchases[0]!.t <= 30, `first buy at ${run.purchases[0]!.t}`);
    assert.ok(run.purchases[0]!.t <= 60);

    let last = 0;
    for (const p of run.purchases) {
      assert.ok(p.t - last <= 240, `waited ${p.t - last}s for ${p.id} at ${p.t}s`);
      last = p.t;
    }
    // All four upgrades matter in the first ten minutes.
    assert.equal(new Set(run.purchases.filter((p) => p.t < 600).map((p) => p.id)).size, 4);

    const [r1, r4, r8] = run.marks.map((m) => roomOf(m.state)) as [number, number, number];
    assert.ok(r1 > 60 && r1 < 300, `room ${r1} after 1 h`);
    // Still moving, but slowing down rather than running away.
    assert.ok(r8 - r4 > 100, `${r8 - r4} rooms in hours 4 to 8`);
    assert.ok((r8 - r4) / 4 < (r4 - r1) / 3 && (r4 - r1) / 3 < r1);
  });
}

const mixes = {
  normal: [0, 0], heavy: [1, 0], collector: [0, 1], normalMix: [0, 0.5], evenMix: [0.5, 0.5], heavyMix: [0.7, 0.3],
} as const;
/** The room after 6 hours for every mix. */
const compare = (boosts: boolean | number, open: boolean) => {
  const rooms = Object.entries(mixes).map(([name, [h, c]]) => ({
    name, room: roomOf(play(6 * H, [], { style: 'cheapest', boosts, open, mix: mixOf(h, c) }).state),
  })).sort((a, b) => b.room - a.room);
  const of = (name: string) => rooms.find((r) => r.name === name)!.room;
  return { rooms, best: rooms[0]!, worst: rooms.at(-1)!, normal: of('normal'), text: JSON.stringify(rooms) };
};

test('playing with normal balls is nearly as good as the best mix, and as good with two boosts per quarter', () => {
  const calm = compare(false, true);
  assert.ok(calm.normal > calm.best.room * 0.9, calm.text);
  assert.ok(calm.worst.room > calm.best.room * 0.8, calm.text);
  assert.ok(calm.normal < calm.best.room, calm.text);
  const boosted = compare(900, true);
  assert.ok(boosted.normal >= boosted.best.room * 0.98 && boosted.normal < calm.best.room * 1.15, boosted.text);
});

test('while away, a mix without normal balls is best', () => {
  const away = compare(false, false);
  assert.ok(['evenMix', 'heavyMix'].includes(away.best.name), away.text);
  assert.ok(away.normal < away.best.room * 0.85, away.text);
});

test('collectors earn more than normal balls while away, but slow the rooms down', () => {
  for (const { state } of play(8 * H, [1200, 2 * H, 8 * H], { style: 'cheapest' }).marks) {
    const collectors = structuredClone(state);
    mixOf(0, 1)(collectors);
    assert.ok(collectors.collector > 0);
    const more = incomePerSecond(collectors, false, false) / incomePerSecond(state, false, false);
    assert.ok(more > 1.1 && more < 2.5, `${more} times the income in room ${roomOf(state) + 1}`);
    assert.ok(secondsPerRoom(collectors) > 3 * secondsPerRoom(state));
  }
});
