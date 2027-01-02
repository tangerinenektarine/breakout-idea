/** The looks in the stars window: one picture for each trail and each room colour. */
import { lookInfo, type LookId, looksOf, ownsLook, type Part, PARTS, type TrailId, type FloorId, wearLook } from '../game/looks.ts';
import { buyLook, starsLeft } from '../game/stars.ts';
import { $, secondTap, setText } from './dom.ts';
import { BALL, wallColor } from './colors.ts';
import { drawHud } from './hud.ts';
import { game, persist, renderer } from './session.ts';
import { hearTap } from './sound.ts';
import { starCount } from './stars-window.ts';
import { drawTrail, FLOORS } from './trails.ts';

/** The one that was tapped once and waits for a second tap. */
let sure: LookId | null = null;
const second = secondTap();
export const forgetLook = (): void => { sure = null; };

const WIDTH = 56;
const HEIGHT = 34;

function picture(canvas: HTMLCanvasElement, part: Part, id: LookId): void {
  const sharp = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = WIDTH * sharp;
  canvas.height = HEIGHT * sharp;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(sharp, sharp);
  ctx.fillStyle = FLOORS[part === 'floor' ? (id as FloorId) : 'night'];
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const ball = { x: part === 'trail' ? 44 : 34, y: part === 'trail' ? 10 : 20, radius: 5 };
  ctx.lineCap = 'round';
  if (part === 'trail') drawTrail(ctx, id as TrailId, { ...ball, dx: 0.87, dy: -0.49, length: 38, color: BALL, alpha: 0.4, time: 0 });
  else for (let n = 0; n < 3; n++) {
    ctx.fillStyle = wallColor(n);
    ctx.fillRect(n * 19, 0, 18, 6);
  }
  ctx.fillStyle = BALL;
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
  ctx.fill();
}

const tiles = PARTS.flatMap((part) => looksOf(part).map((id) => {
  const root = Object.assign(document.createElement('button'), { type: 'button', id: `look-${id}`, className: 'look' });
  const canvas = document.createElement('canvas');
  const price = document.createElement('small');
  root.append(canvas, Object.assign(document.createElement('b'), { textContent: lookInfo(part, id).name }), price);
  root.addEventListener('click', () => {
    const { state } = game;
    if (ownsLook(state.looks, part, id)) {
      sure = null;
      wearLook(state.looks, part, id);
      hearTap('buy');
      persist();
    } else if (starsLeft(state) < lookInfo(part, id).cost) return;
    else if (sure !== id) {
      sure = id;
      second.ask();
    } else if (!second.tooSoon() && buyLook(state, part, id)) {
      sure = null;
      hearTap('milestone');
      persist();
    }
    drawHud();
  });
  $(`looks-${part}`).append(root);
  return { part, id, root, canvas, price };
}));
let painted = false;

/** Called for every frame while this page is open. */
export function drawLooks(): void {
  const { looks } = game.state;
  const stars = starsLeft(game.state);
  for (const { part, id, root, canvas, price } of tiles) {
    if (!painted) picture(canvas, part, id);
    const { cost, name } = lookInfo(part, id);
    const owned = ownsLook(looks, part, id);
    const on = looks[part] === id;
    if (sure === id && (owned || stars < cost)) sure = null;
    root.setAttribute('aria-pressed', String(on));
    root.setAttribute('aria-disabled', String(!owned && stars < cost));
    root.classList.toggle('open', !owned && stars >= cost);
    root.classList.toggle('sure', sure === id);
    setText(price, on ? 'On' : owned ? 'Yours' : sure === id ? 'Tap again' : `${cost} ★`);
    root.ariaLabel = `${name}: ${on ? 'on' : owned ? 'yours' : sure === id ? `tap again to use ${starCount(cost)}` : starCount(cost)}`;
  }
  painted = true;
  $('looks-calm').hidden = !renderer.reducedMotion;
}
