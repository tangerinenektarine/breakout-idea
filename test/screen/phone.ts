/** Opens the built game (docs/index.html) in a phone-sized browser, with a chosen save. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before } from 'node:test';
import { type Browser, chromium, type Page } from 'playwright';
import { expectedBallLevel, expectedLevels, wallHealth } from '../../src/game/balance.ts';
import { KIND_IDS } from '../../src/game/kinds.ts';
import { GAME_KEY, TEST_KEY } from '../../src/game/save.ts';
import { type GameState, newGame } from '../../src/game/state.ts';
import { keepInRange } from '../../src/game/tokens.ts';

const built = readFileSync(new URL('../../docs/index.html', import.meta.url), 'utf8');
/** WIDE=1 uses a wide font, like some phones and GitHub's computers, to find texts that only just fit. */
const page = process.env.WIDE ? built.replace(/(font:[^;}]*?)(system-ui|ui-rounded)[^;}]*/g, '$1"DejaVu Sans"') : built;
assert.ok(!process.env.WIDE || page !== built);
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(page);
});
let browser: Browser;
let address = '';

before(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server.close();
});

/** A game that has just reached this room, with the upgrades a player would have. */
export function gameAt(room: number, change: Partial<GameState> = {}): GameState {
  const state = newGame(Date.now());
  const layer = room - 1;
  state.levels = expectedLevels(layer);
  for (const id of KIND_IDS) state.ballLevels[id] = expectedBallLevel(layer);
  state.wallsBroken = layer * 4;
  for (const wall of state.walls) Object.assign(wall, { layer, hp: wallHealth(layer) });
  state.goals.seen = true;
  // Those have tests of their own.
  Object.assign(state, { awayMet: true, awaySeen: true, holdTold: true, boostHitsSeen: true, nightPaySeen: true, goldenSeen: true });
  keepInRange(state);
  return Object.assign(state, change);
}

/** These levels in the workshop, and nothing else. */
export const tools = (levels: Partial<GameState['workshop']>): GameState['workshop'] => ({ ...newGame(0).workshop, ...levels });

export interface Phone {
  page: Page;
  text(selector: string): Promise<string>;
  tap(selector: string): Promise<void>;
  /** The second tap on a button that asks to tap again, after a moment to read it. */
  tapAgain(selector: string): Promise<void>;
  /** Waits until the check holds, and fails if it does not within a few seconds. */
  until(what: string, check: () => Promise<boolean>): Promise<void>;
  saved(key?: string): Promise<GameState>;
}

interface Options {
  save?: GameState;
  hash?: string;
  width?: number;
  height?: number;
  calm?: boolean;
  /** Runs in the page before the game starts. */
  prepare?: () => void;
}

/** Any error in the page fails the test. */
export async function withPhone(options: Options, use: (phone: Phone) => Promise<void>): Promise<void> {
  const { save, hash = '', width = 375, height = 667, calm = false, prepare } = options;
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true,
    reducedMotion: calm ? 'reduce' : 'no-preference', permissions: ['clipboard-read', 'clipboard-write'],
  });
  context.setDefaultTimeout(5000);
  try {
    const tab = await context.newPage();
    const errors: string[] = [];
    tab.on('pageerror', (e) => errors.push(e.message));
    tab.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    // Only on the first load, so that a reload shows what the game itself stored.
    if (save) {
      await tab.addInitScript(([key, text]) => {
        if (localStorage.length === 0) localStorage.setItem(key!, text!);
      }, [hash === '#test' ? TEST_KEY : GAME_KEY, JSON.stringify(save)]);
    }
    if (prepare) await tab.addInitScript(prepare);
    await tab.route('**/favicon.ico', (r) => r.fulfill({ status: 204 }));
    await tab.goto(address + hash);
    await use({
      page: tab,
      text: (selector) => tab.innerText(selector),
      tap: (selector) => tab.tap(selector),
      async tapAgain(selector) {
        await tab.waitForTimeout(850);
        await tab.tap(selector);
      },
      async until(what, check) {
        const end = Date.now() + 8000;
        while (!(await check())) {
          assert.ok(Date.now() < end, `waited too long: ${what}`);
          await tab.waitForTimeout(50);
        }
      },
      saved: async (key = GAME_KEY) => JSON.parse((await tab.evaluate((k) => localStorage.getItem(k), key))!),
    });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
