import type { Page } from '@playwright/test';
import {
  test,
  expect,
  snap,
  settle,
  login,
  USERS,
  KIDS_BAZAAR,
  SHOWCASE,
  eventId,
  productId,
} from './fixtures';
import { VISUAL_NOW } from './clock';
import type { api } from '../../lib/api/functions';
import type { DonationItem, FunctionReturnType, Id } from '../../lib/api/types';

/**
 * What happens to unsold items: donations (#423) and the pickup pass (#420). The answers are
 * made up here, as all projects share one database and a pass is used only once.
 */

const HOUR = 3600_000;
const TOKEN = 'VisualTestPickupPassToken0123456789abcdefgh';
type Pass = FunctionReturnType<typeof api.pickupPasses.getMine>;

const answer = (page: Page, name: string, value: unknown) =>
  page.route(`**/api/${name}`, (route) => route.fulfill({ json: { value, topics: [] } }));

test('donation settings', async ({ page }) => {
  await login(page, USERS.showcaseOrganizer, 'organizer');
  await page.goto(`/events/view/${eventId(SHOWCASE)}/settings?tab=items`);
  await page.getByRole('checkbox', { name: 'Restware spenden' }).click();
  await page.getByLabel('Wofür wird gespendet?').fill('Kleiderkammer der Gemeinde');
  await snap(page, 'leftovers-settings');
});

test('donations and pickup pass of a seller', async ({ page }) => {
  const bazaar = eventId(KIDS_BAZAAR);
  await page.route('**/api/query/events.getMyRegisteredEvents', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const event of body.value) {
      event.features = {
        ...event.features,
        donations: true,
        donationPurpose: 'Kleiderkammer der Gemeinde',
      };
    }
    await route.fulfill({ response, json: body });
  });
  const item = (index: number, more: Partial<DonationItem>): DonationItem => ({
    productId: `00000000-0000-4000-8000-00000000000${index}` as Id<'products'>,
    title: 'Winterjacke',
    price: 12,
    status: 'available',
    released: false,
    changeable: true,
    autoReturned: false,
    reprint: false,
    ...more,
  });
  await answer(page, 'query/donations.getMyItems', [
    item(1, { size: '104', released: true }),
    item(2, { title: 'Holzpuzzle mit Tieren', price: 4.5 }),
    item(3, { title: 'Bilderbücher, 5 Stück', price: 5, released: true }),
    item(4, { title: 'Gummistiefel', price: 3, status: 'donated', changeable: false }),
  ]);
  let mine: Pass = { possible: true, openCount: 1, pass: undefined };
  await page.route('**/api/query/pickupPasses.getMine', (route) =>
    route.fulfill({ json: { value: mine, topics: [] } })
  );
  await answer(page, 'mutation/pickupPasses.create', {
    token: TOKEN,
    validUntil: VISUAL_NOW + 30 * HOUR,
  });

  await login(page, USERS.seller);
  await page.goto(`/my-products/leftovers?event=${bazaar}`);
  await expect(page.getByRole('checkbox', { name: /Holzpuzzle/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abholschein erstellen' })).toBeEnabled();
  await snap(page, 'leftovers-seller');

  // A made-up answer sends no update, so the pass is there before it is asked for again
  mine = {
    possible: true,
    openCount: 1,
    pass: { state: 'valid', createdAt: VISUAL_NOW, validUntil: VISUAL_NOW + 30 * HOUR },
  };
  await page.reload();
  await page.getByRole('button', { name: 'Neuen Link erstellen' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Neuen Link erstellen' }).click();
  await expect(page.getByText(TOKEN)).toBeVisible();
  await snap(page, 'leftovers-pass-link');
});

test('pickup pass of the person who picks up', async ({ page }) => {
  await answer(page, 'query/pickupPasses.getByToken', {
    state: 'valid',
    eventTitle: KIDS_BAZAAR,
    validUntil: VISUAL_NOW + 30 * HOUR,
    place: 'Turnhalle Kita Sonnenschein, Lindenstraße 4, 89073 Ulm',
    pickupStart: VISUAL_NOW + 5 * HOUR,
    pickupEnd: VISUAL_NOW + 6 * HOUR,
    sellerNumber: 7,
  });
  await page.goto(`/pickup#${TOKEN}`);
  await expect(page.getByText('Verkäufernummer 7')).toBeVisible();
  await snap(page, 'leftovers-bearer');
});

test('scanned pickup pass', async ({ page }) => {
  const bazaar = eventId(SHOWCASE);
  await answer(page, 'query/pickupPasses.check', {
    state: 'valid',
    eventTitle: SHOWCASE,
    sellerId: '00000000-0000-4000-8000-000000000009',
    sellerNumber: 3,
    validUntil: VISUAL_NOW + 30 * HOUR,
    items: [
      { productId: productId('Faltrad Brompton M6L', SHOWCASE), title: 'Faltrad Brompton M6L' },
      {
        productId: productId('Kinderrad Puky 20 Zoll', SHOWCASE),
        title: 'Kinderrad Puky 20 Zoll',
        locationLabel: 'Regal 4',
      },
    ],
    missingTitles: [],
    donationCount: 2,
    paidOut: false,
  });
  await login(page, USERS.showcaseOrganizer, 'organizer');
  await page.goto(`/events/view/${bazaar}/products`);
  await page.getByRole('main').getByRole('button', { name: 'QR-Code scannen' }).first().click();
  const field = page.getByRole('textbox', { name: 'Manuell' });
  await field.fill(`${new URL(page.url()).origin}/pickup#${TOKEN}`);
  await field.press('Enter');
  // Only the card: around it is the picture of the camera
  const card = page.getByTestId('scanned-pass');
  await expect(card).toContainText('Regal 4');
  await settle(page);
  await expect(card).toHaveScreenshot('leftovers-scanned-pass.png');
});
