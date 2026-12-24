/** Bundles the game into one self-contained file: docs/index.html */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const root = new URL('..', import.meta.url);
// `node scripts/build.mjs --preview FILE` writes the page that compares looks instead.
const preview = process.argv[2] === '--preview';
const target = preview ? process.argv[3] : new URL('docs/index.html', root);
const { outputFiles } = await build({
  entryPoints: [new URL('src/ui/main.ts', root).pathname],
  bundle: true,
  write: false,
  format: 'iife',
  target: ['es2020', 'safari15'],
  charset: 'utf8',
  define: { PREVIEW: String(preview) },
});
const script = outputFiles[0].text.replaceAll('</script', '<\\/script');
const page = await readFile(new URL('src/index.html', root), 'utf8');
const html = page.replace('/*SCRIPT*/', () => script);
await mkdir(new URL('docs/', root), { recursive: true });
await writeFile(target, html);
if (!preview) await writeFile(new URL('docs/.nojekyll', root), '');
console.log(`${preview ? target : 'docs/index.html'} ${(html.length / 1024).toFixed(1)} KB`);
