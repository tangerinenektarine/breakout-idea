/** The window for starting a new run. */
import { MAX_PERKS } from '../game/balance.ts';
import { isDone, recordRoom } from '../game/goals.ts';
import { isRealStep, wayBack } from '../game/guide.ts';
import { formatCount } from '../game/numbers.ts';
import { perksWaiting } from '../game/perks.ts';
import { canStartNewRun, nextBonus, nextPower, roomForBonus, roomForNewRun, startNewRun } from '../game/runs.ts';
import { hasBreaker } from '../game/shop.ts';
import { furthestRoom, roomOf } from '../game/state.ts';
import { isEarly, keystonesAt, keystonesLeft, nextKeystoneRoom, nextKeystones, shortcutRooms } from '../game/workshop.ts';
import { $, secondTap, setText } from './dom.ts';
import { drawHud, refresh } from './hud.ts';
import { game, replaceGame } from './session.ts';
import { stayWhile } from './windows.ts';
import { openWorkshop, stoneCount } from './workshop-window.ts';

/** The way back, worked out when the window opens. */
let back = '';
/** In steps that are easy to read, and rather too long than too short: nobody buys everything at once. */
function about(seconds: number | null): string {
  if (seconds === null) return '';
  const minutes = Math.max(5, 5 * Math.ceil(seconds / 300));
  return minutes < 60 ? ` in about ${minutes} minutes of play` : ` in about ${Math.ceil(minutes / 60)} ${minutes === 60 ? 'hour' : 'hours'} of play`;
}

let sure = false; // tapped once already
const second = secondTap();

function draw(): void {
  const { state } = game;
  const can = canStartNewRun(state);
  const early = isEarly(state);
  const bonus = nextBonus(state);
  const record = formatCount(furthestRoom(state) + 1);
  setText($('run-bonus'), `×${bonus}`);
  $('run-wait').hidden = can;
  $('run-bonus').parentElement!.hidden = !can || early; // an early run leaves it as it is
  if (!can) {
    const room = roomForNewRun(state);
    const left = room - roomOf(state);
    setText($('run-left'), `${formatCount(left)} more ${left === 1 ? 'room' : 'rooms'}`);
    $('run-wait').querySelector<HTMLElement>('.bar span')!.style.transform = `scaleX(${Math.max(0, 1 - left / (room - state.startedAt))})`;
  }
  setText($('run-get'), can ? 'You get' : 'You would get now');
  setText($('run-what'), !can ? 'Then you can start over whenever you want.'
    : early ? `An early run: tokens stay at ×${state.bonus} and power at ×${state.carried}.`
    : state.runs === 0 ? `Race back to room ${record}${back}, and go further: you earn ${bonus} times the tokens and hit ${nextPower(state)} times as hard, for good.`
    : bonus === state.bonus ? `Get back to room ${record}${back}, and go further. Tokens stay at ×${bonus} for now: they grow a little further on.`
    : `Get back to room ${record}${back}, and go further. Tokens go from ×${state.bonus} to ×${bonus}, and power from ×${state.carried} to ×${nextPower(state)}.`);
  setText($('run-most'), String(MAX_PERKS));
  // The next new run opens the workshop, so before that nobody has to know about it.
  $('run-stones').hidden = state.runs === 0;
  $('run-examples').hidden = state.runs > 0;
  setText($('run-stones-now'), stoneCount(nextKeystones(state)));
  const spent = state.keystones - keystonesLeft(state);
  setText($('run-stones-back'), state.takeBack && spent > 0 ? `, and the ${formatCount(spent)} you spent` : '');
  setText($('run-stones-next'), formatCount(nextKeystoneRoom(state)));
  setText($('run-choices'), state.workshop.thirdBoost && !state.takeBack ? 'three' : 'two');
  setText($('run-from'), formatCount(1 + (state.takeBack ? 0 : shortcutRooms({ ...state, furthest: furthestRoom(state) }))));
  $('run-terms').hidden = !can;
  setText($('run-record'), formatCount(recordRoom(furthestRoom(state))));
  // Goals that are done are collected by themselves, but a boost has to be chosen.
  const notChosen = perksWaiting(state) + state.goals.open.filter((g) => g.run && isDone(g)).length;
  $('run-boosts').hidden = state.perks.length + notChosen === 0;
  setText($('run-boosts'), `, boosts of this run${notChosen > 0 ? ` (${notChosen} not chosen yet)` : ''}`);
  $('run-breaker').hidden = !hasBreaker(state);
  const further = early ? roomForBonus(state) : 0;
  $('run-hint').hidden = !can || !early && (state.runs === 0 ? state.thinWalls : isRealStep(state));
  setText($('run-hint'), state.runs === 0 ? 'Without it, rooms take longer and longer from here on.'
    : early ? `Clear room ${formatCount(further)} for ${stoneCount(keystonesAt(state, further))} and a bigger bonus.`
    : 'Only a small step up. Play further first to get much more.');
  $('run-start').hidden = !can;
  setText($('run-start'), sure ? 'Tap again. This can’t be undone' : 'Start a new run');
}

export function setUpRun(): void {
  const dialog = $<HTMLDialogElement>('run');
  const open = () => {
    $<HTMLDialogElement>('menu').close();
    sure = false;
    back = about(wayBack(game.state));
    if (game.state.guided) game.state.newRunSeen = true;
    draw();
    drawHud();
    dialog.showModal();
    // The balls play on behind the window, so the bonus can still grow.
    const timer = window.setInterval(draw, 250);
    dialog.addEventListener('close', () => window.clearInterval(timer), { once: true });
  };
  $('run-open').addEventListener('click', open);
  $('new-run').addEventListener('click', open);
  stayWhile('run', () => canStartNewRun(game.state));
  $('run-start').addEventListener('click', () => {
    if (!sure) {
      sure = true;
      second.ask();
      draw();
      return;
    }
    if (second.tooSoon()) return;
    const started = startNewRun(game.state);
    if (started) {
      replaceGame(game.state);
      refresh();
    }
    dialog.close();
    if (started) openWorkshop();
  });
}
