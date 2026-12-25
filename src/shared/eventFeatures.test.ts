import { describe, expect, test } from 'vitest';
import {
  describeAttributes,
  getCategoryFields,
  fieldMaxLength,
  requirableFields,
  type CategoryField,
  sanitizeAttributes,
} from './categoryFields';
import {
  DEFAULT_EVENT_FEATURES,
  areOffersOpen,
  areQuestionsOpen,
  discountedPrice,
  getDiscountAvailability,
  getItemRegistrationState,
  getRegistrationState,
  getReservationState,
  reservationsEndTooEarly,
  missingInfoLabel,
  resolveEventFeatures,
} from './eventFeatures';

/** A field as admins define it (category_field_definitions). */
const field = (id: string, label: string, extra: Partial<CategoryField> = {}): CategoryField => ({
  _id: id,
  key: id,
  label,
  short: false,
  notFoundButton: false,
  ...extra,
});
const FRAME_NUMBER = field('frameNumber', 'Rahmennummer', { labelEn: 'Frame number' });
const BRAND = field('brand', 'Marke');
const SIZE = field('clothingSize', 'Größe', { key: 'size', short: true });

describe('category fields', () => {
  test('come with the category, as the server resolved them', () => {
    const categories = [{ _id: 'bikes', fieldList: [FRAME_NUMBER, BRAND] }, { _id: 'books' }];
    expect(getCategoryFields('bikes', categories)).toEqual([FRAME_NUMBER, BRAND]);
    expect(getCategoryFields('books', categories)).toEqual([]);
    expect(getCategoryFields('gone', categories)).toEqual([]);
    expect(getCategoryFields(undefined, categories)).toEqual([]);
    expect(getCategoryFields('bikes', undefined)).toEqual([]);
  });

  test('one per key can be required, short ones fit on the labels', () => {
    const shoeSize = field('shoeSize', 'Größe (EU)', { key: 'size', short: true });
    expect(requirableFields([FRAME_NUMBER, SIZE, shoeSize]).map((f) => f._id)).toEqual([
      'frameNumber',
      'clothingSize',
    ]);
    expect(requirableFields(undefined)).toEqual([]);
    expect(fieldMaxLength(SIZE)).toBe(7);
    expect(fieldMaxLength(BRAND)).toBe(120);
  });

  test('sanitize keeps known, non-empty, trimmed and shortened values', () => {
    const fields = [FRAME_NUMBER, BRAND, SIZE];
    expect(
      sanitizeAttributes(fields, {
        frameNumber: '  WBK 1  ',
        brand: '',
        colour: 'rot',
        size: '134/140/146',
      })
    ).toEqual({ frameNumber: 'WBK 1', size: '134/140' });
    expect(sanitizeAttributes(fields, { brand: '   ' })).toBeUndefined();
    expect(sanitizeAttributes(fields, undefined)).toBeUndefined();
  });

  test('describe lists values in category order with both names', () => {
    expect(
      describeAttributes([FRAME_NUMBER, BRAND], { brand: 'Cube', frameNumber: 'WBK 1' })
    ).toEqual([
      { label: 'Rahmennummer', labelEn: 'Frame number', text: 'frameNumber', value: 'WBK 1' },
      { label: 'Marke', labelEn: undefined, text: 'brand', value: 'Cube' },
    ]);
    expect(describeAttributes([BRAND], undefined)).toEqual([]);
  });
});

