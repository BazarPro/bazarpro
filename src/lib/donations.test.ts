import { describe, expect, it } from 'vitest';
import { awaitsDonation, leftoverEvents } from './donations';

const DAY = 24 * 3600 * 1000;
const NOW = Date.UTC(2099, 4, 10);

describe('awaitsDonation (#423)', () => {
  const released = { status: 'available', donationReleased: true };

  it('takes released items that are still there once the bazaar is over', () => {
    expect(awaitsDonation(released, NOW - 1, NOW)).toBe(true);
    expect(
      awaitsDonation({ ...released, status: 'returned', autoReturnedAt: 1 }, NOW - 1, NOW)
    ).toBe(true);
  });

  it('leaves everything else alone', () => {
    expect(awaitsDonation(released, NOW + 1, NOW)).toBe(false);
    expect(awaitsDonation(released, undefined, NOW)).toBe(false);
    expect(awaitsDonation(released, NOW - 91 * DAY, NOW)).toBe(false);
    expect(awaitsDonation({ status: 'available' }, NOW - 1, NOW)).toBe(false);
    for (const status of ['announced', 'sold', 'returned', 'donated', 'rejected']) {
      expect(awaitsDonation({ ...released, status }, NOW - 1, NOW)).toBe(false);
    }
  });
});

describe('leftoverEvents', () => {
  const event = (_id: string, days: number) => ({ _id, endDate: NOW + days * DAY });
  const items = [
    { eventIds: ['old', 'last', 'next', 'far'], sold: false },
    { eventIds: ['soldOut'], sold: true },
  ];

  it('offers bazaars with unsold items, the nearest end first', () => {
    const events = [event('far', 60), event('old', -95), event('next', 10), event('last', -2)];
    expect(
      leftoverEvents([...events, event('soldOut', 1), event('none', 1)], items, NOW).map(
        (e) => e._id
      )
    ).toEqual(['last', 'next', 'far']);
  });

  it('puts a bazaar already settled behind the next one (#491)', () => {
    const events = [event('last', -2), event('next', 10)];
    expect(leftoverEvents(events, items, NOW, new Set(['last'])).map((e) => e._id)).toEqual([
      'next',
      'last',
    ]);
  });
});
