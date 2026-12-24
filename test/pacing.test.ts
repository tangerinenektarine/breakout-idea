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

test('no kind or mix of balls is always best, and none stalls or runs away', () => {
  const mixes = { normal: [0, 0], heavy: [1, 0], collector: [0, 1], normalMix: [0, 0.5], heavyMix: [0.7, 0.3] } as const;
  const best = new Set<string>();
  for (const boosts of [false, true]) {
    const rooms = Object.entries(mixes).map(([name, [h, c]]) => ({
      name, at: play(6 * H, [H, 6 * H], { style: 'cheapest', boosts, mix: mixOf(h, c) }).marks.map((m) => roomOf(m.state)),
    }));
    for (const i of [0, 1]) {
      const sorted = [...rooms].sort((a, b) => b.at[i]! - a.at[i]!);
      best.add(sorted[0]!.name);
      assert.ok(sorted[0]!.at[i]! < sorted.at(-1)!.at[i]! * 3, JSON.stringify(rooms));
    }
  }
  // Which one wins depends on how you play and how far you are, and mixing pays off.
  assert.ok(best.size >= 2, [...best].join());
  assert.ok(best.has('normalMix') || best.has('heavyMix'));
});

test('collectors are worth choosing from the start: more tokens than normal balls, but slower rooms', () => {
  for (const { state } of play(8 * H, [1200, 2 * H, 8 * H], { style: 'cheapest' }).marks) {
    const collectors = structuredClone(state);
    mixOf(0, 1)(collectors);
    assert.ok(collectors.collector > 0);
    const more = incomePerSecond(collectors) / incomePerSecond(state);
    assert.ok(more > 1.1 && more < 2.5, `${more} times the income in room ${roomOf(state) + 1}`);
    assert.ok(secondsPerRoom(collectors) > 3 * secondsPerRoom(state));
  }
});

test('normal balls have their own use: the best choice for a player who keeps boosting', () => {
  const room = (heavy: number, collector: number, boosts: boolean) =>
    roomOf(play(6 * H, [], { style: 'cheapest', boosts, mix: mixOf(heavy, collector) }).state);
  const normal = room(0, 0, true);
  for (const [h, c] of [[1, 0], [0, 1], [0.5, 0.5], [0.7, 0.3]] as const) {
    assert.ok(normal > room(h, c, true) && normal > room(h, c, false), `${h} heavy, ${c} collector`);
  }
  // Without boosting, the other kinds are better.
  assert.ok(room(0, 0, false) < room(1, 0, false));
});
