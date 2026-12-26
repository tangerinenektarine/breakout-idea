import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mixOf, type Options, play as playOn, switchForSteel } from '../scripts/player.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { incomePerSecond, secondsPerRoom } from '../src/game/sim.ts';
import type { TreatId } from '../src/game/stars.ts';
import { type GameState, newGame, roomOf } from '../src/game/state.ts';
import type { TalentId } from '../src/game/talents.ts';
import { isSteel, nextSteel, STEEL_ROOMS } from '../src/game/zones.ts';

const H = 3600;
/**
 * These compare ways to play over many hours without a new run, so without the thicker walls that make one
 * worth it. The real first and second run are in carried.test.ts and pacing-runs.test.ts.
 */
const play = (seconds: number, marks: number[], o: Options) => playOn(seconds, marks, { thinWalls: true, ...o });

for (const style of ['cheapest', 'value'] as const) {
  test(`pacing over 8 hours, buying by ${style}`, () => {
    const run = play(8 * H, [H, 4 * H, 8 * H], { style, mix: switchForSteel });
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

const mixes = {
  normal: [0, 0], heavy: [1, 0], collector: [0, 1], normalMix: [0, 0.5], evenMix: [0.5, 0.5], heavyMix: [0.7, 0.3],
} as const;
/** The room after 6 hours for every mix. */
const compare = (boosts: boolean | number, open: boolean) => {
  const rooms = Object.entries(mixes).map(([name, [h, c]]) => ({
    name, room: roomOf(play(6 * H, [], { style: 'cheapest', boosts, open, mix: mixOf(h, c) }).state),
  })).sort((a, b) => b.room - a.room);
  const of = (name: string) => rooms.find((r) => r.name === name)!.room;
  return { rooms, best: rooms[0]!, worst: rooms.at(-1)!, normal: of('normal'), text: JSON.stringify(rooms) };
};

const switching = (boosts: boolean | number) => roomOf(play(6 * H, [], { style: 'cheapest', boosts, mix: switchForSteel }).state);

test('normal balls are nearly as good as the best mix if you switch for steel, and as good with two boosts per quarter', () => {
  const calm = compare(false, true);
  // Never changing anything costs something, but no mix is hopeless.
  assert.ok(calm.normal > calm.best.room * 0.82, calm.text);
  assert.ok(calm.worst.room > calm.best.room * 0.8, calm.text);
  const calmSwitch = switching(false);
  assert.ok(calmSwitch > calm.best.room * 0.92 && calmSwitch > calm.normal * 1.05, `${calmSwitch} ${calm.text}`);
  const boosted = compare(900, true);
  const boostedSwitch = switching(900);
  assert.ok(boosted.normal > boosted.best.room * 0.86, boosted.text);
  assert.ok(boostedSwitch >= boosted.best.room * 0.98 && boostedSwitch < calm.best.room * 1.15, `${boostedSwitch} ${boosted.text}`);
});

test('a steel breaker pays off if you keep normal balls, but switching balls for free is still a little better', () => {
  for (const boosts of [false, 900]) {
    const rooms = (breaker: boolean) => roomOf(play(6 * H, [], { style: 'cheapest', boosts, breaker }).state);
    const [never, bought, switched] = [rooms(false), rooms(true), switching(boosts)];
    assert.ok(bought > never * 1.03 && bought < switched && bought > switched * 0.92, `${never} without, ${bought} with, ${switched} switching`);
  }
});

test('stars help, for breakers or for tokens, but nobody needs them', () => {
  const rooms = (mix: (s: GameState) => void, stars?: TreatId) => roomOf(play(6 * H, [], { style: 'cheapest', mix, ...(stars && { stars }) }).state);
  const normal = [undefined, 'breaker', 'income'].map((s) => rooms(mixOf(0, 0), s as TreatId));
  const switches = [undefined, 'income'].map((s) => rooms(switchForSteel, s as TreatId));
  const text = JSON.stringify({ normal, switches });
  for (const [none, ...treats] of [normal, switches]) for (const room of treats) assert.ok(room > none! + 5 && room < none! * 1.2, text);
  assert.ok(Math.abs(normal[1]! / normal[2]! - 1) < 0.06, `both are worth buying: ${text}`);
});

test('no use of stars is the best for everyone', () => {
  // The room at the end of each night, on average over the later days.
  const rooms = (hours: number, stars?: TreatId) => {
    const nights = Array.from({ length: 5 * (24 / hours) }, (_, i) => (i + 1) * hours * H - 1);
    const { marks } = play(5 * 24 * H, nights, {
      style: 'cheapest', mix: mixOf(0.5, 0.5), goals: true, surprises: true, cap: true, present: (t) => t % (hours * H) < 600, ...(stars && { stars }),
    });
    const later = marks.slice(marks.length / 2);
    return later.reduce((sum, m) => sum + roomOf(m.state), 0) / later.length;
  };
  const [none, longer, income] = [undefined, 'longer', 'income'].map((s) => rooms(24, s as TreatId));
  const text = `once a day: ${none} without, ${longer} longer away, ${income} tokens`;
  assert.ok(longer! > income! && income! > none! && longer! < none! * 1.2, text);
});

test('splitters are worth using early on, and never the only good choice', () => {
  const rooms = (mix: (state: GameState) => void) => play(6 * H, [H, 6 * H], { style: 'cheapest', mix }).marks.map((m) => roomOf(m.state));
  const splitters = rooms((s) => (isSteel(roomOf(s)) ? mixOf(0.5, 0.5) : mixOf(0, 0, 1))(s));
  const normal = rooms(switchForSteel);
  assert.ok(splitters[0]! > normal[0]! * 0.99 && splitters[0]! < normal[0]! * 1.1, `after 1 h: ${splitters[0]} with splitters, ${normal[0]} with normal balls`);
  assert.ok(splitters[1]! > normal[1]! * 0.88 && splitters[1]! < normal[1]!, `after 6 h: ${splitters[1]} with splitters, ${normal[1]} with normal balls`);
});

test('surprises help a little, and nobody needs them', () => {
  const rooms = (surprises: boolean) => roomOf(play(6 * H, [], { style: 'cheapest', mix: switchForSteel, surprises }).state);
  const [without, opened] = [rooms(false), rooms(true)];
  assert.ok(opened > without * 1.02 && opened < without * 1.1, `${without} without, ${opened} with`);
});

test('ignoring steel is slower, but never a dead stop', () => {
  let last = 0;
  for (const p of play(8 * H, [], { style: 'cheapest' }).purchases) {
    assert.ok(p.t - last <= 330, `waited ${p.t - last}s for ${p.id} at ${p.t}s`);
    last = p.t;
  }
});

test('in steel rooms heavy balls are much faster, and collectors do not earn more than elsewhere', () => {
  const start = play(H, [], { style: 'cheapest' }).state;
  for (const steel of [110, 310, 910]) {
    jumpToRoom(start, steel); // the last room before the steel
    const at = (layer: number, heavy: number, collector: number) => {
      const s = structuredClone(start);
      for (const w of s.walls) w.layer = layer;
      mixOf(heavy, collector)(s);
      return s;
    };
    assert.ok(secondsPerRoom(at(steel, 0, 0)) > 2 * secondsPerRoom(at(steel, 1, 0)));
    // Staying in a steel room to collect gains nothing.
    const [before, inside] = [steel - 1, steel].map((l) => incomePerSecond(at(l, 0, 1), false, false));
    assert.ok(inside! < before! * 1.03, `${inside} in steel, ${before} before it`);
  }
});

test('while away, a mix without normal balls is best', () => {
  const away = compare(false, false);
  assert.ok(['evenMix', 'heavyMix'].includes(away.best.name), away.text);
  assert.ok(away.normal < away.best.room * 0.85, away.text);
});

test('collectors earn more than normal balls while away, but slow the rooms down', () => {
  for (const { state } of play(8 * H, [1200, 2 * H, 8 * H], { style: 'cheapest' }).marks) {
    // Steel rooms are a separate matter: there, measure the room just before them.
    const layer = roomOf(state);
    if (isSteel(layer)) for (const w of state.walls) w.layer = nextSteel(layer - STEEL_ROOMS) - 1;
    const collectors = structuredClone(state);
    collectors.ballLevels.collector = state.ballLevels.normal;
    mixOf(0, 1)(collectors);
    assert.ok(collectors.collector > 0);
    const more = incomePerSecond(collectors, false, false) / incomePerSecond(state, false, false);
    assert.ok(more > 1.05 && more < 2.5, `${more} times the income in room ${roomOf(state) + 1}`);
    assert.ok(secondsPerRoom(collectors) > 3 * secondsPerRoom(state));
  }
});

const N: TalentId[] = ['powerHit', 'breakthrough'];
const HV: TalentId[] = ['firstStrike', 'steelDrill'];
const C: TalentId[] = ['jackpot', 'findersFee'];
const S: TalentId[] = ['longSplit', 'strongPair'];
const splitForSteel = (s: GameState): void => (isSteel(roomOf(s)) ? mixOf(0.5, 0.5) : mixOf(0, 0, 1))(s);
/** The room after 6 hours with these talents, chosen in this order as the points come in. */
const build = (mix: (s: GameState) => void, talents: TalentId[], o: object = {}) =>
  roomOf(play(6 * H, [], { style: 'cheapest', mix, talents, ...o }).state);

test('every last talent is the better one in its own situation', () => {
  const pairs = {
    company: [build(switchForSteel, [...N, 'company', ...HV]), build(switchForSteel, [...N, 'longBoost', ...HV])],
    // Good company is ahead at first, and Long boost after about 6 hours.
    longBoost: (['longBoost', 'company'] as const).map((t) => roomOf(play(8 * H, [], { style: 'cheapest', boosts: 900, mix: switchForSteel, talents: [...N, t, ...HV] }).state)),
    shockwave: [build(mixOf(1, 0), [...HV, 'shockwave', ...N]), build(mixOf(1, 0), [...HV, 'giant', ...N])],
    giant: [build(mixOf(0.1, 0), [...HV, 'giant', ...N]), build(mixOf(0.1, 0), [...HV, 'shockwave', ...N])],
    quickHands: [build(mixOf(0, 1), [...C, 'quickHands', ...N]), build(mixOf(0, 1), [...C, 'rareFind', ...N])],
    rareFind: [build(mixOf(0.8, 0.2), [...C, 'rareFind', ...HV]), build(mixOf(0.8, 0.2), [...C, 'quickHands', ...HV])],
  };
  for (const [name, [own, other]] of Object.entries(pairs)) assert.ok(own! > other!, `${name} ${JSON.stringify(pairs)}`);
});

test('no branch is always best: normal balls lead a little while playing, mixes lead while away', () => {
  const builds = (o: object) => ({
    normal: build(switchForSteel, [...N, 'company', ...HV], o),
    heavy: build(mixOf(0.5, 0.5), [...HV, 'shockwave', ...C], o),
    collector: build(mixOf(0.5, 0.5), [...C, 'quickHands', ...HV], o),
    untalented: build(mixOf(0.5, 0.5), [], o),
  });
  const [open, away] = [builds({}), builds({ open: false })];
  const text = JSON.stringify([open, away]);
  assert.ok(open.normal > open.heavy && open.normal > open.collector, text);
  assert.ok(Math.min(open.heavy, open.collector) > open.normal * 0.92, text);
  assert.ok(away.heavy > away.normal * 1.1 && away.collector > away.normal * 1.1, text);
  assert.ok(Math.abs(away.heavy / away.collector - 1) < 0.05, text);
  // Every branch is worth having, and none makes the game run away.
  assert.ok(away.heavy > away.untalented * 1.05 && open.normal < open.untalented * 1.25, text);
});

test('splitters with talents keep up with the other builds, and both last talents have their time', () => {
  const rooms = (mix: (s: GameState) => void, talents: TalentId[]) => play(6 * H, [3 * H, 6 * H], { style: 'cheapest', mix, talents }).marks.map((m) => roomOf(m.state));
  const triplets = rooms(splitForSteel, [...S, 'triplets', ...HV]);
  const early = rooms(splitForSteel, [...S, 'earlySplit', ...HV]);
  const normal = rooms(switchForSteel, [...N, 'company', ...HV]);
  const plain = rooms(splitForSteel, []);
  const text = JSON.stringify({ triplets, early, normal, plain });
  assert.ok(triplets[0]! > early[0]! && early[1]! > triplets[1]!, text);
  for (const own of [triplets, early]) assert.ok(own[1]! > normal[1]! * 0.91 && own[1]! < normal[1]! * 1.03 && own[1]! > plain[1]! * 1.1, text);
});

test('with talents, the pace still slows down instead of running away', () => {
  const [r1, r4, r8] = play(8 * H, [H, 4 * H, 8 * H], { style: 'cheapest', mix: switchForSteel, talents: ['powerHit', 'breakthrough', 'company'] })
    .marks.map((m) => roomOf(m.state)) as [number, number, number];
  assert.ok((r8 - r4) / 4 < (r4 - r1) / 3 && (r4 - r1) / 3 < r1, `${r1} ${r4} ${r8}`);
});

test('boosting now and then pays off, and boosting all the time is not much better', () => {
  const rooms = (last: TalentId, boosts?: number | boolean) => roomOf(play(5 * H, [], { style: 'cheapest', mix: mixOf(0, 0), talents: [...N, last, ...HV], ...(boosts && { boosts }) }).state);
  const long = [rooms('longBoost'), rooms('longBoost', 900), rooms('longBoost', 240)] as const;
  const company = [rooms('company'), rooms('company', 900), rooms('company', true)] as const;
  const text = JSON.stringify({ long, company });
  assert.ok(long[1] > long[0] * 1.1 && company[1] > company[0] * 1.05, text);
  assert.ok(long[2] > long[1] && long[2] < long[1] * 1.25, text);
  assert.ok(company[2] > company[0] * 0.95, `never a trap: ${text}`);
});

test('the first heavy balls make rooms much faster, also next to Triple speed, and that fades out', () => {
  const at = (room: number, heavy: number, runs = 0) => {
    const s = newGame(0);
    jumpToRoom(s, room);
    s.runs = runs;
    mixOf(heavy, 0)(s);
    return s;
  };
  const faster = (room: number, runs = 0) => secondsPerRoom(at(room, 0)) / secondsPerRoom(at(room, 1, runs));
  assert.ok(faster(26) > 2.5 && secondsPerRoom(at(26, 1)) < secondsPerRoom(at(26, 0), true) * 1.05);
  for (let room = 26; room < 61; room++) assert.ok(faster(room + 1) < faster(room) * 1.1, `room ${room}`);
  assert.ok(Math.abs(faster(61) / faster(61, 1) - 1) < 1e-9, 'over by then');
  assert.ok(faster(30, 1) < 1.5, 'only in the first run');
});

test('goals bought with a star help too', () => {
  const rooms = (stars?: TreatId) => roomOf(play(5 * H, [], { style: 'cheapest', mix: switchForSteel, goals: true, ...(stars && { stars }) }).state);
  const [none, bought] = [rooms(), rooms('newGoals')];
  assert.ok(bought > none * 1.02 && bought < none * 1.15, `${none} without, ${bought} with`);
});
