import { test, expect, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import { ORGANIZER, createShowcase, expectToast, login } from '../helpers/features';

/** Intake and return at the desk: mistakes, sellers without account, no connection. */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 90_000 });

/** Screenshots to look at, only when asked for */
async function shot(page: Page, name: string) {
  const dir = process.env.SCREENSHOT_DIR;
  if (!dir) return;
  const before = page.viewportSize()!;
  for (const [suffix, width, height, dark] of [
    ['laptop', 1280, 800, false],
    ['laptop-dark', 1280, 800, true],
    ['phone', 390, 844, false],
    ['phone-dark', 390, 844, true],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((on) => document.documentElement.classList.toggle('dark', on), dark);
    // Dialogs fade in
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/intake-${name}-${suffix}.png` });
  }
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  await page.setViewportSize(before);
}

const row = (page: Page, title: string) =>
  page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: title });

test('accepting everything asks first, and one acceptance is taken back (#469)', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Annahme');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/products`);
  const item = row(page, 'Jugendrad Cube Acid 240');
  // The seller of an item that is not taken in yet
  await item.getByRole('button', { name: /Demo|\d+ · / }).click();
  await page.waitForURL(/\/sellers\/[^/]+$/);
  await page.goto(page.url().replace('/sellers/', '/intake/'));
  await page.getByRole('button', { name: /^\d+ Artikel annehmen$/ }).click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText(/\d+ Artikel von .+ annehmen\?/);
  await expect(question).toContainText('Jugendrad Cube Acid 240');
  await shot(page, 'accept-all');
  await question.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(item.getByText('Angemeldet', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^\d+ Artikel annehmen$/ }).click();
  await question.getByRole('button', { name: /Artikel annehmen/ }).click();
  await expectToast(page, /Artikel angenommen/);
  await expect(item.getByText('Angemeldet', { exact: true })).toBeHidden();

  await item.getByRole('button', { name: /^Mehr zu/ }).click();
  await shot(page, 'item-menu');
  await page.getByRole('menuitem', { name: 'Annahme zurücknehmen' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('ohne Artikelgebühr');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Annahme zurücknehmen' }).click();
  await expect(item.getByText('Angemeldet', { exact: true })).toBeVisible();
  await shot(page, 'seller');
});

test('a seller without account gets the address the proof needs (#473)', async ({
  page,
}, testInfo) => {
  const { eventId } = createShowcase(testInfo, 'Anschrift');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/sellers`);
  // Taken down before the bazaar began to keep the proof: the address is missing
  await page.getByRole('button', { name: 'Einladen' }).click();
  await page.getByRole('menuitem', { name: 'Verkäufer ohne Konto' }).click();
  await page.getByLabel('Vorname *').fill('Max');
  await page.getByLabel('Nachname *').fill('Vorort');
  await shot(page, 'walk-in-optional');
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await page.waitForURL('**/intake/*');
  const sellerPage = page.url();
  const infoPage = sellerPage.replace('/intake/', '/sellers/');

  await page.goto(`/events/edit/${eventId}`);
  await page.getByRole('tab', { name: 'Mitmachen' }).click();
  await page.getByRole('checkbox', { name: 'Feste Daten für den Nachweis' }).click();
  await page.getByRole('checkbox', { name: 'Nur Privatverkäufer' }).click();
  await page
    .getByRole('button', { name: /speichern/i })
    .first()
    .click();
  await expectToast(page, /gespeichert|aktualisiert/i);

  await page.goto(sellerPage);
  const check = page.getByRole('region', { name: 'Anschrift fehlt noch' });
  await expect(check).toBeVisible();
  await shot(page, 'address-missing');
  await check.getByRole('button', { name: 'Anschrift eintragen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Straße und Hausnummer *').fill('Münsterplatz 1');
  await dialog.getByLabel('Postleitzahl *').fill('89073');
  await dialog.getByLabel('Ort *').fill('Ulm');
  await shot(page, 'address-dialog');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(check).toBeHidden();
  // Entered by the team with the card in hand: nobody asks for it again
  await expect(page.getByRole('region', { name: 'Ausweis prüfen' })).toHaveCount(0);

  // The personal details are at the top of their page, and can still be corrected
  await page.goto(infoPage);
  await expect(page.getByText('Münsterplatz 1, 89073 Ulm')).toBeVisible();
  await page.getByRole('button', { name: 'Weitere Aktionen für Max Vorort' }).click();
  await expect(page.getByRole('menuitem', { name: 'Angaben ändern' })).toBeVisible();
  await shot(page, 'seller-details');
  await page.keyboard.press('Escape');

  await page.goto(`/events/view/${eventId}/sellers`);
  await page.getByRole('button', { name: 'Einladen' }).click();
  await page.getByRole('menuitem', { name: 'Verkäufer ohne Konto' }).click();
  await page.getByLabel('Vorname *').fill('Mia');
  await page.getByLabel('Nachname *').fill('Vorort');
  await expect(page.getByRole('button', { name: 'Anlegen' })).toBeDisabled();
  await shot(page, 'walk-in-needed');
});

test('after the bazaar the seller at the table gets everything back (#468, #495)', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Rückgabe');
  runBackend('seed.endEvent', { eventId: showcase.eventId, hoursAgo: 2, pickupHours: 3 });
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/products?tab=available`);

  // Without donations: the scanner gives it back too
  await page.getByRole('button', { name: 'QR-Code scannen' }).click();
  const field = page.getByRole('textbox', { name: 'Manuell' });
  await field.fill(showcase.products.trekking);
  await field.press('Enter');
  const card = page.getByTestId('scanned-item');
  await expect(card).toContainText('Nicht verkauft: geht zurück');
  await shot(page, 'scan-return');
  await card.getByRole('button', { name: 'Zurückgeben' }).click();
  await expect(card).toContainText('Zurückgegeben');
  await shot(page, 'scan-returned');
  // A code of somewhere else: no card of the item before
  await field.fill('fremder-code');
  await field.press('Enter');
  await expect(page.getByTestId('scan-problem')).toBeVisible();
  await expect(card).toBeHidden();
  await shot(page, 'scan-unknown');
  await page.keyboard.press('Escape');

  // Nobody finds one of the others: noted, and still noted when all go back
  const item = page.getByRole('tabpanel').getByRole('listitem').first();
  await item.getByRole('button', { name: 'Zurückgeben' }).click();
  await shot(page, 'return-dialog');
  await page.getByRole('dialog').getByRole('button', { name: 'Nicht auffindbar' }).click();
  await expect(item.getByText('Nicht auffindbar')).toBeVisible();
  await item.getByRole('button', { name: /\d+ · / }).click();
  await page.waitForURL(/\/sellers\/[^/]+$/);
  await page.goto(page.url().replace('/sellers/', '/intake/'));
  const left = page.getByTestId('seller-leftovers');
  await expect(left).toContainText('1 davon ist als nicht auffindbar vermerkt.');
  await shot(page, 'seller-leftovers');
  await left.getByRole('button', { name: 'Alle zurückgeben' }).click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('behält seinen Vermerk');
  await shot(page, 'return-all');
  await question.getByRole('button', { name: 'Zurückgeben' }).click();
  await expectToast(page, /Artikel zurückgegeben/);
  await expect(left).toBeHidden();
});

test('without a connection the browser accepts nothing and says so (#492)', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Funkloch');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/products`);
  const item = row(page, 'Jugendrad Cube Acid 240');
  const accept = item.getByRole('button', { name: 'Annehmen', exact: true });
  await accept.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByRole('button', { name: 'Annehmen' })).toBeEnabled();

  // It breaks off while the question is open
  await page.context().setOffline(true);
  await expect(dialog.getByTestId('intake-offline')).toBeVisible({ timeout: 15_000 });
  await expect(dialog.getByRole('button', { name: 'Annehmen' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('intake-offline')).toContainText('installierten App');
  await expect(accept).toBeDisabled();
  await shot(page, 'offline');

  await page.context().setOffline(false);
  await expect(page.getByTestId('intake-offline')).toBeHidden({ timeout: 30_000 });
  await expect(accept).toBeEnabled();
});
