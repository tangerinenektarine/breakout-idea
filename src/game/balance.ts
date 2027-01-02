/** All the tuning numbers. Run `npm run pacing` after changing anything here. */
import { amount, clamp, unitFor } from './numbers.ts';
import { isMilestone } from './zones.ts';

/** Inside of the room, in world units. Fixed, so every screen earns the same. */
export const ROOM_W = 100;
export const ROOM_H = 116;
export const BALL_R = 3;

/**
 * The part of their damage that balls other than heavy ones do to a steel wall. Changing the
 * mix for steel should be worth a tap, but never changing it should not cost too much.
 */
export const STEEL_DAMAGE = 1 / 3;

/**
 * Heavy balls, relative to a normal one. They do 1.3 times the damage per second,
 * but Triple speed does not work on them, so neither kind is always best.
 */
export const HEAVY = { unlockRoom: 25, speed: 0.5, damage: 2.6, boosts: false, radius: 5, pay: 0, steel: 1 };

/**
 * The first heavy balls are this many times as strong in the room where they unlock, so that a new
 * player sees what they do, also next to Triple speed. It fades out room by room, and is over at `until`.
 */
export const FIRST_HEAVY = { strength: 2.5, until: 60 };
export const firstHeavy = (room: number): number => fading(FIRST_HEAVY, HEAVY.unlockRoom, room);
function fading({ strength, until }: { strength: number; until: number }, from: number, room: number): number {
  const left = (until - room) / (until - from);
  return room < from || left <= 0 ? 1 : strength ** left;
}

/**
 * Collectors, relative to a normal ball. Every hit pays by itself, but does little
 * damage, so rooms take much longer. `pay` is a part of the wall's reward, times the
 * part of the wall a normal hit would break. With a COLLECTOR_CURVE below 1, that is
 * worth slowly more as walls get tougher.
 */
export const COLLECTOR = { unlockRoom: 50, speed: 1, damage: 0.1, boosts: false, radius: 3, pay: 0.7, steel: STEEL_DAMAGE };
export const COLLECTOR_CURVE = 0.8;
/**
 * The first collectors find this many times as much in the room where they unlock, like the first heavy
 * balls, so that a few of them pay off next to normal balls. It is over when they pay off by themselves.
 */
export const FIRST_COLLECTOR = { strength: 2, until: 120 };
export const firstCollector = (room: number): number => fading(FIRST_COLLECTOR, COLLECTOR.unlockRoom, room);
/** The same for how far ahead their ball level is. Much higher, and staying in one room to collect would never stop paying off. */
export const COLLECTOR_LEVEL_CURVE = 0.3;

/**
 * Splitters, relative to a normal ball. When any wall breaks, each becomes two for SPLIT_SECONDS.
 * One is weaker than a normal ball, two are stronger than a heavy ball: best when walls break fast.
 * Rooms often take 20 to 40 seconds, so with only 5 seconds they would hardly ever be split.
 */
export const SPLITTER = { unlockRoom: 150, speed: 1, damage: 0.9, boosts: false, radius: 4, pay: 0, steel: STEEL_DAMAGE };
export const SPLIT_SECONDS = 10;

export const OFFLINE_CAP_SECONDS = 8 * 3600;
/** With the stars treat, once. It waits for a time away that is long enough to be worth it. */
export const LONG_AWAY_SECONDS = 24 * 3600;
export const LONG_AWAY_FROM = 9 * 3600;

/**
 * While the game is open, walls and rooms pay up to this much extra: all of it when
 * every ball is normal, half of it when half of them are, and so on. This makes
 * all normal nearly as good as the best mix without boosting, and as good with a
 * couple of boosts now and then. Nobody should have to boost all the time.
 */
export const OPEN_BONUS = 0.4;
export const BOOST_MULTIPLIER = 3;
export const BOOST_SECONDS = 60;
export const BOOST_MAX_SECONDS = 300;
/** A boost costs this many seconds of what the balls would earn if all were normal. */
const BOOST_PRICE_SECONDS = 50;
/**
 * Every boost bought soon after others costs more. This many in BOOST_REST_SECONDS stay at the
 * normal price; the highest price is back to normal after the same time.
 */
const BOOSTS_AT_REST = 2;
export const BOOST_REST_SECONDS = 15 * 60;
const BOOST_PRICE_GROWTH = 1.4;
/** The count of recent boosts stops here, so that the price always falls back in time. */
export const MAX_RECENT_BOOSTS = 3;

