/** The window where you choose your kinds of balls. */
import { ballCountAt, JUMP_EVERY } from '../game/balance.ts';
import { isUnlocked, KIND_IDS, type KindId, normalBalls, setKind, SPECIALS, type Special } from '../game/kinds.ts';
import { format, formatDuration } from '../game/numbers.ts';
import { ballLevelsUnlocked, canLevelBall, levelBall, nextBallLevelCost } from '../game/shop.ts';
import { incomePerSecond, secondsPerRoom } from '../game/sim.ts';
import { pointsLeft, talentWaiting } from '../game/talents.ts';
import { $, onTapOrHold, setText } from './dom.ts';
import { chooseMix, drawHud } from './hud.ts';
import { game, persist } from './session.ts';
import { hearTap } from './sound.ts';

const slider = (id: Special) => $<HTMLInputElement>(id);
const NAMES: Record<KindId, string> = { normal: 'Normal', heavy: 'Heavy', collector: 'Collector', splitter: 'Splitter' };
const levelButton = (id: KindId) => $(`${id}-level`);
const drawLevels = () => {
  const { state } = game;
  const open = ballLevelsUnlocked(state);
  $('balls').classList.toggle('levels', open);
  for (const id of KIND_IDS) {
    const button = levelButton(id);
    const [level, cost, jump] = button.children as unknown as HTMLElement[];
    const now = state.ballLevels[id];
    button.hidden = !open;
    setText(level!, `Level ${now}`);
    setText(cost!, format(nextBallLevelCost(state, id)));
    setText(jump!, `Jump in ${JUMP_EVERY - (now % JUMP_EVERY)}`);
    const can = canLevelBall(state, id);
    const label = `${NAMES[id]}: ${[level, cost, jump].map((e) => e!.textContent).join(', ')}`;
    if (button.ariaLabel !== label) button.ariaLabel = label;
    button.classList.toggle('can', can);
    button.setAttribute('aria-disabled', String(!can));
  }
};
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
  drawLevels();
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
  if (ballLevelsUnlocked(state)) state.ballLevelsSeen = true;
  drawChoice();
  drawHud();
  const dialog = $<HTMLDialogElement>('balls');
  dialog.showModal();
  // The balls play on behind the window, so more levels come within reach.
  const timer = window.setInterval(drawLevels, 250);
  dialog.addEventListener('close', () => window.clearInterval(timer), { once: true });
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
  for (const id of KIND_IDS) {
    const button = levelButton(id);
    onTapOrHold(button, (times) => {
      const before = game.state.ballLevels[id];
      // Holding soon goes faster, for a kind that is far behind. It never runs past a jump unseen.
      for (let n = times < 10 ? 1 : 3; n > 0 && levelBall(game.state, id); n--) if (game.state.ballLevels[id] % JUMP_EVERY === 0) break;
      const now = game.state.ballLevels[id];
      if (now === before) return;
      const jumped = now % JUMP_EVERY === 0;
      hearTap(jumped ? 'milestone' : 'buy');
      if (jumped) {
        button.classList.remove('jumped');
        void button.offsetWidth; // starts the flash again
        button.classList.add('jumped');
      }
      drawChoice();
      drawHud();
    });
    button.addEventListener('animationend', () => button.classList.remove('jumped'));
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
