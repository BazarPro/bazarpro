import { test, expect, type Page } from '@playwright/test';
import { runBackend } from '../utils';
import { approveEventByTitle } from '../helpers/eventApproval';
import {
  ADMIN,
  BUYER,
  ORGANIZER,
  SELLER,
  completeProfile,
  createShowcase,
  expectToast,
  login,
  loginAs,
} from '../helpers/features';

/**
 * Moving to BazarPro and on to the next bazaar: the seller list of another program, a new
 * bazaar from the last one, and items taken along by their old label (#377).
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

/** The list of another program, uploaded on the page for regular sellers. */
async function importList(page: Page, eventId: string) {
  await page.goto(`/events/view/${eventId}/sellers`);
  await page.getByRole('button', { name: 'Einladen' }).click();
  await page.getByRole('menuitem', { name: 'Stammverkäufer einladen' }).click();
  await page.getByRole('button', { name: 'Excel- oder CSV-Liste importieren' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'verkaeufer.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'Verkäufernummer;Vorname;Nachname;E-Mail',
        `777;Kim;Käufer;${BUYER}`,
        '778;Anna;Bauer;anna.bauer@example.org',
        '779;Franziska;Lang;',
        '780;Ines;Albrecht;keine-adresse',
      ].join('\n')
    ),
  });
  await expect(dialog).toContainText('„keine-adresse“ ist keine E-Mail-Adresse');
  return dialog;
}

test('an imported seller list is invited, without numbers nobody prints', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Import');

  await login(page, ORGANIZER);
  const dialog = await importList(page, showcase.eventId);
  await expect(dialog).toContainText('Erkannt: Vorname, Nachname, E-Mail');
  await expect(dialog).toContainText('Die alten Verkäufernummern kommen nicht mit');
  await expect(dialog.getByText('Nr. 777')).toBeHidden();
  await dialog.getByRole('button', { name: '3 Personen übernehmen' }).click();
  await expectToast(page, '3 Personen übernommen');

  // Nothing is sent before the organizer says so
  const plan = page.getByTestId('invitation-plan');
  await expect(plan).toContainText('2 Personen warten. Noch kein Termin gewählt.');
  await plan.getByRole('button', { name: 'Einladen' }).click();
  await page.getByRole('radio', { name: /^Jetzt/ }).click();
  await page.getByRole('button', { name: 'Jetzt einladen' }).click();
  await expectToast(page, 'Einladungen werden verschickt');
  const entry = page.getByRole('listitem').filter({ hasText: 'anna.bauer@example.org' });
  await expect(entry).toContainText('Eingeladen');
  await expect(entry).not.toContainText('Nr.');
});

test('with the seller number on the labels, an imported list keeps its numbers', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Numbers');

  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/settings?tab=items`);
  await page.getByLabel('Verkäufer auf dem Etikett').selectOption('sellerNumber');
  await expect(page.getByText('Diese Etiketten gelten nur bei diesem Basar.')).toBeVisible();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('button', { name: 'Speichern' })).toBeHidden();

  const dialog = await importList(page, showcase.eventId);
  await expect(dialog).toContainText('Erkannt: Nummer, Vorname, Nachname, E-Mail');
  await dialog.getByRole('button', { name: '3 Personen übernehmen' }).click();
  await expectToast(page, '3 Personen übernommen');

  // With the address on the list, the person gets their number
  const seller = await loginAs(page, BUYER);
  await seller.goto(`/public-events/${showcase.eventId}`);
  await seller.getByRole('button', { name: 'Als Verkäufer anmelden' }).click();
  await (await completeProfile(seller.getByRole('dialog'))).click();
  await expect(seller.getByText(/^Anmeldung erfolgreich!/)).toBeVisible();

  await page.getByRole('tab', { name: /^Dabei/ }).click();
  const joined = page.getByRole('listitem').filter({ hasText: BUYER });
  await expect(joined).toContainText('777');
  await expect(joined).toContainText('Dabei');
});

test('the next bazaar takes over settings, team and sellers', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Next');
  runBackend('seed.endEvent', { eventId: showcase.eventId, hoursAgo: 2 });

  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}`);
  await page.getByRole('link', { name: 'Nächsten Basar anlegen' }).first().click();
  // Resting on the message below, the pointer would keep it open over "Weiter"
  await page.mouse.move(0, 0);
  await expect(page.getByRole('heading', { name: 'Wann und wo?' })).toBeVisible();
  await expect(page.getByLabel(/^Titel des Basars/)).toHaveValue(showcase.title);
  const nextYear = new Date().getFullYear() + 1;
  await page.getByLabel('Datum', { exact: true }).fill(`${nextYear}-10-09`);

  // Everything else is filled in: only "Weiter" to the overview
  for (const heading of [
    'Artikel und Verkauf',
    'Gebühren und Anmeldung',
    'Beschreibung und Kontakt',
    'So sieht dein Basar aus',
  ]) {
    await page.getByRole('button', { name: 'Weiter', exact: true }).click();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
  }
  const takeOver = page.getByRole('region', { name: /mitnehmen$/ });
  await expect(takeOver.getByRole('checkbox', { name: /Stammverkäufer/ })).toBeChecked();
  await page.getByRole('button', { name: 'Basar anlegen' }).click();

  await expect(page).toHaveURL(/\/events\/view\/(?!new)[0-9a-f-]{36}/);
  await expect(page).not.toHaveURL(new RegExp(showcase.eventId));
  await page.getByRole('link', { name: /^Stammverkäufer/ }).click();
  await expect(page.getByTestId('invitation-plan')).toContainText('Noch kein Termin gewählt');
  await expect(page.getByRole('listitem').filter({ hasText: SELLER })).toContainText('Wartet');
});

