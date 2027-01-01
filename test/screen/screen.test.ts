import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ballCountAt, expectedLevels, WORKSHOP } from '../../src/game/balance.ts';
import type { Page } from 'playwright';
import { GOALS, newGoals } from '../../src/game/goals.ts';
import { goldenSide } from '../../src/game/golden.ts';
import { GAME_KEY, TEST_KEY, toText } from '../../src/game/save.ts';
import { type GameState, newGame } from '../../src/game/state.ts';
import { gameAt, tools, withPhone } from './phone.ts';

const HOUR = 3_600_000;

const seenAll = { heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true };

/** Runs in the page. Keeps the size on the screen of the smallest number that is drawn on a wall, in CSS pixels. */
function watchNumbers(): void {
  const all = window as unknown as { smallest: number };
  all.smallest = Infinity;
  const draw = CanvasRenderingContext2D.prototype.strokeText;
  CanvasRenderingContext2D.prototype.strokeText = function (text, x, y) {
    const { a, b } = this.getTransform();
    all.smallest = Math.min(all.smallest, (parseFloat(/([\d.]+)px/.exec(this.font)![1]!) * Math.hypot(a, b)) / devicePixelRatio);
    draw.call(this, text, x, y);
  };
}

/** How many shakes are going on, anywhere or in one place. */
const shakes = (page: Page, where?: string): Promise<number> =>
  page.evaluate((w) => document.getAnimations().filter((a) => a.id === 'nudge' && (!w || (a.effect as KeyframeEffect).target!.matches(w))).length, where);

