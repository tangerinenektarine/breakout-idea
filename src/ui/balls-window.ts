/** The window where you choose your kinds of balls. */
import { ballCountAt } from '../game/balance.ts';
import { isUnlocked, normalBalls, setKind, SPECIALS, type Special } from '../game/kinds.ts';
import { format, formatDuration } from '../game/numbers.ts';
import { incomePerSecond, secondsPerRoom } from '../game/sim.ts';
import { pointsLeft, talentWaiting } from '../game/talents.ts';
import { $, setText } from './dom.ts';
import { chooseMix, drawHud } from './hud.ts';
import { game, persist } from './session.ts';

const slider = (id: Special) => $<HTMLInputElement>(id);
const drawChoice = () => {
  const { state } = game;
  for (const id of ['playing', 'away'] as const) $(`use-${id}`).setAttribute('aria-pressed', String(state.mix === id));
  setText($('normal-count'), String(normalBalls(state)));
  for (const id of SPECIALS) {
    $(`${id}-row`).hidden = !isUnlocked(state, id);
    slider(id).max = String(ballCountAt(state.levels.balls));
    slider(id).value = String(state[id]);
    setText($(`${id}-count`), String(state[id]));
  }
  setText($('talents-open'), talentWaiting(state) ? `Talents (${pointsLeft(state)})` : 'Talents');
  for (const boosted of [false, true]) {
    const end = boosted ? '-boosted' : '';
    const time = secondsPerRoom(state, boosted);
    // The away mix is for when the game is closed, so without the bonus for playing.
    const income = incomePerSecond(state, boosted, state.mix === 'playing');
    setText($(`mix-income${end}`), income < 10 ? income.toFixed(1) : format(income));
    setText($(`mix-room${end}`), time < 86400 ? formatDuration(Math.max(1, time)) : 'over a day');
  }
};
const openBalls = () => {
  const { state } = game;
  if (isUnlocked(state, 'heavy')) state.heavySeen = true;
  if (isUnlocked(state, 'collector')) state.collectorSeen = true;
  if (isUnlocked(state, 'splitter')) state.splitterSeen = true;
  drawChoice();
  drawHud();
  $<HTMLDialogElement>('balls').showModal();
};

export function setUpBalls(): void {
  $('balls-open').addEventListener('click', openBalls);
  $('new-balls').addEventListener('click', openBalls);
  for (const id of SPECIALS) {
    slider(id).addEventListener('input', () => {
      setKind(game.state, id, Number(slider(id).value));
      drawChoice();
      drawHud();
    });
  }
  for (const id of ['playing', 'away'] as const) {
    $(`use-${id}`).addEventListener('click', () => {
      chooseMix(id);
      drawChoice();
    });
  }
  $('balls-close').addEventListener('click', () => $<HTMLDialogElement>('balls').close());
  $('balls').addEventListener('close', () => persist());
}
