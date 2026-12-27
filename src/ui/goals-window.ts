/** Goals: the button that shows how it is going, and the window to collect and swap them. */
import { STAR_COST } from '../game/balance.ts';
import { canReplace, collectGoal, fillGoals, goalBonus, goalsUnlocked, isDone, type Metric, metricOf, MOST_OPEN_GOALS, neededOfEach, needsNoNormal, nextStarGoal, type OpenGoal, rewardOf, RUN_GOAL_COUNT, swapGoal, unfinished } from '../game/goals.ts';
import { normalBalls } from '../game/kinds.ts';
import { format, formatCount } from '../game/numbers.ts';
import { nextPerkRoom, perkOffer } from '../game/perks.ts';
import { canUseStars, starsEarned, starsLeft, useStars } from '../game/stars.ts';
import { $, secondTap, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { openPerks } from './perks-window.ts';
import { game, persist, renderer } from './session.ts';
import { hearTap } from './sound.ts';
import { starCount } from './stars-window.ts';

const dialog = $<HTMLDialogElement>('goals');
const button = $('goals-open');
/** New goals for stars: tapped once, and waiting for a second tap. */
const fresh = $('goals-new');
let sure = false;
/** Collect becomes Swap on the next goal: for this long, a tap on Swap is the second one of a double tap. */
const NO_SWAP_MS = 1000;
let collectedAt = -Infinity;
const second = secondTap();

const say: Record<Metric, (n: string, one: boolean) => string> = {
  walls: (n) => `Break ${n} walls`,
  rooms: (n) => `Clear ${n} rooms`,
  buy: (n) => `Buy ${n} upgrades`,
  power: (n) => `Buy Power ${n} times`,
  payout: (n) => `Buy Payout ${n} times`,
  balls: (n) => `Buy ${n} extra balls`,
  level: (n) => `Buy ${n} ball levels`,
  boost: () => 'Use Triple speed',
  gift: (n, one) => (one ? 'Open a gift when one appears' : `Open ${n} gifts as they appear`),
  talent: () => 'Choose a talent',
  breaker: () => 'Get a steel breaker',
  star: () => 'Use a star',
  roomsBoost: (n) => `Clear ${n} rooms during Triple speed`,
  byHeavy: (n) => `Let heavy balls break ${n} walls`,
  byCollector: (n) => `Let collectors break ${n} walls`,
  bySplitter: (n) => `Let splitters break ${n} walls`,
  whileSplit: (n) => `Break ${n} walls while splitters are split`,
  onlyNormal: (n) => `Clear ${n} rooms with only normal balls`,
  onlyHeavy: (n) => `Clear ${n} rooms with only heavy balls`,
  onlyCollector: (n) => `Clear ${n} rooms with only collectors`,
  onlySplitter: (n) => `Clear ${n} rooms with only splitters`,
  twoKinds: (n) => `Clear ${n} rooms with two kinds of balls`,
  threeKinds: (n) => `Clear ${n} rooms with three kinds of balls`,
  fourKinds: (n) => `Clear ${n} rooms with all four kinds of balls`,
  steel: (n) => `Clear ${n} steel rooms`,
  steelBare: (n) => `Clear ${n} steel rooms without a steel breaker`,
  reach: (n) => `Reach room ${n}`,
};
const text = (open: OpenGoal): string => say[metricOf(open)](formatCount(open.goal), open.goal === 1);
const progress = (open: OpenGoal): string => `${formatCount(open.have)} / ${formatCount(open.goal)}`;
const percent = (part: number): string => `${Math.round(part * 100)}%`;

function rewardText(open: OpenGoal): string {
  const { bonus, tokens, star } = rewardOf(game.state, open);
  // Any of these can be the one that gives a star, so the line below says that, and not all of them.
  return `${bonus > 0 ? `+${percent(bonus)} for good` : `${format(tokens, game.state.unit)} tokens${star ? ' and\u00a0★' : ''}${open.run ? ' and a boost' : ''}`}`;
}

/** Why the rooms you clear now do not count for this goal, if the goal itself does not make that clear. */
function paused(open: OpenGoal): string {
  const each = neededOfEach(game.state, metricOf(open));
  if (each > 0) return `needs ${formatCount(each)} or more of each`;
  // A new ball is a normal one, and stops a goal for another kind alone once it has started.
  const normal = normalBalls(game.state);
  return open.have > 0 && needsNoNormal(metricOf(open)) && normal > 0 ? `waits: ${formatCount(normal)} normal ${normal === 1 ? 'ball' : 'balls'} in the room` : '';
}

const cards = Array.from({ length: MOST_OPEN_GOALS }, (_, slot) => {
  const root = document.createElement('div');
  root.className = 'goal';
  root.innerHTML = '<b></b><span class="bar"><span></span></span><small></small><button type="button" class="act"></button>';
  const [name, bar, about, act] = root.children as unknown as [HTMLElement, HTMLElement, HTMLElement, HTMLButtonElement];
  act.addEventListener('click', () => {
    sure = false;
    const open = game.state.goals.open[slot];
    if (!open) return;
    if (isDone(open)) {
      const got = collectGoal(game.state, slot);
      collectedAt = performance.now();
      if (got?.star) renderer.announce('★ You got a star');
      hearTap('milestone');
    } else if (performance.now() - collectedAt < NO_SWAP_MS) return;
    else if (swapGoal(game.state, slot)) hearTap('buy');
    persist();
    drawHud();
    if (open.run && perkOffer(game.state)) openPerks();
  });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.click(); });
  root.addEventListener('click', (e) => {
    if (e.target === act) return;
    const open = game.state.goals.open[slot];
    const to = open && goesTo(open);
    if (!to) return;
    dialog.close();
    $(to).click();
  });
  $('goal-list').append(root);
  return { root, name, fill: bar.firstElementChild as HTMLElement, about, act };
});

