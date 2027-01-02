import { ballCountAt, ballLevelHealth, expectedBallLevel, MAX_BALL_LEVEL, levelsForJumps, MAX_RECENT_BOOSTS, NEW_RUN_ROOM, payoutJumpHealth, runBonus, runPower, thickness, LONG_SPLIT_SECONDS, STAR_BREAKER_STRETCHES, SURPRISE_FIRST_SECONDS, TEAM, TEAM_HELPERS, upgradeDef, type ToolId, type UpgradeId, UPGRADES, wallHealth, WORKSHOP } from './balance.ts';
import { type GoalState, goalsFrom, newGoals } from './goals.ts';
import { pacesFrom } from './guide.ts';
import { type KindId, KIND_IDS } from './kinds.ts';
import { type Looks, looksFrom, newLooks } from './looks.ts';
import { newsFrom } from './news.ts';
import { clamp } from './numbers.ts';
import { type PerkId, setPerks } from './perks.ts';
import { type Surprise, surpriseFrom } from './surprises.ts';
import { allowedTalents, setTalents, type TalentId } from './talents.ts';
import { keepInRange } from './tokens.ts';
import { oldKeystones, setWorkshop } from './workshop.ts';
import { steelCleared, steelEndAfter } from './zones.ts';
import { healthOf, type Vault, vaultFrom } from './vault.ts';

/** 0 top, 1 right, 2 bottom, 3 left. */
export type Side = 0 | 1 | 2 | 3;
export const SIDES: readonly Side[] = [0, 1, 2, 3];

export interface Wall {
  layer: number;
  hp: number;
}

/** Which part of the balls is of each special kind, 0 to 1. */
export interface Mix {
  heavy: number;
  collector: number;
  splitter: number;
}
export type MixId = 'playing' | 'away';

export interface GameState {
  version: 1;
  tokens: number;
  /** Tokens are counted in 10 to the power of this: see numbers.ts. */
  unit: number;
  wallsBroken: number;
  levels: Record<UpgradeId, number>;
  /** Are the walls and levels from after Payout got its jumps? Older saves are brought in line once. */
  payoutJumps: boolean;
  /** The level of each kind of ball. A new run starts them over. */
  ballLevels: Record<KindId, number>;
  /** Has the player opened the balls since their levels unlocked? */
  ballLevelsSeen: boolean;
  /** How many of the balls are of each special kind; the rest are normal. */
  heavy: number;
  collector: number;
  splitter: number;
  /** Seconds that the splitters stay split. */
  split: number;
  /** The two saved mixes. `away` is null until the player changes it: then it suggests one. */
  mixes: { playing: Mix; away: Mix | null };
  mix: MixId;
  /** Has the player opened the choice of balls since each kind unlocked? */
  heavySeen: boolean;
  collectorSeen: boolean;
  splitterSeen: boolean;
  /** Has the player read about steel walls since they were announced? */
  steelSeen: boolean;
  /** Has a golden wall been explained? */
  goldenSeen: boolean;
  /**
   * A steel breaker: every ball hurts steel fully in layers before this one. It is always the end
   * of a stretch, so it is used up by itself when the room gets there. 0 without one.
   */
  breaker: number;
  /** Before this layer all walls are golden: a golden rush, bought with stars. 0 without one. */
  rush: number;
  /** The tough room that was opened with stars and is not cleared yet. */
  vault: Vault | null;
  /** Has the player opened the steel breaker since it unlocked? */
  breakerSeen: boolean;
  /** Stars used so far. Those earned with steel follow from the furthest room: see stars.ts. */
  starsSpent: number;
  /** Stars found in surprises and from goals. */
  starsFound: number;
  /** Does the next long time away count for longer? Bought with stars. */
  longAway: boolean;
  /** The surprise that waits in the room, and after how many seconds of play the next one comes. */
  surprise: Surprise | null;
  /** Has one been opened? */
  surpriseMet: boolean;
  surpriseIn: number;
  /** What is in the gifts that come after that one, and the part of the next that heavy balls have already found. */
  gifts: Surprise[];
  giftPart: number;
  /** Trails and room colours bought with stars. */
  looks: Looks;
  /** Has the player opened the stars since the first one? */
  starsSeen: boolean;
  /** Has the player read about the upgrades that take the place of Speed and Extra ball? */
  boostHitsSeen: boolean;
  nightPaySeen: boolean;
  /** All tokens earned are multiplied by this. 1 until the first new run. */
  bonus: number;
  /** All balls hit this many times as hard: the power carried over from earlier runs. */
  carried: number;
  /** Did this run get past room 300 before walls got thicker there? Then they do not hold it up. */
  thinWalls: boolean;
  /** New runs so far, and the furthest room before the latest one, numbered from 0. */
  runs: number;
  furthest: number;
  /** Has the player opened New run since it unlocked? */
  newRunSeen: boolean;
  /** Why the guide said in this run that it is time for a new one, if it did. And the seconds per room it goes by, see guide.ts. */
  guided: 'slower' | 'bonus' | null;
  paces: number[];
  /** After a new run, bought balls follow the playing mix up to this many balls. */
  refill: number;
  /** All keystones earned so far, and what the workshop holds. What is spent follows from that. */
  keystones: number;
  workshop: Record<ToolId, number>;
  /** Has the player opened the workshop since it unlocked? */
  workshopSeen: boolean;
  /** Does the next new run give all spent keystones back? */
  takeBack: boolean;
  /** May the Buyer and the Night buyer from the workshop buy? */
  buying: boolean;
  /** How many rooms this run skipped with a shortcut. */
  startedAt: number;
  /** The talents of the mix in use. */
  talents: TalentId[];
  /** Those of the other mix. null: the same ones, until the player changes them for the away mix. */
  otherTalents: TalentId[] | null;
  /** Has the player opened the talents since they unlocked? */
  talentsSeen: boolean;
  goals: GoalState;
  /** The boosts chosen in this run. */
  perks: PerkId[];
  /** How many of them were bought with stars, on top of the others. */
  extraPerks: number;
  /** Did the away mix take over once? Only then can it be changed. And has the player opened it since? */
  awayMet: boolean;
  awaySeen: boolean;
  /** Does the player know that holding a button buys more? */
  holdTold: boolean;
  /** The announcement that came last, and in which room. */
  news: { id: string; room: number } | null;
  walls: [Wall, Wall, Wall, Wall];
  boostSeconds: number;
  /** Boosts bought lately, fading out with time. They make the next one cost more. */
  recentBoosts: number;
  /** Clock time (ms) up to which progress has been counted. */
  countedTo: number;
}

