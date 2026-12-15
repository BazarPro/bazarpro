import { test, expect, type Page } from '@playwright/test';
import { SELLER, login } from '../helpers/features';

/**
 * Ways out of the app: signing out and "Zurück" on the login lead to the start page. On
 * bazarpro.de that is the marketing site on another domain (MARKETING_URL of the web
 * server), elsewhere `/` of the app.
 */
const MARKETING_URL = 'https://bazarpro.test';

/** The app as on app.bazarpro.de, with a stand-in for the marketing site. */
async function withMarketingSite(page: Page) {
  await page.addInitScript((marketingUrl) => {
    window.__BAZARPRO_CONFIG__ = { marketingUrl };
  }, MARKETING_URL);
  await page.route(`${MARKETING_URL}/**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Landing page</h1>' })
  );
}

async function signOut(page: Page) {
  await page.getByTestId('header-user-menu').click();
  await page.getByRole('menuitem', { name: 'Abmelden' }).click();
}

const back = (page: Page) => page.getByRole('button', { name: 'Zurück' }).first();

test.describe('with a marketing site', () => {
  test.beforeEach(async ({ page }) => withMarketingSite(page));

  for (const path of ['/', '/my-products', '/account']) {
    test(`signing out on ${path} leads to the marketing site`, async ({ page }) => {
      await login(page, SELLER);
      await page.goto(path);
      await signOut(page);
      await expect(page).toHaveURL(`${MARKETING_URL}/`);
      await expect(page.getByRole('heading', { name: 'Landing page' })).toBeVisible();
    });
  }

  test('"Zurück" on the login leads to the marketing site', async ({ page }) => {
    await page.goto('/login');
    await back(page).click();
    await expect(page).toHaveURL(`${MARKETING_URL}/`);
  });

  test('"Zurück" does not loop back into the login of a private page', async ({ page }) => {
    await page.goto('/my-products');
    await expect(page).toHaveURL(/\/login/);
    await back(page).click();
    await expect(page).toHaveURL(`${MARKETING_URL}/`);
  });

  test('"Zurück" returns to the bazaar search the visitor came from', async ({ page }) => {
    await page.goto('/bazaars');
    await page.getByTestId('header-button-login').click();
    await expect(page).toHaveURL(/\/login/);
    await back(page).click();
    await expect(page).toHaveURL(/\/bazaars$/);
  });
});

test.describe('without a marketing site', () => {
  test('signing out leads to the start page of the app', async ({ page }) => {
    await login(page, SELLER);
    await page.goto('/my-products');
    await signOut(page);
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('header-button-login')).toBeVisible();
  });

  test('"Zurück" on the login of a private page leads to the start page', async ({ page }) => {
    await page.goto('/my-products');
    await expect(page).toHaveURL(/\/login/);
    await back(page).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('"Zurück" after a start button does not lead into its redirect again', async ({ page }) => {
    // `/start/*` only redirects, to the registration or, while that is closed, the login
    await page.goto('/start/seller');
    await expect(page).toHaveURL(/\/(register\?role=participant|login\?redirect=%2Fmy-products)$/);
    await back(page).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  });
});
