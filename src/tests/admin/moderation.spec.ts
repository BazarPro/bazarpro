import { test, expect, type Page } from '@playwright/test';
import { isOverview, runBackend } from '../utils';
import { BUYER, SELLER, createShowcase, expectToast, login, loginAs } from '../helpers/features';

/**
 * Platform moderation: admins manage foreign events like an organizer, users report
 * content, admins decide with a reason and every decision lands in the log. Each test
 * works on its own showcase event, so the shared seed data stays untouched.
 */

const ADMIN = 'admin@bazarpro.de';
const NEW_PASSWORD = 'Testpassword1!';

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
  runBackend('featureFlags.set', { key: 'is_registration_enabled', value: true });
});

test.describe.configure({ timeout: 120_000 });

test('admin manages a foreign event with organizer rights', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Admin Manage');
  await login(page, ADMIN);

  await page.goto('/admin/events');
  await page.getByPlaceholder('Titel, Ort oder Veranstalter').fill(showcase.title);
  await page.getByRole('link', { name: showcase.title }).click();
  await expect(page.getByTestId('admin-event-banner')).toBeVisible();

  // Used to crash with "Not authorized" for admins
  await page.goto(`/events/view/${showcase.eventId}/products`);
  await expect(page.getByRole('heading', { name: 'Artikel', exact: true })).toBeVisible();
  await expect(page.getByText('Trekkingrad Cube Touring').first()).toBeVisible();

  await page.goto(`/events/view/${showcase.eventId}/settings`);
  await expect(page.getByLabel('Titel des Basars *')).toHaveValue(showcase.title);
});

test('reported item is hidden with a reason and restored', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Report Item');
  const productPath = `/products/view/${showcase.products.mtb}`;

  // A buyer reports the item
  const buyer = await loginAs(page, BUYER);
  await buyer.goto(productPath);
  await buyer.getByTestId('report-product').click();
  await buyer.getByText('Betrug oder Fälschung').click();
  await buyer.locator('#report-details').fill('Rahmennummer passt nicht, vermutlich gestohlen.');
  await buyer.getByRole('button', { name: 'Meldung senden' }).click();
  await expectToast(buyer, 'Danke für deine Meldung');

  // The admin hides it from the report
  await login(page, ADMIN);
  await page.goto('/admin/reports');
  const report = page.getByTestId('admin-report').filter({ hasText: 'vermutlich gestohlen' });
  await expect(report).toBeVisible();
  await report.getByRole('button', { name: 'Artikel ausblenden' }).click();
  const reason = `Verdacht auf Diebstahl ${showcase.title}`;
  await page.locator('#moderation-reason').fill(reason);
  await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
  await expectToast(page, 'Artikel ausgeblendet');
  await expect(report).toBeHidden();

  // Gone for the buyer, visible with the reason for the seller
  await buyer.reload();
  await expect(buyer.getByText('Artikel nicht gefunden')).toBeVisible();
  const seller = await loginAs(page, SELLER);
  await seller.goto(productPath);
  await expect(seller.getByTestId('moderation-notice')).toContainText(reason);

  // Logged, and the admin can restore it from the product page
  await page.goto('/admin/log');
  await expect(page.getByRole('row').filter({ hasText: reason })).toBeVisible();
  await page.goto(productPath);
  await page
    .getByTestId('admin-moderation-box')
    .getByRole('button', { name: 'Wieder einblenden' })
    .click();
  await expectToast(page, 'Einschränkung aufgehoben');
  await buyer.reload();
  await expect(buyer.getByRole('heading', { name: /Mountainbike Scott/ })).toBeVisible();

  await buyer.context().close();
  await seller.context().close();
});

