import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMilestone, isSteel, milestoneRoom, nextSteel, steelEnd, zoneOf, zoneStart } from '../src/game/zones.ts';
import { wallColor, zoneColor } from '../src/ui/colors.ts';

test('zones end at the milestone rooms', () => {
  assert.deepEqual(Array.from({ length: 13 }, (_, i) => milestoneRoom(i)),
    [10, 25, 50, 100, 150, 200, 300, 400, 500, 750, 1000, 1250, 1500]);
  for (let zone = 0; zone < 40; zone++) {
    assert.equal(zoneOf(zoneStart(zone)), zone);
    assert.equal(zoneOf(milestoneRoom(zone) - 1), zone);
    assert.equal(zoneStart(zone + 1), milestoneRoom(zone));
  }
});

test('neighbouring walls, and neighbouring zones, are easy to tell apart', () => {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const apart = (a: string, b: string) => Math.hypot(...rgb(a).map((x, i) => x - rgb(b)[i]!));
  for (let layer = 0; layer < 2000; layer++) assert.ok(apart(wallColor(layer), wallColor(layer + 1)) > 55, `layer ${layer}`);
  for (let zone = 0; zone < 12; zone++) assert.ok(apart(zoneColor(zone), zoneColor(zone + 1)) > 55, `zone ${zone}`);
});

test('steel comes in stretches of ten rooms, after room 100, and never on a milestone', () => {
  const rooms = Array.from({ length: 330 }, (_, i) => i + 1).filter((room) => isSteel(room - 1));
  const ten = (from: number) => Array.from({ length: 10 }, (_, i) => from + i);
  assert.deepEqual(rooms, [...ten(111), ...ten(211), ...ten(311)]);
  for (let layer = 0; layer < 5000; layer++) {
    assert.ok(!(isSteel(layer) && isMilestone(layer)));
    let next = layer;
    while (!isSteel(next)) next++;
    assert.equal(nextSteel(layer), next);
    while (isSteel(next)) next++;
    assert.equal(steelEnd(layer), next);
  }
});
