import { test, expect, type Page } from '@playwright/test';
import { pickCategory, runBackend } from '../utils';

const UPCOMING_EVENT = 'Großer Winterflohmarkt';

test.describe.configure({ mode: 'serial' });

test.beforeAll('enable registration and e2e mail bypass', async () => {
  runBackend('featureFlags.set', {
    key: 'is_registration_enabled',
    value: true,
    description: 'Enables the registration page',
  });
  runBackend('featureFlags.set', {
    key: 'is_e2e_auth_skip_email',
    value: true,
    description: 'Skips SMTP delivery in E2E and stores auth verification codes for tests',
  });
});

test('1) Registrierung ohne EventID -> Onboarding-Auswahl kommt sofort', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const uniqueEmail = makeUniqueEmail('direct-register', testInfo.project.name);

  await registerAndVerify(page, uniqueEmail, '/register');
  await page.waitForURL('**/browse-events', { timeout: 30000 });

  await expect(page.getByRole('heading', { name: 'Willkommen bei BazarPro' })).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByRole('button', { name: 'Als Verkäufer teilnehmen' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Basar anlegen' })).toBeVisible();
});

test('2) Registrierung mit EventID + Neuer Artikel -> Onboarding nach Artikel hinzufügen', async ({
  page,
}, testInfo) => {
  test.setTimeout(240000);
  const uniqueEmail = makeUniqueEmail('join-create-product', testInfo.project.name);

  const eventTitle = await openUpcomingEvent(page);
  await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).click();
  await expect(page).toHaveURL(/\/register\?joinEventId=/);

  await registerAndVerify(page, uniqueEmail);

  await page.waitForURL(/\/public-events\/.+/, { timeout: 30000 });
  // The page opens the join dialog once and takes the parameter out of the URL
  await page.waitForURL((url) => !url.searchParams.has('openJoinDialog'), { timeout: 30000 });
  setProfileForE2E(uniqueEmail);
  await page.reload();
  await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).click();
  await expect(page.getByRole('heading', { name: /^Anmeldung für / })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('button', { name: 'Anmelden bestätigen' }).click();

  await expect(page.getByRole('heading', { name: 'Anmeldung erfolgreich!' })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('button', { name: 'Neuen Artikel erstellen' }).click();
  await page.waitForURL('**/products/new', { timeout: 30000 });

  await expect(page.getByRole('heading', { name: 'Willkommen bei BazarPro' })).not.toBeVisible();

  await fillAndCreateProduct(page, eventTitle, 'Produkt aus Event-Join Flow');
  await page.waitForURL('**/my-products', { timeout: 60000 });

  await expect(page.getByText(/^Schritt 1 von/)).toBeVisible({ timeout: 15000 });
});

test('3) Registrierung mit EventID + Event-Wizard schließen -> Onboarding sofort', async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  const uniqueEmail = makeUniqueEmail('join-close-wizard', testInfo.project.name);

  await openUpcomingEvent(page);
  await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).click();
  await expect(page).toHaveURL(/\/register\?joinEventId=/);

  await registerAndVerify(page, uniqueEmail);

  await page.waitForURL(/\/public-events\/.+/, { timeout: 30000 });
  // The page opens the join dialog once and takes the parameter out of the URL
  await page.waitForURL((url) => !url.searchParams.has('openJoinDialog'), { timeout: 30000 });
  setProfileForE2E(uniqueEmail);
  await page.reload();
  await page.getByRole('button', { name: 'Als Verkäufer anmelden' }).click();
  await expect(page.getByRole('heading', { name: /^Anmeldung für / })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('button', { name: 'Anmelden bestätigen' }).click();

  await expect(page.getByRole('heading', { name: 'Anmeldung erfolgreich!' })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('button', { name: 'Vorerst nicht, danke' }).click();

  await page.waitForURL('**/my-products', { timeout: 30000 });
  await expect(page.getByText(/^Schritt 1 von/)).toBeVisible({ timeout: 15000 });
});

function makeUniqueEmail(prefix: string, projectName: string): string {
  return `e2e-onboarding-${prefix}-${projectName.replace(/\s+/g, '-').toLowerCase()}-${Date.now()}@bazarpro.de`;
}

async function registerAndVerify(page: Page, email: string, registerPath?: string) {
  if (registerPath) {
    await page.goto(registerPath);
  }

  await page.getByTestId('register-emailfield').fill(email);
  await page.getByTestId('register-password').fill('Testpassword1!');
  await page.getByTestId('register-button-submit').click();

  await expect(page.getByTestId('form-email-verification')).toBeVisible();

  const verificationCode = await getVerificationCodeForEmail(email);
  await page.getByLabel('Verifizierungscode').fill(verificationCode);
  await page.getByRole('button', { name: 'E-Mail bestätigen' }).click();
}

/** A running bazaar takes no more items (#331): one of the demo that is still to come. */
async function openUpcomingEvent(page: Page): Promise<string> {
  await page.goto('/');
  await page.locator('[data-landing-event-card]').filter({ hasText: UPCOMING_EVENT }).click();
  await page.waitForURL(/\/public-events\/.+/, { timeout: 30000 });
  return (await page.getByRole('heading', { level: 1 }).first().innerText()).trim();
}

async function fillAndCreateProduct(page: Page, eventTitle: string, productTitle: string) {
  await page.getByLabel('Titel *').fill(productTitle);
  await page.getByLabel('Beschreibung').fill('E2E Testprodukt für Onboarding-Trigger');

  await page.getByRole('radio', { name: 'Gebraucht, wie neu' }).click();

  await pickCategory(page, 'Sport', 'Wintersport');

  await page.getByLabel('Preis (€) *').fill('25');

  const fileInputs = page.locator('input[type="file"]');
  const fileInputCount = await fileInputs.count();
  await fileInputs
    .nth(fileInputCount - 1)
    .setInputFiles('public/images/onboarding/dummyproduct-image.png');
  await expect(page.locator('img[alt^="Preview "]').first()).toBeVisible({ timeout: 15000 });

  const eventLabel = page.locator('label', { hasText: eventTitle }).first();
  if (await eventLabel.isVisible()) {
    await eventLabel.click();
  }

  await page.getByRole('button', { name: 'Artikel erstellen' }).click();
}

function setProfileForE2E(email: string) {
  runBackend('users.setProfileForE2E', { email });
}

async function getVerificationCodeForEmail(email: string) {
  for (let attempt = 1; attempt <= 12; attempt++) {
    try {
      const token = runBackend<string>('users.getE2eVerificationCode', { email });
      if (token) {
        return token;
      }
    } catch {
      // Wait for async token persistence.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Konnte keinen E2E-Verifizierungscode für ${email} abrufen.`);
}