test('anonymous visitors report events with an email address', async ({
  page,
  browser,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Report Event');

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`/public-events/${showcase.eventId}`);
  await visitor.getByTestId('report-event').click();
  await visitor.getByText('Spam oder Werbung').click();
  await visitor.locator('#report-details').fill(`Nur Werbung ${showcase.title}`);
  await expect(visitor.getByRole('button', { name: 'Meldung senden' })).toBeDisabled();
  await visitor.locator('#report-email').fill('finder@example.org');
  await visitor.getByRole('button', { name: 'Meldung senden' }).click();
  await expectToast(visitor, 'Danke für deine Meldung');
  await context.close();

  await login(page, ADMIN);
  await page.goto('/admin/reports');
  const report = page.getByTestId('admin-report').filter({ hasText: showcase.title });
  await expect(report).toContainText('finder@example.org');
  await report.getByRole('button', { name: 'Kein Verstoß' }).click();
  await page.locator('#moderation-reason').fill('Keine Werbung erkennbar');
  await page.getByRole('button', { name: 'Abweisen' }).click();
  await expectToast(page, 'Meldung abgewiesen');

  await page.getByRole('tab', { name: 'Abgewiesen' }).click();
  await expect(page.getByTestId('admin-report').filter({ hasText: showcase.title })).toContainText(
    'Keine Werbung erkennbar'
  );
});

test('admin deletes a question and blocks an event', async ({ page, browser }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Block Event');
  await login(page, ADMIN);

  // Showcase questions are on the trekking bike
  // Moderation tools only appear in the administrator role
  await page.goto(`/products/view/${showcase.products.trekking}`);
  await expect(page.getByRole('button', { name: 'Frage moderieren' })).toHaveCount(0);
  await page
    .getByTestId('product-role-switch')
    .getByRole('button', { name: 'Admin', exact: true })
    .click();
  await expect(page.getByTestId('admin-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Frage moderieren' }).first().click();
  await page.locator('#moderation-reason').fill(`Beleidigender Inhalt ${showcase.title}`);
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expectToast(page, 'Frage gelöscht');

  await page.goto('/admin/events');
  await page.getByPlaceholder('Titel, Ort oder Veranstalter').fill(showcase.title);
  await page.getByRole('button', { name: 'Weitere Aktionen' }).first().click();
  await page.getByRole('menuitem', { name: 'Sperren' }).click();
  await page.locator('#moderation-reason').fill(`Gefälschte Veranstaltung ${showcase.title}`);
  await page.getByRole('button', { name: 'Sperren', exact: true }).click();
  await expectToast(page, 'Basar gesperrt');
  await expect(
    page.getByText(`Gesperrt: Gefälschte Veranstaltung ${showcase.title}`)
  ).toBeVisible();

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`/public-events/${showcase.eventId}`);
  await expect(visitor.getByText('Basar nicht gefunden.')).toBeVisible();
  await context.close();

  await page.goto('/admin/log');
  await expect(
    page.getByRole('row').filter({ hasText: `Beleidigender Inhalt ${showcase.title}` })
  ).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: `Gefälschte Veranstaltung ${showcase.title}` })
  ).toBeVisible();
});

