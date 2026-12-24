import { NEW_RUN_ROOM } from '../game/balance.ts';
import { formatCount } from '../game/numbers.ts';
import { furthestRoom, newGame } from '../game/state.ts';
import { $, setText } from './dom.ts';
import { refresh, wallsBroken } from './hud.ts';
import { game, replaceGame } from './session.ts';

const ERASE = 'Erase all progress';

/** Erases everything, also the bonus. Not to be confused with a new run. */
export function startOver(): void {
  replaceGame(newGame(Date.now()));
  refresh();
}

export function setUpMenu(): void {
  const menu = $<HTMLDialogElement>('menu');
  const restart = $('restart');
  $('menu-open').addEventListener('click', () => {
    restart.textContent = ERASE;
    setText($('menu-walls'), `${wallsBroken(game.state)} so far.`);
    const { state } = game;
    $('run-open').hidden = state.runs === 0 && furthestRoom(state) < NEW_RUN_ROOM;
    $('menu-run').hidden = state.runs === 0;
    setText($('menu-run'), `Run ${state.runs + 1}, with ×${state.bonus} tokens. Furthest room: ${formatCount(furthestRoom(state) + 1)}.`);
    menu.showModal();
  });
  $('menu-close').addEventListener('click', () => menu.close());
  restart.addEventListener('click', () => {
    if (restart.textContent === ERASE) {
      restart.textContent = 'Tap again to erase everything';
      return;
    }
    startOver();
    menu.close();
  });
}
