/** Draws the room. Reads the game state but never changes it. */
import { COLLECTOR, ROOM_H, ROOM_W, SPLITTER, wallUnit } from '../game/balance.ts';
import { idOf, isHeavy, kindOfBall } from '../game/kinds.ts';
import { format, formatCount } from '../game/numbers.ts';
import { type Ball, ballSpeed, type GameEvent, isSplit, sideLength } from '../game/sim.ts';
import { isGolden, rushLeft } from '../game/golden.ts';
import { helpsNow, splitParts } from '../game/talents.ts';
import { type GameState, isWaiting, roomOf, type Side, SIDES } from '../game/state.ts';
import { healthOf, isVault, roomsToVault } from '../game/vault.ts';
import { isMilestone, isSteel, milestoneRoom, nextSteel, STEEL_ROOMS, zoneOf, zoneStart } from '../game/zones.ts';
import { BRICKS, drain, fullWall } from './bricks.ts';
import { drawTrail, FLOORS, TRAIL_LENGTH } from './trails.ts';
import { BALL, GROUND, distantWallColor, MILESTONE, RIVET, ROOM_NUMBER, STEEL, TEXT, VAULT_STAR, VAULT_WALL, wallColor, zoneColor } from './colors.ts';

/** Front wall, then two more layers peeking out behind it. Distances outward from the room. */
const EDGES = [0, 7, 9.6, 11.4];
const MARGIN = 11.4;
const VIEW_W = ROOM_W + 2 * MARGIN;
/** In CSS pixels: the numbers on the walls stay readable in a small room. */
const SMALLEST_NUMBER = 11;
const VIEW_H = ROOM_H + 2 * MARGIN;

/** Zoomed out, every wall ahead is equally thick, and about this many fit on the screen. */
const RING = 7;
const ROOMS_AHEAD = 1000;

const FONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif';

const SLIDE_TIME = 0.42;
const WIPE_TIME = 0.6;
const COIN = '#f5c542';
const COIN_DARK = '#7a5406';
const SPLIT = '#6fe3b0';
const HEAVY_TAIL = '#9aa3b2';
const MAX_CHUNKS = 140;
const MAX_POPUPS = 10;

interface WallView {
  slide: number; // seconds left until the next wall has moved up
  kick: number; // 0..1, jolt after a hit
  bricks: number[]; // 0..1, what each brick has left
  flash: number[]; // 0..1, bricks that were just hit
  glow: number; // 0..1, just hit by a ball that helps another kind
  glowColor: string;
  dim: number; // 1 while waiting for the other walls, else 0; fades between
}
interface Chunk { x: number; y: number; vx: number; vy: number; a: number; va: number; w: number; h: number; color: string; life: number }
interface Popup { x: number; y: number; text: string; life: number; size: number }

export class Renderer {
  reducedMotion = false;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private scale = 1;
  private walls: WallView[] = SIDES.map(() => ({ slide: 0, kick: 0, bricks: fullWall(), flash: [], glow: 0, glowColor: BALL, dim: 0 }));
  private chunks: Chunk[] = [];
  private steel: CanvasGradient | undefined;
  private popups: Popup[] = [];
  private shake = 0;
  private time = 0;
  private topEdge: (layer: number) => number = () => 0;
  private roomSlide = 0; // seconds left until the walls ahead have moved in by one room
  private zoom = 1;
  private zoomTarget = 1;
  private wipe = { x: 0, y: 0, from: 0, left: 0 };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  resize(cssWidth: number, cssHeight: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    this.scale = Math.min(this.canvas.width / VIEW_W, this.canvas.height / VIEW_H);
    this.zoomBy(1);
  }

  /** CSS pixels between the bottom of the picture and the floor of the room. */
  get floorSpace(): number {
    return (this.canvas.height - ROOM_H * this.scale) / 2 / Math.min(window.devicePixelRatio || 1, 2);
  }

  /** 1 is the normal view. Smaller shows more of the walls ahead. */
  zoomBy(factor: number): void {
    const furthest = this.canvas.width / 2 / ((ROOM_W / 2 + ROOMS_AHEAD * RING) * this.scale);
    this.zoomTarget = Math.min(1, Math.max(furthest, this.zoomTarget * factor));
  }

  resetZoom(): void {
    this.zoomTarget = 1;
  }