/** How many recent boosts still count after this many seconds. */
export function recentBoostsAfter(recent: number, seconds: number): number {
  return Math.max(0, recent - (seconds * BOOSTS_AT_REST) / BOOST_REST_SECONDS);
}

/** How many times the normal price a boost costs. */
export function boostPriceFactor(recent: number): number {
  return BOOST_PRICE_GROWTH ** Math.max(0, recent - (BOOSTS_AT_REST - 1));
}

/** Seconds until a boost is back at its normal price. */
export function boostRestLeft(recent: number): number {
  return (Math.max(0, recent - (BOOSTS_AT_REST - 1)) * BOOST_REST_SECONDS) / BOOSTS_AT_REST;
}

export type UpgradeId = 'power' | 'speed' | 'balls' | 'bounty' | 'boostHits' | 'nightPay';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  /** Takes the place of this upgrade once that is at its maximum. */
  after?: UpgradeId;
}

/** No highest level, for all anyone will ever notice. */
const MANY = 1e9;

export const UPGRADES: readonly UpgradeDef[] = [
  { id: 'power', name: 'Power', baseCost: 15, costGrowth: 1.15, maxLevel: MANY },
  { id: 'balls', name: 'Extra ball', baseCost: 40, costGrowth: 3.5, maxLevel: 29 },
  { id: 'speed', name: 'Speed', baseCost: 30, costGrowth: 2, maxLevel: 25 },
  { id: 'bounty', name: 'Payout', baseCost: 50, costGrowth: 1.8, maxLevel: MANY },
  { id: 'boostHits', name: 'Smash', baseCost: 2e9, costGrowth: 5, maxLevel: MANY, after: 'speed' },
  { id: 'nightPay', name: 'Night', baseCost: 1e17, costGrowth: 5, maxLevel: MANY, after: 'balls' },
];

export function upgradeDef(id: UpgradeId): UpgradeDef {
  return UPGRADES.find((u) => u.id === id)!;
}

/** Prices and payments are in the unit that the player's tokens are counted in: see numbers.ts. */
export function upgradeCost(id: UpgradeId, level: number, unit = 0): number {
  const u = upgradeDef(id);
  return amount(() => Math.round(u.baseCost * u.costGrowth ** level), () => Math.log(u.baseCost) + level * Math.log(u.costGrowth), unit);
}

/** The natural logarithm of the damage at a level of Power. */
export const lnDamageAt = (level: number): number => Math.log(10) + level * Math.log(1.15);
export function damageAt(level: number): number {
  return amount(() => Math.round(10 * 1.15 ** level), () => lnDamageAt(level), 0);
}

/** World units per second, before any boost. */
export function speedAt(level: number): number {
  return 70 * (1 + 0.08 * level);
}

/**
 * Smash: how many times as hard the balls that Triple speed works on hit while it runs. Night: how many
 * times as much time away earns. Walls do not get tougher for these, because each is only for one way to play. So
 * they are expensive and grow slowly: with cheaper levels, who never boosts would fall behind, and who always does
 * would run away. More tokens help less than harder hits, so Night adds more.
 */
export const LATE = { boostHits: { gain: 0.01, step: 0.05 }, nightPay: { gain: 0.02, step: 0.2 } };
export const LATE_EVERY = 10;
export function lateAt(id: keyof typeof LATE, level: number): number {
  return 1 + LATE[id].gain * level + LATE[id].step * Math.floor(level / LATE_EVERY);
}

export function ballCountAt(level: number): number {
  return 1 + level;
}

const plainPayout = (level: number): number => 1 + 0.25 * level;
/** Levels add less and less to what you have, so every so many of them Payout also gets this many times better. */
export const PAYOUT_JUMP_EVERY = 25;
export const PAYOUT_JUMP = 2;

export function payoutAt(level: number): number {
  return clamp(plainPayout(level) * PAYOUT_JUMP ** Math.floor(level / PAYOUT_JUMP_EVERY));
}
export const lnPayoutAt = (level: number): number => Math.log(plainPayout(level)) + Math.floor(level / PAYOUT_JUMP_EVERY) * Math.log(PAYOUT_JUMP);

/**
 * What walls expect of Payout, without steps. On average as much as the jumps give: income decides how fast
 * a player gets stronger, so walls that stay behind would make every later room faster, not only a few.
 */
