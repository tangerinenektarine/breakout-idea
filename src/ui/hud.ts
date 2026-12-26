/** The shop, and the numbers around the room. */
import {
  BOOST_SECONDS, boostPriceFactor, boostRestLeft, ballCountAt, damageAt, LATE, LATE_EVERY, lateAt, lnDamageAt, lnPayoutAt, PAYOUT_JUMP, PAYOUT_JUMP_EVERY, payoutAt, speedAt, UPGRADES, type UpgradeId,
} from '../game/balance.ts';
import { goldenHere, goldenTimes } from '../game/golden.ts';
import { goalsUnlocked, wantsBoost } from '../game/goals.ts';
import { isUnlocked, KIND_IDS, normalBalls, useMix } from '../game/kinds.ts';
import { format, formatCount, formatLn } from '../game/numbers.ts';
import { perkOffer } from '../game/perks.ts';
import { nextBonus } from '../game/runs.ts';
import { ballLevelsUnlocked, boostEarns, canBuyMany, boostFits, breakerUnlocked, buyBoost, buyUpgrade, canLevelBall, currentBoostCost, isMaxed, nextCost } from '../game/shop.ts';
import { incomePerSecond } from '../game/sim.ts';
import { furthestRoom, type GameState, type MixId, roomOf } from '../game/state.ts';
import { starsEarned } from '../game/stars.ts';
import { boostDrain, boostTimeLeft, talentWaiting } from '../game/talents.ts';
import { buyByItself, buyerWorks, workshopOpen } from '../game/workshop.ts';
import { STEEL_AFTER } from '../game/zones.ts';
import { drawBreaker } from './breaker-window.ts';
import { drawGoals } from './goals-window.ts';
import { $, flash, nextJump, onTapOrHold, setText } from './dom.ts';
import { game, persist, renderer } from './session.ts';
import { hearTap } from './sound.ts';
import { newLate } from './late-window.ts';
import { drawStars } from './stars-window.ts';
import { drawSurprise } from './surprise.ts';

// ---- Shop ----

const more = (id: keyof typeof LATE) => (n: number): string => {
  const times = lateAt(id, n);
  return times < 11 ? `+${Math.round((times - 1) * 100)}%` : `×${times < 1000 ? times.toFixed(1) : format(times)}`;
};
const effect: Record<UpgradeId, (level: number) => string> = {
  power: (n) => (n < 1000 ? format(damageAt(n) * game.state.carried) : formatLn(lnDamageAt(n) + Math.log(game.state.carried))),
  balls: (n) => String(ballCountAt(n)),
  speed: (n) => `${Math.round((speedAt(n) / speedAt(0)) * 100)}%`,
  // There is a bar next to it, so very large numbers only say how many digits they have.
  bounty: (n) => `×${payoutAt(n) < 1000 ? payoutAt(n) : payoutAt(n) < 1e100 ? format(payoutAt(n)) : `e${Math.floor(lnPayoutAt(n) / Math.LN10)}`}`,
  boostHits: more('boostHits'),
  nightPay: more('nightPay'),
};
/** From this level on, Payout shows how far away its next jump is. Before that, new players see what a level does. */
const SAY_JUMP_FROM = 10;

/** How many levels a held button buys at once, after this many times. */
const heldBuys = (times: number): number => (times < 15 ? 1 : times < 30 ? 3 : times < 45 ? 10 : 50);

interface BuyButton { root: HTMLButtonElement; name: HTMLElement; cost: HTMLElement; what: HTMLElement; fill: HTMLElement }

function makeButton(id: string, name: string, sound: 'buy' | 'boost', buy: () => boolean, jumped: () => boolean = () => false): BuyButton {
  const root = document.createElement('button');
  root.type = 'button';
  root.id = id;
  root.className = 'buy';
  const part = (tag: string, cls: string) => {
    const el = document.createElement(tag);
    el.className = cls;
    root.append(el);
    return el;
  };
  const b: BuyButton = { root, fill: part('span', 'fill'), name: part('b', ''), cost: part('span', 'cost'), what: part('span', 'what') };
  b.name.textContent = name;

  onTapOrHold(root, (times) => {
    if (!buy()) return;
    // The longer the button is held, the more it buys at once. A jump is never passed.
    for (let n = sound === 'buy' ? heldBuys(times) : 1; n > 1 && !jumped() && buy(); n--);
    if (times >= 3) {
      game.state.holdTold = true;
      holdUntil = 0;
    }
    const jump = jumped();
    hearTap(jump ? 'milestone' : sound);
    persist(); // so that another tab that takes over has it
    drawHud();
    if (jump) flash(root);
    return !jump; // holding stops at a jump, so that it is seen before more is spent
  });
  root.addEventListener('animationend', () => root.classList.remove('jumped'));
  $('shop').append(root);
  return b;
}

