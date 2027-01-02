import { execFileSync } from 'node:child_process';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { isOverview } from '../utils';
import { VISUAL_BROWSER_NOW } from './clock';

/** The demo accounts (backend/src/demo), all with the password 123456. */
export const USERS = {
  admin: 'admin@bazarpro.de',
  /** Organizer of the running kids' bazaar "Kinderbasar Kita Sonnenschein" */
  organizer: 'sabine.krause@example.org',
  /** Organizer of the upcoming ski bazaar */
  skiOrganizer: 'thomas.berger@example.org',
  /** Organizer of the flea markets that ended */
  pastOrganizer: 'miriam.okafor@example.org',
  /** Organizer of the bazaars waiting for approval and rejected */
  newOrganizer: 'jonas.weber@example.org',
  /** Organizer of the showcase with a least commission (min-commission.sql) */
  showcaseOrganizer: 'user1@bazarpro.de',
  /** Dealer who sold a bell for 2 € there */
  dealer: 'haendler@bazarpro.de',
  /** Organizer of the bike market, a direct sale */
  bikeOrganizer: 'jonas.weber@example.org',
  /** Helper at the cash desk of the kids' bazaar */
  helper: 'lena.hoffmann@example.org',
  /** Seller at the running kids' bazaar, with items in every state */
  seller: 'anna.schmidt@example.org',
  buyer: 'uwe.maier@example.org',
  /** Registered, the email address not confirmed yet */
  unverified: 'nora.neu@example.org',
  /** An account without a bazaar or an item */
  fresh: 'user5@bazarpro.de',
} as const;

export const KIDS_BAZAAR = 'Kinderbasar Kita Sonnenschein';
export const SKI_BAZAAR = 'Skibasar Skiclub Blautal';
export const BIKE_MARKET = 'Fahrradflohmarkt Ulm';
/** 10 % commission, at least 0.50 € per sold item (min-commission.sql) */
export const SHOWCASE = 'Fahrradbörse Bürgerhalle (alle Funktionen)';
/** Over since the day before, with transfers and four open payouts (payouts.sql) */
export const TRANSFER_BAZAAR = 'Frühjahrsbasar Turnhalle';
export const YARD_SALE = 'Hofflohmarkt Südstadt';
export const BOOK_SALE = 'Bücherflohmarkt Stadtbibliothek';
export const FULL_BAZAAR = 'Kleiderbasar Gemeindehaus';
export const PENDING_BAZAAR = 'Fahrradmarkt am Rathaus';
export const REJECTED_BAZAAR = 'Tauschbörse Turnhalle';

type Role = 'organizer' | 'participant' | 'administrator';

/** src/components/ui/theme-provider.tsx and src/i18n: what the user chose */
const THEME_STORAGE_KEY = 'bazarpro-theme';
const LANGUAGE_STORAGE_KEY = 'bazarpro.language';

export const test = base.extend<{ isPhone: boolean }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright needs the object pattern
  isPhone: async ({}, provide, testInfo) => {
    await provide(testInfo.project.name.startsWith('phone'));
  },
  page: async ({ page }, provide, testInfo) => {
    const theme = testInfo.project.name.endsWith('dark') ? 'dark' : 'light';
    // The clock of the backend (playwright.visual.config.ts); timers keep running
    await page.clock.setFixedTime(VISUAL_BROWSER_NOW);
    await page.addInitScript(
      ([themeKey, theme, languageKey]) => {
        try {
          if (!window.localStorage.getItem(themeKey)) window.localStorage.setItem(themeKey, theme);
          if (!window.localStorage.getItem(languageKey))
            window.localStorage.setItem(languageKey, 'de');
        } catch {
          // Opaque origins (about:blank) have no storage
        }
      },
      [THEME_STORAGE_KEY, theme, LANGUAGE_STORAGE_KEY]
    );
    await provide(page);
  },
});

export { expect };

/** Logs in through the login page; `role` is the view of the app the account starts in. */
export async function login(page: Page, email: string, role: Role = 'participant') {
  await page.addInitScript((value) => {
    try {
      if (!window.localStorage.getItem('userRole')) window.localStorage.setItem('userRole', value);
    } catch {
      // Opaque origins (about:blank) have no storage
    }
  }, role);
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill('123456');
  await page.getByTestId('button-login-submit').click();
  await page.waitForURL(isOverview);
  await expect(page.getByTestId('header-user-menu')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(async () => {
    await page.evaluate((value) => localStorage.setItem('userRole', value), role);
  }).toPass();
}

/**
 * Opens a tab and waits until it is chosen and its panel shows: on a slow phone the click
 * lands before the panel of the tab before it is gone.
 */
export async function selectTab(page: Page, name: string | RegExp, { exact = false } = {}) {
  const tab = page.getByRole('tab', { name, exact }).filter({ visible: true }).first();
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  // Tabs that only filter a list have no panel of their own
  const panel = await tab.getAttribute('aria-controls');
  const content = page.locator(`[id="${panel}"]`);
  if (panel && (await content.count())) await expect(content).toBeVisible();
  await page.waitForLoadState('networkidle');
}

/** Lets data, fonts and pictures load, including the lazy ones further down. */
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;
    const scroller = document.scrollingElement ?? document.documentElement;
    for (let y = 0; y < scroller.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((done) => setTimeout(done, 30));
    }
    window.scrollTo(0, 0);
    // Lazy pictures in hidden parts of the page would never load
    for (const img of document.images) img.loading = 'eager';
    await Promise.all(
      [...document.images]
        .filter((img) => !img.complete)
        .map(
          (img) =>
            new Promise((done) => {
              img.addEventListener('load', done, { once: true });
              img.addEventListener('error', done, { once: true });
            })
        )
    );
  });
  await page.waitForLoadState('networkidle');
  // Placeholders and spinners of data still loading
  await expect(page.locator('[data-slot="skeleton"]:visible, .animate-spin:visible')).toHaveCount(
    0,
    {
      timeout: 20_000,
    }
  );
}