describe('event feature helpers', () => {
  test('a discounted price is a price in cents, half a cent up like on the server', () => {
    expect(discountedPrice(3.5, 25)).toBe(2.63);
    // 3.075, which a float holds as a bit less
    expect(discountedPrice(4.1, 25)).toBe(3.08);
    expect(discountedPrice(20, 25)).toBe(15);
    expect(discountedPrice(20)).toBe(20);
  });

  const HOUR = 60 * 60 * 1000;
  const now = 1_800_000_000_000;
  const running = { startDate: now - HOUR, endDate: now + HOUR };

  test('missing features fall back to the old behaviour', () => {
    expect(resolveEventFeatures({})).toEqual(DEFAULT_EVENT_FEATURES);
    // 'number' is what bazaars from before the universal labels stored
    for (const [stored, mark] of [
      ['number', 'universal'],
      ['universal', 'universal'],
      ['sellerNumber', 'sellerNumber'],
      ['none', 'none'],
    ]) {
      expect(resolveEventFeatures({ features: { labelMark: stored as 'none' } }).labelMark).toBe(
        mark
      );
    }
  });

  test('maximum discount is clamped to 1–50 and rounded', () => {
    expect(resolveEventFeatures({ features: { maxDiscountPercent: 80 } }).maxDiscountPercent).toBe(
      50
    );
    expect(resolveEventFeatures({ features: { maxDiscountPercent: 0 } }).maxDiscountPercent).toBe(
      1
    );
    expect(
      resolveEventFeatures({ features: { maxDiscountPercent: 22.6 } }).maxDiscountPercent
    ).toBe(23);
  });

  test('discounts: switched off, outside the event, before start time, allowed', () => {
    expect(getDiscountAvailability({ ...running, features: { discounts: false } }, now)).toEqual({
      allowed: false,
      reason: expect.stringContaining('keine Rabatte'),
      code: 'discount.none',
    });
    expect(getDiscountAvailability(running, now + 2 * HOUR).allowed).toBe(false);
    expect(getDiscountAvailability(running, now - 2 * HOUR).allowed).toBe(false);
    expect(
      getDiscountAvailability({ ...running, features: { discountStartsAt: now + 1 } }, now)
    ).toEqual({
      allowed: false,
      reason: expect.stringContaining('Uhrzeit'),
      code: 'discount.notYet',
    });
    expect(
      getDiscountAvailability({ ...running, features: { discountStartsAt: now } }, now)
    ).toEqual({ allowed: true });
  });
});

test('transfers are off by default and never on at a direct sale (#421)', () => {
  const transfers = (features?: object) => resolveEventFeatures({ features }).bankTransfer;
  expect(transfers()).toBe(false);
  expect(transfers({ bankTransfer: true })).toBe(true);
  expect(transfers({ bankTransfer: true, directSale: true })).toBe(false);
});

describe('opening rules', () => {
  const event = { startDate: 1000, endDate: 2000 };

  test('questions: switched off, any time, or only while the bazaar runs', () => {
    expect(areQuestionsOpen({ ...event, features: { questions: false } }, 1500)).toBe(false);
    expect(areQuestionsOpen({ ...event, features: { questions: true } }, 500)).toBe(true);
    const during = { ...event, features: { questions: true, questionsDuringEventOnly: true } };
    expect(areQuestionsOpen(during, 500)).toBe(false);
    expect(areQuestionsOpen(during, 1500)).toBe(true);
  });

  test('offers only for handed-in items while the bazaar runs', () => {
    expect(areOffersOpen({ ...event, status: 'available' }, 1500)).toBe(true);
    expect(areOffersOpen({ ...event, status: 'announced' }, 1500)).toBe(false);
    expect(areOffersOpen({ ...event, status: 'available' }, 2500)).toBe(false);
  });

  test('missing info is named for the error message', () => {
    const fields = [{ key: 'frameNumber', text: 'frameNumber', label: 'Rahmennummer' }] as never;
    expect(missingInfoLabel('photo', fields)).toBe('Foto');
    expect(missingInfoLabel('field:frameNumber', fields)).toBe('Rahmennummer');
    expect(missingInfoLabel('field:brand', fields)).toBe('brand');
  });
});

describe('getRegistrationState', () => {
  const now = Date.UTC(2026, 2, 1, 10);
  const hour = 3_600_000;
  const event = { startDate: now + 5 * hour, endDate: now + 9 * hour };
  const state = (features: Record<string, unknown>) =>
    getRegistrationState({ ...event, features }, now);

  test('open by default until the items close, also for bazaars from before the setting', () => {
    expect(getRegistrationState(event, now)).toEqual({ open: true, closesAt: now + 5 * hour });
  });

  test('never open longer than items can be announced', () => {
    expect(state({ registrationEndsAt: now + 8 * hour })).toEqual({
      open: true,
      closesAt: now + 5 * hour,
    });
    expect(state({ itemRegistrationOpen: false })).toEqual({ open: false, reason: 'items' });
    expect(getRegistrationState(event, now + 5 * hour)).toEqual({ open: false, reason: 'items' });
    // The organizer lets items in while the bazaar runs: sellers too
    const running = { ...event, features: { itemRegistrationEndsAt: now + 8 * hour } };
    expect(getRegistrationState(running, now + 6 * hour).open).toBe(true);
  });

  test('switched off', () => {
    expect(state({ registrationOpen: false })).toEqual({ open: false, reason: 'closed' });
  });

  test('never promises an impossible opening for older bazaars', () => {
    expect(state({ registrationStartsAt: event.startDate })).toEqual({
      open: false,
      reason: 'closed',
    });
    expect(
      state({ registrationStartsAt: now + hour, itemRegistrationEndsAt: now + hour - 1 })
    ).toEqual({ open: false, reason: 'closed' });
  });

  test('before, within and after the window', () => {
    expect(state({ registrationStartsAt: now + hour })).toEqual({
      open: false,
      reason: 'notYet',
      opensAt: now + hour,
    });
    expect(state({ registrationStartsAt: now - hour, registrationEndsAt: now + hour })).toEqual({
      open: true,
      closesAt: now + hour,
    });
    // The end itself is closed already, as in the backend
    expect(state({ registrationEndsAt: now })).toEqual({ open: false, reason: 'closed' });
  });
});

