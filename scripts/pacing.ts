/**
 * Prints how fast a simple player progresses. Run with: npm run pacing
 * It takes a few minutes. For one part only: npm run pacing -- pace (or mixes, talents, runs)
 */
import type { TreatId } from '../src/game/stars.ts';
import { format, formatDuration } from '../src/game/numbers.ts';
import { type Ball, incomePerSecond, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { nextBonus } from '../src/game/runs.ts';
import { furthestRoom, type GameState, roomOf } from '../src/game/state.ts';
import type { TalentId } from '../src/game/talents.ts';
import { isSteel } from '../src/game/zones.ts';
import { describe, mixOf, type Options, play, switchForSteel } from './player.ts';

const H = 3600;
const marks = [60, 300, 900, 1800, H, 2 * H, 4 * H, 8 * H, 24 * H, 72 * H, 168 * H];

function report(title: string, seconds: number, o: Options): void {
  const started = performance.now();
  const run = play(seconds, marks.filter((m) => m <= seconds), o);
  console.log(`\n${title}  (${Math.round(performance.now() - started)} ms to simulate)`);
  console.log(`  buys at: ${run.purchases.slice(0, 12).map((p) => `${p.t}s ${p.id}`).join(', ')}`);
  let gap = 0;
  let last = 0;
  for (const p of run.purchases) if (p.t <= 4 * H) { gap = Math.max(gap, p.t - last); last = p.t; }
  console.log(`  longest wait between buys in the first 4 h: ${gap.toFixed(0)} s`);
  for (const { t, state } of run.marks) {
    const secs = secondsPerRoom(state);
    console.log(`  ${formatDuration(t).padStart(6)}  ${describe(state)}  ${secs.toFixed(0).padStart(4)} s/room  ${format(incomePerSecond(state), state.unit).padStart(8)} tokens/s`);
  }
}

/** The longest time without any tokens in the next two rooms or so, on screen. */
function longestSilence(start: GameState): number {
  const state = structuredClone(start);
  const balls: Ball[] = [];
  syncBalls(balls, state);
  let seed = 7;
  scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  let [longest, since, had] = [0, 0, state.tokens];
  for (let t = 0; t < 2 * secondsPerRoom(start); t += 0.05) {
    step(state, balls, 0.05);
    since = state.tokens > had ? 0 : since + 0.05;
    had = state.tokens;
    longest = Math.max(longest, since);
  }
  return longest;
}

const only = process.argv[2];
const part = (name: string): boolean => !only || only === name;

if (part('pace')) {
  report('Buys the cheapest, always there', 24 * H, { style: 'cheapest', mix: switchForSteel });
  report('Buys the best deal, always there, with boosts', 72 * H, { style: 'value', boosts: true });
  report('Buys the best deal, there 5 minutes every 4 hours', 168 * H, { style: 'value', autoAway: true, present: (t) => t % (4 * H) < 300 });
}

if (part('mixes')) {
  const mixes: [string, (state: GameState) => void, boolean?][] = [
    ['all normal', mixOf(0, 0)], ['all normal, buys steel breakers', mixOf(0, 0), true], ['normal, switches for steel', switchForSteel], ['all heavy', mixOf(1, 0)], ['all collector', mixOf(0, 1)],
    ['half normal, half collector', mixOf(0, 0.5)], ['half heavy, half collector', mixOf(0.5, 0.5)], ['70% heavy, 30% collector', mixOf(0.7, 0.3)],
    ['all splitter', mixOf(0, 0, 1)], ['half splitter, half collector', mixOf(0, 0.5, 0.5)], ['a third of each special ball', mixOf(0.34, 0.33, 0.33)],
  ];
  console.log('\nRoom reached with each mix         2 boosts per 15 min: 1 h, 2 h, 6 h   never: 1 h, 2 h, 6 h   5 min every 4 h: 1 and 3 days');
  for (const [name, mix, breaker] of mixes) {
    const rooms = (at: number[], o: Partial<Options>) =>
      play(at.at(-1)!, at, { style: 'cheapest', mix, breaker: breaker ?? false, ...o }).marks
        .map((m) => String(roomOf(m.state) + 1).padStart(6)).join('');
    console.log(`  ${name.padEnd(32)} ${rooms([H, 2 * H, 6 * H], { boosts: 900 })}                  ${rooms([H, 2 * H, 6 * H], {})}       ${
      rooms([24 * H, 72 * H], { present: (t) => t % (4 * H) < 300 })}`);
  }
}

if (part('talents')) {
  console.log('\nLongest time without tokens, in seconds   after 5 min, 1 h, 2 h, 6 h');
  for (const [name, mix] of [['normal, switches for steel', switchForSteel], ['all heavy', mixOf(1, 0)], ['all collector', mixOf(0, 1)]] as const) {
    const at = [300, H, 2 * H, 6 * H];
    console.log(`  ${name.padEnd(39)} ${play(6 * H, at, { style: 'cheapest', mix }).marks.map((m) => longestSilence(m.state).toFixed(1).padStart(6)).join('')}`);
  }

  const n: TalentId[] = ['powerHit', 'breakthrough'];
  const h: TalentId[] = ['firstStrike', 'steelDrill'];
  const c: TalentId[] = ['jackpot', 'findersFee'];
  const s: TalentId[] = ['longSplit', 'strongPair'];
  const splitters = (state: GameState): void => (isSteel(roomOf(state)) ? mixOf(0.5, 0.5) : mixOf(0, 0, 1))(state);
  const builds: [string, (state: GameState) => void, TalentId[]][] = [
    ['Normal, no talents', switchForSteel, []],
    ['Normal, Long boost', switchForSteel, [...n, 'longBoost', ...h]], ['Normal, Good company', switchForSteel, [...n, 'company', ...h]],
    ['Half and half, no talents', mixOf(0.5, 0.5), []],
    ['Half and half, Shockwave', mixOf(0.5, 0.5), [...h, 'shockwave', ...c]], ['Half and half, Giant', mixOf(0.5, 0.5), [...h, 'giant', ...c]],
    ['Half and half, Quick hands', mixOf(0.5, 0.5), [...c, 'quickHands', ...h]], ['Half and half, Rare find', mixOf(0.5, 0.5), [...c, 'rareFind', ...h]],
    ['Splitters, no talents', splitters, []],
    ['Splitters, Triplets', splitters, [...s, 'triplets', ...h]], ['Splitters, Early split', splitters, [...s, 'earlySplit', ...h]],
  ];
  console.log('\nRoom after 6 h with talents   2 boosts per 15 min   never   closed all the time');
  for (const [name, mix, talents] of builds) {
    const room = (o: Partial<Options>) => String(roomOf(play(6 * H, [], { style: 'cheapest', mix, talents, ...o }).state) + 1);
    console.log(`  ${name.padEnd(28)} ${room({ boosts: 900 }).padStart(18)} ${room({}).padStart(7)} ${room({ open: false }).padStart(21)}`);
  }
  console.log('\nRoom after 6 h with stars     no stars   for breakers   for hours of tokens   surprises, no stars   surprises, for hours');
  for (const [name, mix] of [['all normal', mixOf(0, 0)], ['normal, switches for steel', switchForSteel]] as const) {
    const room = (stars?: TreatId, surprises = false) => String(roomOf(play(6 * H, [], { style: 'cheapest', mix, surprises, ...(stars && { stars }) }).state) + 1);
    console.log(`  ${name.padEnd(28)} ${room().padStart(6)} ${room('breaker').padStart(14)} ${room('income').padStart(21)} ${room(undefined, true).padStart(21)} ${room('income', true).padStart(22)}`);
  }
}

if (part('talents')) {
  console.log('\nRoom with and without goals   always there: 1 h, 3 h, 6 h   5 min every 4 h: 1 and 3 days');
  for (const goals of [false, true]) {
    const rooms = (at: number[], o: Partial<Options>) => play(at.at(-1)!, at, { style: 'cheapest', mix: switchForSteel, goals, ...o }).marks
      .map((m) => String(roomOf(m.state) + 1).padStart(6)).join('');
    console.log(`  ${(goals ? 'collects goals' : 'ignores them').padEnd(28)} ${rooms([H, 3 * H, 6 * H], {})}          ${rooms([24 * H, 72 * H], { present: (t) => t % (4 * H) < 300 })}`);
  }
}

if (part('runs')) {
  console.log('\nMean room before each visit, days 3 to 5, for each use of stars   10 min every 24 h   every 12 h');
  for (const stars of [undefined, 'breaker', 'income', 'longer', 'fourth', 'newGoals'] as (TreatId | undefined)[]) {
    const mean = (hours: number) => {
      const at = Array.from({ length: 5 * (24 / hours) }, (_, i) => (i + 1) * hours * H - 1);
      const later = play(5 * 24 * H, at, {
        style: 'cheapest', mix: mixOf(0.5, 0.5), goals: true, surprises: true, cap: true, present: (t) => t % (hours * H) < 600, ...(stars && { stars }),
      }).marks.slice(at.length / 2);
      return String(Math.round(later.reduce((sum, m) => sum + roomOf(m.state) + 1, 0) / later.length));
    };
    console.log(`  ${(stars ?? 'none').padEnd(62)} ${mean(24).padStart(12)} ${mean(12).padStart(12)}`);
  }

  // Each line: a new run whenever the bonus would be this many times the one you have.
  console.log('\nFurthest room with new runs            always there: 6 h, 12 h, 24 h   (runs)   5 min every 4 h: 1, 3, 7 days   (runs)');
  const plans: [string, (state: GameState) => boolean][] = [
    ['never', () => false], ['once, at room 300', (s) => s.runs === 0], ['at every chance', () => true],
    ['when the bonus is 1.5 times', (s) => nextBonus(s) >= 1.5 * s.bonus], ['when the bonus is 2 times', (s) => nextBonus(s) >= 2 * s.bonus],
  ];
  for (const [name, newRun] of plans) {
    const far = (at: number[], o: Partial<Options>) => {
      const run = play(at.at(-1)!, at, { style: 'cheapest', newRun, ...o });
      return `${run.marks.map((m) => String(furthestRoom(m.state) + 1).padStart(6)).join('')} ${`(${run.newRuns.length})`.padStart(6)}`;
    };
    console.log(`  ${name.padEnd(34)} ${far([6 * H, 12 * H, 24 * H], {})}         ${
      far([24 * H, 72 * H, 168 * H], { autoAway: true, present: (t) => t % (4 * H) < 300 })}`);
  }
}