  get zoomedOut(): boolean {
    return this.zoomTarget < 0.97;
  }

  /** Forget running effects and match the state, after loading or time away. */
  reset(state: GameState): void {
    this.chunks = [];
    this.popups = [];
    this.shake = 0;
    this.wipe.left = 0;
    this.roomSlide = 0;
    for (const side of SIDES) {
      this.walls[side] = { slide: 0, kick: 0, bricks: fullWall(), flash: [], glow: 0, glowColor: BALL, dim: isWaiting(state, side) ? 1 : 0 };
      // Where the earlier hits landed is not saved, so spread the damage around.
      const { layer, hp } = state.walls[side];
      const lost = 1 - hp / healthOf(state, layer);
      for (let i = 0; i < 20; i++) drain(this.walls[side]!.bricks, Math.random(), lost / 20);
    }
  }

  handle(events: GameEvent[], state: GameState): void {
    const calm = this.reducedMotion;
    for (const e of events) {
      const view = this.walls[e.side]!;
      if (e.type === 'hit') {
        const drained = drain(view.bricks, e.at / sideLength(e.side), e.share);
        if (!calm) for (const i of drained) view.flash[i] = 1;
        if (e.special && e.paid > 0) this.popup(e.side, e.at, `+${format(e.paid, state.unit)}`); // a Jackpot
        if (!calm) {
          this.walls[e.bounced]!.kick = 1;
          if (helpsNow(state, idOf(e.kind))) Object.assign(view, { glow: 1, glowColor: isHeavy(e.kind) ? '#e3e9f3' : e.kind === COLLECTOR ? COIN : e.kind === SPLITTER ? SPLIT : BALL });
          if (e.special) this.burst(e.side, e.at, 4, e.paid > 0 ? COIN : BALL, 6);
          this.burst(e.side, e.at, 2, e.paid > 0 || isGolden(state, e.side, state.walls[e.side].layer) ? COIN : colorOf(state, state.walls[e.side].layer), 4);
        }
        continue;
      }
      if (e.type === 'break') {
        view.bricks = fullWall();
        view.flash = [];
        if (e.start > 0) drain(view.bricks, e.at / sideLength(e.side), e.start);
        this.popup(e.side, e.at, `+${format(e.reward, state.unit)}`, e.golden ? 9 : undefined);
        if (!calm) {
          view.slide = SLIDE_TIME;
          this.shake = Math.max(this.shake, 0.6);
          this.burst(e.side, e.at, e.golden ? 60 : 20, e.golden ? COIN : colorOf(state, e.layer), sideLength(e.side) * (e.golden ? 1 : 0.8));
        }
        continue;
      }
      if (e.milestone > 0) {
        this.popups.push({ x: ROOM_W / 2, y: 22, text: `Room ${formatCount(e.room)} cleared`, life: 4, size: 9 });
        this.popups.push({ x: ROOM_W / 2, y: 33, text: `+${format(e.milestone, state.unit)} bonus`, life: 4, size: 9 });
      }
      if (e.prize) this.announce(e.prize.fast ? 'Vault open in time!' : 'Vault open', `+${format(e.prize.tokens, state.unit)} tokens`, ...(e.prize.fast ? ['★ 1 star back'] : []));
      // The last room of steel is never a milestone, so there is space.
      if (e.stars > 0) this.announce('★ You got a star');
      if (!calm) {
        const [x, y] = place(e.side, e.at, 0);
        // If a wipe is still running, keep the oldest colour underneath.
        if (this.wipe.left <= 0) this.wipe.from = e.room - 1;
        this.wipe = { ...this.wipe, x, y, left: WIPE_TIME };
        this.shake = 1;
        this.roomSlide = SLIDE_TIME;
      }
    }
  }

  /** Large lines in the room for a moment. */
  announce(...lines: string[]): void {
    lines.forEach((text, i) => this.popups.push({ x: ROOM_W / 2, y: 28 + 11 * i, text, life: 2.6, size: Math.min(9, 155 / text.length) }));
  }

