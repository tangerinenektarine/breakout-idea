import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ballCountAt, runPower, STAR_COST, VAULT, wallHealth } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { setKind } from '../src/game/kinds.ts';
import { startNewRun } from '../src/game/runs.ts';
import { breakerHelps, giveBreaker, plainIncome } from '../src/game/shop.ts';
import { type Ball, catchUp, fastForward, lookAhead, scatterBalls, secondsPerRoom, step, syncBalls } from '../src/game/sim.ts';
import { canUseStars, starsLeft, useStars } from '../src/game/stars.ts';
import { type GameState, newGame, restore } from '../src/game/state.ts';
import { healthOf, isVault, type Prize, roomsToVault, vaultPrize } from '../src/game/vault.ts';
import { takeShortcut } from '../src/game/workshop.ts';
import { isMilestone } from '../src/game/zones.ts';

const at = (room: number, change: Partial<GameState> = {}): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  return Object.assign(s, { starsFound: 9 }, change);
};
const withVault = (room = 430, heavy = 0): GameState => {
  const s = at(room, room > 600 ? { runs: 3, furthest: room, carried: runPower(room) } : {});
  setKind(s, 'heavy', Math.round(heavy * ballCountAt(s.levels.balls)));
  assert.ok(useStars(s, 'vault'));
  return s;
};
const reload = (s: object) => restore(JSON.parse(JSON.stringify(s)), 0, 300)!;

/** Plays on screen until the vault is open. Returns the prize, and the seconds in the vault. */
function play(s: GameState, before: (s: GameState) => void = () => {}): { prize: Prize; seconds: number; limit: number } {
  const balls: Ball[] = [];
  let seed = 7;
  syncBalls(balls, s);
  scatterBalls(balls, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  let seconds = 0;
  const limit = s.vault!.left;
  for (let i = 0; i < 40000; i++) {
    if (roomsToVault(s) === 0) {
      if (seconds === 0) before(s);
      seconds += 0.1;
    }
    for (const e of step(s, balls, 0.1, false)) if (e.type === 'room' && e.prize) return { prize: e.prize, seconds, limit };
  }
  throw new Error('never open');
}

test('a vault is a little ahead, never a milestone, and one at a time', () => {
  const s = withVault();
  assert.equal(starsLeft(s), 4 + 9 - STAR_COST.vault);
  assert.equal(roomsToVault(s), VAULT.ahead);
  assert.equal(canUseStars(s, 'vault'), false);
  assert.ok(!isMilestone(withVault(498).vault!.layer) && isMilestone(499));
  assert.equal(canUseStars(at(140), 'vault'), false);
  assert.ok(healthOf(s, s.vault!.layer) > 1.5 * wallHealth(s.vault!.layer));
});

test('heavy balls, a steel breaker or Triple speed open it in time, and normal balls alone do not', () => {
  for (const room of [200, 330, 900]) {
    const heavy = play(withVault(room, 1));
    assert.ok(heavy.prize.fast && heavy.limit >= VAULT.fast * VAULT.seconds && heavy.seconds > 0.35 * heavy.limit && heavy.seconds < 0.7 * heavy.limit, `${room}: ${heavy.seconds} s`);
    const normal = play(withVault(room));
    assert.ok(!normal.prize.fast, `${room}: ${normal.seconds} s`);
    assert.ok(play(withVault(room), (s) => giveBreaker(s)).prize.fast);
    assert.ok(play(withVault(room), (s) => { s.boostSeconds = 600; }).prize.fast);
  }
});

test('it takes about as long for who is far too strong for these rooms', () => {
  const s = at(430, { runs: 3, carried: 1000, furthest: 2000 });
  setKind(s, 'heavy', 99);
  useStars(s, 'vault');
  const { seconds, prize } = play(s);
  assert.ok(prize.fast && seconds > 0.6 * VAULT.seconds && seconds < 1.5 * VAULT.seconds, `${seconds} s`);
});

test('in time gives twice as much, and prices do not jump in the vault', () => {
  const s = withVault();
  assert.ok(Math.abs(vaultPrize(s, true) / vaultPrize(s, false) - 2) < 0.001);
  const { layer } = s.vault!;
  for (const wall of s.walls) Object.assign(wall, { layer, hp: healthOf(s, layer) });
  const plain = { ...s, vault: null };
  assert.equal(plainIncome(s), plainIncome(plain));
  assert.equal(breakerHelps(s), breakerHelps(plain));
  assert.ok(secondsPerRoom(s) > 1.5 * secondsPerRoom(plain));
});

test('time away opens it too, with the same prize, and the forecast knows it', () => {
  for (const heavy of [0, 1]) {
    const [shown, away] = [withVault(430, heavy), withVault(430, heavy)];
    const ahead = lookAhead(away, 4 * 3600);
    const balls: Ball[] = [];
    let fast: boolean | undefined;
    syncBalls(balls, shown);
    for (let i = 0; i < 8 * 3600; i++) for (const e of step(shown, balls, 0.5, false)) if (e.type === 'room' && e.prize) fast = e.prize.fast;
    const real = fastForward(away, 4 * 3600);
    assert.deepEqual([real.vault, away.vault, fast], [heavy ? 'fast' : 'slow', null, !!heavy]);
    assert.ok(Math.abs(shown.tokens / away.tokens - 1) < 0.05, `${shown.tokens / away.tokens}`);
    assert.ok(Math.abs(ahead.tokens / real.tokens - 1) < 0.08, `${ahead.tokens / real.tokens}`);
  }
  const visit = withVault(430, 1);
  const stars = starsLeft(visit);
  visit.mixes.away = { ...visit.mixes.playing };
  assert.equal(catchUp(visit, 4 * 3600_000).vault, 'fast');
  assert.ok(starsLeft(visit) >= stars + VAULT.back);
  // Leaving halfway keeps what is left of the time.
  const half = withVault(430, 1);
  const full = half.vault!.left;
  while (roomsToVault(half)! > 0) fastForward(half, 5);
  fastForward(half, 30);
  const { left } = half.vault!;
  assert.ok(left < full && left > full - 1800, `${left}`);
});

test('a vault is saved, and a new run or a shortcut past it gives the stars back', () => {
  const s = withVault();
  for (const wall of s.walls) Object.assign(wall, { layer: s.vault!.layer, hp: 0.7 * healthOf(s, s.vault!.layer) });
  s.vault!.left = 50;
  const again = reload(s);
  assert.deepEqual([again.vault, again.walls], [s.vault, s.walls]);
  assert.equal(reload({ ...s, vault: { layer: 3, times: 5, left: 9 } }).vault, null, 'one behind you is gone');
  for (const vault of [undefined, 7, {}, { layer: 1e4, times: null, left: 1 }, { layer: 1e4, times: 0, left: 1 }]) assert.equal(reload({ ...s, vault }).vault, null);
  const stars = starsLeft(s);
  assert.ok(startNewRun(s));
  assert.deepEqual([s.vault, starsLeft(s)], [null, stars + STAR_COST.vault]);
  const early = at(1, { runs: 2, furthest: 2000 });
  useStars(early, 'vault');
  const before = starsLeft(early);
  early.workshop.shortcut = 1;
  assert.ok(takeShortcut(early));
  assert.deepEqual([early.vault, starsLeft(early), isVault(early, 2)], [null, before + STAR_COST.vault, false]);
});
