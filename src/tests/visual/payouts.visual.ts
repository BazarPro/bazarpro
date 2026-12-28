import type { Page } from '@playwright/test';
import {
  test,
  expect,
  snap,
  login,
  bazaarPath,
  answerWith,
  USERS,
  TRANSFER_BAZAAR,
} from './fixtures';
import { VISUAL_NOW } from './clock';

/**
 * Preparing payouts: transfers (#421), envelope labels and signature list (#429). The bazaar
 * comes from payouts.sql. No file is made, all projects share the database: those on the page
 * of the transfers are made up.
 */

/** Saves the same choice in every project, so their order does not matter. */
async function note(page: Page, bazaar: string, seller: string, iban?: string) {
  await page.goto(`${bazaar}/sellers`);
  await page.getByRole('link', { name: seller }).filter({ visible: true }).click();
  await page.waitForURL(/\/sellers\/[^/]+$/);
  await page.goto(page.url().replace('/sellers/', '/settle/'));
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
  const card = page.getByRole('region', { name: 'Verkäufer abrechnen' });
  await expect(card).toContainText('2 Verkäufer, 156,15 €');
  await expect(card).toContainText('1 Verkäufer, 27,90 €');
  await snap(page, 'payouts-settlement');

  await page.goto(`${bazaar}/sellers?filter=transfer`);
  await expect(page.getByText('Zahle hier nichts bar aus', { exact: false })).toBeVisible();
  await snap(page, 'payouts-sellers');

  const payment = (sellerNumber: number, name: string, amount: number, state: string) => ({
    sellerId: `00000000-0000-4000-8000-00000000000${sellerNumber}`,
    sellerNumber,
    name,
    amount,
    state,
  });
  await answerWith(page, 'payouts.getFiles', {
    mayBook: true,
    files: [
      {
        _id: 'f2',
        createdAt: VISUAL_NOW,
        createdBy: 'Jonas Weber',
        messageId: 'BP-20270313-2',
        total: 27.9,
        payments: [payment(3, 'Oskar Lange', 27.9, 'open')],
      },
      {
        _id: 'f1',
        createdAt: VISUAL_NOW - 86_400_000,
        createdBy: 'Jonas Weber',
        messageId: 'BP-20270312-1',
        total: 156.15,
        payments: [
          payment(1, 'Moritz Braun', 43.65, 'booked'),
          payment(2, 'Nina Hartmann', 112.5, 'released'),
        ],
      },
    ],
  });
  await page.goto(`${bazaar}/transfers`);
  await expect(page.getByText('Teilweise verbucht')).toBeVisible();
  await snap(page, 'payouts-transfers');
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Als verbucht markieren' }).click();
  await expect(dialog).toBeVisible();
  await snap(page, 'payouts-transfers-book', { viewport: true });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Datei für die Bank' }).click();
  await dialog.getByText('2 Empfänger ansehen').click();
  await expect(dialog).toContainText('1 Verkäufer fehlt hier (15,75 €)');
  await snap(page, 'payouts-transfer', { viewport: true });
  await page.keyboard.press('Escape');

  await page.goto(`${bazaar}/cash`);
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
