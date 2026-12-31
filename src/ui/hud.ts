/** The shop, and the numbers around the room. */
import {
  BOOST_SECONDS, boostPriceFactor, boostRestLeft, ballCountAt, damageAt, LATE, LATE_EVERY, lateAt, lnDamageAt, lnPayoutAt, PAYOUT_JUMP, PAYOUT_JUMP_EVERY, payoutAt, speedAt, UPGRADES, type UpgradeId,
} from '../game/balance.ts';
import { goldenHere, goldenTimes } from '../game/golden.ts';
import { goalsUnlocked, wantsBoost } from '../game/goals.ts';
import { isUnlocked, normalBalls, withMix } from '../game/kinds.ts';
import { pickNews } from '../game/news.ts';
import { format, formatCount, formatLn } from '../game/numbers.ts';
import { perkOffer } from '../game/perks.ts';
import { nextBonus } from '../game/runs.ts';
import { ballLevelsUnlocked, boostEarns, canBuyMany, boostFits, buyBoost, buyUpgrade, currentBoostCost, isMaxed, nextCost } from '../game/shop.ts';
import { incomePerSecond } from '../game/sim.ts';
import { furthestRoom, type GameState, roomOf } from '../game/state.ts';
import { boostDrain, boostTimeLeft, pointsWaiting } from '../game/talents.ts';
import { buyByItself, buyerWorks, workshopOpen } from '../game/workshop.ts';
import { isSteel, STEEL_AFTER } from '../game/zones.ts';
import { drawBreaker, showBreaker } from './breaker-window.ts';
import { drawGoals } from './goals-window.ts';
import { $, flash, nextJump, onTapOrHold, setText } from './dom.ts';
import { game, persist, renderer } from './session.ts';
import { hearTap } from './sound.ts';
import { newLate } from './late-window.ts';
import { drawStars, starsUseful } from './stars-window.ts';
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
export const SAY_JUMP_FROM = 10;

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
      holdWaits = false;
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

/** Should the room say that holding buys more? And until when does it. */
let holdWaits = false;
let holdUntil = 0;
const HOLD_HINT_MS = 20_000;
const MANY = 10;
/** Said once, when the player is back and can afford a lot. */
export function sayHold(): void {
  const { state } = game;
  if (state.holdTold || !UPGRADES.some((u) => canBuyMany(state, u.id, MANY))) return;
  holdWaits = true;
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
/** Stands in the place of that button while there are no normal balls. It is lower, so that the room gets the space. */
const noBoost = document.createElement('p');
noBoost.id = 'no-boost';
noBoost.textContent = 'Triple speed needs normal balls';
$('shop').append(noBoost);

/** The fingers on the shop. Nothing there may move under them. */
const fingers = new Set<number>();
$('shop').addEventListener('pointerdown', (e) => fingers.add(e.pointerId));
for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, (e) => fingers.delete(e.pointerId));
window.addEventListener('blur', () => fingers.clear());

/** Shows the button or the line. The room changes size with it, so it waits for an open window or a finger on the shop. */
let boostShown: boolean | null = null;
function showBoost(show: boolean): void {
  if (show === boostShown || (boostShown !== null && (fingers.size > 0 || document.querySelector('dialog[open]')))) return;
  boostShown = show;
  boostButton.root.hidden = !show;
  noBoost.hidden = show;
}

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

