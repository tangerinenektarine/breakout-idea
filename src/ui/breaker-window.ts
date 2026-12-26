/** The steel breaker: its window, and the label under the room number that opens it. */
import { isUnlocked } from '../game/kinds.ts';
import { format, formatCount } from '../game/numbers.ts';
import { ballLevelsUnlocked, breakerStretches, breakerUnlocked, buyBreaker, currentBreakerCost, hasBreaker } from '../game/shop.ts';
import { roomOf } from '../game/state.ts';
import { isSteel, nextSteel, steelEnd } from '../game/zones.ts';
import { $, setText } from './dom.ts';
import { drawHud, wallsBroken } from './hud.ts';
import { game, persist } from './session.ts';
import { hearTap } from './sound.ts';
import { steelRoomsText } from './steel-window.ts';

const dialog = $<HTMLDialogElement>('breaker');

/** Called for every frame, together with the other numbers. */
export function drawBreaker(): void {
  const { state } = game;
  const room = roomOf(state);
  const steel = isSteel(room);
  const unlocked = breakerUnlocked(state);
  const has = hasBreaker(state);
  const can = !has && state.tokens >= currentBreakerCost(state);

  const where = $<HTMLButtonElement>('where');
  where.disabled = !unlocked;
  where.classList.toggle('can', unlocked && can);
  where.classList.toggle('on', has);
  const label = $('walls');
  setText(label, has ? (steel ? 'Breaker on' : 'Breaker set')
    : steel ? 'Steel walls' : unlocked ? `Steel in ${nextSteel(room) - room}` : wallsBroken(state));
  label.classList.toggle('steel', steel);
  // Without steel news this makes room for the button to choose balls; the count is also in the menu.
  label.hidden = isUnlocked(state, 'heavy') && !steel && !unlocked;

  if (!dialog.open) return;
  const last = steelEnd(room);
  const stretches = Math.max(1, breakerStretches(state));
  setText($('breaker-rooms'), steelRoomsText(room, stretches));
  $('breaker-tip').hidden = has;
  setText($('breaker-tip'), ballLevelsUnlocked(state)
    ? 'Heavy balls do that already. But with few levels they can be slower than your best balls, also on steel.'
    : 'Heavy balls do that already, so it helps most if you keep normal balls or collectors.');
  $('breaker-status').hidden = !has;
  setText($('breaker-status'), steel ? `It is working now, until you clear room ${formatCount(last)}${stretches > 1 ? ', and again in the next steel' : ''}.` : 'You have it. It starts by itself when you reach the steel.');
  const buy = $<HTMLButtonElement>('breaker-buy');
  buy.hidden = has;
  buy.setAttribute('aria-disabled', String(!can));
  setText($('breaker-cost'), format(currentBreakerCost(state), state.unit));
}

export function setUpBreaker(): void {
  const open = () => {
    game.state.breakerSeen = true;
    persist();
    dialog.showModal();
    drawHud();
  };
  $('where').addEventListener('click', open);
  $('new-breaker').addEventListener('click', open);
  $('breaker-buy').addEventListener('click', () => {
    if (!buyBreaker(game.state)) return;
    hearTap('buy');
    persist();
    drawHud();
  });
  $('breaker-close').addEventListener('click', () => dialog.close());
}
