import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOST_MULTIPLIER, COLLECTOR, HEAVY, SPLIT_SECONDS, SPLITTER, TEAM, TEAM_HELPERS, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { NORMAL, setKind } from '../src/game/kinds.ts';
import { type Ball, catchUp, fastForward, hitDamage, hitPay, incomePerSecond, lookAhead, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { type GameState, newGame, restore } from '../src/game/state.ts';
import { helpers, helpsNow, pointsLeft, splitSeconds, type TalentId, talentWaiting, TALENTS, type TeamId, toggleTalent } from '../src/game/talents.ts';

const H = 3600;
type Balls = readonly [heavy: number, collector: number, splitter: number];
const BRANCH: Record<string, readonly TalentId[]> = {
  normal: ['powerHit', 'breakthrough', 'company'], heavy: ['firstStrike', 'steelDrill', 'giant'],
  collector: ['jackpot', 'findersFee', 'quickHands'], splitter: ['longSplit', 'strongPair', 'earlySplit'],
};
const mix = (s: GameState, [heavy, collector, splitter]: Balls): GameState => {
  setKind(s, 'heavy', heavy);
  setKind(s, 'collector', collector);
  setKind(s, 'splitter', splitter);
  return s;
};
const at = (room: number, talents: readonly TalentId[], balls: Balls): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  s.levels.balls = 29;
  s.talents = [...talents];
  return mix(s, balls);
};
/** This team talent on top of its branch. */
const team = (id: TeamId): TalentId[] => [...BRANCH[TALENTS.find((t) => t.id === id)!.branch]!, id];
const near = (a: number, b: number, off = 0.005) => assert.ok(Math.abs(a / b - 1) < off, `${a} and ${b}`);

test('a team talent stands at the end of a branch, and needs the kind that helps', () => {
  const s = at(501, [], [0, 0, 0]);
  assert.equal(pointsLeft(s), 9);
  assert.equal(toggleTalent(s, 'opener'), false, 'the branch comes first');
  for (const id of [...BRANCH.normal!, 'opener'] as TalentId[]) assert.ok(toggleTalent(s, id), id);
  assert.deepEqual([pointsLeft(s), talentWaiting(s)], [0, false]);
  assert.ok(toggleTalent(s, 'sparks'), 'in place of the other one');
  assert.deepEqual(s.talents, [...BRANCH.normal!, 'sparks']);
  assert.deepEqual(restore(JSON.parse(JSON.stringify(s)), 0, 300)!.talents, s.talents);
  assert.ok(toggleTalent(s, 'longBoost'), 'another ultimate takes the place of the first');
  assert.deepEqual(s.talents, ['powerHit', 'breakthrough', 'sparks', 'longBoost']);
  assert.ok(toggleTalent(s, 'breakthrough'));
  assert.deepEqual(s.talents, ['powerHit']);
});

test('the first four helpers count, and more add nothing', () => {
  const s = at(600, team('opener'), [0, 0, 0]);
  const force = (n: number) => { setKind(s, 'heavy', n); return hitDamage(s, NORMAL, 599); };
  const none = force(0);
  for (const n of [1, 2, 3, 4, 5, 12]) {
    near(force(n) / none, 1 + TEAM.opener * Math.min(n, TEAM_HELPERS));
    assert.equal(helpers(s, 'opener'), Math.min(n, TEAM_HELPERS));
  }
});

test('each does what it says, and nothing else', () => {
  const four = (id: TeamId, balls: Balls) => [at(600, team(id), balls), at(600, team(id).slice(0, 3), balls)] as const;
  const layer = 599;
  const [cheer, noCheer] = four('cheer', [26, 0, 0]);
  near(hitDamage(cheer, HEAVY, layer) / hitDamage(noCheer, HEAVY, layer), 1 + 4 * TEAM.cheer);
  assert.equal(hitDamage(cheer, NORMAL, layer), hitDamage(noCheer, NORMAL, layer));
  const [wind, noWind] = four('tailwind', [0, 0, 26]);
  near(hitDamage(wind, SPLITTER, layer) / hitDamage(noWind, SPLITTER, layer), 1 + 4 * TEAM.tailwind);
  const [shaker, noShaker] = four('shaker', [4, 26, 0]);
  near(hitPay(shaker, COLLECTOR, layer) / hitPay(noShaker, COLLECTOR, layer), 1 + 4 * TEAM.shaker);
  const [echo] = four('echo', [0, 4, 26]);
  assert.equal(splitSeconds({ ...echo, talents: ['echo'] }), SPLIT_SECONDS + 4 * TEAM.echo);

  const [sparks, noSparks] = four('sparks', [0, 0, 4]);
  assert.equal(secondsPerRoom(sparks), secondsPerRoom(noSparks), 'only with Triple speed');
  const share = (26 * BOOST_MULTIPLIER * (1 + 4 * TEAM.sparks) + 4) / (26 * BOOST_MULTIPLIER + 4);
  near(secondsPerRoom(noSparks, true) / secondsPerRoom(sparks, true), share, 0.03);

  const [lanterns, noLanterns] = four('lanterns', [0, 26, 4]);
  assert.equal(incomePerSecond(lanterns), incomePerSecond(noLanterns), 'only while the game is closed');
  assert.ok(lookAhead(lanterns, 8 * H).tokens > 1.15 * lookAhead(noLanterns, 8 * H).tokens);
});

