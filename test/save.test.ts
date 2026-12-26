import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wallHealth } from '../src/game/balance.ts';
import { claim, fromText, GAME_KEY, load, save, type Store, takenOver, TEST_KEY, toText } from '../src/game/save.ts';
import { newGame } from '../src/game/state.ts';

function memory(initial: string | null = null): Store & { text: string | null } {
  return {
    text: initial,
    getItem(k) { return k.endsWith('/spare') ? null : this.text; },
    setItem(k, v) { if (!k.endsWith('/spare')) this.text = v; },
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
  s.mixes = { playing: { heavy: 0, collector: 0.2, splitter: 0 }, away: { heavy: 0.5, collector: 0.25, splitter: 0.25 } };
  s.walls[2] = { layer: 7, hp: 11 };
  s.boostSeconds = 42.5;
  s.recentBoosts = 1.5;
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
  assert.deepEqual(odd.mixes, { playing: { heavy: 5 / 7, collector: 2 / 7, splitter: 0 }, away: null });
  const bad = load(memory(JSON.stringify({ ...old, mix: 3, mixes: { playing: 'x', away: { heavy: 9, collector: null } } })), 5).state;
  assert.equal(bad.mix, 'playing');
  assert.deepEqual(bad.mixes, { playing: { heavy: 0, collector: 0, splitter: 0 }, away: { heavy: 1, collector: 0, splitter: 0 } });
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
  assert.deepEqual(odd.levels, { power: 2, balls: 29, speed: 0, bounty: 0, boostHits: 0, nightPay: 0 });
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

test('a damaged save falls back to the spare from before', () => {
  const saved = new Map<string, string>();
  const store: Store = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v) };
  const s = newGame(1);
  s.tokens = 77;
  save(store, s);
  assert.equal(load(store, 1).state.tokens, 77);
  for (const broken of ['', '{"version":1,"tok', 'null']) {
    saved.set(GAME_KEY, broken);
    assert.equal(load(store, 1).state.tokens, 77);
  }
  // A broken save never replaces the spare, and test mode has its own.
  assert.equal(load(store, 1).isNew, false);
  assert.equal(load(store, 1, TEST_KEY).isNew, true);
});

test('progress survives being turned into text and back', () => {
  const s = newGame(5);
  Object.assign(s, { tokens: 3.4e145, wallsBroken: 4321, heavy: 1, collector: 1, heavySeen: true, boostSeconds: 12.5 });
  s.levels = { power: 900, balls: 7, speed: 12, bounty: 80, boostHits: 0, nightPay: 0 };
  s.walls[1] = { layer: 9, hp: 3 };
  s.mixes = { playing: { heavy: 0.125, collector: 0.125, splitter: 0.25 }, away: { heavy: 0.5, collector: 0.5, splitter: 0 } };
  const text = toText(s);
  assert.deepEqual(fromText(text, 999), { state: { ...s, countedTo: 999 } });
  // Line breaks and spaces from a messaging app do no harm.
  assert.deepEqual(fromText(` ${text.replace(/(.{40})/g, '$1\n')} `, 999), fromText(text, 999));
});

test('text that is empty, damaged or from the other mode is refused', () => {
  const text = toText(newGame(5));
  assert.deepEqual(fromText(' \n', 1), { problem: 'empty' });
  const changed = text.replace(/(.{60})./, (_, a) => a + (text[60] === 'A' ? 'B' : 'A'));
  for (const bad of ['hello', text.slice(0, -1), text.slice(0, 200), text.slice(5), `${text}${text}`, changed, 'WALL1..', 'a.b.c', '{"version":1}']) {
    assert.deepEqual(fromText(bad, 1), { problem: 'damaged' }, bad.slice(0, 20));
  }
  assert.deepEqual(fromText(text, 1, TEST_KEY), { problem: 'other-mode' });
  assert.deepEqual(fromText(toText(newGame(5), TEST_KEY), 1), { problem: 'other-mode' });
});

test('the tab that opened the game last owns the save', () => {
  const kept = new Map<string, string>();
  const store: Store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
  assert.equal(takenOver(store, 'a'), false, 'nobody has it');
  assert.equal(claim(store, 'a'), true);
  assert.equal(takenOver(store, 'a'), false);
  assert.equal(claim(store, 'b'), true);
  assert.deepEqual([takenOver(store, 'a'), takenOver(store, 'b')], [true, false]);
  assert.equal(takenOver(store, 'a', TEST_KEY), false, 'test mode is apart');
  assert.deepEqual([claim(null, 'a'), takenOver(null, 'a')], [false, false]);
});
