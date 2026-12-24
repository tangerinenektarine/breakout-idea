/** Every wall layer has its own wallpaper. All shapes are drawn here, no image files. */
export interface Paper {
  base: string;
  ink: string;
  draw: (c: CanvasRenderingContext2D) => void;
}

/** Tile edge in world units. */
export const TILE = 6;

const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
};
const poly = (c: CanvasRenderingContext2D, ...p: number[]) => {
  c.beginPath();
  for (let i = 0; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
  c.closePath();
  c.fill();
};

export const PAPERS: readonly Paper[] = [
  { base: '#e2513c', ink: '#ffc9b0', draw: (c) => { dot(c, 1.5, 1.5, 0.8); dot(c, 4.5, 4.5, 0.8); } },
  { base: '#2f5fd0', ink: '#8fb4ff', draw: (c) => { c.fillRect(0, 0, 1.6, 6); c.fillRect(3, 0, 0.6, 6); } },
  { base: '#f2b632', ink: '#c4641f', draw: (c) => poly(c, 3, 0.9, 4.7, 3, 3, 5.1, 1.3, 3) },
  { base: '#1f8a7d', ink: '#a9ecd3', draw: (c) => {
    c.beginPath();
    for (const [x, y] of [[3, 0], [0, 3], [6, 3]] as const) { c.moveTo(x + 2.4, y); c.arc(x, y, 2.4, 0, Math.PI); }
    c.stroke();
  } },
  { base: '#f08bb4', ink: '#a82a5e', draw: (c) => {
    for (const y of [1.2, 4.2]) { c.beginPath(); c.moveTo(-1, y - 1); c.lineTo(0, y); c.lineTo(1.5, y + 1.5); c.lineTo(3, y); c.lineTo(4.5, y + 1.5); c.lineTo(6, y); c.lineTo(7, y + 1); c.stroke(); }
  } },
  { base: '#70429f', ink: '#f6c94b', draw: (c) => { c.fillRect(2.6, 1.4, 0.8, 3.2); c.fillRect(1.4, 2.6, 3.2, 0.8); } },
  { base: '#a8c83a', ink: '#4c7a25', draw: (c) => {
    c.fillRect(0, 0, 6, 0.45); c.fillRect(0, 3, 6, 0.45); c.fillRect(1.2, 0, 0.45, 3); c.fillRect(4.2, 3, 0.45, 3);
  } },
  { base: '#6fc5e8', ink: '#1f6a96', draw: (c) => { c.fillRect(0, 0, 1.5, 1.5); c.fillRect(3, 3, 1.5, 1.5); c.fillRect(1.5, 1.5, 1.5, 1.5); c.fillRect(4.5, 4.5, 1.5, 1.5); } },
];

export function paperFor(layer: number): Paper {
  return PAPERS[layer % PAPERS.length]!;
}

const FLOORS = ['#ffe3d3', '#d9e9ff', '#ffefb5', '#d3f1e3', '#ffdbe8'];
export function floorFor(room: number): string {
  return FLOORS[room % FLOORS.length]!;
}

/** Repeating fill for each paper, sharp at `scale` device pixels per world unit. */
export function makePatterns(ctx: CanvasRenderingContext2D, scale: number): { fills: CanvasPattern[]; tilePx: number } {
  const tilePx = Math.max(8, Math.round(TILE * scale));
  const fills = PAPERS.map((p) => {
    const tile = document.createElement('canvas');
    tile.width = tile.height = tilePx;
    const c = tile.getContext('2d')!;
    c.scale(tilePx / TILE, tilePx / TILE);
    c.fillStyle = p.base;
    c.fillRect(0, 0, TILE, TILE);
    c.fillStyle = c.strokeStyle = p.ink;
    c.lineWidth = 0.7;
    p.draw(c);
    return ctx.createPattern(tile, 'repeat')!;
  });
  return { fills, tilePx };
}
