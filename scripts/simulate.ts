/**
 * Compares ways to play in a simulation, to tune the balance. Each line takes seconds to a minute.
 *
 *   npm run simulate -- game <plan> <mix> <who> <hours>   how far a player gets, with new runs, goals, gifts and boosts
 *   npm run simulate -- boosts <who> <set> <set> ...      the same run with other boosts, for example: none pay gifts gifts+gifts
 *   npm run simulate -- visits <every> <hours>            in which visit each boost of the second run comes
 *   npm run simulate -- workshop <tools> <who> <hours>    how far a player gets with these tools, and how many keystones
 *   npm run simulate -- goals <seconds>                   keeps finished goals this long before collecting them
 *   npm run simulate -- collectors                        what collectors earn by room, next to normal balls
 *
 * plan  never, once, chance (a new run whenever possible), or a number: once the bonus grows this many times (1.5, 2, 3)
 * tools none, or names from the workshop such as strong,deep: the cheapest of them first
 * mix   normal, collectors (40%), half (heavy and collectors)
 * who   always, twice or four (times a day, 5 minutes each). Before the first new run they are always there.
 *
 * To compare with an older version, put that in another folder (git worktree add ../before main, then npm ci there)
 * and start this file with GAME=../before. It works as long as that version has the same functions.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PerkId } from '../src/game/perks.ts';
import type { GameState } from '../src/game/state.ts';
import type { ToolId } from '../src/game/balance.ts';
import type { Options } from './player.ts';

const root = process.env.GAME ? resolve(process.env.GAME) : resolve(import.meta.dirname, '..');
const load = (file: string) => import(pathToFileURL(resolve(root, file)).href);
const { mixOf, play, switchForSteel }: typeof import('./player.ts') = await load('scripts/player.ts');
const { ballCountAt, expectedBallLevel, expectedLevels, wallHealth }: typeof import('../src/game/balance.ts') = await load('src/game/balance.ts');
const { collectGoal, fillGoals, isDone }: typeof import('../src/game/goals.ts') = await load('src/game/goals.ts');
const { KIND_IDS }: typeof import('../src/game/kinds.ts') = await load('src/game/kinds.ts');
const { nextBonus }: typeof import('../src/game/runs.ts') = await load('src/game/runs.ts');
const { incomePerSecond, secondsPerRoom }: typeof import('../src/game/sim.ts') = await load('src/game/sim.ts');
const { furthestRoom, newGame, roomOf }: typeof import('../src/game/state.ts') = await load('src/game/state.ts');
const { keystonesLeft, nextToolCost, TOOLS }: typeof import('../src/game/workshop.ts') = await load('src/game/workshop.ts');
const { openSurprise, playOn, wasAway }: typeof import('../src/game/surprises.ts') = await load('src/game/surprises.ts');

const H = 3600;
const room = (state: GameState): number => roomOf(state) + 1;

function fail(what: string): never {
  console.error(`${what}\nSee the top of scripts/simulate.ts for what it can do.`);
  process.exit(1);
}
function pick<T>(from: Record<string, T>, name: string | undefined): T {
  if (name === undefined || !Object.hasOwn(from, name)) fail(`"${name}" is not one of: ${Object.keys(from).join(', ')}`);
  return from[name]!;
}
function number(text: string | undefined): number {
  const n = Number(text);
  if (!(n > 0)) fail(`"${text}" is not a number above 0`);
  return n;
}
/** Hours between visits, or 0 for a player who never leaves. */
const EVERY: Record<string, number> = { always: 0, twice: 12, four: 6 };

function game(planName = '2', mixName = 'normal', who = 'always', hours = '8'): void {
  const plan: (s: GameState) => boolean = planName === 'never' ? () => false
    : planName === 'once' ? (s) => s.runs === 0
    : planName === 'chance' ? () => true
    : ((times) => (s: GameState) => s.runs === 0 || nextBonus(s) >= times * s.bonus)(number(planName));
  const mix = pick({ normal: switchForSteel, collectors: mixOf(0, 0.4), half: mixOf(0.5, 0.5) }, mixName);
  const [every, end] = [pick(EVERY, who), number(hours) * H];
  let later = false;
  const chosen: string[] = [];
  const run = play(end, [end / 4, end / 2, end], {
    style: 'cheapest', goals: true, surprises: true,
    // The goal to try all normal balls cannot be done with another mix.
    mix: (s) => (s.goals.open.find((g) => g.run)?.id === 'runTry' ? switchForSteel : mix)(s),
    newRun: (s) => plan(s) && (later = true),
    // Takes turns between the first and the second of a pair.
    perks: (offer, s) => {
      const id = offer[s.perks.length % 2]!;
      if (s.runs === 1) chosen.push(`${id} in room ${room(s)}`);
      return id;
    },
    ...(every ? { cap: true, autoAway: true, present: (t: number) => !later || t % (every * H) < 300 } : {}),
  });
  console.log(`new runs: ${planName}, ${mixName}, ${who}`);
  run.marks.forEach(({ t, state }) => console.log(`  after ${t / H} h: furthest room ${furthestRoom(state) + 1}, new runs ${state.runs}, boosts now ${state.perks.length}, stars found ${state.starsFound}`));
  if (chosen.length) console.log(`  boosts in the second run: ${chosen.join(', ')}`);
}

