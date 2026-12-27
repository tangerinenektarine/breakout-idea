import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestedAway } from '../src/game/away.ts';
import { ballCountAt } from '../src/game/balance.ts';
import { jumpToRoom } from '../src/game/cheats.ts';
import { fastForward, lookAhead } from '../src/game/sim.ts';
import { type GameState, newGame } from '../src/game/state.ts';
import { setTalents, type TalentId } from '../src/game/talents.ts';

const NIGHT = 8 * 3600;
const at = (room: number, talents: TalentId[] = [], levels: Partial<GameState['ballLevels']> = {}): GameState => {
  const s = newGame(0);
  jumpToRoom(s, room);
  setTalents(s, talents);
  Object.assign(s.ballLevels, levels);
  return s;
};
type Counts = [heavy: number, collector: number, splitter: number];
const withBalls = (s: GameState, [heavy, collector, splitter]: Counts): GameState => ({ ...s, heavy, collector, splitter });
const suggested = (s: GameState): Counts => {
  const { heavy, collector, splitter } = suggestedAway(s);
  const balls = ballCountAt(s.levels.balls);
  return [Math.round(heavy * balls), Math.round(collector * balls), Math.round(splitter * balls)];
};

const COLLECTING: TalentId[] = ['jackpot', 'findersFee', 'quickHands'];
const SMASHING: TalentId[] = ['firstStrike', 'steelDrill', 'giant', 'cheer'];
const behind = { normal: 90, heavy: 90, splitter: 90 };

test('the suggested away mix earns nearly as much as the best one, whatever the talents and levels are', () => {
  const cases: [string, GameState][] = [
    ['room 60', at(60)], ['steel', at(115)], ['room 170', at(170)], ['heavy talents', at(420, SMASHING)], ['collector talents', at(420, COLLECTING)],
    ['lanterns', at(1100, [...COLLECTING, 'lanterns'])], ['coin shakers', at(1100, [...COLLECTING, 'shaker'])],
    ['collectors a little behind', at(420, [], { ...behind, collector: 65 })], ['collectors far behind', at(420, SMASHING, { ...behind, collector: 0 })],
    ['only normal balls have levels', at(420, [], { normal: 90, heavy: 0, collector: 0, splitter: 0 })],
  ];
  for (const [name, s] of cases) {
    const balls = ballCountAt(s.levels.balls);
    const splitters = s.walls[0].layer >= 150;
    const part = Math.max(1, Math.round(balls / 6));
    let best = 0;
    for (let h = 0; h <= balls; h += part) {
      for (let c = 0; c <= balls - h; c += part) {
        for (let p = 0; p <= (splitters ? balls - h - c : 0); p += part) best = Math.max(best, lookAhead(withBalls(s, [h, c, p]), NIGHT).tokens);
      }
    }
    const got = lookAhead(withBalls(s, suggested(s)), NIGHT).tokens;
    assert.ok(got > 0.85 * best, `${name}: ${suggested(s)} earns ${(got / best).toFixed(2)} of the best`);
  }
});

test('counted hit by hit, it earns clearly more than half heavy and half collectors', () => {
  for (const s of [at(75), at(170), at(330), at(868, COLLECTING)]) {
    const balls = ballCountAt(s.levels.balls);
    const night = (counts: Counts): number => fastForward(withBalls(structuredClone(s), counts), NIGHT).tokens;
    const lead = night(suggested(s)) / night([Math.ceil(balls / 2), Math.floor(balls / 2), 0]);
    assert.ok(lead > 1.1, `${balls} balls: ${lead}`);
  }
});

test('helpers of a team talent are part of it, and looking for it changes nothing', () => {
  assert.deepEqual(suggested(at(1100, [...COLLECTING, 'lanterns'])), [0, 26, 4]);
  assert.deepEqual(suggested(at(1100, [...COLLECTING, 'shaker'])), [4, 26, 0]);
  assert.deepEqual(suggested(at(30)), [3, 0, 0], 'before collectors, all heavy');
  const s = at(420, COLLECTING);
  const before = structuredClone(s);
  suggestedAway(s).heavy = 1;
  assert.deepEqual([s, suggested(s)[0]], [before, 0]);
});
