import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mixOf, play, switchForSteel } from '../scripts/player.ts';
import { nextBonus } from '../src/game/runs.ts';
import { starsEarned } from '../src/game/stars.ts';
import { furthestRoom, type GameState, roomOf } from '../src/game/state.ts';

const H = 3600;

test('a new run is far better than none, and now and then is better than at every chance', () => {
  const run = (newRun: (s: GameState) => boolean) => play(12 * H, Array.from({ length: 144 }, (_, i) => (i + 1) * 300), { style: 'cheapest', mix: switchForSteel, newRun });
  const far = (r: ReturnType<typeof run>) => furthestRoom(r.state);
  const never = run(() => false);
  const once = run((s) => s.runs === 0);
  const often = run(() => true);
  const doubled = run((s) => nextBonus(s) >= 2 * s.bonus);
  const text = JSON.stringify([never, once, often, doubled].map(far));
  assert.ok(far(once) > far(never) * 1.5 && far(doubled) > far(once) * 1.1 && far(doubled) < far(once) * 3, text);
  assert.ok(far(often) < far(once) * 0.75, text);
  // The way back to the old furthest room takes much less time than the first time.
  const start = once.newRuns[0]!;
  const back = once.marks.find((m) => m.state.runs === 1 && roomOf(m.state) >= m.state.furthest)!.t - start;
  assert.ok(back < start * 0.6, `${back} s, first ${start} s`);
});

test('a new run pays off within a few days for someone who looks in every four hours', () => {
  const visits = { style: 'cheapest', autoAway: true, present: (t: number) => t % (4 * H) < 300 } as const;
  const [never, once] = [false, true].map((yes) => roomOf(play(96 * H, [], { ...visits, newRun: (s) => yes && s.runs === 0 }).state));
  assert.ok(once! > never!, `${once} with a new run, ${never} without`);
});

test('a new run gives a star, but many quick ones are no cheap way to get stars', () => {
  const run = (newRun: (s: GameState) => boolean) => play(6 * H, [], { style: 'cheapest', mix: switchForSteel, goals: true, newRun });
  const [never, once, often] = [run(() => false), run((s) => s.runs === 0), run(() => true)];
  const text = JSON.stringify([never, once, often].map((r) => [r.newRuns.length, starsEarned(r.state), furthestRoom(r.state)]));
  assert.equal(once.state.goals.runDone, 4, text);
  assert.ok(starsEarned(once.state) > starsEarned(never.state) && starsEarned(often.state) < starsEarned(once.state) * 0.75, text);
});

test('in the second run too, normal balls lead with Triple speed and no mix is hopeless', () => {
  const room = (mix: (s: GameState) => void, boosts = false) => roomOf(play(4 * H, [], { style: 'cheapest', mix, newRun: (s) => s.runs === 0, ...(boosts && { boosts: 900 }) }).state);
  const [normal, heavy, collector, half] = [room(switchForSteel), room(mixOf(1, 0)), room(mixOf(0, 1)), room(mixOf(0.5, 0.5))];
  const boosted = room(switchForSteel, true);
  const text = JSON.stringify({ normal, heavy, collector, half, boosted });
  assert.ok(boosted > Math.max(normal, heavy, collector, half) && boosted < normal * 1.2, text);
  assert.ok(Math.min(heavy, collector, half) > normal * 0.8, text);
});
