import assert from 'node:assert/strict';
import { test } from 'node:test';
import { meanFurthest, mixOf, play, switchForSteel } from '../scripts/player.ts';
import { GUIDE, NEW_RUN_ROOM } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { isRealStep, wayBack, watchPace } from '../src/game/guide.ts';
import { nextBonus, startNewRun } from '../src/game/runs.ts';
import { type GameState, furthestRoom, newGame, restore, roomOf } from '../src/game/state.ts';

const H = 3600;
const at = (room: number, change: Partial<GameState> = {}): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  return Object.assign(s, change);
};
const fast = (): number[] => Array.from({ length: 11 }, () => 0.5);
const reload = (s: object) => restore(JSON.parse(JSON.stringify(s)), 0, 300)!;

test('the guide comes when rooms are slower and a new run is worth it, once in a run', () => {
  const early = at(NEW_RUN_ROOM - 20, { paces: fast() });
  watchPace(early);
  assert.equal(early.guided, null, 'not before a new run is possible');

  const s = at(330, { paces: fast(), newRunSeen: true });
  watchPace(s);
  assert.deepEqual([s.guided, s.newRunSeen], ['slower', false]);
  s.newRunSeen = true;
  watchPace(s);
  assert.equal(s.newRunSeen, true, 'only once');
  assert.equal(reload(s).guided, 'slower');
  assert.ok(startNewRun(s));
  assert.deepEqual([s.guided, s.newRunSeen, s.paces], [null, false, []]);

  const small = at(500, { runs: 1, bonus: 3.6, furthest: 400, carried: 5, paces: fast() });
  watchPace(small);
  assert.ok(small.guided === null && !isRealStep(small), 'a small step is not worth it');
});

test('unspent tokens, steel and the mix of balls do not make rooms look slow', () => {
  const rich = at(330, { paces: fast(), tokens: 1e40 });
  watchPace(rich);
  assert.deepEqual([rich.guided, rich.paces], [null, fast()]);
  // Steel in rooms 311 to 320, with collectors only: the pace is that of normal balls on normal walls.
  const pace = (room: number, collector: number) => {
    const s = at(room);
    mixOf(0, collector)(s);
    watchPace(s);
    return s.paces.at(-1)!;
  };
  assert.equal(pace(315, 1), pace(315, 0));
  assert.ok(pace(315, 0) < 2 * pace(309, 0));
});

test('it also comes without a slowdown, for who never spends or has thin walls', () => {
  const comes = (s: GameState) => { watchPace(s); return s.guided; };
  assert.equal(comes(at(GUIDE.latest + 1, { tokens: 1e40 })), 'bonus');
  assert.equal(comes(at(320, { tokens: 1e40 })), null);
  assert.equal(comes(at(320, { thinWalls: true, tokens: 1e40 })), 'bonus');
  assert.equal(comes(at(1300, { runs: 1, bonus: 3, furthest: 300, tokens: 1e40 })), 'bonus');
});

test('following the guide is about as good as the best plan', () => {
  const run = (newRun: (s: GameState) => boolean, visits: boolean) => {
    const often = { cap: true, autoAway: true, present: (t: number) => t < H || t % (12 * H) < 300 };
    const end = visits ? 144 * H : 4 * H;
    return play(end, Array.from({ length: 12 }, (_, i) => ((i + 1) * end) / 12), { style: 'cheapest', mix: switchForSteel, goals: true, newRun, ...(visits && often) });
  };
  for (const visits of [false, true]) {
    const rooms: number[] = [];
    const guided = run((s) => { if (s.guided) rooms.push(roomOf(s) + 1); return s.guided !== null; }, visits);
    const plans = [1.5, 2, 2.5].map((times) => meanFurthest(run((s) => s.runs === 0 || nextBonus(s) >= times * s.bonus, visits)));
    const text = JSON.stringify({ visits, guided: meanFurthest(guided), plans, rooms });
    assert.ok((visits || rooms[0]! < 400) && rooms.length >= 2, text);
    assert.ok(meanFurthest(guided) > 0.8 * Math.max(...plans), text);
  }
});

test('the way back is a fair guess', () => {
  for (const room of [330, 700]) {
    const run = play(5 * H, Array.from({ length: 1800 }, (_, i) => (i + 1) * 10), { style: 'cheapest', newRun: (s) => (room === 330 ? s.runs === 0 : s.runs === 0 || (s.runs === 1 && roomOf(s) >= room)) && roomOf(s) >= Math.min(room, 330) });
    const runs = room === 330 ? 1 : 2;
    const start = run.newRuns[runs - 1]!;
    const before = run.marks.filter((m) => m.t < start).at(-1)!.state;
    const real = run.marks.find((m) => m.state.runs === runs && roomOf(m.state) >= furthestRoom(before))!.t - start;
    const said = wayBack(before)!;
    assert.ok(said > real * 0.6 && said < real * 1.8, `room ${room}: ${said} said, ${real} real`);
  }
  assert.equal(wayBack(at(100)), null);
});

test('older and odd saves load', () => {
  const { guided: _g, paces: _p, ...old } = at(500, { thinWalls: true, newRunSeen: true });
  assert.deepEqual([reload(old).guided, reload(old).paces], ['bonus', []], 'who has seen it is not told again');
  assert.equal(reload({ ...old, newRunSeen: false }).guided, null);
  const odd = reload({ ...at(400), guided: 'yes', paces: [3, 'x', null, -2, 7] });
  assert.deepEqual([odd.guided, odd.paces], [null, [3, 0, 0, 0, 7]]);
});
