import { expect, test } from '@playwright/test';
import {
  createShowcase,
  expectToast,
  login,
  loginAs,
  ORGANIZER,
  SELLER,
} from '../helpers/features';

test.describe.configure({ timeout: 60_000 });

test('volunteer shifts: generate a plan, sign up, withdraw and earn a fee group after confirmation', async ({
  page,
}, info) => {
  const { eventId } = createShowcase(info, 'VolunteerShifts');
  // Only an admin may add a new fee group to a running showcase.
  await login(page, 'admin@bazarpro.de');
  await page.goto(`/events/view/${eventId}/settings?tab=fees`);
  await page.getByRole('button', { name: 'Gebührengruppe hinzufügen' }).click();
  await page.getByLabel('Name der Gruppe').fill('Schichtbonus');
  await page.getByLabel('Provision', { exact: true }).last().fill('5');
  await page.getByLabel('Wer gehört dazu?').selectOption('manual');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, 'Basar gespeichert');

  const organizer = await loginAs(page, ORGANIZER);
  await organizer.goto(`/events/view/${eventId}/sellers`);
  await organizer.getByRole('button', { name: 'Helferplan', exact: true }).click();
  await organizer.getByRole('button', { name: 'Helferplan erstellen' }).click();
  await expect(organizer.getByRole('button', { name: /Abbau/ })).toBeVisible();
  await organizer.getByRole('button', { name: 'Helferbonus' }).click();
  await organizer.getByRole('button', { name: 'Bonusstufe hinzufügen' }).click();
  await organizer.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(organizer.getByText('Helferbonus mit 1 Stufe')).toBeVisible();

  const seller = await loginAs(page, SELLER);
  await seller.goto(`/public-events/${eventId}`);
  const mine = seller.getByRole('region', { name: 'Mithelfen' });
  await mine.getByRole('button', { name: /^Mithelfen/ }).click();
  const join = mine.getByRole('button', { name: 'Bei Abbau zusagen' });
  const leave = mine.getByRole('button', { name: 'Bei Abbau austragen' });
  await organizer.getByRole('button', { name: /Abbau/ }).click();
  const dialog = organizer.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: /bestätigen$/ });
  await join.click();
  // Let both browsers observe the withdrawal before a new signup gets a new ID.
  await expect(confirm).toBeVisible();
  await leave.click();
  await expect(confirm).toHaveCount(0);
  await join.click();
  await expect(mine.getByText('Zugesagt')).toBeVisible();
  await expect(seller.getByTestId('my-fee-group')).not.toContainText('Schichtbonus');
  await confirm.click();
  await expect(dialog.getByText('Bestätigt', { exact: true })).toBeVisible();
  await expect(seller.getByTestId('my-fee-group')).toContainText('Deine Gruppe: Schichtbonus');
  await expect(leave).toHaveCount(0);
  await dialog.getByRole('button', { name: /Weitere Aktionen/ }).click();
  await organizer.getByRole('menuitem', { name: 'Bestätigung aufheben' }).click();
  await expect(seller.getByTestId('my-fee-group')).not.toContainText('Schichtbonus');
  await expect(leave).toBeVisible();

  // The same page appoints the volunteer for the checkout
  await expect(async () => {
    // The first one may still go to the closing menu
    await organizer.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await organizer.getByRole('tab', { name: 'Helfer' }).click();
  const team = organizer.getByRole('region', { name: 'Helfer' });
  const volunteer = team.getByRole('listitem').filter({ hasText: 'Abbau' }).first();
  await volunteer.getByRole('button', { name: /^App-Rechte von/ }).click();
  await organizer.getByRole('button', { name: 'Als Helfer ernennen' }).click();
  await expect(volunteer).toContainText('Alle Rechte');
  await volunteer.getByRole('button', { name: /^App-Rechte von/ }).click();
  await organizer.getByRole('button', { name: 'Helfer-Rechte entziehen' }).click();
  await organizer
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Rechte entziehen', exact: true })
    .click();
  await expect(volunteer).not.toContainText('Alle Rechte');

  // The helpers in the seller list, filtered by what they do
  await organizer.goto(`/events/view/${eventId}/sellers`);
  await organizer.getByRole('tab', { name: 'Helfer' }).click();
  const rows = organizer.getByRole('row').filter({ hasText: 'Abbau' });
  await expect(rows).toHaveCount(1);
  const role = organizer.getByLabel('Nach Rolle filtern');
  await role.selectOption({ label: 'Abbau' });
  await expect(rows).toHaveCount(1);
  await role.selectOption('right:sale');
  await expect(rows).toHaveCount(0);
});

test('supply list: a guest fills a variety and the mobile seller can only choose the other one', async ({
  page,
}, info) => {
  const { eventId } = createShowcase(info, 'VolunteerSupplies');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/volunteers`);
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
  await page.getByRole('menuitem', { name: 'Mitbringliste' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Was wird gebraucht?').fill('Kuchenspende');
  await dialog.getByLabel('Abgabe ab').fill('2099-09-10T08:00');
  await dialog.getByLabel('Abgabe bis', { exact: true }).fill('2099-09-10T09:00');
  for (const name of ['Apfel', 'Birne']) {
    await dialog.getByRole('button', { name: 'Sorte ergänzen' }).click();
    await dialog.getByLabel('Sorte', { exact: true }).last().fill(name);
    await dialog.getByLabel('Höchstmenge').last().fill('1');
  }
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: /Kuchenspende/ }).click();
  await dialog.getByLabel('Sorte', { exact: true }).selectOption('Apfel');
  await dialog.getByLabel('Name oder Verkäufernummer').fill('Externer Gast');
  await dialog.getByRole('button', { name: '„Externer Gast“ ohne Konto eintragen' }).click();
  // By its button: the suggestion with the same name stays until the save is through
  const guest = dialog
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Externer Gast bestätigen' }) });
  await expect(guest).toContainText('Apfel');

  const seller = await loginAs(page, SELLER);
  await seller.setViewportSize({ width: 375, height: 812 });
  await seller.goto(`/public-events/${eventId}`);
  const mine = seller.getByRole('region', { name: 'Mithelfen' });
  await mine.getByRole('button', { name: /^Mithelfen/ }).click();
  await expect(mine.getByText('Kuchenspende')).toBeVisible();
  await expect(mine).not.toContainText('Externer Gast');
  expect(await mine.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(mine.getByRole('option')).toHaveText(['Birne']);
  await mine.getByRole('button', { name: 'Bei Kuchenspende zusagen' }).click();
  await expect(mine.getByRole('button', { name: 'Bei Kuchenspende austragen' })).toBeVisible();
  await expect(dialog.getByText('Birne · 1/1')).toBeVisible();
  await expect(dialog.getByLabel('Name oder Verkäufernummer')).toHaveCount(0);
});