/** The line in the room. It waits while a "New:" button is there, so that there is one thing to read. */
function drawHint(news: boolean): void {
  const { state } = game;
  if (holdWaits && !news) {
    holdWaits = false;
    state.holdTold = true;
    holdUntil = performance.now() + HOLD_HINT_MS;
  }
  const hold = performance.now() < holdUntil;
  // Said while the first golden wall stands.
  const gold = !news && !state.goldenSeen && goldenHere(state);
  if (gold) goldShown = true;
  else if (goldShown) state.goldenSeen = true;
  setText($('hint'), hold ? 'Hold to buy more' : gold ? `Golden wall: pays ${formatCount(goldenTimes(state))} times as much` : 'Hits pay tokens. Spend them below.');
  const first = state.runs === 0 && Object.values(state.levels).every((n) => n === 0);
  $('hint').hidden = news || renderer.zoomedOut || (!hold && !gold && !first);
}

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
  for (const { id, ui } of upgradeButtons) {
    const level = state.levels[id];
    const maxed = isMaxed(state, id);
    drawButton(ui, maxed ? null : nextCost(state, id), maxed ? effect[id](level)
      : level >= (JUMPS[id]?.from ?? Infinity) ? effect[id](level) : `${effect[id](level)} → ${effect[id](level + 1)}`);
  }
  const normal = normalBalls(state);
  const canBoost = normal > 0;
  // Smash only helps normal balls. Without them it can still be bought, but it does not light up.
  if (!canBoost) buttonOf('boostHits').classList.remove('can');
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
  // Changes to the other mix, once the player has read about it. It names the one in use.
  const swap = $('swap');
  const inUse = state.mix === 'away' ? 'Away' : 'Playing';
  swap.hidden = !unlocked || !state.awaySeen;
  swap.classList.toggle('away', state.mix === 'away');
  setText(swap.querySelector('.label')!, inUse);
  const label = `${inUse} is in use. Change to ${state.mix === 'away' ? 'Playing' : 'Away'}`;
  if (swap.ariaLabel !== label) swap.ariaLabel = label;
  // Only a number on a button says that something waits. That a ball level can be bought is almost always true, so it is no news.
  const points = unlocked ? pointsWaiting(state) : 0;
  setText($('balls-open').querySelector('.waiting')!, points > 0 ? String(points) : '');
  // The other mix is explained after it was used for the first time.
  const mixes = unlocked && state.awayMet;
  drawBreaker();
  drawStars();
  drawGoals();
  drawSurprise();
  const bar = $('bar');
  const windows = [...bar.children].filter((button) => !(button as HTMLElement).hidden);
  bar.hidden = windows.length === 0;
  bar.classList.toggle('solo', windows.length === 1 && windows[0]!.id === 'goals-open');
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
  const steelNews = furthestRoom(state) >= STEEL_AFTER && !state.steelSeen;
  const inSteel = isSteel(roomOf(state));
  const waiting: [button: string, waits: boolean, which?: string][] = [
    ['new-perk', perkOffer(state) !== null],
    // What slows the player down right now goes before other news.
    ['new-steel', steelNews && inSteel],
    ['new-goals', goalsUnlocked(state) && !state.goals.seen],
    ['new-balls', balls !== '', balls],
    ['new-steel', steelNews && !inSteel],
    ['new-breaker', !state.breakerSeen && showBreaker(state)],
    ['new-workshop', workshopOpen(state) && !state.workshopSeen],
    ['new-late', late !== null],
    // Only when there is something to use one for.
    ['new-stars', !state.starsSeen && starsUseful(state)],
    ['new-run', state.guided !== null && !state.newRunSeen],
    ['new-talents', points > 0 && !state.talentsSeen],
  ];
  const name = ([button, , which]: (typeof waiting)[number]): string => which ?? button;
  const news = pickNews(state, waiting.filter(([, waits]) => waits).map(name));
  for (const id of new Set(waiting.map(([button]) => button))) {
    $(id).hidden = renderer.zoomedOut || !waiting.some((each) => each[0] === id && each[1] && name(each) === news);
  }
  drawHint(news !== '');

  const left = Math.ceil(boostTimeLeft(state));
  const full = Math.round(BOOST_SECONDS / boostDrain(state));
  // When the other mix brings it back, its place stays, so that the button that swaps them does not move away from the finger.
  const other = state.mix === 'away' ? 'playing' : 'away';
  showBoost(canBoost || boosting || (state.awaySeen && normalBalls(withMix(state, other)) > 0));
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
