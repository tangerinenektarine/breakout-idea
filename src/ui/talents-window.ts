/** The talent tree, in the window with your balls: a tab with a branch for each kind of ball. */
import {
  ballCountAt, BOOST_SECONDS, BREAKTHROUGH, COMPANY_SPEED, EARLY_SPLIT_EVERY, FINDERS_FEE, FIRST_STRIKE, GIANT_DAMAGE, JACKPOT,
  JACKPOT_EVERY, LONG_BOOST, LONG_SPLIT_SECONDS, POWER_HIT, POWER_HIT_EVERY, QUICK_HANDS, RARE_FIND, SHOCKWAVE, SPLIT_SECONDS, STEEL_DRILL,
  STRONG_PAIR, TEAM, TRIPLETS,
} from '../game/balance.ts';
import { normalBalls, SPECIAL, withMix } from '../game/kinds.ts';
import { formatCount, formatDuration } from '../game/numbers.ts';
import { furthestRoom, type GameState, type MixId } from '../game/state.ts';
import {
  type Branch, branchOpen, BRANCHES, canChoose, hasTalent, helpers, mostHelpers, pointsLeft, type Talent, talentCost, type TalentId, TALENTS, talentWaiting, type TeamId, toggleTalent,
} from '../game/talents.ts';
import { milestoneRoom, STEEL_AFTER, zoneOf } from '../game/zones.ts';
import { $, setText } from './dom.ts';
import { game } from './session.ts';

const percent = (part: number) => `${Number((part * 100).toFixed(1))}%`;

const times = (n: number) => (n === 2 ? 'twice' : `${n} times`);

/** "Up to 4 heavy balls help: each makes normal balls hit 6% harder. With your 2: 12%." */
const team = (id: TeamId, who: string, what: (much: string) => string, amount = percent, away = false) => (s: GameState): string => {
  // Those for time away go by the balls that play then.
  const now = helpers(away ? withMix(s, 'away') : s, id);
  const does = `Up to ${mostHelpers(s)} ${who} help: each ${what(amount(TEAM[id]))}.`;
  // Away has talents of its own, so this one would never do anything here.
  if (away && s.mix === 'playing' && s.otherTalents) return `${does} Choose it for Away.`;
  return `${does} ${away || s.mix === 'away' ? 'Away mix' : 'Your balls'}: ${now}, so ${amount(TEAM[id] * now)}.`;
};
const secs = (n: number): string => `${n} s`;

const about: Record<TalentId, (state: GameState) => string> = {
  powerHit: () => `Every ${POWER_HIT_EVERY}th hit is ${times(POWER_HIT)} as hard.`,
  breakthrough: () => `When a normal ball breaks a wall, the next one starts with ${percent(BREAKTHROUGH)} gone.`,
  longBoost: () => `Triple speed lasts ${formatDuration(BOOST_SECONDS * LONG_BOOST)} instead of ${formatDuration(BOOST_SECONDS)}.`,
  company: (s) => {
    const others = Math.max(0, normalBalls(s) - 1);
    return `Each normal ball makes the others ${percent(COMPANY_SPEED)} faster. With your ${normalBalls(s)}: ${percent(COMPANY_SPEED * others)}.`;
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
  longSplit: () => `Splitters stay split for ${LONG_SPLIT_SECONDS} seconds instead of ${SPLIT_SECONDS}.`,
  strongPair: () => `Splitters hit ${percent(STRONG_PAIR - 1)} harder while they are split.`,
  triplets: () => `Splitters become ${TRIPLETS} balls instead of 2. Best while walls break quickly.`,
  earlySplit: () => `Every ${EARLY_SPLIT_EVERY}th hit of a splitter splits it too. Best on tough walls.`,
  opener: team('opener', 'heavy balls', (much) => `makes normal balls hit ${much} harder`),
  sparks: team('sparks', 'splitters', (much) => `makes normal balls hit ${much} harder during Triple speed`),
  cheer: team('cheer', 'normal balls', (much) => `makes heavy balls hit ${much} harder`),
  treasure: team('treasure', 'collectors', (much) => `makes heavy balls find ${much} more gifts while you are away`, percent, true),
  shaker: team('shaker', 'heavy balls', (much) => `makes collectors find ${much} more`),
  lanterns: team('lanterns', 'splitters', (much) => `makes collectors find ${much} more while you are away`, percent, true),
  tailwind: team('tailwind', 'normal balls', (much) => `makes splitters hit ${much} harder`),
  echo: team('echo', 'collectors', (much) => `keeps splitters split ${much} longer`, secs),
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
    if (toggleTalent(game.state, talent.id, mix)) changed();
  });
  return { talent, root, cost, text };
});

