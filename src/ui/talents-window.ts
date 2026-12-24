/** The window with the talent tree. For now it has one branch, for normal balls. */
import {
  BOOST_SECONDS, BREAKTHROUGH, COMPANY_SPEED, LONG_BOOST, POWER_HIT, POWER_HIT_EVERY,
} from '../game/balance.ts';
import { normalBalls } from '../game/kinds.ts';
import { formatCount, formatDuration } from '../game/numbers.ts';
import { furthestRoom, type GameState } from '../game/state.ts';
import {
  canChoose, hasTalent, pointsLeft, talentCost, type TalentId, TALENTS, toggleTalent,
} from '../game/talents.ts';
import { milestoneRoom, zoneOf } from '../game/zones.ts';
import { $, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';

const percent = (part: number) => `${Number((part * 100).toFixed(1))}%`;

const about: Record<TalentId, (state: GameState) => string> = {
  powerHit: () => `Every ${POWER_HIT_EVERY}th hit is ${POWER_HIT === 2 ? 'twice' : `${POWER_HIT} times`} as hard.`,
  breakthrough: () => `When a normal ball breaks a wall, the next one starts with ${percent(BREAKTHROUGH)} gone.`,
  longBoost: () => `Triple speed lasts ${formatDuration(BOOST_SECONDS * LONG_BOOST)} instead of ${formatDuration(BOOST_SECONDS)}.`,
  company: (s) => {
    const others = Math.max(0, normalBalls(s) - 1);
    return `Each normal ball makes the others ${percent(COMPANY_SPEED)} faster. With your ${others + 1}: ${percent(COMPANY_SPEED * others)}.`;
  },
};

const pointsText = (n: number): string => `${n} ${n === 1 ? 'point' : 'points'}`;

const cards = TALENTS.map((talent) => {
  const root = document.createElement('button');
  root.type = 'button';
  root.id = `talent-${talent.id}`;
  root.className = 'talent';
  const [name, cost, text] = ['b', 'span', 'span'].map((tag) => root.appendChild(document.createElement(tag))) as [HTMLElement, HTMLElement, HTMLElement];
  name.textContent = talent.name;
  cost.className = 'price';
  text.className = 'text';
  root.addEventListener('click', () => {
    if (!toggleTalent(game.state, talent.id)) return;
    persist();
    draw();
    drawHud();
  });
  return { talent, root, cost, text };
});

function draw(): void {
  const { state } = game;
  setText($('talent-points'), `${pointsText(pointsLeft(state))} to spend`);
  const next = milestoneRoom(zoneOf(furthestRoom(state)));
  setText($('talent-next'), `Clear room ${formatCount(next)} for the next point.`);
  for (const { talent, root, cost, text } of cards) {
    const chosen = hasTalent(state, talent.id);
    const can = canChoose(state, talent);
    root.setAttribute('aria-pressed', String(chosen));
    root.setAttribute('aria-disabled', String(!chosen && !can));
    root.classList.toggle('open', can);
    setText(cost, chosen ? '✓ Chosen' : pointsText(talentCost(talent)));
    setText(text, about[talent.id](state));
  }
}

function buildTree(): void {
  const byStep = new Map<number, typeof cards>();
  for (const card of cards) byStep.set(card.talent.step, [...(byStep.get(card.talent.step) ?? []), card]);
  for (const step of byStep.values()) {
    step.forEach(({ root }, i) => {
      if (i > 0) $('talent-tree').append(Object.assign(document.createElement('div'), { className: 'or', textContent: 'or' }));
      $('talent-tree').append(root);
    });
  }
}

export function setUpTalents(): void {
  buildTree();
  const dialog = $<HTMLDialogElement>('talents');
  const open = () => {
    game.state.talentsSeen = true;
    persist();
    draw();
    drawHud();
    $<HTMLDialogElement>('balls').close();
    dialog.showModal();
  };
  $('new-talents').addEventListener('click', open);
  $('talents-open').addEventListener('click', open);
  $('talents-close').addEventListener('click', () => dialog.close());
}

