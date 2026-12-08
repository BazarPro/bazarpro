import { test, expect, snap, USERS } from './fixtures';

/** Logging in, registering and a forgotten password, with their errors. */

test('login', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByTestId('button-login-submit')).toBeVisible();
  await snap(page, 'auth-login');

  // Empty form: the field the browser marks as missing; its own bubble comes and goes on a
  // timer of the browser, a click beside the form closes it
  await page.getByTestId('button-login-submit').click();
  await expect(page.locator('#email')).toBeFocused();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await snap(page, 'auth-login-empty');

  await page.locator('#email').fill(USERS.seller);
  await page.locator('#password').fill('falsches-passwort');
  await page.getByTestId('button-login-submit').click();
  await page.waitForLoadState('networkidle');
  await snap(page, 'auth-login-wrong-password');
});

test('forgot password', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Passwort vergessen?' }).click();
  await page.waitForLoadState('networkidle');
  await snap(page, 'auth-forgot-password');

  await page.goto('/password-reset-request');
  await page.waitForLoadState('networkidle');
  await snap(page, 'auth-password-reset-request');
});

test('register', async ({ page }) => {
  await page.goto('/register');
  await page.waitForLoadState('networkidle');
  await snap(page, 'auth-register');

  const submit = page.getByRole('button', { name: /Registrieren|Konto erstellen|Weiter/ }).first();
  if (await submit.isVisible()) {
    await submit.click();
    await snap(page, 'auth-register-empty');
  }
});

test('email not confirmed yet', async ({ page }) => {
  await page.goto('/login');
  await page.locator('#email').fill(USERS.unverified);
  await page.locator('#password').fill('123456');
  await page.getByTestId('button-login-submit').click();
  await page.waitForLoadState('networkidle');
  await snap(page, 'auth-login-unverified');
});
