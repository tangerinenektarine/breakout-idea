/** Draws the room. Reads the game state but never changes it. */
import { BALL_R, BOOST_MULTIPLIER, ROOM_H, ROOM_W, speedAt, wallHealth } from '../game/balance.ts';
import { format, formatCount } from '../game/numbers.ts';
import type { Ball, GameEvent } from '../game/sim.ts';
import { type GameState, roomOf, type Side, SIDES } from '../game/state.ts';
import type { Look } from './looks.ts';

/** Front wall, then two more layers peeking out behind it. Distances outward from the room. */
const EDGES = [0, 7, 9.6, 11.4];
const BEHIND = [7, 9.6, 11.4, 11.4];
const MARGIN = 11.4;
const VIEW_W = ROOM_W + 2 * MARGIN;
const VIEW_H = ROOM_H + 2 * MARGIN;

const FONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif';

const SLIDE_TIME = 0.42;
const WIPE_TIME = 0.6;
const BRICKS = 9;
const MAX_CHUNKS = 140;
const MAX_POPUPS = 10;

interface WallView {
  slide: number; // seconds left until the next wall has moved up
  kick: number; // 0..1, jolt after a hit
  faded: number[]; // bricks already knocked out
}
interface Chunk { x: number; y: number; vx: number; vy: number; a: number; va: number; w: number; h: number; color: string; life: number }
interface Popup { x: number; y: number; text: string; life: number }

const sideLength = (side: Side) => (side % 2 === 0 ? ROOM_W : ROOM_H);

export class Renderer {
  reducedMotion = false;
  look: Look;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private scale = 1;
  private originX = 0;
  private originY = 0;
  private walls: WallView[] = SIDES.map(() => ({ slide: 0, kick: 0, faded: [] }));
  private chunks: Chunk[] = [];
  private popups: Popup[] = [];
  private shake = 0;
  private wipe = { x: 0, y: 0, from: 0, left: 0 };

