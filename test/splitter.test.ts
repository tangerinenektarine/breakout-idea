import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ballCountAt, BOOST_MAX_SECONDS, HEAVY, SPLIT_SECONDS, SPLITTER, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { addNormalBall, extraBalls, isUnlocked, kindOfBall, normalBalls, setKind, useMix } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { type Ball, catchUp, fastForward, incomePerSecond, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, restore } from '../src/game/state.ts';

/** `power`: levels more than usual for the room, so that walls break faster. */
function at(room: number, kinds: { heavy?: number; collector?: number; splitter?: number }, power = 0): GameState {
  const s = newGame(0);
  jumpToRoom(s, room);
  s.levels.power += power;
  for (const id of ['heavy', 'collector', 'splitter'] as const) setKind(s, id, kinds[id] ?? 0);
  return s;
}
const reload = (s: object) => restore(JSON.parse(JSON.stringify(s)), 0, BOOST_MAX_SECONDS)!;

test('splitters unlock when room 150 is cleared', () => {
  assert.equal(isUnlocked(at(150, {}), 'splitter'), false);
  assert.equal(at(150, { splitter: 3 }).splitter, 0);
  assert.equal(at(151, { splitter: 3 }).splitter, 3);
});

test('one is weaker than a normal ball, and two are stronger than a heavy ball', () => {
  const power = SPLITTER.speed * SPLITTER.damage;
  assert.ok(power < 1 && 2 * power > HEAVY.speed * HEAVY.damage);
});

test('when a wall breaks each becomes two, never more, for a fixed time after the last break', () => {
  const s = at(200, { heavy: 2, collector: 2, splitter: 4 });
  const own = ballCountAt(s.levels.balls);
  const balls: Ball[] = [];
  syncBalls(balls, s);
  const tough = () => s.walls.forEach((w) => { w.hp = wallHealth(w.layer) * 1e6; });
  tough();
  step(s, balls, 5);
  assert.equal(balls.length, own);

  const breakOne = (side: 0 | 1) => {
    tough();
    s.walls[side].hp = 1;
    while (!step(s, balls, 0.01).some((e) => e.type === 'break'));
    tough();
    step(s, balls, 0.01);
  };
  breakOne(0);
  assert.deepEqual([balls.length, extraBalls(s)], [own + 4, 4]);
  assert.ok(balls.slice(own).every((_, i) => kindOfBall(s, own + i) === SPLITTER));
  step(s, balls, SPLIT_SECONDS - 1);
  breakOne(1);
  assert.equal(balls.length, own + 4, 'no more balls');
  step(s, balls, SPLIT_SECONDS - 1);
  assert.equal(balls.length, own + 4, 'but the time started again');
  step(s, balls, 1);
  step(s, balls, 0.01);
  assert.equal(balls.length, own);
  assert.equal(ballCountAt(s.levels.balls), own);
});

test('the new half leaves in a clearly different direction, and not always the same one', () => {
  const turns = new Set<string>();
  for (let walls = 0; walls < 40; walls++) {
    const s = at(200, { splitter: 6 });
    s.wallsBroken += walls;
    const balls: Ball[] = [];
    syncBalls(balls, s);
    const own = balls.length;
    s.split = 5;
    syncBalls(balls, s);
    assert.equal(balls.length, own + 6);
    balls.slice(own).forEach((b, i) => {
      const from = balls[i]!;
      assert.ok(Math.abs(Math.hypot(b.dx, b.dy) - 1) < 1e-9 && b.x === from.x && b.y === from.y);
      assert.ok(b.dx * from.dx + b.dy * from.dy < 0.3, 'at least about 70 degrees apart');
      turns.add(`${Math.sign(b.dx * from.dx)} ${Math.sign(b.dy * from.dy)}`);
    });
  }
  assert.equal(turns.size, 3);
});

