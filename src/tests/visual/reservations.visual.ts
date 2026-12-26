import type { Page } from '@playwright/test';
import { SHOWCASE, USERS, eventId, expect, login, productId, snap, test } from './fixtures';
import { VISUAL_NOW } from './clock';

/**
 * Reserving items of the catalogue for pickup (#430). The answers are given here instead of
 * by the database: the projects run at the same time, and a held item is held for all.
 */

const HOUR = 3_600_000;
const PICKUP_UNTIL = VISUAL_NOW + 48 * HOUR;
const TREKKING = 'Trekkingrad Cube Touring 28"';
const FOLDING = 'Faltrad Brompton M6L';
const RESERVATION_ID = '00000000-0000-4000-8000-000000000430';

const answer = (page: Page, name: string, value: unknown) =>
  page.route(`**/api/query/${name}`, (route) => route.fulfill({ json: { value, topics: [] } }));

/** Changes the answer of the backend in this browser only. */
async function change(page: Page, name: string, edit: (value: never) => void) {
  await page.route(`**/api/query/${name}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    edit(body.value as never);
    await route.fulfill({ response, json: body });
  });
}

const takeReservations = (event: { features: object }) =>
  Object.assign(event.features, {
    reservations: true,
    reservationsEndAt: VISUAL_NOW + 24 * HOUR,
    reservationsPickupUntil: PICKUP_UNTIL,
  });

const reservation = {
  status: 'confirmed',
  number: 7,
  name: 'Erika Beispiel',
  confirmBy: VISUAL_NOW + HOUR / 2,
  pickupUntil: PICKUP_UNTIL,
  event: {
    _id: '00000000-0000-4000-8000-000000000001',
    title: SHOWCASE,
    place: 'Bürgerhalle',
    startDate: VISUAL_NOW,
    endDate: PICKUP_UNTIL,
  },
  items: [
    { title: TREKKING, price: 378 },
    { title: FOLDING, price: 600 },
  ],
  total: 978,
};

test('choosing items in the catalogue', async ({ page }) => {
  await change(page, 'events.getPublicEventForViewer', takeReservations);
  await answer(page, 'reservations.getReservedProducts', [productId(FOLDING, SHOWCASE)]);
  await page.goto(`/public-events/${eventId(SHOWCASE)}/products`);
  await page.getByRole('button', { name: /Trekkingrad.*auswählen/ }).click();
  await expect(page.getByText('1 Artikel ausgewählt')).toBeVisible();
  await snap(page, 'reservations-catalogue');
  await page.getByRole('button', { name: 'Reservieren', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await snap(page, 'reservations-dialog', { viewport: true });
});

test('the link of the mail', async ({ page }) => {
  await answer(page, 'reservations.getByToken', {
    ...reservation,
    status: 'pending',
    number: undefined,
  });
  await page.goto('/reservation#pending');
  await page.getByRole('button', { name: 'Reservierung bestätigen' }).waitFor();
  await snap(page, 'reservation-pending');

  await answer(page, 'reservations.getByToken', reservation);
  await page.goto('/');
  await page.goto('/reservation#confirmed');
  await page.getByText('Deine Abholnummer').waitFor();
  await snap(page, 'reservation-confirmed');
});

test('packing for the team', async ({ page }) => {
  await login(page, USERS.showcaseOrganizer, 'organizer');
  await change(page, 'events.getEvent', takeReservations);
  const items = [
    {
      productId: 'trekking',
      title: TREKKING,
      price: 378,
      sellerNumber: 12,
      sortCode: 1227,
      locationLabel: 'Reihe A',
    },
    {
      productId: 'folding',
      title: FOLDING,
      price: 600,
      sellerNumber: 4,
      sortCode: 456,
      internalNote: 'Kein Schloss',
    },
  ];
  const reservations = [
    {
      _id: RESERVATION_ID,
      number: 7,
      name: 'Erika Beispiel',
      email: 'erika@example.org',
      confirmedAt: VISUAL_NOW - HOUR,
      items,
    },
    {
      _id: RESERVATION_ID.replace('430', '431'),
      number: 5,
      name: 'Alex Muster',
      confirmedAt: VISUAL_NOW - 2 * HOUR,
      packedAt: VISUAL_NOW - HOUR,
      items: [{ ...items[0], title: 'Kinderrad Puky 20 Zoll', price: 72 }],
    },
    {
      _id: RESERVATION_ID.replace('430', '432'),
      number: 2,
      name: 'Kim Beispiel',
      confirmedAt: VISUAL_NOW - 3 * HOUR,
      closedAt: VISUAL_NOW - HOUR,
      closedAs: 'pickedUp',
      items: [{ ...items[0], title: 'Laufrad Woom 1', releasedAs: 'pickedUp' }],
    },
    {
      _id: RESERVATION_ID.replace('430', '433'),
      number: 1,
      name: 'Toni Muster',
      confirmedAt: VISUAL_NOW - 4 * HOUR,
      packedAt: VISUAL_NOW - 3 * HOUR,
      closedAt: VISUAL_NOW - HOUR,
      closedAs: 'cancelled',
      items: [{ ...items[1], title: 'Cityrad Pegasus Solero', releasedAs: 'closed' }],
    },
  ];
  await answer(page, 'reservations.listForTeam', {
    pickupUntil: PICKUP_UNTIL,
    pending: 1,
    reservations,
  });
  await page.goto(`/events/view/${eventId(SHOWCASE)}/reservations`);
  await expect(page.getByRole('article')).not.toHaveCount(0);
  await snap(page, 'reservations-team');
});

test('reserved items at the cash desk', async ({ page }) => {
  await login(page, USERS.showcaseOrganizer, 'organizer');
  const folding = productId(FOLDING, SHOWCASE);
  const held = {
    _id: RESERVATION_ID,
    number: 7,
    name: 'Erika Beispiel',
    until: PICKUP_UNTIL,
  };
  await answer(page, 'reservations.getForDesk', [
    { ...held, packed: true, productIds: [folding, productId(TREKKING, SHOWCASE)] },
  ]);
  await change(page, 'purchases.getCheckoutItem', (item: object) =>
    Object.assign(item, { reservation: held })
  );
  await page.goto(`/events/view/${eventId(SHOWCASE)}/checkout`);
  const code = page.getByLabel('Artikel-Code');
  await code.fill(folding);
  await code.press('Enter');
  await page.getByTestId('checkout-line').getByText('Reserviert für Nr. 7').waitFor();
  await snap(page, 'reservations-desk-held');
  await page.getByRole('button', { name: /^Reservierung abrufen/ }).click();
  await page.getByLabel('Abholnummer oder Name').waitFor();
  await snap(page, 'reservations-desk-call-up', { viewport: true });
  await page.getByRole('button', { name: /Erika Beispiel/ }).click();
  await expect(page.getByTestId('checkout-line')).toHaveCount(2);
  await snap(page, 'reservations-desk-pickup');
});
