import { test, expect, snap, login, selectTab } from './fixtures';

/**
 * Applications for a place, the welcome text, and taking earlier sellers along: the bazaar
 * of applications.sql. Nothing is saved, dialogs are opened and closed.
 */

const ORGANIZER = 'petra.lindner@example.org';
const BAZAAR = '0a000000-0000-4000-8000-0000000000e2';
const PAGE = `/public-events/${BAZAAR}`;
const TEAM = `/events/view/${BAZAAR}`;

test('applications of the team', async ({ page }) => {
  await login(page, ORGANIZER, 'organizer');
  await page.goto(TEAM);
  await expect(
    page.getByTestId('overview-band').getByText('4 Bewerbungen warten auf dich')
  ).toBeVisible();
  await snap(page, 'applications-overview');

  await page.goto(`${TEAM}/applications`);
  await expect(page.getByTestId('application')).toHaveCount(4);
  await snap(page, 'applications-list');

  // Two places are left: three at once are too many
  await page.getByRole('checkbox', { name: 'Alle auswählen' }).click();
  await expect(page.getByText('Nur noch 2 Plätze sind frei.')).toBeVisible();
  await snap(page, 'applications-too-many');
  await page.getByRole('checkbox', { name: '4 ausgewählt' }).click();

  await page.getByRole('checkbox', { name: 'Mira Aydin auswählen' }).click();
  await page.getByRole('button', { name: 'Ablehnen' }).first().click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await snap(page, 'applications-decline', { viewport: true });
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await selectTab(page, /^Warteliste/);
  await snap(page, 'applications-waiting');
});

test('welcome text and applications in the settings', async ({ page }) => {
  await login(page, ORGANIZER, 'organizer');
  await page.goto(`${TEAM}/settings?tab=registration`);
  // The bar for saving lies over the page: from the switch down
  await snap(page, 'applications-settings', {
    viewport: true,
    from: page.getByText('Verkäufer bewerben sich um einen Platz'),
  });
  await page.goto(`${TEAM}/settings?tab=logistics`);
  await expect(page.getByTestId('welcome-text')).toBeVisible();
  await snap(page, 'applications-welcome-text', {
    viewport: true,
    from: page.getByLabel('Text an deine Verkäufer'),
  });
});

test('earlier sellers and their numbers', async ({ page }) => {
  await login(page, ORGANIZER, 'organizer');
  await page.goto(`${TEAM}/regulars`);
  await page.getByRole('button', { name: 'Aus früherem Basar übernehmen' }).click();
  await expect(page.getByRole('dialog').getByText('Mira Aydin')).toBeVisible();
  await snap(page, 'applications-earlier-sellers', { viewport: true });
});

test('the applicant', async ({ page }) => {
  await login(page, 'nadja.petrov@example.org');
  await expect(page.getByRole('heading', { name: 'Meine Bewerbungen' })).toBeVisible();
  await snap(page, 'applications-mine');
  await page.goto(PAGE);
  await expect(page.getByTestId('my-application')).toBeVisible();
  await snap(page, 'applications-status');
});

test('applying', async ({ page }) => {
  // Has not applied: the organizer's bazaar seen by another account with a full profile
  await login(page, 'anna.schmidt@example.org');
  await page.goto(PAGE);
  await page.getByRole('button', { name: 'Um einen Platz bewerben' }).click();
  await page.getByLabel('Zugangscode').fill('LINDE');
  await page.getByRole('button', { name: 'Code bestätigen' }).click();
  await expect(page.getByLabel('Nachricht an das Team')).toBeVisible();
  await expect(page.getByText('Damit hast du noch keinen Platz')).toBeVisible();
  await snap(page, 'applications-apply', { viewport: true });
});

test('the seller with a place', async ({ page }) => {
  await login(page, 'emil.fuchs@example.org');
  await page.goto(`/my-bazaars/${BAZAAR}`);
  await expect(page.getByRole('heading', { name: 'Willkommen' })).toBeVisible();
  await snap(page, 'applications-welcome');
});
