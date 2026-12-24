import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BRICKS, drain, fullWall } from '../src/ui/bricks.ts';

const total = (b: number[]) => b.reduce((a, x) => a + x, 0) / BRICKS;

test('a hit drains the brick it lands on, then the nearest lit one', () => {
  const b = fullWall();
  assert.deepEqual(drain(b, 0.5, 0.5 / BRICKS), [4]);
  assert.equal(b[4], 0.5);
  assert.deepEqual(drain(b, 0.5, 1 / BRICKS), [4, 3]);
  assert.equal(b[4], 0);
  assert.deepEqual(drain(b, 0.99, 0.1 / BRICKS), [8]);
});

test('the bricks always add up to the health of the wall', () => {
  const b = fullWall();
  for (let i = 1; i <= 40; i++) {
    drain(b, (i * 0.37) % 1, 1 / 40);
    assert.ok(Math.abs(total(b) - (1 - i / 40)) < 1e-6);
  }
  assert.ok(b.every((x) => x === 0));
  assert.deepEqual(drain(b, 0.5, 1), []);
});
