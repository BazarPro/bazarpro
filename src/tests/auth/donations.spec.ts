import { test, expect, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import {
  ORGANIZER,
  SELLER,
  createShowcase,
  expectToast,
  login,
  loginAs,
} from '../helpers/features';

/**
 * What happens to unsold items: some stay as a donation (#423), the rest somebody else
 * picks up with a pass (#420).
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

// Two people go through the whole way of an item: about 70 s on a CI runner that is not busy
test.describe.configure({ timeout: 180_000 });

/** Screenshots for the pull request, only when asked for */
async function shot(page: Page, name: string) {
  const dir = process.env.SCREENSHOT_DIR;
  if (!dir) return;
  for (const [suffix, width, height, theme] of [
    ['laptop', 1280, 800, 'light'],
    ['phone', 390, 844, 'light'],
    ['phone-dark', 390, 844, 'dark'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((dark) => {
      document.documentElement.classList.toggle('dark', dark);
    }, theme === 'dark');
    // Dialogs fade in
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${name}-${suffix}.png`, fullPage: true });
  }
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  await page.setViewportSize({ width: 1280, height: 720 });
}

/** Types a code into the team's scanner, as a hand scanner does. */
async function scan(page: Page, code: string) {
  const field = page.getByRole('textbox', { name: 'Manuell' });
  if (!(await field.isVisible())) {
    await page.getByRole('main').getByRole('button', { name: 'Scannen' }).first().click();
  }
  await field.fill(code);
  await field.press('Enter');
}

test('released items stay as a donation, the rest goes to somebody else', async ({
  page,
}, testInfo) => {
  const { eventId, products, title } = createShowcase(testInfo, 'Restware');

  // The organizer says what the donations are for
  await login(page, ORGANIZER);
  await page.goto(`/events/edit/${eventId}`);
  await page.getByRole('tab', { name: 'Artikel' }).click();
  const toggle = page.getByRole('checkbox', { name: 'Restware spenden' });
  await toggle.click();
  await page
    .getByRole('button', { name: /speichern/i })
    .first()
    .click();
  await expect(page.getByText('Schreib kurz dazu, wofür gespendet wird')).toBeVisible();
  await shot(page, 'donation-settings');
  // By key: the message of before lies over the button
  await page.getByLabel('Wofür wird gespendet?').fill('Kleiderkammer der Gemeinde');
  await page.getByLabel('Wofür wird gespendet?').press('Enter');
  await expectToast(page, /gespeichert|aktualisiert/i);

  // The labels of this bazaar are printed already
  const seller = await loginAs(page, SELLER);
  await seller.goto('/my-products');
  await seller.getByRole('button', { name: 'Drucken', exact: true }).click();
  await seller.getByRole('menuitem', { name: 'Artikel-Etiketten' }).click();
  const labels = seller.getByRole('dialog');
  await labels.getByRole('combobox', { name: 'Basar' }).click();
  await seller.getByRole('option', { name: title }).click();
  await labels.getByRole('button', { name: 'PDF herunterladen' }).click();
  await expect(labels).toBeHidden();

  // The seller releases one item and makes a pass for the others
  await seller.goto(`/my-bazaars/${eventId}#unverkauft`);
  await expect(seller.getByText('Kleiderkammer der Gemeinde')).toBeVisible();
  const trekking = seller.getByRole('checkbox', { name: /Trekking.* zur Spende freigeben/ });
  await trekking.click();
  await expect(trekking).toBeChecked();
  await expect(trekking).toBeEnabled();
  // One not handed in yet: its printed label no longer fits, the new one gets the mark
  const cityrad = seller.getByRole('checkbox', { name: /Cityrad.* zur Spende freigeben/ });
  await cityrad.click();
  await expect(cityrad).toBeEnabled();
  await seller.getByRole('button', { name: 'Drucken' }).click();
  await seller.getByRole('dialog').getByRole('button', { name: 'PDF herunterladen' }).click();
  // Printed with the mark: nothing left to print
  await expect(seller.getByRole('button', { name: 'Drucken', exact: true })).toBeHidden();
  await seller.getByRole('button', { name: 'Abholschein erstellen' }).click();
  const link = (await seller.getByText(/\/pickup#/).textContent())!;
  await shot(seller, 'leftovers-page');
  await seller.reload();
  // The link shows only once
  await expect(seller.getByText('Abholschein ist aktiv')).toBeVisible();
  await expect(seller.getByText(/\/pickup#/)).toHaveCount(0);

  await seller.goto('/my-products');
  await expect(seller.getByText('Zur Spende freigegeben').first()).toBeVisible();
  await shot(seller, 'my-products');

  // The person with the link has no account
  const visitor = await (await page.context().browser()!.newContext()).newPage();
  const { pathname, hash } = new URL(link);
  const path = pathname + hash;
  await visitor.goto(path);
  await expect(visitor.getByRole('heading', { level: 1 })).toContainText('E2E Restware');
  await expect(visitor.getByRole('main')).not.toContainText('Trekking');
  await shot(visitor, 'pickup-pass');

  // After the bazaar the team sorts back
  runBackend('seed.endEvent', { eventId, hoursAgo: 2, pickupHours: 3 });
  await page.goto(`/events/view/${eventId}/sellers`);
  await page.getByText('Demo Seller').filter({ visible: true }).first().click();
  await page.waitForURL(/\/sellers\/[^/]+$/);
  await page.goto(page.url().replace('/sellers/', '/settle/'));
  const left = page.getByTestId('return-item').filter({ hasText: 'Trekking' });
  await expect(left.getByRole('button', { name: 'Bleibt als Spende' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await shot(page, 'settlement');
  await page.goto(`/events/view/${eventId}/products`);
  await scan(page, products.trekking);
  const card = page.getByTestId('scanned-item');
  await expect(card).toContainText('Zur Spende freigegeben');
  await shot(page, 'scan-donation');
  await card.getByRole('button', { name: 'Als Spende behalten' }).click();
  await expect(card).toContainText('Gespendet');
  await expect(card.getByRole('button', { name: 'Als Spende behalten' })).toBeHidden();

  // ... and hands the rest over against the pass
  await scan(page, link);
  const pass = page.getByTestId('scanned-pass');
  await expect(pass).toContainText('zurückzugeben');
  await expect(pass).not.toContainText('Trekking');
  await shot(page, 'scan-pass');
  await pass.getByRole('button', { name: 'Übergabe bestätigen' }).click();
  await expect(pass).toContainText('übergeben');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: /Gespendet/ })).toBeVisible();
  await shot(page, 'items-donated');

  // Used once, everywhere
  await expect(visitor.getByText('Schon abgeholt')).toBeVisible();
  await seller.goto(`/my-bazaars/${eventId}#unverkauft`);
  await expect(seller.getByText(/^Abgeholt am/)).toBeVisible();
  await expect(seller.getByRole('checkbox', { name: /Trekking/ })).toHaveCount(0);
});