/** A second tap this soon after collecting is a double tap, and opens nothing. */
const NO_OPEN_MS = 700;

/** Collects all that are done and shows in the room what they gave. A boost still has to be chosen, so that opens its window. */
function collectAll(): void {
  const { state } = game;
  const done = state.goals.open.flatMap((open, slot) => (isDone(open) ? [slot] : []));
  const got = { bonus: 0, tokens: 0, stars: 0 };
  let boost = false;
  for (const slot of done) {
    boost ||= !!state.goals.open[slot]!.run;
    const reward = collectGoal(state, slot)!;
    got.bonus += reward.bonus;
    got.tokens += reward.tokens;
    if (reward.star) got.stars += 1;
  }
  collectedAt = performance.now();
  renderer.announce(...[
    got.bonus > 0 && `+${percent(got.bonus)} tokens for good`,
    got.tokens > 0 && `+${format(got.tokens, state.unit)} tokens`,
    got.stars > 0 && `★ You got ${got.stars === 1 ? 'a star' : starCount(got.stars)}`,
  ].filter((line) => line !== false));
  hearTap('milestone');
  persist();
  drawHud();
  if (boost && perkOffer(state)) openPerks();
}

/** Some goals are done in another window. A tap on them opens it. */
const ELSEWHERE: Partial<Record<Metric, string>> = { star: 'stars-open', talent: 'talents-open', breaker: 'where' };
const goesTo = (open: OpenGoal): string | undefined => (isDone(open) ? undefined : ELSEWHERE[metricOf(open)]);

/** The one to show in the room: a finished one, or else the one that is furthest. */
const nearest = (list: readonly OpenGoal[]): OpenGoal | undefined =>
  list.reduce<OpenGoal | undefined>((best, g) => (!best || g.have / g.goal > best.have / best.goal ? g : best), undefined);

