/** The window for starting a new run. */
import { MAX_PERKS } from '../game/balance.ts';
import { isDone, recordRoom } from '../game/goals.ts';
import { formatCount } from '../game/numbers.ts';
import { perksWaiting } from '../game/perks.ts';
import { canStartNewRun, isRealStep, nextBonus, nextPower, roomForMoreThan, startNewRun } from '../game/runs.ts';
import { hasBreaker } from '../game/shop.ts';
import { furthestRoom } from '../game/state.ts';
import { $, secondTap, setText } from './dom.ts';
import { drawHud, refresh } from './hud.ts';
import { game, replaceGame } from './session.ts';

let sure = false; // tapped once already
const second = secondTap();

function draw(): void {
  const { state } = game;
  const can = canStartNewRun(state);
  const bonus = nextBonus(state);
  const record = formatCount(furthestRoom(state) + 1);
  setText($('run-bonus'), `×${bonus} tokens`);
  setText($('run-what'), !can ? `This is your bonus on all tokens you earn${state.carried > 1 ? `, and your balls hit ×${state.carried} as hard` : ''}. Clear room ${formatCount(roomForMoreThan(state.bonus))} to get more with a new run.`
    : state.runs === 0 ? `Race back to room ${record}, and go further than ever: you earn ${bonus} times the tokens and hit ${nextPower(state)} times as hard, for good.`
    : `Get back to room ${record} faster, and go further. Tokens go from ×${state.bonus} to ×${bonus}, and power from ×${state.carried} to ×${nextPower(state)}, for good.`);
  setText($('run-most'), String(MAX_PERKS));
  $('run-terms').hidden = !can;
  setText($('run-record'), formatCount(recordRoom(furthestRoom(state))));
  // Goals that are done are collected by themselves, but a boost has to be chosen.
  const notChosen = perksWaiting(state) + state.goals.open.filter((g) => g.run && isDone(g)).length;
  $('run-boosts').hidden = state.perks.length + notChosen === 0;
  setText($('run-boosts'), `, boosts of this run${notChosen > 0 ? ` (${notChosen} not chosen yet)` : ''}`);
  $('run-breaker').hidden = !hasBreaker(state);
  $('run-hint').hidden = !can || (state.runs === 0 ? state.thinWalls : isRealStep(state));
  setText($('run-hint'), state.runs === 0 ? 'Without it, rooms take longer and longer from here on.' : 'This is only a small step up. Play further first to get much more.');
  $('run-start').hidden = !can;
  setText($('run-start'), sure ? 'Tap again. This can’t be undone' : 'Start a new run');
  setText($('run-close'), can ? 'Not now' : 'Back to the game');
}

export function setUpRun(): void {
  const dialog = $<HTMLDialogElement>('run');
  const open = () => {
    $<HTMLDialogElement>('menu').close();
    sure = false;
    if (isRealStep(game.state)) game.state.newRunSeen = true;
    draw();
    drawHud();
    dialog.showModal();
    // The balls play on behind the window, so the bonus can still grow.
    const timer = window.setInterval(draw, 250);
    dialog.addEventListener('close', () => window.clearInterval(timer), { once: true });
  };
  $('run-open').addEventListener('click', open);
  $('new-run').addEventListener('click', open);
  $('run-close').addEventListener('click', () => dialog.close());
  $('run-start').addEventListener('click', () => {
    if (!sure) {
      sure = true;
      second.ask();
      draw();
      return;
    }
    if (second.tooSoon()) return;
    if (startNewRun(game.state)) {
      replaceGame(game.state);
      refresh();
    }
    dialog.close();
  });
}
