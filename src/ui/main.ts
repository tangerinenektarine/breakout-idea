import {
  BOOST_MAX_SECONDS, BOOST_MULTIPLIER, BOOST_SECONDS, ballCountAt, damageAt, payoutAt, speedAt, UPGRADES, type UpgradeId, wallHealth,
} from '../game/balance.ts';
import { format, formatCount, formatDuration } from '../game/numbers.ts';
import { deviceStore, load, save } from '../game/save.ts';
import { boostFits, buyBoost, buyUpgrade, currentBoostCost, isMaxed, nextCost } from '../game/shop.ts';
import { type AwayReport, type Ball, catchUp, incomePerSecond, scatterBalls, step, syncBalls } from '../game/sim.ts';
import { newGame, roomOf } from '../game/state.ts';
import { type Look, LOOKS } from './looks.ts';
import { Renderer } from './renderer.ts';

const AWAY_GAP_SECONDS = 2; // a longer gap between frames counts as time away
const AWAY_REPORT_SECONDS = 60; // shorter absences are counted without a pop-up
const SAVE_EVERY_MS = 5000;
const HUD_EVERY_MS = 100;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const setText = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};

/** Set by the build: true only for the page that compares looks. */
declare const PREVIEW: boolean;

const store = PREVIEW ? null : deviceStore();
let { state } = load(store, Date.now());
const balls: Ball[] = [];
const renderer = new Renderer($<HTMLCanvasElement>('view'), LOOKS[0]!);

function applyLook(look: Look): void {
  renderer.look = look;
  for (const [name, color] of Object.entries(look.css)) document.documentElement.style.setProperty(`--${name}`, color);
}
applyLook(LOOKS[0]!);

if (PREVIEW) {
  // Start a little way in, so every look is seen with several balls and prices.
  Object.assign(state.levels, { power: 20, balls: 5, speed: 5, bounty: 4 });
  state.tokens = 2000;
  state.wallsBroken = 84;
  for (const w of state.walls) Object.assign(w, { layer: 21, hp: wallHealth(21) });
  const row = document.createElement('div');
  row.id = 'looks';
  LOOKS.forEach((look, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = look.name;
    b.setAttribute('aria-pressed', String(i === 0));
    b.addEventListener('click', () => {
      applyLook(look);
      for (const other of row.children) other.setAttribute('aria-pressed', String(other === b));
    });
    row.append(b);
  });
  $('app').prepend(row);
}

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
const boostButton = makeButton('boost', 'Double speed', () => buyBoost(state));

function drawButton(ui: BuyButton, cost: number | null, what: string, fill?: number): void {
  const can = cost !== null && state.tokens >= cost;
  ui.root.classList.toggle('can', can);
  ui.root.setAttribute('aria-disabled', String(!can));
  const text = cost === null ? 'Max' : format(cost);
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
  setText($('token-count'), format(state.tokens));
  const boosting = state.boostSeconds > 0;
  const income = incomePerSecond(state) * (boosting ? BOOST_MULTIPLIER : 1);
  setText($('rate'), `about ${income < 10 ? income.toFixed(1) : format(income)} / sec`);
  setText($('room'), `Room ${formatCount(roomOf(state) + 1)}`);
  setText($('walls'), `${formatCount(state.wallsBroken)} ${state.wallsBroken === 1 ? 'wall' : 'walls'} broken`);
  $('hint').hidden = Object.values(state.levels).some((n) => n > 0);

  for (const { id, ui } of upgradeButtons) {
    const level = state.levels[id];
    const maxed = isMaxed(state, id);
    drawButton(ui, maxed ? null : nextCost(state, id), maxed ? effect[id](level) : `${effect[id](level)} → ${effect[id](level + 1)}`);
  }
  const left = Math.ceil(state.boostSeconds);
  boostButton.root.classList.toggle('on', boosting);
  drawButton(
    boostButton,
    boostFits(state) ? currentBoostCost(state) : null,
    boosting ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left` : `All balls, for ${BOOST_SECONDS} seconds`,
    boosting ? state.boostSeconds / BOOST_MAX_SECONDS : undefined,
  );
}

function showAway(r: AwayReport): void {
  if (r.seconds < AWAY_REPORT_SECONDS || r.walls === 0) return;
  setText($('away-tokens'), `+${format(r.tokens)}`);
  const walls = `${formatCount(r.walls)} ${r.walls === 1 ? 'wall' : 'walls'} broken`;
  setText($('away-walls'), r.rooms > 0 ? `${walls}, ${formatCount(r.rooms)} ${r.rooms === 1 ? 'room' : 'rooms'} further in.` : `${walls}.`);
  setText($('away-time'), r.capped
    ? `Counted ${formatDuration(r.seconds)}, the most for one absence.`
    : `Counted ${formatDuration(r.seconds)}.`);
  const dialog = $<HTMLDialogElement>('away');
  if (!dialog.open) dialog.showModal();
}

$('away-close').addEventListener('click', () => $<HTMLDialogElement>('away').close());
const menu = $<HTMLDialogElement>('menu');
const restart = $('restart');
$('menu-open').addEventListener('click', () => {
  restart.textContent = 'Start over';
  menu.showModal();
});
$('menu-close').addEventListener('click', () => menu.close());
restart.addEventListener('click', () => {
  if (restart.textContent === 'Start over') {
    restart.textContent = 'Tap again to erase all progress';
    return;
  }
  state = newGame(Date.now());
  balls.length = 0;
  renderer.reset(state);
  persist();
  menu.close();
  drawHud();
});

// ---- Saving ----

function persist(): void {
  $('warning').hidden = save(store, state) || PREVIEW;
}
window.setInterval(persist, SAVE_EVERY_MS);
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
    renderer.handle(step(state, balls, dt), state);
  }
  renderer.draw(state, balls, dt);
  if (time - lastHud >= HUD_EVERY_MS) {
    lastHud = time;
    drawHud();
  }
}

fit();
comeBack();
requestAnimationFrame((time) => {
  lastFrame = time;
  frame(time);
});
