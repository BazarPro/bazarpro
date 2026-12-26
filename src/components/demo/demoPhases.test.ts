import { describe, expect, it } from 'vitest';
import { currentPhase, demoPhases, minutesUntilNow, type DemoEvent } from './demoPhases';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.UTC(2027, 2, 13, 9);

function event(dates: Partial<DemoEvent> = {}): DemoEvent {
  return {
    _id: 'e1' as DemoEvent['_id'],
    startDate: START,
    endDate: START + 6 * HOUR,
    dropoffStart: null,
    dropoffEnd: null,
    lastDropoffEnd: null,
    pickupStart: null,
    pickupEnd: null,
    registrationStartsAt: null,
    registrationEndsAt: null,
    itemRegistrationEndsAt: null,
    discountStartsAt: null,
    registrationOpen: true,
    itemRegistrationOpen: true,
    approved: true,
    sellers: 0,
    announced: 0,
    handedIn: 0,
    sold: 0,
    shiftPlaces: 0,
    shiftEntries: 0,
    ...dates,
  };
}

const full = event({
  registrationStartsAt: START - 40 * DAY,
  registrationEndsAt: START - 5 * DAY,
  itemRegistrationEndsAt: START - 2 * DAY,
  dropoffStart: START - 20 * HOUR,
  dropoffEnd: START - 16 * HOUR,
  lastDropoffEnd: START - 16 * HOUR,
  discountStartsAt: START + 5 * HOUR,
  pickupStart: START + 7 * HOUR,
  pickupEnd: START + 8 * HOUR,
});

describe('demo phases', () => {
  it('lists only the moments a bazaar has', () => {
    expect(demoPhases(event()).map(({ phase }) => phase)).toEqual([
      'registration',
      'soon',
      'running',
      'ended',
      'weekLater',
    ]);
  });

  it('puts the dates of a full plan in order', () => {
    expect(demoPhases(full).map(({ phase }) => phase)).toEqual([
      'beforeRegistration',
      'registration',
      'registrationClosed',
      'itemsClosed',
      'dropoff',
      'soon',
      'running',
      'discounts',
      'ended',
      'pickup',
      'weekLater',
    ]);
  });

  it('puts the drop-off of several into the first one, and closes the items after the last', () => {
    const several = event({
      dropoffStart: START - 5 * DAY,
      dropoffEnd: START - 5 * DAY + 2 * HOUR,
      lastDropoffEnd: START - DAY,
    });
    const at = Object.fromEntries(demoPhases(several).map(({ phase, at }) => [phase, at]));
    expect(at.dropoff).toBe(START - 5 * DAY + HOUR);
    expect(at.itemsClosed).toBeGreaterThan(START - DAY);
  });

  it('keeps the registration inside a short window', () => {
    const opens = START - 3 * DAY;
    const short = event({ registrationStartsAt: opens, registrationEndsAt: opens + 2 * HOUR });
    const at = demoPhases(short).find(({ phase }) => phase === 'registration')!.at;
    expect(at).toBeGreaterThan(opens);
    expect(at).toBeLessThan(opens + 2 * HOUR);
  });

  it('is in the phase it jumped to', () => {
    const now = Date.UTC(2026, 11, 23, 8, 12, 34);
    for (const { phase, at } of demoPhases(full)) {
      const by = minutesUntilNow(at, now) * 60_000;
      const moved = Object.fromEntries(
        Object.entries(full).map(([key, value]) => [
          key,
          typeof value === 'number' && value > DAY ? value + by : value,
        ])
      ) as DemoEvent;
      expect(currentPhase(moved, now)).toBe(phase);
    }
  });
});
