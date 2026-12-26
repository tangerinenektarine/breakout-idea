/** The boosts of this run: the window to choose one of two, and to look up those you have. */
import { OFFLINE_CAP_SECONDS, PERK_GIFT_OFTEN, PERK_ROOMS, STAR_SWAP_BOOST } from '../game/balance.ts';
import { formatCount } from '../game/numbers.ts';
import { RUN_GOAL_COUNT } from '../game/goals.ts';
import { choosePerk, longer, nextPerkRoom, PERK_EFFECT, perkCount, type PerkId, perkOffer, perksWaiting } from '../game/perks.ts';
import { swapBoost } from '../game/stars.ts';
import { $, secondTap, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';
import { hearTap } from './sound.ts';
import { stayWhile } from './windows.ts';

const hours = (seconds: number): string => String(seconds / 3600);
/** The name, and what it does, with the effect as "50%" or "2 times" and as the number itself. */
const about: Record<PerkId, [name: string, text: (percent: string, times: string, effect: number) => string]> = {
  heavy: ['Heavier balls', (p) => `Heavy balls hit ${p} harder.`],
  collector: ['Better finds', (p) => `Hits by collectors pay ${p} more.`],
  cheapTriple: ['Cheap Triple speed', (p) => `Triple speed costs ${p} less.`],
  longDay: ['Long nights', (_p, _t, cap) => `Every time away counts for up to ${hours(longer(game.state, cap))} hours instead of ${hours(longer(game.state, OFFLINE_CAP_SECONDS))}.`],
  force: ['Strong team', (p) => `All balls hit ${p} harder.`],
  discount: ['Discount', (p) => `Upgrades and ball levels cost ${p} less.`],
  normal: ['Harder normal balls', (p) => `Normal balls hit ${p} harder.`],
  splitter: ['Harder splitters', (p) => `Splitters hit ${p} harder.`],
  steel: ['Soft steel', (_p, t) => `All balls hit steel ${t} as hard.`],
  milestones: ['Big milestones', (_p, t) => `The bonus for a milestone room is ${t} as large.`],
  gifts: ['More gifts', (_p, t) => `Gifts appear ${PERK_GIFT_OFTEN === 2 ? 'twice' : `${PERK_GIFT_OFTEN} times`} as often, and all gifts hold ${t} as many tokens.`],
  pay: ['Better pay', (p) => `You earn ${p} more tokens.`],
};
/** What it does once it has been chosen this often. */
function effectText(id: PerkId, n: number): string {
  const effect = PERK_EFFECT[id](n);
  return about[id][1](`${Math.round(Math.abs(effect - 1) * 100)}%`, effect === 2 ? 'twice' : `${Number(effect.toFixed(1))} times`, effect);
}

/** Only the number, for next to the text above. */
function nowText(id: PerkId, n: number): string {
  const effect = PERK_EFFECT[id](n);
  if (id === 'longDay') return `${hours(longer(game.state, effect))} hours`;
  return id === 'steel' || id === 'milestones' || id === 'gifts' ? `${Number(effect.toFixed(1))} times` : `${Math.round(Math.abs(effect - 1) * 100)}%`;
}

/** Taps this soon after the choice appears may be the second one of a double tap. */
const READ_MS = 800;
let shownAt = 0;

const dialog = $<HTMLDialogElement>('perks');
const cards = [0, 1, 2].map((slot) => {
  const root = $(`perk-${slot}`);
  root.addEventListener('click', () => {
    const id = perkOffer(game.state)?.[slot];
    if (!id || performance.now() - shownAt < READ_MS || !choosePerk(game.state, id)) return;
    hearTap('milestone');
    persist();
    drawHud();
    if (perkOffer(game.state)) draw();
    else dialog.close();
  });
  return root;
});

/** Is the window open to give up a boost, and which one was tapped once? */
let swapping = false;
let sure: PerkId | null = null;
const second = secondTap();

function drawSwap(): void {
  $('perks-swap').replaceChildren(...[...new Set(game.state.perks)].map((id) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: `talent${sure === id ? ' sure' : ''}` });
    button.append(Object.assign(document.createElement('b'), { textContent: about[id][0] }),
      Object.assign(document.createElement('span'), { className: 'text', textContent: sure === id ? `Tap again to give this up for ${STAR_SWAP_BOOST} stars.` : effectText(id, perkCount(game.state, id)) }));
    button.addEventListener('click', () => {
      if (sure !== id) {
        sure = id;
        second.ask();
      } else {
        if (second.tooSoon() || !swapBoost(game.state, id)) return;
        swapping = false;
        hearTap('buy');
        persist();
        drawHud();
      }
      draw();
    });
    return button;
  }));
}