describe('getItemRegistrationState', () => {
  const now = Date.UTC(2026, 2, 1, 10);
  const hour = 3_600_000;
  const event = { startDate: now + hour, endDate: now + 9 * hour };

  test('until the drop-off ends, without one until the bazaar starts', () => {
    expect(getItemRegistrationState(event, now)).toEqual({ open: true, closesAt: now + hour });
    expect(getItemRegistrationState(event, now + hour).open).toBe(false);
    const dropoff = { ...event, sellerLogistics: { dropoffEnd: now - hour } };
    expect(getItemRegistrationState(dropoff, now)).toEqual({ open: false, closesAt: now - hour });
  });

  test("the organizer's time wins, but not past the bazaar", () => {
    const until = (time: number) => ({ ...event, features: { itemRegistrationEndsAt: time } });
    expect(getItemRegistrationState(until(now + 2 * hour), now).closesAt).toBe(now + 2 * hour);
    expect(getItemRegistrationState(until(now + 99 * hour), now).closesAt).toBe(event.endDate);
  });

  test('switched off', () => {
    const closed = { ...event, features: { itemRegistrationOpen: false } };
    expect(getItemRegistrationState(closed, now).open).toBe(false);
  });
});

describe('getReservationState', () => {
  const now = Date.UTC(2026, 2, 1, 10);
  const hour = 3_600_000;
  const event = { startDate: now + hour, endDate: now + 9 * hour };
  const state = (features: Record<string, unknown>, time = now) =>
    getReservationState({ ...event, features: { reservations: true, ...features } }, time);

  test('only where the bazaar offers it', () => {
    expect(getReservationState(event, now).open).toBe(false);
    expect(state({}).open).toBe(true);
  });

  test('until the bazaar starts, to be picked up until it ends', () => {
    expect(state({})).toMatchObject({ closesAt: event.startDate, pickupUntil: event.endDate });
    expect(state({}, event.startDate).open).toBe(false);
  });

  test("the organizer's times, but nothing past the pickup or the bazaar", () => {
    expect(state({ reservationsStartAt: now + 1 }).open).toBe(false);
    expect(state({ reservationsStartAt: now }).open).toBe(true);
    const pickupUntil = now + 3 * hour;
    const late = { reservationsEndAt: now + 5 * hour, reservationsPickupUntil: pickupUntil };
    expect(state(late)).toMatchObject({ closesAt: pickupUntil, pickupUntil });
    // The bazaar was shortened after the times were set
    expect(state({ reservationsPickupUntil: now + 99 * hour }).pickupUntil).toBe(event.endDate);
  });
});

describe('reservationsEndTooEarly', () => {
  const hour = 3_600_000;
  const startDate = Date.UTC(2027, 2, 13, 9);
  const dropoffStart = startDate - 2 * hour;
  const check = (reservationsEndAt?: number, sellerLogistics?: { dropoffStart?: number }) =>
    reservationsEndTooEarly({
      startDate,
      endDate: startDate + 5 * hour,
      features: { reservations: true, reservationsEndAt },
      sellerLogistics,
    });

  test('the evening before a drop-off in the morning', () => {
    const closesAt = startDate - 15 * hour;
    expect(check(closesAt, { dropoffStart })).toEqual({ closesAt, dropoffStart });
    expect(check(dropoffStart, { dropoffStart })).toBeDefined();
    expect(check(dropoffStart + 1, { dropoffStart })).toBeUndefined();
  });

  test('without an own end the start of the bazaar counts', () => {
    expect(check(undefined, { dropoffStart })).toBeUndefined();
    expect(check(undefined, { dropoffStart: startDate })).toBeDefined();
  });

  test('without drop-off times only an end before the bazaar', () => {
    expect(check()).toBeUndefined();
    expect(check(startDate - hour)).toEqual({ closesAt: startDate - hour });
  });

  test('not where nothing can be reserved online anyway', () => {
    expect(
      reservationsEndTooEarly({
        startDate,
        endDate: startDate + hour,
        sellerLogistics: { dropoffStart: startDate },
      })
    ).toBeUndefined();
  });
});
