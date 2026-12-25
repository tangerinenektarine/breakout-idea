/** The boosts of this run: the window to choose one of two, and to look up those you have. */
import {
  MILESTONE_PERK, OFFLINE_CAP_SECONDS, PERK_AWAY_SECONDS, PERK_DISCOUNT, PERK_FORCE, PERK_GIFT, PERK_KIND, PERK_PAY, PERK_STEEL, PERK_TRIPLE,
} from '../game/balance.ts';
import { choosePerk, type PerkId, perkOffer, perksWaiting } from '../game/perks.ts';
import { $, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';
import { hearTap } from './sound.ts';

const more = (times: number): string => `${Math.round((times - 1) * 100)}%`;
const hours = (seconds: number): string => String(seconds / 3600);
const about: Record<PerkId, [name: string, text: string]> = {
  heavy: ['Heavier balls', `Heavy balls hit ${more(PERK_KIND)} harder.`],
  collector: ['Better finds', `Hits by collectors pay ${more(PERK_KIND)} more.`],
  cheapTriple: ['Cheap Triple speed', `Triple speed costs ${Math.round((1 - PERK_TRIPLE) * 100)}% less.`],
  longDay: ['Long nights', `Every time away counts for up to ${hours(PERK_AWAY_SECONDS)} hours instead of ${hours(OFFLINE_CAP_SECONDS)}.`],
  force: ['Strong team', `All balls hit ${more(PERK_FORCE)} harder.`],
  discount: ['Discount', `Upgrades and ball levels cost ${Math.round((1 - PERK_DISCOUNT) * 100)}% less.`],
  normal: ['Harder normal balls', `Normal balls hit ${more(PERK_KIND)} harder.`],
  splitter: ['Harder splitters', `Splitters hit ${more(PERK_KIND)} harder.`],
  steel: ['Soft steel', `All balls hit steel ${PERK_STEEL === 2 ? 'twice' : `${PERK_STEEL} times`} as hard.`],
  milestones: ['Big milestones', `The bonus for a milestone room is ${MILESTONE_PERK} times as large.`],
  gifts: ['Full gifts', `Gifts hold ${PERK_GIFT} times as many tokens.`],
  pay: ['Better pay', `You earn ${more(PERK_PAY)} more tokens.`],
};

/** Taps this soon after the choice appears may be the second one of a double tap. */
const READ_MS = 800;
let shownAt = 0;

const dialog = $<HTMLDialogElement>('perks');
const cards = [0, 1].map((slot) => {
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

function draw(): void {
  const { state } = game;
  const offer = perkOffer(state);
  const waiting = perksWaiting(state);
  shownAt = performance.now();
  setText($('perks-title'), offer ? 'Choose a boost' : 'Boosts of this run');
  setText($('perks-what'), offer ? `It works until your next new run.${waiting > 1 ? ` You can choose ${waiting}, one after another.` : ''}`
    : state.perks.length > 0 ? 'They work until your next new run.' : 'Every goal of this run lets you choose one of two. Look for the green edge in the goals window.');
  $('perks-choice').hidden = !offer;
  offer?.forEach((id, slot) => {
    const [name, text] = cards[slot]!.children as unknown as [HTMLElement, HTMLElement];
    setText(name, about[id][0]);
    setText(text, about[id][1]);
  });
  $('perks-have').hidden = state.perks.length === 0;
  $('perks-have').replaceChildren(...state.perks.map((id) => {
    const line = document.createElement('li');
    line.append(Object.assign(document.createElement('b'), { textContent: `${about[id][0]}:` }), ` ${about[id][1]}`);
    return line;
  }));
  setText($('perks-close'), offer ? 'Choose later' : 'Close');
}

export function openPerks(): void {
  draw();
  if (!dialog.open) dialog.showModal();
}

export function setUpPerks(): void {
  $('new-perk').addEventListener('click', openPerks);
  $('perks-open').addEventListener('click', () => {
    $<HTMLDialogElement>('menu').close();
    openPerks();
  });
  $('perks-close').addEventListener('click', () => dialog.close());
}
