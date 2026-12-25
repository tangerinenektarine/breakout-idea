import assert from 'node:assert/strict';
import { test } from 'node:test';
import { play, switchForSteel } from '../scripts/player.ts';
import { nextBonus } from '../src/game/runs.ts';
import { starsEarned } from '../src/game/stars.ts';
import { furthestRoom, type GameState, roomOf } from '../src/game/state.ts';

const H = 3600;

test('a new run now and then beats never, and beats one at every chance', () => {
  const run = (newRun: (s: GameState) => boolean) => play(12 * H, Array.from({ length: 144 }, (_, i) => (i + 1) * 300), { style: 'cheapest', mix: switchForSteel, newRun });
  const far = (r: ReturnType<typeof run>) => furthestRoom(r.state);
  const never = run(() => false);
  const once = run((s) => s.runs === 0);
  const often = run(() => true);
  const doubled = run((s) => nextBonus(s) >= 2 * s.bonus);
  const text = JSON.stringify([never, once, often, doubled].map(far));
  assert.ok(far(once) > far(never) * 1.3 && far(doubled) > far(once), text);
  assert.ok(far(often) < far(never), text);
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
  assert.ok(starsEarned(once.state) > starsEarned(never.state) && starsEarned(often.state) <= starsEarned(never.state), text);
});
