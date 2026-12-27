import { expect, test } from '@playwright/test';
import { runBackend } from '../utils';
import {
  createShowcase,
  expectToast,
  login,
  loginAs,
  ORGANIZER,
  SELLER,
} from '../helpers/features';

test.describe.configure({ timeout: 90_000 });

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test('time slots and further dates: create, book, reserve, check in', async ({ page }, info) => {
  const { eventId, title } = createShowcase(info, 'TimeSlots');
  await login(page, ORGANIZER);

  // What is only announced and what can be booked stand below each other
  await page.goto(`/events/view/${eventId}/settings?tab=logistics`);
  await page.getByRole('button', { name: 'Termin hinzufügen' }).click();
  await page.getByLabel('Was findet statt?').fill('Kuchenannahme');
  const when = page.getByRole('group', { name: 'Wann?' });
  await when.getByLabel('Tag', { exact: true }).fill('2099-09-08');
  await when.getByLabel('Von').fill('16:00');
  await when.getByLabel('Bis', { exact: true }).fill('17:00');
  await page.getByLabel('Ort (optional)').fill('Foyer');
  await page.getByText('Zeitfenster zum Buchen').click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, 'Basar gespeichert');

  // One place at the drop-off, so the second seller has to take another time
  await page.goto(`/events/view/${eventId}/slots`);
  const create = async (purpose: string, places: string) => {
    await page.getByRole('button', { name: `Zeitfenster anlegen: ${purpose}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Tag').fill('2099-09-10');
    await dialog.getByLabel('Von').fill('14:00');
    await dialog.getByLabel('Bis').fill('16:00');
    await dialog.getByLabel('Plätze je Zeitfenster').fill(places);
    await dialog.getByRole('button', { name: '4 Zeitfenster anlegen' }).click();
    await expect(dialog).toHaveCount(0);
  };
  await create('Abgabe', '1');
  await create('Einlass', '5');

  // The dates are on the page of the bazaar; the seller books and changes in the mailbox
  const seller = await loginAs(page, SELLER);
  await seller.setViewportSize({ width: 390, height: 844 });
  await seller.goto(`/public-events/${eventId}`);
  const dates = seller.getByRole('region', { name: 'Termine' });
  await expect(dates).toContainText('Kuchenannahme');
  await expect(dates).toContainText('Foyer');
  // An old link to the slots leads on
  await seller.goto(`/public-events/${eventId}#zeitfenster`);
  await seller.waitForURL(`**/my-bazaars/${eventId}#zeitfenster`);
  const own = seller.getByRole('region', { name: 'Deine Zeitfenster' });
  await own.getByRole('button', { name: 'Abgabe: Zeit wählen' }).click();
  await own.getByRole('button', { name: /^14:00–14:30/ }).click();
  await expect(own).toContainText('10. September 2099, 14:00–14:30 Uhr');
  await own.getByRole('button', { name: 'Abgabe: Zeit ändern' }).click();
  await own.getByRole('button', { name: /^15:00–15:30/ }).click();
  await expect(own).toContainText('10. September 2099, 15:00–15:30 Uhr');
  expect(
    await seller.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBeLessThanOrEqual(1);

  // A visitor without an account reserves for three through the link
  const visitor = await (await page.context().browser()!.newContext()).newPage();
  await visitor.goto(`/public-events/${eventId}/entry`);
  await expect(visitor.getByText(title)).toBeVisible();
  await visitor.getByLabel('Wie viele Personen?').selectOption('3');
  await visitor.getByRole('button', { name: /^14:30–15:00/ }).click();
  await visitor.getByLabel('Name').fill('Mia Besucherin');
  await visitor.getByLabel('E-Mail').fill(`mia-${eventId}@example.org`);
  await visitor.getByRole('button', { name: 'Platz reservieren' }).click();
  await expect(visitor.getByRole('heading', { name: 'Schau in dein Postfach' })).toBeVisible();
  await visitor.getByRole('button', { name: 'Andere Adresse eingeben' }).click();
  await expect(visitor.getByRole('button', { name: /^14:30–15:00 ?2 frei/ })).toBeVisible();

  // The place is held; the link in the mail confirms it and shows the code
  const token = runBackend<string>('slots.newTokenForE2E', {
    email: `mia-${eventId}@example.org`,
  });
  await visitor.goto(`/slot#${token}`);
  await visitor.getByRole('button', { name: 'Reservierung bestätigen' }).click();
  await expect(visitor.getByText('Dein Code')).toBeVisible();

  // The team sees both without a reload and checks the visitor in
  await expect(page.getByRole('button', { name: /^14:30–15:00 ?3\/5/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^15:00–15:30 ?1\/1/ })).toBeVisible();
  await page.getByLabel('Code, Name oder Nummer').fill('besucherin');
  const found = page.getByRole('region', { name: 'Wer ist da?' });
  await expect(found.getByRole('listitem')).toContainText('3 Personen');
  await found.getByRole('button', { name: 'Mia Besucherin ist da' }).click();
  await expect(found).toContainText('Da seit');

  // Deleting a booked slot asks first and frees the seller to book again
  await page.getByRole('button', { name: /^15:00–15:30 ?1\/1/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zeitfenster löschen' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('bekommt eine Mail');
  await confirm.getByRole('button', { name: 'Zeitfenster löschen' }).click();
  await expect(own.getByRole('button', { name: 'Abgabe: Zeit wählen' })).toBeVisible();
});
