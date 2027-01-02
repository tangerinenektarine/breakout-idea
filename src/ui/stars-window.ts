/** Stars, the rare tokens: the button that shows how many there are, and the window to use them. */
import { LONG_AWAY_FROM, LONG_AWAY_SECONDS, GOLDEN, RUSH_ROOMS, STAR_BREAKER_STRETCHES, STAR_COST, STAR_EXTRA_BOOST, STAR_HOURS, STAR_SWAP_BOOST, VAULT } from '../game/balance.ts';
import { nextStarGoal } from '../game/goals.ts';
import { goldenTimes, rushLeft } from '../game/golden.ts';
import { format, formatCount } from '../game/numbers.ts';
import { awayCap, perksWaiting } from '../game/perks.ts';
import { hasBreaker } from '../game/shop.ts';
import { buyExtraBoost, canBuyExtraBoost, canSwapBoost, canUseStars, extraBoostCost, starsEarned, starsLeft, type TreatId, treatIncome, useStars } from '../game/stars.ts';
import { furthestRoom, type GameState, roomOf } from '../game/state.ts';
import { planVault, roomsToVault, vaultPrize } from '../game/vault.ts';
import { steelEnd } from '../game/zones.ts';
import { drawLooks, forgetLook } from './looks-page.ts';
import { steelRoomsText } from './steel-window.ts';
import { showBreaker } from './breaker-window.ts';
import { openPerks, openSwap } from './perks-window.ts';
import { $, secondTap, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist, renderer } from './session.ts';
import { hearTap } from './sound.ts';

const dialog = $<HTMLDialogElement>('stars');
/** New goals are offered in the goals window. */
type Offer = Exclude<TreatId, 'newGoals'>;
const OFFERS: readonly Offer[] = ['income', 'rush', 'vault', 'breaker', 'longer', 'fourth'];
/** Those that do something for this player. The others are not in the list. */
const listed: Record<Offer, (state: GameState) => boolean> = {
  income: () => true,
  rush: (s) => furthestRoom(s) >= GOLDEN.from,
  vault: (s) => furthestRoom(s) >= VAULT.from,
  // Nothing about steel or time away before the player has met it.
  breaker: showBreaker,
  longer: (s) => s.awayMet && (s.longAway || awayCap(s) < LONG_AWAY_SECONDS),
  fourth: (s) => !s.goals.fourth,
};
/** All of them do not fit on a small phone. Until golden rushes come there are fewer, and no tabs. */
const PAGES = { now: ['income', 'rush', 'vault', 'breaker'], run: ['extra', 'swap', 'longer', 'fourth'], looks: ['looks'] } as const;
type PageId = keyof typeof PAGES;
let page: PageId = 'now';
/** Is this one on the page that is open? */
const TABS = Object.keys(PAGES) as PageId[];
const onPage = (state: GameState, id: (typeof PAGES)[PageId][number]): boolean => !listed.rush(state) || (PAGES[page] as readonly string[]).includes(id);

/** Is there a star, and something to use it for now? */
export const starsUseful = (state: GameState): boolean => starsEarned(state) > 0 && OFFERS.some((id) => listed[id](state) && canUseStars(state, id));
/** The treat that was tapped once and waits for a second tap. */
let sure: Offer | 'extra' | null = null;
const second = secondTap();

export const starCount = (n: number): string => `${formatCount(n)} ${n === 1 ? 'star' : 'stars'}`;

