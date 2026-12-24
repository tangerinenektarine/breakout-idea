import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOST_MAX_SECONDS, HEAVY, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { KIND_LIST, NORMAL, setKind } from '../src/game/kinds.ts';
import { buyBoost } from '../src/game/shop.ts';
import { type Ball, ballSpeed, fastForward, type GameEvent, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, restore, roomOf } from '../src/game/state.ts';
import {
  boostTimeLeft, pointsLeft, talentPoints, type TalentId, TALENTS, talentWaiting, toggleTalent,
} from '../src/game/talents.ts';

const at = (room: number, talents: TalentId[] = []): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  s.talents = talents;
  return s;
};
const run = (s: GameState, seconds: number): GameEvent[] => {
  const balls: Ball[] = [];
  syncBalls(balls, s);
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds; t += 0.5) events.push(...step(s, balls, 0.5, false));
  return events;
};

test('every milestone room cleared gives one point', () => {
  assert.deepEqual([1, 10, 11, 25, 26, 51, 101, 201, 1001, 1251].map((room) => talentPoints(at(room))), [0, 0, 1, 1, 2, 3, 4, 6, 11, 12]);
});

test('talents open step by step, cost points, and can be changed for free', () => {
  const s = at(201);
  assert.equal(toggleTalent(s, 'breakthrough'), false); // the first step comes first
  for (const id of ['powerHit', 'breakthrough', 'longBoost'] as const) assert.equal(toggleTalent(s, id), true);
  assert.deepEqual([pointsLeft(s), talentWaiting(s)], [0, false]);
  assert.equal(toggleTalent(s, 'company'), true); // in place of the other one on the last step
  assert.deepEqual(s.talents, ['powerHit', 'breakthrough', 'company']);
  assert.equal(pointsLeft(s), 0);
  assert.equal(toggleTalent(s, 'powerHit'), true); // taking a step back takes back what stands on it
  assert.deepEqual([s.talents, pointsLeft(s)], [[], 6]);
  const poor = at(26);
  toggleTalent(poor, 'powerHit');
  assert.equal(toggleTalent(poor, 'breakthrough'), false);
  assert.equal(pointsLeft(poor), 1);
});

test('a save keeps its talents, an old save gets its points, and a broken one cannot have too many', () => {
  const load = (s: object) => restore(JSON.parse(JSON.stringify(s)), 0, BOOST_MAX_SECONDS)!;
  assert.deepEqual(load(at(201, ['powerHit', 'breakthrough', 'company'])).talents, ['powerHit', 'breakthrough', 'company']);
  const { talents: _t, talentsSeen: _s, ...old } = at(201);
  assert.deepEqual([load(old).talents, pointsLeft(load(old))], [[], 6]);
  const all = TALENTS.map((t) => t.id);
  assert.deepEqual(load(at(201, all)).talents, ['powerHit', 'breakthrough', 'longBoost']);
  assert.deepEqual(load(at(30, all)).talents, ['powerHit']);
  assert.deepEqual(load({ ...at(201), talents: 'x' }).talents, []);
  const back = at(201, ['powerHit', 'breakthrough', 'longBoost']);
  jumpToRoom(back, 12);
  assert.deepEqual(back.talents, ['powerHit']);
});

test('Power hit: every 10th hit of a normal ball is twice as hard, and no hit of another kind', () => {
  const s = at(300, ['powerHit']);
  s.levels.power -= 20;
  setKind(s, 'heavy', 5);
  const hits = run(s, 60).filter((e) => e.type === 'hit');
  const sizes = new Set(hits.map((e) => (e.share * wallHealth(299)).toPrecision(6)));
  assert.equal(roomOf(s), 299);
  assert.equal(sizes.size, 3); // normal, Power hit, heavy
  const normal = hits.filter((e) => e.share < Math.max(...hits.map((h) => h.share)) * 0.99);
  const power = normal.filter((e) => e.power).length / normal.length;
  assert.ok(Math.abs(power - 0.1) < 0.02, `${power}`);
});

test('Breakthrough: a wall broken by a normal ball leaves the next one with a tenth gone', () => {
  for (const [heavy, start] of [[0, 0.1], [99, 0]] as const) {
    const s = at(130, ['powerHit', 'breakthrough']);
    s.levels.power += 15;
    setKind(s, 'heavy', heavy);
    const breaks = run(s, 300).filter((e) => e.type === 'break');
    assert.ok(breaks.length > 10, `${breaks.length} walls`);
    assert.ok(breaks.every((e) => e.start === start));
  }
});

test('Long boost lasts twice as long, and switching it on and off gains nothing', () => {
  const s = at(201, ['powerHit', 'breakthrough', 'longBoost']);
  s.tokens = 1e30;
  buyBoost(s);
  assert.equal(boostTimeLeft(s), 120);
  run(s, 60);
  assert.equal(boostTimeLeft(s), 60);
  toggleTalent(s, 'company');
  assert.equal(boostTimeLeft(s), 30);
  toggleTalent(s, 'longBoost');
  fastForward(s, 60);
  assert.equal(s.boostSeconds, 0);
});

test('Good company: only normal balls get faster, more so when there are many', () => {
  const s = at(201, ['powerHit', 'breakthrough', 'company']);
  s.levels.balls = 29;
  const plain = { ...s, talents: [] };
  assert.ok(Math.abs(ballSpeed(s, NORMAL, false) / ballSpeed(plain, NORMAL, false) - 1.145) < 1e-9);
  assert.equal(ballSpeed(s, HEAVY, false), ballSpeed(plain, HEAVY, false));
  setKind(s, 'heavy', 29);
  assert.equal(ballSpeed(s, NORMAL, false), ballSpeed(plain, NORMAL, false));
  assert.ok(KIND_LIST.every((k) => ballSpeed({ ...s, heavy: 30 }, k, false) > 0));
});

test('talents earn the same away as on screen, and the numbers shown agree', () => {
  for (const last of ['longBoost', 'company'] as const) for (const [heavy, collector, boost] of [[0, 0, 0], [5, 0, 0], [4, 4, 0], [0, 0, 200]] as const) {
    const a = at(205, ['powerHit', 'breakthrough', last]);
    setKind(a, 'heavy', heavy);
    setKind(a, 'collector', collector);
    a.boostSeconds = boost;
    const b = structuredClone(a);
    const plain = { ...structuredClone(a), talents: [] };
    assert.ok(secondsPerRoom(a) < secondsPerRoom(plain));
    run(a, 3600);
    const away = fastForward(b, 3600);
    fastForward(plain, 3600);
    assert.ok(Math.abs(b.wallsBroken - a.wallsBroken) <= Math.max(4, a.wallsBroken * 0.03), `${a.wallsBroken} vs ${b.wallsBroken}`);
    assert.ok(Math.abs(b.tokens / a.tokens - 1) < 0.12, `${a.tokens} vs ${b.tokens}`);
    assert.equal(a.boostSeconds, b.boostSeconds);
    assert.ok(away.tokens > plain.tokens);
  }
  // The time per room in the window is what a room really takes.
  for (const talents of [[], ['powerHit', 'breakthrough', 'company']] as TalentId[][]) {
    const s = at(130, talents);
    for (const w of s.walls) w.hp *= talents.length > 0 ? 0.9 : 1;
    const expected = secondsPerRoom(s);
    let real = 0;
    const balls: Ball[] = [];
    syncBalls(balls, s);
    while (roomOf(s) === 129 && real < 1000) { step(s, balls, 0.5, false); real += 0.5; }
    assert.ok(Math.abs(real / expected - 1) < 0.1, `${real} s, shown ${expected} s`);
  }
});