let branch: Branch = 'normal';
/** The mix they are chosen for. */
let mix: MixId = 'playing';
let changed = (): void => {};

/** Talents are not shown before the player has met what they are about. After clearing which room is that? 0 when it is now. */
function comesAfter(state: GameState, talent: Talent): number {
  if (hasTalent(state, talent.id)) return 0;
  const room = talent.id === 'steelDrill' ? STEEL_AFTER : talent.helper && talent.helper !== 'normal' ? SPECIAL[talent.helper].unlockRoom : 0;
  return furthestRoom(state) >= room ? 0 : room;
}

/** Why this talent can't be chosen now. Empty when it can, or when it is chosen. */
function missing(state: GameState, talent: Talent): string {
  if (hasTalent(state, talent.id) || canChoose(state, talent)) return '';
  const before = TALENTS.filter((t) => t.branch === talent.branch && t.step === talent.step - 1);
  if (before.length > 0 && !before.some((t) => hasTalent(state, t.id))) return `after ${before.length === 1 ? before[0]!.name : 'the ultimate'}`;
  return `you have ${formatCount(pointsLeft(state))}`;
}

/** Draws the talents of this mix. */
export function drawTalents(shown: MixId): void {
  mix = shown;
  const state = withMix(game.state, mix);
  setText($('talent-points'), `${pointsText(pointsLeft(state))} left.`);
  const next = milestoneRoom(zoneOf(furthestRoom(state)));
  setText($('talent-next'), mix === 'away' && !state.otherTalents ? 'These are the same as for Playing, until you change one.' : `Next one after room ${formatCount(next)}.`);
  if (!branchOpen(state, branch)) branch = 'normal';
  for (const id of BRANCHES) {
    const tab = $(`branch-${id}`);
    tab.hidden = !branchOpen(state, id);
    tab.setAttribute('aria-pressed', String(id === branch));
    // Which kinds have a talent to choose.
    tab.classList.toggle('dot', talentWaiting(state, [id]));
    $(`tree-${id}`).hidden = id !== branch;
  }
  const later = cards.filter(({ talent }) => talent.branch === branch).map(({ talent }) => comesAfter(state, talent)).filter((room) => room > 0);
  $('talents-later').hidden = later.length === 0;
  setText($('talents-later'), `More after room ${Math.min(...later)}.`);
  for (const { branch: of, step, why } of pairs) {
    const both = TALENTS.filter((t) => t.branch === of && t.step === step);
    // When one is chosen, the points in it can go to the other.
    const first = both.some((t) => hasTalent(state, t.id)) ? undefined : both[0];
    const text = first ? missing(state, first) : '';
    setText(why, text && `, ${text.startsWith('you') ? `${pointsText(talentCost(first!))}, ${text}` : text}`);
  }
  for (const { talent, root, cost, text } of cards) {
    root.hidden = comesAfter(state, talent) > 0;
    const chosen = hasTalent(state, talent.id);
    const can = canChoose(state, talent);
    root.setAttribute('aria-pressed', String(chosen));
    root.setAttribute('aria-disabled', String(!chosen && !can));
    root.classList.toggle('open', can);
    // In a pair, the line above both says what is missing.
    const why = talent.step < 3 ? missing(state, talent) : '';
    setText(cost, chosen ? '✓ Chosen' : `${pointsText(talentCost(talent))}${why && `, ${why}`}`);
    setText(text, about[talent.id](state));
  }
}

const element = (tag: string, className: string, text = ''): HTMLElement =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** The two that you choose from, with what is missing for them. */
const pairs: { branch: Branch; step: number; why: HTMLElement }[] = [];

function buildTree(): void {
  for (const branch of BRANCHES) {
    const on = (step: number) => cards.filter(({ talent }) => talent.branch === branch && talent.step === step).map(({ root }) => root);
    const choice = (step: number, title: string) => {
      const [first, second] = on(step);
      const box = element('div', 'ultimate');
      const pair = element('div', '');
      pair.append(first!, second!);
      const heading = element('h3', '', title);
      const why = heading.appendChild(element('span', ''));
      pairs.push({ branch, step, why });
      box.append(heading, pair);
      return box;
    };
    $(`tree-${branch}`).append(...on(1), ...on(2), choice(3, 'Ultimate: choose one'), choice(4, 'Team: choose one'));
  }
}

/** `redraw` is called after every change. */
export function setUpTalents(redraw: () => void): void {
  changed = redraw;
  buildTree();
  for (const id of BRANCHES) {
    $(`branch-${id}`).addEventListener('click', () => {
      branch = id;
      drawTalents(mix);
    });
  }
}
