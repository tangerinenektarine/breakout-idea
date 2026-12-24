/** Colours used on the canvas. The page's own colours are at the top of src/index.html. */
export const GROUND = '#121316';
export const FLOOR = '#1b1c20';
export const BALL = '#ffffff';
export const TEXT = '#ffffff';
export const ROOM_NUMBER = 'rgba(255,255,255,0.055)';

const WALLS = ['#f25f5c', '#f7934c', '#f5c542', '#4fc47f', '#45aef0', '#9b7bf5'];

export function wallColor(layer: number): string {
  return WALLS[layer % WALLS.length]!;
}
