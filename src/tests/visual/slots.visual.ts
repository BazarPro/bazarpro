import type { Page } from '@playwright/test';
import { test, expect, snap, openAndSnap, login, eventId, USERS, SKI_BAZAAR } from './fixtures';
import type { Attendee, OpenSlot, SlotPurpose, TeamSlot } from '../../shared/timeSlots';

/**
 * Time slots (#427) and further dates (#422) for the team, sellers and visitors. The dates
 * come from min-commission.sql, the slots are answers in this browser only.
 */

const HALF_HOUR = 30 * 60_000;
const DROPOFF = Date.parse('2027-03-21T15:00:00Z');
const ENTRY = Date.parse('2027-03-22T08:00:00Z');

/** One slot after the other; `taken` of ten places in each */
function slots(purpose: SlotPurpose, from: number, taken: number[]): TeamSlot[] {
  return taken.map((count, index) => ({
    _id: `${purpose}-${index}`,
    purpose,
    start: from + index * HALF_HOUR,
    end: from + (index + 1) * HALF_HOUR,
    capacity: 10,
    taken: count,
    arrived: index === 0 ? 6 : 0,
    bookings: count,
    unreachable: index === 0 ? 1 : 0,
  }));
}
const TEAM = [
  ...slots('dropoff', DROPOFF, [10, 7, 4, 0]),
  ...slots('entry', ENTRY, [10, 8, 3, 0, 0]),
];
const OPEN: OpenSlot[] = TEAM.map(({ _id, purpose, start, end, taken }) => ({
  _id,
  purpose,
  start,
  end,
  free: 10 - taken,
}));
const BOOKINGS: Attendee[] = [
  { name: 'Familie Özdemir-Schmidt', places: 5, arrivedAt: ENTRY },
  { name: 'Mia Beck', places: 3 },
  { name: 'Frau Maier (Telefon)', places: 1 },
].map((booking, index) => ({
  _id: `booking-${index}`,
  slotId: 'entry-0',
  purpose: 'entry',
  start: ENTRY,
  end: ENTRY + HALF_HOUR,
  ...booking,
}));

// A page still asking when its test ends is no failure
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

async function answer(page: Page, query: string, value: unknown) {
  await page.route(`**/api/query/slots.${query}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, value } });
  });
}

const skiLine = () => ({
  _id: eventId(SKI_BAZAAR),
  title: SKI_BAZAAR,
  place: 'Mehrzweckhalle Blaustein',
  startDate: ENTRY,
  endDate: Date.parse('2027-03-22T13:00:00Z'),
});

test('time slots of the team', async ({ page }) => {
  await answer(page, 'overview', TEAM);
  await answer(page, 'bookings', BOOKINGS);
  await login(page, USERS.skiOrganizer, 'organizer');
  await page.goto(`/events/view/${eventId(SKI_BAZAAR)}/slots`);
  const create = page.getByRole('button', { name: 'Zeitfenster anlegen: Abholung' });
  await expect(create).toBeVisible();
  await snap(page, 'slots-team');
  await openAndSnap(page, create, 'slots-create');
  await openAndSnap(page, page.getByRole('button', { name: /^9:00–9:30/ }), 'slots-bookings');
});

test('further dates in the settings', async ({ page }) => {
  await login(page, USERS.skiOrganizer, 'organizer');
  await page.goto(`/events/view/${eventId(SKI_BAZAAR)}/settings?tab=logistics`);
  await expect(page.getByLabel('Was findet statt?').first()).toHaveValue('Zweiter Abgabetag');
  await snap(page, 'slots-settings');
});

test('booking as a seller', async ({ page }) => {
  await answer(page, 'forEvent', {
    slots: OPEN,
    mine: [{ _id: 'mine', slotId: 'dropoff-1', purpose: 'dropoff', arrived: false }],
  });
  await login(page, 'aylin.demir@example.org');
  await page.goto(`/my-bazaars/${eventId(SKI_BAZAAR)}#zeitfenster`);
  await page.getByRole('button', { name: 'Abgabe: Zeit ändern' }).click();
  await snap(page, 'slots-seller');
});

test('reserving an entry as a visitor', async ({ page }) => {
  await answer(page, 'entry', {
    event: skiLine(),
    slots: OPEN.filter(({ purpose }) => purpose === 'entry'),
  });
  await page.goto(`/public-events/${eventId(SKI_BAZAAR)}/entry`);
  await page.getByRole('button', { name: /^10:00–10:30/ }).click();
  await snap(page, 'slots-entry');

  const reservation = {
    event: skiLine(),
    start: ENTRY,
    end: ENTRY + HALF_HOUR,
    name: 'Mia Beck',
    places: 3,
    arrived: false,
  };
  await answer(page, 'byToken', { ...reservation, confirmBy: Date.parse('2027-03-13T12:30:00Z') });
  await page.goto('/slot#beispiel');
  await expect(page.getByRole('button', { name: 'Reservierung bestätigen' })).toBeVisible();
  await snap(page, 'slots-reservation-pending');

  await answer(page, 'byToken', { ...reservation, code: 'AB23CD' });
  await page.reload();
  await expect(page.getByText('AB23CD')).toBeVisible();
  await snap(page, 'slots-reservation');
});