const lnSteadyPayout = (level: number, jumps = true): number =>
  Math.log(plainPayout(level)) + (jumps ? steadyJumps(level) * Math.log(PAYOUT_JUMP) : 0);
const steadyPayout = (level: number): number => plainPayout(level) * PAYOUT_JUMP ** steadyJumps(level);

/** How many jumps that is. The payout itself also buys levels sooner, which hardly matters between jumps but does for when they come. */
function steadyJumps(level: number): number {
  return Math.max(0, (level + payoutSooner(level)) / PAYOUT_JUMP_EVERY - 0.5);
}
function payoutSooner(level: number): number {
  const part = Math.log(PAYOUT_JUMP) / PAYOUT_JUMP_EVERY / Math.log(upgradeDef('bounty').costGrowth);
  // The levels bought sooner buy others sooner in turn. That only matters very far in the game, and is left out
  // before that, so that no wall that players have already met changes.
  const inTurn = (Math.max(0, level - 800) * part ** 2) / (1 - part);
  return Math.log(plainPayout(level)) / Math.log(upgradeDef('bounty').costGrowth) + part * level + inTurn;
}

/** Walls pay this much more, layer by layer, and need this much more damage. */
const LAYER_GROWTH = 1.1;

/** Rooms it takes for income to grow enough to pay for the next level of an upgrade. */
const roomsPerLevel = Object.fromEntries(
  UPGRADES.map((u) => [u.id, Math.log(u.costGrowth) / Math.log(LAYER_GROWTH)]),
) as Record<UpgradeId, number>;

/**
 * Walls are numbered from 0 on each side.
 *
 * Power and layers grow at matching rates, so power alone keeps pace. The other
 * upgrades multiply on top of that, so health also follows the levels a player
 * is expected to have by that layer. `slowdown` then makes each layer take a
 * little longer than the one before: that is the only long-term brake.
 */
export const wallHealth = (layer: number): number => wallAt(layer).health;
/** The unit that the health of this layer is counted in, and the damage that is done to it. */
export const wallUnit = (layer: number): number => wallAt(layer).unit;
/** The natural logarithm of its health, to compare walls that are far apart. */
export const lnWallHealth = (layer: number): number => wallAt(layer).ln;

interface WallNumbers { health: number; unit: number; ln: number }
function wallAt(layer: number): WallNumbers {
  // Asked for on every hit, almost always about the same few layers.
  const known = healths.get(layer);
  if (known !== undefined) return known;
  const expected = (id: UpgradeId) => Math.min(layer / roomsPerLevel[id], upgradeDef(id).maxLevel);
  const balls = ballCountAt(expected('balls')) * (speedAt(expected('speed')) / speedAt(0));
  const slowdown = (1 + layer / 14) ** 0.6;
  // Up to 60% extra around room 40, to pace the first hour. Gone again after a few hundred rooms.
  const x = layer / 40;
  const early = 1 + 0.6 * x * Math.exp(1 - x);
  const ln = Math.log(40) + layer * Math.log(LAYER_GROWTH) + Math.log(balls * slowdown * early * thickness(layer)) + lnSteadyPayout(expected('bounty')) + lnBallLevelHealth(layer);
  const unit = unitFor(ln / Math.LN10);
  const health = amount(() => Math.round(40 * LAYER_GROWTH ** layer * balls * steadyPayout(expected('bounty')) * slowdown * early * ballLevelHealth(layer) * thickness(layer)), () => ln, unit);
  if (healths.size > 5000) healths.clear();
  const wall = { health, unit, ln };
  healths.set(layer, wall);
  return wall;
}
const healths = new Map<number, WallNumbers>();

/**
 * After NEW_RUN_ROOM walls get this many times tougher on top, which nothing you buy makes up for: only
 * the power that carries over from a new run does. Quickly at first, so that a first run clearly slows
 * down, and then in step with the rooms, so that nobody gets stuck.
 */
const THICK = { rooms: 400, times: 2.5 };
export function thickness(layer: number): number {
  if (layer <= NEW_RUN_ROOM) return 1;
  if (layer < THICK.rooms) return THICK.times ** ((layer - NEW_RUN_ROOM) / (THICK.rooms - NEW_RUN_ROOM));
  return (THICK.times * layer) / THICK.rooms;
}

