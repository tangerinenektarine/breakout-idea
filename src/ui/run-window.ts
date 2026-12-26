/** The window for starting a new run. */
import { MAX_PERKS, NEW_RUN_ROOM } from '../game/balance.ts';
import { isDone, recordRoom } from '../game/goals.ts';
import { formatCount } from '../game/numbers.ts';
import { perksWaiting } from '../game/perks.ts';
import { canStartNewRun, nextBonus, roomForMoreThan, startNewRun } from '../game/runs.ts';
import { hasBreaker } from '../game/shop.ts';
import { furthestRoom } from '../game/state.ts';
import { $, secondTap, setText } from './dom.ts';
import { drawHud, refresh } from './hud.ts';
import { game, replaceGame } from './session.ts';

/** Below this much more, the window suggests to wait. */
const SMALL_STEP = 2;

let sure = false; // tapped once already
const second = secondTap();

function draw(): void {
  const { state } = game;
  const can = canStartNewRun(state);
  const bonus = nextBonus(state);
  const record = formatCount(furthestRoom(state) + 1);
  setText($('run-bonus'), `×${bonus} tokens`);
  setText($('run-what'), !can ? `This is your bonus on all tokens you earn. Clear room ${formatCount(roomForMoreThan(state.bonus))} to make it bigger with a new run.`
    : state.runs === 0 ? `Race back to room ${record}, and go further than ever: you earn ${bonus} times the tokens, for good.`
    : `Get back to room ${record} faster, and go further than ever: you earn ×${bonus} instead of ×${state.bonus}, for good.`);
  setText($('run-most'), String(MAX_PERKS));
  $('run-terms').hidden = !can;
  setText($('run-record'), formatCount(recordRoom(furthestRoom(state))));
  // Goals that are done are collected by themselves, but a boost has to be chosen.
  const notChosen = perksWaiting(state) + state.goals.open.filter((g) => g.run && isDone(g)).length;
  $('run-boosts').hidden = state.perks.length + notChosen === 0;
  setText($('run-boosts'), `, boosts of this run${notChosen > 0 ? ` (${notChosen} not chosen yet)` : ''}`);
  $('run-breaker').hidden = !hasBreaker(state);
  $('run-hint').hidden = !can || state.runs === 0 || bonus >= state.bonus * SMALL_STEP;
  $('run-start').hidden = !can;
  setText($('run-start'), sure ? 'Tap again. This can’t be undone' : 'Start a new run');
  setText($('run-close'), can ? 'Not now' : 'Back to the game');
}

export function setUpRun(): void {
  const dialog = $<HTMLDialogElement>('run');
  const open = () => {
    $<HTMLDialogElement>('menu').close();
    sure = false;
    if (furthestRoom(game.state) >= NEW_RUN_ROOM) game.state.newRunSeen = true;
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
