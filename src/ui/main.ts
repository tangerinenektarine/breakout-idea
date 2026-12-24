import {
  BOOST_MAX_SECONDS, BOOST_SECONDS, ballCountAt, damageAt, payoutAt, speedAt, UPGRADES, type UpgradeId,
} from '../game/balance.ts';
import { format, formatCount, formatDuration } from '../game/numbers.ts';
import { giveTokens, jumpToRoom, pretendAway } from '../game/cheats.ts';
import { isUnlocked, normalBalls, setKind, type Special, useMix } from '../game/kinds.ts';
import { deviceStore, fromText, GAME_KEY, load, save, TEST_KEY, toText } from '../game/save.ts';
import { boostFits, buyBoost, buyUpgrade, currentBoostCost, isMaxed, nextCost } from '../game/shop.ts';
import { type AwayReport, type Ball, catchUp, incomePerSecond, scatterBalls, secondsPerRoom, step, syncBalls } from '../game/sim.ts';
import { type GameState, type MixId, newGame, roomOf } from '../game/state.ts';
import { watchZoom } from './gestures.ts';
import { Renderer } from './renderer.ts';

const AWAY_GAP_SECONDS = 2; // a longer gap between frames counts as time away
const AWAY_REPORT_SECONDS = 60; // shorter absences are counted without a pop-up
const SAVE_EVERY_MS = 5000;
const HUD_EVERY_MS = 100;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const setText = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};

/** Opened by adding #test to the address. */
const testMode = location.hash === '#test';
const saveKey = testMode ? TEST_KEY : GAME_KEY;
let gameSpeed = 1; // only test mode changes this

const store = deviceStore();
let { state } = load(store, Date.now(), saveKey);
const balls: Ball[] = [];
const renderer = new Renderer($<HTMLCanvasElement>('view'));

// ---- Shop ----

const effect: Record<UpgradeId, (level: number) => string> = {
  power: (n) => format(damageAt(n)),
  balls: (n) => String(ballCountAt(n)),
  speed: (n) => `${Math.round((speedAt(n) / speedAt(0)) * 100)}%`,
  bounty: (n) => `×${payoutAt(n) < 1000 ? payoutAt(n) : format(payoutAt(n))}`,
};

interface BuyButton { root: HTMLButtonElement; name: HTMLElement; cost: HTMLElement; what: HTMLElement; fill: HTMLElement }

function makeButton(id: string, name: string, buy: () => boolean): BuyButton {
  const root = document.createElement('button');
  root.type = 'button';
  root.id = id;
  root.className = 'buy';
  const part = (tag: string, cls: string) => {
    const el = document.createElement(tag);
    el.className = cls;
    root.append(el);
    return el;
  };
  const b: BuyButton = { root, fill: part('span', 'fill'), name: part('b', ''), cost: part('span', 'cost'), what: part('span', 'what') };
  b.name.textContent = name;

  // Tap buys one; holding keeps buying.
  let timer = 0;
  let held = false;
  const attempt = () => {
    if (buy()) drawHud();
  };
  const release = () => window.clearTimeout(timer);
  const repeat = () => {
    held = true;
    attempt();
    timer = window.setTimeout(repeat, 90);
  };
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    release();
    held = false;
    timer = window.setTimeout(repeat, 400);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(type, release);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  root.addEventListener('click', () => {
    if (!held) attempt();
    held = false;
  });
  $('shop').append(root);
  return b;
}

const upgradeButtons = UPGRADES.map((u) => ({ id: u.id, ui: makeButton(`buy-${u.id}`, u.name, () => buyUpgrade(state, u.id)) }));
const boostButton = makeButton('boost', 'Triple speed', () => buyBoost(state));

const mixButton = document.createElement('button');
mixButton.type = 'button';
mixButton.id = 'mix-switch';
mixButton.className = 'buy';
mixButton.innerHTML = '<b></b><svg width="18" height="16" viewBox="0 0 18 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5h13l-3-3M16 11H3l3 3"/></svg><span class="what"></span>';
mixButton.addEventListener('click', () => chooseMix(state.mix === 'away' ? 'playing' : 'away'));
$('shop').append(mixButton);

