/** Prints how fast a simple player progresses. Run with: npm run pacing */
import { damageAt, wallHealth } from '../src/game/balance.ts';
import { format, formatDuration } from '../src/game/numbers.ts';
import { hitsPerSecond, incomePerSecond } from '../src/game/sim.ts';
import { describe, type Options, play } from './player.ts';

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
    const w = state.walls[0];
    const secs = Math.ceil(wallHealth(w.layer) / damageAt(state.levels.power)) / hitsPerSecond(state, 0);
    console.log(`  ${formatDuration(t).padStart(6)}  ${describe(state)}  ${secs.toFixed(0).padStart(4)} s/wall  ${format(incomePerSecond(state)).padStart(8)} tokens/s`);
  }
}

report('Buys the cheapest, always there', 24 * H, { style: 'cheapest' });
report('Buys the best deal, always there, with boosts', 168 * H, { style: 'value', boosts: true });
report('Buys the best deal, there 5 minutes every 4 hours', 168 * H, { style: 'value', present: (t) => t % (4 * H) < 300 });
