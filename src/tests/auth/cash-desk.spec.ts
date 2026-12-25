import { test, expect, type Page } from '@playwright/test';
import { ORGANIZER, createShowcase, login } from '../helpers/features';

/**
 * The cash desk on a phone: the item just scanned below the scanner, emptying only after a
 * question, amounts that fit the sum, and a training run that leaves no trace (#437–#442).
 */

const type = async (page: Page, code: string) => {
  await page.getByLabel('Artikel-Code').fill(code);
  await page.getByLabel('Artikel-Code').press('Enter');
};

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 390, height: 844 } });

test('a cart on a phone: newest item in sight, problems apart, cleared only on request', async ({
  page,
}, testInfo) => {
  const { eventId, products } = createShowcase(testInfo, 'Kasse');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/checkout`);
  const lines = page.getByTestId('checkout-line');

  await type(page, products.folding);
  await expect(lines.first()).toContainText('Faltrad Brompton M6L');
  // Well formed, but nobody's item
  await type(page, '3f2504e0-4f89-41d3-9a0c-0305e82c3301');
  await expect(lines.first()).toContainText('Gehört nicht zu diesem Basar.');
  await expect(lines.first()).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('heading', { name: /Warenkorb/ })).toContainText(
    '1 Artikel · 1 zu klären'
  );
  const collect = page.getByRole('button', { name: 'Kassieren' });
  await expect(collect).toBeDisabled();
  await lines.first().getByRole('button', { name: 'Aus dem Warenkorb' }).click();

  await collect.click();
  await expect(page.getByRole('button', { name: /^[\d.]+ €$/ })).toHaveText(['650 €', '1.000 €']);
  await page.getByRole('button', { name: '650 €' }).click();
  await expect(page.getByTestId('checkout-change')).toHaveText('Rückgeld 50,00 €');
  await expect(page.getByLabel('600,00 € erhalten')).not.toBeChecked();
  await page.keyboard.press('Escape');

  const clear = page.getByRole('button', { name: 'Leeren' });
  await clear.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Das entfernt 1 Artikel für 600,00 €.');
  // Enter confirms nothing: cancel has the focus
  await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(lines).toHaveCount(1);
  await clear.click();
  await dialog.getByRole('button', { name: 'Alles entfernen' }).click();
  await expect(lines).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Der Warenkorb ist leer', { exact: false })).toBeVisible();
});

test('a training run sells nothing and leaves the real cart alone', async ({ page }, testInfo) => {
  const { eventId, products } = createShowcase(testInfo, 'Übung');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/checkout`);
  await page.getByRole('link', { name: 'Kasse üben' }).click();
  await expect(page).toHaveURL(/\/checkout\/training$/);

  // The labels as a PDF
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Testetiketten drucken' }).click();
  expect((await download).suggestedFilename()).toBe('BazarPro-Testetiketten.pdf');

  // Something real in the cart meanwhile, e.g. from another tab
  await page.goto(`/events/view/${eventId}/checkout`);
  await type(page, products.folding);
  await expect(page.getByTestId('checkout-line')).toContainText('Faltrad Brompton M6L');
  const stored = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  await page.goto(`/events/view/${eventId}/checkout/training`);
  await page.getByRole('button', { name: 'Übung starten' }).click();
  const before = await stored();

  const sent: string[] = [];
  page.on('request', (request) => {
    if (/\/api\/mutation\//.test(request.url())) sent.push(request.url());
  });
  await expect(page.getByTestId('checkout-line')).toHaveCount(0);
  await type(page, 'TEST1');
  await type(page, 'TEST2');
  await expect(page.getByTestId('checkout-line')).toHaveCount(2);
  await type(page, 'TEST1');
  await expect(page.getByText('„Kinderjacke“ liegt schon im Warenkorb.')).toBeVisible();
  await page
    .getByTestId('checkout-line')
    .filter({ hasText: 'Bilderbuch' })
    .getByRole('button', { name: 'Aus dem Warenkorb' })
    .click();
  await page.getByRole('button', { name: 'Kassieren' }).click();
  // The commission is taken here (or the price); more than any of both
  await page.getByLabel('Gegeben').fill('20');
  await page.getByRole('checkbox', { name: /erhalten/ }).check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await expect(page.getByRole('heading', { name: 'Geschafft, die Kasse sitzt' })).toBeVisible();
  expect(sent).toEqual([]);
  expect(await stored()).toBe(before);

  await page.getByRole('link', { name: 'Zur echten Kasse' }).click();
  await expect(page.getByTestId('checkout-line')).toContainText('Faltrad Brompton M6L');
  // Its labels are worth nothing here
  await type(page, 'TEST1');
  await expect(page.getByText(/Das ist ein Testetikett/)).toBeVisible();
  await expect(page.getByTestId('checkout-line')).toHaveCount(1);
});
