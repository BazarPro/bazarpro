import { expect, test, type Page } from '@playwright/test';
import {
  createShowcase,
  expectToast,
  login,
  loginAs,
  ORGANIZER,
  SELLER,
} from '../helpers/features';

test.describe.configure({ timeout: 120_000 });

async function openPlan(page: Page) {
  const plan = page
    .locator('details')
    .filter({ has: page.locator('summary').filter({ hasText: 'Helferplan' }) });
  await plan.locator('summary').filter({ hasText: 'Helferplan' }).click();
  return plan;
}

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
  await organizer.getByRole('link', { name: 'Helferplan' }).last().click();
  const plan = organizer.getByRole('group', { name: 'Helferplan' });
  await expect(plan.getByRole('button', { name: 'Aus Basarzeiten erstellen' })).toBeVisible();
  await plan.getByRole('button', { name: 'Aus Basarzeiten erstellen' }).click();
  await expect(plan.getByText('Abbau', { exact: true })).toBeVisible();
  await plan.getByRole('button', { name: /Helferbonus/ }).click();
  await plan.getByRole('button', { name: /Bonusstufe hinzufügen/ }).click();
  await plan.getByRole('button', { name: 'Speichern' }).click();
  await expect(plan.getByRole('button', { name: /Helferbonus/ })).toContainText('· 1');

  await plan.getByRole('button', { name: 'Schichten' }).click();
  const seller = await loginAs(page, SELLER);
  await seller.goto(`/public-events/${eventId}`);
  const mine = await openPlan(seller);
  await mine.getByText('Abbau', { exact: true }).click();
  await plan.getByText('Abbau', { exact: true }).click();
  const confirm = plan.getByRole('button', { name: 'Einsatz bestätigen' });
  await mine.getByRole('button', { name: 'Zusagen' }).click();
  // Let both browsers observe the withdrawal before a new signup gets a new ID.
  await expect(confirm).toBeVisible();
  await mine.getByRole('button', { name: 'Austragen' }).click();
  await expect(confirm).toHaveCount(0);
  await mine.getByRole('button', { name: 'Zusagen' }).click();
  await expect(mine.getByText('Zugesagt').first()).toBeVisible();
  await expect(seller.getByTestId('my-fee-group')).not.toContainText('Schichtbonus');
  await confirm.click();
  await expect(plan.getByRole('button', { name: 'Bestätigung aufheben' })).toBeVisible();
  await expect(seller.getByTestId('my-fee-group')).toContainText('Deine Gruppe: Schichtbonus');
  await expect(mine.getByRole('button', { name: 'Austragen' })).toHaveCount(0);
  await plan.getByRole('button', { name: 'Bestätigung aufheben' }).click();
  await expect(seller.getByTestId('my-fee-group')).not.toContainText('Schichtbonus');
  await expect(mine.getByRole('button', { name: 'Austragen' })).toBeVisible();
});

test('supply list: a guest fills a variety and the mobile seller can only choose the other one', async ({
  page,
}, info) => {
  const { eventId } = createShowcase(info, 'VolunteerSupplies');
  await login(page, ORGANIZER);
  await page.goto(`/events/view/${eventId}/volunteers`);
  const plan = page.getByRole('group', { name: 'Helferplan' });
  await plan.getByRole('button', { name: 'Mitbringlisten' }).click();
  await plan.getByRole('button', { name: /Eigene Liste/ }).click();
  await plan.getByLabel('Was wird gebraucht?').fill('Kuchenspende');
  await plan.getByLabel('Abgabe ab').fill('2099-09-10T08:00');
  await plan.getByLabel('Abgabe bis', { exact: true }).fill('2099-09-10T09:00');
  for (const name of ['Apfel', 'Birne']) {
    await plan.getByRole('button', { name: /Sorte ergänzen/ }).click();
    await plan.getByLabel('Sorte', { exact: true }).last().fill(name);
    await plan.getByLabel('Höchstmenge').last().fill('1');
  }
  await plan.getByRole('button', { name: 'Speichern' }).click();
  await plan.getByText('Kuchenspende', { exact: true }).click();
  await plan.getByLabel('Extern ohne Konto').check();
  await plan.getByLabel('Name des Gastes').fill('Externer Gast');
  await plan.getByLabel('Sorte', { exact: true }).selectOption('Apfel');
  await plan.getByRole('button', { name: 'Eintragen' }).click();
  await expect(plan.getByText(/Externer Gast/)).toBeVisible();

  const seller = await loginAs(page, SELLER);
  await seller.setViewportSize({ width: 375, height: 812 });
  await seller.goto(`/public-events/${eventId}`);
  const mine = await openPlan(seller);
  await mine.getByText('Kuchenspende', { exact: true }).click();
  await expect(mine).not.toContainText('Externer Gast');
  expect(await mine.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(mine.getByRole('option', { name: 'Apfel' })).toBeDisabled();
  await mine.getByLabel('Sorte', { exact: true }).selectOption('Birne');
  await mine.getByRole('button', { name: 'Zusagen' }).click();
  await expect(mine.getByRole('button', { name: 'Austragen' })).toBeVisible();
  await expect(plan.getByText('Birne · 1/1')).toBeVisible();
  await expect(plan.getByRole('button', { name: 'Eintragen' })).toHaveCount(0);
});