/**
 * Levels for each kind of ball, from the time that Speed and Extra ball run out. Prices grow so slowly
 * that a jump stays something to look forward to.
 */
export const BALL_LEVELS_ROOM = 200;
const BALL_LEVEL = { baseCost: 2e10, costGrowth: 1.3, gain: 1.03 };
/** Every so many levels, a kind also gets this many times better. */
export const JUMP_EVERY = 25;
export const JUMP = 2;
export const MAX_BALL_LEVEL = MANY;

/** Levels up to those of your best kind cost this part of the price, so that a second kind can catch up. */
const CATCH_UP_PRICE = 0.1;

/** The price of the level after this one, when your best kind has level `best`. */
export function ballLevelCost(level: number, best = level, unit = 0): number {
  const base = BALL_LEVEL.baseCost * (level < best ? CATCH_UP_PRICE : 1);
  return amount(() => Math.round(BALL_LEVEL.baseCost * BALL_LEVEL.costGrowth ** level * (level < best ? CATCH_UP_PRICE : 1)), () => Math.log(base) + level * Math.log(BALL_LEVEL.costGrowth), unit);
}

/** How many times as strong this level makes a ball. */
export function ballStrength(level: number): number {
  return clamp(BALL_LEVEL.gain ** level * JUMP ** Math.floor(level / JUMP_EVERY));
}
export const lnBallStrength = (level: number): number => level * Math.log(BALL_LEVEL.gain) + Math.floor(level / JUMP_EVERY) * Math.log(JUMP);

const steadyPayoutLevel = (layer: number): number => Math.min(upgradeDef('bounty').maxLevel, layer / roomsPerLevel.bounty);

/** The level that costs as much as the Power a player buys around this layer. */
function steadyBallLevel(layer: number, jumps = true): number {
  if (layer < BALL_LEVELS_ROOM) return 0;
  const power = upgradeDef('power');
  const level = layer / roomsPerLevel.power + lnSteadyPayout(steadyPayoutLevel(layer), jumps) / Math.log(power.costGrowth);
  const cost = Math.log(power.baseCost) + level * Math.log(power.costGrowth);
  return Math.min(MAX_BALL_LEVEL, Math.max(0, (cost - Math.log(BALL_LEVEL.baseCost)) / Math.log(BALL_LEVEL.costGrowth)));
}

/** The same in whole levels, for test mode and for saves from before there were ball levels. */
export function expectedBallLevel(layer: number): number {
  return Math.floor(steadyBallLevel(layer));
}

/** Walls are this much tougher because of ball levels: never more than those levels make up for, also just before a jump. */
export function ballLevelHealth(layer: number, jumps = true): number {
  const level = steadyBallLevel(layer, jumps);
  return clamp(Math.max(1, BALL_LEVEL.gain ** (level - 1) * JUMP ** (level / JUMP_EVERY - 1)));
}
export function lnBallLevelHealth(layer: number, jumps = true): number {
  const level = steadyBallLevel(layer, jumps);
  return Math.max(0, (level - 1) * Math.log(BALL_LEVEL.gain) + (level / JUMP_EVERY - 1) * Math.log(JUMP));
}

/** How many times as tough the jumps of Payout made the walls of this layer. */
export function payoutJumpHealth(layer: number): number {
  const level = steadyPayoutLevel(layer);
  return clamp(Math.exp(lnSteadyPayout(level) - lnSteadyPayout(level, false) + lnBallLevelHealth(layer) - lnBallLevelHealth(layer, false)));
}

/**
 * For a save from before those jumps: the lowest Payout level with about the jumps that walls expect
 * here, and the levels of Power that make up for the tougher walls.
 */
export function levelsForJumps(layer: number): { bounty: number; power: number } {
  return {
    bounty: PAYOUT_JUMP_EVERY * Math.round(steadyJumps(steadyPayoutLevel(layer))),
    power: Math.ceil(Math.log(payoutJumpHealth(layer)) / Math.log(1.15) - 1e-9),
  };
}

