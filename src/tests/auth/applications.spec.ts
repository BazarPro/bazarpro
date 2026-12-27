import { test, expect } from '@playwright/test';
import { runBackend } from '../utils';
import {
  BUYER,
  ORGANIZER,
  OTHER_BUYER,
  completeProfile,
  createShowcase,
  expectToast,
  login,
  loginAs,
} from '../helpers/features';

/**
 * A bazaar whose team chooses its sellers (#419), with a welcome text (#447): applying is no
 * place, only who is accepted reads the text and can register items.
 */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

test.describe.configure({ timeout: 120_000 });

test('sellers apply, the team decides, and only who is in reads the welcome', async ({
  page,
}, testInfo) => {
  const showcase = createShowcase(testInfo, 'Bewerbung');
  const bazaar = `/public-events/${showcase.eventId}`;
  const WELCOME = 'Bitte bring Kleiderbügel mit.';

  await login(page, ORGANIZER);
  await page.goto(`/events/view/${showcase.eventId}/settings?tab=registration`);
  await page.getByRole('checkbox', { name: 'Verkäufer bewerben sich um einen Platz' }).click();
  await page.getByRole('tab', { name: 'Abgabe', exact: true }).click();
  await page.getByLabel('Text an deine Verkäufer').fill(WELCOME);
  // How the sellers will see it
  await expect(page.getByTestId('welcome-text')).toContainText(WELCOME);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expectToast(page, 'Basar gespeichert');

  const apply = async (email: string, message: string) => {
    const seller = await loginAs(page, email);
    await seller.goto(bazaar);
    await seller.getByRole('button', { name: 'Um einen Platz bewerben' }).click();
    const dialog = seller.getByRole('dialog');
    await expect(dialog.getByText('Damit hast du noch keinen Platz')).toBeVisible();
    const send = await completeProfile(dialog, 'Bewerbung senden');
    await dialog.getByLabel('Nachricht an das Team').fill(message);
    const privately = dialog.getByRole('checkbox', { name: /Privatperson/ });
    if (await privately.isVisible()) await privately.click();
    await send.click();
    await expect(seller.getByTestId('my-application')).toContainText('Du hast dich beworben');
    await expect(seller.getByText(WELCOME)).toHaveCount(0);
    return seller;
  };
  const first = await apply(BUYER, 'Zwei Kinderräder');
  const second = await apply(OTHER_BUYER, 'Ein Rennrad');

  await page.goto(`/events/view/${showcase.eventId}/sellers`);
  await expect(page.getByTestId('applications-bar')).toContainText('2 neue Bewerbungen');
  await page.getByTestId('applications-bar').click();
  const row = (message: string) => page.getByTestId('application').filter({ hasText: message });
  await row('Zwei Kinderräder')
    .getByRole('button', { name: /annehmen$/ })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Annehmen' }).click();
  await expectToast(page, '1 Verkäufer angenommen');
  await row('Ein Rennrad')
    .getByRole('button', { name: /^Mehr zu/ })
    .click();
  await page.getByRole('menuitem', { name: 'Warteliste' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Warteliste' }).click();
  await expectToast(page, '1 Person auf die Warteliste gesetzt');

  // Both learn of it on the open page; the welcome is the first message in the mailbox
  await first.getByRole('link', { name: 'Nachrichten & Einstellungen' }).first().click();
  await first.waitForURL(`**/my-bazaars/${showcase.eventId}`);
  await expect(first.getByText(WELCOME)).toBeVisible();
  await expect(second.getByTestId('my-application')).toContainText('Du stehst auf der Warteliste');
  await expect(second.getByText(WELCOME)).toHaveCount(0);

  await second.getByRole('button', { name: 'Bewerbung zurückziehen' }).click();
  await second
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Bewerbung zurückziehen' })
    .click();
  await expectToast(second, 'Bewerbung zurückgezogen');
  await expect(second.getByRole('button', { name: 'Um einen Platz bewerben' })).toBeVisible();
});
