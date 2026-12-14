import { afterEach, expect, it, vi } from 'vitest';
import { isOfflineAvailable } from './offlineMode';

afterEach(() => vi.unstubAllGlobals());

it('enables local bazaar storage in an installed web app, not an ordinary tab', () => {
  vi.stubGlobal('navigator', { serviceWorker: {} });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(display-mode: standalone)',
  }));
  expect(isOfflineAvailable()).toBe(true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  expect(isOfflineAvailable()).toBe(false);
  vi.stubGlobal('navigator', { serviceWorker: {}, standalone: true });
  expect(isOfflineAvailable()).toBe(true);
});