/** About the upgrades a steady player has when reaching a layer. Used by test mode. */
export function expectedLevels(layer: number): Record<UpgradeId, number> {
  const level = (id: UpgradeId, extra = 0) =>
    Math.min(upgradeDef(id).maxLevel, Math.round(layer / roomsPerLevel[id] + extra));
  const bounty = level('bounty', payoutSooner(steadyPayoutLevel(layer)));
  // A higher payout buys power sooner.
  const sooner = lnPayoutAt(bounty) / Math.log(upgradeDef('power').costGrowth);
  // Those that come later start where the first one ends, at a price of their own.
  const late = (id: 'boostHits' | 'nightPay') => {
    const { after, baseCost, costGrowth } = upgradeDef(id);
    if (level(after!) < upgradeDef(after!).maxLevel) return 0;
    const power = upgradeDef('power');
    return Math.max(0, Math.round((Math.log(power.baseCost / baseCost) + level('power', sooner) * Math.log(power.costGrowth)) / Math.log(costGrowth)));
  };
  return { power: level('power', sooner), balls: level('balls'), speed: level('speed'), bounty, boostHits: late('boostHits'), nightPay: late('nightPay') };
}

export function wallReward(layer: number, payoutLevel: number, unit = 0): number {
  return amount(() => Math.round(5 * LAYER_GROWTH ** layer * payoutAt(payoutLevel)), () => lnWallReward(layer, payoutLevel), unit);
}
export const lnWallReward = (layer: number, payoutLevel: number): number => Math.log(5) + layer * Math.log(LAYER_GROWTH) + lnPayoutAt(payoutLevel);

/** This part of what a wall pays comes bit by bit while it wears down, and the rest when it breaks. */
const WEAR_PAY = 0.5;

/**
 * What a wall that pays `total` has paid with this part of it (0 to 1) left. A hit pays the
 * difference between before and after, so rounding never adds or loses anything.
 */
export function paidByWear(total: number, left: number): number {
  return Math.round(total * WEAR_PAY * (1 - Math.max(0, left)));
}

/** Paid once all four walls of a room are gone. */
export function roomBonus(room: number, payoutLevel: number, unit = 0): number {
  return clamp(2 * wallReward(room, payoutLevel, unit));
}

/** A milestone pays this many normal rooms on top (a room pays four walls and its bonus). */
const MILESTONE_ROOMS = 5;

/** Extra tokens for clearing a room: 0 unless it is a milestone. */
export function milestoneBonus(room: number, payoutLevel: number, unit = 0): number {
  if (!isMilestone(room)) return 0;
  return clamp(MILESTONE_ROOMS * (4 * wallReward(room, payoutLevel, unit) + roomBonus(room, payoutLevel, unit)));
}

/** Clearing this room unlocks New run. */
export const NEW_RUN_ROOM = 300;
/**
 * What all tokens earned are multiplied by after a new run, by the number of rooms cleared:
 * 3 at room 300, 4.2 at 600, 5.6 at 1,000. Large enough to be worth it for someone who only
 * looks in every few hours, and flattening out so that a constant player does not run away.
 */
const RUN_BONUS_START = 2;
const RUN_BONUS_CURVE = 0.7;

export function runBonus(rooms: number): number {
  // In steps of 0.1, so it is exactly the number the player sees.
  return Math.floor(10 * (1 + RUN_BONUS_START * (rooms / NEW_RUN_ROOM) ** RUN_BONUS_CURVE) + 1e-9) / 10;
}

/**
 * How many times as hard all balls hit after a new run, for good, by the number of rooms cleared: 5 at room 300,
 * 6.3 at 600, 7.6 at 1,000. That is enough to race through the rooms where the run before slowed down. It grows
 * slower than walls get tougher, so that every run slows down in the end, instead of running away.
 */
const RUN_POWER = { start: 5, curve: 0.35 };

export function runPower(rooms: number): number {
  return Math.floor(10 * RUN_POWER.start * (rooms / NEW_RUN_ROOM) ** RUN_POWER.curve + 1e-9) / 10;
}

/**
 * Keystones for a run, by the rooms it cleared. Rooms past the old record count `record` times as much: the way back
 * is quick, so otherwise starting over again and again would be the best way to get them.
 */
export const KEYSTONES = { worth: 0.2, per: 100, curve: 1.5, record: 10 };
/**
 * An early run ends before the old record. It is possible after so many rooms cleared in the run itself, so without
 * those that Shortcut skips, and pays this part of the keystones, but at least one. With all of them, repeating short
 * runs would be the best way to play.
 */
export const EARLY_RUN = { rooms: 300, part: 1 / 3 };
/** From this many new runs on, keystones can be spent. */
export const WORKSHOP_RUNS = 2;
/** For players from before keystones: at most this many of their runs count. */
export const OLD_RUNS = 10;

