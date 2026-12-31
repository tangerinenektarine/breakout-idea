/** The workshop: what keystones buy, for every run from now on. */
import { DEEP, GOLDEN, HUNTERS, LONG_AWAY_SECONDS, PURE_GOLD, TEAM_HELPERS, type ToolId, VEINS, WORKSHOP } from '../game/balance.ts';
import { formatCount } from '../game/numbers.ts';
import { awayCap } from '../game/perks.ts';
import { furthestRoom, type GameState, roomOf } from '../game/state.ts';
import { buyTool, canBuyTool, fastTrackForce, keystonesLeft, nextToolCost, nextToolLevel, SHELVES, type Shelf, shortcutPassed, shortcutRooms, softForce, strongForce, takeShortcut, TOOLS, workshopOpen } from '../game/workshop.ts';
import { $, nudge, setText } from './dom.ts';
import { drawHud, refresh } from './hud.ts';
import { game, persist, replaceGame } from './session.ts';
import { hearTap } from './sound.ts';
import { stayWhile } from './windows.ts';

const dialog = $<HTMLDialogElement>('workshop');

export const stoneCount = (n: number): string => `${formatCount(n)} ${n === 1 ? 'keystone' : 'keystones'}`;

const percent = (times: number): string => `${formatCount(Math.round((times - 1) * 100))}%`;

/** What the next level gives and what there is now, or only that at the highest level. */
const about: Record<ToolId, (state: GameState, level: number, more: boolean) => string> = {
  shortcut: (s, n, more) => {
    const room = (level: number) => formatCount(shortcutRooms(s, level) + 1);
    const now = n > 0 ? ` Now: ${room(n)}.` : '';
    if (more && shortcutPassed(s)) return `You are past every room it can skip to. You can buy it at the start of your next run.${now}`;
    const to = more ? nextToolLevel(s, 'shortcut') : n;
    return `Runs start in room ${room(to)}${to > n + 1 ? ` (${to - n} levels at once)` : ''}, with matching upgrades.${more ? now : ''} Skipped rooms give no keystones.${more ? ' You go there when you close this.' : ''}`;
  },
  fastTrack: (_s, n) => `All balls hit ${percent(fastTrackForce(n + 1))} harder until near your record.${n > 0 ? ` Now: ${percent(fastTrackForce(n))}.` : ''}`,
  buyer: (_s, n, more) => (!more ? 'Buys all upgrades and ball levels while you play.'
    : ['Buys Power by itself while you play. Tap Triple speed and it saves up for that.', 'Also buys all other upgrades by itself.', 'Also buys levels for the balls you use.'][n]!),
  veins: (_s, n, more) => `One in every ${GOLDEN.every - VEINS * (more ? n + 1 : n)} rooms has a golden wall.${more ? ` Now: one in ${GOLDEN.every - VEINS * n}.` : ''}`,
  pureGold: (_s, n) => `Golden walls pay ${formatCount(GOLDEN.pay + PURE_GOLD * (n + 1))} times as much. Now: ${formatCount(GOLDEN.pay + PURE_GOLD * n)} times.`,
  strong: (_s, n) => `All balls hit ${percent(strongForce(n + 1))} harder.${n > 0 ? ` Now: ${percent(strongForce(n))}.` : ''}`,
  helper: (_s, _n, more) => (more ? `Team talents count up to ${TEAM_HELPERS + 1} helpers instead of ${TEAM_HELPERS}.` : `Team talents count up to ${TEAM_HELPERS + 1} helpers.`),
  nightBuyer: (_s, n, more) => `Spends your tokens ${n + (more ? 1 : 0) === 1 ? 'once' : `${n + (more ? 1 : 0)} times`} while you are away for an hour or more.${more && n > 0 ? ` Now: ${n === 1 ? 'once' : `${n} times`}.` : ''}`,
  nights: (s, _n, more) => (more && awayCap(s) < LONG_AWAY_SECONDS ? `Every time away counts for an hour longer. Now: up to ${awayCap(s) / 3600} hours.` : `Every time away counts for up to ${awayCap(s) / 3600} hours.`),
  hunters: (_s, n, more) => `Heavy balls bring ${percent(1 + HUNTERS * (more ? n + 1 : n))} more gifts while you are away.${more && n > 0 ? ` Now: ${percent(1 + HUNTERS * n)}.` : ''}`,
  deep: (s, n, more) => {
    const at = (level: number) => percent(softForce(level, furthestRoom(s)));
    return `After room ${DEEP.from}, walls get tougher more slowly. In your record room: like hitting ${at(more ? n + 1 : n)} harder.${more && n > 0 ? ` Now: ${at(n)}.` : ''}`;
  },
  thirdBoost: (_s, _n, more) => (more ? 'Choose each boost of a run out of three instead of two.' : 'You choose each boost of a run out of three.'),
};

/** What there was when the window opened: until it closes, everything bought since then can be undone. */
let before: GameState['workshop'] | null = null;
const changed = (): boolean => before !== null && TOOLS.some((id) => game.state.workshop[id] !== before![id]);

/** The balls play on behind the window. When they get past a shortcut that is not final yet, its keystones come back. */
function returnPassed(): void {
  const { state } = game;
  if (!before || state.workshop.shortcut <= before.shortcut || shortcutRooms(state) > roomOf(state)) return;
  state.workshop.shortcut = before.shortcut;
  persist();
}

/** After buying something, a tap on any tool this soon is the second one of a double tap. Cards may have moved, so it can land on another. */
const DOUBLE_TAP_MS = 500;
let boughtAt = -Infinity;

