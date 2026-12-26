import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOST_MAX_SECONDS, MAX_PERKS, OFFLINE_CAP_SECONDS, PERK_AWAY_SECONDS, PERK_DISCOUNT, PERK_FORCE, PERK_GIFT, PERK_KIND, PERK_PAY, PERK_STEEL, STAR_COST, TALENTS_ROOM, upgradeCost } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { collectGoal, fillGoals, isDone } from '../src/game/goals.ts';
import { KIND_IDS, KIND_LIST, setKind } from '../src/game/kinds.ts';
import { MAX } from '../src/game/numbers.ts';
import { awayCap, choosePerk, nextPerkRoom, PERK_EFFECT, PERK_PAIRS, type PerkId, perkOffer, perksWaiting } from '../src/game/perks.ts';
import { startNewRun } from '../src/game/runs.ts';
import { canBuyMany, currentBoostCost, nextBallLevelCost, nextCost, plainIncome } from '../src/game/shop.ts';
import { type Ball, catchUp, fastForward, hitDamage, hitPay, incomePerSecond, step, syncBalls } from '../src/game/sim.ts';
import { canUseStars, starsLeft } from '../src/game/stars.ts';
import { type GameState, type Mix, newGame, restore, roomOf } from '../src/game/state.ts';
import { openSurprise } from '../src/game/surprises.ts';
import { talentsUnlocked, talentWaiting } from '../src/game/talents.ts';

const at = (room: number, perks: PerkId[] = []): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  s.runs = 1;
  s.furthest = 400;
  s.perks = perks;
  return s;
};
const reload = (s: object): GameState => restore(JSON.parse(JSON.stringify(s)), 0, BOOST_MAX_SECONDS)!;

/** Collects the goal of this run, whatever it is. */
function finishRunGoal(s: GameState): void {
  fillGoals(s);
  const slot = s.goals.open.findIndex((g) => g.run);
  s.goals.open[slot]!.have = s.goals.open[slot]!.goal;
  assert.ok(isDone(s.goals.open[slot]!) && collectGoal(s, slot));
}

/** All four goals of the run are done, in a run after getting to room 401. */
const done = (room: number, perks: PerkId[] = []): GameState => {
  const s = at(room, perks);
  s.goals.runDone = 4;
  return s;
};

test('every goal of a run gives one choice, and a new run starts with none', () => {
  const s = newGame(0);
  jumpToRoom(s, 320);
  fillGoals(s);
  assert.equal(perkOffer(s), null, 'not before the first new run');
  assert.ok(startNewRun(s));
  assert.equal(perkOffer(s), null);
  jumpToRoom(s, 30);
  const seen: PerkId[] = [];
  const offers: string[] = [];
  for (let n = 0; n < 4; n++) {
    finishRunGoal(s);
    const offer = perkOffer(s)!;
    offers.push(offer.join());
    assert.equal(choosePerk(s, offer.includes('steel') ? 'pay' : 'steel'), false, 'only one of the two');
    assert.ok(choosePerk(s, offer[n % 2]!));
    assert.equal(choosePerk(s, offer[1 - (n % 2)]!), false, 'and only once');
    seen.push(offer[n % 2]!);
  }
  assert.deepEqual([offers[1], offers[2]], ['cheapTriple,longDay', 'force,discount']);
  assert.deepEqual([s.perks, perkOffer(s)], [seen, null]);
  assert.deepEqual(reload(s).perks, seen);
  jumpToRoom(s, 460);
  assert.ok(startNewRun(s));
  assert.deepEqual([s.perks, perkOffer(s)], [[], null]);
  jumpToRoom(s, 30);
  finishRunGoal(s);
  assert.deepEqual(perkOffer(s), ['steel', 'milestones'], 'the next run offers others');
});

test('after the goals, every 100 rooms past the old record give one more, up to a limit', () => {
  const start = done(401);
  start.perks = ['heavy', 'longDay', 'force', 'normal'];
  assert.deepEqual([perksWaiting(start), nextPerkRoom(start)], [0, 501]);
  const waiting = (room: number): number => { const s = done(room); s.perks = [...start.perks]; return perksWaiting(s); };
  assert.deepEqual([500, 501, 600, 601, 1101].map(waiting), [0, 1, 1, 2, 7]);
  assert.equal(waiting(5000), MAX_PERKS - 4);
  assert.equal(nextPerkRoom(done(5000)), null);
  const early = done(501);
  early.goals.runDone = 3;
  assert.deepEqual([perksWaiting(early), nextPerkRoom(early)], [3, null], 'not before the goals');
});

test('all pairs take turns, also after the first round', () => {
  const s = done(5000);
  const offers: string[] = [];
  for (let n = 0; n < MAX_PERKS; n++) {
    const offer = perkOffer(s)!;
    offers.push(offer.some((id) => (KIND_IDS as readonly string[]).includes(id)) ? 'kinds' : offer.join());
    assert.ok(choosePerk(s, offer[0]!));
  }
  assert.equal(perkOffer(s), null);
  for (const pair of PERK_PAIRS) assert.equal(offers.filter((o) => o === String(pair)).length, pair === 'kinds' ? 4 : 2, String(pair));
  assert.deepEqual(reload(s).perks, s.perks);
});

