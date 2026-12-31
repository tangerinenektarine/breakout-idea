import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ballCountAt, BOOST_MAX_SECONDS, COLLECTOR, HEAVY, ROOM_H, ROOM_W, wallHealth, wallReward } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { suggestedAway } from '../src/game/away.ts';
import { GIANT, KIND_LIST, kindOfBall, NORMAL, setKind, useMix } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { buyBoost } from '../src/game/shop.ts';
import { type Ball, ballSpeed, fastForward, type GameEvent, hitDamage, hitPay, incomePerSecond, secondsPerRoom, step, syncBalls, catchUp } from '../src/game/sim.ts';
import { type GameState, newGame, restore, roomOf } from '../src/game/state.ts';
import {
  boostTimeLeft, BRANCHES, pointsLeft, talentPoints, type TalentId, TALENTS, talentsOf, talentWaiting, pointsWaiting, toggleTalent,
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
  assert.deepEqual(load(at(30, all)).talents, ['powerHit', 'firstStrike']); // two points, one step in each branch
  assert.deepEqual(load({ ...at(201), talents: 'x' }).talents, []);
  assert.deepEqual(load({ ...at(30), talents: ['nonsense', 7, 'jackpot', 'powerHit', 'powerHit'] }).talents, ['powerHit']);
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
  const power = normal.filter((e) => e.special).length / normal.length;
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

test('each kind has its own branch, open once the kind is, and all branches share the points', () => {
  const s = at(401);
  assert.equal(pointsLeft(s), 8);
  for (const id of ['firstStrike', 'steelDrill', 'giant', 'powerHit'] as const) assert.equal(toggleTalent(s, id), true);
  assert.equal(toggleTalent(s, 'breakthrough'), false); // only one point left
  assert.equal(toggleTalent(s, 'jackpot'), true);
  assert.equal(talentWaiting(s), false);
  assert.equal(toggleTalent(s, 'steelDrill'), true); // takes back Giant too, but nothing in other branches
  assert.deepEqual(s.talents, ['firstStrike', 'powerHit', 'jackpot']);
  const early = at(12);
  assert.equal(toggleTalent(early, 'firstStrike'), false);
  assert.equal(toggleTalent(at(30), 'jackpot'), false);
  for (const branch of BRANCHES) {
    const steps = TALENTS.filter((t) => t.branch === branch).map((t) => t.step);
    assert.deepEqual(steps, [1, 2, 3, 3, 4, 4]);
  }
});

const HEAVY_TALENTS: TalentId[] = ['firstStrike', 'steelDrill'];
const COLLECTOR_TALENTS: TalentId[] = ['jackpot', 'findersFee'];

test('First strike and Steel drill: heavy balls hit harder on fresh walls and on steel, others do not', () => {
  const s = at(130, ['firstStrike']);
  s.levels.power -= 10;
  setKind(s, 'heavy', 99);
  const full = hitDamage(s, HEAVY, 129) / wallHealth(129);
  let left = 1;
  for (const e of run(s, 300)) {
    if (e.type === 'break') break;
    if (e.type !== 'hit' || e.side !== 0) continue;
    assert.ok(Math.abs(e.share / full - (left > 0.5 ? 1.3 : 1)) < 1e-6);
    left -= e.share;
  }
  assert.ok(left < 0.5);
  const drill = at(213, HEAVY_TALENTS);
  for (const kind of [HEAVY, GIANT]) {
    assert.ok(Math.abs(hitDamage(drill, kind, 212) / hitDamage(drill, kind, 205) - 2) < 1e-6);
  }
  assert.ok(hitDamage(drill, NORMAL, 212) < hitDamage(drill, NORMAL, 205));
});

test('Shockwave also hurts the opposite wall, and no wall gets more than one room ahead', () => {
  const s = at(130, [...HEAVY_TALENTS, 'shockwave']);
  setKind(s, 'heavy', 99);
  const balls: Ball[] = [];
  syncBalls(balls, s);
  balls.length = 1;
  const [first, second] = step(s, balls, 5, false);
  assert.ok(first?.type === 'hit' && second?.type === 'hit');
  assert.equal(Math.abs(first.side - second.side), 2);
  assert.ok(Math.abs(second.share / first.share - 0.15) < 1e-6);
  s.levels.power += 20;
  const away = structuredClone(s);
  for (let i = 0; i < 600; i++) {
    step(s, balls, 0.5, false);
    assert.ok(Math.max(...s.walls.map((w) => w.layer)) - roomOf(s) <= 1);
  }
  fastForward(away, 5000);
  assert.ok(Math.max(...away.walls.map((w) => w.layer)) - roomOf(away) <= 1);
});

test('Giant: one heavy ball, and only one, is huge', () => {
  const s = at(201, [...HEAVY_TALENTS, 'giant']);
  assert.ok(Array.from({ length: 10 }, (_, i) => kindOfBall(s, i)).every((k) => k === NORMAL));
  setKind(s, 'heavy', 3);
  assert.deepEqual([0, 1, 2, 3].map((i) => kindOfBall(s, i)), [GIANT, HEAVY, HEAVY, NORMAL]);
  const balls: Ball[] = [];
  syncBalls(balls, s);
  for (let i = 0; i < 2000; i++) {
    setKind(s, 'heavy', i % 3);
    step(s, balls, 1 / 60);
    balls.forEach((b, n) => {
      const { radius } = kindOfBall(s, n);
      assert.ok(b.x >= radius && b.x <= ROOM_W - radius && b.y >= radius && b.y <= ROOM_H - radius);
    });
  }
});

test('Jackpot, Finder’s fee, Quick hands and Rare find pay what they say', () => {
  const s = at(401, COLLECTOR_TALENTS);
  setKind(s, 'collector', 99);
  s.levels.power += 15;
  const plain = hitPay(s, COLLECTOR, 0);
  assert.ok(plain > 0);
  const events = run(s, 200);
  const jackpots = events.filter((e) => e.type === 'hit' && e.special).length / events.filter((e) => e.type !== 'room').length;
  assert.ok(Math.abs(jackpots - 0.02) < 0.006, `${jackpots}`);
  for (const e of events) if (e.type === 'break') assert.ok(Math.abs(e.reward / wallReward(e.layer, s.levels.bounty) - 1) < 1e-6);
  const quick = { ...s, talents: [...COLLECTOR_TALENTS, 'quickHands' as const] };
  assert.ok(Math.abs(ballSpeed(quick, COLLECTOR, false) / ballSpeed(s, COLLECTOR, false) - 1.15) < 1e-9);
  const rare = (n: number) => { const r = { ...s, talents: [...COLLECTOR_TALENTS, 'rareFind' as const] }; r.collector = n; return hitPay(r, COLLECTOR, 400) / hitPay(s, COLLECTOR, 400); };
  const balls = ballCountAt(s.levels.balls);
  assert.ok(Math.abs(rare(balls) - 1) < 1e-6 && rare(1) > 1.25 && rare(1) < 1.3);
});

test('all branches earn the same away as on screen, and the numbers shown agree', () => {
  for (const last of [['shockwave', 'rareFind'], ['giant', 'quickHands']] as TalentId[][]) {
    for (const [heavy, collector, room] of [[99, 0, 230], [0, 99, 230], [9, 9, 230], [2, 2, 230], [9, 9, 208]] as const) {
      const a = at(room);
      a.talents = [...HEAVY_TALENTS, last[0]!, ...COLLECTOR_TALENTS, last[1]!, 'powerHit', 'breakthrough', 'company'];
      setKind(a, 'heavy', heavy);
      setKind(a, 'collector', collector);
      const b = structuredClone(a);
      const [shownIncome, shownTime] = [incomePerSecond(a, false, false), secondsPerRoom(a)];
      // One whole room, started as after a wall broken by a normal ball, and just past its last hit.
      const c = structuredClone(a);
      for (const w of c.walls) w.hp *= 0.9;
      const first = fastForward(c, shownTime * 1.1);
      if (room === 230) assert.ok(Math.abs(first.tokens / shownTime / shownIncome - 1) < 0.13, `${first.tokens / shownTime} vs shown ${shownIncome}`);
      run(a, 3600);
      fastForward(b, 3600);
      assert.ok(Math.abs(b.wallsBroken - a.wallsBroken) <= Math.max(4, a.wallsBroken * 0.03), `${a.wallsBroken} vs ${b.wallsBroken}`);
      assert.ok(Math.abs(b.tokens / a.tokens - 1) < 0.12, `${a.tokens} vs ${b.tokens}`);
    }
  }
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

const NIGHT: TalentId[] = ['jackpot', 'findersFee', 'quickHands'];
const DAY: TalentId[] = ['powerHit', 'breakthrough', 'company'];
/** Room 201 with six points, and other talents for away. */
const both = (): GameState => {
  const s = at(201, [...DAY]);
  s.otherTalents = [...NIGHT];
  return s;
};

test('the away mix has the talents for playing, until one is changed for it', () => {
  const s = at(201);
  for (const id of DAY) toggleTalent(s, id);
  assert.deepEqual([talentsOf(s, 'away'), s.otherTalents], [DAY, null]);
  assert.equal(toggleTalent(s, 'powerHit', 'away'), true);
  for (const id of NIGHT) assert.equal(toggleTalent(s, id, 'away'), true, 'all six points can be spent again');
  assert.deepEqual([talentsOf(s, 'playing'), talentsOf(s, 'away')], [DAY, NIGHT]);
  toggleTalent(s, 'longBoost');
  assert.deepEqual(talentsOf(s, 'away'), NIGHT);
});

test('the same when the away mix is in use already', () => {
  const s = at(201, [...DAY]);
  useMix(s, 'away');
  toggleTalent(s, 'longBoost', 'playing');
  assert.deepEqual([talentsOf(s, 'away'), s.otherTalents], [['powerHit', 'breakthrough', 'longBoost'], null], 'still the same ones');
  toggleTalent(s, 'powerHit');
  assert.deepEqual([talentsOf(s, 'playing'), talentsOf(s, 'away')], [['powerHit', 'breakthrough', 'longBoost'], []]);
  useMix(s, 'playing');
  assert.deepEqual(s.talents, ['powerHit', 'breakthrough', 'longBoost']);
});

test('time away uses the talents for away, and gives those for playing back', () => {
  const night = (s: GameState) => { s.mixes.away = { heavy: 0, collector: 1, splitter: 0 }; return catchUp(s, 8 * 3600_000).tokens; };
  const [own, shared] = [both(), at(201, [...DAY])];
  assert.ok(night(own) > night(shared) * 1.1);
  assert.deepEqual([own.mix, own.talents, own.otherTalents], ['playing', DAY, NIGHT]);
  assert.equal(night(both()), night(at(201, [...NIGHT])), 'exactly as if they were the only ones');
});

test('the suggested away mix goes by the talents for away', () => {
  const s = both();
  assert.deepEqual(suggestedAway(s), suggestedAway(at(201, [...NIGHT])));
  useMix(s, 'away');
  assert.deepEqual(suggestedAway(s), suggestedAway(at(201, [...NIGHT])));
});

test('both sets are saved, checked, and kept in a new run, also one started with the away mix in use', () => {
  const load = (s: object) => restore(JSON.parse(JSON.stringify(s)), 0, BOOST_MAX_SECONDS)!;
  const s = both();
  assert.deepEqual([load(s).talents, load(s).otherTalents], [DAY, NIGHT]);
  assert.deepEqual(load({ ...s, otherTalents: TALENTS.map((t) => t.id) }).otherTalents, ['powerHit', 'breakthrough', 'longBoost']);
  const { otherTalents: _o, ...old } = s;
  assert.deepEqual([load(old).talents, load(old).otherTalents], [DAY, null], 'an older save has the same for both');
  const far = both();
  for (const wall of far.walls) wall.layer = 320;
  useMix(far, 'away');
  assert.equal(startNewRun(far), true);
  assert.deepEqual([far.mix, far.talents, far.otherTalents], ['playing', DAY, NIGHT]);
});

test('a point that waits in either set is noticed', () => {
  const s = both();
  assert.equal(pointsWaiting(s), 0);
  s.otherTalents = ['jackpot'];
  assert.equal(pointsWaiting(s), 5);
  useMix(s, 'away');
  assert.equal(pointsWaiting(s), 5);
});
