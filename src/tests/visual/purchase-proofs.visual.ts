import { test, expect, snap, login, USERS, SHOWCASE, eventId, productId } from './fixtures';
import { VISUAL_NOW } from './clock';
import type { PurchaseProof } from '../../lib/api/types';

test('purchase proof settings with automatic selection', async ({ page }) => {
  await login(page, USERS.showcaseOrganizer, 'organizer');
  await page.goto('/events/view/' + eventId(SHOWCASE) + '/settings?tab=items');
  await page.getByRole('checkbox', { name: 'Kaufnachweise' }).click();
  await page.getByRole('combobox', { name: 'Für welche Artikel?' }).selectOption('suggest');
  await page.getByRole('checkbox', { name: /Käufer dürfen dem Verkäufer/ }).click();
  await snap(page, 'purchase-proof-settings');
});

test('buyer proof with a bike code and optional consent', async ({ page }) => {
  // No writes to the shared visual fixture or real buyer links.
  const proof: PurchaseProof = {
    id: '00000000-0000-4000-8000-000000000001',
    event: 'Fahrradbörse Bürgerhalle',
    organizerContact: 'Radverein Ulm',
    title: 'E-Bike Kalkhoff Image 3.B',
    seller: 'Max Muster',
    address: 'Musterweg 3, 89073 Ulm',
    price: 2300,
    soldAt: VISUAL_NOW,
    attributes: [{ text: 'frameNumber', label: 'Rahmennummer', value: 'WBK123456' }],
    coding: 'EIN-12345',
    contact: true,
  };
  await page.route('**/api/mutation/purchases.openProofs', (route) =>
    route.fulfill({ json: { value: [proof], topics: [] } })
  );
  await page.goto('/proof#00000000-0000-4000-8000-000000000002');
  await expect(page.getByText('EIN-12345')).toBeVisible();
  await snap(page, 'purchase-proof-buyer');
  await page.getByLabel('Vor- und Nachname').fill('Erika Beispiel');
  await page.getByLabel('E-Mail-Adresse', { exact: true }).fill('erika@example.org');
  await page.getByLabel(/Ich willige ein/).check();
  await expect(page.getByRole('button', { name: 'Daten an Verkäufer senden' })).toBeEnabled();
  await snap(page, 'purchase-proof-consent');
});

test('cash desk preselects only the high-value bike', async ({ page }) => {
  await login(page, USERS.showcaseOrganizer, 'organizer');
  // Override only this browser's policy, leaving the other projects' event intact.
  await page.route('**/api/query/events.getEvent', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.value.features.purchaseProofs = {
      mode: 'suggest',
      minimum: 250,
      categories: [],
      contact: true,
      address: false,
    };
    await route.fulfill({ response, json: body });
  });
  await page.goto('/events/view/' + eventId(SHOWCASE) + '/checkout');
  const code = page.getByLabel('Artikel-Code');
  for (const title of ['Faltrad Brompton M6L', 'Kinderrad Puky 20 Zoll']) {
    await code.fill(productId(title, SHOWCASE));
    await code.press('Enter');
  }
  await expect(page.getByRole('checkbox', { name: /Faltrad Brompton/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Kinderrad Puky/ })).not.toBeChecked();
  await page.getByLabel(/Fahrradcodierung/).fill('EIN-12345');
  await code.focus();
  await snap(page, 'purchase-proof-checkout');
});
