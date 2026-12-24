import { expect, test, type Page } from '@playwright/test';
import { createShowcase } from '../helpers/features';

/** The demo tools (DEMO_TOOLS=true in playwright.config.ts), from a visitor on. */
const panel = (page: Page) => page.getByTestId('demo-tools');

async function openTab(page: Page, name: string) {
  await panel(page).getByRole('tab', { name }).click();
}

test('switches between the roles and moves a bazaar through its phases', async ({
  page,
}, testInfo) => {
  const { eventId } = createShowcase(testInfo, 'Demo-Werkzeuge');
  await page.goto(`/public-events/${eventId}`);
  await expect(page.getByTestId('demo-tools-button')).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(panel(page)).toBeVisible();

  // A visitor becomes the organizer, on the page of the same bazaar
  await panel(page)
    .getByRole('button', { name: /^Veranstalter/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/events/view/${eventId}$`));
  await expect(page.getByTestId('header-user-menu')).toBeVisible();

  // Sellers with items
  await openTab(page, 'Daten');
  const sellers = Number(await page.getByTestId('demo-tools-sellers').textContent());
  await panel(page).getByLabel('Artikel je Verkäufer').fill('2');
  await panel(page).getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.getByText('5 Verkäufer hinzugefügt')).toBeVisible();
  await expect(page.getByTestId('demo-tools-sellers')).toHaveText(String(sellers + 5));

  // The bazaar is over, then running again
  await openTab(page, 'Zeit');
  await panel(page).getByRole('button', { name: 'Gerade vorbei' }).click();
  await expect(panel(page).getByRole('button', { name: 'Gerade vorbei' })).toHaveAttribute(
    'aria-current',
    'step'
  );
  await openTab(page, 'Konto');
  await panel(page)
    .getByRole('button', { name: /^Noch nicht dabei/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/public-events/${eventId}$`));
  await expect(page.getByText(/beendet|vorbei/i).first()).toBeVisible();

  // The administrator, then a visitor again; the panel stays open over a reload
  await panel(page)
    .getByRole('button', { name: /^Admin/ })
    .click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.reload();
  await panel(page)
    .getByRole('button', { name: /^Besucher/ })
    .click();
  await expect(page.getByTestId('header-button-login')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/public-events/${eventId}$`));
  await page.getByTestId('demo-tools-button').click();
  await expect(panel(page)).toBeHidden();
});

test('switches from the login page to the page of the bazaar', async ({ page }, testInfo) => {
  const { eventId } = createShowcase(testInfo, 'Demo-Login');
  await page.goto('/login');
  await page.getByTestId('demo-tools-button').click();
  await panel(page).getByLabel('Basar', { exact: true }).selectOption(eventId);
  await panel(page)
    .getByRole('button', { name: /^Veranstalter/ })
    .click();
  await expect(page.getByTestId('header-user-menu')).toBeVisible();
  // A redirect of the login page would come after the account is there
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(new RegExp(`/events/view/${eventId}$`));
});
