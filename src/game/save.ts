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

export function load(store: Store | null, now: number, key = GAME_KEY): { state: GameState; isNew: boolean } {
  try {
    const text = store?.getItem(key);
    const state = text ? restore(JSON.parse(text), now, BOOST_MAX_SECONDS) : null;
    if (state) return { state, isNew: false };
  } catch {
    // Unreadable save or blocked storage: start fresh.
  }
  return { state: newGame(now), isNew: true };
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
