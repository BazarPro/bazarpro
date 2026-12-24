import { test, expect, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import { ORGANIZER, createShowcase, login } from '../helpers/features';

/**
 * The event team without internet beyond the cash desk: pages show what was loaded for
 * the bazaar (lib/offlinePrefetch.ts), the intake queues what it does and replays it
 * once online (lib/offlineActions.ts). The browser does this with the test flag only.
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

/** Client-side navigation: offline the browser cannot load a page again. */
async function openInApp(page: Page, path: string) {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

test('the team accepts items and reads product pages offline, the intake is replayed', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'OfflineTeam');
  await page.addInitScript(() => localStorage.setItem('bazarpro:offline-checkout', '1'));
  await login(page, ORGANIZER);

  await page.goto(`/events/view/${showcase.eventId}`);
  await expect(page.getByText(/Offline bereit · \d+ Artikel/)).toBeVisible({ timeout: 30_000 });
  await page.goto(`/events/view/${showcase.eventId}/products?tab=all`);
  // Load the lazy route with another item before disconnecting on the development server.
  await openInApp(page, `/products/view/${showcase.products.folding}`);
  await expect(page.getByRole('heading', { name: 'Faltrad Brompton M6L' })).toBeVisible({
    timeout: 15_000,
  });
  await openInApp(page, `/events/view/${showcase.eventId}/products?tab=all`);
  const youthBike = page
    .getByRole('tabpanel')
    .getByRole('listitem')
    .filter({ hasText: 'Jugendrad Cube Acid 240' });
  await expect(youthBike).toBeVisible({ timeout: 15_000 });

  await page.context().setOffline(true);
  await expect(page.getByText(/Offline – zuletzt geladener Stand/)).toBeVisible({
    timeout: 15_000,
  });

  // Intake offline: kept on the device and shown right away
  await youthBike.getByRole('button', { name: 'Annehmen', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Annehmen' }).click();
  await expect(page.getByText(/Offline gespeichert/).first()).toBeVisible();
  await expect(youthBike.getByText('Erhältlich', { exact: true })).toBeVisible();
  await expect(page.getByText('1 Offline-Aktion wartet aufs Nachholen.')).toBeVisible();

  // A product page that was never opened, with its questions
  await openInApp(page, `/products/view/${showcase.products.trekking}`);
  await expect(page.getByText('Fragen zum Artikel')).toBeVisible();
  await expect(page.getByText('Ist das Licht dabei und funktioniert es?')).toBeVisible();

  // Back online: the intake is done by the backend
  await openInApp(page, `/events/view/${showcase.eventId}/products?tab=all`);
  await expect(youthBike).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText('1 Offline-Aktion nachgeholt')).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(youthBike.getByText('Erhältlich', { exact: true })).toBeVisible();
  await expect(page.getByText(/Offline-Aktion wartet/)).toHaveCount(0);
});

test('offline sales follow the team from checkout to inventory and sync there', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'OfflineInventory');
  await login(page, ORGANIZER);
  const root = `/events/view/${showcase.eventId}`;
  // Switch into installed mode without restarting the client.
  await page.evaluate(() => localStorage.setItem('bazarpro:offline-checkout', '1'));
  await openInApp(page, root);
  await expect(page.getByText(/Offline bereit · \d+ Artikel/)).toBeVisible({ timeout: 30000 });
  // Load the lazy route before disconnecting on the development server.
  await openInApp(page, root + '/checkout');
  await expect(page.getByLabel('Artikel-Code')).toBeVisible();
  await expect(page.getByLabel('Artikel-Code')).not.toBeFocused();
  await expect(page.getByRole('link', { name: 'Zurück zur Artikelliste' })).toHaveCount(0);
  await openInApp(page, root + '/products?tab=all');
  const title = 'Faltrad Brompton M6L';
  const row = page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: title });
  await expect(row).toBeVisible();
  await page.context().setOffline(true);
  const indicator = page.locator('#header-status button[aria-expanded]').first();
  await expect(indicator).toBeVisible({ timeout: 15000 });
  await row.getByRole('button', { name: 'Zur Kasse' }).click();
  await expect(page.getByRole('link', { name: 'Zurück zur Artikelliste' })).toBeVisible();
  await page.getByLabel('600,00 € erhalten').check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await expect(page.getByText(/offline gespeichert/)).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(page.getByLabel('Artikel-Code')).not.toBeFocused();
  await page.getByRole('link', { name: '1 Verkauf ausstehend' }).click();
  await expect(page.locator('#pending-changes[open]')).toBeInViewport();
  await openInApp(page, root + '/products');
  await expect(row.getByText('Verkauft', { exact: true })).toBeVisible();
  await expect(row.getByText('Nur auf diesem Gerät')).toBeVisible();
  await expect(indicator).toHaveAttribute('aria-expanded', 'false');
  await expect(indicator).toHaveAccessibleName(/Noch nicht synchronisiert \(1\)/);
  await indicator.click();
  const link = page
    .locator('#header-status')
    .getByRole('link', { name: 'Noch nicht synchronisiert (1)' });
  await expect(link).toBeInViewport({ ratio: 1 });
  await link.click();
  await expect(page.locator('#pending-changes[open]')).toBeInViewport();
  await expect(indicator).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(
    page.locator('details[open]').getByText(/Faltrad Brompton M6L · 600,00 €/)
  ).toBeVisible();
  await row.getByText(title, { exact: true }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText('Verkauft', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Zurück', exact: true }).click();
  await expect(row.getByText('Nur auf diesem Gerät')).toBeVisible();

  await openInApp(page, '/products/view/00000000-0000-0000-0000-000000000000');
  await expect(
    page.getByText(/Die Artikeldetails sind auf diesem Gerät nicht gespeichert/)
  ).toBeVisible();
  await page.getByRole('button', { name: 'Zurück', exact: true }).click();
  await expect(row.getByText('Nur auf diesem Gerät')).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText('1 Offline-Verkauf nachgebucht')).toBeVisible({ timeout: 30000 });
  await expect(row.getByText('Nur auf diesem Gerät')).toHaveCount(0);
  await expect(row.getByText('Verkauft', { exact: true })).toBeVisible();
});

