/** The window that explains steel walls. */
import { formatCount } from '../game/numbers.ts';
import { roomOf } from '../game/state.ts';
import { isSteel, nextSteel, STEEL_ROOMS, steelEnd, steelEndAfter } from '../game/zones.ts';
import { ballLevelsUnlocked } from '../game/shop.ts';
import { $, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';

/** "rooms 211 to 220 and 311 to 320", or "room 220" in the last one: the next stretches of steel from this room on. */
export function steelRoomsText(room: number, stretches: number): string {
  const parts = Array.from({ length: stretches }, (_, i) => {
    const last = steelEndAfter(room, i + 1);
    const first = i === 0 ? nextSteel(room) + 1 : last - STEEL_ROOMS + 1;
    return first === last ? formatCount(last) : `${formatCount(first)} to ${formatCount(last)}`;
  });
  return `${stretches === 1 && nextSteel(room) + 1 === steelEndAfter(room, 1) ? 'room' : 'rooms'} ${parts.join(' and ')}`;
}

const dialog = $<HTMLDialogElement>('steel');

export function openSteel(): void {
  const { state } = game;
  const room = roomOf(state);
  state.steelSeen = true;
  const last = steelEnd(room);
  setText($('steel-rooms'), isSteel(room) ? `You are in steel walls now, until room ${formatCount(last)}.`
    : `Rooms ${formatCount(last - STEEL_ROOMS + 1)} to ${formatCount(last)} are made of steel.`);
  setText($('steel-advice'), ballLevelsUnlocked(state)
    ? 'Balls with many levels can still be faster than heavy balls with few. Compare the time per room before you change your mix.'
    : isSteel(room) ? 'Use more heavy balls until you are through, or take it slowly.'
    : 'Use more heavy balls in those rooms, or take it slowly. Zoom out to see them coming.');
  drawHud();
  persist();
  dialog.showModal();
}

export function setUpSteel(): void {
  $('new-steel').addEventListener('click', openSteel);
  $('steel-balls').addEventListener('click', () => {
    dialog.close();
    $('balls-open').click();
  });
}
