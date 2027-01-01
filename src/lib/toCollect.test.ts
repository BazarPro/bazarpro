import { describe, expect, it } from 'vitest';
import { isNear, toCollect } from './toCollect';

const DAY = 24 * 3_600_000;
const now = 1_000 * DAY;
type Args = Parameters<typeof toCollect>;
const event = (id: string, startsIn: number, extra = {}) => ({
  _id: id,
  startDate: now + startsIn * DAY,
  endDate: now + startsIn * DAY + DAY / 4,
  ...extra,
});
const sold = (id: string, payout: number, extra = {}) => ({
  event: { _id: id },
  paid: false,
  unsold: [],
  totals: { payout },
  ...extra,
});
const item = (id: string, eventIds: string[], eventStatus = 'available') => ({
  _id: id,
  eventIds,
  eventStatus,
});
const collect = (events: object[], sales: object[], items: object[] = []) =>
  toCollect(events as Args[0], sales as Args[1], items as Args[2], now);

describe('what a seller still collects after a bazaar', () => {
  it('is money, a fee, or money on its way', () => {
    const over = [event('a', -2)];
    expect(collect(over, [sold('a', 12)])).toMatchObject({ kind: 'money', amount: 12 });
    expect(collect(over, [sold('a', -3)])).toMatchObject({ kind: 'fee', amount: 3 });
    expect(collect(over, [sold('a', 12, { transferPending: true })])?.kind).toBe('onTheWay');
    expect(collect(over, [sold('a', 12, { paid: true })])).toBeUndefined();
    expect(collect([event('a', -20)], [sold('a', 12)])).toBeUndefined();
  });

  it('is the unsold items where nothing was sold', () => {
    const over = [event('a', -2)];
    expect(collect(over, [], [item('p', ['a'])])).toMatchObject({ kind: 'items', leftovers: true });
    expect(collect(over, [], [item('p', ['a'], 'announced')])).toBeUndefined();
    expect(collect(over, [], [{ ...item('p', ['a']), sold: true }])).toBeUndefined();
    // Back with the seller already, or taken in at the next bazaar
    const back = [{ productId: 'p', title: 'Jacke', status: 'returned' }];
    expect(collect(over, [sold('a', 5, { unsold: back })], [item('p', ['a'])])?.leftovers).toBe(
      false
    );
    expect(collect([...over, event('b', 1)], [], [item('p', ['a', 'b'])])).toBeUndefined();
  });

  it('knows which bazaar is close, by the hand-in', () => {
    const near = (startsIn: number, extra = {}) =>
      isNear(event('a', startsIn, extra) as Parameters<typeof isNear>[0], now);
    expect(near(-0.1)).toBe(true);
    expect(near(5)).toBe(false);
    expect(near(5, { sellerLogistics: { dropoffStart: now + 2 * DAY } })).toBe(true);
  });
});