/** What the workshop has. The first level costs `cost`, and each one after it `growth` times as much plus `more`. */
export type ToolId = 'shortcut' | 'fastTrack' | 'buyer' | 'thirdBoost' | 'veins' | 'pureGold' | 'strong' | 'helper' | 'nightBuyer' | 'nights' | 'hunters' | 'deep';
export const WORKSHOP: Record<ToolId, { cost: number; growth: number; more: number; maxLevel: number }> = {
  shortcut: { cost: 4, growth: 1.4, more: 0, maxLevel: 30 },
  fastTrack: { cost: 3, growth: 1, more: 1, maxLevel: MANY },
  buyer: { cost: 15, growth: 2, more: 0, maxLevel: 3 },
  thirdBoost: { cost: 25, growth: 1, more: 0, maxLevel: 1 },
  veins: { cost: 10, growth: 1.8, more: 0, maxLevel: 6 },
  pureGold: { cost: 5, growth: 1.15, more: 0, maxLevel: MANY },
  strong: { cost: 6, growth: 1.1, more: 0, maxLevel: MANY },
  helper: { cost: 30, growth: 1, more: 0, maxLevel: 1 },
  nightBuyer: { cost: 10, growth: 2, more: 0, maxLevel: 6 },
  nights: { cost: 8, growth: 1.5, more: 0, maxLevel: 8 },
  hunters: { cost: 6, growth: 1.3, more: 0, maxLevel: 10 },
  deep: { cost: 15, growth: 1.35, more: 0, maxLevel: 30 },
};
/** Shortcut: every level skips this part of the way that is left to the old record. */
export const SHORTCUT = 0.07;
/** Fast track: how much harder all balls hit per level, and from which part of the way to the old record it fades out. */
export const FAST_TRACK = { gain: 0.2, fades: 0.8 };

/** Gold veins: every level makes the groups of rooms with one golden wall this much smaller. Pure gold: how many times more those pay. */
export const VEINS = 1;
export const PURE_GOLD = 1;
/** Strong balls: how much harder all balls hit, always. */
export const STRONG = 0.03;
/** The Night buyer comes only when a time away is at least this long. */
export const NIGHT_BUYER_FROM = 3600;
/** Longer nights: how much longer every time away counts. Hunters: how many more gifts heavy balls bring. */
export const LONGER_NIGHTS = 3600;
export const HUNTERS = 0.15;
/**
 * Soft walls: far in the game, walls get tougher with about this power of the rooms, on top of what upgrades make up
 * for. Every level takes away this part of what is left of that.
 */
export const DEEP = { from: 400, power: 1.6, part: 0.012 };

/** What this level of a tool costs, counted from 1. */
export function toolCost(id: ToolId, level: number): number {
  const { cost, growth, more } = WORKSHOP[id];
  return Math.round(cost * growth ** (level - 1)) + more * (level - 1);
}
/** What all levels up to this one cost together. */
export function toolsCost(id: ToolId, level: number): number {
  const { cost, growth, more } = WORKSHOP[id];
  if (growth === 1) return level * cost + (more * level * (level - 1)) / 2;
  let sum = 0;
  for (let n = 1; n <= level; n++) sum += toolCost(id, n);
  return sum;
}

/**
 * When the game says that it is time for a new run: when rooms take `slower` times as long as about `rooms` rooms
 * earlier, and the bonus grows by at least `bonus` times. In any case at room `latest` of the first run, and later once
 * the bonus grows by `surely` times. The pace is kept for `every` so many rooms, once at most `unspent` levels of Power
 * can be bought.
 */
export const GUIDE = { slower: 2, rooms: 100, every: 20, bonus: 1.5, latest: 390, surely: 2, unspent: 3 };

export function boostCost(incomePerSecond: number, recent = 0): number {
  const raw = Math.max(10, incomePerSecond * BOOST_PRICE_SECONDS) * boostPriceFactor(recent);
  // Two significant figures, so the price does not flicker.
  return clamp(Number(raw.toPrecision(2)));
}

/**
 * A steel breaker costs this part of what the steel rooms it covers pay. The price belongs to
 * the rooms and not to your income, so buying it long before the steel is not cheaper.
 */
const BREAKER_PRICE = 0.25;

