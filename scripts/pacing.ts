/** Prints how fast a simple player progresses. Run with: npm run pacing */
import { format, formatDuration } from '../src/game/numbers.ts';
import { incomePerSecond, secondsPerRoom } from '../src/game/sim.ts';
import { roomOf } from '../src/game/state.ts';
import { describe, mixOf, type Options, play } from './player.ts';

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
    console.log(`  ${formatDuration(t).padStart(6)}  ${describe(state)}  ${secs.toFixed(0).padStart(4)} s/room  ${format(incomePerSecond(state)).padStart(8)} tokens/s`);
  }
}

report('Buys the cheapest, always there', 24 * H, { style: 'cheapest' });
report('Buys the best deal, always there, with boosts', 72 * H, { style: 'value', boosts: true });
report('Buys the best deal, there 5 minutes every 4 hours', 168 * H, { style: 'value', autoAway: true, present: (t) => t % (4 * H) < 300 });

const mixes: [string, number, number][] = [
  ['all normal', 0, 0], ['all heavy', 1, 0], ['all collector', 0, 1],
  ['half normal, half collector', 0, 0.5], ['half heavy, half collector', 0.5, 0.5], ['70% heavy, 30% collector', 0.7, 0.3],
];
console.log('\nRoom reached with each mix         2 boosts per 15 min: 1 h, 2 h, 6 h   never: 1 h, 2 h, 6 h   5 min every 4 h: 1 and 3 days');
for (const [name, heavy, collector] of mixes) {
  const rooms = (at: number[], o: Partial<Options>) =>
    play(at.at(-1)!, at, { style: 'cheapest', mix: mixOf(heavy, collector), ...o }).marks
      .map((m) => String(roomOf(m.state) + 1).padStart(6)).join('');
  console.log(`  ${name.padEnd(32)} ${rooms([H, 2 * H, 6 * H], { boosts: 900 })}                  ${rooms([H, 2 * H, 6 * H], {})}       ${
    rooms([24 * H, 72 * H], { present: (t) => t % (4 * H) < 300 })}`);
}
