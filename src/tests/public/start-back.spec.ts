import { expect, test } from '@playwright/test';

/**
 * The start buttons pass through `/start/*`, which only redirects. "Zurück" on the page it
 * leads to has to return to the marketing page, not into the redirect again.
 */
test('"Zurück" after a start button leads back to the start page', async ({ page }) => {
  await page.goto('/');
  // To the registration, or to the login while registration is closed: both have "Zurück"
  await page.locator('a[href="/start/seller"]').first().click();
  await expect(page).toHaveURL(/\/(register\?role=participant|login\?redirect=%2Fmy-products)$/);
  await page.getByRole('button', { name: 'Zurück' }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
});