test('boosts for balls are only offered for kinds in use', () => {
  const offerWith = (playing: Mix, away: Mix, perks: PerkId[] = []) => {
    const s = done(250);
    s.mixes = { playing, away };
    s.perks = perks;
    return [...perkOffer(s)!].sort();
  };
  const mix = (heavy: number, collector: number, splitter = 0): Mix => ({ heavy, collector, splitter });
  assert.deepEqual(offerWith(mix(0, 0), mix(1, 0)), ['heavy', 'normal']);
  assert.deepEqual(offerWith(mix(0.6, 0.4), mix(0.6, 0.4)), ['collector', 'heavy']);
  assert.deepEqual(offerWith(mix(0.05, 0.4, 0.55), mix(0, 0.5, 0.5)), ['collector', 'splitter'], 'one ball is not enough');
  assert.deepEqual(offerWith(mix(0.4, 0.2), mix(0.4, 0.2), ['heavy', 'longDay', 'force']), ['collector', 'normal'], 'then the others');
  assert.deepEqual(offerWith(mix(1, 0), mix(1, 0)), ['cheapTriple', 'longDay'], 'nothing to choose between with one kind');
});

test('the same boost again adds less every time, and time away ends at a day', () => {
  for (const id of Object.keys(PERK_EFFECT) as PerkId[]) {
    const effect = PERK_EFFECT[id];
    const steps = [0, 1, 2, 3].map((n) => Math.abs(effect(n + 1) - effect(n)));
    if (id === 'longDay') assert.deepEqual([0, 1, 2, 3, 4, 9].map(effect), [8, 12, 16, 20, 24, 24].map((h) => h * 3600));
    else assert.ok(steps[0]! > steps[1]! && steps[1]! > steps[2]! && steps[2]! > steps[3]! && steps[3]! > 0, `${id}: ${steps}`);
    assert.ok(id === 'longDay' || effect(0) === 1);
  }
  const s = done(1101, ['longDay', 'longDay', 'longDay', 'longDay']);
  s.starsFound = 9;
  assert.equal(awayCap(s), 24 * 3600);
  assert.equal(canUseStars(s, 'longer'), false, 'a star would add nothing');
  while (perkOffer(s)) {
    assert.ok(!perkOffer(s)!.includes('longDay'));
    choosePerk(s, perkOffer(s)![0]!);
  }
});

test('who is already in a later run can choose for the goals and rooms that are done', () => {
  const s = at(200);
  s.goals.runDone = 3;
  const { perks: _p, ...old } = s;
  const loaded = reload(old);
  assert.deepEqual([loaded.perks, perksWaiting(loaded)], [[], 3]);
  for (let n = 0; n < 3; n++) assert.ok(choosePerk(loaded, perkOffer(loaded)![0]!));
  assert.equal(perkOffer(loaded), null);
  assert.deepEqual(reload({ ...s, perks: ['heavy', 'nope', 7, 'force', 'normal', 'pay'] }).perks, ['heavy', 'force', 'normal'], 'not more than earned');
  assert.deepEqual(reload({ ...s, perks: 'x' }).perks, []);
  assert.deepEqual(reload({ ...s, perks: ['toString'] }).perks, []);
  assert.deepEqual(reload({ ...s, runs: 0, perks: ['heavy'] }).perks, []);
  assert.equal(perksWaiting(reload(done(720, ['heavy', 'longDay', 'force', 'splitter']))), 3, 'past the old record already');
});

test('the boosts for balls do what they say, for their own kind', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a / b - 1) < 1e-3, `${a} ${b}`);
  const kinds = { normal: [0], heavy: [1, 3], splitter: [4] };
  for (const [id, own] of Object.entries(kinds)) KIND_LIST.forEach((kind, k) => {
    near(hitDamage(at(250, [id as PerkId]), kind, 249) / hitDamage(at(250), kind, 249), own.includes(k) ? PERK_KIND : 1);
  });
  for (const kind of KIND_LIST) {
    near(hitDamage(at(250, ['force']), kind, 249) / hitDamage(at(250), kind, 249), PERK_FORCE);
    near(hitDamage(at(250, ['steel']), kind, 249) / hitDamage(at(250), kind, 249), 1);
    near(hitDamage(at(315, ['steel']), kind, 314) / hitDamage(at(315), kind, 314), PERK_STEEL);
  }
  near(hitPay(at(250, ['collector']), KIND_LIST[2]!, 249) / hitPay(at(250), KIND_LIST[2]!, 249), PERK_KIND);
  near(incomePerSecond(at(250, ['pay'])) / incomePerSecond(at(250)), PERK_PAY);
  assert.equal(plainIncome(at(250, ['normal'])), plainIncome(at(250)), 'prices and gifts do not follow it');
});

