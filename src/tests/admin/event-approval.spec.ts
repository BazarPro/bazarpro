import { test, expect, type Page } from '@playwright/test';
import { fillEventWizard } from '../helpers/eventForm';
import { isOverview } from '../utils';

test.describe('event approval flow', () => {
  test('public event is hidden until approved by admin', async ({ page, browser }, testInfo) => {
    // The wizard and four pages, too much for the default limit on a busy machine
    test.setTimeout(90_000);
    const uniqueTag = testInfo.project.name.replace(/\s+/g, '-').toLowerCase();
    const eventTitle = `E2E Event Approval ${uniqueTag} ${Date.now()}`;
    const startDate = buildDateOffset(1, 10, 0);
    const endDate = buildDateOffset(2, 18, 0);

    await login(page, 'admin@bazarpro.de', '123456');
    const eventId = await createEvent(page, eventTitle, startDate, endDate);

    const anonContext = await browser.newContext();
    const anonPage = await anonContext.newPage();
    await anonPage.goto(`/public-events/${eventId}`);
    await expect(anonPage.getByText('Basar nicht gefunden.')).toBeVisible();

    // Where one checks it, one can approve it
    await page.goto(`/events/view/${eventId}/settings`);
    await expect(page.getByTestId('event-review')).toBeVisible();
    await expect(page.getByText(/Dein Basar wird geprüft/)).toHaveCount(0);
    await page.goto(`/public-events/${eventId}`);
    await page.getByTestId('event-review').getByRole('button', { name: 'Freigeben' }).click();
    await expect(page.getByText('Basar wurde freigegeben').first()).toBeVisible();
    await expect(page.getByTestId('event-review')).toHaveCount(0);

    await anonPage.reload();
    await expect(anonPage.getByRole('heading', { name: eventTitle })).toBeVisible();
    await anonContext.close();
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
    description: 'E2E Freigabe-Test',
    location: 'Leipzig',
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
