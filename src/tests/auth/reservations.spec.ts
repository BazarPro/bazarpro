import { test, expect, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import { BUYER, ORGANIZER, createShowcase, login } from '../helpers/features';

/**
 * Reserving items of the public list for pickup (#430): a visitor without an account chooses
 * and confirms, the team packs, the cash desk calls the reservation up by its number.
 */

test.describe.configure({ timeout: 120_000 });

const TREKKING = 'Trekkingrad Cube Touring 28"';
const FOLDING = 'Faltrad Brompton M6L';

/** Chooses items in the public list and sends the form. */
async function reserve(page: Page, eventId: string, titles: string[], email: string) {
  await page.goto(`/public-events/${eventId}/products`);
  for (const title of titles) {
    await page.getByRole('button', { name: `„${title}“ zum Reservieren auswählen` }).click();
  }
  await sendReservation(page, email);
}

/** The form for what is chosen, in the public list. */
async function sendReservation(page: Page, email: string) {
  await page.getByRole('button', { name: 'Reservieren', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Dein Name').fill('Erika Muster');
  await dialog.getByLabel('Deine E-Mail-Adresse').fill(email);
  await dialog.getByRole('button', { name: 'Jetzt reservieren' }).click();
  await expect(dialog.getByRole('heading', { name: /Bestätige noch/ })).toBeVisible();
  await dialog.getByRole('button', { name: 'Alles klar' }).click();
}

/** The link of the mail; tests get none. */
async function confirm(page: Page, eventId: string, email: string) {
  const token = runBackend<string>('seed.reservationToken', { eventId, email });
  await page.goto(`/reservation#${token}`);
  await page.getByRole('button', { name: 'Reservierung bestätigen' }).click();
  await expect(page.getByRole('heading', { name: 'Deine Abholnummer' })).toBeVisible();
}

test('reserved online, packed by the team, picked up at the cash desk', async ({
  page,
  browser,
}, testInfo) => {
  const { eventId, products } = createShowcase(testInfo, 'Reservierung');
  const visitor = await (await browser.newContext()).newPage();
  await reserve(visitor, eventId, [FOLDING], 'erika@example.org');
  // Held at once, for everybody
  await expect(visitor.getByText('Reserviert', { exact: true }).first()).toBeVisible();
  await confirm(visitor, eventId, 'erika@example.org');

  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/reservations`);
  const card = page.getByRole('article', { name: 'Abholnummer 1, Erika Muster' });
  await expect(card).toContainText(FOLDING);
  // The list is shown before it is printed
  await page.getByRole('button', { name: 'Packliste drucken' }).click();
  const printed = page.getByRole('dialog');
  await expect(printed.getByTestId('print-preview')).toContainText('Erika Muster');
  const download = page.waitForEvent('download');
  await printed.getByRole('button', { name: 'PDF herunterladen' }).click();
  expect((await download).suggestedFilename()).toMatch(/^Packliste-.*\.pdf$/);
  await card.getByRole('button', { name: 'Ist gepackt' }).click();
  await expect(page.getByRole('heading', { name: /^Gepackt/ })).toBeVisible();
  await expect(visitor.getByText('Deine Artikel liegen fertig gepackt bereit.')).toBeVisible();

  // Scanned without the reservation, it is not sold by accident
  await page.goto(`/events/view/${eventId}/checkout`);
  await page.getByLabel('Artikel-Code').fill(products.folding);
  await page.getByLabel('Artikel-Code').press('Enter');
  const line = page.getByTestId('checkout-line');
  await expect(line).toContainText('Reserviert für Nr. 1 (Erika Muster)');
  await expect(page.getByLabel(/erhalten/)).toBeDisabled();
  await line.getByRole('button', { name: 'Aus dem Warenkorb' }).click();

  await page.getByRole('button', { name: /Reservierung abrufen/ }).click();
  await page.getByLabel('Abholnummer oder Name').fill('1');
  await page.getByLabel('Abholnummer oder Name').press('Enter');
  await expect(page.getByText('Reservierung 1 · Erika Muster: 1 Artikel')).toBeVisible();
  await expect(line).toContainText('600,00 €');
  await page.getByLabel('600,00 € erhalten').check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await expect(page.getByText(/600,00 €.*verkauft|verkauft.*600,00 €/)).toBeVisible();
  await expect(
    visitor.getByText('Du hast deine Artikel abgeholt.', { exact: false })
  ).toBeVisible();
  await visitor.context().close();
});

test('reserved from the page of the item, where the label leads', async ({ browser }, testInfo) => {
  const { products } = createShowcase(testInfo, 'Artikelseite');
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/products/view/${products.folding}`);
  await visitor.getByRole('button', { name: `„${FOLDING}“ zum Reservieren auswählen` }).click();
  await visitor.getByRole('link', { name: /Zur Auswahl/ }).click();
  await sendReservation(visitor, 'label@example.org');

  await visitor.goto(`/products/view/${products.folding}`);
  await expect(visitor.getByText('Reserviert', { exact: true })).toBeVisible();
  await expect(visitor.getByRole('button', { name: /zum Reservieren auswählen/ })).toHaveCount(0);
  await visitor.context().close();
});

test('an account finds its reservation and the receipt', async ({ page, browser }, testInfo) => {
  const { eventId, title } = createShowcase(testInfo, 'Beleg');
  const buyer = await (await browser.newContext()).newPage();
  await login(buyer, BUYER);
  await reserve(buyer, eventId, [FOLDING], BUYER);

  // Confirmed in the account, without the mail
  await buyer.goto('/my-reservations');
  await buyer.getByRole('link', { name: new RegExp(title) }).click();
  await buyer.getByRole('button', { name: 'Reservierung bestätigen' }).click();
  await expect(buyer.getByRole('heading', { name: 'Deine Abholnummer' })).toBeVisible();

  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/checkout`);
  await page.getByRole('button', { name: /Reservierung abrufen/ }).click();
  await page.getByLabel('Abholnummer oder Name').fill('1');
  await expect(page.getByRole('button', { name: /1 Erika Muster/ })).toBeVisible();
  await page.getByLabel('Abholnummer oder Name').press('Enter');
  await page.getByLabel('600,00 € erhalten').check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();

  await expect(buyer.getByRole('heading', { name: 'Dein Beleg' })).toBeVisible();
  await expect(buyer.getByText(/^Bar bezahlt am/)).toBeVisible();
  const download = buyer.waitForEvent('download');
  await buyer.getByRole('button', { name: 'Beleg als PDF' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await buyer.context().close();
});

test('sold to somebody else on purpose, and cancelled by the person', async ({
  page,
  browser,
}, testInfo) => {
  const { eventId, products } = createShowcase(testInfo, 'Reserviert');
  const visitor = await (await browser.newContext()).newPage();
  await reserve(visitor, eventId, [FOLDING, TREKKING], 'max@example.org');
  await confirm(visitor, eventId, 'max@example.org');

  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/checkout`);
  await page.getByLabel('Artikel-Code').fill(products.folding);
  await page.getByLabel('Artikel-Code').press('Enter');
  const line = page.getByTestId('checkout-line');
  await line.getByRole('button', { name: 'An jemand anderen verkaufen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Trotzdem verkaufen' }).click();
  await expect(line).toContainText('Wird trotz der Reservierung von Erika Muster verkauft');
  await page.getByLabel('600,00 € erhalten').check();
  await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
  await expect(visitor.getByText('Nicht mehr da')).toBeVisible();

  await visitor.getByRole('button', { name: 'Reservierung absagen' }).click();
  await visitor
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Reservierung absagen' })
    .click();
  await expect(visitor.getByText('Du hast diese Reservierung abgesagt.')).toBeVisible();
  // The other item is free for everybody again
  await visitor.goto(`/public-events/${eventId}/products`);
  await expect(
    visitor.getByRole('button', { name: `„${TREKKING}“ zum Reservieren auswählen` })
  ).toBeVisible();
  await visitor.context().close();
});

test('without internet: known reservations are picked up, a later one loses the item', async ({
  page,
  browser,
}, testInfo) => {
  const { eventId, products } = createShowcase(testInfo, 'Reservierung offline');
  const visitor = await (await browser.newContext()).newPage();
  await reserve(visitor, eventId, [TREKKING], 'frueh@example.org');
  await confirm(visitor, eventId, 'frueh@example.org');

  await login(page, ORGANIZER);
  await page.evaluate(() => localStorage.setItem('bazarpro:offline-checkout', '1'));
  await page.goto(`/events/view/${eventId}/checkout`);
  await expect(page.getByText(/Offline bereit/)).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible({ timeout: 15_000 });

  // After the copy was made: the desk cannot know
  await reserve(visitor, eventId, [FOLDING], 'spaet@example.org');
  await confirm(visitor, eventId, 'spaet@example.org');

  const line = page.getByTestId('checkout-line');
  const complete = async () => {
    await page.getByRole('checkbox', { name: /erhalten/ }).check();
    await page.getByRole('button', { name: 'Verkauf abschließen' }).click();
    await expect(page.getByText(/offline gespeichert/)).toBeVisible();
  };
  await page.getByLabel('Artikel-Code').fill(products.trekking);
  await page.getByLabel('Artikel-Code').press('Enter');
  await expect(line).toContainText('Reserviert für Nr. 1');
  await line.getByRole('button', { name: 'Ja, Nr. 1 abrufen' }).click();
  await expect(line).not.toContainText('Reserviert für');
  await complete();
  await page.getByLabel('Artikel-Code').fill(products.folding);
  await page.getByLabel('Artikel-Code').press('Enter');
  await expect(line).toContainText('600,00 €');
  await complete();

  await page.context().setOffline(false);
  await expect(page.getByText(/Offline-Verkäufe nachgebucht/)).toBeVisible({ timeout: 30_000 });
  await expect(
    visitor.getByText('Von dieser Reservierung ist leider kein Artikel mehr da.')
  ).toBeVisible();
  await visitor.context().close();
});
