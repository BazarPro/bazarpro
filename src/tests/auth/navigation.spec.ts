import { test, expect } from '@playwright/test';
import { BUYER, ORGANIZER, SELLER, login } from '../helpers/features';

/**
 * Contact and legal pages are full width without the fixed sidebar, but logged-in
 * users can still open the menu from the header. `/` is the overview for them (#158).
 */
const PUBLIC_PAGES = ['/contact', '/privacy', '/terms', '/imprint'];

test('logged-in user can open the menu on contact and legal pages', async ({ page }) => {
  await login(page, BUYER);

  for (const path of PUBLIC_PAGES) {
    await page.goto(path);
    await page.locator('[data-onboarding-id="header-mobile-menu"]').click();
    const menu = page.getByRole('dialog');
    await expect(menu, `menu on ${path}`).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Meine Artikel' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  }
});

test('logged-in user gets the overview instead of the start page', async ({ page }) => {
  await login(page, BUYER);
  await page.goto('/');
  await expect(page.getByTestId('next-step').getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'So geht es weiter' })).toBeVisible();
  // The app layout, not the full-width start page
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
    page.getByRole('heading', { level: 1, name: 'Welcher Basar ist in deiner Nähe?' })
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
    /Helfer/,
    /^Artikel/,
    /Artikel annehmen/,
    /Reservierungen/,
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

test('"Meine Artikel" in the mailbox of a bazaar filters the items without editing them', async ({
  page,
}) => {
  await login(page, SELLER);
  await page.goto('/');
  // The mailbox of the first own bazaar, from its card on the overview
  const mine = page.getByRole('region', { name: /Meine Basare/ });
  await mine.locator('article').first().getByRole('heading').getByRole('link').click();
  await page.waitForURL(/\/my-bazaars\/[^/]+/);
  await expect(page.getByRole('tab', { name: /^Nachrichten/ })).toBeVisible();
  // The link on the page, not the menu entry of the same name
  await page
    .getByRole('main')
    .getByRole('link', { name: /^Meine Artikel/ })
    .click();
  await page.waitForURL('**/my-products');
  await expect(page.getByRole('button', { name: 'Artikel bei Basar bearbeiten' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bearbeitung abbrechen' })).toHaveCount(0);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
]) {
  test(`the tour marks the switch between selling and organizing at ${viewport.width} px (#494)`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await login(page, SELLER);
    // On a phone the greeting lies over the menu, and stays as long as the mouse rests on it
    await expect(page.getByText('Erfolgreich angemeldet.')).toBeHidden({ timeout: 30_000 });
    await page.getByTestId('header-user-menu').click();
    await page.getByRole('menuitem', { name: 'App-Rundgang starten' }).click();
    await page.getByRole('button', { name: /Als Verkäufer teilnehmen/ }).click();
    // The open menu hides the rest of the page from the accessibility tree
    await page.locator('button', { hasText: /^Weiter$/ }).click();
    await expect(page.getByText('Schritt 2 von 9')).toBeVisible();
    // Only once the menu stands still: a mark measured while it slides in sits beside the switch
    await expect(async () => {
      const mark = await page.getByTestId('onboarding-highlight').boundingBox();
      const target = await page
        .getByRole('dialog')
        .locator('[data-onboarding-id="sidebar-role-switch"]')
        .boundingBox();
      expect(mark!.x).toBeCloseTo(target!.x - 4, 0);
      expect(mark!.y).toBeCloseTo(target!.y - 4, 0);
      expect(mark!.width).toBeCloseTo(target!.width + 8, 0);
    }).toPass({ timeout: 5000 });
  });
}
