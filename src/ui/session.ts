/** The game being played right now, and storing it on the device. */
import { claim, deviceStore, GAME_KEY, load, save, takenOver, TEST_KEY } from '../game/save.ts';
import { type Ball, scatterBalls, syncBalls } from '../game/sim.ts';
import type { GameState } from '../game/state.ts';
import { $ } from './dom.ts';
import { Renderer } from './renderer.ts';

/** Opened by adding #test to the address. */
export const testMode = location.hash === '#test';
export const saveKey = testMode ? TEST_KEY : GAME_KEY;

const store = deviceStore();
const tab = `${Date.now()}-${Math.random()}`;
const claimed = claim(store, tab, saveKey);
/** Is the game open in a newer tab? Then this one stands still and saves nothing. */
export const elsewhere = (): boolean => claimed && takenOver(store, tab, saveKey);

export const game = {
  state: load(store, Date.now(), saveKey).state,
  balls: [] as Ball[],
  speed: 1, // only test mode changes this
};
export const renderer = new Renderer($<HTMLCanvasElement>('view'));

export function persist(): void {
  if (elsewhere()) return;
  $('warning').hidden = save(store, game.state, saveKey);
}

/** Puts a ball for every one you own on the screen, spread out unless the game is new. */
export function placeBalls(): void {
  syncBalls(game.balls, game.state);
  if (game.state.wallsBroken > 0) scatterBalls(game.balls, Math.random);
}

/** Play on with another game, such as a new or restored one. */
export function replaceGame(state: GameState): void {
  game.state = state;
  game.balls.length = 0;
  placeBalls();
}
