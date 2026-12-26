/** Stars, the rare tokens: the button that shows how many there are, and the window to use them. */
import { LONG_AWAY_FROM, LONG_AWAY_SECONDS, STAR_BREAKER_STRETCHES, STAR_COST, STAR_HOURS } from '../game/balance.ts';
import { nextStarGoal } from '../game/goals.ts';
import { format, formatCount } from '../game/numbers.ts';
import { awayCap } from '../game/perks.ts';
import { breakerUnlocked, hasBreaker } from '../game/shop.ts';
import { canUseStars, starsEarned, starsLeft, type TreatId, treatIncome, useStars } from '../game/stars.ts';
import { furthestRoom, type GameState, roomOf } from '../game/state.ts';
import { STEEL_AFTER, steelEnd } from '../game/zones.ts';
import { steelRoomsText } from './steel-window.ts';
import { $, secondTap, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';
import { hearTap } from './sound.ts';

const dialog = $<HTMLDialogElement>('stars');
/** New goals are offered in the goals window. */
type Offer = Exclude<TreatId, 'newGoals'>;
const OFFERS: readonly Offer[] = ['breaker', 'income', 'longer', 'fourth'];
/** The treat that was tapped once and waits for a second tap. */
let sure: Offer | null = null;
const second = secondTap();

export const starCount = (n: number): string => `${formatCount(n)} ${n === 1 ? 'star' : 'stars'}`;

const HOUR = 3600;
const about: Record<Offer, (state: GameState) => string> = {
  breaker: (s) => (!breakerUnlocked(s) ? `Unlocks when you clear room ${steelEnd(STEEL_AFTER)}.` : hasBreaker(s) ? 'You already have one.'
    : `All your balls hit steel fully in ${steelRoomsText(roomOf(s), STAR_BREAKER_STRETCHES)}.`),
  income: (s) => `${format(treatIncome(s), s.unit)} tokens at once, counted with normal balls only. Upgrades raise it.`,
  longer: (s) => (s.longAway ? `Ready. Used up when you are away for ${awayCap(s) > LONG_AWAY_FROM ? `more than ${awayCap(s) / HOUR} hours` : `${LONG_AWAY_FROM / HOUR} hours or more`}.`
    : awayCap(s) >= LONG_AWAY_SECONDS ? `Your boosts already count ${awayCap(s) / HOUR} hours.`
    : `The next long time away counts for up to ${LONG_AWAY_SECONDS / HOUR} hours instead of ${awayCap(s) / HOUR}.`),
  fourth: (s) => (s.goals.fourth ? 'You have it, for good. It always gives double.' : 'One more goal at a time, which always gives double. For good.'),
};

const thanks: Record<Offer, (tokens: number) => string> = {
  breaker: () => 'You have a steel breaker.',
  income: (tokens) => `You got ${format(tokens, game.state.unit)} tokens.`,
  longer: () => 'Ready for your next long time away.',
  fourth: () => 'A fourth goal is open, and gives double.',
};

/** Called for every frame, together with the other numbers. */
export function drawStars(): void {
  const { state } = game;
  const left = starsLeft(state);
  const open = $('stars-open');
  open.hidden = starsEarned(state) === 0;
  open.setAttribute('aria-label', `You have ${starCount(left)}`);
  setText($('stars-count'), left < 10_000 ? formatCount(left) : format(left));

  if (!dialog.open) return;
  setText($('stars-left'), starCount(left));
  setText($('stars-next'), formatCount(steelEnd(furthestRoom(state))));
  const goal = nextStarGoal(state);
  setText($('stars-goal'), goal === null ? '' : `Goal ${goal} gives one too.`);
  for (const id of OFFERS) {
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
  for (const id of OFFERS) {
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
        setText($('stars-note'), thanks[id](tokens));
        hearTap('buy');
        persist();
      }
      drawHud();
    });
  }
  $('stars-close').addEventListener('click', () => dialog.close());
}