/** Two hours of a second run for who is always there, or 40 hours of visits. Gifts are opened near the end of a visit. */
function boosts(who: string | undefined, sets: string[]): void {
  const every = pick(EVERY, who);
  if (!sets.length) fail('Name at least one set of boosts');
  const hours = every ? 42 : 4;
  for (const set of sets) {
    let later = false;
    let seed = 5;
    let ticks = 0;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const o: Options = {
      style: 'cheapest', goals: true, perks: () => null,
      newRun: (s) => s.runs === 0 && (later = true),
      // Called every half second that the player is there, and a visit is 400 seconds.
      mix: (s) => {
        const second = (ticks++ / 2) % 400;
        if (later && every && second === 0) wasAway(s, (every - 0.11) * H, random);
        playOn(s, 0.5, random);
        if (!later || !every || second === 380) openSurprise(s);
        if (s.runs > 0 && set !== 'none' && !s.perks.length) s.perks.push(...(set.split('+') as PerkId[]));
        switchForSteel(s);
      },
      ...(every ? { cap: true, autoAway: true, present: (t: number) => !later || t % (every * H) < 400 } : {}),
    };
    const run = play(hours * H, [(hours - 1) * H, hours * H], o);
    console.log(`${who}, ${set}: room ${run.marks.map((m) => room(m.state)).join(', an hour later ')}`);
  }
}

function visits(everyText: string | undefined, hours: string | undefined): void {
  const every = number(everyText) * H;
  let later = false;
  let from = 0;
  let now = 0;
  const run = play(number(hours) * H, [], {
    style: 'cheapest', goals: true, surprises: true, cap: true, autoAway: true, mix: switchForSteel,
    present: (t) => {
      now = t;
      if (later && !from) from = t;
      return !later || t % every < 90;
    },
    newRun: (s) => s.runs === 0 && (later = true),
    perks: (offer, s) => {
      console.log(`  visit ${Math.floor((now - from) / every) + 1}: ${offer.join(' or ')} (room ${room(s)})`);
      return offer[0]!;
    },
  });
  console.log(`a visit of 90 seconds every ${everyText} hours: room ${room(run.state)} at the end`);
}

function workshop(toolsName = 'none', who = 'always', hours = '14'): void {
  const names = toolsName === 'none' ? [] : toolsName.split(',').map((id) => pick(Object.fromEntries(TOOLS.map((each) => [each, each])), id));
  const next = (s: GameState): ToolId | null => names.map((id) => ({ id, cost: nextToolCost(s, id) ?? Infinity }))
    .filter(({ cost }) => cost < Infinity).sort((a, b) => a.cost - b.cost)[0]?.id ?? null;
  const [every, end] = [pick(EVERY, who), number(hours) * H];
  let later = false;
  const run = play(end, [end / 4, end / 2, (3 * end) / 4, end], {
    style: 'cheapest', mix: switchForSteel, goals: true, surprises: true, workshop: next,
    perks: (offer, s) => offer[s.perks.length % 2]!,
    newRun: (s) => (s.runs === 0 ? s.guided !== null : nextBonus(s) >= 1.5 * s.bonus) && (later = true),
    ...(every ? { cap: true, autoAway: true, present: (t: number) => !later || t % (every * H) < 300 } : {}),
  });
  const { state } = run;
  console.log(`${toolsName}, ${who}: furthest room ${run.marks.map((m) => furthestRoom(m.state) + 1).join(', ')}, new runs ${state.runs}, keystones ${state.keystones} (${keystonesLeft(state)} left)`);
}

function goals(wait: string | undefined): void {
  const every = number(wait) * 2;
  let ticks = 0;
  const run = play(8 * H, [2 * H, 4 * H, 8 * H], {
    style: 'cheapest',
    mix: (s) => {
      fillGoals(s);
      if (++ticks % every === 0) s.goals.open.forEach((goal, i) => isDone(goal) && collectGoal(s, i));
      switchForSteel(s);
    },
  });
  console.log(`goals kept for up to ${wait} s: room ${run.marks.map((m) => room(m.state)).join(', ')} after 2, 4 and 8 hours`);
}

function collectors(): void {
  const at = (n: number, change: Partial<GameState> = {}): GameState => {
    const state = newGame(0);
    state.levels = expectedLevels(n - 1);
    for (const id of KIND_IDS) state.ballLevels[id] = expectedBallLevel(n - 1);
    for (const wall of state.walls) Object.assign(wall, { layer: n - 1, hp: wallHealth(n - 1) });
    return Object.assign(state, change);
  };
  console.log('income while playing, times that of all normal balls (and how long a room takes)');
  for (const n of [51, 60, 80, 100, 121, 150, 250]) {
    const balls = ballCountAt(at(n).levels.balls);
    const next = (change: Partial<GameState>): string => {
      const [state, plain] = [at(n, change), at(n)];
      return `×${(incomePerSecond(state, false) / incomePerSecond(plain, false)).toFixed(2)} (×${(secondsPerRoom(state) / secondsPerRoom(plain)).toFixed(1)})`;
    };
    console.log(`  room ${n}, ${balls} balls: one collector ${next({ collector: 1 })}, half ${next({ collector: balls >> 1 })}, all ${next({ collector: balls })}, all heavy ${next({ heavy: balls })}`);
  }
}

const [what, ...rest] = process.argv.slice(2);
pick<() => void>({
  game: () => game(...rest),
  boosts: () => boosts(rest[0], rest.slice(1)),
  visits: () => visits(rest[0], rest[1]),
  workshop: () => workshop(...rest),
  goals: () => goals(rest[0]),
  collectors,
}, what)();
