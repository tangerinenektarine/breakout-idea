import { isMilestone, isSteel, zoneOf, zoneStart } from '../game/zones.ts';

/** Colours used on the canvas. The page's own colours are at the top of src/index.html. */
export const GROUND = '#121316';
export const FLOOR = '#1b1c20';
export const BALL = '#ffffff';
export const TEXT = '#ffffff';
export const ROOM_NUMBER = 'rgba(255,255,255,0.055)';

/**
 * One colour family per zone. The first shade is the colour of the whole zone seen
 * from far away. The order alternates so that neighbouring walls differ clearly. Blue and yellow are
 * darker than the buttons in those colours, so that walls never look like something to tap.
 */
const FAMILIES = [
  ['#ee4b55', '#b02a45', '#ff938f', '#c93420'],
  ['#f58a3c', '#c25a1a', '#ffc27d', '#d66a10'],
  ['#bf9b22', '#7d5e0b', '#dcbf6c', '#946b12'],
  ['#4fc47f', '#278a5c', '#9be8ad', '#35a04e'],
  ['#3080ba', '#1c4f84', '#5e97bf', '#194f88'],
  ['#9b7bf5', '#6b48c9', '#c9b4ff', '#7a50d8'],
] as const;

export function zoneColor(zone: number): string {
  return FAMILIES[zone % FAMILIES.length]![0];
}

/** Walls of milestone rooms, in every zone. */
export const MILESTONE = '#fff6d6';

/** Steel walls, in every zone. They also have rivets, so they do not depend on colour. */
export const STEEL = ['#8f99a9', '#bcc5d2'] as const;
export const RIVET = '#444c59';
/** Walls of a vault, in the colour of stars. They also have a star on every brick. */
export const VAULT_WALL = '#7d5fd3';
export const VAULT_STAR = '#e6dbff';

export function wallColor(layer: number): string {
  if (isSteel(layer)) return STEEL[layer % 2]!;
  if (isMilestone(layer)) return MILESTONE;
  const zone = zoneOf(layer);
  const shades = FAMILIES[zone % FAMILIES.length]!;
  return shades[(layer - zoneStart(zone)) % shades.length]!;
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** A wall seen from further away: 1 is its own shade, 0 the colour of its whole zone. */
export function distantWallColor(layer: number, detail: number): string {
  if (detail >= 1 || isMilestone(layer) || isSteel(layer)) return wallColor(layer);
  const own = channels(wallColor(layer));
  const zone = channels(zoneColor(zoneOf(layer)));
  return `rgb(${own.map((c, i) => Math.round(zone[i]! + (c - zone[i]!) * detail)).join()})`;
}
