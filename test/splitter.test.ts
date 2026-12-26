import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ballCountAt, BOOST_MAX_SECONDS, EARLY_SPLIT_EVERY, HEAVY, LONG_SPLIT_SECONDS, SPLIT_SECONDS, SPLITTER, TEAM, TEAM_HELPERS, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { addNormalBall, isUnlocked, kindOfBall, normalBalls, setKind, useMix } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { type Ball, catchUp, fastForward, incomePerSecond, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, restore } from '../src/game/state.ts';
import type { TalentId } from '../src/game/talents.ts';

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
  assert.equal(balls.length, own + 4);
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
  assert.ok(lead(30) > 1.3 && lead(-6) < 1, `${lead(30)} on quick walls, ${lead(-6)} on tough ones`);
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
  assert.deepEqual([normalBalls(bad), bad.split], [0, LONG_SPLIT_SECONDS + TEAM.echo * (TEAM_HELPERS + 1)]);
  assert.ok(Math.abs(bad.mixes.playing.splitter - 0.3) < 1e-9);
});

/** A game in which no wall ever breaks. */
function tough(talents: TalentId[]): { s: GameState; balls: Ball[]; own: number } {
  const s = at(401, { splitter: 6 });
  s.talents = talents;
  s.walls.forEach((w) => { w.hp = wallHealth(w.layer) * 1e6; });
  const balls: Ball[] = [];
  syncBalls(balls, s);
  return { s, balls, own: balls.length };
}

test('Long split: splitters stay split for 12 seconds', () => {
  for (const [talents, seconds] of [[[], 10], [['longSplit'], 12]] as [TalentId[], number][]) {
    const s = at(200, { splitter: 4 });
    s.talents = talents;
    s.walls[0].hp = 1;
    const balls: Ball[] = [];
    syncBalls(balls, s);
    while (s.split === 0) step(s, balls, 0.01);
    assert.equal(s.split, seconds);
    assert.equal(reload(s).split, seconds);
  }
});

test('Strong pair: every part hits a tenth harder, but only while split', () => {
  const { s, balls } = tough(['longSplit', 'strongPair']);
  const shares = () => {
    const found = new Set<string>();
    for (const e of step(s, balls, 3)) if (e.type === 'hit' && e.kind === SPLITTER) found.add(e.share.toPrecision(6));
    return [...found].map(Number);
  };
  const whole = shares();
  s.split = 9;
  const split = shares();
  assert.deepEqual([whole.length, split.length], [1, 1]);
  assert.ok(Math.abs(split[0]! / whole[0]! - 1.1) < 1e-4);
});

test('Triplets: three balls, that all go different ways', () => {
  const { s, balls, own } = tough(['longSplit', 'strongPair', 'triplets']);
  s.split = 5;
  syncBalls(balls, s);
  assert.equal(balls.length, own + 12);
  for (const ball of balls.slice(0, own).filter((b) => b.others.length > 0)) {
    const three = [ball, ...ball.others];
    assert.deepEqual(three.map((b) => b.part), [0, 1, 2]);
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]] as const) {
      assert.ok(three[a]!.dx * three[b]!.dx + three[a]!.dy * three[b]!.dy < 0.4);
    }
  }
  s.talents = [];
  syncBalls(balls, s);
  assert.equal(balls.length, own + 6, 'taking it back leaves two');
  step(s, balls, 5.1);
  step(s, balls, 0.01);
  assert.equal(balls.length, own);
});

test('Early split: a splitter also splits by itself after every 30th hit of its own', () => {
  const { s, balls, own } = tough(['longSplit', 'strongPair', 'earlySplit']);
  const counts = new Set<number>();
  for (let i = 0; i < 3000; i++) {
    const before = balls.slice(0, own).map((b) => b.hits);
    step(s, balls, 0.02);
    counts.add(balls.length - own);
    balls.slice(0, own).forEach((b, n) => {
      const turned30 = Math.floor(b.hits / EARLY_SPLIT_EVERY) > Math.floor(before[n]! / EARLY_SPLIT_EVERY);
      if (kindOfBall(s, n) !== SPLITTER) assert.equal(b.splitFor, 0);
      else if (turned30) assert.ok(b.splitFor > 11.9);
    });
  }
  assert.equal(s.split, 0);
  assert.ok(counts.size > 2 && Math.max(...counts) <= 6, `${[...counts]}`); // one by one, not all together
  s.talents = ['longSplit', 'strongPair'];
  syncBalls(balls, s);
  assert.equal(balls.length, own);
});

test('time away goes as fast as time on screen with every splitter talent', () => {
  for (const last of ['triplets', 'earlySplit'] as const) for (const [power, kinds] of [[14, { splitter: 99 }], [0, { splitter: 99 }], [8, { heavy: 6, collector: 6, splitter: 8 }]] as const) {
    const start = at(330, kinds, power);
    start.talents = ['longSplit', 'strongPair', last];
    const balls: Ball[] = [];
    syncBalls(balls, start);
    let seed = 7;
    scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    // The first few splits come at uneven times, so start with a game that runs already.
    for (let t = 0; t < 60; t += 0.05) step(start, balls, 0.05, false);
    while (start.walls.some((w) => w.layer !== start.walls[0].layer)) step(start, balls, 0.05, false);
    start.tokens = 0;
    const away = structuredClone(start);
    const goal = start.wallsBroken + 32;
    let seconds = 0;
    for (; start.wallsBroken < goal; seconds += 0.05) step(start, balls, 0.05, false);
    let [early, late, end] = [0, 2 * seconds, away];
    while (late - early > 0.02) {
      const middle = (early + late) / 2;
      const s = structuredClone(away);
      fastForward(s, middle);
      if (s.wallsBroken >= goal) [late, end] = [middle, s];
      else early = middle;
    }
    const about = `${last}, power +${power}, ${JSON.stringify(kinds)}`;
    assert.ok(Math.abs(late / seconds - 1) < 0.03, `${about}: ${seconds} s on screen, ${late} s away`);
    assert.ok(Math.abs(end.tokens / start.tokens - 1) < 0.03, `${about}: ${start.tokens} tokens on screen, ${end.tokens} away`);
  }
});

test('Triplets is best while walls break quickly, Early split on tough walls', () => {
  const time = (last: TalentId, power: number) => {
    const s = at(330, { splitter: 99 }, power);
    s.talents = ['longSplit', 'strongPair', last];
    return secondsPerRoom(s);
  };
  assert.ok(time('triplets', 20) < time('earlySplit', 20) * 0.9);
  assert.ok(time('earlySplit', 0) < time('triplets', 0) * 0.9);
});
