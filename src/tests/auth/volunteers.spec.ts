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

test('volunteer shifts: plan, sign up, get the rights of the shift and pay less once confirmed', async ({
  page,
}, info) => {
  // Two people and many steps: nearly a minute on the machine of the CI
  test.setTimeout(120_000);
  const { eventId } = createShowcase(info, 'VolunteerShifts');
  // Only an admin may change the fees of a running showcase.
  await login(page, 'admin@bazarpro.de');
  await page.goto(`/events/view/${eventId}/settings?tab=fees`);
  await page.getByLabel('Zahlen Helfer weniger Gebühren?').selectOption('shifts');
  await expect(page.getByLabel('Ab', { exact: true })).toHaveValue('1');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, 'Basar gespeichert');

  const organizer = await loginAs(page, ORGANIZER);
  await organizer.goto(`/events/view/${eventId}/sellers`);
  await organizer.getByRole('button', { name: 'Helfer', exact: true }).click();
  await organizer.getByRole('button', { name: 'Helferplan erstellen' }).click();
  await expect(organizer.getByRole('button', { name: /Abbau/ })).toBeVisible();
  await expect(organizer.getByRole('link', { name: 'Helferbonus mit 1 Stufe' })).toBeVisible();
  // Who does this shift may use the checkout
  await organizer.getByRole('button', { name: /Abbau/ }).click();
  await organizer.getByRole('button', { name: 'Bearbeiten' }).click();
  await organizer.getByRole('checkbox', { name: 'Kasse', exact: true }).click();
  await organizer.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(organizer.getByRole('dialog')).toHaveCount(0);

  const seller = await loginAs(page, SELLER);
  await seller.goto(`/my-bazaars/${eventId}?view=settings`);
  // The fees stay on the page of the bazaar
  const terms = await seller.context().newPage();
  await terms.goto(`/public-events/${eventId}`);
  const group = terms.getByTestId('my-fee-group');
  const mine = seller.getByRole('region', { name: 'Mithelfen' });
  await mine.getByRole('button', { name: /^Mithelfen/ }).click();
  // The bazaar runs for days with shifts on each: the last ones are folded away
  await mine.getByRole('button', { name: /weitere anzeigen$/ }).click();
  const join = mine.getByRole('button', { name: 'Bei Abbau zusagen' });
  const leave = mine.getByRole('button', { name: 'Bei Abbau austragen' });
  await organizer.getByRole('button', { name: /Abbau/ }).click();
  const dialog = organizer.getByRole('dialog');
  const release = dialog.getByRole('button', { name: /freigeben$/ });
  const confirm = dialog.getByRole('button', { name: /bestätigen$/ });
  await join.click();
  // Let both browsers observe the withdrawal before a new signup gets a new ID.
  await expect(release).toBeVisible();
  await leave.click();
  await expect(release).toHaveCount(0);
  await join.click();
  await expect(mine.getByText('Zugesagt')).toBeVisible();
  await expect(group).not.toContainText('Helferbonus');
  // Signed up alone: no rights until the organizer releases them
  const management = `/events/view/${eventId}/products?tab=sold`;
  await expect(seller.getByText('Zugesagt')).toBeVisible();
  await release.click();
  await expect(release).toHaveCount(0);
  const helper = await seller.context().newPage();
  await helper.goto(management);
  await expect(helper.getByRole('button', { name: /^Kasse/ }).first()).toBeVisible();
  await expect(helper.getByRole('button', { name: 'Helfer', exact: true })).toHaveCount(0);
  // The cash desk alone shows neither contact details nor revenue of the sellers
  await helper.goto(`/events/view/${eventId}/sellers`);
  await expect(helper.getByRole('columnheader', { name: 'Teilnehmer' })).toBeVisible();
  await expect(helper.getByRole('columnheader', { name: 'Umsatz' })).toHaveCount(0);
  await expect(helper.getByRole('main')).not.toContainText('@bazarpro.de');
  await helper.close();
  await confirm.click();
  await expect(dialog.getByText('Bestätigt', { exact: true })).toBeVisible();
  // The bonus only counts once they were there; until it begins they can still withdraw
  await expect(group).not.toContainText('Helferbonus');
  await expect(leave).toBeVisible();
  await dialog.getByRole('button', { name: /Weitere Aktionen/ }).click();
  await organizer.getByRole('menuitem', { name: 'Zusage zurücknehmen' }).click();
  await expect(confirm).toBeVisible();

  // The same page appoints the volunteer for the checkout
  const helpers = organizer.getByRole('tab', { name: 'Rechte in der App' });
  await expect(async () => {
    // The first one may still go to the closing menu, which hides the window from the
    // accessibility tree: only the page behind it tells that the window is closed
    await organizer.keyboard.press('Escape');
    await expect(helpers).toBeVisible({ timeout: 1000 });
  }).toPass();
  await helpers.click();
  const team = organizer.getByRole('region', { name: 'Helfer' });
  const volunteer = team.getByRole('listitem').filter({ hasText: 'Abbau' }).first();
  await expect(volunteer).toContainText('Kasse (Schicht)');
  await volunteer.getByRole('button', { name: /^App-Rechte von/ }).click();
  await organizer.getByRole('button', { name: 'Als Helfer ernennen' }).click();
  await expect(volunteer).toContainText('Alle Rechte');
  await volunteer.getByRole('button', { name: /^App-Rechte von/ }).click();
  await organizer.getByRole('button', { name: 'Helfer-Rechte entziehen' }).click();
  await organizer
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Rechte entziehen', exact: true })
    .click();
  // Those of the shift stay
  await expect(volunteer).not.toContainText('Alle Rechte');
  await expect(volunteer).toContainText('Kasse (Schicht)');

  // The helpers in the seller list, filtered by what they do
  await organizer.goto(`/events/view/${eventId}/sellers`);
  await organizer.getByRole('tab', { name: 'Helfer' }).click();
  const rows = organizer.getByRole('row').filter({ hasText: 'Abbau' });
  await expect(rows).toHaveCount(1);
  const role = organizer.getByLabel('Nach Rolle filtern');
  await role.selectOption({ label: 'Abbau' });
  await expect(rows).toHaveCount(1);
  await role.selectOption('right:sale');
  await expect(rows).toHaveCount(1);
  await role.selectOption('right:payout');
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
    .filter({ has: page.getByRole('button', { name: 'Weitere Aktionen für Externer Gast' }) });
  await expect(guest).toContainText('Apfel');
  // Whom the team puts down needs no confirmation of the team
  await expect(guest).toContainText('Bestätigt');

  const seller = await loginAs(page, SELLER);
  await seller.setViewportSize({ width: 375, height: 812 });
  await seller.goto(`/my-bazaars/${eventId}?view=settings`);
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
