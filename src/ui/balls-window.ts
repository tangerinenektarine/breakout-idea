/** The window where you choose your kinds of balls. */
import { ballCountAt, COLLECTOR_LEVEL_CURVE, FIRST_COLLECTOR, FIRST_HEAVY, firstCollector, firstHeavy, JUMP, JUMP_EVERY } from '../game/balance.ts';
import { isUnlocked, KIND_IDS, type KindId, normalBalls, setKindIn, SPECIALS, type Special, withMix } from '../game/kinds.ts';
import { format, formatCount, formatDuration } from '../game/numbers.ts';
import { awayCap } from '../game/perks.ts';
import { ballLevelsUnlocked, bestBallLevel, canLevelBall, levelBall, nextBallLevelCost } from '../game/shop.ts';
import { incomePerSecond, lookAhead, secondsPerRoom } from '../game/sim.ts';
import { type MixId, roomOf } from '../game/state.ts';
import { nightGifts } from '../game/surprises.ts';
import { pointsLeft, talentsUnlocked, talentWaiting } from '../game/talents.ts';
import { giftTeam } from '../game/workshop.ts';
import { $, flash, nextJump, onTapOrHold, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { game, persist } from './session.ts';
import { hearTap } from './sound.ts';

/** The mix shown in the window. Looking at one does not put it to use. */
let shown: MixId = 'playing';

const slider = (id: Special) => $<HTMLInputElement>(id);
const NAMES: Record<KindId, string> = { normal: 'Normal', heavy: 'Heavy', collector: 'Collector', splitter: 'Splitter' };
const levelButton = (id: KindId) => $(`${id}-level`);
/** What a full bar gives: twice the damage, or a part more pay for collectors. */
const COLLECTOR_JUMP = `${Math.round((JUMP ** COLLECTOR_LEVEL_CURVE - 1) * 100)}%`;
const jumps = Object.fromEntries(KIND_IDS.map((id) => {
  const jump = nextJump(id === 'collector' ? `+${COLLECTOR_JUMP}` : `×${JUMP}`);
  levelButton(id).append(jump.root);
  return [id, jump];
})) as Record<KindId, ReturnType<typeof nextJump>>;
setText($('help-collector-jump'), COLLECTOR_JUMP);

const drawLevels = () => {
  const { state } = game;
  const open = ballLevelsUnlocked(state);
  const best = bestBallLevel(state);
  $('balls').classList.toggle('levels', open);
  for (const id of KIND_IDS) {
    const button = levelButton(id);
    const [level, cost, cheap] = button.children as unknown as HTMLElement[];
    const now = state.ballLevels[id];
    button.hidden = !open;
    setText(level!, `${now < 1000 ? 'Level' : 'Lv'} ${now}`);
    setText(cost!, format(nextBallLevelCost(state, id), state.unit));
    // A kind that is behind catches up for a lower price. The others show how far away their next jump is.
    const behind = now < best;
    setText(cheap!, behind ? (best < 100 ? `Cheap to ${best}` : 'Catch up') : '');
    cheap!.hidden = !behind;
    jumps[id].root.hidden = behind;
    jumps[id].fill((now % JUMP_EVERY) / JUMP_EVERY);
    const can = canLevelBall(state, id);
    const label = `${NAMES[id]}: ${[level, cost].map((e) => e!.textContent).join(', ')}, ${behind ? cheap!.textContent : `${JUMP_EVERY - (now % JUMP_EVERY)} to the next jump`}`;
    if (button.ariaLabel !== label) button.ariaLabel = label;
    button.classList.toggle('can', can);
    button.setAttribute('aria-disabled', String(!can));
  }
};
const drawChoice = () => {
  const state = withMix(game.state, shown);
  for (const id of ['playing', 'away'] as const) $(`use-${id}`).setAttribute('aria-pressed', String(shown === id));
  // The mixes and talents come one after another, after the first special balls.
  for (const id of ['mix-tabs', 'mix-note']) $(id).hidden = !game.state.awaySeen;
  $('talents-open').hidden = !talentsUnlocked(game.state);
  setText($('mix-note'), shown === game.state.mix ? 'The away mix takes over when you leave.'
    : shown === 'away' ? 'For when you leave. Your game keeps the playing mix until then.' : 'Your game is using the away mix now.');
  $('mix').classList.toggle('away', shown === 'away');
  setText($('normal-count'), String(normalBalls(state)));
  for (const id of SPECIALS) {
    $(`${id}-row`).hidden = !isUnlocked(state, id);
    slider(id).max = String(ballCountAt(state.levels.balls));
    slider(id).value = String(state[id]);
    setText($(`${id}-count`), String(state[id]));
  }
  setText($('talents-open'), talentWaiting(state) ? `Talents (${pointsLeft(state)})` : 'Talents');
  setText($('heavy-about'), shown === 'away' ? 'Hit hard, and bring gifts for the rooms they clear.' : state.runs === 0 && firstHeavy(roomOf(state)) > 1
    ? `Slow, but hit much harder. Extra strong until room ${FIRST_HEAVY.until}.` : 'Slow, but hit much harder.');
  setText($('collector-about'), state.runs === 0 && firstCollector(roomOf(state)) > 1
    ? `Hit weakly, but get paid extra. Even more until room ${FIRST_COLLECTOR.until}.` : 'Hit weakly, but get paid extra.');
  drawLevels();
  // The away mix is for a whole night. What it earns in this room would flatter balls that soon meet walls too tough for them.
  const away = shown === 'away';
  const hours = awayCap(game.state) / 3600;
  setText($('mix-income-name'), away ? `Tokens in ${hours} h` : 'Tokens / sec');
  setText($('mix-room-name'), away ? `Rooms in ${hours} h` : 'Time / room');
  $('mix-gifts-row').hidden = !away;
  if (away) {
    const ahead = lookAhead(state, hours * 3600);
    setText($('mix-income'), format(ahead.tokens, state.unit));
    setText($('mix-room'), formatCount(ahead.rooms));
    setText($('mix-gifts'), nightGifts(ahead.rooms, hours * 3600, state.heavy / ballCountAt(state.levels.balls), giftTeam(state)).toFixed(1).replace('.0', ''));
    return;
  }
  for (const boosted of [false, true]) {
    const end = boosted ? '-boosted' : '';
    const time = secondsPerRoom(state, boosted);
    const income = incomePerSecond(state, boosted);
    setText($(`mix-income${end}`), income < 10 && state.unit === 0 ? income.toFixed(1) : format(income, state.unit));
    setText($(`mix-room${end}`), time < 86400 ? formatDuration(Math.max(1, time)) : 'over a day');
  }
};
const openBalls = () => {
  const { state } = game;
  // New balls first. The away mix has an announcement of its own after that.
  const newBalls = SPECIALS.some((id) => isUnlocked(state, id) && !state[`${id}Seen`]);
  if (isUnlocked(state, 'heavy')) state.heavySeen = true;
  if (isUnlocked(state, 'collector')) state.collectorSeen = true;
  if (isUnlocked(state, 'splitter')) state.splitterSeen = true;
  if (ballLevelsUnlocked(state)) state.ballLevelsSeen = true;
  const explainAway = state.awayMet && !state.awaySeen && !newBalls;
  shown = explainAway ? 'away' : state.mix;
  if (explainAway) state.awaySeen = true;
  for (const id of KIND_IDS) levelButton(id).classList.remove('jumped'); // closing the window may have cut a flash short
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
      setKindIn(game.state, shown, id, Number(slider(id).value));
      drawChoice();
      drawHud();
    });
  }
  for (const id of KIND_IDS) {
    const button = levelButton(id);
    onTapOrHold(button, (times) => {
      const before = game.state.ballLevels[id];
      // Holding soon goes faster, for a kind that is far behind.
      for (let n = times < 10 ? 1 : 3; n > 0 && levelBall(game.state, id); n--) if (game.state.ballLevels[id] % JUMP_EVERY === 0) break;
      const now = game.state.ballLevels[id];
      if (now === before) return true;
      const jumped = now % JUMP_EVERY === 0;
      hearTap(jumped ? 'milestone' : 'buy');
      persist();
      if (jumped) {
        flash(button);
      }
      drawChoice();
      drawHud();
      return !jumped; // holding stops at a jump, so that it is seen before more is spent
    });
    button.addEventListener('animationend', () => button.classList.remove('jumped'));
  }
  for (const id of ['playing', 'away'] as const) {
    $(`use-${id}`).addEventListener('click', () => {
      shown = id;
      drawChoice();
    });
  }
  $('balls-close').addEventListener('click', () => $<HTMLDialogElement>('balls').close());
  $('balls').addEventListener('close', () => persist());
}