test('an old label takes the item along to the next bazaar', async ({ page }, testInfo) => {
  const last = createShowcase(testInfo, 'Last');
  runBackend('seed.endEvent', { eventId: last.eventId, hoursAgo: 2 });
  const next = createShowcase(testInfo, 'Along');

  await login(page, SELLER);
  await page.goto(`/my-products/take-along?event=${next.eventId}`);
  await expect(page.getByRole('combobox', { name: 'Für den Basar' })).toHaveValue(next.eventId);

  const code = page.getByRole('textbox', { name: 'Link oder Artikel-ID vom Etikett' });
  await code.fill(last.products.trekking);
  await code.press('Enter');
  await expect(page.getByRole('heading', { name: '1 Artikel mitgenommen' })).toBeVisible();
  const entry = page.getByRole('listitem').filter({ hasText: 'Angemeldet' });
  await entry.getByRole('button', { name: /wieder abmelden$/ }).click();
  await expect(page.getByRole('heading', { name: '0 Artikel mitgenommen' })).toBeVisible();

  await code.fill('00000000-0000-4000-8000-000000000000');
  await code.press('Enter');
  await expect(page.getByText('Kein Artikel aus deinem Konto')).toBeVisible();
});

test('a bazaar is published at a time, and its invitations wait for it (#376)', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Publish');
  runBackend('seed.endEvent', { eventId: showcase.eventId, hoursAgo: 2 });

  await login(page, ORGANIZER);
  await page.goto(`/events/new?from=${showcase.eventId}`);
  await expect(page.getByRole('heading', { name: 'Wann und wo?' })).toBeVisible();
  const nextYear = new Date().getFullYear() + 1;
  await page.getByLabel('Datum', { exact: true }).fill(`${nextYear}-10-09`);
  const title = `${showcase.title} Neu`;
  await page.getByLabel(/^Titel des Basars/).fill(title);
  for (let step = 0; step < 4; step++) {
    await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  }
  const choice = page.getByTestId('publication-choice');
  await expect(choice.getByRole('radio', { name: /^Sofort/ })).toBeChecked();
  await choice.getByRole('radio', { name: /^Zu einem Termin/ }).click();
  await expect(choice).toContainText('Zeitzone:');
  // Not after the bazaar has begun
  await choice.getByLabel('Datum').fill(`${nextYear}-10-10`);
  await expect(choice.getByRole('alert')).toContainText('zu spät');
  await choice.getByLabel('Datum').fill(`${nextYear}-09-01`);
  await page.getByRole('button', { name: 'Basar anlegen' }).click();

  await expect(page).toHaveURL(/\/events\/view\/(?!new)[0-9a-f-]{36}/);
  const next = page.url().match(/[0-9a-f-]{36}/)![0];
  // The check of the platform is a matter of its own
  await approveEventByTitle(await loginAs(page, ADMIN), title);
  const notice = page.getByTestId('publication-notice');
  await expect(notice).toContainText(/Wird am .* veröffentlicht/);

  await page.getByRole('link', { name: /^Stammverkäufer/ }).click();
  const plan = page.getByTestId('invitation-plan');
  await plan.getByRole('button', { name: 'Einladen' }).click();
  await page.getByRole('radio', { name: /^Jetzt/ }).click();
  await page.getByRole('button', { name: 'Jetzt einladen' }).click();
  await expectToast(page, 'Die Einladungen warten auf die Veröffentlichung');
  await expect(page.getByRole('listitem').filter({ hasText: SELLER })).toContainText('Wartet');

  const visitor = await loginAs(page, BUYER);
  await visitor.goto(`/public-events/${next}`);
  await expect(visitor.getByText('Basar nicht gefunden')).toBeVisible();

  await page.goto(`/events/view/${next}`);
  await notice.getByRole('button', { name: 'Planung aufheben' }).click();
  // Now it is what is due: the band of the overview
  await expect(notice).toContainText('Veröffentliche deinen Basar');
  await notice.getByRole('button', { name: 'Veröffentlichen' }).click();
  await page.getByRole('radio', { name: /^Sofort/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Veröffentlichen' }).click();
  await expect(notice).toBeHidden();

  // Open for others, and the invitation goes out by itself
  await expect(visitor.getByRole('heading', { name: title })).toBeVisible();
  await page.goto(`/events/view/${next}/regulars`);
  await expect(page.getByRole('listitem').filter({ hasText: SELLER })).toContainText('Eingeladen');
});