test('the other boosts do what they say', () => {
  const [plain, cheap] = [at(250), at(250, ['discount'])];
  assert.equal(nextCost(cheap, 'power'), Math.round(upgradeCost('power', cheap.levels.power) * PERK_DISCOUNT));
  assert.equal(nextBallLevelCost(cheap, 'normal'), Math.round(nextBallLevelCost(plain, 'normal') * PERK_DISCOUNT));
  assert.ok(Math.abs(currentBoostCost(at(250, ['cheapTriple'])) / currentBoostCost(plain) - 0.5) < 0.03);

  const gift = (s: GameState) => openSurprise(Object.assign(s, { surprise: 'tokens' }))!.tokens;
  assert.ok(Math.abs(gift(at(250, ['gifts'])) / gift(at(250)) - PERK_GIFT) < 1e-6);

  const away = (s: GameState, hours: number) => catchUp(s, s.countedTo + hours * 3600_000);
  assert.equal(away(at(250), 20).seconds, OFFLINE_CAP_SECONDS);
  const night = at(250, ['longDay']);
  night.longAway = true;
  assert.deepEqual([away(night, 11).seconds, night.longAway], [11 * 3600, true], 'the star waits for a time away that needs it');
  assert.deepEqual([away(night, 20).seconds, night.longAway], [20 * 3600, false]);
  const { seconds, capped } = away(night, 20);
  assert.deepEqual([seconds, capped], [PERK_AWAY_SECONDS, true]);
});

test('with boosts, the game still earns the same on screen and away', () => {
  for (const perks of [['heavy', 'force'], ['collector', 'milestones'], ['splitter', 'pay'], ['steel', 'normal']] as PerkId[][]) {
    const from = at(perks[0] === 'steel' ? 311 : 198, perks);
    from.levels.power -= 4;
    setKind(from, 'heavy', 5);
    setKind(from, 'collector', 5);
    setKind(from, 'splitter', 5);
    const [shown, away] = [structuredClone(from), structuredClone(from)];
    const balls: Ball[] = [];
    syncBalls(balls, shown);
    for (let t = 0; t < 3600; t += 0.5) step(shown, balls, 0.5, false);
    fastForward(away, 3600);
    assert.ok(Math.abs(shown.tokens / away.tokens - 1) < 0.05, `${perks}: ${shown.tokens / away.tokens}`);
    assert.ok(Math.abs(roomOf(shown) - roomOf(away)) <= 1);
  }
});

test('talents come after the first heavy balls, and who has them keeps them', () => {
  const s = newGame(0);
  jumpToRoom(s, TALENTS_ROOM);
  assert.deepEqual([talentsUnlocked(s), talentWaiting(s)], [false, false]);
  assert.ok(talentsUnlocked({ ...s, talentsSeen: true }) && talentWaiting({ ...s, talentsSeen: true }));
  assert.ok(talentsUnlocked({ ...s, talents: ['powerHit'] }));
  jumpToRoom(s, TALENTS_ROOM + 1);
  assert.deepEqual([talentsUnlocked(s), talentWaiting(s)], [true, true]);
});

test('the away mix is introduced by the first time away, and older saves have it', () => {
  const s = newGame(0);
  jumpToRoom(s, 27);
  catchUp(s, 30_000);
  assert.equal(s.awayMet, false, 'a moment away does not count');
  catchUp(s, 600_000);
  assert.deepEqual([s.awayMet, s.awaySeen], [true, false]);
  assert.deepEqual([reload(s).awayMet, reload(s).awaySeen], [true, false]);
  const { awayMet: _m, awaySeen: _s, ...old } = s;
  assert.deepEqual([reload({ ...old, heavySeen: true }).awayMet, reload({ ...old, heavySeen: true }).awaySeen], [true, true]);
  assert.equal(reload(old).awayMet, false);
});

test('buying many at once counts the rising prices', () => {
  const s = at(20);
  const { power } = s.levels;
  const cost = [0, 1, 2].reduce((sum, n) => sum + upgradeCost('power', power + n), 0);
  s.tokens = cost;
  assert.ok(canBuyMany(s, 'power', 3) && !canBuyMany(s, 'power', 4));
  s.tokens = cost - 1;
  assert.equal(canBuyMany(s, 'power', 3), false);
  s.tokens = MAX;
  s.levels.speed = 1e6;
  assert.equal(canBuyMany(s, 'speed', 1), false);
});

test('the fourth goal is cheaper now, and who bought it before gets the difference back once', () => {
  const s = at(130);
  s.furthest = 530; // 5 stars
  s.goals.fourth = true;
  s.starsSpent = 5;
  const { perks: _p, ...old } = s;
  const loaded = reload(old);
  assert.deepEqual([STAR_COST.fourth, starsLeft(loaded)], [3, 2]);
  assert.equal(starsLeft(reload(loaded)), 2);
  assert.equal(starsLeft(reload({ ...old, goals: { ...s.goals, fourth: false } })), 0);
});
