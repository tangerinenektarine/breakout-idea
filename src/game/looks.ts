/** Looks: trails for the balls and colours for the room. They are bought with stars, stay for good and change no rules. */
export const LOOKS = {
  trail: {
    plain: { name: 'Plain', cost: 0 },
    comet: { name: 'Comet', cost: 2 },
    bubbles: { name: 'Bubbles', cost: 3 },
    rainbow: { name: 'Rainbow', cost: 5 },
  },
  floor: {
    night: { name: 'Night', cost: 0 },
    sea: { name: 'Sea', cost: 2 },
    forest: { name: 'Forest', cost: 2 },
    dusk: { name: 'Dusk', cost: 2 },
  },
} as const;
export type Part = keyof typeof LOOKS;
export type TrailId = keyof (typeof LOOKS)['trail'];
export type FloorId = keyof (typeof LOOKS)['floor'];
export type LookId = TrailId | FloorId;
export const PARTS = Object.keys(LOOKS) as Part[];
export const looksOf = (part: Part): LookId[] => Object.keys(LOOKS[part]) as LookId[];

export interface Looks {
  trail: TrailId;
  floor: FloorId;
  /** Those that were bought. */
  owned: LookId[];
}
export const newLooks = (): Looks => ({ trail: 'plain', floor: 'night', owned: [] });

export const lookInfo = (part: Part, id: LookId): { name: string; cost: number } => (LOOKS[part] as Record<string, { name: string; cost: number }>)[id]!;
export const ownsLook = (looks: Looks, part: Part, id: LookId): boolean => lookInfo(part, id).cost === 0 || looks.owned.includes(id);

/** Use one that you have. */
export function wearLook(looks: Looks, part: Part, id: LookId): boolean {
  if (!Object.hasOwn(LOOKS[part], id) || !ownsLook(looks, part, id)) return false;
  (looks as unknown as Record<Part, LookId>)[part] = id;
  return true;
}

/** From a save. */
export function looksFrom(raw: unknown): Looks {
  const looks = newLooks();
  if (typeof raw !== 'object' || raw === null) return looks;
  const r = raw as Record<string, unknown>;
  const all = PARTS.flatMap(looksOf);
  if (Array.isArray(r.owned)) looks.owned = all.filter((id) => (r.owned as unknown[]).includes(id));
  for (const part of PARTS) if (typeof r[part] === 'string') wearLook(looks, part, r[part] as LookId);
  return looks;
}
