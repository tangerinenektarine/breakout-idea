/** The window that explains the upgrades that take the place of Speed and Extra ball, once for each. */
import { LATE, upgradeDef, type UpgradeDef } from '../game/balance.ts';
import { isOpen } from '../game/shop.ts';
import type { GameState } from '../game/state.ts';
import { $, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';

const WHAT = {
  boostHits: 'While Triple speed runs, your normal balls now also hit harder. Good if you play a lot yourself.',
  nightPay: 'You now earn more while you are away. Good if you only look in now and then.',
} as const;
const IDS = ['boostHits', 'nightPay'] as const;

/** The first one that can be bought and was not explained yet. */
export function newLate(state: GameState): (UpgradeDef & { id: keyof typeof WHAT }) | null {
  const id = IDS.find((each) => isOpen(state, each) && !state[`${each}Seen`]);
  return id ? { ...upgradeDef(id), id } : null;
}

export function setUpLate(): void {
  const dialog = $<HTMLDialogElement>('late');
  $('new-late').addEventListener('click', () => {
    const late = newLate(game.state);
    if (!late) return;
    game.state[`${late.id}Seen`] = true;
    setText($('late-title'), late.name);
    setText($('late-what'), WHAT[late.id]);
    setText($('late-how'), `${upgradeDef(late.after!).name} is at its maximum, so this takes its place in the shop. Every level adds ${LATE[late.id].gain * 100}%, and a full gold bar ${LATE[late.id].step * 100}% on top.`);
    drawHud();
    persist();
    dialog.showModal();
  });
  $('late-close').addEventListener('click', () => dialog.close());
}
