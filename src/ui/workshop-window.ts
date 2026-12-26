/** The workshop: what keystones buy, for every run from now on. */
import type { ToolId } from '../game/balance.ts';
import { formatCount } from '../game/numbers.ts';
import type { GameState } from '../game/state.ts';
import { buyTool, canBuyTool, fastTrackForce, keystonesLeft, nextToolCost, shortcutRooms, takeShortcut, TOOLS, workshopOpen } from '../game/workshop.ts';
import { $, setText } from './dom.ts';
import { drawHud, refresh } from './hud.ts';
import { game, persist, replaceGame } from './session.ts';
import { hearTap } from './sound.ts';

const dialog = $<HTMLDialogElement>('workshop');

export const stoneCount = (n: number): string => `${formatCount(n)} ${n === 1 ? 'keystone' : 'keystones'}`;

/** What the next level gives and what there is now, or only that at the highest level. */
const about: Record<ToolId, (state: GameState, level: number, more: boolean) => string> = {
  shortcut: (s, n, more) => {
    const room = (level: number) => formatCount(shortcutRooms(s, level) + 1);
    return `Runs start in room ${room(more ? n + 1 : n)}, with upgrades to match.${more && n > 0 ? ` Now: ${room(n)}.` : ''} Skipped rooms give no keystones.`;
  },
  fastTrack: (_s, n) => {
    const percent = (level: number) => `${formatCount(Math.round((fastTrackForce(level) - 1) * 100))}%`;
    return `All balls hit ${percent(n + 1)} harder until near your record.${n > 0 ? ` Now: ${percent(n)}.` : ''}`;
  },
  buyer: (_s, n, more) => (!more ? 'Buys all upgrades and ball levels while you play.'
    : ['Buys Power by itself while you play. Tap Triple speed and it saves up for that.', 'Also buys all other upgrades by itself.', 'Also buys levels for the balls you use.'][n]!),
  thirdBoost: (_s, _n, more) => (more ? 'Choose each boost of a run out of three instead of two.' : 'You choose each boost of a run out of three.'),
};

/** What there was when the window opened: until it closes, everything bought since then can be undone. */
let before: GameState['workshop'] | null = null;
const changed = (): boolean => before !== null && TOOLS.some((id) => game.state.workshop[id] !== before![id]);

function draw(): void {
  const { state } = game;
  setText($('workshop-left'), formatCount(keystonesLeft(state)));
  $('workshop-have').setAttribute('aria-label', `You have ${stoneCount(keystonesLeft(state))}`);
  for (const id of TOOLS) {
    const button = $(`tool-${id}`);
    const level = state.workshop[id];
    const cost = nextToolCost(state, id);
    const can = canBuyTool(state, id);
    button.classList.toggle('open', can);
    button.setAttribute('aria-disabled', String(!can));
    setText(button.querySelector('.level-now')!, level > 0 && id !== 'thirdBoost' ? ` ${formatCount(level)}` : '');
    setText(button.querySelector('.price')!, cost === null ? '✓ Yours' : stoneCount(cost));
    setText(button.querySelector('.text')!, about[id](state, level, cost !== null));
  }
  $('workshop-buying').hidden = state.workshop.buyer === 0;
  setText($('workshop-buying'), state.buying ? 'Buyer: on' : 'Buyer: off');
  $('workshop-buying').setAttribute('aria-pressed', String(state.buying));
  const spent = keystonesLeft(state) < state.keystones;
  $('workshop-back').hidden = !spent;
  setText($('workshop-back'), state.takeBack ? 'Keep my choices' : 'Take all back');
  setText($('workshop-note'), spent && state.takeBack ? 'All keystones come back at your next new run.' : 'What you choose stays, in every run.');
  $('workshop-undo').hidden = !changed();
}

export function openWorkshop(): void {
  if (!workshopOpen(game.state)) return;
  game.state.workshopSeen = true;
  before = { ...game.state.workshop };
  persist();
  draw();
  drawHud();
  if (!dialog.open) dialog.showModal();
}

export function setUpWorkshop(): void {
  const change = (id: string, use: () => boolean | void) => $(id).addEventListener('click', () => {
    if (use() === false) return;
    persist();
    draw();
  });
  for (const id of TOOLS) {
    change(`tool-${id}`, () => {
      if (!buyTool(game.state, id)) return false;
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
  $('workshop-close').addEventListener('click', () => dialog.close());
  // Also when it is closed with the back button. Only now is a shortcut final.
  dialog.addEventListener('close', () => {
    before = null;
    if (takeShortcut(game.state)) replaceGame(game.state);
    refresh();
  });
}