describe('on a phone', { concurrency: 3 }, () => {
  test('a new player sees room 1 and a hint', () => withPhone({}, async ({ page, text }) => {
    assert.equal(await text('#room'), 'Room 1');
    assert.ok(await page.isVisible('#hint'));
    assert.ok(!(await page.isVisible('#balls-open')));
    assert.equal(await text('#token-count'), '0');
    assert.match(await text('#buy-power .what'), /^10 → /);
  }));

  test('a broken wall pays tokens', () => withPhone({
    save: gameAt(1, { walls: [0, 1, 2, 3].map(() => ({ layer: 0, hp: 1 })) as GameState['walls'] }),
  }, async ({ text, until }) => {
    await until('the first tokens', async () => (await text('#token-count')) !== '0');
    assert.match(await text('#walls'), /^[1-4] walls? broken$/);
  }));

  test('a tap buys one upgrade, and holding buys more', () => withPhone({ save: gameAt(1, { tokens: 1e6 }) }, async ({ page, text, tap, until }) => {
    const [before, after] = (await text('#buy-power .what')).split(' → ');
    await tap('#buy-power');
    assert.equal((await text('#buy-power .what')).split(' → ')[0], after);
    assert.notEqual(before, after);
    assert.ok(!(await page.isVisible('#hint')));

    const box = (await page.locator('#buy-bounty').boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 20);
    await page.mouse.down();
    await until('several bought', async () => parseFloat((await text('#buy-bounty .what')).slice(1)) >= 3);
    await page.mouse.up();
    const held = await text('#buy-bounty .what');
    await page.waitForTimeout(400);
    assert.equal(await text('#buy-bounty .what'), held, 'letting go stops buying');
  }));

  test('Payout shows when its next jump comes, and holding stops there', () => withPhone({
    save: gameAt(150, { tokens: 1e25, levels: { power: 100, balls: 10, speed: 10, bounty: 9, boostHits: 0, nightPay: 0 } }), width: 320, height: 568,
  }, async ({ page, text, tap, until, saved }) => {
    assert.equal(await text('#buy-bounty .what'), '×3.25 → ×3.5', 'first what a level does');
    await tap('#buy-bounty');
    const bar = () => page.$eval('#buy-bounty .next i', (e) => Number(/scaleX\((.*)\)/.exec((e as HTMLElement).style.transform)![1]));
    assert.equal(await text('#buy-bounty .what'), '×3.5');
    assert.ok(await page.isVisible('#buy-bounty .next'));
    assert.deepEqual([await bar(), await text('#buy-bounty .next')], [0.4, '×2']);
    assert.equal(await page.getAttribute('#buy-bounty .next', 'aria-label'), '2 times as much in 15 levels');
    const box = (await page.locator('#buy-bounty').boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 20);
    await page.mouse.down();
    await until('the jump', async () => (await text('#buy-bounty .what')) === '×14.5');
    assert.equal(await bar(), 0, 'the bar starts again');
    assert.ok(await page.$eval('#buy-bounty', (e) => e.classList.contains('jumped')), 'and it is marked');
    await page.waitForTimeout(400);
    await page.mouse.up();
    assert.equal((await saved()).levels.bounty, 25);
    await until('the end of the mark', () => page.$eval('#buy-bounty', (e) => !e.classList.contains('jumped')));
    for (const bounty of [24, 74, 199, 326]) {
      await withPhone({ save: gameAt(400, { levels: { power: 300, balls: 29, speed: 25, bounty, boostHits: 0, nightPay: 0 } }), width: 320, height: 568 }, async (phone) => {
        assert.deepEqual(await phone.page.$eval('#buy-bounty .what', (e) => [e.scrollWidth > e.clientWidth, e.getBoundingClientRect().right > e.parentElement!.getBoundingClientRect().right]), [false, false], await phone.text('#buy-bounty .what'));
      });
    }
  }));

  test('Smash and Night take the place of Speed and Extra ball, and are explained once', () => withPhone({
    save: gameAt(420, {
      heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, awayMet: true, awaySeen: true, guided: 'bonus', newRunSeen: true, boostHitsSeen: false, nightPaySeen: false, tokens: 1e30,
      levels: { power: 310, balls: 28, speed: 25, bounty: 70, boostHits: 9, nightPay: 0 },
    }), width: 320, height: 568,
  }, async ({ page, text, tap, until, saved }) => {
    assert.ok(!(await page.isVisible('#buy-speed')) && !(await page.isVisible('#buy-nightPay')));
    const place = (id: string) => page.$eval(id, (e) => [(e as HTMLElement).offsetLeft, (e as HTMLElement).offsetTop]);
    const before = await place('#buy-balls');
    await tap('#new-late');
    assert.equal(await text('#late-title'), 'Smash');
    await tap('#late-close');
    assert.equal(await text('#buy-boostHits .what'), '+9%');
    await tap('#buy-boostHits');
    assert.equal(await text('#buy-boostHits .what'), '+15%');
    assert.ok(await page.$eval('#buy-boostHits', (e) => e.classList.contains('jumped')), 'a full bar is marked');

    await tap('#buy-balls');
    await until('the new one', () => page.isVisible('#buy-nightPay'));
    assert.deepEqual([await place('#buy-nightPay'), await page.isVisible('#buy-balls')], [before, false], 'in the same place');
    await tap('#new-late');
    assert.match(await text('#late-how'), /^Extra ball is at its maximum/);
    await tap('#late-close');
    assert.ok(!(await page.isVisible('#new-late')));
    const s = await saved();
    assert.deepEqual([s.boostHitsSeen, s.nightPaySeen, s.levels.boostHits], [true, true, 10]);
    // Nothing runs into something else.
    for (const id of ['#buy-boostHits', '#buy-nightPay', '#buy-bounty']) {
      assert.ok(await page.$eval(id, (e) => {
        const box = (part: string) => { const range = document.createRange(); range.selectNodeContents(e.querySelector(part)!); return range.getBoundingClientRect(); };
        return box('b').right <= box('.cost').left && box('.what').right <= box('.next').left && box('.cost').right <= e.getBoundingClientRect().right;
      }), id);
    }
  }));

  test('an upgrade you cannot afford is not bought', () => withPhone({ save: gameAt(30, { tokens: 0 }) }, async ({ page, text }) => {
    const before = await text('#buy-power .what');
    assert.equal(await page.getAttribute('#buy-power', 'aria-disabled'), 'true');
    // By place on the screen, because tap() waits for a button to be available.
    const box = (await page.locator('#buy-power').boundingBox())!;
    await page.touchscreen.tap(box.x + 20, box.y + 20);
    assert.equal(await text('#buy-power .what'), before);
  }));

  test('Triple speed starts and counts down', () => withPhone({ save: gameAt(20, { tokens: 1e6 }) }, async ({ text, tap, until }) => {
    await tap('#boost');
    assert.match(await text('#boost .what'), /^(1:00|0:59) left$/);
    await until('the countdown', async () => (await text('#boost .what')) === '0:58 left');
  }));

  test('boosting again and again costs more, and the button says until when', () => withPhone({
    save: gameAt(60, { tokens: 1e15, heavySeen: true, collectorSeen: true }),
  }, async ({ text, tap }) => {
    const price = await text('#boost .cost');
    await tap('#boost');
    assert.equal(await text('#boost .cost'), price);
    await tap('#boost');
    assert.notEqual(await text('#boost .cost'), price);
    assert.match(await text('#boost .what'), /^(2:00|1:5\d) left, price up$/);
  }));

  test('the price of a boost is still up after it ended, also after a reload', () => withPhone({
    save: gameAt(60, { recentBoosts: 2, heavySeen: true, collectorSeen: true }),
  }, async ({ page, text }) => {
    assert.equal(await text('#boost .what'), 'Price up for 8 min');
    await page.reload();
    assert.equal(await text('#boost .what'), 'Price up for 8 min');
  }));

  test('the first heavy balls are said to be extra strong, until they are not', async () => {
    for (const [room, about] of [[30, /Extra strong to room 60/], [70, /^Slow, hits hard$/]] as const) {
      await withPhone({ save: gameAt(room) }, async ({ text, tap }) => {
        await tap('#balls-open');
        assert.match(await text('#heavy-about'), about);
      });
    }
  });

  test('progress is still there after a reload', () => withPhone({ save: gameAt(20, { tokens: 5e5 }) }, async ({ page, text, tap }) => {
    await tap('#buy-power');
    const bought = (await text('#buy-power .what')).split(' → ')[0];
    await page.reload();
    assert.equal((await text('#buy-power .what')).split(' → ')[0], bought);
    assert.match(await text('#room'), /^Room 2\d$/);
  }));

  test('the game says so when the browser does not save', () => withPhone({
    prepare: () => { Storage.prototype.setItem = () => { throw new Error('full'); }; },
  }, async ({ page, text }) => {
    assert.ok(await page.isVisible('#warning'));
    assert.equal(await text('#room'), 'Room 1');
  }));

  test('time away is counted and shown', () => withPhone({ save: gameAt(60, { countedTo: Date.now() - 20 * HOUR }) }, async ({ page, text, tap }) => {
    assert.ok(await page.isVisible('#away'));
    assert.match(await text('#away-tokens'), /^\+\d/);
    assert.match(await text('#away-walls'), /rooms further in/);
    assert.match(await text('#away-milestones'), /cleared/);
    assert.match(await text('#away-time'), /^Counted 8 h of the 20 h you were away, with your away mix\. 8 h is the most\.$/);
    assert.ok(!(await page.isVisible('#away-tip')), 'no word of stars before the first one');
    await tap('#away-close');
    assert.ok(!(await page.isVisible('#away')));
    assert.equal(await text('#balls-open .label'), 'Balls');
  }));

  test('a long time away says what was not counted, and that a star helps', () => withPhone({
    save: gameAt(430, { countedTo: Date.now() - 24 * HOUR }),
  }, async ({ text }) => {
    assert.match(await text('#away-time'), /^Counted 8 h of the 24 h you were away/);
    assert.equal(await text('#away-tip'), 'For 1 star, the next long time away counts for up to 24 h.');
  }));

  test('time away without a broken wall still shows the tokens', () => {
    const save = gameAt(60, { countedTo: Date.now() - 120_000 });
    save.levels = { ...save.levels, power: 20 };
    return withPhone({ save }, async ({ text }) => {
      assert.match(await text('#away-tokens'), /^\+\d/);
      assert.equal(await text('#away-walls'), 'No wall broke yet, but they are wearing down.');
    });
  });

  test('a goal for one kind alone says when normal balls stop it, and the stars window stops promising goals', async () => {
    const save = gameAt(130, { heavySeen: true, collectorSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true });
    save.heavy = ballCountAt(save.levels.balls) - 1;
    save.goals.open = [{ id: 'walls150', goal: 150, have: 1, again: false }, { id: 'onlyHeavy5', goal: 10, have: 3, again: false }];
    await withPhone({ save }, async ({ text, tap }) => {
      await tap('#goals-open');
      assert.equal(await text('.goal:nth-child(2) small'), '3 / 10 · waits: 1 normal ball in the room');
      await tap('#goals-close');
      await tap('#stars-open');
      assert.equal(await text('#stars-goal'), 'Goal 10 gives one too.');
    });
    save.goals = { ...newGoals(), seen: true, done: GOALS.map((g) => g.id) };
    await withPhone({ save }, async ({ text, tap }) => {
      await tap('#stars-open');
      assert.equal(await text('#stars-goal'), '');
    });
  });

  test('a short absence shows no window', () => withPhone({ save: gameAt(10, { countedTo: Date.now() - 20_000 }) }, async ({ page }) => {
    await page.waitForTimeout(200);
    assert.equal(await page.locator('dialog[open]').count(), 0);
  }));

  test('new balls are announced, chosen and remembered', () => withPhone({ save: gameAt(60) }, async ({ page, text, tap, until, saved }) => {
    assert.equal(await text('#new-balls'), 'New: two kinds of balls');
    await tap('#new-balls');
    assert.equal(await text('#mix-note'), 'New balls: try 2 of them and watch the numbers.');
    const total = Number(await text('#normal-count'));
    assert.ok(total >= 3);
    await page.fill('#heavy', '1');
    await page.fill('#collector', '1');
    assert.equal(await text('#normal-count'), String(total - 2));
    assert.notEqual(await text('#mix-income'), await text('#mix-income-boosted'));
    await tap('#use-away');
    assert.equal(await page.getAttribute('#use-away', 'aria-pressed'), 'true');
    assert.equal(await text('#normal-count'), '0');
    await tap('#use-playing');
    assert.equal(await text('#normal-count'), String(total - 2));
    await tap('#balls-close');
    assert.ok(!(await page.isVisible('#new-balls')));
    await until('the save', async () => (await saved()).collectorSeen);
    assert.deepEqual([(await saved()).heavy, (await saved()).collector], [1, 1]);
  }));

  test('splitters are announced, chosen in the window, and kept', () => withPhone({
    save: gameAt(155, { heavySeen: true, collectorSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true }),
  }, async ({ page, text, tap, saved, until }) => {
    assert.equal(await text('#new-balls'), 'New: splitters');
    await tap('#new-balls');
    const total = Number(await text('#normal-count'));
    await page.fill('#splitter', '3');
    assert.deepEqual([await text('#splitter-count'), await text('#normal-count')], ['3', String(total - 3)]);
    await tap('#balls-close');
    assert.ok(!(await page.isVisible('#new-balls')));
    await until('the save', async () => (await saved()).splitterSeen && (await saved()).splitter === 3);
    await page.reload();
    await tap('#balls-open');
    assert.equal(await text('#splitter-count'), '3');
  }));

  test('ball levels are announced after room 200, bought in the window, and kept', async () => {
    const seen = { heavySeen: true, collectorSeen: true, splitterSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true };
    await withPhone({ save: gameAt(150, seen) }, async ({ page, tap }) => {
      await tap('#balls-open');
      assert.equal(await page.locator('.level:visible').count(), 0, 'not before room 200');
      assert.ok(await page.isVisible('#heavy-row span') && !(await page.isVisible('#show-levels')));
    });
    const levels = { normal: 24, heavy: 3, collector: 20, splitter: 0 };
    await withPhone({ save: gameAt(210, { ...seen, ballLevels: levels, tokens: 5e13 }) }, async ({ page, text, tap, saved, until }) => {
      assert.equal(await text('#new-balls'), 'New: ball levels');
      await tap('#new-balls');
      assert.ok(await page.isVisible('#level-note'));
      assert.match(await text('#normal-level'), /^Normal\s+Level 24\s+\S+\s+×2$/);
      assert.match(await text('#heavy-level'), /^Heavy\s+Level 3\s+\S+\s+Cheap to 24$/);
      await tap('#show-mix');
      const room = await text('#mix-room');
      await tap('#show-levels');
      await tap('#normal-level');
      assert.match(await text('#normal-level'), /^Normal\s+Level 25\s+\S+\s+×2$/);
      assert.ok(await page.$eval('#normal-level', (e) => e.classList.contains('jumped')), 'a jump is marked');
      await tap('#show-mix');
      assert.notEqual(await text('#mix-room'), room);
      assert.equal(await page.getAttribute('#mix-room', 'class') ?? '', '', 'only a slider marks a number as better or worse');
      await tap('#show-levels');
      // Holding keeps buying.
      const box = (await page.locator('#heavy-level').boundingBox())!;
      await page.mouse.move(box.x + 30, box.y + 30);
      await page.mouse.down();
      await until('several levels', async () => Number((await text('#heavy-level b')).slice(6)) >= 6);
      await page.mouse.up();
      const heavy = Number((await text('#heavy-level b')).slice(6));
      // Holding stops at a jump.
      const other = (await page.locator('#collector-level').boundingBox())!;
      await page.mouse.move(other.x + 30, other.y + 30);
      await page.mouse.down();
      await until('the jump', async () => (await text('#collector-level b')) === 'Level 25');
      await page.waitForTimeout(500);
      assert.equal(await text('#collector-level b'), 'Level 25');
      await page.mouse.up();
      assert.equal(await text('#collector-level b'), 'Level 25');
      await tap('#balls-close');
      assert.ok(!(await page.isVisible('#new-balls')), 'announced only once');
      await until('the save', async () => (await saved()).ballLevels.heavy === heavy && (await saved()).ballLevelsSeen);
      await tap('#balls-open');
      assert.ok(await page.isVisible('#normal-level'), 'opens where you left it');
      await page.reload();
      await tap('#balls-open');
      await tap('#show-levels');
      assert.equal(await text('#normal-level b'), 'Level 25');
      assert.equal(await text('#heavy-level b'), `Level ${heavy}`);
    });
    await withPhone({ save: gameAt(210, { ...seen, ballLevelsSeen: true, tokens: 0, levels: { power: 0, balls: 0, speed: 0, bounty: 0, boostHits: 0, nightPay: 0 } }) }, async ({ page, text, tap }) => {
      await tap('#balls-open');
      await tap('#show-levels');
      const before = await text('#normal-level b');
      await page.tap('#normal-level', { force: true });
      assert.equal(await text('#normal-level b'), before, 'nothing without tokens');
    });
  });

  test('the away mix can be put to use from Your balls, which closes the window, and the main screen then says so', () => withPhone({ save: gameAt(60) }, async ({ page, text, tap, until }) => {
    await tap('#balls-open');
    assert.ok(!(await page.isVisible('#mix-use')));
    await tap('#use-away');
    await tap('#mix-use');
    assert.ok(!(await page.isVisible('#balls')));
    assert.deepEqual([await text('#balls-open .label'), await text('#swap .label')], ['Balls', 'Away']);
    await until('Triple speed to say so', async () => (await text('#boost .what')) === 'Normal balls only');
    assert.ok(!(await page.isVisible('#no-boost')), 'its place stays for the playing mix');
    await tap('#balls-open');
    await tap('#use-playing');
    assert.equal(await text('#mix-use'), 'Use it again');
    await tap('#mix-use');
    assert.equal(await text('#swap .label'), 'Playing');
  }));

  test('one tap on the main screen changes to the other balls and talents, and one more changes back', async () => {
    const mixes = { playing: { heavy: 4 / 30, collector: 0, splitter: 0 }, away: { heavy: 0, collector: 26 / 30, splitter: 4 / 30 } };
    const save = gameAt(420, { ...seenAll, talentsSeen: true, heavy: 4, mixes, talents: ['powerHit'], otherTalents: ['jackpot'] });
    for (const [width, height] of [[320, 568], [375, 667]] as const) await withPhone({ save, width, height }, async ({ page, text, tap, saved }) => {
      const now = async () => { const s = await saved(); return [s.mix, s.heavy, s.collector, s.splitter, s.talents]; };
      assert.equal(await page.getAttribute('#swap', 'aria-label'), 'Playing is in use. Change to Away');
      const place = async () => (await page.locator('#swap').boundingBox())!.y;
      const before = await place();
      await tap('#swap');
      assert.deepEqual(await now(), ['away', 0, 26, 4, ['jackpot']]);
      assert.equal(await text('#swap .label'), 'Away');
      assert.ok(Math.abs((await place()) - before) < 2, 'still under the finger'); // a tapped button is a little smaller for a moment
      await tap('#swap');
      assert.deepEqual(await now(), ['playing', 4, 0, 0, ['powerHit']]);
      assert.equal(await text('#swap .label'), 'Playing');
    });
    await withPhone({ save: gameAt(40, { heavySeen: true, awayMet: false, awaySeen: false }) }, async ({ page }) => {
      assert.ok(await page.isVisible('#balls-open') && !(await page.isVisible('#swap')), 'not before the away mix is explained');
    });
  });

  describe('without normal balls', () => {
    const levels = { power: 150, balls: 10, speed: 25, bounty: 120, boostHits: 3, nightPay: 0 };
    const balls = ballCountAt(levels.balls);
    const only = (collector: number, change: Partial<GameState> = {}): GameState =>
      gameAt(150, { ...seenAll, levels, collector, mixes: { ...newGame(0).mixes, playing: { heavy: 0, collector: collector / balls, splitter: 0 } }, tokens: 1e60, ...change });
    const size = (page: Page) => page.$eval('#stage', (e) => e.getBoundingClientRect().height);

    test('one line takes the place of Triple speed, and the room is larger', async () => {
      for (const [width, height, gain] of [[360, 650, 20], [320, 568, 12]] as const) {
        const rooms: number[] = [];
        for (const collector of [balls - 1, balls]) await withPhone({ save: only(collector), width, height }, async ({ page }) => {
          const none = collector === balls;
          assert.deepEqual([await page.isVisible('#boost'), await page.isVisible('#no-boost')], [!none, none]);
          rooms.push(await size(page));
          if (none) assert.ok(await page.$eval('#no-boost', (e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().bottom <= innerHeight), 'fits');
        });
        assert.ok(rooms[1]! - rooms[0]! >= gain, `${width}x${height}: ${rooms}`);
      }
    });

    test('Smash does not light up, but can still be bought', async () => {
      for (const collector of [balls - 1, balls]) await withPhone({ save: only(collector) }, async ({ page, text, tap }) => {
        assert.equal(await page.$eval('#buy-boostHits', (e) => e.classList.contains('can')), collector < balls);
        const before = await text('#buy-boostHits .what');
        await tap('#buy-boostHits');
        assert.notEqual(await text('#buy-boostHits .what'), before);
        assert.equal(await shakes(page), 0);
      });
    });

    test('the room keeps its size in Your balls until it closes', () => withPhone({ save: only(balls - 1) }, async ({ page, tap, until }) => {
      const before = await size(page);
      await tap('#balls-open');
      await page.fill('#collector', String(balls));
      await page.waitForTimeout(500);
      assert.equal(await size(page), before);
      await tap('#balls-close');
      await until('a larger room', async () => (await size(page)) > before);
      assert.ok(await page.isVisible('#no-boost'));
    }));

    test('the room keeps its size under a finger, and Triple speed stays until it ends', () => withPhone({
      save: only(balls, { boostSeconds: 4 }),
    }, async ({ page, text, until }) => {
      const before = await size(page);
      assert.match(await text('#boost .what'), /left/);
      const box = (await page.locator('#buy-power').boundingBox())!;
      await page.mouse.move(box.x + 20, box.y + 20);
      await page.mouse.down();
      await until('the end of Triple speed', async () => (await text('#boost .what')) === 'Normal balls only');
      await page.waitForTimeout(300);
      assert.equal(await size(page), before);
      await page.mouse.up();
      await until('a larger room', async () => (await size(page)) > before);
    }));
  });

  test('no button covers a wall, every button has a name, and the tokens stay large', async () => {
    const save = gameAt(845, { ...seenAll, heavySeen: false, runs: 1, furthest: 900, tokens: 1.23e90, ballLevelsSeen: false });
    for (const [width, height] of [[320, 568], [375, 548], [375, 667], [393, 852]] as const) await withPhone({ save, width, height, prepare: watchNumbers }, async ({ page, until }) => {
      const seen = await page.evaluate(() => {
        const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
        const stage = box('stage');
        const floor = parseFloat(document.getElementById('stage')!.style.getPropertyValue('--floor'));
        const buttons = [...document.querySelectorAll<HTMLElement>('#app button')].filter((b) => b.offsetHeight > 0);
        return {
          floor, stage: stage.toJSON() as DOMRect, room: Math.min(stage.width / 122.8, stage.height / 138.8) * 122.8,
          over: buttons.filter((b) => { const r = b.getBoundingClientRect(); return r.bottom > stage.top && r.top < stage.bottom; }).map((b) => b.getBoundingClientRect().toJSON() as DOMRect),
          small: buttons.filter((b) => b.offsetHeight < 44 || b.offsetWidth < 44).map((b) => b.id),
          names: [...document.querySelectorAll<HTMLElement>('#bar button')].filter((b) => b.offsetHeight > 0).map((b) => (b.querySelector('.label') as HTMLElement).innerText),
          tokens: parseFloat(getComputedStyle(document.getElementById('tokens')!).fontSize), title: parseFloat(getComputedStyle(document.getElementById('room')!).fontSize),
        };
      });
      assert.deepEqual(seen.small, []);
      assert.equal(seen.over.length, 1, 'only the news');
      assert.ok(seen.over[0]!.bottom < seen.stage.bottom - seen.floor, 'above the bottom wall');
      assert.deepEqual(seen.names, height > 740 ? ['Balls', 'Playing', 'Stars'] : ['Collect', 'Balls', 'Playing', 'Stars']);
      assert.ok(seen.tokens >= (width === 320 ? 20 : 24) && seen.tokens > seen.title, `${seen.tokens}`);
      if (width === 375) assert.ok(seen.room >= (height === 667 ? 0.85 * 340 : 240), `the room is ${seen.room} wide`);
      await until('the first picture', () => page.evaluate(() => Number.isFinite((window as unknown as { smallest: number }).smallest)));
      const smallest = await page.evaluate(() => (window as unknown as { smallest: number }).smallest);
      assert.ok(smallest >= 10.9 && smallest < 20, `the numbers on the walls are ${smallest} px high`);
    });
  });

  test('a slider marks what gets better and worse, and Undo goes back', () => withPhone({
    save: gameAt(86, { heavySeen: true, collectorSeen: true, talentsSeen: true }),
  }, async ({ page, text, tap, saved }) => {
    const mark = (id: string) => page.getAttribute(`#mix-${id}`, 'class');
    const all = () => page.locator('#mix td').allInnerTexts();
    await tap('#balls-open');
    const before = await all();
    assert.deepEqual([await mark('room'), await mark('room-boosted'), await text('#mix-legend')], [null, null, '']);
    await page.fill('#heavy', '3');
    assert.deepEqual([await mark('room'), await mark('room-boosted'), await mark('income-boosted'), await text('#mix-legend')], ['better', 'worse', 'worse', '▲ = better']);
    await tap('#mix-undo');
    assert.equal(await text('#heavy-count'), '0');
    assert.deepEqual([await mark('room'), await page.getAttribute('#mix-undo', 'aria-disabled'), (await all()).length], ['', 'true', before.length]);
    // The away mix has an Undo of its own.
    await tap('#use-away');
    const away = await text('#heavy-count');
    await page.fill('#heavy', '1');
    await tap('#mix-undo');
    assert.equal(await text('#heavy-count'), away);
    const { heavy, mixes } = await saved();
    assert.deepEqual([heavy, mixes.playing.heavy, mixes.away], [0, 0, null], 'the suggested mix is a suggestion again');
  }));

  test('erasing everything takes two taps', () => withPhone({ save: gameAt(60) }, async ({ page, text, tap, tapAgain }) => {
    const open = async () => { await tap('#menu-open'); await tap('#backup-open'); };
    await tap('#menu-open');
    assert.match(await text('#menu-walls'), /^\d+ walls broken so far\.$/);
    await tap('#backup-open');
    await tap('#restart');
    assert.equal(await text('#restart'), 'Tap again to erase everything');
    await tap('#backup-close');
    assert.match(await text('#room'), /^Room 6\d$/);
    await open();
    assert.equal(await text('#restart'), 'Erase all progress', 'closing the window takes the first tap back');
    await tap('#restart');
    await tapAgain('#restart');
    assert.equal(await text('#room'), 'Room 1');
    await page.reload();
    assert.equal(await text('#room'), 'Room 1');
  }));

  test('every window closes with the cross at the top right, also after scrolling, or with a tap next to it', () => withPhone({
    save: gameAt(730, {
      ...seenAll, runs: 2, furthest: 900, keystones: 40, workshopSeen: true, newRunSeen: true, perks: ['heavy'],
      goals: { ...newGoals(), seen: true, runDone: 1, open: [{ id: 'runKinds', goal: 20, have: 0, again: false, run: true }, { id: 'walls150', goal: 9999, have: 0, again: false }, { id: 'buy25', goal: 25, have: 0, again: false }] },
    }), width: 320, height: 568,
  }, async ({ page, tap }) => {
    const open = (id: string) => page.locator(`#${id}`).evaluate((e) => (e as HTMLDialogElement).open);
    const beside = () => page.touchscreen.tap(160, 3);
    const windows: [string, string[]][] = [['menu', ['#menu-open']], ['balls', ['#balls-open']], ['goals', ['#goals-open']],
      ['stars', ['#stars-open']], ['breaker', ['#where']], ['backup', ['#menu-open', '#backup-open']], ['workshop', ['#menu-open', '#workshop-open']], ['perks', ['#menu-open', '#perks-open']]];
    const places = new Set<number>();
    for (const [id, taps] of windows) {
      for (const each of taps) await tap(each);
      await beside();
      assert.ok(await open(id), `${id}: the second tap of a double tap does not close it`);
      await page.waitForTimeout(550);
      await page.$eval(`#${id}`, (e) => e.scrollTo(0, 9999));
      const [cross, box] = await page.$eval(`#${id}`, (e) => [e.querySelector('.cross')!, e].map((x) => x.getBoundingClientRect().toJSON() as DOMRect));
      assert.ok(cross!.width >= 44 && cross!.height >= 44 && cross!.top >= box!.top && cross!.bottom < box!.top + 70, id);
      places.add(Math.round(box!.right - cross!.right));
      await beside();
      assert.ok(!(await open(id)), `${id}: a tap next to it`);
      for (const each of taps) await tap(each);
      await tap(`#${id}-close`);
      assert.ok(!(await open(id)), `${id}: the cross`);
    }
    assert.equal(places.size, 1, 'always in the same place');
  }));

  test('a tap next to a window does not close it when something could be lost', () => withPhone({
    save: gameAt(1201, { ...seenAll, bonus: 3, runs: 2, furthest: 900, keystones: 40, workshopSeen: true, newRunSeen: true }),
  }, async ({ page, tap }) => {
    const stays = async (id: string) => {
      await page.waitForTimeout(550);
      await page.touchscreen.tap(180, 3);
      assert.ok(await page.isVisible(`#${id}`), id);
      await tap(`#${id}-close`);
    };
    await tap('#menu-open');
    await tap('#run-open');
    await stays('run');
    await tap('#menu-open');
    await tap('#workshop-open');
    await tap('#tool-fastTrack');
    await stays('workshop');
    await tap('#menu-open');
    await tap('#backup-open');
    await page.fill('#backup-text', 'WALL1');
    await stays('backup');
  }));

  test('a quick double tap erases, uses and restarts nothing', async () => {
    const seen = { heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true };
    await withPhone({ save: gameAt(330, seen) }, async ({ page, text, tap, tapAgain, saved }) => {
      const twice = async (selector: string) => {
        const box = (await page.locator(selector).boundingBox())!;
        for (let i = 0; i < 2; i++) {
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
          await page.waitForTimeout(200);
        }
      };
      await tap('#menu-open');
      await tap('#backup-open');
      await twice('#restart');
      assert.equal(await text('#restart'), 'Tap again to erase everything');
      await tap('#backup-close');
      await tap('#menu-open');
      await tap('#run-open');
      await twice('#run-start');
      assert.match(await text('#run-start'), /^Tap again/);
      await tap('#run-close');
      await tap('#stars-open');
      await twice('#treat-breaker');
      assert.match(await text('#treat-breaker .text'), /^Tap again/);
      assert.equal(await text('#stars-left'), '3 stars');
      assert.match(await text('#room'), /^Room 33\d$/);
      // After a moment it does work. The breaker then goes along into a new run.
      await tapAgain('#treat-breaker');
      await tap('#stars-close');
      await tap('#menu-open');
      await tap('#run-open');
      assert.match(await text('#run-terms'), /Your steel breaker waits for the first steel walls/);
      await tap('#run-start');
      await tapAgain('#run-start');
      assert.equal(await text('#room'), 'Room 1');
      assert.equal(await text('#walls'), 'Breaker set');
      assert.equal((await saved()).breaker, 220);
    });
    await withPhone({ save: gameAt(60, { countedTo: Date.now() - HOUR }) }, async ({ page }) => {
      const box = (await page.locator('#away-close').boundingBox())!;
      const label = (await page.locator('#new-balls').boundingBox())!;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.touchscreen.tap(label.x + label.width / 2, label.y + label.height / 2);
      await page.waitForTimeout(200);
      assert.equal(await page.locator('dialog[open]').count(), 0);
      await page.waitForTimeout(400);
      await page.tap('#new-balls');
      assert.ok(await page.isVisible('#balls'));
    });
  });

  test('looking at the away mix does not change the balls in the room', () => withPhone({
    save: gameAt(60, { heavySeen: true, collectorSeen: true, talentsSeen: true }),
  }, async ({ page, text, tap, until, saved }) => {
    await tap('#balls-open');
    await tap('#use-away');
    assert.equal(await text('#mix-note'), 'For when you leave. Your game keeps the playing mix until then.');
    assert.ok(!(await page.isVisible('#mix-income-boosted')), 'nothing is tripled while away');
    await page.fill('#heavy', '2');
    await page.fill('#collector', '1');
    await tap('#balls-close');
    assert.equal(await text('#balls-open .label'), 'Balls');
    await until('the save', async () => (await saved()).mixes.away !== null);
    const now = await saved();
    assert.deepEqual([now.mix, now.heavy, now.collector], ['playing', 0, 0]);
    await tap('#balls-open');
    assert.equal(await text('#heavy-count'), '0');
    await tap('#use-away');
    assert.deepEqual([await text('#heavy-count'), await text('#collector-count')], ['2', '1']);
  }));

  test('an older tab stops, and never writes over newer progress', () => withPhone({
    save: gameAt(60, { tokens: 1e9 }),
  }, async ({ page, text, tap, saved }) => {
    const newer = await page.context().newPage();
    await newer.goto(page.url());
    for (let i = 0; i < 10; i++) await newer.tap('#buy-power');
    assert.equal((await saved()).levels.power, gameAt(60).levels.power + 10, 'stored at once');
    await page.waitForSelector('#play-here');
    const before = await text('#token-count');
    await page.waitForTimeout(5500); // longer than the time between two saves
    assert.equal(await text('#token-count'), before, 'the older one stands still');
    await newer.close();
    const { power } = (await saved()).levels;
    assert.equal(power, gameAt(60).levels.power + 10);
    await tap('#play-here');
    await page.waitForSelector('#play-here', { state: 'hidden' });
    await tap('#buy-power');
    await page.reload();
    assert.equal((await saved()).levels.power, power + 1);
  }));

  test('how to play fits on one screen in room 1, and explains only what you have met', async () => {
    const small = { width: 320, height: 568 };
    await withPhone(small, async ({ page, text, tap }) => {
      await tap('#menu-open');
      await tap('#how-to>summary');
      assert.match(await text('#how-to>p'), /^Hits pay tokens\. .* up to 8 hours when you are away\.$/);
      assert.ok(await page.$eval('#menu', (e) => e.scrollHeight <= e.clientHeight), 'without scrolling');
      const headings = await page.locator('#how-to details>summary:visible').allInnerTexts();
      assert.deepEqual(headings, ['Walls', 'Upgrades']);
      const all = (await page.$$eval('#how-to p:not([hidden])', (ps) => ps.map((p) => p.textContent))).join(' ');
      assert.doesNotMatch(all, /steel|golden|heavy|collector|splitter|star|goal|gift|new run|smash|night/i);
      await tap('#help-walls>summary');
      await tap('#help-upgrades>summary');
      assert.ok(!(await page.isVisible('#help-walls p')), 'one part at a time');
    });
    await withPhone({ save: gameAt(330, { ...seenAll, runs: 1, furthest: 330, surpriseMet: true, goldenSeen: true }), ...small }, async ({ page, tap }) => {
      await tap('#menu-open');
      await tap('#how-to>summary');
      assert.equal(await page.locator('#how-to details>summary:visible').count(), 6);
      assert.equal(await page.locator('#how-to p[hidden]').count(), 0, 'every rule can be found');
      for (const part of ['walls', 'upgrades', 'balls', 'goals', 'away', 'run']) {
        await tap(`#help-${part}>summary`);
        assert.ok(await page.isVisible(`#help-${part} p`), part);
        assert.equal(await page.$eval('#menu', (e) => e.scrollWidth - e.clientWidth), 0);
      }
    });
  });

  test('steel walls are announced after room 100, explained once, and named in their rooms', async () => {
    await withPhone({ save: gameAt(90, { heavySeen: true, collectorSeen: true, splitterSeen: true }) }, async ({ page }) => {
      assert.ok(!(await page.isVisible('#new-steel')));
    });
    await withPhone({ save: gameAt(101, { heavySeen: true, collectorSeen: true, splitterSeen: true }) }, async ({ page, text, tap }) => {
      assert.ok(!(await page.isVisible('#walls')));
      await tap('#new-steel');
      assert.equal(await text('#steel-rooms'), 'Rooms 111 to 120 are made of steel.');
      await tap('#steel-close');
      assert.ok(!(await page.isVisible('#new-steel')));
      await page.reload();
      assert.ok(!(await page.isVisible('#new-steel')));
    });
    await withPhone({ save: gameAt(213, { ballLevelsSeen: true, heavySeen: true, collectorSeen: true, splitterSeen: true }) }, async ({ text, tap }) => {
      assert.equal(await text('#walls'), 'Steel walls');
      await tap('#new-steel');
      assert.equal(await text('#steel-rooms'), 'You are in steel walls now, until room 220.');
      await tap('#steel-close');
      await tap('#menu-open');
      assert.match(await text('#menu-walls'), /^\d+ walls broken so far\.$/);
    });
  });

  test('a steel breaker can be bought ahead of the steel or in it, once, and is still there after a reload', async () => {
    const seen = { heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true };
    await withPhone({ save: gameAt(118, seen) }, async ({ page, text }) => {
      assert.ok(!(await page.isVisible('#new-breaker')));
      assert.equal(await text('#walls'), 'Steel walls');
      await page.tap('#where');
      assert.ok(await page.isVisible('#steel') && !(await page.isVisible('#breaker')), 'no breaker yet, but the label says what steel is');
    });
    await withPhone({ save: gameAt(150, { ...seen, tokens: 0, levels: { power: 0, balls: 0, speed: 0, bounty: 0, boostHits: 0, nightPay: 0 } }) }, async ({ page, text, tap, saved }) => {
      assert.equal(await text('#walls'), 'Steel in 61');
      await tap('#new-breaker');
      assert.equal(await text('#breaker-rooms'), 'rooms 211 to 220');
      assert.equal(await page.getAttribute('#breaker-buy', 'aria-disabled'), 'true');
      await page.dispatchEvent('#breaker-buy', 'click');
      assert.equal((await saved()).breaker, 0); // not enough tokens
      await tap('#breaker-close');
      assert.ok(!(await page.isVisible('#new-breaker')));
    });
    await withPhone({ save: gameAt(150, { ...seen, breakerSeen: true, tokens: 1e15 }) }, async ({ page, text, tap, saved }) => {
      await tap('#where');
      await tap('#breaker-buy');
      assert.ok(!(await page.isVisible('#breaker-buy')));
      assert.match(await text('#breaker-status'), /starts by itself/);
      const { breaker, tokens } = await saved();
      assert.equal(breaker, 220);
      assert.ok(tokens < 1e15);
      await page.reload();
      assert.equal(await text('#walls'), 'Breaker set');
    });
    await withPhone({ save: gameAt(220, { ...seen, breakerSeen: true }) }, async ({ text, tap }) => {
      await tap('#where');
      assert.equal(await text('#breaker-rooms'), 'room 220');
    });
    await withPhone({ save: gameAt(215, { ...seen, breakerSeen: true, tokens: 1e15 }) }, async ({ text, tap }) => {
      await tap('#where');
      await tap('#breaker-buy');
      assert.equal(await text('#breaker-status'), 'It is working now, until you clear room 220.');
      await tap('#breaker-close');
      assert.equal(await text('#walls'), 'Breaker on');
    });
  });

  test('every talent that cannot be chosen says why, in readable text, and a branch needs little scrolling', async () => {
    const contrast = (page: Page) => page.$$eval('#talents-panel .talent', (all) => all.filter((e) => (e as HTMLElement).offsetHeight > 0).flatMap((e) => [...e.children].map((part) => {
      const light = (color: string) => {
        const [r, g, b] = color.match(/[\d.]+/g)!.map((v) => { const c = Number(v) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05;
      };
      const [a, b] = [light(getComputedStyle(part).color), light(getComputedStyle(e).backgroundColor)];
      return getComputedStyle(e).opacity === '1' ? Math.max(a, b) / Math.min(a, b) : 0;
    })));
    await withPhone({ save: gameAt(845, { ...seenAll, heavy: 6, collector: 6, splitter: 6, talents: ['firstStrike'] }) }, async ({ page, text, tap }) => {
      // How much there is to scroll depends on the font, so always the same one.
      await page.addStyleTag({ content: 'body { font-family: "Liberation Sans" }' });
      await tap('#balls-open');
      await tap('#show-talents');
      for (const branch of ['normal', 'heavy', 'collector', 'splitter']) {
        await tap(`#branch-${branch}`);
        assert.ok(Math.min(...await contrast(page)) >= 4.5, branch);
        const scroll = await page.$eval('#balls', (e) => e.scrollHeight - e.clientHeight);
        assert.ok(scroll <= 180, `${branch}: ${scroll} to scroll`);
      }
      await tap('#branch-normal');
      assert.equal(await text('#talent-breakthrough .price'), '2 points, after Power hit');
      assert.deepEqual(await page.locator('#tree-normal h3').allInnerTexts(), ['Ultimate: choose one, after Breakthrough', 'Team: choose one, after the ultimate']);
    });
    await withPhone({ save: gameAt(45, { ...seenAll, talents: ['powerHit'] }) }, async ({ page, text, tap }) => {
      await tap('#balls-open');
      await tap('#show-talents');
      assert.equal(await text('#talent-points'), '1 point left.');
      assert.equal(await text('#talent-breakthrough .price'), '2 points, you have 1');
      assert.deepEqual(await page.locator('#tree-normal h3').first().innerText(), 'Ultimate: choose one, after Breakthrough');
    });
  });

  test('talents are announced a little after the first kind of balls, chosen with a tap, and kept', async () => {
    await withPhone({ save: gameAt(20) }, async ({ page }) => {
      assert.ok(!(await page.isVisible('#new-talents')));
      assert.ok(!(await page.isVisible('#balls-open')));
    });
    await withPhone({ save: gameAt(201, { ballLevelsSeen: true, heavySeen: true, collectorSeen: true, splitterSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true }) }, async ({ page, text, tap, saved }) => {
      const chosen = (id: string) => page.getAttribute(`#talent-${id}`, 'aria-pressed');
      const dot = () => page.isVisible('#balls-open .badge');
      assert.equal(await dot(), true);
      await tap('#new-talents');
      assert.equal(await text('#talent-points'), '6 points left.');
      assert.equal(await text('#talent-next'), 'Next one after room 300.');
      await page.dispatchEvent('#talent-breakthrough', 'click'); // not open yet
      assert.equal(await chosen('breakthrough'), 'false');
      for (const id of ['powerHit', 'breakthrough', 'longBoost']) await tap(`#talent-${id}`);
      assert.equal(await text('#talent-points'), '0 points left.');
      await tap('#balls-close');
      assert.match(await text('#boost .what'), /120 s$/);
      assert.ok(!(await page.isVisible('#new-talents')));
      assert.equal(await dot(), false);
      await page.reload();
      await tap('#balls-open');
      await tap('#show-talents');
      assert.equal(await chosen('longBoost'), 'true');
      await tap('#talent-company');
      assert.deepEqual([await chosen('longBoost'), await chosen('company')], ['false', 'true']);
      assert.deepEqual((await saved()).talents, ['powerHit', 'breakthrough', 'company']);
      await tap('#talent-powerHit');
      assert.equal(await text('#talent-points'), '6 points left.');
      await tap('#branch-heavy');
      assert.ok(!(await page.isVisible('#talent-powerHit')));
      for (const id of ['firstStrike', 'steelDrill', 'giant']) await tap(`#talent-${id}`);
      await tap('#branch-collector');
      assert.equal(await page.getAttribute('#talent-jackpot', 'aria-disabled'), 'true'); // no points left
      assert.deepEqual((await saved()).talents, ['firstStrike', 'steelDrill', 'giant']);
      await tap('#branch-heavy');
      await tap('#talent-firstStrike');
      await tap('#branch-splitter');
      for (const id of ['longSplit', 'strongPair', 'triplets', 'earlySplit']) await tap(`#talent-${id}`);
      assert.deepEqual((await saved()).talents, ['longSplit', 'strongPair', 'earlySplit']);
    });
    await withPhone({ save: gameAt(36, { heavySeen: true }) }, async ({ page, tap, text }) => {
      await tap('#new-talents');
      assert.ok(await page.isVisible('#talent-opener'));
      assert.ok(!(await page.isVisible('#talent-sparks')), 'nothing about splitters yet');
      assert.equal(await text('#talents-later'), 'More after room 150.');
      assert.ok(await page.isVisible('#branch-heavy'));
      assert.ok(!(await page.isVisible('#branch-collector')));
    });
  });

  test('Playing and Away each have their own talents, and leaving uses those for away', async () => {
    const mixes = { playing: { heavy: 4 / 30, collector: 0, splitter: 0 }, away: { heavy: 0, collector: 26 / 30, splitter: 4 / 30 } };
    const save = gameAt(420, { ...seenAll, talentsSeen: true, heavy: 4, mixes, talents: ['powerHit', 'breakthrough', 'longBoost'] });
    await withPhone({ save }, async ({ page, text, tap, saved }) => {
      const chosen = (id: string) => page.getAttribute(`#talent-${id}`, 'aria-pressed');
      await tap('#balls-open');
      await tap('#use-away');
      const night = await text('#mix-income');
      await tap('#show-talents');
      assert.match(await text('#talent-next'), /same as for Playing/);
      await tap('#talent-powerHit');
      assert.equal(await text('#talent-points'), '8 points left.', 'all points, whatever Playing uses');
      await tap('#branch-collector');
      for (const id of ['jackpot', 'findersFee', 'quickHands']) await tap(`#talent-${id}`);
      await tap('#show-mix');
      assert.notEqual(await text('#mix-income'), night, 'the night counts with them');
      await tap('#use-playing');
      await tap('#show-talents');
      assert.equal(await chosen('jackpot'), 'false');
      assert.match(await text('#talent-lanterns .text'), /Choose it for Away\.$/);
      await tap('#branch-normal');
      assert.equal(await chosen('longBoost'), 'true');
      let now = await saved();
      assert.deepEqual([now.mix, now.talents, now.otherTalents], ['playing', ['powerHit', 'breakthrough', 'longBoost'], ['jackpot', 'findersFee', 'quickHands']]);
      // Put to use, they come along with the balls.
      await tap('#use-away');
      await tap('#show-mix');
      await tap('#mix-use');
      now = await saved();
      assert.deepEqual([now.mix, now.collector, now.talents], ['away', 26, ['jackpot', 'findersFee', 'quickHands']]);
      await tap('#balls-open');
      await tap('#show-levels');
      assert.match(await text('#level-note'), /both Playing and Away/);
    });
  });

  test('early on, the "New:" buttons come some rooms apart, and stars wait until they are useful', async () => {
    await withPhone({ save: gameAt(26, { starsFound: 1 }) }, async ({ page, tap }) => {
      await tap('#new-balls');
      await tap('#balls-close');
      await page.waitForTimeout(300);
      assert.ok(!(await page.isVisible('#new-stars')) && !(await page.isVisible('#new-talents')), 'one thing at a time');
      assert.ok(await page.isVisible('#stars-open'), 'the stars are there for who looks');
    });
    await withPhone({ save: gameAt(40, { heavySeen: true, talentsSeen: true, awayMet: false, starsFound: 1 }) }, async ({ page }) => {
      assert.ok(!(await page.isVisible('#new-stars')), 'one star buys nothing useful before the first time away');
    });
    await withPhone({ save: gameAt(40, { heavySeen: true, talentsSeen: true, starsFound: 1 }) }, async ({ page }) => {
      assert.ok(await page.isVisible('#new-stars'));
    });
  });

  test('team talents come after a branch, say what your balls do now, and count in the numbers', () => withPhone({
    save: gameAt(505, {
      heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true,
      heavy: 2, talents: ['powerHit', 'breakthrough', 'company'], mixes: { playing: { heavy: 2 / 30, collector: 0, splitter: 0 }, away: { heavy: 0, collector: 0.5, splitter: 0.1 } },
    }), width: 320, height: 568,
  }, async ({ page, text, tap, saved }) => {
    await tap('#balls-open');
    await tap('#use-playing');
    const before = await text('#mix-room');
    await tap('#balls-close');
    await tap('#balls-open');
    await tap('#show-talents');
    assert.match(await text('#talent-opener .text'), /^Up to 4 heavy balls help: each makes normal balls hit 8% harder\. Your balls: 2, so 16%\.$/);
    await tap('#talent-opener');
    assert.equal(await page.getAttribute('#talent-opener', 'aria-pressed'), 'true');
    assert.deepEqual((await saved()).talents, ['powerHit', 'breakthrough', 'company', 'opener']);
    await tap('#branch-collector');
    assert.match(await text('#talent-lanterns .text'), /Away mix: 3, so 24%\.$/);
    assert.equal(await page.$eval('#balls', (e) => e.scrollWidth - e.clientWidth), 0);
    await tap('#balls-close');
    await tap('#balls-open');
    assert.notEqual(await text('#mix-room'), before, 'rooms are faster');
  }));

  test('a surprise waits in the room until it is tapped, away from the buttons', async () => {
    await withPhone({ save: gameAt(30, { surprise: 'tokens' }) }, async ({ page, tap, saved }) => {
      await page.reload();
      assert.ok(await page.isVisible('#surprise'));
      await page.keyboard.press('-');
      await page.keyboard.press('-');
      await page.waitForSelector('#surprise', { state: 'hidden' }); // zoomed out
      await tap('#back');
      await page.waitForSelector('#surprise');
      const before = (await saved()).tokens;
      await page.locator('#surprise').dispatchEvent('click');
      const after = await saved();
      assert.ok(after.surprise === null && after.tokens > before + 5000, `${before} ${after.tokens}`);
      assert.ok(!(await page.isVisible('#surprise')));
    });
    await withPhone({ save: gameAt(50, { surprise: 'star', awayMet: false }), calm: true, width: 320, height: 568 }, async ({ page, tap, text }) => {
      assert.equal(await page.$eval('#surprise', (e) => getComputedStyle(e).animationName), 'none');
      const boxes = await page.evaluate(() => ['surprise', 'new-balls', 'stage'].map((id) => document.getElementById(id)!.getBoundingClientRect().toJSON()));
      const [gift, pill, stage] = boxes as DOMRect[];
      assert.ok(gift!.width >= 44 && gift!.top > stage!.top + 20 && gift!.bottom < pill!.top);
      assert.ok(gift!.left > stage!.left + 20 && gift!.right < stage!.right - 20);
      await tap('#surprise'); // a real tap: nothing lies over it
      assert.equal(await text('#stars-count'), '1');
      await tap('#stars-open');
      assert.ok(!(await page.isVisible('#treat-breaker')), 'nothing about steel yet');
      assert.ok(!(await page.isVisible('#treat-longer')), 'nor about time away');
    });
    await withPhone({ save: gameAt(5), hash: '#test' }, async ({ page, tap }) => {
      assert.ok(!(await page.isVisible('#surprise')));
      await tap('#test-open');
      await tap('#test-surprise');
      assert.ok(await page.isVisible('#surprise'));
    });
  });

  test('heavy balls bring gifts from a night away, and the away mix says so before', async () => {
    const night = (away: number) => gameAt(230, {
      heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true, awayMet: true, awaySeen: true,
      surpriseIn: 5000, mixes: { playing: { heavy: 0, collector: 0, splitter: 0 }, away: { heavy: 1, collector: 0, splitter: 0 } }, countedTo: Date.now() - away,
    });
    const small = { width: 320, height: 568 };
    await withPhone({ save: night(24 * HOUR), ...small }, async ({ page, text, saved }) => {
      const gifts = Number(/^Your heavy balls found (\d) gifts\. They wait in the room\.$/.exec(await text('#away-gifts'))?.[1] ?? 1);
      assert.deepEqual(await page.$eval('#away', (e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]), [0, 0]);
      await page.click('#away-close');
      await page.waitForTimeout(500);
      const waiting = async () => { const s = await saved(); return (s.surprise ? 1 : 0) + s.gifts.length; };
      assert.ok(await waiting() >= gifts && gifts >= 1);
      for (let left = await waiting(); left > 0; left--) {
        await page.locator('#surprise').dispatchEvent('click');
        assert.equal(await waiting(), left - 1);
      }
      await page.waitForSelector('#surprise', { state: 'hidden' });
    });
    await withPhone({ save: night(0), ...small }, async ({ page, text, tap }) => {
      await tap('#balls-open');
      assert.equal(await text('#mix-income-name'), 'Tokens / sec');
      await tap('#use-away');
      assert.deepEqual([await text('#mix-income-name'), await text('#mix-room-name')], ['Tokens in 8 h', 'Rooms in 8 h']);
      const [rooms, many] = [Number(await text('#mix-room')), Number(await text('#mix-gifts'))];
      assert.ok(rooms > 10 && many > 1 && many <= 2, `${rooms} rooms and ${many} gifts`);
      await page.fill('#collector', await page.getAttribute('#collector', 'max') ?? '');
      assert.equal(await text('#mix-gifts'), '0');
      assert.ok(Number(await text('#mix-room')) < rooms);
      await tap('#use-playing');
      assert.ok(!(await page.isVisible('#mix-gifts')) && await page.isVisible('#mix-income-boosted'));
    });
  });

  test('less than one gift a night is told as one in so many nights', () => withPhone({
    save: gameAt(118, { ...seenAll, mixes: { playing: { heavy: 0, collector: 0, splitter: 0 }, away: { heavy: 0.2, collector: 0, splitter: 0 } } }), width: 320, height: 568,
  }, async ({ page, text, tap }) => {
    await tap('#balls-open');
    await tap('#use-away');
    assert.match(await text('#mix-gifts'), /^1 in \d+ nights$/);
    assert.equal(await page.$eval('#balls', (e) => e.scrollWidth - e.clientWidth), 0);
  }));

  test('the first golden wall is explained while it stands, and time away counts them', async () => {
    const seen = { heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true };
    const layer = Array.from({ length: 300 }, (_, l) => l).find((l) => goldenSide({ runs: 0 }, l) !== null)!;
    const save = gameAt(layer + 1, { ...seen, goldenSeen: false });
    save.walls[goldenSide(save, layer)!].hp *= 0.05;
    await withPhone({ save, width: 320, height: 568 }, async ({ page, text, until }) => {
      await until('the explanation', () => page.isVisible('#hint'));
      assert.equal(await text('#hint'), 'Golden wall: pays 10 times as much');
      await until('the end of it', async () => !(await page.isVisible('#hint')));
    });
    await withPhone({ save: gameAt(230, { ...seen, mixes: { playing: { heavy: 0, collector: 0, splitter: 0 }, away: { heavy: 1, collector: 0, splitter: 0 } }, countedTo: Date.now() - 8 * HOUR }), width: 320, height: 568 }, async ({ page, text }) => {
      assert.match(await text('#away-golden'), /^\d+ golden walls broken\.$/);
      assert.deepEqual(await page.$eval('#away', (e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]), [0, 0]);
      await page.click('#away-close');
    });
  });

  test('tokens come in while a wall wears down', () => withPhone({
    save: gameAt(30, { tokens: 0, levels: { power: 20, balls: 5, speed: 5, bounty: 0, boostHits: 0, nightPay: 0 } }),
  }, async ({ until, text, saved, page }) => {
    await until('tokens', async () => (await text('#token-count')) !== '0');
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const { tokens, wallsBroken } = await saved();
    assert.ok(tokens > 0 && wallsBroken === 29 * 4, `${tokens} ${wallsBroken}`);
  }));

  test('stars buy a longer time away, a fourth goal and new goals, each with two taps', async () => {
    const seen = { heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true, newRunSeen: true };
    await withPhone({ save: gameAt(730, seen), hash: '#test' }, async ({ page, text, tap, tapAgain, saved }) => {
      await tap('#stars-open');
      await tap('#stars-show-run');
      for (const id of ['longer', 'fourth']) {
        await tap(`#treat-${id}`);
        await tapAgain(`#treat-${id}`);
        if (id === 'fourth') assert.ok(!(await page.isVisible('#treat-fourth')), 'you have it, so it leaves the list');
        else assert.equal(await page.getAttribute(`#treat-${id}`, 'aria-disabled'), 'true');
      }
      assert.match(await text('#treat-longer .text'), /^Ready/);
      assert.equal(await text('#stars-left'), '3 stars');
      await tap('#stars-close');
      await tap('#goals-open');
      assert.equal(await page.locator('.goal:visible').count(), 4);
      const names = () => page.locator('.goal b').allInnerTexts();
      const before = await names();
      await tap('#goals-new');
      assert.match(await text('#goals-swap'), /^4 other goals that give double, for 1 star/);
      assert.deepEqual(await names(), before);
      await tapAgain('#goals-new');
      assert.ok((await names()).every((name) => !before.includes(name)));
      await tap('#goals-close');
      assert.equal((await saved(TEST_KEY)).starsSpent, 5);
      await tap('#test-open');
      await tap('#test-away-24');
      assert.match(await text('#away-time'), /^Counted 24 h.*Your longer time away is used up\.$/);
      await tap('#away-close');
      assert.equal((await saved(TEST_KEY)).longAway, false);
    });
  });

  test('Triple speed lights up when it pays or a goal asks for it, and is calm but still for sale when not', async () => {
    const seen = { heavySeen: true, collectorSeen: true, tokens: 1e15 };
    const heavy = ballCountAt(gameAt(60).levels.balls) - 1;
    const [walls, boost] = [{ id: 'walls150', goal: 150, have: 0, again: false }, { id: 'boost1', goal: 1, have: 0, again: false }];
    const looks: string[] = [];
    for (const [change, open, says] of [[{}, [walls], false], [{ heavy }, [walls], true], [{ heavy }, [walls, boost], true]] as const) {
      const save = gameAt(60, { ...seen, ...change });
      // Three goals, so that the game adds none itself.
      save.goals.open = [...open, { id: 'buy25', goal: 25, have: 0, again: false }, { id: 'onlyNormal10', goal: 10, have: 0, again: false }].slice(0, 3);
      await withPhone({ save }, async ({ page, text, tap }) => {
        looks.push(await page.$eval('#boost', (b) => getComputedStyle(b).backgroundColor));
        assert.equal((await text('#boost .what')) === 'Costs more than it earns', says);
        assert.equal(await page.getAttribute('#boost', 'aria-disabled'), 'false');
        await tap('#boost');
        assert.match(await text('#boost .what'), /left$/);
      });
    }
    assert.equal(looks[0], looks[2]);
    assert.notEqual(looks[0], looks[1]);
  });

  test('blue is only for what you can buy or choose, also in a room with blue walls', () => withPhone({
    save: gameAt(122, { heavySeen: true, collectorSeen: true, tokens: 1e30 }),
  }, async ({ page, tap }) => {
    const color = (id: string) => page.$eval(id, (e) => getComputedStyle(e).backgroundColor);
    const blue = await color('#buy-power');
    await tap('#balls-open');
    await tap('#show-talents');
    for (const id of ['#balls-close', '#branch-normal', '#hint', '#new-steel']) assert.notEqual(await color(id), blue, id);
    // The walls are clearly darker than the shop.
    const light = ([r, g, b]: number[]) => 0.299 * r! + 0.587 * g! + 0.114 * b!;
    const { wallColor } = await import('../../src/ui/colors.ts');
    for (const layer of [120, 121, 122, 123]) {
      const wall = light([1, 3, 5].map((i) => parseInt(wallColor(layer).slice(i, i + 2), 16)));
      assert.ok(wall < light(blue.match(/\d+/g)!.map(Number)) - 10, `${layer}: ${wall}`);
    }
  }));

  test('the bar of Triple speed runs from full to empty, and fills up when more is added', () => withPhone({
    save: gameAt(60, { tokens: 1e15, heavySeen: true, collectorSeen: true, boostSeconds: 30 }),
  }, async ({ page, tap }) => {
    const bar = () => page.$eval('#boost', (b) => b.querySelector('.fill')!.getBoundingClientRect().width / b.getBoundingClientRect().width);
    const near = async (part: number) => { const now = await bar(); assert.ok(Math.abs(now - part) < 0.06, `${now} ${part}`); };
    await near(0.5);
    await tap('#boost');
    await near(1);
    await page.waitForTimeout(7000);
    assert.ok(await bar() < 0.95, 'it runs down');
    await tap('#boost');
    await near(1);
  }));

  test('a later run has goals of its own that stand out, and cannot be swapped', async () => {
    const save = gameAt(150, { runs: 1, furthest: 330, bonus: 3, heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true });
    save.goals.done = GOALS.slice(0, 9).map((g) => g.id);
    save.goals.seen = false;
    await withPhone({ save: { ...save, goals: { ...save.goals, done: [], aside: { id: 'rooms25', goal: 25, have: 3, again: false } } } }, async ({ text, tap }) => {
      await tap('#new-goals');
      assert.equal(await text('#goals-swap'), 'You can swap one goal for free.');
    });
    await withPhone({ save }, async ({ page, text, tap, tapAgain }) => {
      assert.equal(await text('#new-goals'), 'New: goals for this run');
      await tap('#new-goals');
      assert.equal(await page.locator('.goal:visible').count(), 3);
      assert.equal(await page.locator('.goal.run').count(), 1);
      assert.equal(await text('#goals-swap'), 'Goal 10 also gives a star. You can swap one goal for free.');
      assert.ok(!(await page.locator('.goal small').allInnerTexts()).some((small) => small.includes('★')));
      assert.equal(await text('.goal.run b'), 'Reach room 70');
      assert.match(await text('.goal.run small'), /^New run 1\/4 · 70 \/ 70 · .* tokens and a boost$/);
      await tap('.goal.run .act');
      assert.deepEqual([await text('#perks-title'), await text('#perk-0 b'), await text('#perk-1 b')], ['Choose a boost', 'Harder normal balls', 'Better finds']);
      await tap('#perk-0');
      assert.ok(await page.isVisible('#perk-0'), 'a quick double tap chooses nothing');
      await tap('#perks-close');
      assert.match(await text('.goal.run small'), /^New run 2\/4 · 0 \/ 5/);
      assert.equal(await page.isVisible('.goal.run .act'), false);
      await tap('#goals-new');
      await tapAgain('#goals-new');
      assert.equal(await page.locator('.goal.run').count(), 1);
      assert.match(await text('.goal:not(.run) small'), /double: \+2% for good/);
      await tap('#goals-close');
      await tap('#stars-open');
      assert.equal(await text('#treat-breaker .text'), 'All your balls hit steel fully in rooms 211 to 220 and 311 to 320.');
      await tap('#treat-breaker');
      await tapAgain('#treat-breaker');
      await tap('#stars-close');
      await tap('#where');
      assert.equal(await text('#breaker-rooms'), 'rooms 211 to 220 and 311 to 320');
    });
  });

  test('a boost for the run can wait, is chosen once, and can be looked up', async () => {
    const save = gameAt(150, { runs: 1, furthest: 330, bonus: 3, heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true });
    save.goals.runDone = 2;
    await withPhone({ save }, async ({ page, text, tap, tapAgain, saved }) => {
      await tap('#new-perk');
      assert.match(await text('#perks-what'), /You can choose 2/);
      assert.ok(!(await page.isVisible('#perks-have')));
      await tap('#perks-close');
      await tap('#new-perk');
      await tapAgain('#perk-1');
      assert.equal(await text('#perk-0 b'), 'Cheap Triple speed', 'the next choice');
      assert.match(await text('#perks-have'), /^Better finds: Hits by collectors pay 50% more\.$/);
      const price = await text('#boost .cost');
      await tapAgain('#perk-0');
      assert.ok(!(await page.isVisible('#perks')) && !(await page.isVisible('#new-perk')));
      assert.deepEqual((await saved()).perks, ['collector', 'cheapTriple']);
      assert.notEqual(await text('#boost .cost'), price);
      await page.reload();
      await tap('#menu-open');
      await tap('#perks-open');
      assert.equal(await text('#perks-title'), 'Boosts of this run');
      assert.ok(!(await page.isVisible('#perks-choice')));
      assert.equal(await page.locator('#perks-have li').count(), 2);
    });
    await withPhone({ save: gameAt(150) }, async ({ page, tap }) => {
      await tap('#menu-open');
      assert.ok(!(await page.isVisible('#perks-open')), 'not in the first run');
    });
  });

  test('later in a run, boosts come with rooms, add up, and the next one is announced', async () => {
    const seen = { runs: 1, furthest: 330, bonus: 3, heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, talentsSeen: true };
    const goals = { ...newGoals(), seen: true, runDone: 4 };
    for (const [width, height] of [[320, 568], [375, 667]] as const) {
      await withPhone({ save: gameAt(935, { ...seen, goals, perks: ['heavy', 'longDay', 'force', 'normal', 'steel', 'pay', 'longDay', 'force', 'collector'] }), width, height }, async ({ page, text, tap, tapAgain }) => {
        const fits = () => page.$eval('#perks', (e) => e.scrollHeight - e.clientHeight);
        await tap('#goals-open');
        assert.match(await text('#goals-swap'), /^Next boost to choose in room 1,?031\. /);
        await tap('#goals-close');
        await tap('#new-perk');
        assert.match(await text('#perk-0 .text'), /harder\. Now: \d+%\.$|twice as hard|as large/);
        assert.equal(await fits(), 0);
        await tapAgain('#perk-0');
        await tap('#menu-open');
        await tap('#perks-open');
        const have = await page.locator('#perks-have li').allInnerTexts();
        assert.ok(have.includes('Strong team: All balls hit 38% harder.') && have.includes('Long nights: Every time away counts for up to 16 hours instead of 8.'), have.join());
        assert.match(await text('#perks-next'), /^The next one comes in room 1,?031\.$/);
        assert.equal(await fits(), 0);
      });
    }
    await withPhone({ save: gameAt(150, { ...seen, goals: { ...goals, runDone: 3 }, perks: ['heavy', 'longDay', 'force'] }) }, async ({ text, tap }) => {
      await tap('#menu-open');
      await tap('#perks-open');
      assert.equal(await text('#perks-next'), 'The last goal of this run gives one. After that, every 100 rooms past your old record do.');
    });
  });

  test('the first collectors find more, and the window says so', async () => {
    for (const [room, more] of [[60, true], [125, false]] as const) await withPhone({ save: gameAt(room, { heavySeen: true, collectorSeen: true }) }, async ({ page, text, tap }) => {
      await tap('#balls-open');
      assert.equal((await text('#collector-about')).includes('Extra pay to room 120'), more);
      const income = async () => text('#mix-income');
      const plain = await income();
      await page.fill('#collector', '2');
      assert.notEqual(await income(), plain);
    });
  });

  test('after room 25, heavy balls come first, then the away mix, and talents later', async () => {
    const early = { heavySeen: false, awayMet: false, awaySeen: false };
    await withPhone({ save: gameAt(27, early) }, async ({ page, text, tap }) => {
      assert.equal(await text('#new-balls'), 'New: heavy balls');
      await tap('#new-balls');
      for (const id of ['#mix-tabs', '#mix-use']) assert.ok(!(await page.isVisible(id)), id);
      await tap('#balls-close');
      assert.ok(!(await page.isVisible('#new-balls')) && !(await page.isVisible('#new-talents')));
    });
    await withPhone({ save: gameAt(27, { ...early, heavySeen: true, countedTo: Date.now() - HOUR }) }, async ({ page, text, tap }) => {
      assert.equal(await text('#away-time'), 'Counted 1 h.', 'not before it is explained');
      await page.click('#away-close');
      await page.waitForTimeout(500);
      assert.equal(await text('#new-balls'), 'New: away mix');
      await tap('#new-balls');
      assert.equal(await page.getAttribute('#use-away', 'aria-pressed'), 'true');
      assert.match(await text('#mix-note'), /^For when you leave/);
      await tap('#balls-close');
      assert.ok(!(await page.isVisible('#new-balls')));
    });
  });

  test('heavy balls are explained before the away mix, also after going away at once', () => withPhone({
    save: gameAt(27, { heavySeen: false, awayMet: false, awaySeen: false, countedTo: Date.now() - HOUR }),
  }, async ({ page, text, tap }) => {
    await page.click('#away-close');
    await page.waitForTimeout(500);
    assert.equal(await text('#new-balls'), 'New: heavy balls');
    await tap('#new-balls');
    assert.ok(!(await page.isVisible('#mix-tabs')) && Number(await text('#normal-count')) > 0, 'the balls that are in the room');
    await tap('#balls-close');
    assert.equal(await text('#new-balls'), 'New: away mix');
  }));

  test('a new run warns about boosts that were not chosen', () => withPhone({
    save: gameAt(400, { runs: 1, furthest: 330, bonus: 3, goals: { ...newGoals(), seen: true, runDone: 2 } }),
  }, async ({ page, text, tap }) => {
    await tap('#menu-open');
    await tap('#run-open');
    assert.match(await text('#run-terms'), /upgrades, boosts of this run \(3 not chosen yet\) and ball levels\./, 'two that wait, and one of a goal that is done');
    assert.ok(await page.isVisible('#run-start'));
  }));

  test('the whole menu can be seen on the smallest phone', () => withPhone({
    save: gameAt(340, { runs: 1, furthest: 330, bonus: 3, carried: 5.1, perks: ['collector'], goals: { ...newGoals(), seen: true, runDone: 1 } }), width: 320, height: 568,
  }, async ({ page, tap }) => {
    await tap('#menu-open');
    assert.ok(await page.isVisible('#perks-open') && await page.isVisible('#run-open'));
    assert.equal(await page.$eval('#menu', (e) => e.scrollHeight - e.clientHeight), 0);
  }));

  test('Long nights changes what the star for a longer time away says', () => withPhone({
    save: gameAt(150, { runs: 1, furthest: 330, bonus: 3, starsSeen: true, perks: ['heavy', 'longDay'], goals: { ...newGoals(), seen: true, runDone: 2 } }),
  }, async ({ text, tap, tapAgain }) => {
    await tap('#stars-open');
    await tap('#stars-show-run');
    assert.equal(await text('#treat-longer .text'), 'The next long time away counts for up to 24 hours instead of 12.');
    await tap('#treat-longer');
    await tapAgain('#treat-longer');
    assert.match(await text('#treat-longer .text'), /away for more than 12 hours\.$/);
  }));

  test('coming back in the first steel: steel comes first, one hint at a time, and the label opens it again', () => withPhone({
    save: gameAt(115, { heavySeen: true, collectorSeen: true, awaySeen: false, countedTo: Date.now() - 60_000, tokens: 1e18, holdTold: false }), width: 320, height: 568,
  }, async ({ page, text, tap, until }) => {
    if (await page.isVisible('#away')) await tap('#away-close');
    assert.ok(await page.isVisible('#new-steel') && !(await page.isVisible('#new-balls')));
    assert.ok(!(await page.isVisible('#hint')), 'the hint waits');
    await tap('#new-steel');
    assert.equal(await text('#steel-rooms'), 'You are in steel walls now, until room 120.');
    await tap('#steel-balls');
    assert.ok(await page.isVisible('#balls') && !(await page.isVisible('#steel')));
    await tap('#balls-close');
    // Now the other news, one by one.
    for (const [news, close] of [['#new-workshop', '#workshop-close'], ['#new-talents', '#balls-close']] as const) {
      if (!(await page.isVisible(news))) continue;
      assert.ok(!(await page.isVisible('#hint')), 'one thing at a time');
      await tap(news);
      await tap(close);
    }
    await until('the hint', () => page.isVisible('#hint'));
    assert.equal(await text('#walls'), 'Steel walls');
    await tap('#where');
    assert.ok(await page.isVisible('#steel'), 'the label opens what it is about');
  }));

  test('holding to buy is mentioned once, when you are back with a lot of tokens', () => withPhone({
    save: gameAt(60, { ...seenAll, countedTo: Date.now() - 8 * HOUR, tokens: 1e15, holdTold: false }),
  }, async ({ page, text, tap, until }) => {
    assert.ok(!(await page.isVisible('#hint')));
    await tap('#away-close');
    await until('the hint', () => page.isVisible('#hint'));
    assert.equal(await text('#hint'), 'Hold to buy more');
    await page.waitForTimeout(450);
    const box = (await page.locator('#buy-power').boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 20);
    await page.mouse.down();
    await until('it goes away', async () => !(await page.isVisible('#hint')));
    await page.mouse.up();
    await page.reload();
    assert.ok(!(await page.isVisible('#hint')));
  }));

  test('goals: the first ones are explained, a finished one is collected with a tap, and one can be swapped', async () => {
    await withPhone({ save: gameAt(1) }, async ({ page }) => {
      assert.ok(!(await page.isVisible('#goals-open')) && !(await page.isVisible('#new-goals')));
    });
    const fresh = gameAt(4);
    fresh.goals.seen = false;
    await withPhone({ save: fresh }, async ({ page, tap }) => {
      await tap('#new-goals');
      assert.equal(await page.locator('.goal:visible').count(), 3);
      await tap('#goals-close');
      assert.ok(!(await page.isVisible('#new-goals')));
    });
    const save = gameAt(30, { heavySeen: true });
    save.goals.seen = false; // so that the button opens the window
    save.goals.open = [{ id: 'walls150', goal: 150, have: 150, again: false }, { id: 'buy25', goal: 25, have: 3, again: false }, { id: 'onlyHeavy5', goal: 5, have: 0, again: false }];
    for (const height of [667, 812]) {
      await withPhone({ save, height }, async ({ page, text, tap, tapAgain, saved }) => {
        assert.equal(await page.getAttribute('#goals-open', 'aria-label'), 'Goals: 1 done. Collect');
        // Next to the other buttons on a small phone, and above the room on a tall one.
        assert.equal(await page.locator('#bar #goals-open').count(), height === 667 ? 1 : 0);
        await tap('#goals-open');
        assert.equal(await text('#goals-bonus'), '+0% tokens');
        assert.equal(await text('.goal:nth-child(1) b'), 'Break 150 walls');
        assert.match(await text('.goal:nth-child(2) small'), /^3 \/ 25 · \+1% for good$/);
        await page.locator('.goal:nth-child(1) button').dblclick({ delay: 20 }); // the second tap must not swap the next goal
        assert.equal(await text('#goals-bonus'), '+1% tokens');
        assert.equal((await saved()).goals.swap, true);
        assert.match(await text('#goals-swap'), /^You can swap/);
        assert.notEqual(await text('.goal:nth-child(1) b'), 'Break 150 walls');
        await page.waitForTimeout(300);
        await tapAgain('.goal:nth-child(3) button');
        assert.notEqual(await text('.goal:nth-child(3) b'), 'Clear 5 rooms with only heavy balls');
        assert.match(await text('#goals-swap'), /^Collect a goal/);
        assert.equal(await page.locator('.goal button:visible').count(), 0);
        const { goals } = await saved();
        assert.deepEqual([goals.done, goals.skipped, goals.swap], [['walls150'], ['onlyHeavy5'], false]);
      });
    }
  });

  test('an extra boost is bought with two taps and chosen right away', () => withPhone({
    save: gameAt(430, { ...seenAll, runs: 1, furthest: 430, bonus: 3, starsFound: 20, goals: { ...newGoals(), seen: true } }), width: 320, height: 568,
  }, async ({ page, text, tap, tapAgain, saved }) => {
    await tap('#stars-open');
    await tap('#stars-show-run');
    assert.match(await text('#treat-extra'), /5 stars[^]*one more boost for this run\. The next one costs 10/);
    await tap('#treat-extra');
    await tapAgain('#treat-extra');
    assert.ok(await page.isVisible('#perks') && !(await page.isVisible('#stars')));
    await tapAgain('#perk-0');
    const state = await saved();
    assert.deepEqual([state.starsSpent, state.extraPerks, state.perks.length], [5, 1, 1]);
    await tap('#stars-open');
    assert.match(await text('#treat-extra'), /10 stars[^]*A new run starts at 5 again/);
  }));

  test('looks are bought with two taps, used at once and changed for free', () => withPhone({
    save: gameAt(430, { ...seenAll, starsFound: 2 }), width: 320, height: 568,
  }, async ({ page, text, tap, tapAgain, saved }) => {
    // The darkest of many places, because there can be a ball in any of them.
    const color = () => page.$eval('#view', (c: HTMLCanvasElement) => Array.from({ length: 40 }, (_, i) => [...c.getContext('2d')!.getImageData(c.width * (0.35 + 0.0075 * i), c.height * 0.3, 1, 1).data].slice(0, 3))
      .sort((p, q) => p[0]! + p[1]! + p[2]! - q[0]! - q[1]! - q[2]!)[0]!);
    await tap('#stars-open');
    await tap('#stars-show-looks');
    assert.ok(!(await page.isVisible('#treat-income')));
    await tap('#look-comet');
    assert.match(await text('#look-comet'), /Tap again/);
    await tapAgain('#look-comet');
    await tap('#look-sea');
    await tapAgain('#look-sea');
    const state = await saved();
    assert.deepEqual([state.starsSpent, state.looks], [4, { trail: 'comet', floor: 'sea', owned: ['comet', 'sea'] }]);
    assert.equal(await page.getAttribute('#look-rainbow', 'aria-disabled'), 'true', 'too few stars');
    const [red, , blue] = await color();
    assert.ok(blue! > red! + 20, `${red} ${blue}`);
    await tap('#look-night');
    assert.deepEqual([(await saved()).starsSpent, (await saved()).looks.floor, await text('#look-sea small')], [4, 'night', 'Yours']);
  }));

  test('a vault is opened with two taps, counts down in the room and says what it gave', () => withPhone({
    save: gameAt(208, { ...seenAll, starsFound: 2, runs: 3, furthest: 900, carried: 60 }), width: 320, height: 568,
  }, async ({ page, text, tap, tapAgain, until, saved }) => {
    await tap('#stars-open');
    assert.match(await text('#treat-vault'), /3 stars[^]*Open it in 2 minutes for .+ tokens and 1 star back, or later for half/);
    await tap('#treat-vault');
    await tapAgain('#treat-vault');
    assert.equal(await page.locator('dialog[open]').count(), 0, 'the room is visible');
    const { starsSpent, vault } = await saved();
    assert.equal(starsSpent, 3);
    await tap('#stars-open');
    assert.match(await text('#treat-vault'), /One is waiting/);
    await tap('#stars-close');
    await until('the vault', async () => (await text('#room')) === `Room ${vault!.layer + 1}`);
    await until('the time runs', async () => (await saved()).vault!.left < 119);
  }));

  test('a golden rush starts with two taps, closes the window and is kept', () => withPhone({
    save: gameAt(430, { ...seenAll, starsFound: 2 }), width: 320, height: 568,
  }, async ({ page, text, tap, tapAgain, saved }) => {
    await tap('#stars-open');
    assert.match(await text('#treat-rush'), /All walls of 50 rooms pay 10 times/);
    await tap('#treat-rush');
    assert.match(await text('#treat-rush'), /Tap again to use 3 stars/);
    await tapAgain('#treat-rush');
    assert.equal(await page.locator('dialog[open]').count(), 0, 'the room is visible');
    const state = await saved();
    assert.deepEqual([state.starsSpent, state.rush], [3, 479]);
    await tap('#stars-open');
    assert.match(await text('#treat-rush'), /lasts \d+ more rooms\. Another one adds 50/);
  }));

  test('stars swap a boost of this run for another, with two taps', () => withPhone({
    save: gameAt(430, { ...seenAll, newRunSeen: true, runs: 1, furthest: 600, bonus: 3, perks: ['heavy', 'cheapTriple'], goals: { ...newGoals(), seen: true, runDone: 2 } }), width: 320, height: 568,
  }, async ({ page, text, tap, tapAgain, saved }) => {
    await tap('#stars-open');
    await tap('#stars-show-run');
    await tap('#treat-swap');
    assert.equal(await text('#perks-title'), 'Give up a boost');
    await tap('#perks-swap button:nth-child(2)');
    assert.match(await text('#perks-swap button:nth-child(2)'), /Tap again to give this up for 2 stars\.$/);
    assert.equal((await saved()).starsSpent, 0);
    await tapAgain('#perks-swap button:nth-child(2)');
    assert.equal(await text('#perks-title'), 'Choose a boost');
    assert.deepEqual([(await saved()).starsSpent, (await saved()).perks], [2, ['heavy']]);
    assert.equal(await text('#perk-1 b'), 'Long nights', 'the other one of that pair');
    await tapAgain('#perk-1');
    assert.deepEqual((await saved()).perks, ['heavy', 'longDay']);
    assert.ok(!(await page.isVisible('#new-perk')));
  }));

  test('who races through steel sees no steel breaker', async () => {
    const save = gameAt(180, { ...seenAll, breakerSeen: false });
    save.goals.open = [{ id: 'walls150', goal: 9999, have: 0, again: false }, { id: 'buy25', goal: 25, have: 0, again: false }, { id: 'onlyNormal10', goal: 10, have: 0, again: false }];
    for (const [power, shown] of [[0, true], [400, false]] as const) {
      const levels = { ...save.levels, power: save.levels.power + power };
      await withPhone({ save: { ...save, levels } }, async ({ page, tap }) => {
        assert.equal(await page.isVisible('#new-breaker'), shown);
        assert.equal(await page.isVisible('#walls'), shown);
        await tap('#stars-open');
        assert.equal(await page.isVisible('#treat-breaker'), shown);
      });
    }
  });

  test('one tap collects every finished goal, and only a boost opens a window', async () => {
    const save = gameAt(30, { heavySeen: true, talentsSeen: true });
    save.goals.open = [{ id: 'walls150', goal: 150, have: 150, again: false }, { id: 'buy25', goal: 25, have: 25, again: false }, { id: 'onlyHeavy5', goal: 5, have: 0, again: false }];
    for (const height of [667, 812]) await withPhone({ save, height }, async ({ page, tap, saved }) => {
      assert.equal(await page.locator('#goals-open').getByText('Collect', { exact: true }).locator('visible=true').count(), 1, 'says what the tap does');
      if (height === 667) assert.ok(await page.$eval('#goals-open .label', (e) => e.scrollWidth <= e.parentElement!.clientWidth));
      await page.locator('#goals-open').dblclick({ delay: 20 });
      assert.equal(await page.locator('dialog[open]').count(), 0, 'the room stays visible, also after a double tap');
      assert.deepEqual((await saved()).goals.done, ['walls150', 'buy25']);
      assert.ok(!(await page.$eval('#goals-open', (e) => e.classList.contains('can'))));
      if (height === 667) assert.equal(await page.innerText('#goals-open .label'), 'Goals');
      await page.waitForTimeout(750);
      await tap('#goals-open');
      assert.ok(await page.isVisible('#goals'), 'with nothing to collect it opens the goals');
    });
    const run = gameAt(150, { ...seenAll, runs: 1, furthest: 330, bonus: 3 });
    await withPhone({ save: run }, async ({ page, text, tap, saved, until }) => {
      await until('the goal of this run', () => page.$eval('#goals-open', (e) => e.classList.contains('can')));
      await tap('#goals-open');
      assert.equal(await text('#perks-title'), 'Choose a boost');
      await tap('#perks-later');
      assert.ok(await page.isVisible('#new-perk'), 'a boost can wait, but not be missed');
      assert.equal((await saved()).goals.runDone, 1);
    });
  });

  test('a goal that is done in another window opens that window', async () => {
    const save = gameAt(150, { ...seenAll });
    save.goals.open = [{ id: 'star1', goal: 1, have: 0, again: false }, { id: 'talent1', goal: 1, have: 0, again: false }, { id: 'breaker1', goal: 1, have: 0, again: false }];
    await withPhone({ save }, async ({ page, tap }) => {
      for (const [i, id] of ['stars', 'balls', 'breaker'].entries()) {
        await tap('#goals-open');
        await tap(`.goal:nth-child(${i + 1}) b`);
        assert.ok(await page.isVisible(`#${id}`) && !(await page.isVisible('#goals')), id);
        if (id === 'balls') assert.ok(await page.isVisible('#talents-panel'));
        await tap(`#${id}-close`);
      }
    });
  });

  test('a star is shown once it is earned, explained once, and used with two taps', async () => {
    const seen = { heavySeen: true, collectorSeen: true, splitterSeen: true, ballLevelsSeen: true, steelSeen: true, breakerSeen: true, talentsSeen: true };
    await withPhone({ save: gameAt(119, seen) }, async ({ page }) => {
      assert.ok(!(await page.isVisible('#stars-open')) && !(await page.isVisible('#new-stars')));
    });
    const last = gameAt(120, seen);
    for (const wall of last.walls) wall.hp = 1;
    await withPhone({ save: last }, async ({ page, until }) => {
      await until('a star', () => page.isVisible('#new-stars'));
      assert.equal(await page.getAttribute('#stars-open', 'aria-label'), 'You have 1 star');
    });
    await withPhone({ save: gameAt(430, { ...seen, newRunSeen: true }) }, async ({ page, text, tap, tapAgain, saved }) => {
      await tap('#new-stars');
      assert.equal(await text('#stars-left'), '4 stars');
      assert.equal(await text('#stars-next'), '520');
      await tap('#treat-income');
      assert.equal((await saved()).starsSpent, 0);
      assert.equal(await text('#treat-income .text'), 'Tap again to use 3 stars.');
      await tap('#treat-breaker'); // another one: that one has to be tapped twice too
      assert.match(await text('#treat-income .text'), /tokens at once/);
      const before = (await saved()).tokens;
      await tap('#treat-income');
      await tapAgain('#treat-income');
      const after = await saved();
      assert.equal(after.starsSpent, 3);
      assert.ok(after.tokens > before * 100);
      assert.match(await text('#stars-note'), /^You got .* tokens\.$/);
      assert.equal(await page.getAttribute('#treat-income', 'aria-disabled'), 'true');
      await tap('#treat-breaker');
      await tapAgain('#treat-breaker');
      assert.equal((await saved()).breaker, 620);
      assert.equal(await text('#stars-left'), '0 stars');
      await tap('#stars-close');
      assert.equal(await text('#walls'), 'Breaker set');
      await page.reload();
      assert.equal(await text('#stars-count'), '0');
      assert.ok(!(await page.isVisible('#new-stars')));
    });
    await withPhone({ save: gameAt(119, { ...seen, mixes: { playing: { heavy: 0, collector: 0, splitter: 0 }, away: { heavy: 1, collector: 0, splitter: 0 } }, countedTo: Date.now() - 3600_000 }) }, async ({ page, text }) => {
      assert.equal(await page.isVisible('#away-stars'), true);
      assert.equal(await text('#away-stars'), '★ You got 1 star for clearing steel.');
    });
  });

  test('steel is drawn differently from bricks, near and far', async () => {
    const dark = (room: number, keys: number) => {
      let count = 0;
      return withPhone({ save: gameAt(room, { levels: { power: 0, balls: 0, speed: 0, bounty: 0, boostHits: 0, nightPay: 0 } }), calm: true }, async ({ page }) => {
        for (let i = 0; i < keys; i++) await page.keyboard.press('-');
        await page.waitForTimeout(200);
        // Rivets are the only things in this colour.
        count = await page.$eval('#view', (e) => {
          const canvas = e as HTMLCanvasElement;
          const d = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]! - 0x44) < 14 && Math.abs(d[i + 1]! - 0x4c) < 14 && Math.abs(d[i + 2]! - 0x59) < 14) n++;
          return n;
        });
      }).then(() => count);
    };
    const [steel, brick, far, farBefore, furthest] = await Promise.all([dark(113, 0), dark(103, 0), dark(104, 3), dark(60, 1), dark(104, 7)]);
    assert.ok(steel > brick + 50, `${steel} ${brick}`);
    assert.ok(far > farBefore + 50, `${far} ${farBefore}`);
    assert.ok(furthest > farBefore + 50, `${furthest} ${farBefore}`);
  });

  test('a later new run is only announced when it is a real step', () => withPhone({
    save: gameAt(1150, { bonus: 3, carried: 5, runs: 1, furthest: 300, ballLevelsSeen: true, heavySeen: true, collectorSeen: true, splitterSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, awayMet: true, awaySeen: true, goals: { ...newGoals(), seen: true, runDone: 0 } }),
  }, async ({ page, text, tap, until }) => {
    await until('the announcement', () => page.isVisible('#new-run'));
    assert.match(await text('#new-run'), /^New run: ×6(\.\d)? tokens$/);
    await tap('#new-run');
    assert.ok(!(await page.isVisible('#run-hint')));
  }));

  test('before room 300 there is no new run', () => withPhone({ save: gameAt(250) }, async ({ page, tap }) => {
    assert.ok(!(await page.isVisible('#new-run')));
    await tap('#menu-open');
    assert.ok(!(await page.isVisible('#run-open')));
  }));

  test('a new run is announced, explained and takes two taps', () => withPhone({
    save: gameAt(312, { ballLevelsSeen: true, heavySeen: true, collectorSeen: true, splitterSeen: true, steelSeen: true, breakerSeen: true, starsSeen: true, tokens: 1e13, paces: Array(11).fill(1) }),
  }, async ({ page, text, tap, tapAgain, saved, until }) => {
    await until('the guide', () => page.isVisible('#new-run'));
    assert.equal((await text('#new-run')).replace(/\s+/g, ' '), 'Rooms are getting slow. Time for a new run?');
    assert.ok(!(await page.$eval('#menu-open', (e) => e.classList.contains('dot'))));
    await tap('#new-run');
    assert.equal(await text('#run-bonus'), '×3');
    assert.match(await text('#run-what'), /^Race back to room 31\d in about \d+ minutes of play, and go further: you earn 3 times the tokens and hit 5 times as hard, for good\.$/, 'first why, then what it costs');
    assert.match(await text('#run-goals'), /^You get\s+Up to 12 boosts, .*\s+Four goals, with a star for room 3\d\d\.$/);
    assert.ok(!(await page.isVisible('#run-wait')));
    assert.match(await text('#run-terms'), /You go back to room 1, and lose your tokens, upgrades and ball levels.*You keep your stars.* and record\./s);
    assert.match(await text('#run-hint'), /rooms take longer/);
    await tap('#run-start');
    assert.match(await text('#run-start'), /^Tap again/);
    assert.match(await text('#room'), /^Room 31\d$/, 'nothing changes before the second tap');
    await tap('#run-close');
    assert.ok(!(await page.isVisible('#new-run')), 'announced only once');
    assert.ok(await page.$eval('#menu-open', (e) => e.classList.contains('dot')), 'and then a dot');

    await tap('#menu-open');
    await tap('#run-open');
    assert.equal(await text('#run-start'), 'Start a new run', 'closing the window takes the first tap back');
    await tap('#run-start');
    await tapAgain('#run-start');
    assert.equal(await text('#room'), 'Room 1');
    assert.equal(await text('#buy-balls .what'), '1 → 2');
    assert.match(await text('#buy-power .what'), /^5\d → /, 'the power that carried over');
    assert.ok(await page.isVisible('#balls-open'), 'the kinds of balls stay unlocked');
    assert.equal((await saved()).bonus, 3);
    await page.reload();
    await tap('#menu-open');
    assert.match(await text('#menu-run'), /^Run 2: ×3 tokens, ×5(\.\d)? power\. Record: room 31\d\.$/);
    await tap('#run-open');
    assert.match(await text('#run-wait'), /^Not yet: clear \d\d\d more rooms first$/);
    assert.equal(await text('#run-what'), 'Then you can start over whenever you want.');
    assert.match(await text('#run-goals'), /^You would get now/);
    assert.ok(!(await page.isVisible('#run-start')) && !(await page.isVisible('#run-bonus')));
  }));

  test('everything in New run can be seen on the smallest phone', () => withPhone({
    save: gameAt(340, { runs: 1, furthest: 330, bonus: 3, carried: 5.1, perks: ['collector'], breaker: 420, goals: { ...newGoals(), seen: true, runDone: 1 } }), width: 320, height: 568,
  }, async ({ page, tap }) => {
    await tap('#menu-open');
    await tap('#run-open');
    assert.ok(await page.isVisible('#run-hint') && await page.isVisible('#run-boosts') && await page.isVisible('#run-breaker'));
    assert.deepEqual(await page.$eval('#run', (e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]), [0, 0]);
  }));

  test('the second new run opens the workshop, where choices are final when it closes', () => withPhone({
    save: gameAt(1201, { bonus: 3.2, carried: 5.3, runs: 1, furthest: 340, keystones: 12, newRunSeen: true, boostHitsSeen: true }),
  }, async ({ page, text, tap, tapAgain, saved, until }) => {
    await tap('#menu-open');
    assert.ok(!(await page.isVisible('#workshop-open')), 'not before that');
    await tap('#run-open');
    assert.match(await text('#run-goals'), /^You get\s+\d\d keystones for the workshop\. Next: room 12\d\d\.\s+Up to 12 boosts\. Each is a choice of two\.\s+Four goals/);
    await tap('#run-start');
    await tapAgain('#run-start');
    assert.ok(await page.isVisible('#workshop'));
    const have = Number(await text('#workshop-left'));
    assert.ok(have > 60);
    assert.ok(!(await page.isVisible('#workshop-undo')) && !(await page.isVisible('#workshop-back')));
    assert.equal(await text('#workshop-note'), 'What you choose stays, in every run.');
    assert.match(await text('#tool-shortcut'), /You go there when you close this\./, 'before it is bought');
    await tap('#tool-shortcut');
    await tap('#tool-shortcut');
    assert.equal(await text('#workshop-left'), String(have - 4), 'a double tap buys one');
    assert.match(await text('#workshop-note'), /^Final when you close this\. You go to room 8\d\.$/);
    await page.waitForTimeout(550);
    await tap('#tool-shortcut');
    await page.waitForTimeout(550);
    await tap('#tool-fastTrack');
    assert.equal(await text('#workshop-left'), String(have - 4 - 6 - 3));
    await tap('#workshop-undo');
    assert.equal(await text('#workshop-left'), String(have));
    await page.waitForTimeout(550);
    await tap('#tool-shortcut');
    assert.match(await text('#tool-shortcut'), /^Shortcut 1\/30\s+6 keystones\s+Runs start in room 1\d\d, .* Now: 8\d\./);
    assert.match(await text('#room'), /^Room \d$/, 'not yet');
    await tap('#workshop-close');
    await until('the shortcut', async () => /^Room (8|9)\d$/.test(await text('#room')));
    assert.ok(!(await page.isVisible('#new-workshop')));
    await tap('#menu-open');
    await tap('#workshop-open');
    assert.ok(!(await page.isVisible('#workshop-undo')), 'final');
    await tap('#workshop-back');
    assert.match(await text('#workshop-note'), /come back at your next new run/);
    assert.equal((await saved()).takeBack, true);
    await tap('#workshop-back');
    assert.equal((await saved()).takeBack, false);
  }));

  test('a shortcut to a room behind you cannot be bought', () => withPhone({
    save: gameAt(880, { ...seenAll, runs: 2, furthest: 900, keystones: 40, workshopSeen: true }), width: 320, height: 568,
  }, async ({ page, text, tap }) => {
    await tap('#menu-open');
    await tap('#workshop-open');
    assert.match(await text('#tool-shortcut'), /You are past every room it can skip to\. You can buy it at the start of your next run\./);
    assert.equal(await page.getAttribute('#tool-shortcut', 'aria-disabled'), 'true');
    await page.locator('#tool-shortcut').click({ force: true });
    assert.equal(await text('#workshop-left'), '40');
    await page.waitForTimeout(550);
    await tap('#tool-fastTrack');
    assert.equal(await text('#workshop-note'), 'Final when you close this.');
    await page.waitForTimeout(550);
    assert.equal(await shakes(page), 0);
    await page.touchscreen.tap(160, 3);
    assert.ok(await page.isVisible('#workshop'));
    assert.equal(await shakes(page, '#workshop-line'), 1, 'a tap next to it points at why it stays');
  }));

  test('Shortcut leaves out the rooms behind you, and gives its keystones back when the balls get past it first', () => withPhone({
    // The first levels go to rooms 71 and 136, which are behind.
    save: gameAt(194, { ...seenAll, runs: 2, furthest: 1000, keystones: 40, workshopSeen: true, levels: { ...newGame(0).levels, ...expectedLevels(400) } }), width: 320, height: 568,
  }, async ({ page, text, tap, until, saved }) => {
    await tap('#menu-open');
    await tap('#workshop-open');
    assert.match(await text('#tool-shortcut'), /levels at once\)/);
    await tap('#tool-shortcut');
    const left = Number(await text('#workshop-left'));
    assert.ok(left < 40);
    await until('the balls to get past it', async () => (await text('#workshop-left')) === '40');
    assert.ok(!(await page.isVisible('#workshop-undo')), 'nothing left to undo');
    await tap('#workshop-close');
    assert.equal((await saved()).workshop.shortcut, 0);
  }));

  test('buttons react while pressed, and a price that is too high shakes', async () => {
    for (const calm of [false, true]) {
      await withPhone({ save: gameAt(40, { ...seenAll, tokens: 0 }), calm }, async ({ page, tap, until }) => {
        const style = (id: string) => page.$eval(id, (e) => [getComputedStyle(e).scale, getComputedStyle(e).opacity]);
        for (const id of ['#balls-open', '#menu-open', '#boost']) {
          const box = (await page.locator(id).boundingBox())!;
          await page.mouse.move(box.x + 20, box.y + 20);
          await page.mouse.down();
          assert.deepEqual(await style(id), [calm ? 'none' : '0.96', '0.7'], id);
          await page.mouse.move(2, 200);
          await page.mouse.up();
          await until('it is back', async () => (await style(id))[1] === '1');
        }
        assert.equal(await shakes(page), 0);
        await page.$eval('#boost', (e) => { if (e.ariaDisabled !== 'true') throw new Error('not too expensive'); });
        const boost = (await page.locator('#boost').boundingBox())!;
        await page.touchscreen.tap(boost.x + 20, boost.y + 20); // tap() waits until it can be used
        assert.equal(await shakes(page, '#boost .cost'), 1);
        await tap('#menu-open');
        assert.equal(await shakes(page, '#menu-open'), 0);
      });
    }
    await withPhone({ save: gameAt(40, { ...seenAll, tokens: 1800 }) }, async ({ page, tap }) => {
      assert.ok(await page.$eval('#buy-power', (e) => e.classList.contains('can')));
      await tap('#buy-power');
      assert.equal(await shakes(page, '#buy-power .cost'), 0, 'not after buying, also when the next one is too expensive');
    });
  });

  test('who already did new runs hears about the workshop', () => withPhone({
    save: gameAt(700, { ...seenAll, runs: 2, furthest: 900, keystones: 40, breakerSeen: true }),
  }, async ({ page, tap, until }) => {
    await until('the announcement', () => page.isVisible('#new-workshop'));
    await tap('#new-workshop');
    await tap('#workshop-close');
    assert.ok(!(await page.isVisible('#new-workshop')));
  }));

  test('the Buyer buys by itself, saves up for Triple speed after a tap, and can be turned off', () => withPhone({
    save: gameAt(400, { ...seenAll, runs: 2, furthest: 900, keystones: 200, workshopSeen: true, workshop: tools({ buyer: 3 }), tokens: 1e22 }),
  }, async ({ page, text, tap, until, saved }) => {
    const level = async () => { await page.evaluate(() => dispatchEvent(new Event('pagehide'))); return (await saved()).levels.power; };
    const start = expectedLevels(399).power;
    await until('some levels', async () => (await level()) > start);
    await until('all is spent', async () => page.$eval('#boost', (b) => !b.classList.contains('can')));
    await tap('#boost');
    assert.equal(await text('#boost .what'), 'Saving up for this');
    await tap('#menu-open');
    await tap('#workshop-open');
    await tap('#shelf-help');
    assert.equal(await text('#workshop-buying'), 'Buying: on');
    await tap('#workshop-buying');
    assert.equal(await text('#workshop-buying'), 'Buying: off');
    await tap('#workshop-close');
    await until('it no longer saves', async () => (await text('#boost .what')) !== 'Saving up for this');
    const then = await level();
    await page.waitForTimeout(400);
    assert.equal(await level(), then);
  }));

  test('the Night buyer says what it bought, and can be turned off next to it', () => withPhone({
    save: gameAt(400, { ...seenAll, runs: 2, furthest: 900, keystones: 200, workshopSeen: true, workshop: tools({ nightBuyer: 2 }), countedTo: Date.now() - 8 * HOUR }), width: 320, height: 568,
  }, async ({ page, text, tap }) => {
    assert.match(await text('#away-bought'), /^Your Night buyer bought \d+ upgrades\.$/);
    assert.deepEqual(await page.$eval('#away', (e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]), [0, 0]);
    await tap('#away-close');
    await page.waitForTimeout(500);
    await tap('#menu-open');
    await tap('#workshop-open');
    assert.ok(!(await page.isVisible('#workshop-buying')));
    await tap('#shelf-help');
    assert.equal(await text('#workshop-buying'), 'Buying: on');
  }));

  test('with Third choice there are three boosts to choose from', () => withPhone({
    save: gameAt(400, { ...seenAll, runs: 2, furthest: 900, keystones: 200, workshopSeen: true, workshop: tools({ thirdBoost: 1 }), goals: { ...newGoals(), seen: true, runDone: 1 } }), width: 320, height: 568,
  }, async ({ page, tap, tapAgain, saved, until }) => {
    await until('the choice', () => page.isVisible('#new-perk'));
    await tap('#new-perk');
    assert.equal(await page.locator('#perks-choice button:visible').count(), 3);
    assert.deepEqual(await page.$eval('#perks', (e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]), [0, 0]);
    await tapAgain('#perk-2');
    assert.equal((await saved()).perks.length, 1);
  }));

  test('the workshop stays still, and a dot says which tabs have something to buy', async () => {
    for (const [width, height] of [[320, 568], [375, 667], [393, 852]] as const) await withPhone({
      save: gameAt(1, { ...seenAll, runs: 2, furthest: 900, keystones: 12, workshopSeen: true }), width, height,
    }, async ({ page, tap }) => {
      await tap('#menu-open');
      await tap('#workshop-open');
      const places = () => page.evaluate(() => [...document.querySelectorAll('#workshop .tabs button, #workshop-close')].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.left)]; }));
      await page.addStyleTag({ content: 'button { scale: none !important }' });
      const before = await places();
      for (const shelf of ['balls', 'help', 'runs']) {
        await tap(`#shelf-${shelf}`);
        assert.deepEqual(await places(), before, shelf);
        assert.equal(await page.locator('#workshop-tools button:visible').count(), 4);
      }
      const dots = () => page.$$eval('#workshop .tabs button', (all) => all.map((b) => b.classList.contains('dot')));
      assert.deepEqual(await dots(), [true, true, true]);
      assert.equal(await page.textContent('#tool-buyer .level-now'), ' 0/3');
      await tap('#tool-shortcut');
      assert.deepEqual(await places(), before, 'also after buying');
      await page.waitForTimeout(550);
      await tap('#tool-shortcut');
      assert.deepEqual(await dots(), [false, false, false], 'two keystones left');
      assert.ok(await page.$$eval('#workshop .tabs button', (all) => all.every((b) => (b as HTMLElement).offsetWidth >= 44 && (b as HTMLElement).offsetHeight >= 44)));
    });
  });

  test('the whole workshop can be seen on the smallest phone', async () => {
    const most = Object.fromEntries(Object.entries(WORKSHOP).map(([id, { maxLevel }]) => [id, Math.min(maxLevel, 100)]));
    for (const levels of [{}, Object.fromEntries(Object.keys(WORKSHOP).map((id) => [id, 1])), most]) {
      await withPhone({
        save: gameAt(98_765, { ...seenAll, runs: 9, furthest: 98_000, keystones: 9_234_567, workshopSeen: true, workshop: tools(levels) }), width: 320, height: 568,
      }, async ({ page, tap }) => {
        await tap('#menu-open');
        await tap('#workshop-open');
        await tap('#tool-fastTrack');
        for (const shelf of ['runs', 'balls', 'help']) {
          await tap(`#shelf-${shelf}`);
          assert.deepEqual(await page.$eval('#workshop', (e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]), [0, 0]);
          assert.deepEqual(await page.$$eval('#workshop button:not([hidden])', (all: HTMLElement[]) => all.filter((b) => b.scrollWidth > b.clientWidth || b.offsetHeight < 40).map((b) => `${b.id} ${b.scrollWidth} ${b.clientWidth} ${b.offsetHeight}`)), []);
          assert.ok(await page.$$eval('#workshop .tabs button', (all) => all.every((b) => b.scrollWidth <= b.clientWidth)));
        }
      });
    }
  });

  test('a new run before the old record says what waiting would give, and leaves the bonus as it is', () => withPhone({
    save: gameAt(870, { ...seenAll, bonus: 8.5, carried: 9.7, runs: 3, furthest: 2000, keystones: 40, workshopSeen: true, newRunSeen: true }),
  }, async ({ page, text, tap, tapAgain, saved }) => {
    assert.ok(!(await page.isVisible('#new-run')), 'not announced');
    await tap('#menu-open');
    await tap('#run-open');
    assert.ok(!(await page.isVisible('#run-bonus')) && !(await page.isVisible('#run-wait')));
    assert.equal(await text('#run-what'), 'An early run: tokens stay at ×8.5 and power at ×9.7.');
    assert.match(await text('#run-goals'), /^You get\s+1 keystone for the workshop\./);
    assert.match(await text('#run-hint'), /^Clear room 20\d\d for \d\d keystones and a bigger bonus\.$/);
    await tap('#run-start');
    await tapAgain('#run-start');
    assert.equal(await text('#workshop-left'), '41');
    const { bonus, carried, furthest, runs } = await saved();
    assert.deepEqual([bonus, carried, furthest, runs], [8.5, 9.7, 2000, 4]);
  }));

  test('New run fits, with its title on one line, when it can start, when that is early and when it cannot', async () => {
    for (const [room, furthest, bonus] of [[1300, 900, 3.4], [1300, 9000, 22.6], [280, 9000, 122.6]] as const) await withPhone({
      save: gameAt(room, { ...seenAll, bonus, carried: 40, runs: 9, furthest, keystones: 900, takeBack: true, workshop: tools({ strong: 3 }), workshopSeen: true, newRunSeen: true, breaker: room + 20, perks: ['heavy'] }), width: 320, height: 568,
    }, async ({ page, tap }) => {
      await tap('#menu-open');
      await tap('#run-open');
      assert.equal(await page.isVisible('#run-start'), room > 300);
      assert.equal(await page.isVisible('#run-wait'), room < 300);
      assert.deepEqual(await page.$eval('#run', (e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]), [0, 0]);
      assert.ok(await page.$eval('#run-title', (e) => (e as HTMLElement).offsetHeight < 30 && e.scrollWidth <= e.clientWidth));
    });
  });

  test('a new run for a small step says that waiting is better', () => withPhone({
    save: gameAt(401, { bonus: 3, carried: 5, runs: 1, furthest: 300, newRunSeen: true }),
  }, async ({ page, text, tap }) => {
    await tap('#menu-open');
    await tap('#run-open');
    assert.match(await text('#run-what'), /Tokens go from ×3 to ×3\.4, and power from ×5 to ×5\.\d\./);
    assert.ok(await page.isVisible('#run-hint'));
  }));

  test('progress can be copied and restored', async () => {
    let copy = '';
    await withPhone({ save: gameAt(108, { tokens: 5e6 }) }, async ({ page, text, tap, until }) => {
      await tap('#menu-open');
      await tap('#backup-open');
      await tap('#copy');
      await until('the message', async () => (await text('#backup-note')).startsWith('Copied. The text holds room 10'));
      copy = await page.evaluate(() => navigator.clipboard.readText());
    });
    await withPhone({}, async ({ page, text, tap, tapAgain }) => {
      await tap('#menu-open');
      await tap('#backup-open');
      await tap('#restore');
      assert.equal(await text('#backup-note'), 'Paste your progress in the box first.');
      await page.fill('#backup-text', copy.slice(0, 200));
      await tap('#restore');
      assert.match(await text('#backup-note'), /not a complete progress text/);
      await page.fill('#backup-text', copy);
      await tap('#restore');
      assert.match(await text('#backup-note'), /^The text holds room 10\d with 5.*It replaces what you have now: room 1 /);
      assert.equal(await text('#room'), 'Room 1', 'nothing changes before the second tap');
      await tapAgain('#restore');
      assert.match(await text('#room'), /^Room 10\d$/);
      await page.reload();
      assert.match(await text('#room'), /^Room 1[01]\d$/);
    });
  });

  test('when copying is refused, the text is shown and selected', () => withPhone({
    save: gameAt(30), prepare: () => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); },
  }, async ({ page, text, tap, until }) => {
    await tap('#menu-open');
    await tap('#backup-open');
    await tap('#copy');
    await until('the message', async () => (await text('#backup-note')).includes('did not allow copying'));
    assert.ok(await page.$eval('#backup-text', (e) => {
      const box = e as HTMLTextAreaElement;
      return box.value.startsWith('WALL1.') && box.selectionEnd - box.selectionStart === box.value.length;
    }));
  }));

  test('test mode has its own game', () => withPhone({ hash: '#test' }, async ({ page, text, tap, saved }) => {
    const open = () => tap('#test-open');
    await open();
    await page.fill('#test-room', '60');
    await tap('#test-jump button');
    assert.match(await text('#room'), /^Room 6\d$/);
    const before = await text('#token-count');
    await open();
    await tap('#test-tokens');
    assert.notEqual(await text('#token-count'), before);
    await open();
    await tap('#test-speed');
    assert.equal(await text('#test-open'), 'Test mode, 10 times faster');
    await open();
    await tap('#test-away-1');
    assert.match(await text('#away-time'), /^Counted 1 h/);
    await tap('#away-close');
    // A copy of the real game is refused here.
    await tap('#menu-open');
    await tap('#backup-open');
    await page.fill('#backup-text', toText(gameAt(5)));
    await tap('#restore');
    assert.match(await text('#backup-note'), /from the real game/);
    await tap('#backup-close');
    assert.ok((await saved(TEST_KEY)).wallsBroken > 200);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), GAME_KEY), null);
    await open();
    await Promise.all([page.waitForEvent('load'), tap('#test-leave')]);
    assert.equal(await text('#room'), 'Room 1');
    assert.ok(!(await page.isVisible('#test-open')));
  }));

  test('zooming out shows the walls ahead, and the button goes back', () => withPhone({ save: gameAt(108) }, async ({ page, tap, until }) => {
    assert.ok(!(await page.isVisible('#back')));
    const box = (await page.locator('#stage').boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const fingers = (gap: number) => [{ x: x - gap, y, id: 0 }, { x: x + gap, y, id: 1 }];
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(140) });
    for (let gap = 130; gap >= 30; gap -= 10) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(gap) });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await until('the button', () => page.isVisible('#back'));
    await tap('#back');
    await until('the room again', async () => !(await page.isVisible('#back')));
    // The same with a mouse wheel and with keys.
    await page.$eval('#stage', (e) => { for (let i = 0; i < 5; i++) e.dispatchEvent(new WheelEvent('wheel', { deltaY: 150, cancelable: true })); });
    await until('the button after scrolling', () => page.isVisible('#back'));
    await tap('#back');
    await until('the room again', async () => !(await page.isVisible('#back')));
    for (let i = 0; i < 5; i++) await page.keyboard.press('-');
    await until('the button after the keys', () => page.isVisible('#back'));
  }));

  for (const calm of [false, true]) {
    test(`the room is drawn and moves${calm ? ', also with reduced motion' : ''}`, () => withPhone({
      save: gameAt(108, { heavy: 3, collector: 3, boostSeconds: 200 }), calm,
    }, async ({ page, until }) => {
      const look = () => page.$eval('#view', (e) => {
        const canvas = e as HTMLCanvasElement;
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        const colors = new Set<number>();
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const c = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
          colors.add(c);
          sum = (sum * 31 + c) | 0;
        }
        return { colors: colors.size, sum };
      });
      // On a busy computer the page can be loaded a moment before its first picture.
      await until('a room with more than 20 colours', async () => (await look()).colors > 20);
      const first = await look();
      await page.waitForTimeout(300);
      assert.notEqual((await look()).sum, first.sum);
    }));
  }

  test('sound starts with the first tap, rests in the background, and stays off when turned off', () => withPhone({
    save: gameAt(30, { tokens: 1e9 }),
    prepare: () => {
      const w = window as unknown as { played: number; audio?: AudioContext };
      w.played = 0;
      const { start } = AudioBufferSourceNode.prototype;
      AudioBufferSourceNode.prototype.start = function (...rest) { w.played++; return start.apply(this, rest); };
      const Real = AudioContext;
      window.AudioContext = class extends Real { constructor() { super(); w.audio = this; } };
    },
  }, async ({ page, tap, until }) => {
    const played = () => page.evaluate(() => (window as unknown as { played: number }).played);
    const audio = () => page.evaluate(() => (window as unknown as { audio?: AudioContext }).audio?.state ?? 'none');
    const pressed = () => page.getAttribute('#sound', 'aria-pressed');
    const background = (hidden: boolean) => page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    const silent = async () => {
      const before = await played();
      await page.waitForTimeout(700);
      assert.equal(await played(), before);
    };
    assert.equal(await pressed(), 'true');
    await silent();
    assert.equal(await audio(), 'none');

    await tap('#buy-power');
    await until('sounds', async () => (await played()) > 3);
    assert.equal(await audio(), 'running');

    await background(true);
    await until('rest', async () => (await audio()) === 'suspended');
    await silent();
    await background(false);
    await until('sound again', async () => (await audio()) === 'running');

    await tap('#menu-open');
    await tap('#sound');
    assert.equal(await pressed(), 'false');
    await tap('#menu-close');
    await until('off', async () => (await audio()) === 'suspended');
    await tap('#buy-power');
    await silent();
    await page.reload();
    assert.equal(await pressed(), 'false');
    await tap('#buy-power');
    await silent();
    assert.equal(await audio(), 'none');
    await tap('#menu-open');
    await tap('#sound');
    await until('on again', async () => (await played()) > 3);
    assert.equal(await pressed(), 'true');
  }));

  test('the game works in a browser without sound', () => withPhone({
    save: gameAt(30, { tokens: 1e9 }),
    prepare: () => { delete (window as { AudioContext?: unknown }).AudioContext; },
  }, async ({ tap, text }) => {
    const before = await text('#buy-power .what');
    await tap('#buy-power');
    assert.notEqual(await text('#buy-power .what'), before);
    await tap('#menu-open');
    await tap('#sound');
    await tap('#sound');
  }));

  // Phones have different fonts. Every size is tried with the font this computer has, and with one
  // fixed font made about 12% wider, which is wider than the usual phone fonts.
  // The longest texts, and nine done, so that the next also gives a star.
  const longGoals = {
    ...newGoals(), seen: false, done: GOALS.slice(0, 9).map((g) => g.id), fourth: true, runDone: 1,
    open: [
      { id: 'steelBare8', goal: 10, have: 3, again: false }, { id: 'whileSplit50', goal: 200, have: 188, again: true },
      { id: 'threeKinds10', goal: 10, have: 10, again: false }, { id: 'roomsBoost10', goal: 30, have: 3, again: true },
    ],
  };
  for (const [width, height] of [[320, 568], [375, 548], [360, 640], [375, 667], [390, 760], [375, 812], [430, 932]] as const) for (const wide of [false, true]) {
    test(`"Your balls" fits with four kinds at ${width} by ${height}${wide ? ' with a wider font' : ''}`, () => withPhone({
      save: gameAt(1330, { heavySeen: true, collectorSeen: true, splitterSeen: true, heavy: 10, splitter: 10, ballLevels: { normal: 1234, heavy: 1233, collector: 0, splitter: 7 } }), width, height,
    }, async ({ page, tap }) => {
      if (wide) await page.addStyleTag({ content: 'body { font-family: "Liberation Sans" } * { letter-spacing: .06em !important }' });
      await tap('#balls-open');
      const fits = () => page.$eval('#balls', (e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight, ...[...e.querySelectorAll<HTMLElement>('span, b, small, p, th, td')].filter((x) => x.offsetHeight > 0 && parseFloat(getComputedStyle(x).fontSize) < 12).map((x) => x.id || x.className)]);
      await tap('#show-mix');
      await page.fill('#heavy', '9');
      assert.deepEqual(await fits(), [0, 0]);
      // Every kind has a picture and says what it does, clear of the numbers.
      const range = (id: string, part: string) => page.$$eval(`${id} ${part}`, (all) => all.filter((e) => (e as HTMLElement).offsetHeight > 0).map((e) => { const r = document.createRange(); r.selectNodeContents(e); return [r.getBoundingClientRect().left, r.getBoundingClientRect().right]; }));
      const [about, counts] = [await range('.kind', '.about'), await range('.kind', '.count')];
      assert.equal(about.length, 4);
      about.forEach(([, right], i) => assert.ok(right! < counts[i]![0]!, `row ${i}: ${right} ${counts[i]![0]}`));
      assert.equal(await page.locator('.kind .ball').count(), 4);
      assert.ok(await page.$$eval('.kind input', (all) => all.length === 3 && all.every((i) => i.clientWidth > 90 && i.clientHeight >= 40)));
      await tap('#use-away');
      assert.deepEqual(await fits(), [0, 0]);
      await tap('#show-levels');
      assert.deepEqual(await fits(), [0, 0]);
      assert.ok(await page.$$eval('.level', (all) => all.length === 4 && all.every((b) => (b as HTMLElement).offsetHeight >= 44 && [...b.children].every((c) => c.getBoundingClientRect().right <= b.getBoundingClientRect().right))));
    }));
    for (const room of width <= 360 ? [4313, 104_313] : [4313]) test(`everything fits at ${width} by ${height}${wide ? ' with a wider font' : ''}, in room ${room}`, () => withPhone({
      save: gameAt(room, { ballLevelsSeen: true, recentBoosts: 3, goals: longGoals, tokens: 1.23e205, bonus: 12.3, runs: 11, furthest: room + 700, workshopSeen: true, heavySeen: true, collectorSeen: true, splitterSeen: true }), width, height,
    }, async ({ page, tap, tapAgain }) => {
      if (wide) {
        await page.addStyleTag({ content: 'body { font-family: "Liberation Sans" } * { letter-spacing: .06em !important }' });
        assert.ok(await page.evaluate(() => {
          const pen = document.createElement('canvas').getContext('2d')!;
          const width = (font: string) => { pen.font = `16px ${font}`; return pen.measureText('Triple speed').width; };
          return width('"Liberation Sans", monospace') !== width('monospace');
        }), 'this computer needs the font Liberation Sans');
      }
      // Measured at their own size: a button that was just tapped is a little smaller for a moment.
      await page.addStyleTag({ content: 'button { scale: none !important }' });
      const outside = (within: string) => page.$eval(within, (root) => {
        const bad: string[] = [];
        for (const el of root.querySelectorAll<HTMLElement>('button, input, textarea, p, h2, b, span, td, th')) {
          const box = el.getBoundingClientRect();
          if (box.width === 0) continue;
          const name = el.id || el.className || el.textContent!;
          if (box.left < -0.5 || box.right > innerWidth + 0.5) bad.push(`${name} sticks out`);
          if (el.matches('button') && box.height < 40) bad.push(`${name} is too small to tap`);
          if (el.matches('#token-count, #room') && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) bad.push(`${name} is cut off`);
        }
        // Text in the shop stays inside its button, and the name does not run into the price or arrows.
        const textBox = (el: Element) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect();
        };
        const [rate, where, purse] = ['#rate', '#where', '#token-count'].map((id) => root.querySelector(id));
        if (rate && where && purse) {
          const left = Math.min(...[...where.children].filter((e) => !(e as HTMLElement).hidden).map((e) => e.getBoundingClientRect().left));
          if (Math.max(textBox(rate).right, textBox(purse).right) > left - 2) bad.push('the tokens touch the room');
        }
        for (const tab of root.querySelectorAll<HTMLElement>('.tabs button')) {
          if (tab.offsetWidth === 0) continue;
          if (textBox(tab).width > tab.getBoundingClientRect().width - 3) bad.push(`${tab.id} is cut off`);
        }
        for (const button of root.querySelectorAll<HTMLElement>('.buy:not([hidden])')) {
          const edge = button.getBoundingClientRect().right - 2;
          for (const part of button.querySelectorAll('b, .cost, .what')) {
            if (textBox(part).right > edge) bad.push(`${button.id}: ${part.textContent} leaves the button`);
          }
          const next = button.querySelector('.cost, svg')?.getBoundingClientRect();
          if (next?.width && textBox(button.querySelector('b')!).right > next.left - 1) bad.push(`${button.id}: the name touches what is next to it`);
        }
        if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways');
        return bad;
      });
      assert.deepEqual(await outside('#app'), []);
      const bottom = await page.$eval('#shop', (e) => e.getBoundingClientRect().bottom);
      assert.ok(bottom <= height, 'the shop is on the screen without scrolling');
      for (const [open, dialog, close] of [['#menu-open', '#menu', '#menu-close'], ['#balls-open', '#balls', '#balls-close']] as const) {
        await tap(open);
        assert.deepEqual(await outside(dialog), []);
        await tap(close);
      }
      await tap('#goals-open');
      assert.deepEqual(await outside('#goals'), []);
      const cut = (id: string) => page.$eval(id, (e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]);
      assert.equal(await page.locator('.goal:visible').count(), 4);
      assert.deepEqual(await cut('#goals'), [0, 0]);
      await tap('#goals-new');
      assert.deepEqual(await cut('#goals'), [0, 0]);
      await tap('#goals-close');
      await tap('#new-perk');
      assert.deepEqual([await outside('#perks'), await cut('#perks')], [[], [0, 0]]);
      await tapAgain('#perk-0');
      await tap('#new-steel');
      assert.deepEqual(await outside('#steel'), []);
      await tap('#steel-close');
      await tap('#new-breaker');
      assert.deepEqual(await outside('#breaker'), []);
      await tap('#breaker-buy');
      assert.deepEqual(await outside('#breaker'), []);
      await tap('#breaker-close');
      await tap('#new-stars');
      assert.deepEqual(await outside('#stars'), []);
      await tap('#treat-income');
      await tapAgain('#treat-income');
      assert.deepEqual(await outside('#stars'), []);
      assert.deepEqual(await cut('#stars'), [0, 0]);
      await tap('#stars-show-run');
      assert.deepEqual([await outside('#stars'), await cut('#stars')], [[], [0, 0]]);
      await tap('#stars-show-looks');
      assert.deepEqual([await outside('#stars'), await cut('#stars')], [[], [0, 0]]);
      await tap('#stars-close');
      assert.deepEqual(await outside('#app'), []);
      await tap('#balls-open');
      await tap('#show-talents');
      assert.deepEqual(await outside('#balls'), []);
      for (const id of ['powerHit', 'breakthrough', 'longBoost']) await tap(`#talent-${id}`);
      assert.equal(await page.locator('#talents-panel .tabs button:visible').count(), 4);
      for (const kind of ['normal', 'heavy', 'collector', 'splitter']) {
        await tap(`#branch-${kind}`);
        assert.match(await page.innerText(`#tree-${kind} h3`), /^Ultimate: choose one/);
        assert.deepEqual(await outside('#balls'), []);
      }
      await tap('#balls-close');
      assert.deepEqual(await outside('#app'), []);
      await tap('#menu-open');
      await tap('#run-open');
      assert.deepEqual(await outside('#run'), []);
      await tap('#run-close');
      await tap('#menu-open');
      await tap('#perks-open');
      assert.deepEqual([await outside('#perks'), await cut('#perks')], [[], [0, 0]]);
      await tap('#perks-close');
      await tap('#menu-open');
      await tap('#backup-open');
      assert.deepEqual(await outside('#backup'), []);
    }));
  }
});
