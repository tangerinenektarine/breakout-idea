/** Starts the game and runs it frame by frame. */
import { watchPace } from '../game/guide.ts';
import { bringGifts, playOn, wasAway } from '../game/surprises.ts';
import { catchUp, step, syncBalls } from '../game/sim.ts';
import { setUpAway, showAway } from './away.ts';
import { setUpBreaker } from './breaker-window.ts';
import { setUpLate } from './late-window.ts';
import { setUpBackup } from './backup.ts';
import { setUpBalls } from './balls-window.ts';
import { $, setUpTaps } from './dom.ts';
import { watchZoom } from './gestures.ts';
import { setUpGoals } from './goals-window.ts';
import { drawHud, letBuyerBuy } from './hud.ts';
import { setUpMenu } from './menu.ts';
import { setUpPerks } from './perks-window.ts';
import { setUpRun } from './run-window.ts';
import { hear, setUpSound } from './sound.ts';
import { setUpSteel } from './steel-window.ts';
import { setUpStars } from './stars-window.ts';
import { elsewhere, game, persist, placeBalls, renderer, testMode } from './session.ts';
import { setUpSurprise } from './surprise.ts';
import { setUpTalents } from './talents-window.ts';
import { setUpWindows } from './windows.ts';
import { setUpWorkshop } from './workshop-window.ts';
import { setUpTestMode } from './test-mode.ts';

const AWAY_GAP_SECONDS = 2; // a longer gap between frames counts as time away
const SAVE_EVERY_MS = 5000;
const HUD_EVERY_MS = 100;

setUpWindows();
setUpTaps();
setUpAway();
setUpMenu();
setUpBalls();
setUpBackup();
setUpRun();
setUpWorkshop();
setUpSteel();
setUpBreaker();
setUpLate();
setUpStars();
setUpGoals();
setUpPerks();
setUpSurprise();
setUpTalents();
setUpSound();
if (testMode) setUpTestMode(comeBack);
window.addEventListener('hashchange', () => {
  if ((location.hash === '#test') !== testMode) location.reload();
});

// ---- Saving ----

window.setInterval(persist, SAVE_EVERY_MS);
// Ask the browser not to clear the progress by itself. Some show a question, so not on a first visit.
if (game.state.wallsBroken > 0) navigator.storage?.persist?.().catch(() => {});
window.addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) persist();
  else if (elsewhere()) location.reload(); // back in this tab: go on with the newest progress
});

// ---- Open in another tab ----

let stopped = false;
const checkTabs = () => {
  if (stopped || !elsewhere()) return;
  stopped = true;
  for (const open of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) open.close();
  $<HTMLDialogElement>('elsewhere').showModal();
};
window.addEventListener('storage', checkTabs);
window.addEventListener('pageshow', checkTabs); // the back button can bring back a page that stood still
$('elsewhere').addEventListener('cancel', (e) => e.preventDefault());
$('elsewhere').addEventListener('close', () => location.reload());
$('play-here').addEventListener('click', () => location.reload());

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
  $('stage').style.setProperty('--floor', `${renderer.floorSpace}px`);
};
new ResizeObserver(() => {
  fit();
  renderer.draw(game.state, game.balls, 0);
}).observe($('stage'));

watchZoom($('stage'), (factor) => {
  if (!document.querySelector('dialog[open]')) renderer.zoomBy(factor);
});
$('back').addEventListener('click', () => renderer.resetZoom());

// ---- Time ----

let lastFrame = 0;
let lastHud = 0;

/** Count everything since the last counted moment. Used on opening and after any long gap. */
function comeBack(): void {
  const report = catchUp(game.state, Date.now());
  wasAway(game.state, report.seconds, Math.random);
  const gifts = bringGifts(game.state, report.heavyRooms, report.heavySeconds, report.heavy, Math.random, report.heavyTeam);
  placeBalls();
  renderer.reset(game.state);
  persist();
  drawHud();
  showAway(report, gifts);
}

function frame(time: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(AWAY_GAP_SECONDS, Math.max(0, (time - lastFrame) / 1000));
  lastFrame = time;
  if (stopped) return;
  const now = Date.now();
  syncBalls(game.balls, game.state);
  if ((now - game.state.countedTo) / 1000 > AWAY_GAP_SECONDS) {
    comeBack();
  } else {
    game.state.countedTo = now;
    const events = step(game.state, game.balls, dt * game.speed);
    renderer.handle(events, game.state);
    hear(events);
    playOn(game.state, dt * game.speed, Math.random);
  }
  renderer.draw(game.state, game.balls, dt);
  if (time - lastHud >= HUD_EVERY_MS) {
    lastHud = time;
    letBuyerBuy();
    watchPace(game.state);
    drawHud();
  }
}

fit();
comeBack();
requestAnimationFrame((time) => {
  lastFrame = time;
  frame(time);
});
