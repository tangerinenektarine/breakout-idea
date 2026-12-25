/** Stars, the rare tokens: the button that shows how many there are, and the window to use them. */
import { STAR_COST, STAR_HOURS } from '../game/balance.ts';
import { format, formatCount } from '../game/numbers.ts';
import { breakerUnlocked, hasBreaker } from '../game/shop.ts';
import { canUseStars, starsEarned, starsLeft, type TreatId, TREATS, treatIncome, useStars } from '../game/stars.ts';
import { furthestRoom, type GameState, roomOf } from '../game/state.ts';
import { nextSteel, STEEL_AFTER, steelEnd } from '../game/zones.ts';
import { $, secondTap, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';
import { hearTap } from './sound.ts';

const dialog = $<HTMLDialogElement>('stars');
/** The treat that was tapped once and waits for a second tap. */
let sure: TreatId | null = null;
const second = secondTap();

export const starCount = (n: number): string => `${formatCount(n)} ${n === 1 ? 'star' : 'stars'}`;

const about: Record<TreatId, (state: GameState) => string> = {
  breaker: (s) => (!breakerUnlocked(s) ? `Unlocks when you clear room ${steelEnd(STEEL_AFTER)}.` : hasBreaker(s) ? 'You already have one.'
    : `All your balls hit steel fully in rooms ${formatCount(nextSteel(roomOf(s)) + 1)} to ${formatCount(steelEnd(roomOf(s)))}.`),
  income: (s) => `${format(treatIncome(s))} tokens at once. The further you are, the more you get.`,
};

/** Called for every frame, together with the other numbers. */
export function drawStars(): void {
  const { state } = game;
  const left = starsLeft(state);
  const open = $('stars-open');
  open.hidden = starsEarned(state) === 0;
  open.setAttribute('aria-label', `You have ${starCount(left)}`);
  setText($('stars-count'), formatCount(left));

  if (!dialog.open) return;
  setText($('stars-left'), starCount(left));
  setText($('stars-next'), formatCount(steelEnd(furthestRoom(state))));
  for (const id of TREATS) {
    const button = $(`treat-${id}`);
    const can = canUseStars(state, id);
    if (sure === id && !can) sure = null;
    button.classList.toggle('open', can);
    button.classList.toggle('sure', sure === id);
    button.setAttribute('aria-disabled', String(!can));
    setText(button.querySelector('.price')!, starCount(STAR_COST[id]));
    setText(button.querySelector('.text')!, sure === id ? `Tap again to use ${starCount(STAR_COST[id])}.` : about[id](state));
  }
}

export function setUpStars(): void {
  setText($('treat-income').querySelector('b')!, `${STAR_HOURS} hours of tokens`);
  const open = () => {
    game.state.starsSeen = true;
    sure = null;
    setText($('stars-note'), '');
    persist();
    dialog.showModal();
    drawHud();
  };
  $('stars-open').addEventListener('click', open);
  $('new-stars').addEventListener('click', open);
  for (const id of TREATS) {
    $(`treat-${id}`).addEventListener('click', () => {
      if (!canUseStars(game.state, id)) return;
      if (sure !== id) {
        sure = id;
        second.ask();
        setText($('stars-note'), '');
      } else if (!second.tooSoon()) {
        const tokens = treatIncome(game.state);
        useStars(game.state, id);
        sure = null;
        setText($('stars-note'), id === 'breaker' ? 'You have a steel breaker.' : `You got ${format(tokens)} tokens.`);
        hearTap('buy');
        persist();
      }
      drawHud();
    });
  }
  $('stars-close').addEventListener('click', () => dialog.close());
}
