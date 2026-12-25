/** The hidden test tools. Remove before any app store release. */
import { finishGoals, giveTokens, jumpToRoom, makeSurprise, pretendAway } from '../game/cheats.ts';
import { $ } from './dom.ts';
import { refresh } from './hud.ts';
import { startOver } from './menu.ts';
import { game } from './session.ts';

export function setUpTestMode(comeBack: () => void): void {
  const dialog = $<HTMLDialogElement>('test');
  const room = $<HTMLInputElement>('test-room');
  const speed = $('test-speed');
  const tool = (id: string, use: () => void) => $(id).addEventListener('click', () => {
    dialog.close();
    use();
  });
  $('test-open').hidden = false;
  $('test-open').addEventListener('click', () => dialog.showModal());
  tool('test-close', () => {});
  tool('test-tokens', () => { giveTokens(game.state); refresh(); });
  tool('test-surprise', () => { makeSurprise(game.state, Math.random); refresh(); });
  tool('test-goals', () => { finishGoals(game.state); refresh(); });
  tool('test-away-1', () => { pretendAway(game.state, 1); comeBack(); });
  tool('test-away-8', () => { pretendAway(game.state, 8); comeBack(); });
  tool('test-away-24', () => { pretendAway(game.state, 24); comeBack(); });
  tool('test-restart', startOver);
  tool('test-leave', () => { location.hash = ''; });
  tool('test-speed', () => {
    game.speed = game.speed === 1 ? 10 : 1;
    speed.textContent = game.speed === 1 ? 'Run 10 times faster' : 'Back to normal speed';
    $('test-open').textContent = game.speed === 1 ? 'Test mode' : 'Test mode, 10 times faster';
  });
  $('test-jump').addEventListener('submit', (e) => {
    e.preventDefault();
    dialog.close();
    jumpToRoom(game.state, Number(room.value));
    refresh();
  });
}
