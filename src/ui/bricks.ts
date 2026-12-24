/**
 * How a wall's damage is shown. Each brick holds an equal share of the wall's
 * health. A hit drains the brick it lands on; if that one is out, the nearest
 * lit brick. So the wall breaks just as its last brick goes out.
 */
export const BRICKS = 9;

export const fullWall = (): number[] => Array.from({ length: BRICKS }, () => 1);

/**
 * `at` is 0..1 along the wall, `share` the part of the wall's full health lost.
 * Changes `bricks` and returns the bricks that were drained.
 */
export function drain(bricks: number[], at: number, share: number): number[] {
  const drained: number[] = [];
  const spot = at * BRICKS - 0.5;
  let left = share * BRICKS;
  while (left > 1e-9) {
    let nearest = -1;
    for (let i = 0; i < BRICKS; i++) {
      if (bricks[i]! > 0 && (nearest < 0 || Math.abs(i - spot) < Math.abs(nearest - spot))) nearest = i;
    }
    if (nearest < 0) break;
    const taken = Math.min(left, bricks[nearest]!);
    bricks[nearest] = bricks[nearest]! - taken < 1e-9 ? 0 : bricks[nearest]! - taken;
    left -= taken;
    drained.push(nearest);
  }
  return drained;
}
