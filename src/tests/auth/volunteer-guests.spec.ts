import { expect, test } from '@playwright/test';
import { createShowcase, expectToast, login, ORGANIZER } from '../helpers/features';
import { runBackend } from '../utils';

test.describe.configure({ timeout: 60_000 });

test('a helper without an account signs up through the link, gets a message and withdraws', async ({
  page,
  browser,
}, info) => {
  const { eventId } = createShowcase(info, 'VolunteerGuests');
  const email =
    `helfer-${Date.now()}-${info.project.name.replace(/\W/g, '')}@example.org`.toLowerCase();
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/volunteers`);
  const dialog = page.getByRole('dialog');
  for (const [title, from, until] of [
    ['Frühschicht', '2099-09-10T08:00', '2099-09-10T10:00'],
    ['Aufsicht', '2099-09-10T09:00', '2099-09-10T11:00'],
    ['Internes', '2099-09-10T12:00', '2099-09-10T13:00'],
  ]) {
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await page.getByRole('menuitem', { name: 'Schicht', exact: true }).click();
    await dialog.getByLabel('Aufgabe').fill(title);
    await dialog.getByLabel('Plätze insgesamt').fill('1');
    await dialog.getByLabel('Beginn').fill(from);
    await dialog.getByLabel('Ende').fill(until);
    // The shift gives rights in the app; who has no account gets none of them
    if (title === 'Frühschicht') {
      await dialog.getByRole('checkbox', { name: 'Kasse', exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'Alle mit dem Link, ohne Konto' }).click();
    }
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog).toHaveCount(0);
  }

  // The organizer opens the link and releases a second task there
  await page.getByRole('button', { name: 'Link für Helfer ohne Konto' }).click();
  await dialog.getByRole('checkbox', { name: 'Anmeldung über den Link' }).click();
  await expect(dialog.getByText('1 von 3 Aufgaben freigegeben')).toBeVisible();
  await dialog.getByRole('checkbox', { name: /^Aufsicht/ }).click();
  await expect(dialog.getByText('2 von 3 Aufgaben freigegeben')).toBeVisible();
  const link = await dialog.getByLabel('Link zum Weitergeben').inputValue();
  await page.keyboard.press('Escape');

  // Somebody without an account, on a phone
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guest = await context.newPage();
  await guest.goto(new URL(link).pathname);
  await expect(guest.getByText('Aufsicht')).toBeVisible();
  await expect(guest.getByText('Internes')).toHaveCount(0);
  await guest.getByRole('checkbox', { name: /^Frühschicht/ }).click();
  // At the same time: only one of the two
  await expect(guest.getByRole('checkbox', { name: /^Aufsicht/ })).toBeDisabled();
  await guest.getByLabel('Vor- und Nachname').fill('Eva Extern');
  await guest.getByLabel('E-Mail-Adresse').fill(email);
  await guest.getByRole('button', { name: 'Für 1 Aufgabe zusagen' }).click();
  await expect(guest.getByRole('heading', { name: 'Schau in dein Postfach' })).toBeFocused();
  const row = page.getByRole('button', { name: /Frühschicht/ });
  await expect(row).toContainText('Noch niemand eingetragen');

  // The link in the mail
  const token = runBackend<string>('volunteerGuests.newTokenForE2E', { email });
  await guest.goto(`/volunteer/confirm/${token}`);
  await guest.getByRole('button', { name: 'Ja, ich helfe mit' }).click();
  await expect(guest.getByText('Danke, du bist eingetragen!')).toBeVisible();
  expect(
    await guest.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  ).toBeLessThanOrEqual(0);

  // The team sees who comes and writes to this shift only
  await expect(row).toContainText('Eva Extern');
  await row.click();
  await expect(dialog.getByRole('link', { name: email })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /freigeben$/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Nachricht' }).click();
  await expect(dialog.getByRole('checkbox', { name: /^Frühschicht/ })).toBeChecked();
  await expect(dialog.getByText('1 Person bekommt die Nachricht.')).toBeVisible();
  await dialog.getByLabel('Betreff').fill('Neuer Treffpunkt');
  await dialog.getByLabel('Nachricht', { exact: true }).fill('Wir treffen uns am Hintereingang.');
  await dialog.getByRole('button', { name: 'An 1 Person senden' }).click();
  await expectToast(page, 'Nachricht an 1 Person verschickt');

  // Closed for others; who signed up still withdraws
  await page.getByRole('button', { name: 'Link für Helfer ohne Konto' }).click();
  await dialog.getByRole('checkbox', { name: 'Anmeldung über den Link' }).click();
  await expect(dialog.getByText(/^Geschlossen/)).toBeVisible();
  await page.keyboard.press('Escape');
  const other = await context.newPage();
  await other.goto(new URL(link).pathname);
  await expect(other.getByText('Gerade nicht offen')).toBeVisible();
  await guest.getByRole('button', { name: 'Frühschicht absagen' }).click();
  await guest
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Absagen', exact: true })
    .click();
  await expect(guest.getByText('Du hast gerade nichts zugesagt')).toBeVisible();
  await expect(row).toContainText('Noch niemand eingetragen');
  await context.close();
});