test('a ban hides the questions of the account, lifting it shows them again', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Ban');
  const productPath = `/products/view/${showcase.products.trekking}`;
  const { email, page: spammer } = await registerAccount(page, 'ban');
  const question = `Ruf mich an ${showcase.title}`;

  await spammer.goto(productPath);
  const input = spammer.getByPlaceholder(/Deine Frage an den Verkäufer/);
  await input.fill(`${question} 0171 1234567`);
  await expect(spammer.getByText(/Lass Telefonnummern/)).toBeVisible();
  await input.fill(question);
  await expect(spammer.getByText(/Lass Telefonnummern/)).toBeHidden();
  await spammer.getByRole('button', { name: 'Frage stellen' }).click();
  await expect(spammer.getByText(question)).toBeVisible();

  await login(page, ADMIN);
  await page.goto('/admin/users');
  await page.getByPlaceholder('Name, E-Mail oder Telefon').fill(email);
  await page.getByRole('button', { name: 'Details' }).or(page.getByText(email)).first().click();
  await page.getByRole('button', { name: 'Konto sperren' }).click();
  await page.locator('#moderation-reason').fill(`Werbung ${showcase.title}`);
  await expect(page.getByLabel('Artikel und Fragen dieses Kontos ausblenden')).toBeChecked();
  await page.getByRole('button', { name: 'Sperren', exact: true }).click();
  await expectToast(page, 'Nutzer gesperrt');

  const buyer = await loginAs(page, BUYER);
  await buyer.goto(productPath);
  await expect(buyer.getByPlaceholder(/Deine Frage an den Verkäufer/)).toBeVisible();
  await expect(buyer.getByText(question)).toHaveCount(0);

  // Asking for a new password answers as for every account: only its owner learns of the ban
  await spammer.goto('/login');
  await spammer.getByRole('button', { name: 'Passwort vergessen?' }).click();
  await spammer.locator('#resetEmail').fill(email);
  await spammer.getByRole('button', { name: 'Code anfordern' }).click();
  await expect(spammer.locator('#resetCode')).toBeVisible();
  await expect(spammer.getByText(/gesperrt/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Konto entsperren' }).click();
  await expect(page.getByText(/wieder sichtbar: .*1 Frage\./)).toBeVisible();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Konto entsperren' }).click();
  await expectToast(page, 'Konto entsperrt');
  await buyer.reload();
  await expect(buyer.getByText(question)).toBeVisible();

  await buyer.context().close();
  await spammer.context().close();
});

test('a violation can be closed without hiding the item', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Otherwise');
  const productPath = `/products/view/${showcase.products.city}`;
  const buyer = await loginAs(page, BUYER);
  await buyer.goto(productPath);
  await buyer.getByTestId('report-product').click();
  await buyer.getByText('Betrug oder Fälschung').click();
  await buyer.locator('#report-details').fill(`Falsche Angabe ${showcase.title}`);
  await buyer.getByRole('button', { name: 'Meldung senden' }).click();
  await expectToast(buyer, 'Danke für deine Meldung');

  await login(page, ADMIN);
  await page.goto('/admin/reports');
  const report = page.getByTestId('admin-report').filter({ hasText: showcase.title });
  await report.getByRole('button', { name: 'Verstoß, anders gelöst' }).click();
  await page.locator('#moderation-reason').fill('Verkäufer angeschrieben');
  await page
    .getByLabel('Text an die meldende Person (freiwillig)')
    .fill('Die Angabe ist jetzt richtig.');
  await page.getByRole('button', { name: 'Abschließen', exact: true }).click();
  await expectToast(page, 'Meldung erledigt');
  await page.getByRole('tab', { name: 'Erledigt' }).click();
  await expect(report).toContainText('Verkäufer angeschrieben');
  await expect(report).toContainText('Die Angabe ist jetzt richtig.');

  await buyer.reload();
  await expect(buyer.getByTestId('report-product')).toBeVisible();
  await buyer.context().close();
});

/** A fresh account in its own browser, so that banning it disturbs no other test. */
async function registerAccount(page: Page, name: string) {
  const email = `e2e-${name}-${Date.now()}@bazarpro.de`;
  const context = await page.context().browser()!.newContext();
  const other = await context.newPage();
  await other.goto('/register');
  await other.getByTestId('register-emailfield').fill(email);
  await other.getByTestId('register-password').fill(NEW_PASSWORD);
  await other.getByTestId('register-button-submit').click();
  await expect(other.getByTestId('form-email-verification')).toBeVisible();
  runBackend('users.confirmEmailForE2E', { email });
  await other.goto('/login');
  await other.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(email);
  await other.getByRole('textbox', { name: 'Passwort' }).fill(NEW_PASSWORD);
  await other.getByTestId('button-login-submit').click();
  await other.waitForURL(isOverview);
  return { email, page: other };
}
