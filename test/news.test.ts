import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOOST_MAX_SECONDS, NEWS_CALM_UNTIL, NEWS_ROOMS } from '../src/game/balance.ts';
import { pickNews } from '../src/game/news.ts';
import { type GameState, newGame, restore } from '../src/game/state.ts';

const to = (s: GameState, room: number) => { for (const wall of s.walls) wall.layer = room; };

test('early in the first run, announcements are some rooms apart', () => {
  const s = newGame(0);
  to(s, 25);
  assert.equal(pickNews(s, ['balls', 'talents']), 'balls');
  to(s, 30);
  assert.equal(pickNews(s, ['stars', 'balls', 'talents']), 'balls', 'the one that is there stays');
  assert.equal(pickNews(s, ['stars', 'talents']), '', 'and the next one waits');
  const loaded = restore(JSON.parse(JSON.stringify(s)), 0, BOOST_MAX_SECONDS)!;
  assert.equal(pickNews(loaded, ['stars']), '', 'also after a reload');
  to(s, 25 + NEWS_ROOMS);
  assert.equal(pickNews(s, ['stars', 'talents']), 'stars');
  to(s, NEWS_CALM_UNTIL);
  assert.equal(pickNews(s, ['talents']), 'talents', 'later on they come at once');
  assert.equal(pickNews(s, ['steel', 'talents']), 'steel');
  assert.equal(pickNews(s, []), '');
});

test('in a later run, and in an older save, nothing has to wait', () => {
  const s = newGame(0);
  Object.assign(s, { runs: 1, furthest: 330 });
  assert.deepEqual([pickNews(s, ['goals']), pickNews(s, ['perk'])], ['goals', 'perk']);
  const { news: _news, ...old } = newGame(0);
  assert.equal(restore(old, 0, BOOST_MAX_SECONDS)!.news, null);
  assert.equal(restore({ ...old, news: { id: 3 } }, 0, BOOST_MAX_SECONDS)!.news, null);
});
