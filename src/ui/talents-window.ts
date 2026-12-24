/** The window with the talent tree: a tab with a branch for each kind of ball. */
import {
  ballCountAt, BOOST_SECONDS, BREAKTHROUGH, COMPANY_SPEED, FINDERS_FEE, FIRST_STRIKE, GIANT_DAMAGE, JACKPOT, JACKPOT_EVERY,
  LONG_BOOST, POWER_HIT, POWER_HIT_EVERY, QUICK_HANDS, RARE_FIND, SHOCKWAVE, STEEL_DRILL,
} from '../game/balance.ts';
import { normalBalls } from '../game/kinds.ts';
import { formatCount, formatDuration } from '../game/numbers.ts';
import { furthestRoom, type GameState } from '../game/state.ts';
import {
  type Branch, branchOpen, BRANCHES, canChoose, hasTalent, pointsLeft, talentCost, type TalentId, TALENTS, talentWaiting, toggleTalent,
} from '../game/talents.ts';
import { milestoneRoom, zoneOf } from '../game/zones.ts';
import { $, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';

const percent = (part: number) => `${Number((part * 100).toFixed(1))}%`;

const times = (n: number) => (n === 2 ? 'twice' : `${n} times`);

const about: Record<TalentId, (state: GameState) => string> = {
  powerHit: () => `Every ${POWER_HIT_EVERY}th hit is ${times(POWER_HIT)} as hard.`,
  breakthrough: () => `When a normal ball breaks a wall, the next one starts with ${percent(BREAKTHROUGH)} gone.`,
  longBoost: () => `Triple speed lasts ${formatDuration(BOOST_SECONDS * LONG_BOOST)} instead of ${formatDuration(BOOST_SECONDS)}.`,
  company: (s) => {
    const others = Math.max(0, normalBalls(s) - 1);
    return `Each normal ball makes the others ${percent(COMPANY_SPEED)} faster. With your ${others + 1}: ${percent(COMPANY_SPEED * others)}.`;
  },
  firstStrike: () => `Heavy balls hit ${percent(FIRST_STRIKE - 1)} harder while a wall has more than half left.`,
  steelDrill: () => `Heavy balls hit steel ${times(STEEL_DRILL)} as hard.`,
  shockwave: () => `A heavy hit also hurts the opposite wall, with ${percent(SHOCKWAVE)} of its force. Best with many heavy balls.`,
  giant: () => `One heavy ball gets huge and hits ${times(GIANT_DAMAGE)} as hard. Best with few heavy balls.`,
  jackpot: () => `Every ${JACKPOT_EVERY}th hit pays ${times(JACKPOT)} as much.`,
  findersFee: () => `A wall broken by a collector pays ${percent(FINDERS_FEE - 1)} more.`,
  quickHands: () => `Collectors are ${percent(QUICK_HANDS - 1)} faster. Best with many collectors.`,
  rareFind: (s) => {
    const balls = ballCountAt(s.levels.balls);
    return `The fewer collectors, the more their hits pay. With your ${s.collector} of ${balls} balls: ${percent(Math.round(100 * RARE_FIND * (1 - s.collector / balls)) / 100)} more.`;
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

let branch: Branch = 'normal';

function draw(): void {
  const { state } = game;
  setText($('talent-points'), `${pointsText(pointsLeft(state))} to spend`);
  const next = milestoneRoom(zoneOf(furthestRoom(state)));
  setText($('talent-next'), `Clear room ${formatCount(next)} for the next point.`);
  if (!branchOpen(state, branch)) branch = 'normal';
  for (const id of BRANCHES) {
    const tab = $(`branch-${id}`);
    tab.hidden = !branchOpen(state, id);
    tab.setAttribute('aria-pressed', String(id === branch));
    // Which kinds have a talent to choose.
    tab.classList.toggle('dot', talentWaiting(state, [id]));
    $(`tree-${id}`).hidden = id !== branch;
  }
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
  for (const { talent, root } of cards) {
    const tree = $(`tree-${talent.branch}`);
    // The second talent on a step is the other choice.
    if (TALENTS.find((t) => t.branch === talent.branch && t.step === talent.step) !== talent) {
      tree.append(Object.assign(document.createElement('div'), { className: 'or', textContent: 'or' }));
    }
    tree.append(root);
  }
}

export function setUpTalents(): void {
  buildTree();
  for (const id of BRANCHES) {
    $(`branch-${id}`).addEventListener('click', () => {
      branch = id;
      draw();
    });
  }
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

