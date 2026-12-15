import { test, expect, type Page } from '@playwright/test';
import { runBackend, isOverview } from '../utils';
import { fillEventWizard } from '../helpers/eventForm';

test.describe('profile page', () => {
  test.beforeAll('enable e2e mail bypass', async () => {
    runBackend('featureFlags.set', {
      key: 'is_e2e_auth_skip_email',
      value: true,
      description: 'Skips SMTP delivery in E2E',
    });
  });

  test('updates profile and validates invalid inputs', async ({ page }, testInfo) => {
    const uniqueTag = testInfo.project.name.replace(/\s+/g, '-');
    const firstName = `E2E-${uniqueTag}`;
    const lastName = 'Profile';

    await login(page, 'user1@bazarpro.de', '123456');
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Kontoverwaltung' })).toBeVisible();

    await page.locator('#phone').fill('abc');
    await page.locator('#zipCode').fill('123');
    await expect(page.getByRole('button', { name: 'Profil aktualisieren' })).toBeVisible();
    await page.getByRole('button', { name: 'Profil aktualisieren' }).click();

    await expect(page.getByText('Ungültiges Telefonnummer-Format')).toBeVisible();
    await expect(page.getByText('Ungültige Postleitzahl für dieses Land')).toBeVisible();

    await page.locator('#firstName').fill(firstName);
    await page.locator('#lastName').fill(lastName);
    await page.locator('#phone').fill('+49 123 456789');
    await page.locator('#street').fill('Musterstraße 1');
    await page.locator('#zipCode').fill('89073');
    await page.locator('#city').fill('Ulm');
    await page.locator('#country').selectOption('DE');
    await page.getByRole('button', { name: 'Profil aktualisieren' }).click();

    await expect(page.getByText('Profil erfolgreich aktualisiert!')).toBeVisible();

    await page.reload();
    await expect(page.locator('#firstName')).toHaveValue(firstName);
    await expect(page.locator('#lastName')).toHaveValue(lastName);
    await expect(page.locator('#zipCode')).toHaveValue('89073');
  });

  test('shows digital id and allows data export', async ({ page }) => {
    await login(page, 'user2@bazarpro.de', '123456');
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Kontoverwaltung' })).toBeVisible();

    await page.getByRole('button', { name: 'Ausweis anzeigen' }).click();
    await expect(page.getByText(/Gültig für \d+s/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Jetzt aktualisieren' })).toBeVisible();
    const qrCode = page.getByRole('img', { name: 'QR-Code' });
    await expect(qrCode).toBeVisible();
    const pathCount = await qrCode.locator('path').count();
    expect(pathCount).toBeGreaterThan(0);

    const qrMarkupBefore = await qrCode.innerHTML();
    await page.getByRole('button', { name: 'Jetzt aktualisieren' }).click();
    await expect
      .poll(async () => await qrCode.innerHTML(), {
        message: 'QR-Code sollte sich nach manueller Aktualisierung ändern',
      })
      .not.toBe(qrMarkupBefore);

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Daten extrahieren (JSON)' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^bazarpro-data-export-\d{4}-\d{2}-\d{2}\.json$/);
  });

  test('shows inline error for wrong old password', async ({ page }) => {
    await login(page, 'user3@bazarpro.de', '123456');
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Kontoverwaltung' })).toBeVisible();

    await page.locator('#oldPassword').fill('falsch123');
    await page.locator('#newPassword').fill('SicheresPasswort1!');
    await expect(page.getByRole('button', { name: 'Passwort aktualisieren' })).toBeVisible();
    await page.getByRole('button', { name: 'Passwort aktualisieren' }).click();

    await expect(
      page.getByText('Das aktuelle Passwort stimmt nicht. Bitte überprüfe deine Eingabe.')
    ).toBeVisible();
  });

  test('shows validation errors for password form', async ({ page }) => {
    await login(page, 'user3@bazarpro.de', '123456');
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Kontoverwaltung' })).toBeVisible();

    await page.locator('#oldPassword').fill('123456');
    await page.locator('#newPassword').fill('Kurz1!');
    await page.getByRole('button', { name: 'Passwort aktualisieren' }).click();
    await expect(
      page.locator('p.text-xs').filter({ hasText: 'Mindestens 10 Zeichen' }).first()
    ).toBeVisible();

    await page.locator('#oldPassword').fill('');
    await page.locator('#newPassword').fill('SicheresPasswort1!');
    await page.getByRole('button', { name: 'Passwort aktualisieren' }).click();
    await expect(page.getByText('Altes Passwort ist erforderlich')).toBeVisible();
  });

  test('changes password successfully', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name.includes('firefox'),
      'Destruktiver Password-Change wird nur einmal in Chromium getestet.'
    );

    await login(page, 'user5@bazarpro.de', '123456');
    await page.goto('/account');

    await page.getByLabel('Aktuelles Passwort').fill('123456');
    await page.getByLabel('Neues Passwort setzen').fill('NeuesSicheresPasswort1!');
    await page.getByRole('button', { name: 'Passwort aktualisieren' }).click();

    await expect(page.getByText('Passwort erfolgreich geändert!')).toBeVisible({ timeout: 10000 });
  });

  test.describe('Account Deletion', () => {
    test.describe.configure({ mode: 'serial', timeout: 60000 });

    // eslint-disable-next-line no-empty-pattern
    test.beforeEach(async ({}, testInfo) => {
      test.skip(
        testInfo.project.name !== 'auth chromium',
        'Destruktiver Account-Delete wird nur einmal in Chromium getestet.'
      );
    });

    test('account deletion does not work when being organizer of event', async ({
      page,
    }, testInfo) => {
      await login(page, 'user4@bazarpro.de', '123456');
      await openTestEvent(page, testInfo.retry);
      await page.waitForURL(/\/events\/view\/[^/]+/, { timeout: 15000 });
      const settings = new URL(page.url()).pathname + '/settings';
      await page.goto('/account');
      await page.getByRole('button', { name: 'Konto löschen' }).click();
      await page.getByRole('button', { name: 'Ja, Konto löschen' }).click();
      await expect(
        page.getByText('Account kann nicht gelöscht werden, da du Organisator eines Basars bist.')
      ).toBeVisible({ timeout: 10000 });

      await page.goto(settings);
      await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();

      await page.getByRole('button', { name: 'Basar löschen' }).click();
      await page.getByRole('button', { name: 'Löschen', exact: true }).click();
      await expect(page.getByText('Dein erster Basar')).toBeVisible({
        timeout: 10000,
      });
    });

    test('deletes account and cannot login afterwards', async ({ page }) => {
      const email = 'user4@bazarpro.de';
      await login(page, email, '123456');
      await page.goto('/account');
      await page.getByRole('button', { name: 'Konto löschen' }).click();
      await page.getByRole('button', { name: 'Ja, Konto löschen' }).click();
      await expect(page.getByText('Konto erfolgreich gelöscht.')).toBeVisible();

      await page.goto('/login');
      await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(email);
      await page.getByRole('textbox', { name: 'Passwort' }).fill('123456');
      await page.getByTestId('button-login-submit').click();
      await expect(page.getByRole('alert')).toContainText(
        'Dein Account wurde gelöscht. Du kannst deinen Account durch den Button unten reaktivieren.'
      );
      await expect(page.getByTestId('button-login-submit')).toContainText('Account reaktivieren');
      await page.getByTestId('button-login-submit').click();
      await expect(
        page.getByText('Account erfolgreich reaktiviert. Du kannst dich jetzt anmelden.')
      ).toBeVisible({ timeout: 10000 });
      await page.getByTestId('button-login-submit').click();

      // Now on verification screen - complete it to leave account clean
      await expect(page.getByRole('heading', { name: 'Prüfe dein Postfach' })).toBeVisible({
        timeout: 10000,
      });
      const code = await getVerificationCodeForEmail(email);
      await page.getByLabel('Verifizierungscode').fill(code);
      await page.getByRole('button', { name: 'E-Mail bestätigen' }).click();
      await page.waitForURL(isOverview, { timeout: 20000 });
    });
  });
});

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(email);
  await page.getByRole('textbox', { name: 'Passwort' }).fill(password);
  await page.getByTestId('button-login-submit').click();

  const reactivationButton = page.getByRole('button', { name: 'Account reaktivieren' });
  const errorAlert = page.getByTestId('alert-wrong-login');
  const verificationHeader = page.getByRole('heading', { name: 'Prüfe dein Postfach' });

  try {
    await Promise.race([
      page.waitForURL(isOverview, { timeout: 15000 }),
      reactivationButton.waitFor({ state: 'visible', timeout: 15000 }),
      errorAlert.waitFor({ state: 'visible', timeout: 15000 }),
      verificationHeader.waitFor({ state: 'visible', timeout: 15000 }),
    ]);
  } catch {
    // Ignore timeout error from race
  }

  if (await errorAlert.isVisible()) {
    const errorText = await errorAlert.textContent();
    throw new Error(`Login failed for ${email}: ${errorText}`);
  }

  if (await reactivationButton.isVisible()) {
    await reactivationButton.click();
    await expect(
      page.getByText('Account erfolgreich reaktiviert. Du kannst dich jetzt anmelden.')
    ).toBeVisible({ timeout: 10000 });
    await page.getByTestId('button-login-submit').click();
    // After clicking login again, we might hit the verification screen
    await expect(page.getByRole('heading', { name: 'Prüfe dein Postfach' })).toBeVisible({
      timeout: 10000,
    });
  }

  if (await verificationHeader.isVisible()) {
    const code = await getVerificationCodeForEmail(email);
    await page.getByLabel('Verifizierungscode').fill(code);
    await page.getByRole('button', { name: 'E-Mail bestätigen' }).click();
  }

  await page.waitForURL(isOverview, { timeout: 20000 });
}

async function openTestEvent(page: Page, retry: number) {
  const title = 'Test Veranstaltung';
  // A retry can start with the event left by a timeout before cleanup.
  if (retry) {
    await page.goto('/my-events');
    const current = page.getByTestId('current-event');
    await expect(current.or(page.getByText('Dein erster Basar'))).toBeVisible();
    if (await current.isVisible()) {
      await expect(current.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await current.getByRole('button', { name: 'Verwalten' }).click();
      return;
    }
  }

  await page.goto('/events/new');
  await fillEventWizard(page, {
    title,
    description: 'Das ist eine Default Test Veranstaltung',
    location: 'Ulm',
    start: '2099-01-01T22:10',
    end: '2100-01-01T22:10',
    category: 'Kleidung',
    contact: 'Kontaktdaten Veranstalter 1',
  });
}

async function getVerificationCodeForEmail(email: string) {
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      const token = runBackend<string>('users.getE2eVerificationCode', { email });
      if (token && token !== 'null') {
        return token;
      }
    } catch {
      // Wait for async persistence.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Konnte keinen E2E-Verifizierungscode für ${email} abrufen.`);
}
