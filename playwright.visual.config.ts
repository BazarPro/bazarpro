import { defineConfig, devices } from '@playwright/test';
import { VISUAL_NOW } from './src/tests/visual/clock';

/**
 * Visual regression tests: every page of the app and the marketing site in its states, compared pixel by pixel
 * with the screenshots in src/tests/visual/__screenshots__, on a laptop and a phone, in the
 * light and the dark theme. The diffs are in the HTML report (playwright-report).
 *
 *   npm run test:visual          compare
 *   npm run test:visual:update   new screenshots after a wanted change of the design
 *   npm run test:visual:reseed   new demo data (src/tests/visual/fixture), new screenshots
 *
 * The pictures only match when everything on them is the same on every run, so the tests
 * bring their own world: a throwaway Postgres (scripts/visual/postgres.sh) with its clock
 * frozen at VISUAL_NOW, the backend on a clock that starts there (libfaketime,
 * scripts/visual/faketime.sh), the browser on the same moment (page.clock), and the demo
 * data from a dump (scripts/visual/serve.sh) instead of a new seed with new random ids.
 * Needs the Postgres server binaries and libfaketime (apt install postgresql faketime).
 *
 * Fonts render slightly differently on other systems. The screenshots in the repository
 * come from CI (ubuntu-24.04, the label visual:update on a pull request); on another machine
 * take a failure as a hint and look at the diff.
 */

const backendPort = process.env.VISUAL_BACKEND_PORT ?? '3300';
const frontendPort = process.env.VISUAL_FRONTEND_PORT ?? '5175';
const sitePort = process.env.VISUAL_SITE_PORT ?? '4322';
const postgresPort = process.env.VISUAL_PG_PORT ?? '55499';
const database = 'bazarpro_visual_test';

// Seconds from now to VISUAL_NOW, once for the whole run: the workers load this file again
// and inherit the variable, so every process shares one clock
if (!process.env.FAKETIME) {
  const offset = Math.round((VISUAL_NOW - Date.now()) / 1000);
  process.env.FAKETIME = `${offset >= 0 ? '+' : ''}${offset}`;
}
// Where the clock of Postgres stands still (scripts/visual/postgres.sh)
process.env.VISUAL_NOW = new Date(VISUAL_NOW).toISOString();
process.env.VISUAL_PG_PORT = postgresPort;
process.env.VISUAL_PG_DATABASE = database;
process.env.DATABASE_URL = `postgres://bazarpro@127.0.0.1:${postgresPort}/${database}`;
process.env.ALLOW_REMOVE_ALL_DATA = 'true';
process.env.SITE_URL = `http://127.0.0.1:${frontendPort}`;
// Outside test-results: Playwright empties that folder while the servers already run
process.env.STORAGE_DIR = 'playwright/.visual/files';
process.env.VISUAL_PG_DIR = 'playwright/.visual/postgres';
process.env.LISTEN_ADDR = `127.0.0.1:${backendPort}`;
process.env.BACKEND_URL = `http://127.0.0.1:${backendPort}`;
// The marketing site (site.visual.ts) asks this backend from the browser
process.env.VISUAL_SITE_URL = `http://127.0.0.1:${sitePort}`;
process.env.APP_ORIGINS = process.env.VISUAL_SITE_URL;
// Another build of the backend, e.g. in CI (scripts/visual/backend.sh)
if (process.env.BACKEND_CLI) process.env.VISUAL_BACKEND_BIN ??= process.env.BACKEND_CLI;

const laptop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };
// Small enough for the phone layout, the size of most phones today
const phone = {
  ...devices['Desktop Chrome'],
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
};

export default defineConfig({
  testDir: './src/tests/visual',
  testMatch: '*.visual.ts',
  // One file of screenshots per area, so a new one lands next to its kind
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['html', { open: 'never' }], ['github'], ['list']]
    : [['html', { open: 'never' }], ['list']],
  timeout: 120_000,
  expect: {
    // The dev server compiles a page the first time it is opened
    timeout: 15_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      // Anti-aliasing of text differs in single pixels between runs of the GPU-less browser
      threshold: 0.2,
      maxDiffPixelRatio: 0.001,
    },
  },
  use: {
    baseURL: `http://127.0.0.1:${frontendPort}/`,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  projects: [
    { name: 'laptop-light', use: { ...laptop, colorScheme: 'light' } },
    { name: 'laptop-dark', use: { ...laptop, colorScheme: 'dark' } },
    { name: 'phone-light', use: { ...phone, colorScheme: 'light' } },
    { name: 'phone-dark', use: { ...phone, colorScheme: 'dark' } },
  ],
  webServer: [
    {
      name: 'Postgres',
      command: 'scripts/visual/postgres.sh',
      port: Number(postgresPort),
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      name: 'Backend',
      command: 'cargo build --manifest-path backend/Cargo.toml && scripts/visual/serve.sh',
      url: `http://127.0.0.1:${backendPort}/healthz`,
      timeout: 300_000,
      reuseExistingServer: false,
    },
    {
      name: 'Frontend',
      // Its own port, so it may run next to the dev server of the project
      command: `npm run dev -- --host 127.0.0.1 --port ${frontendPort} --strictPort --bypass-lock`,
      url: `http://127.0.0.1:${frontendPort}`,
      reuseExistingServer: false,
    },
    {
      name: 'Marketing site',
      command: `npm run build -w apps/site && npm run preview -w apps/site -- --ignore-lock --port ${sitePort}`,
      url: process.env.VISUAL_SITE_URL,
      env: {
        SITE_URL: 'https://bazarpro.de',
        PUBLIC_APP_URL: process.env.SITE_URL,
        PUBLIC_API_URL: process.env.BACKEND_URL,
      },
      timeout: 180_000,
      reuseExistingServer: false,
    },
  ],
});
