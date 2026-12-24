import { BOOST_MAX_SECONDS } from './balance.ts';
import { type GameState, newGame, restore } from './state.ts';

const KEY = 'wall-after-wall/save/1';

export type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Even reading window.localStorage can throw when a browser blocks storage. */
export function deviceStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function load(store: Store | null, now: number): { state: GameState; isNew: boolean } {
  try {
    const text = store?.getItem(KEY);
    const state = text ? restore(JSON.parse(text), now, BOOST_MAX_SECONDS) : null;
    if (state) return { state, isNew: false };
  } catch {
    // Unreadable save or blocked storage: start fresh.
  }
  return { state: newGame(now), isNew: true };
}

/** Returns false if progress could not be stored. */
export function save(store: Store | null, state: GameState): boolean {
  if (!store) return false;
  try {
    store.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
