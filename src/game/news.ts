/** Which "New:" button is in the room. One at a time, and early in the first run with some rooms in between. */
import { NEWS_CALM_UNTIL, NEWS_ROOMS } from './balance.ts';
import { furthestRoom, type GameState, roomOf } from './state.ts';

/** `waiting`: everything that can be announced now, the most important first. Returns the one to show, or ''. */
export function pickNews(state: GameState, waiting: readonly string[]): string {
  const { news } = state;
  const calm = state.runs === 0 && furthestRoom(state) < NEWS_CALM_UNTIL;
  // Too soon after the last one: that one may stay, and the others wait.
  if (calm && news && roomOf(state) < news.room + NEWS_ROOMS) return waiting.includes(news.id) ? news.id : '';
  const id = waiting[0] ?? '';
  if (id !== '' && id !== news?.id) state.news = { id, room: roomOf(state) };
  return id;
}

/** From a save. */
export function newsFrom(raw: unknown): GameState['news'] {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, room } = raw as Record<string, unknown>;
  return typeof id === 'string' && typeof room === 'number' && room >= 0 && Number.isFinite(room) ? { id, room } : null;
}