/** Until when the room says that holding buys more. */
let holdUntil = 0;
const HOLD_HINT_MS = 20_000;
const MANY = 10;
/** Said once, when the player is back and can afford a lot. */
export function sayHold(): void {
  const { state } = game;
  if (state.holdTold || !UPGRADES.some((u) => canBuyMany(state, u.id, MANY))) return;
  state.holdTold = true;
  holdUntil = performance.now() + HOLD_HINT_MS;
}

/** Upgrades with a bar towards their next jump: how many levels that takes, what it gives, and from which level on it is shown. */
const JUMPS: Partial<Record<UpgradeId, { every: number; gives: string; aloud: string; from: number }>> = {
  bounty: { every: PAYOUT_JUMP_EVERY, gives: `×${PAYOUT_JUMP}`, aloud: `${PAYOUT_JUMP} times as much`, from: SAY_JUMP_FROM },
  boostHits: { every: LATE_EVERY, gives: `+${LATE.boostHits.step * 100}%`, aloud: `${LATE.boostHits.step * 100}% more`, from: 0 },
  nightPay: { every: LATE_EVERY, gives: `+${LATE.nightPay.step * 100}%`, aloud: `${LATE.nightPay.step * 100}% more`, from: 0 },
};
const upgradeButtons = UPGRADES.map((u) => ({ id: u.id, ui: makeButton(`buy-${u.id}`, u.name, 'buy', () => buyUpgrade(game.state, u.id),
  () => { const every = JUMPS[u.id]?.every; return every !== undefined && game.state.levels[u.id] % every === 0; }) }));
const buttonOf = (id: UpgradeId): HTMLElement => upgradeButtons.find((b) => b.id === id)!.ui.root;
const bars = Object.entries(JUMPS).map(([id, jump]) => {
  const bar = nextJump(jump.gives);
  buttonOf(id as UpgradeId).append(bar.root);
  return { id: id as UpgradeId, jump, bar };
});
// The later ones stand in the place of the one they follow.
for (const { id, after } of UPGRADES) if (after) buttonOf(after).after(buttonOf(id));
/** Does the Buyer save up for Triple speed? It does after a tap on that button, until it can start it. */
let saving = false;
const boostButton = makeButton('boost', 'Triple speed', 'boost', () => {
  const { state } = game;
  if (buyBoost(state)) return true;
  saving = canStillBoost(state);
  drawHud();
  return false;
});
const canStillBoost = (state: GameState): boolean => buyerWorks(state) && boostFits(state) && normalBalls(state) > 0;

/** Lets the Buyer from the workshop do its work. Called now and then while the game is open. */
export function letBuyerBuy(): void {
  const { state } = game;
  saving &&= canStillBoost(state);
  if (!saving) buyByItself(state);
  else if (buyBoost(state)) {
    saving = false;
    hearTap('boost');
  }
}

const mixButton = document.createElement('button');
mixButton.type = 'button';
mixButton.id = 'mix-switch';
mixButton.className = 'buy';
mixButton.innerHTML = '<b></b><svg width="18" height="16" viewBox="0 0 18 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5h13l-3-3M16 11H3l3 3"/></svg><span class="what"></span>';
mixButton.addEventListener('click', () => chooseMix(game.state.mix === 'away' ? 'playing' : 'away'));
$('shop').append(mixButton);

function chooseMix(id: MixId): void {
  useMix(game.state, id);
  persist();
  drawHud();
}