test('time away goes as fast as time on screen, and the estimate is close', () => {
  for (const [room, power, kinds] of [
    [160, 14, { splitter: 99 }], [330, 14, { splitter: 99 }], [330, 20, { splitter: 99 }], [330, 8, { heavy: 8, collector: 8, splitter: 8 }],
    [330, 14, { collector: 8, splitter: 8 }], [800, 10, { splitter: 99 }],
  ] as const) {
    const start = at(room, kinds, power);
    const about = `room ${room}, power +${power}, ${JSON.stringify(kinds)}`;
    const goal = start.wallsBroken + 32;
    let [screen, tokens] = [0, 0];
    let seed = 7;
    for (let n = 0; n < 4; n++) {
      const s = structuredClone(start);
      const balls: Ball[] = [];
      syncBalls(balls, s);
      scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
      for (; s.wallsBroken < goal; screen += 0.05 / 4) step(s, balls, 0.05, false);
      tokens += s.tokens / 4;
    }
    // Search for the moment the last of these walls breaks, and keep the game as it is then.
    let [early, seconds, away] = [0, 2 * screen, start];
    while (seconds - early > 0.02) {
      const middle = (early + seconds) / 2;
      const s = structuredClone(start);
      fastForward(s, middle);
      if (s.wallsBroken >= goal) [seconds, away] = [middle, s];
      else early = middle;
    }
    assert.equal(away.wallsBroken, goal);
    assert.ok(Math.abs(seconds / screen - 1) < 0.03, `${about}: ${screen} s on screen, ${seconds} s away`);
    assert.ok(Math.abs(away.tokens / tokens - 1) < 0.03, `${about}: ${tokens} tokens on screen, ${away.tokens} away`);
    // Walls get tougher and pay more along the way, so only roughly.
    const estimate = incomePerSecond(start, false, false) * screen;
    assert.ok(Math.abs(tokens / estimate - 1) < 0.35, `${about}: ${tokens} tokens, estimate ${estimate}`);
  }
});

test('splitters are at their best when walls break quickly, and at their worst on tough walls', () => {
  const lead = (power: number) => secondsPerRoom(at(330, {}, power)) / secondsPerRoom(at(330, { splitter: 99 }, power));
  assert.ok(lead(30) > 1.3 && lead(0) < 1, `${lead(30)} on quick walls, ${lead(0)} on tough ones`);
});

test('choosing splitters takes normal balls first, then other kinds, and works in both mixes', () => {
  const s = at(330, { heavy: 5, collector: 5 });
  const all = ballCountAt(s.levels.balls);
  setKind(s, 'splitter', all - 10);
  assert.deepEqual([normalBalls(s), s.heavy, s.collector], [0, 5, 5]);
  setKind(s, 'splitter', all - 3);
  assert.deepEqual([normalBalls(s), s.heavy + s.collector], [0, 3]);
  setKind(s, 'splitter', 6);
  useMix(s, 'away');
  assert.equal(s.splitter, 0, 'not in the suggested away mix');
  setKind(s, 'splitter', 7);
  useMix(s, 'playing');
  assert.equal(s.splitter, 6);
  s.levels.balls += 1;
  addNormalBall(s);
  assert.equal(s.splitter, 6, 'a bought ball is normal');
  s.countedTo = 1;
  catchUp(s, 3600_000);
  assert.deepEqual([s.mix, s.splitter], ['playing', 6]);
  startNewRun(s);
  assert.deepEqual([s.splitter, s.split, isUnlocked(s, 'splitter')], [0, 0, true]);
});

test('a save keeps splitters, and older or broken saves still load', () => {
  const s = at(330, { heavy: 3, splitter: 6 });
  s.split = 4;
  assert.deepEqual(reload(s), s);
  const old = reload({ ...s, splitter: undefined, split: undefined, splitterSeen: undefined, mixes: { playing: { heavy: 0.1, collector: 0 }, away: null } });
  assert.deepEqual([old.heavy, old.splitter, old.split, old.splitterSeen, old.mixes.playing.splitter], [3, 0, 0, false, 0]);
  const bad = reload({ ...s, splitter: 1e9, split: 1e9, mixes: { playing: { heavy: 0.5, collector: 0.2, splitter: 9 } } });
  assert.deepEqual([normalBalls(bad), bad.split], [0, SPLIT_SECONDS]);
  assert.ok(Math.abs(bad.mixes.playing.splitter - 0.3) < 1e-9);
});
