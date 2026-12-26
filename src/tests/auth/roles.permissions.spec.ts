import { test, expect, type Page } from '@playwright/test';
import { fillProfileForm } from '../helpers/profile';
import { approveEventByTitle } from '../helpers/eventApproval';
import { fillEventWizard } from '../helpers/eventForm';
import { BUYER, createShowcase } from '../helpers/features';
import { isOverview } from '../utils';

test.describe('role permissions', () => {
  test('the items of a foreign bazaar say who may see them', async ({ page }, testInfo) => {
    const { eventId } = createShowcase(testInfo, 'Fremd');
    await login(page, BUYER, '123456');
    await page.goto(`/events/view/${eventId}/products`);
    await expect(page.getByText('Keine Berechtigung')).toBeVisible();
  });

  test('helper cannot manage helpers, organizer has settings access', async ({
    page,
    browser,
  }, testInfo) => {
    test.slow();

    const uniqueTag = testInfo.project.name.replace(/\s+/g, '-').toLowerCase();
    const eventTitle = `E2E Event Roles ${uniqueTag} ${Date.now()}`;
    const startDate = buildDateOffset(1, 10, 0);
    const endDate = buildDateOffset(2, 18, 0);

    await login(page, 'admin@bazarpro.de', '123456');
    const eventId = await createEvent(page, eventTitle, startDate, endDate);
    await approveEventByTitle(page, eventTitle);

    const sellerContext = await browser.newContext();
    const sellerPage = await sellerContext.newPage();
    await login(sellerPage, 'seller@bazarpro.de', '123456');
    await joinEventAsSeller(sellerPage, eventId);

    await assignCoOrganizer(page, eventId);

    // Navigate through dashboard to Sellers
    await sellerPage.goto(`/events/view/${eventId}`);
    const sellerParticipantsButton = sellerPage
      .getByRole('navigation')
      .getByRole('button', { name: 'Verkäufer', exact: true });
    await expect(sellerParticipantsButton).toBeVisible();
    await sellerParticipantsButton.click();

    await sellerPage.waitForURL('**/sellers');
    await expect(sellerPage.getByRole('heading', { name: 'Verkäufer & Helfer' })).toBeVisible();
    await expect(sellerPage.getByRole('button', { name: 'Zum Helfer ernennen' })).toHaveCount(0);
    await expect(sellerPage.getByRole('button', { name: 'Helfer-Rechte entziehen' })).toHaveCount(
      0
    );

    // Navigate to Cash page
    await sellerPage.goto(`/events/view/${eventId}`);
    // The step names what is sold; the revenue has its own tile
    await expect(sellerPage.getByRole('link', { name: /An der Kasse verkaufen/ })).toContainText(
      'verkauft'
    );
    // Revenue card might lead to products?tab=sold, but there's no direct cash link in cards yet?
    // Wait, let's check the cards in EventManagementDashboard.tsx
    // Card 1: products, Card 2: sellers, Card 3: products?tab=sold
    // It seems there is no card for "Cash Reconciliation" yet on the main dashboard?
    // Let me check App.tsx again.
    // <Route path="/events/view/:eventId/cash" element={<CashReconciliationPage />} />
    // If there's no card, I'll use the direct URL for now, but the user said "so dass mein neues Event Management Dashboard damit funktioniert".
    // Maybe I should add a card for Cash Reconciliation to the dashboard if it's missing?
    // No, I should stick to adapting the tests.

    await sellerPage.goto(`/events/view/${eventId}/cash`);
    await expect(
      sellerPage.getByRole('heading', { name: 'Abrechnung', exact: true })
    ).toBeVisible();

    await sellerPage.goto(`/events/view/${eventId}/settings`);
    // Helpers read the settings, only the organizer changes them
    await expect(sellerPage.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
    await expect(sellerPage.getByTestId('event-settings-summary')).toBeVisible();
    await expect(sellerPage.getByRole('button', { name: 'Speichern' })).toHaveCount(0);
    await expect(sellerPage.getByRole('button', { name: 'Basar löschen' })).toHaveCount(0);

    await page.goto(`/events/view/${eventId}/settings`);
    await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
    // The organizer gets the save bar: without a change saved already, so the button waits
    await expect(page.getByTestId('form-saved')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Speichern' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Basar löschen' })).toBeEnabled();

    await sellerContext.close();
  });
});

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(email);
  await page.getByRole('textbox', { name: 'Passwort' }).fill(password);
  await page.getByTestId('button-login-submit').click();
  await page.waitForURL(isOverview);
}

async function createEvent(page: Page, eventTitle: string, startDate: Date, endDate: Date) {
  await page.goto('/my-events');
  await page.getByRole('button', { name: 'Neuer Basar' }).click();
  await fillEventWizard(page, {
    title: eventTitle,
    description: 'E2E Rollen-Test',
    location: 'Köln',
    start: formatDateTimeLocal(startDate),
    end: formatDateTimeLocal(endDate),
    category: 'Sport',
    contact: 'Demo Veranstalter\ninfo@bazarpro.de',
  });
  await expect(page.getByText('Basar angelegt')).toBeVisible();
  // A new event opens right away
  await page.waitForURL(/\/events\/view\/[^/]+/);
  return extractEventId(page.url());
}

async function joinEventAsSeller(page: Page, eventId: string) {
  await page.goto(`/public-events/${eventId}`);

  await expect(page.getByRole('button', { name: 'Als Verkäufer anmelden' })).toBeVisible();

  await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).click();
  const firstNameField = page.getByRole('textbox', { name: 'Vorname' });
  if (await firstNameField.isVisible({ timeout: 5000 }).catch(() => false)) {
    await fillProfileForm(page);
  }

  await page.getByRole('button', { name: 'Anmelden bestätigen' }).click();
  await expect(page.getByText(/^Anmeldung erfolgreich!/)).toBeVisible();
}

async function assignCoOrganizer(page: Page, eventId: string) {
  await page.goto(`/events/view/${eventId}`);
  const participantsButton = page
    .getByRole('navigation')
    .getByRole('button', { name: 'Verkäufer', exact: true });
  await expect(participantsButton).toBeVisible();
  await participantsButton.click();

  await page.waitForURL('**/sellers');
  await expect(page.getByRole('heading', { name: 'Verkäufer & Helfer' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Demo Seller/i })).toBeVisible();
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
  await page.getByRole('menuitem', { name: 'Helfer hinzufügen' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Demo Seller/i })
    .click();
  await page.getByRole('button', { name: 'Als Helfer ernennen' }).click();
  await expect(page.getByText('wurde als Helfer hinzugefügt')).toBeVisible();
}

function buildDateOffset(days: number, hour: number, minute: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, minute, 0, 0);
  return date;
}

function formatDateTimeLocal(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function extractEventId(url: string) {
  const match = url.match(/\/events\/view\/([^/?#]+)/);
  if (!match) {
    throw new Error(`Konnte eventId nicht aus URL lesen: ${url}`);
  }
  return match[1];
}