function drawButton(ui: BuyButton, cost: number | null, what: string, fill?: number, noCost = 'Max'): void {
  const can = cost !== null && game.state.tokens >= cost;
  ui.root.classList.toggle('can', can);
  ui.root.setAttribute('aria-disabled', String(!can));
  const text = cost === null ? noCost : format(cost, game.state.unit);
  if (ui.cost.dataset.text !== text) {
    ui.cost.dataset.text = text;
    ui.cost.textContent = text;
    if (cost !== null) {
      const coin = document.createElement('span');
      coin.className = 'coin';
      ui.cost.prepend(coin);
    }
  }
  setText(ui.what, what);
  ui.fill.style.transform = `scaleX(${fill ?? (cost ? Math.min(1, game.state.tokens / cost) : 0)})`;
}

// ---- Numbers around the room ----

export const wallsBroken = (state: GameState): string =>
  `${formatCount(state.wallsBroken)} ${state.wallsBroken === 1 ? 'wall' : 'walls'} broken`;

/** The seconds of Triple speed that count as a full bar. */
let boostFull = 0;
let boostBefore = 0;

/** Is the explanation of golden walls on the screen? */
let goldShown = false;

export function drawHud(): void {
  const { state } = game;
  const tokens = format(state.tokens, state.unit);
  setText($('token-count'), tokens);
  const room = `Room ${formatCount(roomOf(state) + 1)}`;
  $('tokens').classList.toggle('long', tokens.length > 6 || tokens.length + room.length > 14);
  const boosting = state.boostSeconds > 0;
  const income = incomePerSecond(state, boosting);
  setText($('rate'), `${income < 10 && state.unit === 0 ? income.toFixed(1) : format(income, state.unit)} / sec`);
  setText($('room'), room);
  $('back').hidden = !renderer.zoomedOut;
  const hold = performance.now() < holdUntil;
  // Said while the first golden wall stands.
  const gold = !state.goldenSeen && goldenHere(state);
  if (gold) goldShown = true;
  else if (goldShown) state.goldenSeen = true;
  setText($('hint'), hold ? 'Hold to buy more' : gold ? `Golden wall: pays ${formatCount(goldenTimes(state))} times as much` : 'Hits pay tokens. Spend them below.');
  $('hint').hidden = renderer.zoomedOut || (!hold && !gold && (state.runs > 0 || Object.values(state.levels).some((n) => n > 0)));

  for (const { id, ui } of upgradeButtons) {
    const level = state.levels[id];
    const maxed = isMaxed(state, id);
    drawButton(ui, maxed ? null : nextCost(state, id), maxed ? effect[id](level)
      : level >= (JUMPS[id]?.from ?? Infinity) ? effect[id](level) : `${effect[id](level)} → ${effect[id](level + 1)}`);
  }
  for (const { id, after } of UPGRADES) if (after) {
    const here = isMaxed(state, after);
    buttonOf(id).hidden = !here;
    buttonOf(after).hidden = here;
  }
  for (const { id, jump, bar } of bars) {
    const level = state.levels[id];
    const done = level % jump.every;
    bar.root.hidden = level < jump.from || isMaxed(state, id);
    bar.fill(done / jump.every);
    bar.root.ariaLabel = `${jump.aloud} in ${jump.every - done} ${jump.every - done === 1 ? 'level' : 'levels'}`;
  }
  const unlocked = isUnlocked(state, 'heavy');
  $('balls-open').hidden = !unlocked;
  // The guide was tapped away: it stays as a dot until the next new run.
  const remind = state.guided !== null && state.newRunSeen;
  $('menu-open').classList.toggle('dot', remind);
  $('run-open').classList.toggle('now', remind);
  // A dot when there is a talent to choose; the tree opens from the window with the balls.
  $('balls-open').classList.toggle('dot', talentWaiting(state));
  // Blue, like the shop, when there is a level to buy for a kind in use.
  $('balls-open').classList.toggle('can', KIND_IDS.some((id) => (id === 'normal' ? normalBalls(state) : state[id]) > 0 && canLevelBall(state, id)));
  // The other mix is explained after it was used for the first time.
  const mixes = unlocked && state.awayMet;
  mixButton.hidden = !mixes;
  $('shop').classList.toggle('mixes', mixes);
  const [now, next] = state.mix === 'away' ? ['Away', 'Playing'] : ['Playing', 'Away'];
  setText(mixButton.querySelector('b')!, `${now} mix`);
  setText(mixButton.querySelector('.what')!, `Tap for ${next}`);
  drawBreaker();
  drawStars();
  drawGoals();
  drawSurprise();
  // One announcement at a time, in the order things unlock.
  const balls = isUnlocked(state, 'collector') && !state.collectorSeen && !state.heavySeen ? 'New: two kinds of balls'
    : isUnlocked(state, 'collector') && !state.collectorSeen ? 'New: collector balls'
    : unlocked && !state.heavySeen ? 'New: heavy balls'
    : isUnlocked(state, 'splitter') && !state.splitterSeen ? 'New: splitters'
    : ballLevelsUnlocked(state) && !state.ballLevelsSeen ? 'New: ball levels'
    : mixes && !state.awaySeen ? 'New: away mix' : '';
  if (balls) setText($('new-balls'), balls);
  setText($('new-run'), state.guided === 'slower' ? 'Rooms are getting slow.\nTime for a new run?' : `New run: ×${nextBonus(state)} tokens`);
  setText($('new-goals'), state.runs > 0 ? 'New: goals for this run' : 'New: goals');
  const late = newLate(state);
  if (late) setText($('new-late'), `New: ${late.name}`);
  const news = perkOffer(state) ? 'new-perk' : goalsUnlocked(state) && !state.goals.seen ? 'new-goals' : balls ? 'new-balls'
    : furthestRoom(state) >= STEEL_AFTER && !state.steelSeen ? 'new-steel'
    : breakerUnlocked(state) && !state.breakerSeen ? 'new-breaker'
    : workshopOpen(state) && !state.workshopSeen ? 'new-workshop'
    : late ? 'new-late'
    : starsEarned(state) > 0 && !state.starsSeen ? 'new-stars'
    : state.guided && !state.newRunSeen ? 'new-run'
    : unlocked && talentWaiting(state) && !state.talentsSeen ? 'new-talents' : '';
  for (const id of ['new-perk', 'new-goals', 'new-balls', 'new-steel', 'new-breaker', 'new-late', 'new-workshop', 'new-stars', 'new-run', 'new-talents']) $(id).hidden = id !== news || renderer.zoomedOut;

  const left = Math.ceil(boostTimeLeft(state));
  const full = Math.round(BOOST_SECONDS / boostDrain(state));
  const normal = normalBalls(state);
  const canBoost = normal > 0;
  boostButton.root.classList.toggle('on', boosting);
  // You can always buy it, for the speed or for a goal. But it only lights up when it is a good moment.
  const cost = currentBoostCost(state);
  const pays = boostEarns(state) > cost;
  boostButton.root.classList.toggle('calm', !pays && unlocked && !wantsBoost(state));
  // The bar is full when a boost starts, or when more is added, and empty when it ends.
  // In a game that was just opened, whole boosts are a guess at how much it was.
  if (state.boostSeconds > boostBefore) boostFull = boostFull === 0 ? Math.ceil(state.boostSeconds / BOOST_SECONDS) * BOOST_SECONDS : state.boostSeconds;
  if (!boosting) boostFull = 0;
  boostBefore = state.boostSeconds;
  const dear = boostPriceFactor(state.recentBoosts) > 1.05;
  drawButton(
    boostButton,
    boostFits(state) && canBoost ? cost : null,
    boosting ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left${saving ? ', saving' : dear ? ', price up' : ''}` : !canBoost ? 'Normal balls only'
      : saving ? 'Saving up for this'
      : dear ? `Price up for ${Math.ceil(boostRestLeft(state.recentBoosts) / 60)} min`
      : !pays && unlocked ? 'Costs more than it earns'
      : !unlocked ? `All balls, for ${full} seconds`
      : `${normal} normal ${normal === 1 ? 'ball' : 'balls'}, ${full} s`,
    boosting ? state.boostSeconds / boostFull : undefined,
    canBoost ? 'Max' : '–',
  );
  // A tap also does something when the Buyer can save up for it.
  if (canStillBoost(state)) boostButton.root.setAttribute('aria-disabled', 'false');
}

/** Show and store a state that changed all at once. */
export function refresh(): void {
  renderer.reset(game.state);
  persist();
  drawHud();
}
