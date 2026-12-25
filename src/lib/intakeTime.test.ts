import { describe, expect, it } from 'vitest';
import { earlyIntake } from './intakeTime';

const DAY = 24 * 3_600_000;
const event = { startDate: 100 * DAY, sellerLogistics: { dropoffStart: 99 * DAY } };

describe('earlyIntake (#490)', () => {
  it('names the drop-off while it is more than a day off', () => {
    expect(earlyIntake(event, 90 * DAY)).toEqual({ opens: 99 * DAY, dropoff: true });
    expect(earlyIntake(event, 98 * DAY)).toBeUndefined();
    expect(earlyIntake(event, 101 * DAY)).toBeUndefined();
  });
  it('goes by the bazaar where no drop-off is set', () => {
    expect(earlyIntake({ startDate: 100 * DAY }, 90 * DAY)).toEqual({
      opens: 100 * DAY,
      dropoff: false,
    });
    expect(earlyIntake(undefined, 0)).toBeUndefined();
  });
});