/** Called for every frame, together with the other numbers. */
export function drawGoals(): void {
  const { state } = game;
  fillGoals(state);
  const { goals } = state;
  const shown = nearest(goals.open);
  button.hidden = !goalsUnlocked(state) || !shown;
  if (!shown) return;
  const waiting = goals.open.filter(isDone).length;
  button.classList.toggle('can', waiting > 0);
  setText(button.querySelector('.name')!, waiting > 1 ? `${waiting} goals done` : waiting === 1 ? `Done: ${text(shown)}` : text(shown));
  setText(button.querySelector('.count')!, waiting > 0 ? 'Collect' : progress(shown));
  setText(button.querySelector('.label')!, waiting > 0 ? 'Collect' : 'Goals');
  setText(button.querySelector('.waiting')!, waiting > 0 ? String(waiting) : '');
  button.querySelector<HTMLElement>('.fill')!.style.transform = `scaleX(${shown.have / shown.goal})`;
  button.ariaLabel = waiting > 0 ? `Goals: ${waiting} done. Collect` : `Goals. ${text(shown)}: ${progress(shown)}`;

  if (!dialog.open) return;
  setText($('goals-bonus'), `+${percent(goalBonus(state) - 1)} tokens`);
  cards.forEach(({ root, name, fill, about, act }, slot) => {
    const open = goals.open[slot];
    root.hidden = !open;
    if (!open) return;
    const done = isDone(open);
    root.classList.toggle('done', done);
    root.classList.toggle('run', !!open.run);
    const to = goesTo(open);
    root.classList.toggle('go', !!to);
    name.role = to ? 'link' : null;
    name.tabIndex = to ? 0 : -1;
    setText(name, text(open));
    fill.style.transform = `scaleX(${open.have / open.goal})`;
    setText(about, `${open.run ? `New run ${goals.runDone + 1}/${RUN_GOAL_COUNT} · ` : ''}${progress(open)} · ${open.double ? 'double: ' : ''}${(!done && paused(open)) || rewardText(open)}`);
    setText(act, done ? 'Collect' : 'Swap');
    const useless = !done && !(goals.swap && canReplace(open));
    act.classList.toggle('off', useless);
    act.disabled = useless;
    act.ariaLabel = `${act.textContent}: ${text(open)}`;
  });
  const can = canUseStars(state, 'newGoals');
  sure &&= can;
  fresh.hidden = starsEarned(state) === 0;
  fresh.classList.toggle('sure', sure);
  fresh.setAttribute('aria-disabled', String(!can));
  setText(fresh, sure ? 'Tap again' : `New goals: ${STAR_COST.newGoals}\u00a0★`);
  const count = unfinished(state);
  const boostRoom = nextPerkRoom(state);
  setText($('goals-swap'), sure ? `${count === 1 ? 'Another goal that gives' : `${count} other goals that give`} double, for ${starCount(STAR_COST.newGoals)}. You have ${starsLeft(state)}.`
    : `${nextStarGoal(state) === goals.done.length + 1 ? `Goal ${goals.done.length + 1} also gives a star. ` : boostRoom !== null ? `Next boost to choose in room ${formatCount(boostRoom)}. ` : ''}${goals.swap ? 'You can swap one goal for free.' : 'Collect a goal, and you can swap one again.'}`);
}

export function setUpGoals(): void {
  const open = () => {
    game.state.goals.seen = true;
    sure = false;
    persist();
    dialog.showModal();
    drawHud();
  };
  button.addEventListener('click', () => {
    const { goals } = game.state;
    // The first time, the window explains what goals are.
    if (goals.seen && goals.open.some(isDone)) collectAll();
    else if (performance.now() - collectedAt > NO_OPEN_MS) open();
  });
  $('new-goals').addEventListener('click', open);
  fresh.addEventListener('click', () => {
    if (!canUseStars(game.state, 'newGoals')) return;
    if (!sure) {
      sure = true;
      second.ask();
    } else if (!second.tooSoon()) {
      useStars(game.state, 'newGoals');
      sure = false;
      hearTap('buy');
      persist();
    }
    drawHud();
  });
  // A line of its own where the screen is tall enough. On small phones a button next to the others, so that the room stays large.
  const tall = window.matchMedia('(min-height: 740px) and (orientation: portrait)');
  const put = () => (tall.matches ? $('stage').before(button) : $('bar').prepend(button));
  tall.addEventListener?.('change', put);
  put();
}
