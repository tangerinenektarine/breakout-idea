/** Draws the room. Reads the game state but never changes it. */
import { BALL_R, BOOST_MULTIPLIER, ROOM_H, ROOM_W, speedAt, wallHealth } from '../game/balance.ts';
import { format, formatCount } from '../game/numbers.ts';
import type { Ball, GameEvent } from '../game/sim.ts';
import { type GameState, roomOf, type Side, SIDES } from '../game/state.ts';
import { floorFor, makePatterns, paperFor, TILE } from './wallpaper.ts';

/** Front wall, then two more layers peeking out behind it. Distances outward from the room. */
const EDGES = [0, 7, 9.6, 11.4];
const BEHIND = [7, 9.6, 11.4, 11.4];
const MARGIN = 11.4;
const VIEW_W = ROOM_W + 2 * MARGIN;
const VIEW_H = ROOM_H + 2 * MARGIN;

const INK = '#1c1a26';
const VOID = '#0a262c';
const FONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif';
const BALLS = ['#e2513c', '#2f5fd0', '#f2b632', '#1f8a7d', '#f08bb4', '#70429f'];

const SLIDE_TIME = 0.42;
const WIPE_TIME = 0.6;
const MAX_CRACKS = 9;
const MAX_CHUNKS = 140;
const MAX_POPUPS = 10;

interface WallView {
  slide: number; // seconds left until the next wall has moved up
  kick: number; // 0..1, jolt after a hit
  cracks: Path2D[];
}
interface Chunk { x: number; y: number; vx: number; vy: number; a: number; va: number; w: number; h: number; color: string; life: number }
interface Popup { x: number; y: number; text: string; life: number }

const sideLength = (side: Side) => (side % 2 === 0 ? ROOM_W : ROOM_H);

export class Renderer {
  reducedMotion = false;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private scale = 1;
  private originX = 0;
  private originY = 0;
  private patterns!: ReturnType<typeof makePatterns>;
  private walls: WallView[] = SIDES.map(() => ({ slide: 0, kick: 0, cracks: [] }));
  private chunks: Chunk[] = [];
  private popups: Popup[] = [];
  private shake = 0;
  private wipe = { x: 0, y: 0, from: 0, left: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.patterns = makePatterns(this.ctx, 1);
  }

  resize(cssWidth: number, cssHeight: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    this.scale = Math.min(this.canvas.width / VIEW_W, this.canvas.height / VIEW_H);
    this.originX = this.canvas.width / 2 - (ROOM_W / 2) * this.scale;
    this.originY = this.canvas.height / 2 - (ROOM_H / 2) * this.scale;
    this.patterns = makePatterns(this.ctx, this.scale);
  }

  /** Forget running effects and match the state, after loading or time away. */
  reset(state: GameState): void {
    this.chunks = [];
    this.popups = [];
    this.shake = 0;
    this.wipe.left = 0;
    for (const side of SIDES) {
      this.walls[side] = { slide: 0, kick: 0, cracks: [] };
      while (this.addCrack(state, side, Math.random() * sideLength(side)));
    }
  }

  handle(events: GameEvent[], state: GameState): void {
    const calm = this.reducedMotion;
    for (const e of events) {
      const view = this.walls[e.side]!;
      if (e.type === 'hit') {
        this.addCrack(state, e.side, e.at);
        if (!calm) {
          view.kick = 1;
          this.burst(e.side, e.at, 2, state.walls[e.side].layer, 4);
        }
      } else if (e.type === 'break') {
        view.cracks = [];
        this.popup(e.side, e.at, `+${format(e.reward)}`);
        if (!calm) {
          view.slide = SLIDE_TIME;
          this.shake = Math.max(this.shake, 0.6);
          this.burst(e.side, e.at, 20, e.layer, sideLength(e.side) * 0.8);
        }
      } else if (!calm) {
        const [x, y] = place(e.side, e.at, 0);
        // If a wipe is still running, keep the oldest colour underneath.
        if (this.wipe.left <= 0) this.wipe.from = e.room - 1;
        this.wipe = { ...this.wipe, x, y, left: WIPE_TIME };
        this.shake = 1;
      }
    }
  }

  private addCrack(state: GameState, side: Side, at: number): boolean {
    const view = this.walls[side]!;
    const { layer, hp } = state.walls[side];
    const wanted = Math.ceil((1 - hp / wallHealth(layer)) * MAX_CRACKS);
    if (view.cracks.length >= wanted) return false;
    const path = new Path2D();
    const depth = EDGES[1]!;
    for (const lean of [-1, 0.2, 1.1]) {
      let x = at;
      path.moveTo(x, 0);
      const reach = lean === 0.2 ? 4 : 3;
      for (let i = 1; i <= reach; i++) {
        x += lean * 1.8 + (Math.random() - 0.5) * 2.4;
        path.lineTo(x, (i / 4) * depth);
      }
    }
    view.cracks.push(path);
    return true;
  }

