import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COLLECTOR, HEAVY } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { type Kind, NORMAL, setKind } from '../src/game/kinds.ts';
import { type Ball, type GameEvent, scatterBalls, step, syncBalls } from '../src/game/sim.ts';
import { newGame } from '../src/game/state.ts';
import { type Heard, SoundPicker } from '../src/ui/sound-picker.ts';
import { render, SOUND_IDS, type SoundId } from '../src/ui/synth.ts';

const RATE = 24000;
const waves = Object.fromEntries(SOUND_IDS.map((id) => [id, render(id, RATE)])) as Record<SoundId, Float32Array>;
const hit = (kind: Kind, extra: object = {}): GameEvent => ({ type: 'hit', side: 0, at: 1, share: 0.1, kind, bounced: 0, paid: 0, worn: 0, special: false, ...extra });
const wallBreak: GameEvent = { type: 'break', side: 0, at: 1, layer: 1, reward: 1, paid: 0, worn: 0, start: 0, golden: false };
const room = (milestone: number): GameEvent => ({ type: 'room', side: 0, at: 1, room: 10, bonus: 1, milestone, stars: 0, prize: null });
/** Average loudness. */
const level = (wave: Float32Array) => Math.sqrt(wave.reduce((a, v) => a + v * v, 0) / wave.length);
const peakOf = (wave: Float32Array) => wave.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
/** Part of the strength of a wave at this pitch. */
function strength(wave: Float32Array, pitch: number): number {
  let [a, b] = [0, 0];
  wave.forEach((v, i) => { a += v * Math.cos((2 * Math.PI * pitch * i) / RATE); b += v * Math.sin((2 * Math.PI * pitch * i) / RATE); });
  return Math.hypot(a, b);
}

test('every sound is short, starts and ends in silence, and is never too loud', () => {
  for (const id of SOUND_IDS) {
    const wave = waves[id];
    const peak = peakOf(wave);
    assert.ok(peak > 0.1 && peak <= 1, `${id} peaks at ${peak}`);
    assert.ok(wave.length / RATE < 2, `${id} is too long`);
    assert.ok(Math.abs(wave[0]!) < 0.001 && Math.abs(wave.at(-1)!) < 0.001, `${id} clicks`);
  }
});

test('heavy balls sound low, collectors high', () => {
  const low = (w: Float32Array) => strength(w, 150) / strength(w, 620);
  assert.ok(low(waves.heavy) > 3 && low(waves.normal) < 0.3);
  assert.ok(strength(waves.coin, 1480) > 3 * strength(waves.coin, 620));
});

test('each thing that happens has its own sound, and the biggest one wins', () => {
  const heard = (...events: GameEvent[]) => new SoundPicker(() => 0.5).pick(events, 10).map((s) => s.id);
  assert.deepEqual(heard(hit(NORMAL)), ['normal']);
  assert.deepEqual(heard(hit(HEAVY), hit(COLLECTOR, { paid: 5 })), ['heavy', 'coin']);
  assert.deepEqual(heard(hit(COLLECTOR, { paid: 5, special: true })), ['jackpot']);
  assert.deepEqual(heard(hit(NORMAL, { special: true })), ['normal']);
  assert.deepEqual(heard(wallBreak), ['break']);
  assert.deepEqual(heard(wallBreak, room(0)), ['room']);
  assert.deepEqual(heard(wallBreak, room(10)), ['milestone']);
  assert.deepEqual(heard(), []);
});

/** Everything heard in this many seconds of play, and the sound it makes together. */
function listen(balls: number, heavy: number, collector: number, seconds = 20, speed = 1) {
  const s = newGame(0);
  jumpToRoom(s, 460);
  s.levels.balls = balls - 1;
  setKind(s, 'heavy', heavy);
  setKind(s, 'collector', collector);
  s.boostSeconds = balls > 1 ? seconds * speed : 0;
  const list: Ball[] = [];
  syncBalls(list, s);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  scatterBalls(list, random);
  const picker = new SoundPicker(random);
  const heard: (Heard & { at: number })[] = [];
  let hits = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const events = step(s, list, speed / 60);
    hits += events.filter((e) => e.type === 'hit').length;
    heard.push(...picker.pick(events, i / 60).map((h) => ({ ...h, at: i / 60 })));
  }
  const mix = new Float32Array((seconds + 2) * RATE);
  for (const h of heard) waves[h.id].forEach((v, i) => { mix[Math.round(h.at * RATE) + i]! += v * h.loud; });
  return { heard: heard.length / seconds, hits: hits / seconds, level: level(mix), peak: peakOf(mix) };
}

test('with 30 balls at triple speed it stays pleasant', () => {
  const one = listen(1, 0, 0);
  for (const [heavy, collector] of [[0, 0], [10, 10]] as const) {
    const many = listen(30, heavy, collector);
    const text = JSON.stringify({ one, many });
    assert.ok(many.hits > 40, text);
    assert.ok(many.heard < 20, text);
    assert.ok(many.level > one.level * 0.5 && many.level < one.level * 3, text);
    assert.ok(many.peak < 1, text);
  }
  assert.ok(listen(30, 10, 10, 20, 10).heard < 25); // test mode, 10 times faster
});
