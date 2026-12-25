import { BOOST_MAX_SECONDS } from './balance.ts';
import { type GameState, newGame, restore } from './state.ts';

export const GAME_KEY = 'wall-after-wall/save/1';
/** Test mode has its own save, so it can never touch the real one. */
export const TEST_KEY = 'wall-after-wall/test/1';

export type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Even reading window.localStorage can throw when a browser blocks storage. */
export function deviceStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The last save that could be read, from before this visit. Used if the newest one is damaged. */
const spareKey = (key: string): string => `${key}/spare`;

function read(store: Store | null, key: string, now: number): { state: GameState; text: string } | null {
  try {
    const text = store?.getItem(key);
    const state = text ? restore(JSON.parse(text), now, BOOST_MAX_SECONDS) : null;
    return text && state ? { state, text } : null;
  } catch {
    return null; // Unreadable save or blocked storage.
  }
}

export function load(store: Store | null, now: number, key = GAME_KEY): { state: GameState; isNew: boolean } {
  const newest = read(store, key, now);
  if (newest) {
    try {
      store?.setItem(spareKey(key), newest.text);
    } catch {
      // No room for a spare. The game itself still works.
    }
    return { state: newest.state, isNew: false };
  }
  const spare = read(store, spareKey(key), now);
  return spare ? { state: spare.state, isNew: false } : { state: newGame(now), isNew: true };
}

const tabKey = (key: string): string => `${key}/tab`;

/**
 * The tab that opened the game last is the one that plays and saves. Without this, a forgotten
 * older tab would write its old progress over the newer one.
 */
export function claim(store: Store | null, tab: string, key = GAME_KEY): boolean {
  try {
    store?.setItem(tabKey(key), tab);
    return store?.getItem(tabKey(key)) === tab;
  } catch {
    return false;
  }
}

/** Has another tab opened the game since this one claimed it? */
export function takenOver(store: Store | null, tab: string, key = GAME_KEY): boolean {
  try {
    const owner = store?.getItem(tabKey(key));
    return !!owner && owner !== tab;
  } catch {
    return false;
  }
}

/** Returns false if progress could not be stored. */
export function save(store: Store | null, state: GameState, key = GAME_KEY): boolean {
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

// ---- Progress as text, to keep somewhere or move to another device ----

const MARK = { [GAME_KEY]: 'WALL1', [TEST_KEY]: 'WALLTEST1' } as Record<string, string>;

/** A short fingerprint (FNV-1a), to notice text that was cut off or changed. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

export function toText(state: GameState, key = GAME_KEY): string {
  const data = btoa(JSON.stringify(state));
  return `${MARK[key]}.${data}.${fingerprint(data)}`;
}

export type FromText = { state: GameState } | { problem: 'empty' | 'damaged' | 'other-mode' };

/** Reads text made by toText(). Time since it was made does not count as time away. */
export function fromText(text: string, now: number, key = GAME_KEY): FromText {
  const clean = text.replace(/\s+/g, ''); // messaging apps may break long lines
  if (clean === '') return { problem: 'empty' };
  const [mark, data, print, ...rest] = clean.split('.');
  if (!data || rest.length > 0 || fingerprint(data) !== print) return { problem: 'damaged' };
  if (mark !== MARK[key]) return { problem: Object.values(MARK).includes(mark!) ? 'other-mode' : 'damaged' };
  try {
    const state = restore(JSON.parse(atob(data)), now, BOOST_MAX_SECONDS);
    if (!state) return { problem: 'damaged' };
    state.countedTo = now;
    return { state };
  } catch {
    return { problem: 'damaged' };
  }
}