/** A steel breaker is only offered when it saves about this many seconds or more. Players who race through steel do not need one. */
export const BREAKER_WORTH_SECONDS = 30;

/** For the steel rooms from layer `from` up to, but not including, `to`. */
export function steelBreakerCost(from: number, to: number, unit = 0): number {
  const { bounty } = expectedLevels(from);
  let pay = 0;
  for (let layer = from; layer < to; layer++) pay += 4 * wallReward(layer, bounty, unit) + roomBonus(layer, bounty, unit);
  return clamp(Number((pay * BREAKER_PRICE).toPrecision(2)));
}

/**
 * Team talents: each of the first few balls of another kind, the helpers, makes the kind of the branch this much
 * better. More helpers than that add nothing, so a few of them among many others are best.
 */
export const TEAM_HELPERS = 4;
export const TEAM = {
  /** Heavy balls help: normal balls hit harder. */
  opener: 0.08,
  /** Splitters help: normal balls hit harder while Triple speed runs. */
  sparks: 0.09,
  /** Normal balls help: heavy balls hit harder. */
  cheer: 0.1,
  /** Collectors help: heavy balls bring more gifts for time away. */
  treasure: 0.15,
  /** Heavy balls help: collectors find more. */
  shaker: 0.06,
  /** Splitters help: collectors find more while the game is closed. */
  lanterns: 0.08,
  /** Normal balls help: splitters hit harder. */
  tailwind: 0.09,
  /** Collectors help: splitters stay split longer, in seconds. */
  echo: 2,
};

/** Points for a talent on the first, second and third step of a branch, and for a team talent at its end. */
export const TALENT_COSTS = [1, 2, 3, 3];
/** Power hit: every so many hits of a normal ball, one is this many times as hard. */
export const POWER_HIT_EVERY = 10;
export const POWER_HIT = 2;
/** Breakthrough: the part the next wall has already lost when a normal ball breaks one. */
export const BREAKTHROUGH = 0.1;
/** Long boost: triple speed lasts this many times as long. */
export const LONG_BOOST = 2;
/** Good company: how much faster every normal ball makes each of the others. */
export const COMPANY_SPEED = 0.005;

/** First strike: heavy balls hit this many times as hard while a wall has more than half left. */
export const FIRST_STRIKE = 1.3;
/** Steel drill: how many times as hard heavy balls hit steel. */
export const STEEL_DRILL = 2;
/** Shockwave: the part of a heavy hit that the opposite wall takes as well. */
export const SHOCKWAVE = 0.15;
/** Giant: one heavy ball is this big, and hits this many times as hard as the others. */
export const GIANT_RADIUS = 8;
export const GIANT_DAMAGE = 3;
/** Jackpot: every so many hits of a collector, one pays this many times as much. */
export const JACKPOT_EVERY = 50;
export const JACKPOT = 6;
/** Finder's fee: how many times as much a wall pays when a collector breaks it. */
export const FINDERS_FEE = 1.5;
/** Quick hands: how much faster collectors are. */
export const QUICK_HANDS = 1.15;
/** Rare find: how much more collectors pay when hardly any ball is one. Nothing more when all are. */
export const RARE_FIND = 0.3;
/** Long split: how long splitters stay split. */
export const LONG_SPLIT_SECONDS = 12;
/** Strong pair: how many times as hard the parts of a splitter hit while it is split. */
export const STRONG_PAIR = 1.1;
/** Triplets: into how many balls a splitter splits. */
export const TRIPLETS = 3;
/** Early split: every so many hits of a splitter, that one splits by itself. */
export const EARLY_SPLIT_EVERY = 30;

/** What the treats cost in stars. */
export const STAR_COST = { breaker: 1, income: 3, rush: 3, vault: 3, longer: 1, fourth: 3, newGoals: 1 } as const;
/**
 * A vault, from this many cleared rooms on. It is built so many rooms ahead and takes the best balls about so many
 * seconds, or as long as so many rooms when those are slow. Cleared within `fast` times that, it gives the tokens of
 * so many hours and so many stars back, and only half of the tokens later. More tokens alone hardly help: prices grow too fast.
 */