const HOUR = 3600;
const about: Record<Offer, (state: GameState) => string> = {
  breaker: (s) => (hasBreaker(s) ? 'You already have one.'
    : `All your balls hit steel fully in ${steelRoomsText(roomOf(s), STAR_BREAKER_STRETCHES)}.`),
  income: (s) => `${format(treatIncome(s), s.unit)} tokens at once, counted with normal balls only. Upgrades raise it.`,
  rush: (s) => (rushLeft(s) > 0 ? `Your golden rush lasts ${formatCount(rushLeft(s))} more ${rushLeft(s) === 1 ? 'room' : 'rooms'}. Another one adds ${RUSH_ROOMS}.`
    : `All walls of ${RUSH_ROOMS} rooms pay ${formatCount(goldenTimes(s))} times as much. Best when rooms are slow.`),
  vault: (s) => (s.vault ? 'One is waiting to be cleared. It comes first.'
    : `One room as hard as steel. Open it in ${formatCount(planVault(s).left / 60)} minutes for ${format(vaultPrize(s, true), s.unit)} tokens and ${starCount(VAULT.back)} back, or later for half.`),
  longer: (s) => (s.longAway ? `Ready. Used up when you are away for ${awayCap(s) > LONG_AWAY_FROM ? `more than ${awayCap(s) / HOUR} hours` : `${LONG_AWAY_FROM / HOUR} hours or more`}.`
    : `The next long time away counts for up to ${LONG_AWAY_SECONDS / HOUR} hours instead of ${awayCap(s) / HOUR}.`),
  fourth: () => 'One more goal at a time, which always gives double. For good.',
};

const thanks: Record<Offer, (tokens: number) => string> = {
  breaker: () => 'You have a steel breaker.',
  income: (tokens) => `You got ${format(tokens, game.state.unit)} tokens.`,
  rush: () => '',
  vault: () => '',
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
  $('looks').hidden = !listed.rush(state) || page !== 'looks';
  if (!$('looks').hidden) drawLooks();
  const extra = $('treat-extra');
  const canExtra = canBuyExtraBoost(state);
  if (sure === 'extra' && !canExtra) sure = null;
  extra.hidden = !onPage(state, 'extra') || state.runs === 0;
  extra.classList.toggle('open', canExtra);
  extra.classList.toggle('sure', sure === 'extra');
  extra.setAttribute('aria-disabled', String(!canExtra));
  const cost = extraBoostCost(state);
  setText(extra.querySelector('.price')!, starCount(cost));
  setText(extra.querySelector('.text')!, sure === 'extra' ? `Tap again to use ${starCount(cost)}.`
    : perksWaiting(state) > 0 ? 'First choose the boost that waits for you.'
    : `Choose one more boost for this run.${state.extraPerks > 0 ? ` A new run starts at ${STAR_EXTRA_BOOST.cost} again.` : ` The next one costs ${cost * STAR_EXTRA_BOOST.growth}.`}`);
  $('stars-tabs').hidden = !listed.rush(state);
  for (const id of TABS) $(`stars-show-${id}`).setAttribute('aria-pressed', String(id === page));
  const swap = $('treat-swap');
  swap.hidden = !onPage(state, 'swap') || state.perks.length === 0;
  swap.classList.toggle('open', canSwapBoost(state));
  swap.setAttribute('aria-disabled', String(!canSwapBoost(state)));
  for (const id of OFFERS) {
    const button = $(`treat-${id}`);
    button.hidden = !onPage(state, id) || !listed[id](state);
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
  setText($('treat-swap').querySelector('.price')!, starCount(STAR_SWAP_BOOST));
  $('treat-swap').addEventListener('click', () => {
    if (!canSwapBoost(game.state)) return;
    dialog.close();
    openSwap();
  });
  $('treat-extra').addEventListener('click', () => {
    if (!canBuyExtraBoost(game.state)) return;
    if (sure !== 'extra') {
      sure = 'extra';
      second.ask();
      setText($('stars-note'), '');
    } else if (!second.tooSoon() && buyExtraBoost(game.state)) {
      sure = null;
      hearTap('buy');
      persist();
      dialog.close();
      openPerks();
    }
    drawHud();
  });
  for (const id of TABS) $(`stars-show-${id}`).addEventListener('click', () => {
    page = id;
    forgetLook();
    sure = null;
    setText($('stars-note'), '');
    drawHud();
  });
  const open = () => {
    forgetLook();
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
        hearTap(id === 'rush' || id === 'vault' ? 'milestone' : 'buy');
        persist();
        // To be seen, not read about.
        if (id === 'rush' || id === 'vault') {
          dialog.close();
          if (id === 'rush') renderer.announce('Golden rush!');
          else renderer.announce('A vault is near!', `${roomsToVault(game.state)} more rooms`);
        }
      }
      drawHud();
    });
  }
}
