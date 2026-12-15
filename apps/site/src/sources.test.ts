import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Tailwind writes only the classes of the files `@source` in styles/site.css names. A
 * component of the app the site renders but that list misses would lose its styles in the
 * build, without an error. So: every file of the app with classes (`className="…"`,
 * `cn('…')`, `cva('…')`) the site reaches through its imports lies in one of those sources.
 */
const site = fileURLToPath(new URL('.', import.meta.url));
const app = resolve(site, '../../../src');
const styles = join(site, 'styles');

const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(?\s*['"]([^'"]+)['"]/g;
const EXTENSIONS = ['', '.tsx', '.ts', '/index.tsx', '/index.ts'];

function resolveImport(specifier: string, from: string): string | undefined {
  let base: string;
  if (specifier.startsWith('@app/')) base = join(app, specifier.slice('@app/'.length));
  else if (specifier.startsWith('.')) base = resolve(dirname(from), specifier);
  else return undefined; // a package
  return EXTENSIONS.map((extension) => base + extension).find(
    (path) => existsSync(path) && statSync(path).isFile()
  );
}

function filesIn(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesIn(join(directory, entry.name))
      : /\.(tsx?|astro)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
        ? [join(directory, entry.name)]
        : []
  );
}

/** The app's modules the site's own files reach, following their imports */
function reachedModules(): Set<string> {
  const seen = new Set<string>();
  const queue = filesIn(site);
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file) || !/\.(tsx?|astro)$/.test(file)) continue;
    seen.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      const target = resolveImport(match[1] ?? match[2], file);
      if (target) queue.push(target);
    }
  }
  return new Set([...seen].filter((file) => file.startsWith(app + '/')));
}

/** `@source` paths of site.css as patterns, with `{a,b}` for several files */
function sources(): RegExp[] {
  const css = readFileSync(join(styles, 'site.css'), 'utf8');
  return [...css.matchAll(/^@source '([^']+)';/gm)].map((match) => {
    const path = resolve(styles, match[1]);
    const pattern = path
      .replace(/[.+^$()|[\]\\]/g, '\\$&')
      .replace(/\{([^}]+)\}/g, (_, names: string) => `(${names.split(',').join('|')})`);
    // A folder covers everything in it
    return new RegExp(`^${pattern}${/\.[a-z]+$/.test(path) ? '' : '/'}`);
  });
}

describe('styles of the site', () => {
  const modules = reachedModules();

  it('finds the components of the app the site renders', () => {
    for (const component of [
      'components/events/LandingEventsSection.tsx',
      'pages/public/contact/ContactContent.tsx',
      'components/events/BazaarCard.tsx',
      'components/ui/button-variants.ts',
    ]) {
      expect(modules, component).toContain(join(app, component));
    }
  });

  it('names every one of them as a source for Tailwind', () => {
    const patterns = sources();
    const missing = [...modules].filter(
      (file) =>
        /className=\{?\s*["'`]|\b(cn|cva)\(\s*['"`]/.test(readFileSync(file, 'utf8')) &&
        !patterns.some((pattern) => pattern.test(file))
    );
    expect(missing.map((file) => file.slice(app.length + 1))).toEqual([]);
  });
});
