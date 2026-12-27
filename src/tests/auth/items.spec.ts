import { test, expect, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import { ADMIN, ORGANIZER, SELLER, createShowcase, expectToast, login } from '../helpers/features';

/**
 * Items from the seller's own table (#417), limits for single categories (#426) and how many
 * items of each size come, to plan the set-up (#424).
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

/** Screenshots for the pull request, only when asked for */
async function shot(page: Page, name: string) {
  const dir = process.env.SCREENSHOT_DIR;
  if (!dir) return;
  const before = page.viewportSize();
  for (const [variant, width, height] of [
    ['laptop', 1280, 800],
    ['phone', 390, 844],
    ['phone-dark', 390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      (dark) => document.documentElement.classList.toggle('dark', dark),
      variant.endsWith('dark')
    );
    // Dialogs fade in, the layout follows the width
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${name}-${variant}.png` });
  }
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  if (before) await page.setViewportSize(before);
}

test('a seller imports own items and meets the limit of a category', async ({
  page,
  browser,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Items');

  // The seller has three bikes there, a fourth may come. Only the administrator may still
  // set a limit while the bazaar runs
  const admin = await (await browser.newContext()).newPage();
  await login(admin, ADMIN);
  await admin.goto(`/events/view/${showcase.eventId}/settings?tab=items`);
  await admin.getByRole('button', { name: 'Grenzen für einzelne Kategorien' }).click();
  const limit = admin.getByRole('spinbutton', { name: 'Höchstzahl für Fahrräder', exact: true });
  await limit.fill('4');
  await shot(admin, 'limits');
  await admin.getByRole('button', { name: /speichern/i }).click();
  await expectToast(admin, /gespeichert|aktualisiert/i);

  await login(page, SELLER);
  await page.goto('/my-products');
  await page.getByRole('button', { name: 'Aus Tabelle importieren' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('noch bei keinem Basar');
  await shot(page, 'import-empty');
  // A list without columns: said once, not for every row (#494)
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'liste.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Kinderrad 45 Euro\nTourenrad 120 Euro\n'),
  });
  await expect(dialog.getByText(/Die Datei hat nur eine Spalte/)).toBeVisible();
  await shot(page, 'import-columns');
  const tag = `${testInfo.project.name} ${Date.now()}`;
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'artikel.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'Titel;Preis;Kategorie;Zustand;Beschreibung',
        `Kinderrad ${tag};45,00;Cityräder & Hollandräder;Gut;16 Zoll`,
        `Tourenrad ${tag};120;Trekkingräder;Sehr gut;`,
        `Klapprad ${tag};80;Falträder & Klappräder;Gut;`,
        `Lastenrad ${tag};viel;Trekkingräder;Gut;`,
        `Tourenrad ${tag};120;Trekkingräder;Sehr gut;`,
      ].join('\n')
    ),
  });
  await expect(dialog.getByRole('button', { name: '4 Artikel importieren' })).toBeVisible();
  // The row twice in the file (#494)
  await expect(dialog.getByText('Wie Zeile 3')).toBeVisible();
  await dialog.getByRole('button', { name: 'Doppelte abwählen' }).scrollIntoViewIfNeeded();
  await shot(page, 'import-twice');
  await dialog.getByRole('button', { name: 'Doppelte abwählen' }).click();
  await expect(dialog.getByRole('button', { name: '3 Artikel importieren' })).toBeVisible();
  await dialog.getByRole('checkbox', { name: `Klapprad ${tag}` }).click();
  await shot(page, 'import-preview');
  await dialog.getByRole('button', { name: '2 Artikel importieren' }).click();
  await expectToast(page, '2 Artikel importiert');
  await expect(page.getByText(`Kinderrad ${tag}`).first()).toBeVisible();
  await expect(page.getByText(`Klapprad ${tag}`)).toHaveCount(0);
  await shot(page, 'my-items');

  // One of the two still fits at the bazaar: its bikes of all kinds count together
  await page.goto('/');
  await page
    .getByRole('article')
    .filter({ hasText: showcase.title })
    .getByRole('link', { name: /Meine Artikel/ })
    .click();
  await page.getByRole('button', { name: 'Artikel bei Basar bearbeiten' }).click();
  await expect(page.getByText('Fahrräder: noch 1 von 4')).toBeVisible();
  await page.getByText(`Kinderrad ${tag}`).first().click();
  await expect(page.getByText('Fahrräder: noch 0 von 4')).toBeVisible();
  await page.getByText(`Tourenrad ${tag}`).first().click();
  await expectToast(page, /Aus „Fahrräder“ darfst du hier höchstens 4 Artikel anmelden/);
  await shot(page, 'limit-reached');
});

test('the team follows the numbers of the set-up plan to the items', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Setup');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/products`);
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await shot(page, 'items-list');
  await page.getByRole('menuitem', { name: 'Aufbau planen' }).click();
  await expect(page.getByRole('heading', { name: 'Aufbau planen' })).toBeVisible();
  await shot(page, 'setup');
  await page.getByRole('tab', { name: /^Insgesamt abgegeben/ }).click();
  await expect(page).toHaveURL(/count=accepted/);
  await expect(
    page.getByRole('tab', { name: /^Insgesamt abgegeben/, selected: true })
  ).toBeVisible();
  const link = page.getByRole('link', { name: /Artikel ansehen/ }).first();
  const count = Number(/: (\d+) Artikel/.exec((await link.getAttribute('aria-label'))!)![1]);
  await link.click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Insgesamt abgegebene Artikel' })
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: `Alle ${count}` })).toBeVisible();
  await shot(page, 'setup-filtered');
  await page.getByRole('button', { name: 'Filter löschen' }).click();
  await expect(page.getByText('Insgesamt abgegebene Artikel')).toBeHidden();
});
