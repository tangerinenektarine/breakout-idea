/** Draws the trail behind a ball, in the room and in the pictures of the looks. */
import type { FloorId, TrailId } from '../game/looks.ts';
import { FLOOR } from './colors.ts';

/** Dark, so that balls, walls and numbers stay as clear as on the usual one. */
export const FLOORS: Record<FloorId, string> = { night: FLOOR, sea: '#10293a', forest: '#15301f', dusk: '#331b3a' };
/** How much longer than the usual trail. */
export const TRAIL_LENGTH: Record<TrailId, number> = { plain: 1, comet: 1.7, bubbles: 1.4, rainbow: 1.4 };
const HUES = 6;

export interface Trail { x: number; y: number; dx: number; dy: number; radius: number; length: number; color: string; alpha: number; time: number }

/** From the middle of the ball backwards. */
export function drawTrail(ctx: CanvasRenderingContext2D, id: TrailId, t: Trail): void {
  const at = (part: number): [number, number] => [t.x - t.dx * t.length * part, t.y - t.dy * t.length * part];
  ctx.globalAlpha = t.alpha;
  ctx.strokeStyle = ctx.fillStyle = t.color;
  if (id === 'comet') {
    // Two cones, so that it is brightest close to the ball.
    for (const [width, length] of [[1, 1], [0.6, 0.6]] as const) {
      const [x, y] = at(length);
      const w = t.radius * width;
      ctx.beginPath();
      ctx.moveTo(t.x - t.dy * w, t.y + t.dx * w);
      ctx.lineTo(x, y);
      ctx.lineTo(t.x + t.dy * w, t.y - t.dx * w);
      ctx.fill();
    }
  } else if (id === 'bubbles') {
    ctx.lineWidth = t.radius * 0.22;
    ctx.globalAlpha = Math.min(1, t.alpha * 2);
    for (let n = 1; n <= 4; n++) {
      const [x, y] = at(n / 4);
      ctx.beginPath();
      ctx.arc(x, y, t.radius * (0.85 - 0.15 * n), 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (id === 'rainbow') {
    ctx.lineCap = 'butt';
    ctx.lineWidth = t.radius * 1.5;
    ctx.globalAlpha = Math.min(1, t.alpha * 2);
    for (let n = 0; n < HUES; n++) {
      ctx.strokeStyle = `hsl(${Math.round(((n / HUES) * 360 + t.time * 90) % 360)} 90% 62%)`;
      ctx.beginPath();
      ctx.moveTo(...at(n / HUES));
      ctx.lineTo(...at((n + 1) / HUES));
      ctx.stroke();
    }
    ctx.lineCap = 'round';
  } else {
    ctx.lineWidth = t.radius * 1.5;
    ctx.beginPath();
    ctx.moveTo(t.x, t.y);
    ctx.lineTo(...at(1));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