type SnapOptions = {
  /** The visible screen only, e.g. with a menu or dialog open; default: the whole page */
  viewport?: boolean;
  /** With `viewport`: this part near the top of the screen instead of the top of the page */
  from?: Locator;
  /** Parts that differ on every run, painted over */
  mask?: Locator[];
};

/**
 * Compares the page with its screenshot `name`. QR codes and anything with
 * `data-visual-mask` are painted over: some change with the time (the digital ID).
 */
export async function snap(page: Page, name: string, options: SnapOptions = {}) {
  await settle(page);
  await options.from?.evaluate((part) =>
    window.scrollBy({ top: part.getBoundingClientRect().top - 90, behavior: 'instant' })
  );
  // Toasts of the steps before come and go on their own timer
  await page
    .locator('[data-sonner-toast]')
    .first()
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => {});
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: !options.viewport,
    mask: [...qrCodes(page), ...(options.mask ?? [])],
    timeout: 15_000,
  });
}

function qrCodes(page: Page) {
  return [
    page.locator('[data-visual-mask]'),
    // src/components/ui/QrCode.tsx; the digital ID changes its code every 30 seconds
    page.locator('svg[aria-label="QR-Code"]'),
    page.locator('img[alt*="QR" i]'),
    page.locator('canvas'),
  ];
}

/**
 * Clicks what opens a dialog, menu or panel, compares the screen with it open, closes it.
 * `optional`: skipped where the layout has no such button.
 */
export async function openAndSnap(
  page: Page,
  opener: Locator,
  name: string,
  { optional = false }: { optional?: boolean } = {}
) {
  // The phone and the laptop layout may both be in the page, one of them hidden
  const target = opener.filter({ visible: true }).first();
  // Only in one of the layouts, e.g. a button the phone shows as an icon in a menu
  if (optional && !(await target.isVisible())) return;
  await target.click();
  const layer = page.locator(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [data-radix-popper-content-wrapper]'
  );
  await layer
    .first()
    .waitFor({ state: 'visible', timeout: 15_000 })
    .catch(() => {});
  await snap(page, name, { viewport: true });
  await page.keyboard.press('Escape');
  await expect(page.locator('[role="dialog"], [role="alertdialog"], [role="menu"]')).toHaveCount(0);
}

/** The message to all sellers, on the page of the sellers; phones have it under "Mehr". */
export async function openSellerMessage(page: Page, isPhone: boolean) {
  if (isPhone) {
    await page.getByRole('button', { name: 'Mehr', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Nachricht an Verkäufer' }).click();
  } else {
    await page.getByRole('button', { name: 'Nachricht an Verkäufer' }).click();
  }
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Asks the database of the tests; psql fills in the variables (`:'name'`). */
function query(sql: string, variables: Record<string, string>) {
  const args = Object.entries(variables).flatMap(([key, value]) => ['-v', `${key}=${value}`]);
  // From stdin: psql fills in variables there, not in -c
  return execFileSync('psql', [process.env.DATABASE_URL!, '-At', ...args], {
    encoding: 'utf8',
    input: sql,
  }).trim();
}

/** The id of a bazaar by its title. */
export function eventId(title: string) {
  return query("SELECT id FROM events WHERE title = :'title' LIMIT 1;", { title });
}

/** The id of an item by its title, listed at the bazaar `event`. */
export function productId(title: string, event: string) {
  return query(
    `SELECT p.id FROM products p
       JOIN event_products ep ON ep.product_id = p.id
       JOIN events e ON e.id = ep.event_id
     WHERE p.title = :'title' AND e.title = :'event' LIMIT 1;`,
    { title, event }
  );
}

/** The address of a demo bazaar of the logged-in organizer (`/events/view/<id>`). */
export async function bazaarPath(page: Page, title: string) {
  await page.goto('/my-events');
  // Bazaars that are over are folded away
  const past = page.getByRole('button', { name: /^Vergangene Basare/ });
  await page.waitForLoadState('networkidle');
  if (await past.isVisible()) await past.click();
  const link = page.getByRole('link', { name: title });
  const row = page.getByRole('listitem').filter({ hasText: title });
  await expect(link.or(row).first()).toBeVisible();
  if (await link.count()) await link.first().click();
  else await row.getByRole('button', { name: 'Verwalten' }).first().click();
  await page.waitForURL(/\/events\/view\/[^/]+$/);
  return new URL(page.url()).pathname;
}

/** The public page of a bazaar (`/public-events/<id>`), found in the bazaar search. */
export async function publicBazaarPath(page: Page, title: string) {
  await page.goto(`/bazaars?q=${encodeURIComponent(title)}`);
  const link = page.getByRole('link', { name: title }).first();
  await expect(link).toBeVisible();
  return (await link.getAttribute('href'))!.split('?')[0];
}

/**
 * Changes the backend's answer to `query` in this browser only: the other tests share the
 * database.
 */
export async function answerWith(page: Page, query: string, changes: Record<string, unknown>) {
  await page.route(`**/api/query/${query}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, value: { ...body.value, ...changes } } });
  });
}