function draw(): void {
  const { state } = game;
  const offer = perkOffer(state);
  const waiting = perksWaiting(state);
  shownAt = performance.now();
  setText($('perks-title'), offer ? 'Choose a boost' : 'Boosts of this run');
  setText($('perks-what'), offer ? `It works until your next new run.${waiting > 1 ? ` You can choose ${waiting}, one after another.` : ''}`
    : state.perks.length > 0 ? 'They work until your next new run.' : `You choose one of ${state.workshop.thirdBoost ? 'three' : 'two'} each time. Look for the goal with the green edge.`);
  $('perks-swap').hidden = !swapping;
  const next = nextPerkRoom(state);
  $('perks-next').hidden = !!offer || swapping;
  setText($('perks-next'), next !== null ? `The next one comes in room ${formatCount(next)}.`
    : state.goals.runDone < RUN_GOAL_COUNT ? `${RUN_GOAL_COUNT - state.goals.runDone === 1 ? 'The last goal of this run gives one' : `The next ${RUN_GOAL_COUNT - state.goals.runDone} goals of this run give one each`}. After that, every ${PERK_ROOMS} rooms past your old record do.`
    : 'You have them all. A new run gives new ones.');
  $('perks-choice').hidden = !offer;
  $('perk-2').hidden = $('perk-or').hidden = offer?.length !== 3;
  offer?.forEach((id, slot) => {
    const [name, text] = cards[slot]!.children as unknown as [HTMLElement, HTMLElement];
    // Chosen again, it adds to the one you have.
    const have = perkCount(state, id);
    setText(name, have > 0 ? `${about[id][0]}, again` : about[id][0]);
    setText(text, `${effectText(id, have + 1)}${have > 0 ? ` Now: ${nowText(id, have)}.` : ''}`);
  });
  // A long list does not fit next to a choice, and that says what you have of those two.
  $('perks-have').hidden = swapping || state.perks.length === 0 || (!!offer && state.perks.length > 2);
  $('perks-have').replaceChildren(...[...new Set(state.perks)].map((id) => {
    const line = document.createElement('li');
    line.append(Object.assign(document.createElement('b'), { textContent: `${about[id][0]}:` }), ` ${effectText(id, perkCount(state, id))}`);
    return line;
  }));
  $('perks-later').hidden = !offer;
  if (!swapping) return;
  setText($('perks-title'), 'Give up a boost');
  setText($('perks-what'), 'Which one? After that you choose again.');
  drawSwap();
}

/** To give up one boost for stars and choose another. */
export function openSwap(): void {
  swapping = true;
  sure = null;
  draw();
  dialog.showModal();
}

export function openPerks(): void {
  swapping = false;
  draw();
  if (!dialog.open) dialog.showModal();
}

export function setUpPerks(): void {
  $('new-perk').addEventListener('click', openPerks);
  $('perks-open').addEventListener('click', () => {
    $<HTMLDialogElement>('menu').close();
    openPerks();
  });
  $('perks-later').addEventListener('click', () => dialog.close());
  stayWhile('perks', () => perkOffer(game.state) !== null);
}
