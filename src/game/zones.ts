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