  private burst(side: Side, at: number, count: number, layer: number, spread: number): void {
    const paper = paperFor(layer);
    for (let i = 0; i < count && this.chunks.length < MAX_CHUNKS; i++) {
      const big = count > 4;
      const along = Math.min(sideLength(side), Math.max(0, at + (Math.random() - 0.5) * spread));
      const [x, y] = place(side, along, big ? Math.random() * 6 : 0);
      const [ix, iy] = place(side, along, -1);
      const [ox, oy] = place(side, along, 0);
      const inward = big ? 18 + Math.random() * 60 : 12 + Math.random() * 18;
      const drift = (Math.random() - 0.5) * (big ? 70 : 40);
      const size = big ? 2 + Math.random() * 4 : 0.9 + Math.random();
      this.chunks.push({
        x, y,
        vx: (ix - ox) * inward + (iy - oy) * drift,
        vy: (iy - oy) * inward + (ix - ox) * drift,
        a: Math.random() * 6, va: (Math.random() - 0.5) * 14,
        w: size, h: size * (0.5 + Math.random() * 0.5),
        color: i % 3 === 0 ? '#fffaf0' : i % 3 === 1 ? paper.ink : paper.base,
        life: big ? 0.6 + Math.random() * 0.4 : 0.3,
      });
    }
  }

  private popup(side: Side, at: number, text: string): void {
    if (this.popups.length >= MAX_POPUPS) this.popups.shift();
    const length = sideLength(side);
    const [x, y] = place(side, Math.min(length - 14, Math.max(14, at)), -9);
    this.popups.push({ x: Math.min(ROOM_W - 12, Math.max(12, x)), y, text, life: 1 });
  }

  draw(state: GameState, balls: Ball[], dt: number): void {
    const { ctx, scale } = this;
    this.advance(dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#123b43';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const jolt = this.shake ** 2 * 1.6;
    const sx = (Math.random() - 0.5) * 2 * jolt;
    const sy = (Math.random() - 0.5) * 2 * jolt;
    ctx.setTransform(scale, 0, 0, scale, this.originX + sx * scale, this.originY + sy * scale);

    ctx.fillStyle = VOID;
    ctx.fillRect(-MARGIN, -MARGIN, VIEW_W, VIEW_H);
    for (const side of SIDES) this.drawWall(state, side);
    this.drawFloor(state);
    this.drawBalls(state, balls);
    this.drawChunks();
    this.drawPopups();
  }

  private advance(dt: number): void {
    this.shake = Math.max(0, this.shake - dt * 3.2);
    this.wipe.left = Math.max(0, this.wipe.left - dt);
    for (const w of this.walls) {
      w.slide = Math.max(0, w.slide - dt);
      w.kick = Math.max(0, w.kick - dt * 9);
    }
    const drag = Math.exp(-3.5 * dt);
    for (const c of this.chunks) {
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= drag;
      c.vy *= drag;
      c.a += c.va * dt;
      c.life -= dt;
    }
    this.chunks = this.chunks.filter((c) => c.life > 0);
    for (const p of this.popups) {
      p.life -= dt;
      if (!this.reducedMotion) p.y -= dt * 7;
    }
    this.popups = this.popups.filter((p) => p.life > 0);
  }

  private drawWall(state: GameState, side: Side): void {
    const { ctx } = this;
    const view = this.walls[side]!;
    const { layer, hp } = state.walls[side];
    const length = sideLength(side);
    const t = 1 - view.slide / SLIDE_TIME;
    const ease = 1 - (1 - t) ** 3 * (1 - 1.6 * t); // slight overshoot as the next wall slams in
    const edge = EDGES.map((e, i) => BEHIND[i]! + (e - BEHIND[i]!) * ease);
    edge[0]! += view.kick * 0.7;

    ctx.save();
    // Local axes: x runs along the wall, y points out of the room.
    if (side === 0) ctx.transform(1, 0, 0, -1, 0, 0);
    else if (side === 1) ctx.transform(0, 1, 1, 0, ROOM_W, 0);
    else if (side === 2) ctx.transform(1, 0, 0, 1, 0, ROOM_H);
    else ctx.transform(0, 1, -1, 0, 0, 0);

    for (let i = 2; i >= 0; i--) {
      const a = edge[i]!;
      const b = edge[i + 1]!;
      if (b - a < 0.05) continue;
      ctx.beginPath();
      ctx.moveTo(-a, a);
      ctx.lineTo(length + a, a);
      ctx.lineTo(length + b, b);
      ctx.lineTo(-b, b);
      ctx.closePath();
      ctx.save();
      const k = TILE / this.patterns.tilePx;
      ctx.scale(k, k);
      ctx.fillStyle = this.patterns.fills[(layer + i) % this.patterns.fills.length]!;
      ctx.fill();
      ctx.restore();
      if (i > 0) {
        ctx.fillStyle = `rgba(10,30,36,${i * 0.22})`;
        ctx.fill();
      }
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }

    const front = edge[0]!;
    ctx.translate(0, front);
    ctx.lineJoin = 'round';
    for (const c of view.cracks) {
      ctx.strokeStyle = '#fffaf0';
      ctx.lineWidth = 1.5;
      ctx.stroke(c);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.7;
      ctx.stroke(c);
    }
    // Skirting board along the room: shows the health that is left.
    const left = Math.max(0, hp / wallHealth(layer));
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, length, 1.5);
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect((length * (1 - left)) / 2, 0.35, length * left, 0.8);
    ctx.restore();

    // The number stays upright on top and bottom and reads along the side walls.
    const [x, y] = place(side, length / 2, front + 4.2);
    ctx.save();
    ctx.translate(x, y);
    if (side % 2 === 1) ctx.rotate(side === 1 ? Math.PI / 2 : -Math.PI / 2);
    this.label(format(Math.ceil(hp)), 0, 0, 4.6, '#fff');
    ctx.restore();
  }

