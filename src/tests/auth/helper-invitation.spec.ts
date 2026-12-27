import { expect, test, type Page } from '@playwright/test';
import {
  ORGANIZER,
  OTHER_BUYER,
  createShowcase,
  completeProfile,
  expectToast,
  login,
  loginAs,
} from '../helpers/features';
import { runBackend } from '../utils';

/**
 * Helping without selling (#471): from the link of the invitation to the team view, without
 * fees or a seller number, and what the helper may do there (#481).
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

const details = (page: Page) => page.getByRole('dialog');

test('an invited helper joins without selling and sees only what they may do', async ({
  page,
}, testInfo) => {
  const { eventId, title } = createShowcase(testInfo, 'HelperOnly');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/sellers`);
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Per E-Mail einladen' }).click();
  await details(page).getByLabel('E-Mail-Adresse').fill(OTHER_BUYER);
  await details(page)
    .getByRole('radio', { name: /^Helfer/ })
    .click();
  await details(page).getByRole('button', { name: 'Einladung senden' }).click();
  await expectToast(page, `Einladung an ${OTHER_BUYER} verschickt`);

  // The link of the mail leads to the team view
  const token = runBackend<string>('eventInvitations.newTokenForE2E', {
    eventId,
    email: OTHER_BUYER,
  });
  const helper = await loginAs(page, OTHER_BUYER);
  await helper.goto(`/invite/${token}`);
  await expect(helper.getByRole('heading', { name: title })).toBeVisible();
  await helper.getByRole('button', { name: 'Einladung annehmen' }).click();
  const dialog = helper.getByRole('dialog', { name: 'Beim Helfen mitmachen' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Provision|Bedingungen|Telefon/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Ich helfe mit' }).click();
  await helper.waitForURL(`**/events/view/${eventId}`);
  await expect(helper.getByText('Du hilfst hier mit')).toBeVisible();

  // The team sees a helper without a number, money or items
  await page.getByPlaceholder('Name, E-Mail oder Nummer').fill(OTHER_BUYER);
  const row = page.getByRole('row').filter({ hasText: OTHER_BUYER });
  await expect(row).toContainText('Helfer');
  await expect(row).not.toContainText(/Nr\.|€/);
  await row.click();
  await expect(page.getByText('Hilft mit, verkauft nicht')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Abrechnung' })).toHaveCount(0);

  // Only the cash desk from now on
  await page.getByRole('button', { name: /^Weitere Aktionen für/ }).click();
  await page.getByRole('menuitem', { name: 'Helfer-Rechte ändern' }).click();
  const rights = page.getByRole('alertdialog').or(page.getByRole('dialog')).last();
  for (const right of ['Warenannahme', 'Rückgabe', 'Abrechnung', 'Kassensturz', 'Verkäuferdaten']) {
    await rights.getByRole('checkbox', { name: new RegExp(`^${right}`) }).click();
  }
  await rights.getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, /^Rechte von .* gespeichert/);
  await expect(helper.getByText('Deine Aufgaben: Kasse.')).toBeVisible();
  const steps = helper.getByRole('navigation', { name: 'So läuft dein Basar' });
  await expect(steps.getByRole('link', { name: /An der Kasse verkaufen/ })).toBeVisible();
  await expect(steps.getByRole('link', { name: /Artikel annehmen|Werbung|Abrechnen/ })).toHaveCount(
    0
  );
  await helper.goto(`/events/view/${eventId}/sellers`);
  await expect(helper.getByRole('heading', { name: 'Verkäufer & Helfer' })).toBeVisible();
  await expect(helper.getByRole('button', { name: 'Drucken' })).toBeVisible();
  await expect(helper.getByRole('button', { name: 'Hinzufügen', exact: true })).toHaveCount(0);

  // Selling is a second step, the normal way: the number comes with it
  await helper.goto(`/public-events/${eventId}`);
  await expect(helper.getByText('Du hilfst hier').first()).toBeVisible();
  await helper.getByRole('button', { name: 'Als Verkäufer anmelden' }).first().click();
  await (await completeProfile(helper.getByRole('dialog'))).click();
  await expect(helper.getByText(/^Anmeldung erfolgreich!/)).toBeVisible();
  await page.goto(`/events/view/${eventId}/sellers`);
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: OTHER_BUYER })
      .getByText(/^Nr\. \d+$/)
  ).toBeVisible();
});

test('a seller without an account goes on with their own', async ({ page }, testInfo) => {
  const { eventId, walkInId, title } = createShowcase(testInfo, 'EigenesKonto');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/sellers/${walkInId}`);
  await page.getByRole('button', { name: 'Weitere Aktionen für Erika Muster' }).click();
  await page.getByRole('menuitem', { name: 'Zu eigenem Konto einladen' }).click();
  await details(page).getByLabel('E-Mail-Adresse').fill(OTHER_BUYER);
  await details(page).getByRole('button', { name: 'Einladung senden' }).click();
  await expectToast(page, `Einladung an ${OTHER_BUYER} verschickt`);

  const token = runBackend<string>('eventInvitations.newTokenForE2E', {
    eventId,
    email: OTHER_BUYER,
  });
  const seller = await loginAs(page, OTHER_BUYER);
  await seller.goto(`/invite/${token}`);
  await expect(seller.getByRole('heading', { name: title })).toBeVisible();
  await expect(seller.getByText(/hier schon als Verkäufer erfasst/)).toBeVisible();
  await seller.getByRole('button', { name: 'Einladung annehmen' }).click();
  await (await completeProfile(seller.getByRole('dialog'))).click();
  await seller.waitForURL(`**/public-events/${eventId}`);
  await expect(seller.getByText('Du verkaufst hier').first()).toBeVisible();

  // The items recorded at the table are theirs now, and nobody is listed twice
  await seller.goto(`/my-products?event=${eventId}`);
  await expect(seller.getByText('Faltrad Brompton M6L').first()).toBeVisible();
  await page.goto(`/events/view/${eventId}/sellers`);
  const row = page.getByRole('row').filter({ hasText: OTHER_BUYER });
  await expect(row).toContainText('Nr. 4');
  await expect(row.getByText('Ohne Konto')).toHaveCount(0);
  await expect(page.getByText('Erika Muster')).toHaveCount(0);
});