  constructor(canvas: HTMLCanvasElement, look: Look) {
    this.look = look;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  resize(cssWidth: number, cssHeight: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    this.scale = Math.min(this.canvas.width / VIEW_W, this.canvas.height / VIEW_H);
    this.originX = this.canvas.width / 2 - (ROOM_W / 2) * this.scale;
    this.originY = this.canvas.height / 2 - (ROOM_H / 2) * this.scale;
  }

  /** Forget running effects and match the state, after loading or time away. */
  reset(state: GameState): void {
    this.chunks = [];
    this.popups = [];
    this.shake = 0;
    this.wipe.left = 0;
    for (const side of SIDES) {
      this.walls[side] = { slide: 0, kick: 0, faded: [] };
      while (this.fadeBrick(state, side, Math.random() * sideLength(side)));
    }
  }

  handle(events: GameEvent[], state: GameState): void {
    const calm = this.reducedMotion;
    for (const e of events) {
      const view = this.walls[e.side]!;
      if (e.type === 'hit') {
        this.fadeBrick(state, e.side, e.at);
        if (!calm) {
          view.kick = 1;
          this.burst(e.side, e.at, 2, state.walls[e.side].layer, 4);
        }
      } else if (e.type === 'break') {
        view.faded = [];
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

  /** Knock out the brick nearest to the hit, if the damage so far calls for it. */
  private fadeBrick(state: GameState, side: Side, at: number): boolean {
    const { faded } = this.walls[side]!;
    const { layer, hp } = state.walls[side];
    const wanted = Math.min(BRICKS - 1, Math.floor((1 - hp / wallHealth(layer)) * BRICKS));
    if (faded.length >= wanted) return false;
    const spot = (at / sideLength(side)) * BRICKS - 0.5;
    const standing = Array.from({ length: BRICKS }, (_, i) => i).filter((i) => !faded.includes(i));
    faded.push(standing.sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot))[0]!);
    return true;
  }

  private wallColor(layer: number): string {
    return this.look.walls[layer % this.look.walls.length]!;
  }

  private floorColor(room: number): string {
    return this.look.floors[room % this.look.floors.length]!;
  }

  private burst(side: Side, at: number, count: number, layer: number, spread: number): void {
    const color = this.wallColor(layer);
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
        color,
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
    ctx.fillStyle = this.look.css.ground;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const jolt = this.shake ** 2 * 1.6;
    const sx = (Math.random() - 0.5) * 2 * jolt;
    const sy = (Math.random() - 0.5) * 2 * jolt;
    ctx.setTransform(scale, 0, 0, scale, this.originX + sx * scale, this.originY + sy * scale);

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

    // A slab between two distances from the room, mitred at the corners.
    const slab = (a: number, b: number, from = 0, to = 1, gap = 0) => {
      const at = (f: number, d: number) => -d + f * (length + 2 * d);
      ctx.beginPath();
      ctx.moveTo(at(from, a) + gap, a);
      ctx.lineTo(at(to, a) - gap, a);
      ctx.lineTo(at(to, b) - gap, b);
      ctx.lineTo(at(from, b) + gap, b);
      ctx.closePath();
      ctx.fill();
    };
    for (let i = 2; i >= 1; i--) {
      if (edge[i + 1]! - edge[i]! < 0.1) continue;
      ctx.fillStyle = this.wallColor(layer + i);
      ctx.globalAlpha = i === 1 ? 0.45 : 0.2;
      slab(edge[i]! + 0.5, edge[i + 1]!);
    }
    const a = edge[0]!;
    const b = edge[1]!;
    ctx.fillStyle = this.wallColor(layer);
    if (this.look.bricks) {
      for (let i = 0; i < BRICKS; i++) {
        ctx.globalAlpha = view.faded.includes(i) ? 0.22 : 1;
        slab(a, b, i / BRICKS, (i + 1) / BRICKS, 0.4);
      }
    } else {
      const half = Math.max(0, hp / wallHealth(layer)) / 2;
      ctx.globalAlpha = 0.25;
      slab(a, b, 0, 1, 0.4);
      ctx.globalAlpha = 1;
      if (this.look.glow) {
        // Wider see-through copies: much cheaper on a phone than a blur.
        ctx.globalAlpha = 0.13 + view.kick * 0.15;
        slab(a - 2.5, b, 0.5 - half, 0.5 + half, 0.4);
        slab(a - 1.2, b, 0.5 - half, 0.5 + half, 0.4);
        ctx.globalAlpha = 1;
      }
      slab(a, b, 0.5 - half, 0.5 + half, 0.4);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    const [x, y] = place(side, length / 2, (a + b) / 2);
    ctx.save();
    ctx.translate(x, y);
    if (side % 2 === 1) ctx.rotate(side === 1 ? Math.PI / 2 : -Math.PI / 2);
    this.label(format(Math.ceil(hp)), 0, 0.3, 4.6, this.look.label, this.wallColor(layer));
    ctx.restore();
  }

  private label(text: string, x: number, y: number, size: number, color: string, halo: string): void {
    const { ctx } = this;
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = halo;
    ctx.lineWidth = size * 0.4;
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
      ctx.fillStyle = this.floorColor(wipe.from);
      ctx.fillRect(0, 0, ROOM_W, ROOM_H);
      ctx.beginPath();
      ctx.arc(wipe.x, wipe.y, 160 * t, 0, Math.PI * 2);
      ctx.fillStyle = this.wallColor(room);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(wipe.x, wipe.y, Math.max(0, 160 * t - 7), 0, Math.PI * 2);
      ctx.fillStyle = this.floorColor(room);
      ctx.fill();
    } else {
      ctx.fillStyle = this.floorColor(room);
      ctx.fillRect(0, 0, ROOM_W, ROOM_H);
    }
    const text = formatCount(room + 1);
    ctx.font = `900 ${Math.min(58, 125 / text.length) * (1 + pop)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = this.look.number;
    ctx.fillText(text, ROOM_W / 2, ROOM_H / 2 + 2);
    ctx.restore();
  }

  private drawBalls(state: GameState, balls: Ball[]): void {
    const { ctx } = this;
    const colors = this.look.balls;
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
        ctx.strokeStyle = colors[i % colors.length]!;
        ctx.lineWidth = BALL_R * 1.5;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - b.dx * len, b.y - b.dy * len);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
    balls.forEach((b, i) => {
      ctx.fillStyle = colors[i % colors.length]!;
      if (this.look.glow) {
        ctx.globalAlpha = 0.18;
        circle(ctx, b.x, b.y, BALL_R * 1.8);
        ctx.globalAlpha = 1;
      }
      circle(ctx, b.x, b.y, BALL_R);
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
      ctx.restore();
    }
  }

  private drawPopups(): void {
    for (const p of this.popups) {
      this.ctx.globalAlpha = Math.min(1, p.life * 2.5);
      this.label(p.text, p.x, p.y, 6.4, this.look.popup, this.look.floors[0]!);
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
