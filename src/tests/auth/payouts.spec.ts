import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import {
  ORGANIZER,
  RETURN_SELLER,
  createShowcase,
  expectToast,
  login,
  loginAs,
} from '../helpers/features';

/**
 * Payouts by bank transfer (#421) and the prints for cash (#429): a seller gives an IBAN, the
 * team gets one file for the bank, labels and a signature list. Who is in the file counts as
 * settled once it is booked.
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});
test.describe.configure({ timeout: 120_000 });

const IBAN = 'DE89 3704 0044 0532 0130 00';

/** Screenshots for the pull request, only when asked for */
async function shot(page: Page, name: string) {
  const dir = process.env.SCREENSHOT_DIR;
  if (!dir) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/${name}.png` });
}

async function saved(page: Page, click: () => Promise<void>) {
  const download = page.waitForEvent('download');
  await click();
  const file = await download;
  return { name: file.suggestedFilename(), path: await file.path() };
}

test('from the IBAN of a seller to the file for the bank', async ({ page }, testInfo) => {
  const { eventId } = createShowcase(testInfo, 'Payouts');

  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/settings?tab=sale`);
  await page.getByRole('checkbox', { name: 'Auszahlung per Überweisung' }).click();
  await shot(page, 'settings');
  await page
    .getByRole('button', { name: /speichern/i })
    .last()
    .click();
  await expectToast(page, /aktualisiert|gespeichert/i);

  // The seller sees the own IBAN in full
  const seller = await loginAs(page, RETURN_SELLER);
  await seller.goto(`/my-bazaars/${eventId}#auszahlung`);
  const choice = seller.getByTestId('own-payout-choice');
  await choice.getByRole('radio', { name: /Überweisung/ }).click();
  await choice.getByLabel('Kontoinhaber').fill('Söhne & Müller');
  await choice.getByLabel('IBAN').fill('DE88 3704 0044 0532 0130 00');
  await choice.getByRole('button', { name: 'Speichern' }).click();
  await expect(choice).toContainText('Diese IBAN stimmt nicht');
  await choice.scrollIntoViewIfNeeded();
  await shot(seller, 'own-choice');
  await choice.getByLabel('IBAN').fill(IBAN);
  await choice.getByRole('button', { name: 'Speichern' }).click();
  await expect(choice).toContainText(IBAN);
  // Something of theirs is at the bazaar already: from now on only the team changes it
  await expect(choice).toContainText('Seit der Abgabe deines ersten Artikels');
  await expect(choice.getByRole('button', { name: 'Ändern' })).toHaveCount(0);
  await shot(seller, 'own-chosen');

  // After the bazaar: one seller by transfer, the other one undecided
  runBackend('seed.endEvent', { eventId, hoursAgo: 2 });
  await page.goto(`/events/view/${eventId}/cash`);
  const card = page.getByRole('region', { name: 'Auszahlungen' });
  await expect(card).toContainText('1 Verkäufer fehlt hier');
  await card.scrollIntoViewIfNeeded();
  await shot(page, 'card');
  await card.getByRole('link', { name: 'Zu den Überweisungen' }).click();
  await page.getByRole('button', { name: 'Datei für die Bank' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('payout-figures')).toContainText('1 Überweisung');
  await expect(dialog).toContainText('1 Verkäufer fehlt hier');
  await shot(page, 'transfer');
  await dialog.getByText('1 Empfänger ansehen').click();
  await expect(dialog).toContainText('DE•• •••• 3000');
  const undecided = dialog.getByRole('link', { name: 'Nr. 3 · Hanna Händler' });
  const settleHanna = (await undecided.getAttribute('href'))!;
  await dialog.getByRole('button', { name: 'Für diese Verkäufer Barzahlung eintragen' }).click();
  await expect(dialog).toContainText('Nicht in der Datei: 1 bar');

  await dialog.getByLabel('Kontoinhaber').fill('Förderverein Kita e. V.');
  await dialog.getByLabel('IBAN').fill('DE02 1203 0000 0000 2020 51');
  const figures = (await dialog.getByTestId('payout-figures').textContent())!;
  const total = figures
    .match(/([\d.]+,\d\d) €/)![1]
    .replace('.', '')
    .replace(',', '.');
  const file = await saved(page, () =>
    dialog.getByRole('button', { name: 'Datei herunterladen' }).click()
  );
  expect(file.name).toMatch(/\.xml$/);
  const xml = readFileSync(file.path, 'utf8');
  expect(xml).toContain('pain.001.001.09');
  expect(xml).toContain('<Nm>Soehne + Mueller</Nm>');
  expect(xml).toContain(`<IBAN>${IBAN.replace(/ /g, '')}</IBAN>`);
  expect(xml).toContain(`<CtrlSum>${total}</CtrlSum>`);
  await expect(dialog).toBeHidden();
  await expectToast(page, 'Datei erstellt');
  const files = page.getByTestId('transfer-files');
  await expect(files).toContainText('Wartet auf die Bank');
  await shot(page, 'transfer-done');

  // Marked everywhere, so nobody pays the same money in cash
  await page.goto(`/events/view/${eventId}/sellers?filter=payout`);
  await expect(page.getByRole('row', { name: /Rita|Rückgabe|Nr\. 2/ })).toHaveCount(0);
  await page.goto(`/events/view/${eventId}/sellers?filter=transfer`);
  await expect(page.getByRole('row').filter({ hasText: /Überweisung läuft/ })).toHaveCount(1);
  await shot(page, 'sellers-transfer');

  // Nobody is paid by it, and the seller can no longer change the choice
  await page.goto(`/events/view/${eventId}/cash`);
  await expect(
    page.getByTestId('cash-band').getByText(/^0 von \d+ Verkäufern abgerechnet/)
  ).toBeVisible();
  await expect(choice).toContainText('Die Überweisung ist vorbereitet');

  // The prints have the second seller only
  await card.getByRole('button', { name: 'Umschläge & Unterschriften' }).click();
  await expect(dialog.getByTestId('payout-figures')).toContainText('1 Auszahlung');
  await expect(dialog.getByTestId('payout-preview')).toContainText('Hanna Händler');
  await shot(page, 'labels');
  await dialog.getByRole('tab', { name: 'Unterschriftenliste' }).click();
  await expect(dialog.getByTestId('payout-preview')).not.toContainText('Hanna Händler');
  await shot(page, 'list');
  const pdf = await saved(page, () =>
    dialog.getByRole('button', { name: 'PDF herunterladen' }).click()
  );
  expect(pdf.name).toMatch(/^Unterschriftenliste-.*\.pdf$/);
  await page.keyboard.press('Escape');
  await expect(
    page.getByTestId('cash-band').getByText(/^0 von \d+ Verkäufern abgerechnet/)
  ).toBeVisible();

  // The team changes the second seller to a transfer and settles them as transferred
  await page.goto(settleHanna);
  await expect(page.getByText('Bekommt das Geld bar')).toBeVisible();
  await page.getByRole('button', { name: 'Ändern', exact: true }).click();
  await dialog.getByRole('radio', { name: /Überweisung/ }).click();
  await dialog.getByLabel('IBAN').fill('AT61 1904 3002 3457 3201');
  await shot(page, 'team-choice');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Hanna Händler · AT•• •••• 3201')).toBeVisible();
  await shot(page, 'settle');
  await expect(page.getByText('Nicht bar auszahlen')).toBeVisible();
  await page.getByRole('button', { name: 'Schon selbst überwiesen?' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText(/an Hanna Händler überwiesen/);
  await shot(page, 'settle-confirm');
  await confirm.getByRole('button').last().click();
  await expect(page.getByText('Abgerechnet', { exact: true }).first()).toBeVisible();

  // Days later the bank has carried the file out: everyone in it is settled at once
  await page.goto(`/events/view/${eventId}/transfers`);
  await files.getByRole('button', { name: 'Als verbucht markieren' }).click();
  await dialog.getByRole('button', { name: '1 Überweisung verbuchen' }).click();
  await expect(files).toContainText('Verbucht');
  await shot(page, 'transfers-booked');
  await expect(choice).toBeHidden();

  await page.goto(`/events/view/${eventId}/cash`);
  await expect(page.getByText(/^[1-9]\d* von \d+ Verkäufern abgerechnet/)).toBeVisible();
  await expect(page.getByText('Überwiesen (von deinem Konto)')).toBeVisible();
  await seller.context().close();
});
