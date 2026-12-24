import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wallHealth } from '../src/game/balance.ts';
import { GAME_KEY, load, save, type Store, TEST_KEY } from '../src/game/save.ts';
import { newGame } from '../src/game/state.ts';

function memory(initial: string | null = null): Store & { text: string | null } {
  return {
    text: initial,
    getItem() { return this.text; },
    setItem(_k, v) { this.text = v; },
  };
}

test('a save comes back as it was', () => {
  const store = memory();
  const s = newGame(123);
  s.tokens = 3.4e180;
  s.levels.balls = 4;
  s.heavy = 3;
  s.heavySeen = true;
  s.collector = 2;
  s.collectorSeen = true;
  s.mix = 'away';
  s.mixes = { playing: { heavy: 0, collector: 0.2 }, away: { heavy: 0.6, collector: 0.4 } };
  s.walls[2] = { layer: 7, hp: 11 };
  s.boostSeconds = 42.5;
  assert.equal(save(store, s), true);
  assert.deepEqual(load(store, 999), { state: s, isNew: false });
});

test('a save from before special balls loads with all balls normal', () => {
  const { heavy: _h, heavySeen: _s, collector: _c, collectorSeen: _d, mixes: _m, mix: _i, ...old } = newGame(5);
  old.levels.balls = 6;
  const { state } = load(memory(JSON.stringify(old)), 5);
  assert.deepEqual([state.heavy, state.collector], [0, 0]);
  assert.equal(state.levels.balls, 6);
  const odd = load(memory(JSON.stringify({ ...old, heavy: 5, collector: 99 })), 5).state;
  assert.deepEqual([odd.heavy, odd.collector], [5, 2]);
  // Balls chosen before there were two mixes become the playing mix.
  assert.equal(odd.mix, 'playing');
  assert.deepEqual(odd.mixes, { playing: { heavy: 5 / 7, collector: 2 / 7 }, away: null });
  const bad = load(memory(JSON.stringify({ ...old, mix: 3, mixes: { playing: 'x', away: { heavy: 9, collector: null } } })), 5).state;
  assert.equal(bad.mix, 'playing');
  assert.deepEqual(bad.mixes, { playing: { heavy: 0, collector: 0 }, away: { heavy: 1, collector: 0 } });
});

test('missing, blocked or full storage still gives a playable game', () => {
  const blocked: Store = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('full'); },
  };
  for (const store of [null, blocked, memory()]) assert.equal(load(store, 5).isNew, true);
  assert.equal(save(null, newGame(0)), false);
  assert.equal(save(blocked, newGame(0)), false);
});

test('broken saves are repaired or replaced', () => {
  for (const text of ['', '{', 'null', '[]', '{"version":9}', '{"version":1,"walls":[]}']) {
    assert.deepEqual(load(memory(text), 5).state, newGame(5));
  }
  const odd = load(memory(JSON.stringify({
    version: 1, tokens: -5, wallsBroken: 'x', levels: { power: 2.7, balls: 9999, speed: null },
    walls: [{ layer: 2, hp: 1e99 }, { layer: -4, hp: 0 }, {}, null], boostSeconds: 1e9, countedTo: null,
  })), 5).state;
  assert.equal(odd.tokens, 0);
  assert.deepEqual(odd.levels, { power: 2, balls: 29, speed: 0, bounty: 0 });
  assert.deepEqual(odd.walls[0], { layer: 2, hp: wallHealth(2) });
  assert.deepEqual(odd.walls[1], { layer: 0, hp: wallHealth(0) });
  assert.equal(odd.boostSeconds, 300);
  assert.equal(odd.countedTo, 5);
});

test('test mode never touches the real save', () => {
  const saved = new Map<string, string>();
  const store: Store = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v) };
  const real = newGame(1);
  real.tokens = 50;
  save(store, real, GAME_KEY);
  const cheat = newGame(1);
  cheat.tokens = 1e9;
  save(store, cheat, TEST_KEY);
  assert.equal(load(store, 1).state.tokens, 50);
  assert.equal(load(store, 1, TEST_KEY).state.tokens, 1e9);
});
