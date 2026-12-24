import assert from 'node:assert/strict';
import { test } from 'node:test';
import { play } from '../scripts/player.ts';
import { ballCountAt } from '../src/game/balance.ts';
import { setHeavy } from '../src/game/kinds.ts';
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

test('neither kind of ball is always best', () => {
  const room = (part: number, boosts: boolean) => roomOf(play(6 * H, [], {
    style: 'cheapest', boosts, mix: (s) => setHeavy(s, Math.round(ballCountAt(s.levels.balls) * part)),
  }).state);
  const [normal, heavy] = [room(0, false), room(1, false)];
  assert.ok(heavy > normal * 1.05 && heavy < normal * 1.35, `not boosting: ${normal} normal, ${heavy} heavy`);
  assert.ok(room(0, true) > room(1, true) && room(0, true) > room(0.5, true));
});
