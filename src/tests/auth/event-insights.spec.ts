import { test, expect } from '@playwright/test';
import { runBackend } from '../utils';
import { ORGANIZER, createShowcase, login } from '../helpers/features';

/**
 * From the figures of the overview to a single receipt (#431, #433, #441, #448): two items
 * sold together are one purchase, found again by its number and by an item, and what is
 * taken back stays readable in it.
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
  runBackend('featureFlags.set', { key: 'allow_undo_inventory_actions', value: true });
});

test.describe.configure({ timeout: 120_000 });

test('a purchase counts once, leads to its receipt and keeps what was cancelled', async ({
  page,
}, testInfo) => {
  const { eventId, products } = createShowcase(testInfo, 'Insights');
  const base = `/events/view/${eventId}`;
  await login(page, ORGANIZER);

  const sum = page.getByText(/^\d+ Eink(auf|äufe)\b/);
  await page.goto(`${base}/receipts`);
  await expect(sum).toBeVisible();
  const purchases = async () => Number.parseInt((await sum.textContent()) ?? '', 10);
  const before = await purchases();

  await page.goto(`${base}/checkout`);
  for (const [index, id] of [products.folding, products.kids].entries()) {
    await page.getByLabel('Artikel-Code').fill(id);
    await page.getByLabel('Artikel-Code').press('Enter');
    await expect(page.getByTestId('checkout-line')).toHaveCount(index + 1);
  }
  await page.getByLabel(/€ erhalten$/).check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await expect(page.getByTestId('checkout-line')).toHaveCount(0);

  // The takings of the overview lead to who took them
  await page.goto(base);
  await page
    .getByTestId('overview-registers')
    .getByRole('link', { name: 'Live-Zahlen', exact: true })
    .click();
  await expect(page.getByTestId('live-revenue')).toContainText(/€/);

  // Two items, one purchase, on top of the list
  await page.goto(`${base}/receipts`);
  await expect(sum).toBeVisible();
  await expect.poll(purchases).toBe(before + 1);
  const list = page.getByTestId('receipts');
  await list
    .getByRole('link', { name: /Faltrad Brompton M6L/ })
    .first()
    .click();
  const receipt = page.getByTestId('receipt');
  await expect(receipt.locator('ul').getByRole('listitem')).toHaveCount(2);
  const number = (await receipt.getByRole('heading').textContent())!.replace('Beleg ', '');

  // On paper only the receipt, without the seller's number and the cashier
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('receipt-print')).toBeVisible();
  await expect(receipt).toBeHidden();
  await expect(page.getByTestId('receipt-print')).toContainText(number);
  await expect(page.getByTestId('receipt-print')).not.toContainText(/Nr\. \d/);
  await page.emulateMedia({ media: null });
  const download = page.waitForEvent('download');
  await receipt.getByRole('button', { name: 'Als PDF' }).click();
  expect((await download).suggestedFilename()).toBe(`Beleg-${number}.pdf`);

  // The sold item leads to it too; there the sale is taken back
  await page.goto(`${base}/products?tab=sold`);
  const row = page.getByRole('listitem').filter({ hasText: 'Faltrad Brompton M6L' });
  await row.getByRole('button', { name: 'Beleg anzeigen' }).click();
  await expect(receipt.getByRole('heading', { name: `Beleg ${number}` })).toBeVisible();
  await receipt.getByRole('button', { name: 'Zurück' }).click();
  await expect(page).toHaveURL(/products\?tab=sold/);
  await row.getByRole('button', { name: 'Verkauf stornieren' }).click();
  await page.getByRole('button', { name: 'Ja, Verkauf stornieren' }).click();
  await expect(row).toHaveCount(0);

  // Found by its number, still the same purchase, with the item crossed out
  await page.goto(`${base}/receipts`);
  await page.getByRole('searchbox').fill(number.toLowerCase());
  await expect(page.getByText('1 Beleg', { exact: true })).toBeVisible();
  await expect(list).toContainText('1 storniert');
  await list.getByRole('link').click();
  await expect(receipt.getByText(/storniert am/)).toBeVisible();

  // One cashier sold it; nobody is named for the older sales
  await page.goto(`${base}/cash`);
  const cashiers = page.getByTestId('cashiers');
  await expect(cashiers.getByRole('link').first()).toContainText(/letzte Buchung \d/);
  await expect(cashiers.getByText('Zusammen')).toBeVisible();
});
