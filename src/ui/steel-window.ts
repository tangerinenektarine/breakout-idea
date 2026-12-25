/** The window that explains steel walls, once. */
import { formatCount } from '../game/numbers.ts';
import { roomOf } from '../game/state.ts';
import { nextSteel, STEEL_ROOMS } from '../game/zones.ts';
import { ballLevelsUnlocked } from '../game/shop.ts';
import { $, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';

export function setUpSteel(): void {
  const dialog = $<HTMLDialogElement>('steel');
  $('new-steel').addEventListener('click', () => {
    game.state.steelSeen = true;
    const last = Math.ceil((nextSteel(roomOf(game.state)) + 1) / STEEL_ROOMS) * STEEL_ROOMS;
    setText($('steel-rooms'), `Rooms ${formatCount(last - STEEL_ROOMS + 1)} to ${formatCount(last)} are made of steel.`);
    if (ballLevelsUnlocked(game.state)) {
      setText($('steel-advice'), 'Balls with many levels can still be faster than heavy balls with few. Compare the time per room before you change your mix.');
    }
    drawHud();
    persist();
    dialog.showModal();
  });
  $('steel-close').addEventListener('click', () => dialog.close());
}
