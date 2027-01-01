import { test, expect, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import {
  BUYER,
  RETURN_SELLER,
  SELLER,
  createShowcase,
  expectToast,
  login,
  loginAs,
} from '../helpers/features';

/**
 * What a seller can change about an item: its bazaars alone (#465), what stays open after the
 * hand-in (#482), and accepting a price offer at another price (#494).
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
    ['laptop-dark', 1280, 800],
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
    await page.screenshot({
      path: `${dir}/${name}-${variant}.png`,
      // Dialogs are fixed: only what the screen shows
      fullPage: (await page.getByRole('dialog').or(page.getByRole('alertdialog')).count()) === 0,
    });
  }
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  if (before) await page.setViewportSize(before);
}

test('a changed bazaar alone can be saved and is not lost by leaving', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Tick');
  await login(page, SELLER);
  await page.goto('/my-products');
  await page.goto(`/products/edit/${showcase.products.city}`);
  const save = page.getByRole('button', { name: 'Änderungen speichern' });
  const bazaar = page.getByRole('checkbox', { name: new RegExp(showcase.title) });
  // The dev server loads the page for the first time
  await expect(bazaar).toBeChecked({ timeout: 20_000 });
  // Nothing to save yet: no button that does nothing
  await expect(save).toHaveCount(0);

  await bazaar.click();
  await expect(save).toBeEnabled();
  await shot(page, 'edit-tick');

  // The browser's back button asks, and so does the menu
  const question = page.getByRole('alertdialog', { name: 'Ohne Speichern verlassen?' });
  await page.goBack();
  await expect(question).toBeVisible();
  await shot(page, 'edit-leave');
  await question.getByRole('button', { name: 'Abbrechen' }).click();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: /^Meine Artikel/ })
    .click();
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page).toHaveURL(new RegExp(showcase.products.city));

  await save.click();
  await expectToast(page, 'Artikel erfolgreich aktualisiert');
  await expect(page).toHaveURL(/\/my-products$/);
  await page.goto(`/products/view/${showcase.products.city}`);
  await expect(page.getByRole('heading', { name: 'Cityrad Pegasus Solero' })).toBeVisible();
  await expect(page.getByText(showcase.title)).toHaveCount(0);

  // Leaving on purpose goes where the back button leads
  await page.goto('/my-products');
  await page.goto(`/products/edit/${showcase.products.city}`);
  await page.getByLabel('Titel *').fill('Cityrad mit Korb');
  await page.goBack();
  await question.getByRole('button', { name: 'Verlassen' }).click();
  await expect(page).toHaveURL(/\/my-products$/);
});

test('an accepted item keeps description and offers open, the rest is fixed', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const showcase = createShowcase(testInfo, 'Handed');
  await login(page, SELLER);
  await page.goto(`/products/view/${showcase.products.trekking}`);
  // The dev server loads the page for the first time
  await expect(page.getByRole('list', { name: 'Status' })).toContainText('Angenommen', {
    timeout: 20_000,
  });
  await shot(page, 'item-owner');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expect(page.getByLabel('Titel *')).not.toBeEditable();
  await expect(page.getByLabel('Preis (€) *')).not.toBeEditable();
  await expect(page.getByLabel('Rahmennummer')).not.toBeEditable();
  await expect(page.getByRole('checkbox', { name: new RegExp(showcase.title) })).toBeDisabled();
  await expect(page.getByText(/Nicht gefunden\?/)).toHaveCount(0);
  await page.getByLabel('Beschreibung').fill('Neue Reifen aufgezogen.');
  await page.getByLabel('Beschreibung').blur();
  await shot(page, 'edit-handed-in');
  await page.getByRole('button', { name: 'Änderungen speichern' }).click();
  await expectToast(page, 'Artikel erfolgreich aktualisiert');
  await shot(page, 'my-products');
  await page.goto(`/products/view/${showcase.products.trekking}`);
  await expect(page.getByText('Neue Reifen aufgezogen.').first()).toBeVisible();

  // Where the item stands at a glance
  await page.goto('/');
  const card = page.getByRole('article').filter({ hasText: showcase.title });
  // The seller of the tests is at dozens of bazaars by now, each card asks for its own numbers
  await expect(card.getByText('2 von 3 Artikeln angenommen')).toBeVisible({ timeout: 45_000 });
  await card.scrollIntoViewIfNeeded();
  await shot(page, 'overview');

  // A returned item is named in the settlement
  const other = await loginAs(page, RETURN_SELLER);
  await other.goto('/my-sales');
  const group = other.getByRole('region').or(other.locator('section')).filter({
    hasText: showcase.title,
  });
  await expect(group.getByText('Zurück an dich').first()).toBeVisible();
  await expect(group.getByRole('link', { name: 'Laufrad Woom 1' }).first()).toBeVisible();
  await shot(other, 'sales');
  await other.context().close();
});

test('the seller accepts an offer at another price', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Counter');
  const path = `/products/view/${showcase.products.trekking}`;
  await login(page, SELLER);
  await page.goto(path);
  // The dev server loads the page for the first time
  await expect(page.getByText('360,00 €')).toBeVisible({ timeout: 20_000 });
  await shot(page, 'offers');

  // Changing one's mind in the dialog changes nothing
  await page.getByRole('button', { name: 'Ablehnen' }).click();
  const dialog = page.getByRole('alertdialog');
  await shot(page, 'offer-decline');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  await page.getByRole('button', { name: 'Anderer Preis' }).click();
  const confirm = dialog.getByRole('button', { name: 'Zu diesem Preis annehmen' });
  await dialog.getByLabel('Dein Preis (€)').fill('400');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Dein Preis (€)').fill('369,50');
  await shot(page, 'offer-counter');
  await confirm.click();
  await expectToast(page, 'Vorschlag angenommen');
  await expect(page.getByText(/Vorschlag war 360,00 €/)).toBeVisible();
  await shot(page, 'offers-agreed');

  const buyer = await loginAs(page, BUYER);
  await buyer.goto(path);
  await expect(buyer.getByText('369,50 €').first()).toBeVisible();
  await expect(buyer.getByRole('button', { name: 'Zurückziehen' })).toBeVisible();
  await shot(buyer, 'offer-buyer');
  await buyer.context().close();
});
