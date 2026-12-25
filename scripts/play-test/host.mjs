/**
 * Keeps one phone-sized browser open per play-test agent, each with its own saved game.
 * node scripts/play-test/host.mjs <folder outside the repository>
 * It runs until it is stopped, and plays a copy of docs/index.html, so a build does not disturb a test.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const PORT = 8700;
if (!process.argv[2]) throw new Error('Name a folder outside the repository, for the screenshots and saved games');
const folder = resolve(process.argv[2]);
const game = readFileSync(new URL('../../docs/index.html', import.meta.url));
createServer((request, response) => {
  if (request.url?.includes('favicon')) return void response.writeHead(204).end();
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(game);
}).listen(PORT, '127.0.0.1');

for (let player = 1; player <= 4; player++) {
  const own = join(folder, `p${player}`);
  mkdirSync(own, { recursive: true });
  const phone = await chromium.launchPersistentContext(join(own, 'profile'), {
    viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, args: [`--remote-debugging-port=${PORT + player}`],
  });
  // Stopping this script closes the browsers first.
  phone.on('close', () => process.exit());
  const page = phone.pages()[0] ?? await phone.newPage();
  const note = (text) => appendFileSync(join(own, 'errors.txt'), `${new Date().toISOString()} ${text}\n`);
  page.on('pageerror', (e) => note(e.stack));
  page.on('console', (m) => { if (m.type() === 'error') note(m.text()); });
  // The beginner plays the normal game, the others have test mode.
  await page.goto(`http://127.0.0.1:${PORT}/${player === 1 ? '' : '#test'}`);
}
console.log(`ready: ${folder}`);