  private label(text: string, x: number, y: number, size: number, color: string): void {
    const { ctx } = this;
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = size * 0.36;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  private drawFloor(state: GameState): void {
    const { ctx, wipe } = this;
    const room = roomOf(state);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, ROOM_W, ROOM_H);
    ctx.clip();
    let pop = 0;
    if (wipe.left > 0) {
      const t = 1 - wipe.left / WIPE_TIME;
      pop = Math.sin(t * Math.PI) * 0.18;
      ctx.fillStyle = floorFor(wipe.from);
      ctx.fillRect(0, 0, ROOM_W, ROOM_H);
      ctx.beginPath();
      ctx.arc(wipe.x, wipe.y, 160 * t, 0, Math.PI * 2);
      ctx.fillStyle = '#fffaf0';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(wipe.x, wipe.y, Math.max(0, 160 * t - 7), 0, Math.PI * 2);
      ctx.fillStyle = floorFor(room);
      ctx.fill();
    } else {
      ctx.fillStyle = floorFor(room);
      ctx.fillRect(0, 0, ROOM_W, ROOM_H);
    }
    const text = formatCount(room + 1);
    ctx.font = `900 ${Math.min(58, 125 / text.length) * (1 + pop)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(28,26,38,0.1)';
    ctx.fillText(text, ROOM_W / 2, ROOM_H / 2 + 2);
    ctx.restore();
  }

  private drawBalls(state: GameState, balls: Ball[]): void {
    const { ctx } = this;
    const boosted = state.boostSeconds > 0;
    if (!this.reducedMotion) {
      const speed = speedAt(state.levels.speed) * (boosted ? BOOST_MULTIPLIER : 1);
      const tail = Math.min(34, speed * 0.085);
      ctx.lineCap = 'round';
      ctx.globalAlpha = boosted ? 0.5 : 0.28;
      balls.forEach((b, i) => {
        // Only back to the last bounce, so a tail never sticks through a wall.
        const backX = (b.dx > 0 ? b.x - BALL_R : ROOM_W - BALL_R - b.x) / Math.abs(b.dx);
        const backY = (b.dy > 0 ? b.y - BALL_R : ROOM_H - BALL_R - b.y) / Math.abs(b.dy);
        const len = Math.max(0, Math.min(tail, backX, backY));
        ctx.strokeStyle = BALLS[i % BALLS.length]!;
        ctx.lineWidth = BALL_R * 1.5;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - b.dx * len, b.y - b.dy * len);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
    balls.forEach((b, i) => {
      ctx.fillStyle = INK;
      circle(ctx, b.x, b.y, BALL_R);
      ctx.fillStyle = BALLS[i % BALLS.length]!;
      circle(ctx, b.x, b.y, BALL_R - 0.6);
      ctx.fillStyle = '#fffaf0';
      circle(ctx, b.x - 0.8, b.y - 0.9, 0.7);
    });
  }

  private drawChunks(): void {
    const { ctx } = this;
    for (const c of this.chunks) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, c.life * 3);
      ctx.translate(c.x, c.y);
      ctx.rotate(c.a);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.35;
      ctx.strokeRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }
  }

  private drawPopups(): void {
    for (const p of this.popups) {
      this.ctx.globalAlpha = Math.min(1, p.life * 2.5);
      this.label(p.text, p.x, p.y, 6.4, '#ffd34d');
    }
    this.ctx.globalAlpha = 1;
  }
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** World position of a point on a wall: `along` it, and `out` from the room. */
function place(side: Side, along: number, out: number): [number, number] {
  if (side === 0) return [along, -out];
  if (side === 1) return [ROOM_W + out, along];
  if (side === 2) return [along, ROOM_H + out];
  return [-out, along];
}
