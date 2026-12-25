import { test, expect } from '@playwright/test';
import { runBackend } from '../utils';
import { BUYER, OTHER_BUYER, PASSWORD, expectToast, login } from '../helpers/features';

/** The bazaar search: its results on the map (#446) and as mails about new ones (#445). */

test.beforeAll(() => {
  runBackend('featureFlags.set', { key: 'is_e2e_auth_skip_email', value: true });
});

const SKI_BAZAAR = 'Skibasar Skiclub Blautal';

test('the map opens a bazaar and shows the same part again on the way back', async ({ page }) => {
  await page.goto('/bazaars?q=Ulm');
  await expect(page.getByRole('link', { name: SKI_BAZAAR })).toBeVisible();
  await page.getByRole('button', { name: 'Karte' }).click();
  const map = page.getByRole('group', { name: /^Karte der gefundenen Basare/ });
  await expect(map).toBeVisible();
  await expect(page).toHaveURL(/[?&]q=Ulm/);

  // Closer up the bazaars around Ulm come apart
  const marker = page.getByRole('button', { name: new RegExp(`^${SKI_BAZAAR}, `) });
  await expect(async () => {
    if (await marker.isVisible()) return;
    await page.getByRole('button', { name: 'Vergrößern' }).click();
    await expect(marker).toBeVisible({ timeout: 500 });
  }).toPass();
  await map.press('ArrowLeft');
  await expect(page).toHaveURL(/[?&]pos=/);
  const position = new URL(page.url()).searchParams.get('pos');

  await marker.click();
  const card = page.getByRole('region', { name: 'Ausgewählte Basare' });
  await expect(card).toContainText('89134 Blaustein');
  await card.getByRole('link', { name: `Zum Basar: ${SKI_BAZAAR}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: SKI_BAZAAR })).toBeVisible();

  await page.goBack();
  await expect(map).toBeVisible();
  await expect(marker).toBeVisible();
  expect(new URL(page.url()).searchParams.get('pos')).toBe(position);
});

test('mails about new bazaars nearby are switched on, changed and off', async ({ page }) => {
  await login(page, OTHER_BUYER);
  await page.goto('/browse-events?q=Ulm&km=50');
  await page.getByRole('button', { name: /^(Benachrichtigen|Mails zu neuen Basaren)/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Neue Basare per E-Mail' });
  await dialog.getByLabel('PLZ oder Ort').fill('Nirgendwo');
  await dialog.getByRole('button', { name: /^(E-Mails einschalten|Speichern)$/ }).click();
  await expect(dialog).toContainText('Diesen Ort kennen wir nicht.');
  await dialog.getByLabel('PLZ oder Ort').fill('ulm');
  await dialog.getByLabel('Umkreis').selectOption('50');
  await dialog.getByRole('radio', { name: 'Einkaufen' }).click();
  await dialog.getByRole('button', { name: /^(E-Mails einschalten|Speichern)$/ }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Mails zu neuen Basaren: Ulm, 50 km. Ändern' })
  ).toBeVisible();

  // The same in the account, where a switch pauses them
  await page.goto('/account#notifications');
  const toggle = page.getByRole('checkbox', { name: 'Neue Basare in deiner Nähe' });
  await expect(toggle).toBeChecked();
  // Shown at once, stored a moment later
  const saved = page.waitForResponse((response) => response.url().includes('/api/mutation/'));
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await saved;
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await page.getByRole('button', { name: 'Ändern' }).click();
  await page.getByRole('button', { name: 'Ort löschen' }).click();
  await expectToast(page, 'Du bekommst keine Mails zu neuen Basaren mehr.');
  await expect(page.getByRole('button', { name: 'Neue Basare in deiner Nähe' })).toBeVisible();
});

test('a search without an account does not end in a dead end (#487)', async ({ page }) => {
  await page.goto('/bazaars?q=Flensburg&km=10');
  await expect(page.getByText(/Im Umkreis von 10 km gibt es gerade keinen Basar/)).toBeVisible();
  await page.getByRole('link', { name: 'Bei neuen Basaren benachrichtigen' }).click();
  await page.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(BUYER);
  await page.getByRole('textbox', { name: 'Passwort' }).fill(PASSWORD);
  await page.getByTestId('button-login-submit').click();

  // The place and the radius are still there
  const dialog = page.getByRole('dialog', { name: 'Neue Basare per E-Mail' });
  await expect(dialog.getByLabel('PLZ oder Ort')).toHaveValue('Flensburg');
  await expect(dialog.getByLabel('Umkreis')).toHaveValue('10');
  await expect(dialog.getByRole('radio', { name: 'Beides' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/browse-events\?q=Flensburg&km=10$/);
});

test('a bazaar is found by the name of its place', async ({ page }) => {
  await page.goto('/bazaars');
  await page.getByLabel('PLZ, Ort oder Name des Basars').fill('blautal');
  await page.getByRole('button', { name: 'Suchen' }).click();
  await expect(page.getByRole('link', { name: SKI_BAZAAR })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^\d+ Basare? mit „blautal“/ })).toBeVisible();
});
