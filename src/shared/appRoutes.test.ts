import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { START_PATHS } from '../lib/startTargets';
import { APP_ROUTES, isAppRoute } from './appRoutes';

describe('APP_ROUTES', () => {
  it('lists exactly the routes of App.tsx', () => {
    const app = readFileSync(path.join(import.meta.dirname, '..', 'App.tsx'), 'utf8');
    const routes = [...app.matchAll(/\spath="([^"]+)"/g)].map((match) => match[1]);
    expect(routes.filter((route) => route !== '*').sort()).toEqual([...APP_ROUTES].sort());
  });

  it('has the start routes the marketing pages link to', () => {
    for (const path of Object.values(START_PATHS)) expect(APP_ROUTES).toContain(path);
  });
});

describe('isAppRoute', () => {
  it('matches static and parameterized routes like React Router', () => {
    expect(isAppRoute('/')).toBe(true);
    expect(isAppRoute('/contact')).toBe(true);
    expect(isAppRoute('/Contact/')).toBe(true);
    expect(isAppRoute('/public-events/abc/products')).toBe(true);
    expect(isAppRoute('/events/view/abc/checkout')).toBe(true);
  });

  it('rejects unknown paths and missing parameters', () => {
    expect(isAppRoute('/does-not-exist')).toBe(false);
    expect(isAppRoute('/contact/extra')).toBe(false);
    // A page of the marketing site (apps/site)
    expect(isAppRoute('/features')).toBe(false);
    expect(isAppRoute('/en/features')).toBe(false);
    expect(isAppRoute('/public-events/')).toBe(false);
    expect(isAppRoute('/p/')).toBe(false);
    expect(isAppRoute('//')).toBe(false);
  });
});
