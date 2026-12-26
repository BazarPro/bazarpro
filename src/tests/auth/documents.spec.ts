import { test, expect, type Locator, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import { BUYER, ORGANIZER, SELLER, createShowcase, expectToast, login } from '../helpers/features';

/**
 * Files of the organizer: documents on the page of the bazaar (#444) and attachments of a
 * message to the sellers (#425), each only for those who may see them.
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'),
});
const PNG = {
  name: 'lageplan.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  ),
};

const choose = (scope: Page | Locator, ...files: (typeof PNG)[]) =>
  scope.getByLabel('Dateien auswählen').and(scope.locator('input')).setInputFiles(files);

/** What opening the address gives this browser; a page of its own would save the file */
const statusOf = async (page: Page, href: string) => (await page.request.get(href)).status();

test('documents of the bazaar page: added, sorted, opened by visitors, removed', async ({
  page,
  browser,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Documents');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/settings`);
  await expect(page.getByRole('heading', { name: 'Dokumente' })).toBeVisible();

  // Only named like a PDF: refused with a reason, the others stay
  await choose(page, pdf('Regeln_Verkauf.pdf'), PNG, {
    ...pdf('falsch.pdf'),
    buffer: Buffer.from('<html><script>alert(1)</script></html>'),
  });
  await expect(page.getByRole('alert')).toContainText('„falsch.pdf“:');
  await expect(page.getByLabel('Titel der Datei 1')).toHaveValue('Regeln Verkauf');
  await page.getByLabel('Titel der Datei 2').fill('Lageplan der Halle');
  await page.getByRole('button', { name: '„Lageplan der Halle“ nach oben' }).click();
  await expect(page.getByLabel('Titel der Datei 1')).toHaveValue('Lageplan der Halle');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: 'Speichern' })).toBeHidden();

  // A visitor without an account
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/public-events/${showcase.eventId}`);
  const files = visitor.getByRole('heading', { name: 'Dokumente' }).locator('..').getByRole('link');
  await expect(files).toHaveCount(2);
  await expect(files.first()).toContainText('Lageplan der Halle');
  await expect(files.last()).toContainText('PDF');
  const [download] = await Promise.all([visitor.waitForEvent('download'), files.last().click()]);
  expect(download.suggestedFilename()).toBe('Regeln Verkauf.pdf');

  const old = (await files.last().getAttribute('href'))!;
  expect(await statusOf(visitor, old)).toBe(200);
  await page.getByRole('button', { name: '„Regeln Verkauf“ entfernen' }).click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  // Without a reload, and the old address leads nowhere, for the team neither
  await expect(files).toHaveCount(1);
  expect(await statusOf(visitor, old)).toBe(404);
  expect(await statusOf(page, old)).toBe(404);
});

test('a message with a file: previewed, sent, opened by its recipients only', async ({
  page,
  browser,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Attachments');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/sellers`);
  await page.getByRole('button', { name: 'Nachricht an Verkäufer' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Betreff').fill('Aufbau am Samstag');
  await dialog
    .getByLabel('Nachricht', { exact: true })
    .fill('Im Anhang findet ihr den Aufbauplan.');
  await choose(dialog, pdf('Aufbauplan.pdf'));
  await dialog.getByRole('button', { name: 'Vorschau' }).click();
  await expect(dialog.getByRole('button', { name: /^Aufbauplan/ })).toBeVisible();
  await dialog.getByRole('button', { name: /^An \d+ Verkäufer senden$/ }).click();
  await expectToast(page, /^Nachricht an \d+ Verkäufer verschickt/);

  // On the page of the bazaar, for the seller
  const seller = await (await browser.newContext()).newPage();
  await login(seller, SELLER);
  const messages = seller.waitForResponse('**/api/query/broadcasts.listEventBroadcasts');
  await seller.goto(`/public-events/${showcase.eventId}`);
  const [message] = (await (await messages).json()).value as { _id: string }[];
  const file = seller.getByRole('link', { name: /^Aufbauplan/ });
  await expect(file).toBeVisible();
  const href = (await file.getAttribute('href'))!;
  expect(await statusOf(seller, href)).toBe(200);

  // From the mail without being signed in: the login leads back to the message
  const mail = await (await browser.newContext()).newPage();
  expect(await statusOf(mail, href)).toBe(404);
  await mail.goto(`/messages/${message._id}`);
  await mail.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(SELLER);
  await mail.getByRole('textbox', { name: 'Passwort' }).fill('123456');
  await mail.getByTestId('button-login-submit').click();
  await mail.waitForURL(`**/messages/${message._id}`);
  await expect(mail.getByText('Im Anhang findet ihr den Aufbauplan.')).toBeVisible();
  const [download] = await Promise.all([
    mail.waitForEvent('download'),
    mail.getByRole('link', { name: /^Aufbauplan/ }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Aufbauplan.pdf');

  // Somebody who does not sell here
  const other = await (await browser.newContext()).newPage();
  await login(other, BUYER);
  expect(await statusOf(other, href)).toBe(404);
  await other.goto(`/messages/${message._id}`);
  await expect(other.getByText('Diese Nachricht ist hier nicht zu sehen')).toBeVisible();
});
