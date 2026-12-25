import { KIDS_BAZAAR, USERS, eventId, expect, login, selectTab, snap, test } from './fixtures';

/** Practising at the cash desk (#442), and the questions the real one asks (#439, #440). */
test('training at the cash desk', async ({ page, isPhone }) => {
  await login(page, USERS.organizer, 'organizer');
  await page.goto(`/events/view/${eventId(KIDS_BAZAAR)}/checkout/training`);
  await page.getByRole('button', { name: 'Übung starten' }).waitFor();
  await snap(page, 'checkout-training-start');

  await page.getByRole('button', { name: 'Übung starten' }).click();
  const type = async (code: string) => {
    await page.getByLabel('Artikel-Code').fill(code);
    await page.getByLabel('Artikel-Code').press('Enter');
  };
  await type('TEST1');
  await type('TEST2');
  await expect(page.getByTestId('checkout-line')).toHaveCount(2);
  await type('TEST2');
  await expect(page.getByText('„Bilderbuch“ liegt schon im Warenkorb.')).toBeVisible();
  await snap(page, 'checkout-training-run', { viewport: isPhone });

  await page.getByRole('button', { name: 'Aus dem Warenkorb' }).first().click();
  if (isPhone) await page.getByRole('button', { name: 'Kassieren' }).click();
  await page.getByLabel('Gegeben').fill('10');
  await page.getByRole('checkbox', { name: /erhalten/ }).check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await page.getByRole('heading', { name: 'Geschafft, die Kasse sitzt' }).waitFor();
  await snap(page, 'checkout-training-done');
});

test('emptying the cart and amounts for the sum', async ({ page, isPhone }) => {
  await login(page, USERS.organizer, 'organizer');
  await page.goto(`/events/view/${eventId(KIDS_BAZAAR)}/products`);
  await selectTab(page, /^Im Verkauf/);
  await page.getByRole('button', { name: 'Zur Kasse' }).first().click();
  await page.waitForURL(/\/checkout$/);
  await expect(page.getByTestId('checkout-line')).toHaveCount(1);
  await page.getByRole('button', { name: 'Leeren' }).click();
  await page.getByRole('alertdialog').waitFor();
  await snap(page, 'checkout-clear', { viewport: true });
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  if (!isPhone) return;
  await page.getByRole('button', { name: 'Kassieren' }).click();
  await page
    .getByRole('button', { name: /^[\d.]+ €$/ })
    .first()
    .click();
  await snap(page, 'checkout-amounts', { viewport: true });
});
