/** The steel breaker: its window, and the label under the room number that opens it. */
import { isDone, metricOf } from '../game/goals.ts';
import { isUnlocked } from '../game/kinds.ts';
import { format, formatCount } from '../game/numbers.ts';
import { ballLevelsUnlocked, breakerHelps, breakerStretches, breakerUnlocked, buyBreaker, currentBreakerCost, hasBreaker } from '../game/shop.ts';
import { type GameState, roomOf } from '../game/state.ts';
import { isSteel, nextSteel, steelEnd } from '../game/zones.ts';
import { $, setText } from './dom.ts';
import { drawHud, wallsBroken } from './hud.ts';
import { game, persist } from './session.ts';
import { hearTap } from './sound.ts';
import { openSteel, steelRoomsText } from './steel-window.ts';

const dialog = $<HTMLDialogElement>('breaker');

/** The end of the stretch of steel for which a breaker was worth it, and the run. It stays on offer until then, so that it does not come and go. */
let worthUntil = '';
/** Is a steel breaker worth showing? Not to who races through steel, unless a goal asks for one. */
export function showBreaker(state: GameState): boolean {
  if (!breakerUnlocked(state)) return false;
  const stretch = `${state.runs} ${steelEnd(roomOf(state))}`;
  if (breakerHelps(state)) worthUntil = stretch;
  return worthUntil === stretch || hasBreaker(state) || state.goals.open.some((g) => !isDone(g) && metricOf(g) === 'breaker');
}

/** Called for every frame, together with the other numbers. */
export function drawBreaker(): void {
  const { state } = game;
  const room = roomOf(state);
  const steel = isSteel(room);
  const unlocked = showBreaker(state);
  const has = hasBreaker(state);
  const can = !has && state.tokens >= currentBreakerCost(state);

  const where = $<HTMLButtonElement>('where');
  where.disabled = !unlocked && !steel;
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
  // It always opens what it is about.
  $('where').addEventListener('click', () => (showBreaker(game.state) ? open() : openSteel()));
  $('new-breaker').addEventListener('click', open);
  $('breaker-buy').addEventListener('click', () => {
    if (!buyBreaker(game.state)) return;
    hearTap('buy');
    persist();
    drawHud();
  });
}
