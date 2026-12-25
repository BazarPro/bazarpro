import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';

/**
 * Checks how much script the first visit of a public page downloads (#295):
 * `node scripts/bundle-budget.ts [dist]` after `vite build`. Counts what the page loads
 * before it shows: the entry, the page's chunk, the German texts and all they import
 * statically. Fails when a page is over its budget, so the main script does not grow again
 * unnoticed. Then see what came in, e.g. with `npx vite-bundle-visualizer`, and load it later
 * (src/lib/lazyPage.ts).
 */
// Aim: 200 KB. React, the router, i18next and the dialogs alone are about 150
const BUDGETS_KB: Record<string, number> = {
  PublicEventPage: 240,
  PublicProduct: 225,
  LoginPage: 212,
};

const dist = process.argv[2] ?? 'dist';
const assets = join(dist, 'assets');
const scripts = readdirSync(assets).filter((name) => name.endsWith('.js'));

function chunk(name: string): string {
  const found = scripts.filter((file) => file.replace(/-[\w-]{8}\.js$/, '') === name);
  if (found.length !== 1) throw new Error(`${found.length} chunks named ${name} in ${assets}`);
  return found[0];
}

const sources = new Map<string, string>();
const source = (file: string) => {
  if (!sources.has(file)) sources.set(file, readFileSync(join(assets, file), 'utf8'));
  return sources.get(file)!;
};

/** The file and everything it imports statically. */
function withImports(files: string[], seen = new Set<string>()): Set<string> {
  for (const file of files) {
    if (seen.has(file)) continue;
    seen.add(file);
    const imports = source(file).matchAll(/(?:\bfrom|\bimport)\s*["'`]\.\/([^"'`]+\.js)["'`]/g);
    withImports(
      [...imports].map((match) => match[1]),
      seen
    );
  }
  return seen;
}

const entry = readFileSync(join(dist, 'index.html'), 'utf8').match(
  /<script[^>]+src="\/assets\/([^"]+\.js)"/
)?.[1];
if (!entry) throw new Error(`No entry script in ${dist}/index.html`);

let failed = false;
for (const [page, budget] of Object.entries(BUDGETS_KB)) {
  const files = withImports([entry, chunk(page), chunk('texts-de')]);
  const sizes = [...files]
    .map((file) => ({ file, kb: brotliCompressSync(source(file)).length / 1000 }))
    .sort((a, b) => b.kb - a.kb);
  const total = sizes.reduce((sum, { kb }) => sum + kb, 0);
  const over = total > budget;
  failed ||= over;
  console.log(
    `${over ? '✗' : '✓'} ${page}: ${total.toFixed(1)} of ${budget} KB (Brotli, ${files.size} files)`
  );
  for (const { file, kb } of sizes.slice(0, over ? 15 : 5)) {
    console.log(`    ${kb.toFixed(1).padStart(6)}  ${file}`);
  }
}
if (failed) process.exitCode = 1;
