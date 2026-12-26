import type { Page } from '@playwright/test';
import { test, expect, snap, login, bazaarPath, USERS, TRANSFER_BAZAAR } from './fixtures';

/**
 * Preparing payouts: transfers (#421), envelope labels and signature list (#429). The bazaar
 * comes from payouts.sql. No file is made, as the dialog lists it with its time.
 */

/** Saves the same choice in every project, so their order does not matter. */
async function note(page: Page, bazaar: string, seller: string, iban?: string) {
  await page.goto(`${bazaar}/sellers`);
  await page.getByText(seller).filter({ visible: true }).first().click();
  await page.getByRole('dialog').getByRole('link', { name: 'Abrechnung öffnen' }).click();
  await expect(page).toHaveURL(/vendor=/);
  await page.getByRole('tab', { name: /Abrechn|Auszahl/ }).click();
  await page.getByRole('button', { name: /^(Eintragen|Ändern)$/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: iban ? /Überweisung/ : /Bar/ }).click();
  if (iban) await dialog.getByLabel('IBAN').fill(iban);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
}

test('payouts by transfer and in cash', async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, USERS.bikeOrganizer, 'organizer');
  const bazaar = await bazaarPath(page, TRANSFER_BAZAAR);
  await note(page, bazaar, 'Moritz Braun', 'DE89370400440532013000');
  await expect(page.getByText('Moritz Braun · DE•• •••• 3000')).toBeVisible();
  await expect(page.getByText('Gespeichert', { exact: true })).toBeHidden({ timeout: 15_000 });
  await snap(page, 'payouts-settle-transfer');
  await note(page, bazaar, 'Nina Hartmann', 'AT611904300234573201');
  await note(page, bazaar, 'Oskar Lange');

  await page.goto(`${bazaar}/cash`);
  const card = page.getByRole('region', { name: 'Auszahlungen vorbereiten' });
  await expect(card).toContainText('2 Verkäufer, 156,15 €');
  await expect(card).toContainText('1 Verkäufer, 27,90 €');
  await snap(page, 'payouts-settlement');

  await card.getByRole('button', { name: 'Datei für die Bank' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('2 Empfänger ansehen').click();
  await expect(dialog).toContainText('1 Verkäufer fehlt hier (15,75 €)');
  await snap(page, 'payouts-transfer', { viewport: true });
  await page.keyboard.press('Escape');

  await card.getByRole('button', { name: 'Umschläge & Unterschriften' }).click();
  await expect(dialog.getByTestId('payout-preview')).toContainText('Nr. 3');
  await snap(page, 'payouts-labels', {
    viewport: true,
    mask: [dialog.getByTestId('payout-figures')],
  });
});

test('own choice of the payout', async ({ page }) => {
  await login(page, USERS.buyer);
  await page.goto('/my-sales');
  const choice = page.getByTestId('own-payout-choice');
  await choice.getByRole('radio', { name: /Überweisung/ }).click();
  await snap(page, 'payouts-own-choice');
});