/** The line at the top. It says what closing does, before it is done. */
function note(state: GameState, spent: boolean): string {
  const back = spent && state.takeBack;
  if (changed()) {
    const goes = shortcutRooms(state) > roomOf(state) ? ` You go to room ${formatCount(shortcutRooms(state) + 1)}.` : '';
    return `Final when you close this.${goes || (back ? ' All come back at your next new run.' : '')}`;
  }
  return back ? 'All keystones come back at your next new run.' : 'What you choose stays, in every run.';
}

const shelves = Object.keys(SHELVES) as Shelf[];
/** The level, and the highest one where there is an end to it. */
function levelText(id: ToolId, level: number): string {
  const most = WORKSHOP[id].maxLevel;
  if (most === 1) return '';
  return most <= 100 ? ` ${level}/${most}` : level > 0 ? ` ${formatCount(level)}` : '';
}

let shelf: Shelf = 'runs';
const NAMES: Record<ToolId, string> = {
  shortcut: 'Shortcut', fastTrack: 'Fast track', buyer: 'Buyer', thirdBoost: 'Third choice', veins: 'Gold veins', pureGold: 'Pure gold',
  strong: 'Strong balls', helper: 'Fifth helper', nightBuyer: 'Night buyer', nights: 'Longer nights', hunters: 'Gift hunters', deep: 'Soft walls',
};

function build(): void {
  // All tabs lie on top of each other, so that the window is as high as the fullest one and stays still.
  for (const each of shelves) for (const id of SHELVES[each]) {
    const root = Object.assign(document.createElement('button'), { type: 'button', id: `tool-${id}`, className: 'talent' });
    const name = root.appendChild(document.createElement('b'));
    name.append(NAMES[id], Object.assign(document.createElement('span'), { className: 'level-now' }));
    for (const className of ['price', 'text']) root.append(Object.assign(document.createElement('span'), { className }));
    $(`tools-${each}`).append(root);
  }
}

function draw(): void {
  returnPassed();
  const { state } = game;
  setText($('workshop-left'), formatCount(keystonesLeft(state)));
  $('workshop-have').setAttribute('aria-label', `You have ${stoneCount(keystonesLeft(state))}`);
  for (const each of shelves) {
    const tab = $(`shelf-${each}`);
    tab.setAttribute('aria-pressed', String(each === shelf));
    // Where there is something to buy.
    tab.classList.toggle('dot', SHELVES[each].some((id) => canBuyTool(state, id)));
    $(`tools-${each}`).classList.toggle('away', each !== shelf);
  }
  for (const id of TOOLS) {
    const button = $(`tool-${id}`);
    const level = state.workshop[id];
    const cost = nextToolCost(state, id);
    const can = canBuyTool(state, id);
    button.classList.toggle('open', can);
    button.setAttribute('aria-disabled', String(!can));
    setText(button.querySelector('.level-now')!, levelText(id, level));
    setText(button.querySelector('.price')!, cost === null ? '✓ Yours' : stoneCount(cost));
    setText(button.querySelector('.text')!, about[id](state, level, cost !== null));
  }
  $('workshop-buying').hidden = !(shelf === 'help' && state.workshop.buyer + state.workshop.nightBuyer > 0);
  setText($('workshop-buying'), state.buying ? 'Buying: on' : 'Buying: off');
  $('workshop-buying').setAttribute('aria-pressed', String(state.buying));
  const spent = keystonesLeft(state) < state.keystones;
  $('workshop-back').hidden = !spent;
  setText($('workshop-back'), state.takeBack ? 'Keep my choices' : 'Take all back');
  setText($('workshop-note'), note(state, spent));
  $('workshop-undo').hidden = !changed();
}

export function openWorkshop(): void {
  if (!workshopOpen(game.state)) return;
  game.state.workshopSeen = true;
  before = { ...game.state.workshop };
  persist();
  draw();
  drawHud();
  if (dialog.open) return;
  dialog.showModal();
  // The balls play on behind the window, and can get past the room where a shortcut ends.
  const timer = window.setInterval(draw, 250);
  dialog.addEventListener('close', () => window.clearInterval(timer), { once: true });
}

export function setUpWorkshop(): void {
  const change = (id: string, use: () => boolean | void) => $(id).addEventListener('click', () => {
    if (use() === false) return;
    persist();
    draw();
  });
  build();
  for (const each of shelves) change(`shelf-${each}`, () => { shelf = each; });
  for (const id of TOOLS) {
    change(`tool-${id}`, () => {
      if (performance.now() - boughtAt < DOUBLE_TAP_MS || !buyTool(game.state, id)) return false;
      boughtAt = performance.now();
      hearTap('buy');
      return true;
    });
  }
  change('workshop-undo', () => { if (before) game.state.workshop = { ...before }; });
  change('workshop-buying', () => { game.state.buying = !game.state.buying; });
  change('workshop-back', () => { game.state.takeBack = !game.state.takeBack; });
  $('new-workshop').addEventListener('click', openWorkshop);
  $('workshop-open').addEventListener('click', () => {
    $<HTMLDialogElement>('menu').close();
    openWorkshop();
  });
  // Closing makes the choices final.
  stayWhile('workshop', changed, () => nudge($('workshop-line')));
  // Also when it is closed with the back button. Only now is a shortcut final.
  dialog.addEventListener('close', () => {
    returnPassed();
    before = null;
    boughtAt = -Infinity;
    if (takeShortcut(game.state)) replaceGame(game.state);
    refresh();
  });
}
