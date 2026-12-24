import assert from 'node:assert/strict';
import { test } from 'node:test';
import { milestoneRoom, zoneOf, zoneStart } from '../src/game/zones.ts';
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
