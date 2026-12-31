/** The window where you set up your balls: how many of each kind and which talents, for playing and for away, and their levels. */
import { ballCountAt, COLLECTOR_LEVEL_CURVE, FIRST_COLLECTOR, FIRST_HEAVY, firstCollector, firstHeavy, JUMP, JUMP_EVERY } from '../game/balance.ts';
import { isUnlocked, KIND_IDS, type KindId, normalBalls, setKindIn, SPECIALS, type MixBefore, rememberMix, restoreMix, type Special, useMix, withMix, withMixBefore } from '../game/kinds.ts';
import { format, formatCount, formatDuration } from '../game/numbers.ts';
import { awayCap } from '../game/perks.ts';
import { ballLevelsUnlocked, bestBallLevel, canLevelBall, levelBall, nextBallLevelCost } from '../game/shop.ts';
import { incomePerSecond, lookAhead, secondsPerRoom } from '../game/sim.ts';
import { type GameState, type MixId, roomOf } from '../game/state.ts';
import { nightGifts } from '../game/surprises.ts';
import { talentsUnlocked, talentWaiting, withTalentsOf } from '../game/talents.ts';
import { giftTeam } from '../game/workshop.ts';
import { $, flash, nextJump, onTapOrHold, setText } from './dom.ts';
import { drawHud } from './hud.ts';
import { drawTalents, setUpTalents } from './talents-window.ts';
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
  const best = bestBallLevel(state);
  for (const id of KIND_IDS) {
    const button = levelButton(id);
    const [level, cost, cheap] = ['b', '.price', 'small'].map((part) => button.querySelector<HTMLElement>(part));
    const now = state.ballLevels[id];
    button.hidden = id !== 'normal' && !isUnlocked(state, id);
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
/** The mixes as they were when the window opened, to compare with and to go back to. */
let before: Record<MixId, MixBefore> | null = null;
/** Which of the tabs is open. The game remembers it until it is closed. */
const TABS = ['mix', 'talents', 'levels'] as const;
let tab: (typeof TABS)[number] = 'mix';
/** Is there a kind of ball that was not there the last time? */
let fresh = false;

interface Figure { id: string; value: number; text: string; /** Is a lower one better? */ low?: boolean }
/** "2.4", or "1 in 10 nights" when that is less than one. */
function giftsText(gifts: number): string {
  const nights = gifts > 0 ? Math.round(1 / gifts) : 0;
  return nights > 1 ? `1 in ${formatCount(nights)} nights` : gifts.toFixed(1).replace('.0', '');
}

/** What this mix does, as shown in the table. */
function figures(state: GameState, away: boolean): Figure[] {
  if (away) {
    // The away mix is for a whole night. What it earns in this room would flatter balls that soon meet walls too tough for them.
    const seconds = awayCap(state);
    const ahead = lookAhead(state, seconds);
    const gifts = nightGifts(ahead.rooms, seconds, state.heavy / ballCountAt(state.levels.balls), giftTeam(state));
    return [
      { id: 'mix-income', value: ahead.tokens, text: format(ahead.tokens, state.unit) },
      { id: 'mix-room', value: ahead.rooms, text: formatCount(ahead.rooms) },
      { id: 'mix-gifts', value: gifts, text: giftsText(gifts) },
    ];
  }
  return [false, true].flatMap((boosted) => {
    const end = boosted ? '-boosted' : '';
    const time = secondsPerRoom(state, boosted);
    const income = incomePerSecond(state, boosted);
    return [
      { id: `mix-income${end}`, value: income, text: income < 10 && state.unit === 0 ? income.toFixed(1) : format(income, state.unit) },
      { id: `mix-room${end}`, value: time, text: time < 86400 ? formatDuration(Math.max(1, time)) : 'over a day', low: true },
    ];
  });
}

const same = (a: GameState, b: GameState): boolean => SPECIALS.every((id) => a[id] === b[id]);

const drawChoice = () => {
  const state = withMix(game.state, shown);
  const away = shown === 'away';
  for (const id of ['playing', 'away'] as const) $(`use-${id}`).setAttribute('aria-pressed', String(shown === id));
  const there = { mix: true, talents: talentsUnlocked(state), levels: ballLevelsUnlocked(state) };
  if (!there[tab]) tab = 'mix';
  $('balls-tabs').hidden = !there.talents && !there.levels;
  $('show-talents').classList.toggle('dot', talentWaiting(state));
  // The other mix may have a talent to choose too, once it has its own.
  for (const id of ['playing', 'away'] as const) $(`use-${id}`).classList.toggle('dot', id !== shown && !!state.otherTalents && talentWaiting(withTalentsOf(game.state, id)));
  if (tab === 'talents') {
    game.state.talentsSeen = true;
    drawTalents(shown);
  }
  for (const id of TABS) {
    $(`show-${id}`).hidden = !there[id];
    $(`show-${id}`).setAttribute('aria-pressed', String(tab === id));
    $(`${id}-panel`).hidden = tab !== id;
  }
  // The away mix comes after the first special balls.
  $('mix-tabs').hidden = !game.state.awaySeen;
  $('level-both').hidden = !game.state.awaySeen;
  $('mix-note').hidden = !fresh && !game.state.awaySeen;
  $('mix-panel').classList.toggle('many', isUnlocked(state, 'splitter') && ballLevelsUnlocked(state));
  setText($('mix-note'), fresh ? 'New balls: try 2 of them and watch the numbers.'
    : shown === game.state.mix ? 'The away mix takes over when you leave.'
    : away ? 'For when you leave. Your game keeps the playing mix until then.' : 'Your game is using the away mix now.');
  $('mix-use').hidden = !game.state.awaySeen || shown === game.state.mix;
  setText($('mix-use'), away ? 'Use it now' : 'Use it again');
  $('mix').classList.toggle('away', away);
  setText($('normal-count'), String(normalBalls(state)));
  setText($('normal-about'), away ? 'Fast' : 'Fast, can be tripled');
  for (const id of SPECIALS) {
    $(`${id}-row`).hidden = !isUnlocked(state, id);
    slider(id).max = String(ballCountAt(state.levels.balls));
    slider(id).value = String(state[id]);
    setText($(`${id}-count`), String(state[id]));
  }
  setText($('heavy-about'), away ? 'Slow, bring gifts' : state.runs === 0 && firstHeavy(roomOf(state)) > 1 ? `Extra strong to room ${FIRST_HEAVY.until}` : 'Slow, hits hard');
  setText($('collector-about'), state.runs === 0 && firstCollector(roomOf(state)) > 1 ? `Extra pay to room ${FIRST_COLLECTOR.until}` : 'Weak, extra pay');
  drawLevels();
  const hours = awayCap(game.state) / 3600;
  setText($('mix-income-name'), away ? `Tokens in ${hours} h` : 'Tokens / sec');
  setText($('mix-room-name'), away ? `Rooms in ${hours} h` : 'Time / room');
  $('mix-gifts-row').hidden = !away;
  // Compared with the mix from when the window opened, in the room and with the levels of now.
  const old = before && withMixBefore(game.state, shown, before[shown]);
  const changed = !!old && !same(old, state);
  const were = changed ? figures(old, away) : null;
  figures(state, away).forEach(({ id, value, text, low }, i) => {
    const was = were?.[i]!.value ?? value;
    const up = value > was * 1.005 ? 1 : value < was * 0.995 ? -1 : 0;
    const good = low ? -up : up;
    const cell = $(id);
    setText(cell, text);
    cell.classList.toggle('better', good > 0);
    cell.classList.toggle('worse', good < 0);
    cell.title = good > 0 ? 'Better than before' : good < 0 ? 'Worse than before' : '';
  });
  setText($('mix-legend'), changed ? '▲ = better' : '');
  $('mix-undo').setAttribute('aria-disabled', String(!changed));
};
const openBalls = (first?: 'talents') => {
  const { state } = game;
  // New balls first. The away mix has an announcement of its own after that.
  const newBalls = SPECIALS.some((id) => isUnlocked(state, id) && !state[`${id}Seen`]);
  fresh = newBalls;
  before = { playing: rememberMix(state, 'playing'), away: rememberMix(state, 'away') };
  if (newBalls) tab = 'mix';
  else if (first) tab = first;
  else if (ballLevelsUnlocked(state) && !state.ballLevelsSeen) tab = 'levels';
  if (isUnlocked(state, 'heavy')) state.heavySeen = true;
  if (isUnlocked(state, 'collector')) state.collectorSeen = true;
  if (isUnlocked(state, 'splitter')) state.splitterSeen = true;
  if (ballLevelsUnlocked(state)) state.ballLevelsSeen = true;
  const explainAway = state.awayMet && !state.awaySeen && !newBalls && !first;
  shown = explainAway ? 'away' : state.mix;
  if (explainAway) {
    state.awaySeen = true;
    tab = 'mix';
  }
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
  $('balls-open').addEventListener('click', () => openBalls());
  $('new-balls').addEventListener('click', () => openBalls());
  $('new-talents').addEventListener('click', () => openBalls('talents'));
  setUpTalents(() => {
    persist();
    drawChoice();
    drawHud();
  });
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
  for (const id of TABS) {
    $(`show-${id}`).addEventListener('click', () => {
      tab = id;
      drawChoice();
      drawHud();
    });
  }
  $('mix-undo').addEventListener('click', () => {
    if (!before) return;
    restoreMix(game.state, shown, before[shown]);
    persist();
    drawChoice();
    drawHud();
  });
  $('mix-use').addEventListener('click', () => {
    useMix(game.state, shown);
    persist();
    drawHud();
    $('balls-close').click(); // to see them play
  });
  $('swap').addEventListener('click', () => {
    useMix(game.state, game.state.mix === 'away' ? 'playing' : 'away');
    persist();
    drawHud();
  });
  $('balls').addEventListener('close', () => persist());
}
