/**
 * Does something in the open game of one play-test agent, and takes a screenshot (now.png in its folder).
 * node scripts/play-test/do.mjs <folder> <player 1-4> "<async JavaScript using page, tap, text, wait, shot>"
 */
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const [folder, player, code] = process.argv.slice(2);
if (!folder || !/^[1-4]$/.test(player ?? '') || !code) throw new Error('Needs a folder, a player from 1 to 4, and what to do');
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${8700 + Number(player)}`);
const page = browser.contexts()[0].pages()[0];
page.setDefaultTimeout(4000);
const tools = {
  page,
  tap: (selector) => page.click(selector),
  text: (selector) => page.innerText(selector),
  wait: (seconds) => page.waitForTimeout(seconds * 1000),
  shot: (name = 'now') => page.screenshot({ path: join(resolve(folder), `p${player}`, `${name}.png`) }),
};
let failed = false;
try {
  const AsyncFunction = (async () => {}).constructor;
  const result = await new AsyncFunction(...Object.keys(tools), code)(...Object.values(tools));
  if (result !== undefined) console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 1));
} catch (e) {
  failed = true;
  console.log('FAILED', e.message.slice(0, 600));
}
await tools.shot().catch(() => {});
process.exit(failed ? 1 : 0); // leaves the browser open