function chooseMix(id: MixId): void {
  useMix(state, id);
  persist();
  drawHud();
}

function drawButton(ui: BuyButton, cost: number | null, what: string, fill?: number, noCost = 'Max'): void {
  const can = cost !== null && state.tokens >= cost;
  ui.root.classList.toggle('can', can);
  ui.root.setAttribute('aria-disabled', String(!can));
  const text = cost === null ? noCost : format(cost);
  if (ui.cost.dataset.text !== text) {
    ui.cost.dataset.text = text;
    ui.cost.textContent = text;
    if (cost !== null) {
      const coin = document.createElement('span');
      coin.className = 'coin';
      ui.cost.prepend(coin);
    }
  }
  setText(ui.what, what);
  ui.fill.style.transform = `scaleX(${fill ?? (cost ? Math.min(1, state.tokens / cost) : 0)})`;
}

// ---- Numbers around the room ----

function drawHud(): void {
  const tokens = format(state.tokens);
  setText($('token-count'), tokens);
  $('tokens').classList.toggle('long', tokens.length > 6);
  const boosting = state.boostSeconds > 0;
  const income = incomePerSecond(state, boosting);
  setText($('rate'), `about ${income < 10 ? income.toFixed(1) : format(income)} / sec`);
  setText($('room'), `Room ${formatCount(roomOf(state) + 1)}`);
  setText($('walls'), `${formatCount(state.wallsBroken)} ${state.wallsBroken === 1 ? 'wall' : 'walls'} broken`);
  $('back').hidden = !renderer.zoomedOut;
  $('hint').hidden = renderer.zoomedOut || Object.values(state.levels).some((n) => n > 0);

  for (const { id, ui } of upgradeButtons) {
    const level = state.levels[id];
    const maxed = isMaxed(state, id);
    drawButton(ui, maxed ? null : nextCost(state, id), maxed ? effect[id](level) : `${effect[id](level)} → ${effect[id](level + 1)}`);
  }
  const unlocked = isUnlocked(state, 'heavy');
  $('balls-open').hidden = !unlocked;
  mixButton.hidden = !unlocked;
  $('shop').classList.toggle('mixes', unlocked);
  const [now, next] = state.mix === 'away' ? ['Away', 'Playing'] : ['Playing', 'Away'];
  setText(mixButton.querySelector('b')!, `${now} mix`);
  setText(mixButton.querySelector('.what')!, `Tap for ${next}`);
  $('walls').hidden = unlocked; // makes room for the button; the count is also in the menu
  const news = isUnlocked(state, 'collector') && !state.collectorSeen ? 'New: collector balls'
    : unlocked && !state.heavySeen ? 'New: heavy balls' : '';
  if (news) setText($('new-balls'), news);
  $('new-balls').hidden = !news || renderer.zoomedOut;

  const left = Math.ceil(state.boostSeconds);
  const normal = normalBalls(state);
  const canBoost = normal > 0;
  boostButton.root.classList.toggle('on', boosting);
  drawButton(
    boostButton,
    boostFits(state) && canBoost ? currentBoostCost(state) : null,
    boosting ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left` : !canBoost ? 'Normal balls only'
      : !unlocked ? `All balls, for ${BOOST_SECONDS} seconds`
      : `${normal} normal ${normal === 1 ? 'ball' : 'balls'}, ${BOOST_SECONDS} s`,
    boosting ? state.boostSeconds / BOOST_MAX_SECONDS : undefined,
    canBoost ? 'Max' : '–',
  );
}

function showAway(r: AwayReport): void {
  if (r.seconds < AWAY_REPORT_SECONDS || r.walls === 0) return;
  setText($('away-tokens'), `+${format(r.tokens)}`);
  const walls = `${formatCount(r.walls)} ${r.walls === 1 ? 'wall' : 'walls'} broken`;
  setText($('away-walls'), r.rooms > 0 ? `${walls}, ${formatCount(r.rooms)} ${r.rooms === 1 ? 'room' : 'rooms'} further in.` : `${walls}.`);
  const passed = r.milestones.map(formatCount);
  $('away-milestones').hidden = passed.length === 0;
  setText($('away-milestones'), passed.length > 4
    ? `${passed.length} milestones cleared, up to room ${passed[passed.length - 1]}.`
    : `${passed.length === 1 ? 'Milestone' : 'Milestones'} cleared: ${passed.join(', ')}.`);
  setText($('away-time'), `Counted ${formatDuration(r.seconds)}${r.awayMix ? ' with your away mix' : ''}${r.capped ? ', the most for one absence' : ''}.`);
  const dialog = $<HTMLDialogElement>('away');
  if (!dialog.open) dialog.showModal();
}

function startOver(): void {
  state = newGame(Date.now());
  balls.length = 0;
  refresh();
}

/** Show and store a state that changed all at once. */
function refresh(): void {
  renderer.reset(state);
  persist();
  drawHud();
}

$('away-close').addEventListener('click', () => $<HTMLDialogElement>('away').close());
const menu = $<HTMLDialogElement>('menu');
const restart = $('restart');
$('menu-open').addEventListener('click', () => {
  restart.textContent = 'Start over';
  setText($('menu-walls'), $('walls').textContent! + ' so far.');
  menu.showModal();
});
$('menu-close').addEventListener('click', () => menu.close());
restart.addEventListener('click', () => {
  if (restart.textContent === 'Start over') {
    restart.textContent = 'Tap again to erase all progress';
    return;
  }
  startOver();
  menu.close();
});

// ---- Kinds of balls ----

const SPECIALS: Special[] = ['heavy', 'collector'];
const slider = (id: Special) => $<HTMLInputElement>(id);
const drawChoice = () => {
  for (const id of ['playing', 'away'] as const) $(`use-${id}`).setAttribute('aria-pressed', String(state.mix === id));
  setText($('normal-count'), String(normalBalls(state)));
  for (const id of SPECIALS) {
    $(`${id}-row`).hidden = !isUnlocked(state, id);
    slider(id).max = String(ballCountAt(state.levels.balls));
    slider(id).value = String(state[id]);
    setText($(`${id}-count`), String(state[id]));
  }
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
  if (isUnlocked(state, 'heavy')) state.heavySeen = true;
  if (isUnlocked(state, 'collector')) state.collectorSeen = true;
  drawChoice();
  drawHud();
  $<HTMLDialogElement>('balls').showModal();
};
$('balls-open').addEventListener('click', openBalls);
$('new-balls').addEventListener('click', openBalls);
for (const id of SPECIALS) {
  slider(id).addEventListener('input', () => {
    setKind(state, id, Number(slider(id).value));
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

// ---- Progress as text ----

const backup = $<HTMLDialogElement>('backup');
const backupText = $<HTMLTextAreaElement>('backup-text');
const say = (text: string) => setText($('backup-note'), text);
let found: GameState | null = null; // read from the text, waiting for a second tap
const forget = () => {
  found = null;
  setText($('restore'), 'Restore progress');
};
$('backup-open').addEventListener('click', () => {
  menu.close();
  backupText.value = '';
  say('');
  forget();
  backup.showModal();
});
$('backup-close').addEventListener('click', () => backup.close());
backupText.addEventListener('input', () => {
  forget();
  say('');
});
$('copy').addEventListener('click', async () => {
  const text = toText(state, saveKey);
  forget();
  try {
    await navigator.clipboard.writeText(text);
    say(`Copied. The text holds room ${formatCount(roomOf(state) + 1)}.`);
  } catch {
    // Some browsers refuse. Then the player can copy it by hand.
    backupText.value = text;
    backupText.focus();
    backupText.select();
    say('Your browser did not allow copying. Copy the selected text above yourself.');
  }
});
$('restore').addEventListener('click', () => {
  if (found) {
    state = found;
    state.countedTo = Date.now();
    balls.length = 0;
    syncBalls(balls, state);
    scatterBalls(balls, Math.random);
    refresh();
    backup.close();
    return;
  }
  const result = fromText(backupText.value, Date.now(), saveKey);
  if ('problem' in result) {
    say({
      empty: 'Paste your progress in the box first.',
      damaged: 'This is not a complete progress text. Copy all of it and try again. Nothing has changed.',
      'other-mode': testMode ? 'This is from the real game, and you are in test mode. Nothing has changed.'
        : 'This is from test mode, not the real game. Nothing has changed.',
    }[result.problem]);
    return;
  }
  found = result.state;
  const [then, now] = [found, state].map((s) => `room ${formatCount(roomOf(s) + 1)} with ${format(s.tokens)} tokens`);
  say(`The text holds ${then}. It replaces what you have now: ${now}.`);
  setText($('restore'), 'Tap again to replace');
});

// ---- Saving ----

function persist(): void {
  $('warning').hidden = save(store, state, saveKey);
}
window.setInterval(persist, SAVE_EVERY_MS);
// Ask the browser not to clear the progress by itself. Some show a question, so not on a first visit.
if (state.wallsBroken > 0) navigator.storage?.persist?.().catch(() => {});
window.addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) persist();
});

// ---- Screen ----

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const applyMotion = () => {
  renderer.reducedMotion = motion.matches;
};
motion.addEventListener?.('change', applyMotion);
applyMotion();

const fit = () => {
  const box = $('stage').getBoundingClientRect();
  renderer.resize(box.width, box.height);
};
new ResizeObserver(() => {
  fit();
  renderer.draw(state, balls, 0);
}).observe($('stage'));

watchZoom($('stage'), (factor) => {
  if (!document.querySelector('dialog[open]')) renderer.zoomBy(factor);
});
$('back').addEventListener('click', () => renderer.resetZoom());

let lastFrame = 0;
let lastHud = 0;

/** Count everything since the last counted moment. Used on opening and after any long gap. */
function comeBack(): void {
  const report = catchUp(state, Date.now());
  syncBalls(balls, state);
  if (state.wallsBroken > 0) scatterBalls(balls, Math.random);
  renderer.reset(state);
  persist();
  drawHud();
  showAway(report);
}

function frame(time: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(AWAY_GAP_SECONDS, Math.max(0, (time - lastFrame) / 1000));
  lastFrame = time;
  const now = Date.now();
  syncBalls(balls, state);
  if ((now - state.countedTo) / 1000 > AWAY_GAP_SECONDS) {
    comeBack();
  } else {
    state.countedTo = now;
    renderer.handle(step(state, balls, dt * gameSpeed), state);
  }
  renderer.draw(state, balls, dt);
  if (time - lastHud >= HUD_EVERY_MS) {
    lastHud = time;
    drawHud();
  }
}

if (testMode) {
  const dialog = $<HTMLDialogElement>('test');
  const room = $<HTMLInputElement>('test-room');
  const speed = $('test-speed');
  const tool = (id: string, use: () => void) => $(id).addEventListener('click', () => {
    dialog.close();
    use();
  });
  $('test-open').hidden = false;
  $('test-open').addEventListener('click', () => dialog.showModal());
  tool('test-close', () => {});
  tool('test-tokens', () => { giveTokens(state); refresh(); });
  tool('test-away-1', () => { pretendAway(state, 1); comeBack(); });
  tool('test-away-8', () => { pretendAway(state, 8); comeBack(); });
  tool('test-restart', startOver);
  tool('test-leave', () => { location.hash = ''; });
  tool('test-speed', () => {
    gameSpeed = gameSpeed === 1 ? 10 : 1;
    speed.textContent = gameSpeed === 1 ? 'Run 10 times faster' : 'Back to normal speed';
    $('test-open').textContent = gameSpeed === 1 ? 'Test mode' : 'Test mode, 10 times faster';
  });
  $('test-jump').addEventListener('submit', (e) => {
    e.preventDefault();
    dialog.close();
    jumpToRoom(state, Number(room.value));
    refresh();
  });
}
window.addEventListener('hashchange', () => {
  if ((location.hash === '#test') !== testMode) location.reload();
});

fit();
comeBack();
requestAnimationFrame((time) => {
  lastFrame = time;
  frame(time);
});
