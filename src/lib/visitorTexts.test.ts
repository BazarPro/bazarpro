// @vitest-environment node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEAM_TEXTS } from '../i18n/teamTexts';

/**
 * Pages for visitors show without the texts of the team's pages (loadTeamTexts in
 * src/i18n), so nothing they import statically may use those: the key would show instead.
 * Load such a part with `lazyPart` or `lazyDialog`, or move its text to another file.
 */
const TEAM = TEAM_TEXTS.join('|');
const TEAM_NAMESPACE = new RegExp(
  `(?:useTranslation|getFixedT)\\([^)]*'(?:${TEAM})'|\\bns:\\s*\\[?\\s*'(?:${TEAM})'|\\bns="(?:${TEAM})"|['"\`](?:${TEAM}):[a-z]`
);
/** Read by the tour only, which is loaded with the texts */
const EXCEPTIONS = ['constants/onboardingSteps.ts'];

const src = resolve(import.meta.dirname, '..');

function resolveImport(from: string, path: string): string | undefined {
  const base = resolve(dirname(from), path);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
    (file) => /\.tsx?$/.test(file) && existsSync(file) && statSync(file).isFile()
  );
}

function staticImports(file: string, seen: Set<string>) {
  if (seen.has(file)) return;
  seen.add(file);
  const code = readFileSync(file, 'utf8');
  const imports = [
    ...code.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'(\.[^']+)'/gm),
    // Loaded later, but without the texts too
    ...code.matchAll(/visitorPart\(\s*\(\) => import\('([^']+)'\)/g),
  ];
  for (const [, path] of imports) {
    const target = resolveImport(file, path);
    if (target) staticImports(target, seen);
  }
}

describe('pages for visitors', () => {
  it('use no texts that only load with the pages of the team', () => {
    const app = resolve(src, 'App.tsx');
    const pages = [
      ...readFileSync(app, 'utf8').matchAll(/visitorPage\(\s*\(\) => import\('([^']+)'\)/g),
    ].map(([, path]) => resolveImport(app, path)!);
    expect(pages.length).toBeGreaterThan(10);

    const files = new Set<string>();
    for (const file of [resolve(src, 'main.tsx'), ...pages]) staticImports(file, files);
    expect(files.size).toBeGreaterThan(100);
    const offenders = [...files]
      .filter((file) => TEAM_NAMESPACE.test(readFileSync(file, 'utf8')))
      .map((file) => relative(src, file))
      .filter((file) => !EXCEPTIONS.includes(file));
    expect(offenders).toEqual([]);
  });
});
