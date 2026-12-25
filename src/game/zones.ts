/**
 * Milestone rooms, and the zones between them. Each zone ends at a milestone.
 * Rooms are numbered from 1, as the player sees them. Layers are numbered from 0.
 */
const EARLY = [10, 25, 50, 100, 150, 200, 300, 400, 500, 750, 1000];
const LAST = EARLY[EARLY.length - 1]!;
const LATER_GAP = 250;

/** The last room of a zone. Zones are numbered from 0. */
export function milestoneRoom(zone: number): number {
  return EARLY[zone] ?? LAST + LATER_GAP * (zone - EARLY.length + 1);
}

export function zoneOf(layer: number): number {
  const room = layer + 1;
  if (room > LAST) return EARLY.length - 1 + Math.ceil((room - LAST) / LATER_GAP);
  return EARLY.findIndex((end) => room <= end);
}

/** First layer of a zone. */
export function zoneStart(zone: number): number {
  return zone === 0 ? 0 : milestoneRoom(zone - 1);
}

export function isMilestone(layer: number): boolean {
  return milestoneRoom(zoneOf(layer)) === layer + 1;
}

/** Clearing this room announces steel walls. */
export const STEEL_AFTER = 100;
const STEEL_EVERY = 100;
const STEEL_FROM = 10;
/** Steel comes in stretches, long enough to be worth changing the mix of balls for. */
export const STEEL_ROOMS = 10;

/** Is every wall of this layer steel? Rooms 111 to 120, 211 to 220, and so on: never a milestone. */
export function isSteel(layer: number): boolean {
  const place = layer % STEEL_EVERY;
  return layer >= STEEL_AFTER && place >= STEEL_FROM && place < STEEL_FROM + STEEL_ROOMS;
}

/** The first steel layer from this one on. */
export function nextSteel(layer: number): number {
  let start = Math.max(STEEL_AFTER, layer - (layer % STEEL_EVERY)) + STEEL_FROM;
  if (layer >= start + STEEL_ROOMS) start += STEEL_EVERY;
  return Math.max(layer, start);
}

/** How many stretches of steel lie completely before this layer. */
export function steelCleared(layer: number): number {
  return Math.max(0, Math.floor((layer - STEEL_AFTER - STEEL_FROM - STEEL_ROOMS) / STEEL_EVERY) + 1);
}

/** The layer after the last one of the stretch of steel you are in, or of the next one. */
export function steelEnd(layer: number): number {
  const steel = nextSteel(layer);
  return steel - (steel % STEEL_EVERY) + STEEL_FROM + STEEL_ROOMS;
}

/** The same for this many stretches. */
export function steelEndAfter(layer: number, stretches: number): number {
  return steelEnd(layer) + STEEL_EVERY * (stretches - 1);
}
