/** The window that explains steel walls, once. */
import { formatCount } from '../game/numbers.ts';
import { roomOf } from '../game/state.ts';
import { nextSteel, STEEL_ROOMS, steelEndAfter } from '../game/zones.ts';
import { ballLevelsUnlocked } from '../game/shop.ts';
import { $, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';

/** "rooms 211 to 220 and 311 to 320": the next stretches of steel from this room on. */
export function steelRoomsText(room: number, stretches: number): string {
  const parts = Array.from({ length: stretches }, (_, i) => {
    const last = steelEndAfter(room, i + 1);
    return `${formatCount(i === 0 ? nextSteel(room) + 1 : last - STEEL_ROOMS + 1)} to ${formatCount(last)}`;
  });
  return `rooms ${parts.join(' and ')}`;
}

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
