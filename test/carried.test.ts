import assert from 'node:assert/strict';
import { test } from 'node:test';
import { play, switchForSteel } from '../scripts/player.ts';
import { COLLECTOR, NEW_RUN_ROOM, runPower, thickness, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { isRealStep } from '../src/game/guide.ts';
import { NORMAL, setKind } from '../src/game/kinds.ts';
import { nextPower, startNewRun } from '../src/game/runs.ts';
import { type Ball, fastForward, hitDamage, hitPay, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, MAX_LAYER, newGame, restore, roomOf } from '../src/game/state.ts';

const H = 3600;
const at = (room: number, change: Partial<GameState> = {}): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  return Object.assign(s, change);
};

test('walls get thicker after room 300: gradually, clearly by room 400, and never so much that it stops', () => {
  for (let layer = 0; layer <= NEW_RUN_ROOM; layer++) assert.equal(thickness(layer), 1);
  for (let layer = NEW_RUN_ROOM; layer < 5000; layer++) {
    const more = thickness(layer + 1) / thickness(layer);
    assert.ok(more > 1 && more < 1.01, `room ${layer + 1}`);
  }
  assert.ok(thickness(400) >= 2 && thickness(400) <= 3);
});

test('a new run carries power over, which grows with how far you got and never gets smaller', () => {
  const s = at(NEW_RUN_ROOM + 1);
  assert.equal(nextPower(s), 5);
  assert.ok(startNewRun(s));
  assert.deepEqual([s.carried, s.thinWalls, s.newRunSeen], [5, false, false]);
  assert.ok(runPower(600) > 5 && runPower(1000) > runPower(600));
  jumpToRoom(s, 100);
  assert.equal(nextPower(s), 5);
  // It works on every kind of ball, in every room.
  for (const room of [1, 100, 500]) {
    const [plain, strong] = [at(room), at(room, { carried: 5 })];
    assert.ok(Math.abs(hitDamage(strong, NORMAL, room - 1) / hitDamage(plain, NORMAL, room - 1) - 5) < 0.01);
  }
  assert.ok(hitPay(at(400, { carried: 5 }), COLLECTOR, 399) > 2 * hitPay(at(400), COLLECTOR, 399));
});

test('walls in the first rooms break in a hit or two', () => {
  const s = at(NEW_RUN_ROOM + 1);
  startNewRun(s);
  for (let layer = 0; layer < 5; layer++) assert.ok(wallHealth(layer) / hitDamage(s, NORMAL, layer) <= (layer < 3 ? 2 : 3), `room ${layer + 1}`);
});

test('another new run is offered when the bonus would be twice as large', () => {
  assert.ok(isRealStep(at(301)));
  assert.ok(!isRealStep(at(600, { runs: 1, bonus: 3, furthest: 300 })));
  assert.ok(isRealStep(at(1150, { runs: 1, bonus: 3, furthest: 300 })));
});

test('time away earns the same as time on screen, with power carried over and in a run with thin walls', () => {
  for (const change of [{ carried: 5, runs: 1 }, { thinWalls: true }] as Partial<GameState>[]) for (const collectors of [0, 12]) {
    const make = () => { const s = at(430, change); setKind(s, 'collector', collectors); return s; };
    const [shown, away] = [make(), make()];
    const balls: Ball[] = [];
    syncBalls(balls, shown);
    let seed = 7;
    scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < H * 2; i++) step(shown, balls, 0.5, false);
    fastForward(away, H);
    assert.ok(Math.abs(shown.tokens / away.tokens - 1) < 0.03, `${JSON.stringify(change)} ${shown.tokens} ${away.tokens}`);
  }
});

/** As a save from before walls got thicker. */
const older = (s: GameState): GameState => {
  const { carried: _c, thinWalls: _t, ...rest } = structuredClone(s);
  rest.walls.forEach((w) => { w.hp = wallHealth(w.layer) / thickness(w.layer) / 2; });
  return restore(JSON.parse(JSON.stringify(rest)), 0, 300)!;
};

test('a run that was already past room 300 is not held up, until the next new run', () => {
  const s = older(at(700));
  assert.deepEqual([s.carried, s.thinWalls], [1, true]);
  for (const w of s.walls) assert.ok(Math.abs(w.hp / wallHealth(699) - 0.5) < 1e-6, 'half a wall is still half');
  for (const room of [700, 1500]) {
    const [thin, thick] = [at(room, { thinWalls: true }), at(room)];
    assert.ok(Math.abs(secondsPerRoom(thick) / secondsPerRoom(thin) / thickness(room - 1) - 1) < 0.02);
  }
  assert.equal(restore(JSON.parse(JSON.stringify(s)), 0, 300)!.thinWalls, true, 'also after the next save');
  startNewRun(s);
  assert.equal(s.thinWalls, false);
  assert.equal(older(at(250)).thinWalls, false, 'before room 300 nothing is different yet');
});

test('someone in a later run gets the power that goes with it, and odd values are repaired', () => {
  assert.equal(older(at(100, { runs: 2, furthest: 600, bonus: 4.2 })).carried, runPower(600));
  const s = at(100, { runs: 1, furthest: 300, bonus: 3, carried: 5 });
  assert.equal(restore(JSON.parse(JSON.stringify(s)), 0, 300)!.carried, 5);
  for (const [odd, good] of [[-3, 1], ['x', 1], [null, 1], [1e99, runPower(MAX_LAYER)]]) assert.equal(restore({ ...JSON.parse(JSON.stringify(s)), carried: odd }, 0, 300)!.carried, good);
});

test('the first run slows down after room 300 but goes on, and the second one races through those rooms', () => {
  const { marks, newRuns } = play(7 * H, Array.from({ length: 420 }, (_, i) => (i + 1) * 60), { style: 'cheapest', mix: switchForSteel, newRun: (s) => s.runs === 0 && roomOf(s) >= 420 });
  const start = newRuns[0]!;
  const reached = (runs: number, room: number) => marks.find((m) => m.state.runs === runs && roomOf(m.state) >= room)!.t - (runs ? start : 0);
  const [before, after] = [reached(0, 300) - reached(0, 200), reached(0, 400) - reached(0, 300)];
  assert.ok(after > 1.4 * before && after < 4 * before, `${before} s and then ${after} s`);
  assert.ok(reached(1, 400) < 0.1 * reached(0, 400), `back in ${reached(1, 400)} s`);
  // And then that one slows down as well.
  const pace = (a: number, b: number) => (reached(1, b) - reached(1, a)) / (b - a);
  assert.ok(pace(1000, 1200) > 2 * pace(400, 700), `${pace(400, 700)} and then ${pace(1000, 1200)} s a room`);
});
