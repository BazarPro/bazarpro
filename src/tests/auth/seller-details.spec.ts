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
 * The page of a seller (#432), opened from the list or by a label (#434), with the notes of
 * the team (#435), and one fee group for several sellers (#443).
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

const dialog = (page: Page) => page.getByRole('dialog');
const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });

test('the page of a seller, by the list and by a label, and the notes', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Details');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/sellers`);

  // The search is still there after coming back
  const search = page.getByPlaceholder('Name, E-Mail oder Nummer');
  await search.fill('Demo Seller');
  const row = page.getByRole('row', { name: /Demo Seller/ });
  await row.click();
  await expect(page).toHaveURL(/\/sellers\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: 'Demo Seller', level: 1 })).toBeVisible();
  // The way back is written out
  const trail = page.getByRole('navigation', { name: 'Du bist hier' });
  await expect(trail.getByRole('link', { name: 'Verkäufer & Helfer' })).toBeVisible();
  await tab(page, /Infos & Notizen/).click();
  await expect(page.getByRole('heading', { name: 'Teilnahme' })).toBeVisible();

  // Both notes, one for the team and one for the seller
  await page.getByRole('button', { name: 'Interne Notiz hinzufügen' }).click();
  await page.keyboard.type('Kiste steht im Nebenraum');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, 'Gespeichert');
  await page.getByRole('button', { name: 'Hinweis hinzufügen' }).click();
  await page.keyboard.type('Bitte die blaue Box mitnehmen');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: 'Hinweis bearbeiten' })).toBeVisible();
  // Read at the table, too
  await tab(page, /Abrechnung/).click();
  await expect(page.getByText('Kiste steht im Nebenraum')).toBeVisible();

  await page.goBack();
  await expect(search).toHaveValue('Demo Seller');
  await expect(row.getByRole('img', { name: 'Notiz vorhanden' })).toBeVisible();

  await row.getByRole('link', { name: 'Demo Seller' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Demo Seller', level: 1 })).toBeVisible();

  // Any label leads to its seller; one of no item here says so
  await page.goto(`/events/view/${showcase.eventId}/sellers`);
  await page.getByRole('button', { name: 'Verkäufer finden' }).click();
  const code = dialog(page).getByRole('textbox', { name: 'Manuell' });
  await code.fill('00000000-0000-4000-8000-000000000000');
  await code.press('Enter');
  await expectToast(page, /gehört zu niemandem bei diesem Basar/);
  await code.fill(showcase.products.trekking);
  await code.press('Enter');
  await expect(page.getByRole('heading', { name: 'Demo Seller', level: 1 })).toBeVisible();
  await expect(dialog(page)).toBeHidden();

  // The seller finds the one in the mailbox, never the other
  const seller = await loginAs(page, SELLER);
  // The first bazaar is open right away, which already counts as read
  await seller.goto('/my-bazaars');
  await seller.getByRole('link', { name: new RegExp(showcase.title) }).click();
  await expect(seller.getByText('Bitte die blaue Box mitnehmen')).toBeVisible();
  await expect(seller.getByText('Kiste steht im Nebenraum')).toHaveCount(0);
});

test('the list stays where it was on a phone', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Scroll');
  await page.setViewportSize({ width: 390, height: 500 });
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/sellers`);
  const name = page.getByRole('link', { name: 'Demo Seller' }).filter({ visible: true });
  await name.evaluate((link) => link.scrollIntoView({ block: 'center' }));
  const position = () => page.evaluate(() => Math.round(window.scrollY));
  const before = await position();
  expect(before).toBeGreaterThan(0);
  // Not click(): Playwright would scroll itself
  await name.press('Enter');
  await expect(page.getByRole('heading', { name: 'Demo Seller', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Zurück', exact: true }).click();
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport();
  expect(await position()).toBeGreaterThan(0);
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
  await dialog(page).getByLabel('Neue Gebührengruppe').selectOption({ index: 1 });
  await dialog(page)
    .getByRole('button', { name: /Person(en)? ändern/ })
    .click();
  await expect(dialog(page).getByText(/Person(en)? geändert/)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Fertig' }).click();
  await expect(page.getByRole('row', { name: /Demo Seller.*Vereinsmitglieder/ })).toBeVisible();
});
