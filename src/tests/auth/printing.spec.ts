import { test, expect } from '@playwright/test';
import { runBackend } from '../utils';
import { ORGANIZER, SELLER, createShowcase, login, loginAs } from '../helpers/features';

/** Sellers without a printer: they say so, the team prints their labels. */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

test('a seller has no printer, the team prints the labels', async ({ page }, testInfo) => {
  const { eventId, title } = createShowcase(testInfo, 'Ohne Drucker');

  await login(page, ORGANIZER);
  await page.goto(`/events/edit/${eventId}`);
  await page.getByRole('tab', { name: 'Artikel' }).click();
  // The demo bazaar offers it already
  await expect(
    page.getByRole('checkbox', { name: 'Etiketten für Verkäufer ohne Drucker' })
  ).toBeChecked();

  // The seller sees the sheet, and hands the printing over
  const seller = await loginAs(page, SELLER);
  await seller.goto('/my-products');
  await seller.getByRole('button', { name: 'Drucken', exact: true }).click();
  await seller.getByRole('menuitem', { name: 'Artikel-Etiketten' }).click();
  const labels = seller.getByRole('dialog');
  await labels.getByRole('combobox', { name: 'Basar' }).click();
  await seller.getByRole('option', { name: title }).click();
  await expect(labels.getByTestId('print-preview')).toContainText('Cityrad');
  await labels.getByLabel('Ich habe keinen Drucker').click();
  await expect(labels.getByText('Das Team druckt deine Etiketten.')).toBeVisible();
  await expect(labels.getByLabel('Ich habe keinen Drucker')).toBeChecked();

  // The team finds them and prints all of them at once
  await page.goto(`/events/view/${eventId}/sellers?filter=withoutPrinter`);
  const notice = page.getByTestId('sellers-without-printer');
  await expect(notice).toContainText('1 Verkäufer hat keinen Drucker.');
  await notice.getByRole('button', { name: 'Etiketten drucken' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('print-preview')).toContainText('Cityrad');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'PDF herunterladen' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await seller.context().close();
});
