import type { Page } from '@playwright/test';
import { test, expect, snap, settle, login, eventId, USERS, KIDS_BAZAAR } from './fixtures';
import { VISUAL_BROWSER_NOW } from './clock';

async function disconnect(page: Page) {
  // The bold banner may be the first use of Inter 700 on mobile. Load it while Vite is reachable.
  await page.evaluate(async () => {
    await document.fonts.load('700 14px Inter', 'Offline – ohne Artikelstand');
  });
  await page.context().setOffline(true);
}

test('offline conflicts in inventory and settlement', async ({ page }) => {
  await login(page, USERS.organizer, 'organizer');
  const root = `/events/view/${eventId(KIDS_BAZAAR)}`;
  // Stable examples of a cash sale, card refund and refused intake. Leave the shared fixture intact.
  await page.route('**/api/query/purchases.getSaleConflicts', (route) =>
    route.fulfill({
      json: {
        topics: [],
        value: [
          {
            _id: 'cash',
            title: 'Hallenschuhe Gr. 33',
            cashier: 'Sabine Krause',
            amount: 3.5,
            soldAt: VISUAL_BROWSER_NOW,
            reason: 'product.notForSale',
            paymentMethod: 'cash',
          },
          {
            _id: 'card',
            title: 'Holzeisenbahn mit Bahnhof',
            cashier: 'Lena Hoffmann',
            amount: 18,
            soldAt: VISUAL_BROWSER_NOW,
            reason: 'seller.paidOutNoSales',
            paymentMethod: 'card',
            cardTransactionCode: 'TEENSK4W2K',
          },
        ],
      },
    })
  );
  await page.route('**/api/query/offline.getFailedActions', (route) =>
    route.fulfill({
      json: {
        topics: [],
        value: [
          {
            _id: 'intake',
            label: 'Regenjacke Gr. 116',
            doneAt: VISUAL_BROWSER_NOW,
            userName: 'Sabine Krause',
            errorMessage: 'Artikel zurückgezogen',
          },
        ],
      },
    })
  );
  await page.goto(root + '/products');
  const title = page.getByRole('heading', { name: '3 offene Konflikte' });
  await expect(title).toBeVisible();
  await snap(page, 'offline-conflicts', { viewport: true });
  await page.goto(root + '/cash');
  await expect(title).toBeVisible();
  // The tooltip is positioned from the heading. Wait for the final font and layout.
  await settle(page);
  await page.getByRole('button', { name: 'Konflikte klären' }).click();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.getByRole('tooltip').evaluate(async (node) => {
    await Promise.all(node.getAnimations().map((animation) => animation.finished));
  });
  await snap(page, 'offline-conflicts-help', { viewport: true });
});

test('offline preparation, checkout, pending sales, inventory and logout', async ({
  page,
  isPhone,
}) => {
  await page.addInitScript(() => localStorage.setItem('bazarpro:offline-checkout', '1'));
  await login(page, USERS.organizer, 'organizer');
  const root = `/events/view/${eventId(KIDS_BAZAAR)}`;
  await page.goto(root);
  await expect(page.getByText(/Offline bereit · \d+ Artikel/)).toBeVisible({ timeout: 30000 });
  await snap(page, 'offline-ready', { viewport: true });
  // Warm both lazy routes before disconnecting the development server.
  await page.goto(root + '/checkout');
  await expect(page.getByLabel('Artikel-Code')).toBeVisible();
  await page.evaluate((path) => {
    history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, root + '/products');
  const sell = page.getByRole('button', { name: 'Zur Kasse', exact: true }).first();
  await expect(sell).toBeVisible();
  await disconnect(page);
  const indicator = page.locator('#header-status button[aria-expanded]').first();
  await expect(indicator).toBeVisible();
  await sell.click();
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await snap(page, 'offline-checkout', { viewport: true });
  if (isPhone) await page.getByRole('button', { name: 'Kassieren', exact: true }).click();
  await page.locator('#checkout-money-received').click();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await expect(page.getByRole('link', { name: '1 Verkauf ausstehend' })).toBeVisible();
  await page.getByRole('button', { name: 'Scanner-Einstellungen' }).click();
  await expect(page.getByRole('checkbox', { name: 'Handscanner' })).toBeVisible();
  await snap(page, 'offline-sale', { viewport: true });
  await page.locator('#scanner-settings button[aria-expanded]').click();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.getByRole('tooltip').evaluate(async (node) => {
    await Promise.all(node.getAnimations().map((animation) => animation.finished));
  });
  await snap(page, 'offline-scanner-help', { viewport: true });
  await indicator.click();
  const link = page.getByRole('link', { name: 'Noch nicht synchronisiert (1)' });
  await expect(link).toBeVisible();
  await snap(page, 'offline-notice', { viewport: true });
  await link.click();
  await expect(page.locator('#pending-changes[open]')).toBeVisible();
  await snap(page, 'offline-inventory', { viewport: true });
  await page.getByRole('button', { name: 'Annehmen', exact: true }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Annehmen' }).click();
  await expect(indicator).toHaveAccessibleName(/Noch nicht synchronisiert \(2\)/);
  await snap(page, 'offline-intake', { viewport: true });
  await page.getByTestId('header-user-menu').click();
  await page.getByRole('menuitem', { name: 'Abmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Du bist abgemeldet' })).toBeVisible();
  await expect(page.getByTestId('header-user-menu')).toHaveCount(0);
  await snap(page, 'offline-signed-out', { viewport: true });
});

test('offline checkout without a downloaded copy', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bazarpro:offline-checkout', '1'));
  // Before the login: it leads the organizer to the bazaar, which downloads the copy at once
  await page.route('**/api/query/purchases.getCheckoutSnapshot', (route) => route.abort('failed'));
  await login(page, USERS.organizer, 'organizer');
  await page.goto(`/events/view/${eventId(KIDS_BAZAAR)}/checkout`);
  await expect(
    page.getByText('Die Offline-Kopie der Kasse konnte nicht aktualisiert werden.')
  ).toBeVisible();
  await snap(page, 'offline-storage-warning', { viewport: true });
  await disconnect(page);
  await expect(page.getByText('Offline – ohne Artikelstand')).toBeVisible();
  await page.locator('#header-status button[aria-expanded=true]').first().click();
  await snap(page, 'offline-no-copy', { viewport: true });
});
