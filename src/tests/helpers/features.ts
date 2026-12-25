import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { runBackend, isOverview } from '../utils';

export const PASSWORD = '123456';
export const ORGANIZER = 'user1@bazarpro.de';
export const ADMIN = 'admin@bazarpro.de';
export const SELLER = 'seller@bazarpro.de';
// Showcase-only accounts; profile.spec changes user4/user5 in parallel
export const BUYER = 'kaeufer1@bazarpro.de';
export const OTHER_BUYER = 'kaeufer2@bazarpro.de';
export const RETURN_SELLER = 'user3@bazarpro.de';

export interface Showcase {
  eventId: string;
  walkInId: string;
  products: {
    trekking: string;
    mtb: string;
    city: string;
    kids: string;
    road: string;
    balance: string;
    ebike: string;
    holland: string;
    folding: string;
  };
}

/**
 * Creates a fresh running event with every feature switched on (see backend/src/demo/core.rs). Each test gets its own, so parallel browsers do not collide.
 */
export function createShowcase(testInfo: TestInfo, name: string): Showcase & { title: string } {
  const tag = testInfo.project.name.replace(/\s+/g, '-').toLowerCase();
  const title = `E2E ${name} ${tag} ${Date.now()}`;
  return { ...runBackend<Showcase>('seed.createFeatureShowcase', { title }), title };
}

export async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(email);
  await page.getByRole('textbox', { name: 'Passwort' }).fill(PASSWORD);
  await page.getByTestId('button-login-submit').click();
  await page.waitForURL(isOverview);
}

/** Logs in in a separate browser context, e.g. to act as buyer next to the seller. */
export async function loginAs(page: Page, email: string) {
  const context = await page.context().browser()!.newContext();
  const other = await context.newPage();
  await login(other, email);
  return other;
}

export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.getByText(text).first()).toBeVisible();
}

/**
 * The registration dialog asks demo buyers for phone and address first; other tests may
 * have saved them already. Ends at the button that confirms the registration.
 */
export async function completeProfile(dialog: Locator, button = 'Anmelden bestätigen') {
  const confirm = dialog.getByRole('button', { name: button });
  const phone = dialog.getByRole('textbox', { name: 'Telefonnummer' });
  const street = dialog.getByRole('textbox', { name: 'Straße und Hausnummer' });
  await expect(confirm.or(phone).or(street)).toBeVisible();
  if (await phone.isVisible()) {
    await phone.fill('0123456789');
    await dialog.getByRole('button', { name: 'Weiter' }).click();
  }
  await expect(confirm.or(street)).toBeVisible();
  if (await street.isVisible()) {
    await street.fill('Musterstraße 1');
    await dialog.getByRole('textbox', { name: 'Postleitzahl' }).fill('89073');
    await dialog.getByRole('textbox', { name: 'Ort' }).fill('Ulm');
    await dialog.getByRole('button', { name: 'Adresse speichern' }).click();
  }
  await expect(confirm).toBeVisible();
  return confirm;
}