  private burst(side: Side, at: number, count: number, color: string, spread: number): void {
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

  private popup(side: Side, at: number, text: string, size = 6.4): void {
    if (this.popups.length >= MAX_POPUPS) this.popups.shift();
    const length = sideLength(side);
    const [x, y] = place(side, Math.min(length - 14, Math.max(14, at)), -9);
    this.popups.push({ x: Math.min(ROOM_W - 12, Math.max(12, x)), y, text, life: size > 6.4 ? 1.8 : 1, size });
  }

  draw(state: GameState, balls: Ball[], dt: number): void {
    const { ctx } = this;
    this.advance(dt);
    for (const side of SIDES) {
      const view = this.walls[side]!;
      const goal = isWaiting(state, side) ? 1 : 0;
      view.dim += (goal - view.dim) * (this.reducedMotion ? 1 : 1 - Math.exp(-10 * dt));
    }
    const scale = this.scale * this.zoom;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = GROUND;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const jolt = this.shake ** 2 * 1.6;
    const sx = (Math.random() - 0.5) * 2 * jolt;
    const sy = (Math.random() - 0.5) * 2 * jolt;
    ctx.setTransform(scale, 0, 0, scale,
      this.canvas.width / 2 + (sx - ROOM_W / 2) * scale, this.canvas.height / 2 + (sy - ROOM_H / 2) * scale);

    for (const side of SIDES) this.drawWall(state, side, scale);
    this.drawMilestoneNumbers(state, scale);
    this.drawFloor(state);
    this.drawBalls(state, balls);
    this.drawChunks();
    this.drawPopups();
  }

  private advance(dt: number): void {
    this.time += dt;
    // Zoom in even steps of "twice as far", so it feels the same at every distance.
    this.zoom *= (this.zoomTarget / this.zoom) ** (this.reducedMotion ? 1 : 1 - Math.exp(-12 * dt));
    if (Math.abs(this.zoomTarget / this.zoom - 1) < 0.001) this.zoom = this.zoomTarget;
    this.roomSlide = Math.max(0, this.roomSlide - dt);
    this.shake = Math.max(0, this.shake - dt * 3.2);
    this.wipe.left = Math.max(0, this.wipe.left - dt);
    for (const w of this.walls) {
      w.slide = Math.max(0, w.slide - dt);
      w.kick = Math.max(0, w.kick - dt * 9);
      w.glow = Math.max(0, w.glow - dt * 1.6);
      w.flash = w.flash.map((f) => Math.max(0, f - dt * 6));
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

  private drawWall(state: GameState, side: Side, scale: number): void {
    const { ctx } = this;
    const view = this.walls[side]!;
    const { layer, hp } = state.walls[side];
    const length = sideLength(side);
    // Where this wall and the room are in the stack of layers; whole numbers when nothing moves.
    const front = layer - 1 + settle(view.slide);
    const room = roomOf(state) - 1 + settle(this.roomSlide);
    const lead = Math.max(0, front - room);
    const open = smooth((1 - this.zoom) / 0.25);

    /** Distance from the room to the inner edge of a layer. */
    const edge = (l: number) => {
      const steps = l - front;
      const near = steps <= 0 ? steps * EDGES[1]! : closedEdge(steps);
      if (open === 0) return near;
      // A side that is ahead of the others falls back in line over the next layers,
      // so that far away all four sides show the same room as one frame.
      const outOfLine = Math.min(1, Math.max(0, 1 - (steps - 1) / Math.max(20, lead * 4)));
      const far = RING * (l - room - lead * outOfLine);
      return near + (far - near) * open;
    };

    ctx.save();
    // Local axes: x runs along the wall, y points out of the room.
    if (side === 0) ctx.transform(1, 0, 0, -1, 0, 0);
    else if (side === 1) ctx.transform(0, 1, 1, 0, ROOM_W, 0);
    else if (side === 2) ctx.transform(1, 0, 0, 1, 0, ROOM_H);
    else ctx.transform(0, 1, -1, 0, 0, 0);

    // Part of the wall between two distances from the room. Only its ends are mitred.
    const slab = (a: number, b: number, from = 0, to = 1, gap = 0) => {
      const at = (f: number, d: number) => (f === 0 ? -d : f === 1 ? length + d : f * length);
      ctx.beginPath();
      ctx.moveTo(at(from, a) + gap, a);
      ctx.lineTo(at(to, a) - gap, a);
      ctx.lineTo(at(to, b) - gap, b);
      ctx.lineTo(at(from, b) + gap, b);
      ctx.closePath();
      ctx.fill();
    };
    if (side === 0) this.topEdge = edge;
    // A row of rivets along each edge of a steel wall, or of a whole stretch seen from far away.
    const reach = Math.max(this.canvas.width, this.canvas.height) / 2 / scale;
    const rivets = (a: number, b: number) => {
      const thick = b - a;
      const size = thick * 0.2;
      const gap = thick * 1.7;
      const count = Math.floor(Math.min(length / 2 + a, reach) / gap);
      ctx.fillStyle = RIVET;
      for (let i = -count; i <= count; i++) {
        for (const y of [a + thick * 0.27, b - thick * 0.27]) {
          ctx.fillRect(length / 2 + i * gap - size / 2, y - size / 2, size, size);
        }
      }
    };
    // A golden wall is a row of coins, so that it does not depend on its colour.
    const coins = (a: number, b: number) => {
      const thick = b - a;
      const gap = thick * 2.2;
      const count = Math.floor(Math.min(length / 2 + a, reach) / gap);
      ctx.fillStyle = COIN_DARK;
      for (let i = -count; i <= count; i++) circle(ctx, length / 2 + i * gap, (a + b) / 2, thick * 0.28);
    };
    this.drawAhead(state, side, layer, edge, slab, rivets, coins, open, scale);
    const vault = isVault(state, layer);
    const golden = !vault && isGolden(state, side, layer);
    const a = edge(layer) + view.kick * 0.7;
    const b = edge(layer + 1);
    for (let i = 0; i < BRICKS; i++) {
      const health = view.bricks[i]!;
      const flash = view.flash[i] ?? 0;
      ctx.fillStyle = vault ? VAULT_WALL : golden ? COIN : wallColor(layer);
      // A clear step between nearly out and out.
      const lit = health > 0 ? 0.35 + 0.65 * health : 0.1;
      ctx.globalAlpha = lit + (Math.min(lit, 0.22) - lit) * view.dim;
      slab(a, b, i / BRICKS, (i + 1) / BRICKS, 0.4);
      if (golden) {
        // A coin on every brick, and a shine that runs along the wall.
        const base = ctx.globalAlpha;
        const glint = this.reducedMotion ? 0.25 : Math.max(0, 1 - Math.abs(((this.time * 7) % (BRICKS * 2)) - i) / 1.6) * 0.75;
        ctx.fillStyle = '#fff3c4';
        ctx.globalAlpha = base * glint;
        slab(a, b, i / BRICKS, (i + 1) / BRICKS, 0.4);
        ctx.globalAlpha = base;
        const [x, y] = [((i + 0.5) / BRICKS) * length, (a + b) / 2];
        ctx.fillStyle = COIN_DARK;
        circle(ctx, x, y, 2.5);
        ctx.fillStyle = '#ffe9a3';
        circle(ctx, x, y, 1.9);
        ctx.fillStyle = COIN_DARK;
        ctx.fillRect(x - 0.35, y - 1.1, 0.7, 2.2);
      }
      if (vault) {
        // A star on every brick.
        ctx.fillStyle = VAULT_STAR;
        star(ctx, ((i + 0.5) / BRICKS) * length, (a + b) / 2, 2.3);
      } else if (isSteel(layer)) {
        // A plate: a bright edge, and a rivet in every corner. Also on a golden wall, because steel stays as tough.
        ctx.fillStyle = layer < state.breaker ? COIN : '#ffffff'; // golden while a steel breaker works
        const plate = ctx.globalAlpha;
        ctx.globalAlpha = plate * (layer < state.breaker ? 0.95 : 0.55);
        slab(a, a + (b - a) * 0.13, i / BRICKS, (i + 1) / BRICKS, 0.4);
        ctx.globalAlpha = plate;
        ctx.fillStyle = health > 0 ? RIVET : STEEL[1];
        // The end plates are cut off at an angle, so their outer rivets move with the edge.
        for (const y of [a + (b - a) * 0.32, b - (b - a) * 0.24]) {
          const from = i === 0 ? -y + 2.4 : (i / BRICKS) * length + 1.9;
          const to = i === BRICKS - 1 ? length + y - 2.4 : ((i + 1) / BRICKS) * length - 1.9;
          circle(ctx, from, y, 0.6);
          circle(ctx, to, y, 0.6);
        }
      }
      if (flash > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = flash * 0.35;
        slab(a, b, i / BRICKS, (i + 1) / BRICKS, 0.4);
      }
    }
    if (view.glow > 0 && open < 1) {
      // The wall lights up in the colour of the ball that helps, most along its inner edge.
      ctx.fillStyle = view.glowColor;
      ctx.globalAlpha = view.glow * 0.3 * (1 - open);
      slab(a, b);
      ctx.globalAlpha = view.glow * 0.8 * (1 - open);
      slab(a, a + (b - a) * 0.22);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    if (this.zoom < 0.6 || view.dim > 0.5) return; // too small to read, or nothing to count down
    const [x, y] = place(side, length / 2, (a + b) / 2);
    ctx.save();
    ctx.globalAlpha = Math.min(1, (this.zoom - 0.6) / 0.2) * (1 - view.dim * 2);
    ctx.translate(x, y);
    if (side % 2 === 1) ctx.rotate(side === 1 ? Math.PI / 2 : -Math.PI / 2);
    const pixels = this.scale / Math.min(window.devicePixelRatio || 1, 2);
    this.label(format(Math.ceil(hp), wallUnit(layer)), 0, 0.3, Math.max(4.6, SMALLEST_NUMBER / pixels));
    ctx.restore();
  }

  /** The walls behind the front one: two normally, about a thousand when zoomed out. */
  private drawAhead(
    state: GameState, side: Side, layer: number, edge: (l: number) => number, slab: (a: number, b: number) => void,
    rivets: (a: number, b: number) => void, coins: (a: number, b: number) => void, open: number, scale: number,
  ): void {
    const { ctx } = this;
    const reach = Math.max(this.canvas.width, this.canvas.height) / 2 / scale;
    const end = open === 0 ? layer + 3 : layer + Math.ceil(reach / RING) + 1;
    // How thick a wall is on screen decides how much of its own shade is left.
    const thickness = (RING * scale) / Math.min(window.devicePixelRatio || 1, 2);
    const detail = open === 0 ? 1 : smooth((thickness - 1.5) / 4);
    const strength = 0.8 * open;
    const pixel = Math.min(window.devicePixelRatio || 1, 2) / scale;
    // When single walls are too thin for rivets, a whole stretch of steel gets them.
    const stretchRivets = () => {
      ctx.globalAlpha = open;
      for (let l = nextSteel(layer + 1); l < end; l = nextSteel(l + STEEL_ROOMS)) {
        const outer = edge(l - (l % 10) + STEEL_ROOMS);
        if ((outer - edge(l)) / pixel > 4) rivets(edge(l), outer);
      }
    };
    if (detail === 0) {
      ctx.globalAlpha = strength;
      for (let zone = zoneOf(layer + 1); zoneStart(zone) < end; zone++) {
        ctx.fillStyle = zoneColor(zone);
        slab(edge(Math.max(layer + 1, zoneStart(zone))), edge(zoneStart(zone + 1)));
      }
      for (let l = nextSteel(layer + 1); l < end; l = nextSteel(l + STEEL_ROOMS)) {
        const outer = edge(l - (l % 10) + STEEL_ROOMS);
        ctx.fillStyle = STEEL[1];
        slab(edge(l), outer);
      }
      stretchRivets();
      // Milestones stay visible as a thin line, however far away.
      ctx.globalAlpha = open;
      ctx.fillStyle = MILESTONE;
      for (let zone = zoneOf(layer + 1); milestoneRoom(zone) <= end; zone++) {
        const inner = edge(milestoneRoom(zone) - 1);
        slab(inner, Math.max(inner + 1.5 * pixel, edge(milestoneRoom(zone))));
      }
      ctx.fillStyle = COIN;
      for (let l = layer + 1; l < end; l++) if (isGolden(state, side, l)) slab(edge(l), Math.max(edge(l) + pixel, edge(l + 1)));
      return;
    }
    for (let l = layer + 1; l < end; l++) {
      const closed = l === layer + 1 ? 0.45 : l === layer + 2 ? 0.2 : 0;
      const a = edge(l);
      const b = edge(l + 1);
      if (b - a < 0.1) continue;
      ctx.globalAlpha = closed * (1 - open) + (isMilestone(l) ? open : strength);
      const vault = isVault(state, l);
      const golden = !vault && isGolden(state, side, l);
      ctx.fillStyle = vault ? VAULT_WALL : golden ? COIN : distantWallColor(l, detail);
      if (vault || golden) ctx.globalAlpha = Math.max(ctx.globalAlpha, open);
      slab(a + 0.5 * detail, b);
      if (golden) {
        if ((b - a) / pixel > 4) coins(a + 0.5 * detail, b);
      } else if (isSteel(l) && (b - a) / pixel > 4) rivets(a + 0.5 * detail, b);
    }
    if (open > 0 && RING / pixel <= 4) stretchRivets();
  }

  /** Room numbers on the milestone frames, where there is space for them. */
  private drawMilestoneNumbers(state: GameState, scale: number): void {
    if (this.zoom > 0.75) return;
    const { ctx, topEdge } = this;
    const size = (13 * Math.min(window.devicePixelRatio || 1, 2)) / scale;
    const top = this.canvas.height / 2 / scale - ROOM_H / 2;
    const { layer } = state.walls[0];
    let last = topEdge(layer + 1);
    ctx.globalAlpha = Math.min(1, (0.75 - this.zoom) / 0.15);
    for (let zone = zoneOf(layer + 1); ; zone++) {
      const room = milestoneRoom(zone);
      const y = (topEdge(room - 1) + topEdge(room)) / 2;
      if (y + size * 0.7 > top) break;
      if (y - last < size * 1.5) continue;
      this.label(formatCount(room), ROOM_W / 2, -y, size);
      last = y;
    }
    ctx.globalAlpha = 1;
  }

  private label(text: string, x: number, y: number, size: number): void {
    const { ctx } = this;
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = GROUND;
    ctx.lineWidth = size * 0.4;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = TEXT;
    ctx.fillText(text, x, y);
  }

  private drawFloor(state: GameState): void {
    const { ctx, wipe } = this;
    const floor = FLOORS[state.looks.floor];
    const room = roomOf(state);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, ROOM_W, ROOM_H);
    ctx.clip();
    let pop = 0;
    if (wipe.left > 0) {
      const t = 1 - wipe.left / WIPE_TIME;
      pop = Math.sin(t * Math.PI) * 0.18;
      ctx.fillStyle = floor;
      ctx.fillRect(0, 0, ROOM_W, ROOM_H);
      ctx.beginPath();
      ctx.arc(wipe.x, wipe.y, 160 * t, 0, Math.PI * 2);
      ctx.fillStyle = colorOf(state, room);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(wipe.x, wipe.y, Math.max(0, 160 * t - 7), 0, Math.PI * 2);
      ctx.fillStyle = floor;
      ctx.fill();
    } else {
      ctx.fillStyle = floor;
      ctx.fillRect(0, 0, ROOM_W, ROOM_H);
    }
    const text = formatCount(room + 1);
    ctx.font = `900 ${Math.min(58, 125 / text.length) * (1 + pop)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ROOM_NUMBER;
    ctx.fillText(text, ROOM_W / 2, ROOM_H / 2 + 2);
    const rush = rushLeft(state);
    const ahead = roomsToVault(state);
    if (ahead !== null && state.vault) {
      const left = Math.ceil(state.vault.left);
      this.note(ahead > 0 ? `Vault in ${ahead} ${ahead === 1 ? 'room' : 'rooms'}` : left > 0 ? `Vault: ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Vault: too late for the star', VAULT_STAR);
    } else if (rush > 0) this.note(`${formatCount(rush)} golden ${rush === 1 ? 'room' : 'rooms'}`, COIN);
    ctx.restore();
  }

  /** A line under the room number, for what goes on for some rooms. */
  private note(text: string, color: string): void {
    const { ctx } = this;
    const pixels = this.scale / Math.min(window.devicePixelRatio || 1, 2);
    ctx.font = `800 ${Math.max(6.4, 13 / pixels)}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.75;
    ctx.fillText(text, ROOM_W / 2, ROOM_H / 2 + 30);
    ctx.globalAlpha = 1;
  }

  private drawBalls(state: GameState, balls: Ball[]): void {
    const { ctx } = this;
    const boosted = state.boostSeconds > 0;
    const { trail } = state.looks;
    if (!this.reducedMotion) {
      ctx.lineCap = 'round';
      for (const [i, b] of balls.entries()) {
        const kind = kindOfBall(state, i);
        const r = kind.radius;
        const tail = Math.min(34, ballSpeed(state, kind, boosted) * 0.085) * TRAIL_LENGTH[trail];
        // Only back to the last bounce, so a tail never sticks through a wall.
        const backX = (b.dx > 0 ? b.x - r : ROOM_W - r - b.x) / Math.abs(b.dx);
        const backY = (b.dy > 0 ? b.y - r : ROOM_H - r - b.y) / Math.abs(b.dy);
        const len = Math.max(0, Math.min(tail, backX, backY));
        drawTrail(ctx, trail, {
          x: b.x, y: b.y, dx: b.dx, dy: b.dy, radius: r, length: len, time: this.time, alpha: boosted && kind.boosts ? 0.5 : 0.28,
          color: isHeavy(kind) ? HEAVY_TAIL : kind === COLLECTOR ? COIN : kind === SPLITTER ? SPLIT : BALL,
        });
      }
      ctx.globalAlpha = 1;
    }
    for (const [i, b] of balls.entries()) {
      const kind = kindOfBall(state, i);
      ctx.fillStyle = BALL;
      if (isHeavy(kind)) {
        // Polished steel: light from the upper left.
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.scale(kind.radius, kind.radius);
        ctx.fillStyle = this.steel ??= steel(ctx, 1);
        circle(ctx, 0, 0, 1);
        ctx.restore();
        continue;
      }
      if (kind === COLLECTOR) {
        // A coin with a slot.
        ctx.fillStyle = COIN;
        circle(ctx, b.x, b.y, kind.radius);
        ctx.fillStyle = COIN_DARK;
        ctx.fillRect(b.x - 0.55, b.y - 1.6, 1.1, 3.2);
        continue;
      }
      if (kind === SPLITTER) {
        // Pieces with gaps between them. Once split, each ball shows only its own piece, a little larger.
        const pieces = splitParts(state);
        const split = isSplit(b);
        ctx.fillStyle = SPLIT;
        for (const piece of split ? [b.part] : Array.from({ length: pieces }, (_, n) => n)) {
          // Two halves lie left and right. Of three, one is on top.
          const middle = pieces === 2 ? Math.PI * (1 - piece) : Math.PI * ((2 * piece) / pieces - 0.5);
          const size = split ? kind.radius * (pieces === 2 ? 1 : 1.35) : kind.radius - 0.6;
          const out = split ? -size * (pieces === 2 ? 0.4 : 0.55) : 0.6;
          const [x, y] = [b.x + Math.cos(middle) * out, b.y + Math.sin(middle) * out];
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.arc(x, y, size, middle - Math.PI / pieces, middle + Math.PI / pieces);
          ctx.fill();
        }
        continue;
      }
      circle(ctx, b.x, b.y, kind.radius);
    }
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
      this.label(p.text, p.x, p.y, p.size);
    }
    this.ctx.globalAlpha = 1;
  }
}

function steel(ctx: CanvasRenderingContext2D, r: number): CanvasGradient {
  const g = ctx.createRadialGradient(-r * 0.4, -r * 0.45, 0, 0, 0, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, '#d3d9e3');
  g.addColorStop(0.7, '#8791a1');
  g.addColorStop(0.9, '#59616f');
  g.addColorStop(1, '#aeb7c5');
  return g;
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** The colour of the walls of this layer, without gold. */
const colorOf = (state: GameState, layer: number): string => (isVault(state, layer) ? VAULT_WALL : wallColor(layer));

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let n = 0; n < 10; n++) {
    const a = (n * Math.PI) / 5 - Math.PI / 2;
    const d = n % 2 === 0 ? r : r * 0.48;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.fill();
}

/** World position of a point on a wall: `along` it, and `out` from the room. */
function place(side: Side, along: number, out: number): [number, number] {
  if (side === 0) return [along, -out];
  if (side === 1) return [ROOM_W + out, along];
  if (side === 2) return [along, ROOM_H + out];
  return [-out, along];
}

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** 0 to 1 while a slide runs out, slightly overshooting as the next wall slams in. */
function settle(secondsLeft: number): number {
  const left = secondsLeft / SLIDE_TIME;
  return 1 - left ** 3 * (1 - 1.6 * (1 - left));
}

/** Normal view: distance to the wall `steps` behind the front one. */
function closedEdge(steps: number): number {
  const i = Math.min(EDGES.length - 1, Math.floor(steps));
  const from = EDGES[i]!;
  return from + ((EDGES[i + 1] ?? from) - from) * (steps - i);
}