test('offline logout hides account data and preserves sales for the returning cashier', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'OfflineLogout');
  await page.addInitScript(() => localStorage.setItem('bazarpro:offline-checkout', '1'));
  await login(page, ORGANIZER);
  const desk = `/events/view/${showcase.eventId}/checkout`;
  await page.goto(desk);
  await expect(page.getByText(/Offline bereit/)).toBeVisible({ timeout: 30_000 });
  await page.context().setOffline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  const code = page.getByLabel('Artikel-Code');
  await code.fill(showcase.products.folding);
  await code.press('Enter');
  await page.getByLabel('600,00 € erhalten').check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await expect(page.getByRole('link', { name: '1 Verkauf ausstehend' })).toBeVisible();
  await page.getByTestId('header-user-menu').click();
  await page.getByRole('menuitem', { name: 'Abmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Du bist abgemeldet' })).toBeVisible();
  await expect(page.getByTestId('header-user-menu')).toHaveCount(0);
  await expect(page.locator('#header-status')).toHaveCount(0);
  await expect(page.getByText('Meine Artikel', { exact: true })).toHaveCount(0);
  await page.context().setOffline(false);
  await expect(page.getByTestId('button-login-submit')).toBeVisible({ timeout: 30000 });
  await page.reload();
  await expect(page.getByTestId('button-login-submit')).toBeVisible();
  await login(page, ORGANIZER);
  await openInApp(page, desk);
  await expect(page.getByText('1 Offline-Verkauf nachgebucht')).toBeVisible({ timeout: 30000 });
});
