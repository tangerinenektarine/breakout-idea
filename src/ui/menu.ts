import { MAX_PERKS, NEW_RUN_ROOM, PERK_ROOMS } from '../game/balance.ts';
import { GOALS } from '../game/goals.ts';
import { isUnlocked, SPECIALS } from '../game/kinds.ts';
import { goldenEvery, goldenTimes } from '../game/golden.ts';
import { awayCap } from '../game/perks.ts';
import { formatCount } from '../game/numbers.ts';
import { ballLevelsUnlocked } from '../game/shop.ts';
import { furthestRoom, newGame } from '../game/state.ts';
import { canBuyTool, TOOLS, workshopOpen } from '../game/workshop.ts';
import { $, secondTap, setText } from './dom.ts';
import { refresh, wallsBroken } from './hud.ts';
import { game, replaceGame } from './session.ts';

const ERASE = 'Erase all progress';

/** Erases everything, also the bonus. Not to be confused with a new run. */
export function startOver(): void {
  replaceGame(newGame(Date.now()));
  refresh();
}

/** The help explains only the balls the player has. */
function drawKinds(): void {
  $('help-normal').hidden = !isUnlocked(game.state, 'heavy');
  for (const id of SPECIALS) $(`help-${id}`).hidden = !isUnlocked(game.state, id);
  setText($('help-hours'), String(awayCap(game.state) / 3600));
  setText($('help-golden'), String(goldenEvery(game.state)));
  setText($('help-gold-pay'), formatCount(goldenTimes(game.state)));
  setText($('help-goals'), String(GOALS.length));
  setText($('help-perks'), String(PERK_ROOMS));
  setText($('help-perks-most'), String(MAX_PERKS));
  $('help-run').hidden = furthestRoom(game.state) < NEW_RUN_ROOM;
  $('help-workshop').hidden = game.state.runs === 0;
  $('help-levels').hidden = !ballLevelsUnlocked(game.state);
}

export function setUpMenu(): void {
  const menu = $<HTMLDialogElement>('menu');
  const restart = $('restart');
  const second = secondTap();
  const drawWalls = () => setText($('menu-walls'), `${wallsBroken(game.state)} so far.`);
  $('menu-open').addEventListener('click', () => {
    restart.textContent = ERASE;
    drawWalls();
    drawKinds();
    const { state } = game;
    $('run-open').hidden = state.runs === 0 && furthestRoom(state) < NEW_RUN_ROOM;
    $('workshop-open').hidden = !workshopOpen(state);
    $('workshop-open').classList.toggle('now', TOOLS.some((id) => canBuyTool(state, id)));
    $('perks-open').hidden = state.runs === 0;
    $('menu-run').hidden = state.runs === 0;
    setText($('menu-run'), `Run ${state.runs + 1}: ×${state.bonus} tokens, ×${state.carried} power. Record: room ${formatCount(furthestRoom(state) + 1)}.`);
    menu.showModal();
    const timer = window.setInterval(drawWalls, 250);
    menu.addEventListener('close', () => window.clearInterval(timer), { once: true });
  });
  $('menu-close').addEventListener('click', () => menu.close());
  restart.addEventListener('click', () => {
    if (restart.textContent === ERASE) {
      restart.textContent = 'Tap again to erase everything';
      second.ask();
      return;
    }
    if (second.tooSoon()) return;
    startOver();
    menu.close();
  });
}
