import { NEW_RUN_ROOM } from '../game/balance.ts';
import { formatCount } from '../game/numbers.ts';
import { furthestRoom } from '../game/state.ts';
import { canBuyTool, TOOLS, workshopOpen } from '../game/workshop.ts';
import { $, setText } from './dom.ts';
import { drawHelp } from './help.ts';
import { wallsBroken } from './hud.ts';
import { game } from './session.ts';

export function setUpMenu(): void {
  const menu = $<HTMLDialogElement>('menu');
  const drawWalls = () => setText($('menu-walls'), `${wallsBroken(game.state)} so far.`);
  $('menu-open').addEventListener('click', () => {
    drawWalls();
    drawHelp();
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
}