export const VAULT = { from: 150, ahead: 2, seconds: 60, rooms: 2, fast: 2, hours: 8, back: 1 };
/** In a golden rush all walls of this many rooms are golden. Around room 1,800 that is worth about as much as the income treat. */
export const RUSH_ROOMS = 50;
/** What it costs in stars to give up a boost of this run and choose another. */
export const STAR_SWAP_BOOST = 2;
/** The first boost of a run that is bought costs this many stars, and every next one this many times as much. A new run starts over. */
export const STAR_EXTRA_BOOST = { cost: 5, growth: 2 };
/** The income treat gives the tokens of this many hours. */
export const STAR_HOURS = 3;
/** A steel breaker for a star lasts for this many stretches of steel. */
export const STAR_BREAKER_STRETCHES = 2;

/** A surprise comes after this much play since the last one: somewhere between these two, so an hour on average. */
export const SURPRISE_EVERY_SECONDS = [30 * 60, 90 * 60] as const;
/** The very first one comes sooner, so that new players know about them. */
export const SURPRISE_FIRST_SECONDS = 20 * 60;
/** Time away counts for this part, so after 8 hours there is one more often than not. Never more than one waits. */
export const SURPRISE_AWAY = 1 / 8;
/** Usually it holds the tokens of this many minutes. */
export const SURPRISE_MINUTES = 10;
/** How often it holds a star instead. Clearing steel stays the main way to get those. */
export const SURPRISE_STAR_CHANCE = 0.05;

/**
 * Heavy balls bring gifts for the rooms they clear while the player is away: one for this many rooms when all balls
 * are heavy. With a mix it is the square of their part, because half and half would otherwise beat both. Collectors
 * bring more tokens instead, and over a week neither is clearly better.
 */
export const NIGHT_GIFT_ROOMS = 16;
/** But at most one in this time, because the first rooms of a new run go by in no time. */
export const NIGHT_GIFT_SECONDS = 4 * 3600;
/** More than this many never wait. */
export const MAX_GIFTS = 12;

/** Golden walls: from this many cleared rooms on, one in every so many rooms has one, which pays this many times as much. */
export const GOLDEN = { from: 150, every: 10, pay: 10 };

/** Goals appear once this many rooms are cleared: after a minute or so. */
export const GOALS_ROOM = 2;
/** Every goal done for the first time gives this much more tokens, for good. */
export const GOAL_BONUS = 0.01;
/** And every so many of them also give a star. */
export const GOAL_STAR_EVERY = 10;
/** The goals that come after those give the tokens of this many minutes. */
export const GOAL_REPEAT_MINUTES = 3;
/** The goals of a new run give the tokens of this many minutes, and the last one a star too. */
export const RUN_GOAL_MINUTES = 5;
/**
 * That last one asks for this many times the furthest room from before the run. A new run is possible
 * before that, so starting many quick ones gives no stars.
 */
export const RUN_RECORD = 1.1;
/** A goal about several kinds of balls wants at least this part of an even share of each. */
export const FAIR_SHARE = 0.5;

/** Talents open once this many rooms are cleared: a little after the first heavy balls, so that not all comes at once. */
export const TALENTS_ROOM = 35;
/** In the first run, until this many rooms are cleared, two announcements are at least so many rooms apart. */
export const NEWS_CALM_UNTIL = 100;
export const NEWS_ROOMS = 10;

/** After the goals of a run, every so many rooms past the old record give one more boost for that run. */
export const PERK_ROOMS = 100;
/** The most boosts in one run. Without an end, one endless run would be better than starting new ones. */
export const MAX_PERKS = 12;
/** Boosts for one run. Choosing one again adds less every time: see PERK_EFFECT. One kind of ball hits this many times as hard, or finds as much more. */
export const PERK_KIND = 1.5;
/** All balls hit this many times as hard. */
export const PERK_FORCE = 1.25;
/** Upgrades and ball levels cost this part of the price. */
export const PERK_DISCOUNT = 0.85;
/** And Triple speed this part. */
export const PERK_TRIPLE = 0.5;
/** Every time away counts for up to this long. */
export const PERK_AWAY_SECONDS = 12 * 3600;
/** And this much longer when it is chosen again. */
export const PERK_AWAY_MORE = 4 * 3600;
/** All balls hit steel this many times as hard. */
export const PERK_STEEL = 2;
/** Milestones, gifts and all tokens earned pay this many times as much. */
export const MILESTONE_PERK = 5;
export const PERK_GIFT = 2;
export const PERK_PAY = 1.08;
/** And gifts come this many times as often: how much they hold alone hardly matters. */
export const PERK_GIFT_OFTEN = 2;