export function newGame(now: number): GameState {
  const wall = (): Wall => ({ layer: 0, hp: wallHealth(0) });
  return {
    version: 1,
    tokens: 0,
    unit: 0,
    wallsBroken: 0,
    levels: { power: 0, speed: 0, balls: 0, bounty: 0, boostHits: 0, nightPay: 0 },
    payoutJumps: true,
    ballLevels: { normal: 0, heavy: 0, collector: 0, splitter: 0 },
    ballLevelsSeen: false,
    heavy: 0,
    collector: 0,
    splitter: 0,
    split: 0,
    mixes: { playing: { heavy: 0, collector: 0, splitter: 0 }, away: null },
    mix: 'playing',
    heavySeen: false,
    collectorSeen: false,
    splitterSeen: false,
    steelSeen: false,
    goldenSeen: false,
    breaker: 0,
    rush: 0,
    vault: null,
    breakerSeen: false,
    starsSpent: 0,
    starsFound: 0,
    longAway: false,
    surprise: null,
    surpriseMet: false,
    surpriseIn: SURPRISE_FIRST_SECONDS,
    gifts: [],
    giftPart: 0,
    looks: newLooks(),
    starsSeen: false,
    boostHitsSeen: false,
    nightPaySeen: false,
    bonus: 1,
    carried: 1,
    thinWalls: false,
    runs: 0,
    furthest: 0,
    newRunSeen: false,
    guided: null,
    paces: [],
    refill: 0,
    keystones: 0,
    workshop: Object.fromEntries(Object.keys(WORKSHOP).map((id) => [id, 0])) as Record<ToolId, number>,
    workshopSeen: false,
    takeBack: false,
    buying: true,
    startedAt: 0,
    talents: [],
    otherTalents: null,
    talentsSeen: false,
    goals: newGoals(),
    perks: [],
    extraPerks: 0,
    awayMet: false,
    awaySeen: false,
    holdTold: false,
    news: null,
    walls: [wall(), wall(), wall(), wall()],
    boostSeconds: 0,
    recentBoosts: 0,
    countedTo: now,
  };
}