test('Treasure hunt goes by the balls of the away mix', () => {
  const s = at(600, team('treasure'), [0, 0, 0]);
  s.mixes.away = { heavy: 26 / 30, collector: 4 / 30, splitter: 0 };
  const report = catchUp(s, 8 * H * 1000);
  near(report.heavyTeam, 4 * TEAM.treasure);
  s.mixes.away = { heavy: 1, collector: 0, splitter: 0 };
  assert.equal(catchUp(s, 16 * H * 1000).heavyTeam, 0);
});

test('helpers light up a wall only when they help someone', () => {
  const s = at(600, team('opener'), [4, 0, 4]);
  assert.deepEqual([helpsNow(s, 'heavy'), helpsNow(s, 'splitter'), helpsNow(s, 'normal')], [true, false, false]);
  assert.equal(helpsNow(mix(s, [30, 0, 0]), 'heavy'), false);
  const boosted = at(600, team('sparks'), [0, 0, 4]);
  assert.equal(helpsNow(boosted, 'splitter'), false);
  boosted.boostSeconds = 30;
  assert.equal(helpsNow(boosted, 'splitter'), true);
});

test('time away earns the same as time on screen with every team talent', () => {
  const teams: [TeamId, Balls][] = [['opener', [4, 0, 0]], ['sparks', [0, 0, 4]], ['cheer', [26, 0, 0]], ['shaker', [4, 26, 0]], ['lanterns', [0, 26, 4]], ['tailwind', [0, 0, 26]], ['echo', [0, 4, 26]]];
  for (const [id, balls] of teams) {
    const make = () => { const s = at(560, team(id), balls); s.carried = 6; s.boostSeconds = 200; return s; };
    const [shown, away] = [make(), make()];
    const list: Ball[] = [];
    syncBalls(list, shown);
    let seed = 7;
    scatterBalls(list, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2 * 2400; i++) step(shown, list, 0.5, false);
    fastForward(away, 200);
    fastForward(away, 2200);
    assert.ok(Math.abs(shown.tokens / away.tokens - 1) < 0.05, `${id}: ${shown.tokens / away.tokens}`);
  }
});

test('another team is best for another way to play, always with four helpers', () => {
  /** Tokens per second with the best number of helpers among the balls of this kind, next to that kind alone. */
  const gain = (id: TeamId, room: number, income: (s: GameState) => number) => {
    const { branch, helper } = TALENTS.find((t) => t.id === id)!;
    const s = at(room, team(id), [0, 0, 0]);
    const place = { heavy: 0, collector: 1, splitter: 2 } as const;
    const with_ = (n: number) => {
      const balls: [number, number, number] = [0, 0, 0];
      if (branch !== 'normal') balls[place[branch]] = 30 - n;
      if (helper !== 'normal') balls[place[helper!]] = n;
      return income(mix(s, balls));
    };
    const all = Array.from({ length: 11 }, (_, n) => with_(n));
    const best = all.indexOf(Math.max(...all));
    return { best, more: all[best]! / all[0]! };
  };
  const calm = (s: GameState) => incomePerSecond(s);
  const boosted = (s: GameState) => incomePerSecond(s, true);
  const night = (s: GameState) => incomePerSecond(s, false, false);
  for (const room of [510, 1005, 2005]) {
    const results = {
      openerCalm: gain('opener', room, calm), openerBoosted: gain('opener', room, boosted), sparksBoosted: gain('sparks', room, boosted),
      shaker: gain('shaker', room, calm), lanterns: gain('lanterns', room, night), tailwind: gain('tailwind', room, calm), cheer: gain('cheer', room, calm),
    };
    const text = JSON.stringify({ room, ...results });
    for (const { best, more } of Object.values(results)) assert.ok(best === TEAM_HELPERS && more > 1.05 && more < 1.4, text);
    assert.ok(results.sparksBoosted.more > results.openerBoosted.more && results.openerCalm.more > 1.1, text);
    assert.ok(gain('sparks', room, calm).more < 1.02, 'nothing without Triple speed');
  }
});

test('nothing becomes strange at the far end', () => {
  const s = at(4000, [...team('opener'), ...team('cheer'), ...team('shaker'), ...team('echo')], [4, 4, 4]);
  for (const x of [secondsPerRoom(s), incomePerSecond(s), hitDamage(s, NORMAL, 3999)]) assert.ok(Number.isFinite(x) && x > 0);
  assert.ok(wallHealth(3999) / hitDamage(s, NORMAL, 3999) > 1);
});
