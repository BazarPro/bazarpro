import { test, expect } from '@playwright/test';
import { runBackend } from '../utils';
import {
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

test('an imported seller list is invited and keeps its numbers', async ({ page }, testInfo) => {
  const showcase = createShowcase(testInfo, 'Import');

  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/sellers`);
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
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
  await expect(dialog).toContainText('Erkannt: Nummer, Vorname, Nachname, E-Mail');
  await expect(dialog).toContainText('„keine-adresse“ ist keine E-Mail-Adresse');
  await dialog.getByRole('button', { name: '3 Personen übernehmen' }).click();
  await expectToast(page, '3 Personen übernommen');

  // Nothing is sent before the organizer says so
  const plan = page.getByTestId('invitation-plan');
  await expect(plan).toContainText('2 Personen warten. Noch kein Termin gewählt.');
  await plan.getByRole('button', { name: 'Einladen' }).click();
  await page.getByRole('radio', { name: /^Jetzt/ }).click();
  await page.getByRole('button', { name: 'Jetzt einladen' }).click();
  await expectToast(page, 'Einladungen werden verschickt');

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
  await page.getByRole('link', { name: 'Nächsten Basar anlegen' }).click();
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
  await page.getByTestId('regulars-bar').click();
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
