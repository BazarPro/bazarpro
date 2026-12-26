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
 * The seller details over the seller list (#432), opened by a label (#434), with the notes of
 * the team (#435), and one fee group for several sellers (#443).
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

const details = (page: Page) => page.getByRole('dialog');

test('details of a seller, by the list and by a label, and the notes', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Details');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/sellers`);

  // The search stays when the details close
  const search = page.getByPlaceholder('Name, E-Mail oder Nummer');
  await search.fill('Demo Seller');
  const row = page.getByRole('row', { name: /Demo Seller/ });
  await row.click();
  await expect(page).toHaveURL(/[?&]seller=/);
  await expect(details(page).getByRole('heading', { name: 'Demo Seller' })).toBeVisible();
  await expect(details(page).getByRole('heading', { name: 'Teilnahme' })).toBeVisible();
  const payout = details(page).getByText('Auszahlung', { exact: true }).locator('xpath=..');
  const amount = await payout.locator('dd').innerText();

  // Both notes, one for the team and one for the seller
  await details(page).getByRole('button', { name: 'Interne Notiz hinzufügen' }).click();
  await page.keyboard.type('Kiste steht im Nebenraum');
  await details(page).getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, 'Gespeichert');
  await details(page).getByRole('button', { name: 'Hinweis hinzufügen' }).click();
  await page.keyboard.type('Bitte die blaue Box mitnehmen');
  await details(page).getByRole('button', { name: 'Speichern' }).click();
  await expect(details(page).getByRole('button', { name: 'Hinweis bearbeiten' })).toBeVisible();

  await page.goBack();
  await expect(details(page)).toBeHidden();
  await expect(search).toHaveValue('Demo Seller');
  await expect(row.getByRole('img', { name: 'Notiz vorhanden' })).toBeVisible();

  // The settlement has the same amount
  await row.getByRole('button', { name: 'Demo Seller' }).press('Enter');
  await details(page).getByRole('link', { name: 'Abrechnung öffnen' }).click();
  await expect(page).toHaveURL(/vendor=.*mode=payout/);
  await expect(page.getByText(amount).first()).toBeVisible();
  await expect(page.getByText('Kiste steht im Nebenraum')).toBeVisible();

  // Any label leads to its seller; one of no item here says so
  await page.goto(`/events/view/${showcase.eventId}/sellers`);
  await page.getByRole('button', { name: 'Verkäufer finden' }).click();
  const code = details(page).getByRole('textbox', { name: 'Manuell' });
  await code.fill('00000000-0000-4000-8000-000000000000');
  await code.press('Enter');
  await expectToast(page, /gehört zu niemandem bei diesem Basar/);
  await code.fill(showcase.products.trekking);
  await code.press('Enter');
  await expect(details(page).getByRole('heading', { name: 'Demo Seller' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details(page)).toBeHidden();

  // The seller reads the one, never the other
  const seller = await loginAs(page, SELLER);
  await seller.goto(`/public-events/${showcase.eventId}`);
  await expect(seller.getByText('Bitte die blaue Box mitnehmen')).toBeVisible();
  await expect(seller.getByText('Kiste steht im Nebenraum')).toHaveCount(0);
});

test('the list stays where it was on a phone', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Scroll');
  await page.setViewportSize({ width: 390, height: 500 });
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/sellers`);
  const name = page.getByRole('button', { name: 'Demo Seller' }).filter({ visible: true });
  await name.evaluate((button) => button.scrollIntoView({ block: 'center' }));
  const position = () => page.evaluate(() => Math.round(window.scrollY));
  const before = await position();
  expect(before).toBeGreaterThan(0);
  // Not click(): Playwright would scroll itself
  await name.press('Enter');
  await expect(details(page)).toBeVisible();
  await details(page).getByRole('button', { name: 'Details schließen' }).click();
  await expect(details(page)).toBeHidden();
  expect(await position()).toBe(before);
  await expect(name).toBeFocused();
});

test('one fee group for several sellers', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Assign');
  // The showcase runs already: only the platform admin may still change its fees
  await login(page, 'admin@bazarpro.de');
  await page.goto(`/events/view/${showcase.eventId}/settings?tab=fees`);
  await page.getByRole('button', { name: 'Gebührengruppe hinzufügen' }).click();
  await page.getByLabel('Name der Gruppe').fill('Vereinsmitglieder');
  await page.getByLabel('Provision', { exact: true }).last().fill('5');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, 'Basar gespeichert');

  await page.goto(`/events/view/${showcase.eventId}/sellers`);
  await page.getByRole('button', { name: 'Auswählen', exact: true }).click();
  await page.getByRole('button', { name: 'Alle Treffer auswählen' }).click();
  const total = await page.getByRole('checkbox', { checked: true }).count();
  expect(total).toBeGreaterThan(1);
  // A filter does not change the selection, only what shows of it
  await page.getByPlaceholder('Name, E-Mail oder Nummer').fill('Demo Seller');
  await expect(page.getByText(`davon ${total - 1} nicht in der Liste`)).toBeVisible();
  await page.getByRole('button', { name: 'Gebührengruppe zuordnen' }).click();
  await details(page).getByLabel('Neue Gebührengruppe').selectOption({ index: 1 });
  await details(page)
    .getByRole('button', { name: /Person(en)? ändern/ })
    .click();
  await expect(details(page).getByText(/Person(en)? geändert/)).toBeVisible();
  await details(page).getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('row', { name: /Demo Seller.*Vereinsmitglieder/ })).toBeVisible();
});
