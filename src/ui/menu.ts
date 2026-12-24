import { newGame } from '../game/state.ts';
import { $, setText } from './dom.ts';
import { refresh } from './hud.ts';
import { replaceGame } from './session.ts';

export function startOver(): void {
  replaceGame(newGame(Date.now()));
  refresh();
}

export function setUpMenu(): void {
  const menu = $<HTMLDialogElement>('menu');
  const restart = $('restart');
  $('menu-open').addEventListener('click', () => {
    restart.textContent = 'Start over';
    setText($('menu-walls'), $('walls').textContent! + ' so far.');
    menu.showModal();
  });
  $('menu-close').addEventListener('click', () => menu.close());
  restart.addEventListener('click', () => {
    if (restart.textContent === 'Start over') {
      restart.textContent = 'Tap again to erase all progress';
      return;
    }
    startOver();
    menu.close();
  });
}
