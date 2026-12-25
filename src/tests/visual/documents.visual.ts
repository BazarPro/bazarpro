import type { Page } from '@playwright/test';
import {
  test,
  expect,
  snap,
  login,
  bazaarPath,
  eventId,
  USERS,
  KIDS_BAZAAR,
  SKI_BAZAAR,
} from './fixtures';
import { VISUAL_NOW } from './clock';

/**
 * Files of the organizer: documents of a bazaar and attachments of messages. Answers are
 * changed in this browser only, uploads never reach the database the other tests share.
 */

const DOCUMENTS = [
  { _id: 'd1', title: 'Flyer', contentType: 'application/pdf', size: 1_340_000 },
  {
    _id: 'd2',
    title: 'Regeln für Verkäufer und Hinweise zur Etikettierung der Artikel',
    contentType: 'application/pdf',
    size: 214_000,
  },
  { _id: 'd3', title: 'Anfahrt und Parkplätze', contentType: 'image/webp', size: 480_000 },
];

async function withDocuments(page: Page, query: string) {
  await page.route(`**/api/query/${query}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { ...body, value: { ...body.value, documents: DOCUMENTS } },
    });
  });
}

test('documents on the page of a bazaar', async ({ page }) => {
  await withDocuments(page, 'events.getPublicEventForViewer');
  await page.goto(`/public-events/${eventId(SKI_BAZAAR)}`);
  const section = page.getByRole('heading', { name: 'Dokumente' });
  await expect(section).toBeVisible();
  await snap(page, 'documents-bazaar-page');
});

test('documents in the settings of a bazaar', async ({ page }) => {
  await withDocuments(page, 'events.getEvent');
  await login(page, USERS.skiOrganizer, 'organizer');
  await page.goto(`${await bazaarPath(page, SKI_BAZAAR)}/settings`);
  await expect(page.getByLabel('Titel der Datei 3')).toHaveValue(DOCUMENTS[2].title);
  await snap(page, 'documents-settings');
});

test('a message with files', async ({ page }) => {
  await page.route('**/api/documents', (route) =>
    route.fulfill({ json: { fileId: 'f1', contentType: 'application/pdf', size: 1_340_000 } })
  );
  await login(page, USERS.organizer, 'organizer');
  await page.goto(`${await bazaarPath(page, KIDS_BAZAAR)}/sellers`);
  await page.getByRole('button', { name: 'Nachricht an Verkäufer' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Betreff').fill('Aufbau am Samstag');
  await dialog
    .getByLabel('Nachricht', { exact: true })
    .fill('Hallo zusammen,\n\nim Anhang findet ihr den Aufbauplan. Bitte seid um 8 Uhr da.');
  await dialog
    .locator('input[type=file]')
    .first()
    .setInputFiles([
      { name: 'Aufbauplan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') },
      { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') },
    ]);
  await expect(dialog.getByRole('alert')).toContainText('logo.svg');
  await dialog.getByRole('alert').scrollIntoViewIfNeeded();
  await snap(page, 'documents-message', { viewport: true });
  await dialog.getByRole('button', { name: 'Vorschau' }).click();
  await snap(page, 'documents-message-preview', { viewport: true });
});

test('the message the mail leads to', async ({ page }) => {
  const message = {
    _id: 'm1',
    eventId: eventId(KIDS_BAZAAR),
    eventTitle: KIDS_BAZAAR,
    subject: 'Aufbau am Samstag',
    body: 'Hallo zusammen,\n\nim Anhang findet ihr den Aufbauplan. Bitte seid um 8 Uhr da.',
    important: true,
    createdAt: VISUAL_NOW,
    attachments: DOCUMENTS.slice(1),
  };
  await page.route('**/api/query/broadcasts.getMessage', (route) =>
    route.fulfill({ json: { value: message, topics: [] } })
  );
  await login(page, USERS.seller);
  await page.goto('/messages/m1');
  await expect(page.getByText('im Anhang findet ihr den Aufbauplan')).toBeVisible();
  await snap(page, 'documents-message-page');
});

test('a message for somebody else', async ({ page }) => {
  await login(page, USERS.buyer);
  await page.goto('/messages/00000000-0000-4000-8000-000000000009');
  await expect(page.getByText('Diese Nachricht ist hier nicht zu sehen')).toBeVisible();
  await snap(page, 'documents-message-missing');
});