/** The room you are in: the lowest layer still standing on any side. */
export function roomOf(state: GameState): number {
  return Math.min(...state.walls.map((w) => w.layer));
}

/** The furthest room ever, also from before a new run. What it unlocked stays unlocked. */
export function furthestRoom(state: GameState): number {
  return Math.max(state.furthest, roomOf(state));
}

/** A wall that is already a room ahead takes no damage until the others catch up. */
export function isWaiting(state: GameState, side: Side): boolean {
  return state.walls[side].layer > roomOf(state);
}

export const MAX_LAYER = 1e9;

const num = (x: unknown, fallback: number): number =>
  typeof x === 'number' && Number.isFinite(x) ? x : fallback;
const int = (x: unknown, max: number): number =>
  Math.min(max, Math.max(0, Math.floor(num(x, 0))));

function mixFrom(raw: unknown): Mix | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  const heavy = Math.min(1, Math.max(0, num(m.heavy, 0)));
  const collector = Math.min(1 - heavy, Math.max(0, num(m.collector, 0)));
  return { heavy, collector, splitter: Math.min(1 - heavy - collector, Math.max(0, num(m.splitter, 0))) };
}

/** Turn whatever was in storage into a valid state, or null if it is not a save. */
export function restore(raw: unknown, now: number, boostMax: number): GameState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || !Array.isArray(r.walls) || r.walls.length !== 4) return null;
  const s = newGame(now);
  s.tokens = clamp(num(r.tokens, 0));
  s.unit = int(r.unit, MAX_LAYER);
  s.wallsBroken = clamp(Math.floor(num(r.wallsBroken, 0)));
  const levels = (r.levels ?? {}) as Record<string, unknown>;
  for (const u of UPGRADES) s.levels[u.id] = int(levels[u.id], u.maxLevel);
  // Older saves have no special kinds: all of their balls are normal.
  s.heavy = int(r.heavy, ballCountAt(s.levels.balls));
  s.collector = int(r.collector, ballCountAt(s.levels.balls) - s.heavy);
  s.splitter = int(r.splitter, ballCountAt(s.levels.balls) - s.heavy - s.collector);
  s.split = Math.min(LONG_SPLIT_SECONDS + TEAM.echo * (TEAM_HELPERS + 1), Math.max(0, num(r.split, 0)));
  // A save from before there were two mixes: its balls become the playing mix.
  const mixes = (r.mixes ?? {}) as Record<string, unknown>;
  const balls = ballCountAt(s.levels.balls);
  s.mixes.playing = mixFrom(mixes.playing) ?? { heavy: s.heavy / balls, collector: s.collector / balls, splitter: s.splitter / balls };
  s.mixes.away = mixFrom(mixes.away);
  s.mix = r.mix === 'away' ? 'away' : 'playing';
  s.heavySeen = r.heavySeen === true;
  s.collectorSeen = r.collectorSeen === true;
  s.splitterSeen = r.splitterSeen === true;
  s.steelSeen = r.steelSeen === true;
  s.goldenSeen = r.goldenSeen === true;
  s.breakerSeen = r.breakerSeen === true;
  // Saves from before New run have no bonus.
  s.furthest = int(r.furthest, MAX_LAYER);
  s.runs = int(r.runs, MAX_LAYER);
  s.bonus = Math.min(runBonus(MAX_LAYER), Math.max(1, num(r.bonus, 1)));
  s.newRunSeen = r.newRunSeen === true;
  s.keystones = r.keystones === undefined ? oldKeystones(s.runs, s.furthest) : int(r.keystones, Number.MAX_SAFE_INTEGER);
  setWorkshop(s, r.workshop);
  s.workshopSeen = r.workshopSeen === true;
  s.takeBack = r.takeBack === true;
  s.buying = r.buying !== false;
  s.startedAt = int(r.startedAt, s.furthest);
  s.paces = pacesFrom(r.paces);
  s.refill = int(r.refill, ballCountAt(upgradeDef('balls').maxLevel));
  s.vault = vaultFrom(r.vault); // the walls in it are tougher
  const old = r.payoutJumps !== true;
  for (const side of SIDES) {
    const w = (r.walls[side] ?? {}) as Record<string, unknown>;
    const layer = int(w.layer, MAX_LAYER);
    const full = healthOf(s, layer);
    // Walls became tougher when the levels came, and again with the jumps of Payout: the same part of it stays.
    const hp = num(w.hp, full) * (r.ballLevels === undefined ? ballLevelHealth(layer, false) : 1) * (old ? payoutJumpHealth(layer) : 1) * (r.carried === undefined ? thickness(layer) : 1);
    s.walls[side] = { layer, hp: hp > 0 ? Math.min(hp, full) : full };
  }
  if (s.vault && s.vault.layer < roomOf(s)) s.vault = null;
  // Saves from before power carried over get what goes with their earlier runs.
  s.carried = r.carried === undefined ? (s.runs > 0 ? runPower(s.furthest) : 1) : Math.min(runPower(MAX_LAYER), Math.max(1, num(r.carried, 1)));
  s.thinWalls = r.carried === undefined ? roomOf(s) >= NEW_RUN_ROOM : r.thinWalls === true;
  // Who already opened New run before there was a guide does not need to hear it again.
  s.guided = r.guided === undefined ? (s.thinWalls && s.newRunSeen ? 'bonus' : null) : r.guided === 'slower' || r.guided === 'bonus' ? r.guided : null;
  if (old) {
    // No wall takes longer than it did, and the tokens in hand still buy as much Power.
    const { bounty, power } = levelsForJumps(roomOf(s));
    s.levels.bounty = Math.max(s.levels.bounty, bounty);
    s.levels.power = Math.min(upgradeDef('power').maxLevel, s.levels.power + power);
    s.tokens = clamp(s.tokens * payoutJumpHealth(roomOf(s)));
  }
  // A save from before ball levels gets those that match how far it is, so that no wall is harder than it was.
  const ballLevels = (r.ballLevels ?? {}) as Record<string, unknown>;
  for (const id of KIND_IDS) s.ballLevels[id] = r.ballLevels === undefined ? expectedBallLevel(roomOf(s)) : int(ballLevels[id], MAX_BALL_LEVEL);
  s.ballLevelsSeen = r.ballLevelsSeen === true;
  s.talentsSeen = r.talentsSeen === true;
  setTalents(s, r.talents); // needs the furthest room and the walls
  s.otherTalents = Array.isArray(r.otherTalents) ? allowedTalents(s, r.otherTalents) : null;
  s.breaker = Math.min(int(r.breaker, MAX_LAYER + 1000), steelEndAfter(roomOf(s), STAR_BREAKER_STRETCHES));
  s.rush = int(r.rush, 2 * MAX_LAYER);
  s.starsFound = int(r.starsFound, MAX_LAYER);
  s.surpriseMet = r.surpriseMet !== false; // an older save may have had one
  Object.assign(s, surpriseFrom(r.surprise, r.surpriseIn, r.gifts, r.giftPart));
  s.longAway = r.longAway === true;
  s.goals = goalsFrom(r.goals);
  s.extraPerks = s.runs > 0 ? int(r.extraPerks, 100) : 0;
  setPerks(s, r.perks); // needs the goals and the runs
  // The fourth goal cost 5 stars before there were boosts for a run. It costs 3 now, so 2 come back.
  const back = r.perks === undefined && s.goals.fourth ? 2 : 0;
  s.starsSpent = Math.max(0, int(r.starsSpent, steelCleared(furthestRoom(s)) + s.starsFound) - back);
  // Who had both mixes from the start keeps them.
  s.awayMet = r.awayMet === undefined ? s.heavySeen : r.awayMet === true;
  s.awaySeen = r.awaySeen === undefined ? s.heavySeen : r.awaySeen === true;
  s.holdTold = r.holdTold === true;
  s.news = newsFrom(r.news);
  s.looks = looksFrom(r.looks);
  s.starsSeen = r.starsSeen === true;
  s.boostHitsSeen = r.boostHitsSeen === true;
  s.nightPaySeen = r.nightPaySeen === true;
  s.boostSeconds = Math.min(boostMax, Math.max(0, num(r.boostSeconds, 0)));
  s.recentBoosts = Math.min(MAX_RECENT_BOOSTS, Math.max(0, num(r.recentBoosts, 0)));
  s.countedTo = num(r.countedTo, now);
  keepInRange(s);
  return s;
}
