import { test, expect } from '@playwright/test';
import { BUYER, ORGANIZER, SELLER, login } from '../helpers/features';

/**
 * Marketing and legal pages are full width without the fixed sidebar, but logged-in
 * users can still open the menu from the header. `/` is the overview for them (#158).
 */
const MARKETING_PAGES = [
  '/features',
  '/pricing',
  '/about',
  '/contact',
  '/privacy',
  '/terms',
  '/imprint',
];

test('logged-in user can open the menu on marketing and legal pages', async ({ page }) => {
  // Visits seven pages; slow under full parallel load
  test.setTimeout(90_000);
  await login(page, BUYER);

  for (const path of MARKETING_PAGES) {
    await page.goto(path);
    await page.locator('[data-onboarding-id="header-mobile-menu"]').click();
    const menu = page.getByRole('dialog');
    await expect(menu, `menu on ${path}`).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Meine Artikel' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  }
});

test('logged-in user gets the overview instead of the landing page', async ({ page }) => {
  await login(page, BUYER);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /^Hallo/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'So geht es weiter' })).toBeVisible();
  // The app layout, not the full-width landing page
  await expect(page.getByRole('button', { name: 'Übersicht' }).first()).toBeVisible();
});

test('sellers find bazaars on a search of its own, their bazaars on the overview', async ({
  page,
}) => {
  await login(page, SELLER);
  await page.goto('/');
  await expect(page.getByRole('region', { name: /Meine Basare/ })).toBeVisible();
  await page.getByRole('button', { name: 'Basare finden' }).click();
  await page.waitForURL('**/browse-events');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Basare in deiner Nähe' })
  ).toBeVisible();
  await expect(page.getByRole('region', { name: /Meine Basare/ })).toHaveCount(0);
});

test('the bazaar menu follows the roadmap (#332)', async ({ page }) => {
  await login(page, ORGANIZER);
  await page.goto('/my-events');
  await page.getByTestId('current-event').getByRole('link').first().click();
  await page.waitForURL(/\/events\/view\/[^/]+$/);
  const menu = page.locator('nav').filter({ has: page.getByRole('button', { name: 'Werbung' }) });
  await expect(menu.getByRole('button')).toHaveText([
    // The bazaar switcher above its pages
    /\S/,
    /Übersicht/,
    /Werbung/,
    /Verkäufer/,
    /Artikel/,
    /Kasse/,
    /Abrechnung/,
    /Einstellungen/,
  ]);
  // The page open is named as such, not only by its colour
  await expect(menu.getByRole('button', { name: 'Übersicht' })).toHaveAttribute(
    'aria-current',
    'page'
  );
});

test('"Meine Artikel" on a bazaar page filters the items without editing them', async ({
  page,
}) => {
  await login(page, SELLER);
  await page.goto('/');
  // The bazaar page of the first own bazaar, from its card on the overview
  const mine = page.getByRole('region', { name: /Meine Basare/ });
  await mine.locator('article').first().getByRole('heading').getByRole('link').click();
  await page.waitForURL(/\/public-events\/[^/]+/);
  // The button on the page, not the menu entry of the same name
  await page.getByRole('main').getByRole('button', { name: 'Meine Artikel' }).click();
  await page.waitForURL('**/my-products');
  await expect(page.getByRole('button', { name: 'Artikel bei Basar bearbeiten' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bearbeitung abbrechen' })).toHaveCount(0);
});
